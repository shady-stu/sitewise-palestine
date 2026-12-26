// The default AI chat, answered with the server's OpenAI key.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { readResponse } from './stream.js'

const root = new URL('../', import.meta.url)
const file = (path) => new URL(path, root)
// A point on the map.
const id = z.string().regex(/^35\.\d{1,6},32\.\d{1,6}$/)
const schema = z.object({
  message: z.string().trim().min(1).max(2000),
  language: z.enum(['en', 'ar']).default('en'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(5000),
      }),
    )
    .max(10)
    .default([]),
  state: z
    .object({
      business: z.string().max(30).nullable().default(null),
      shortlist: z.array(id).max(15).default([]),
      selected: id.nullable().default(null),
    })
    .default({}),
})

export const chatReady = () =>
  Boolean(process.env.OPENAI_API_KEY?.trim()) &&
  existsSync(file('public/palestine/spots.json'))

let loaded
// Loaded on first use.
function load() {
  loaded ??= (async () => {
    const [{ indexStudy }, tools, ...data] = await Promise.all([
      import(file('src/study.js')),
      import(file('src/modelTools.js')),
      readFile(file('public/palestine/study.json'), 'utf8'),
      readFile(file('public/palestine-map/places.json'), 'utf8'),
      readFile(file('public/palestine/patterns.json'), 'utf8'),
      readFile(file('public/palestine-map/labels.geojson'), 'utf8'),
      readFile(file('public/palestine/spots.json'), 'utf8'),
    ])
    return { ...tools, study: indexStudy(...data.map((d) => JSON.parse(d))) }
  })()
  loaded.catch(() => (loaded = undefined))
  return loaded
}

export async function answer(
  body,
  { start, signal, request = fetch, key = process.env.OPENAI_API_KEY },
) {
  const { message, language, history, state } = schema.parse(body)
  const { study, TOOL_SPECS, systemPrompt, execute, forModel } = await load()
  const lang = /[\u0600-\u06FF]/.test(message) ? 'ar' : language
  const emit = start()
  const instructions = systemPrompt(state, lang, study)
  const input = [...history, { role: 'user', content: message }]
  const calls = []
  for (let round = 0; round < 6; round++) {
    const response = await request('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.any(
        [signal, AbortSignal.timeout(45000)].filter(Boolean),
      ),
      body: JSON.stringify({
        model: 'gpt-6-luna',
        store: false,
        stream: true,
        instructions,
        input,
        tools: TOOL_SPECS.map((t) => ({
          type: 'function',
          ...t,
          strict: false,
        })),
      }),
    })
    if (!response.ok)
      throw Error(
        `OpenAI returned ${response.status}. Check the server key, model and quota.`,
      )
    const { output } = await readResponse(response, (text) =>
      emit({ type: 'delta', text }),
    )
    input.push(...output)
    const wanted = output.filter((o) => o.type === 'function_call')
    if (!wanted.length) {
      const text = output
        .flatMap((o) => o.content || [])
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text)
        .join('\n')
        .trim()
      if (!text) throw Error('No answer from the model.')
      emit({ type: 'done', text, calls })
      return
    }
    for (const item of wanted) {
      emit({ type: 'tool', name: item.name })
      let data
      try {
        const out = execute(
          study,
          item.name,
          JSON.parse(item.arguments || '{}'),
        )
        calls.push({ name: out.name, args: out.args })
        data = forModel(study, out.name, out.data, { lang })
      } catch (e) {
        // Let the model correct its request.
        data = JSON.stringify({ error: e.message })
      }
      input.push({
        type: 'function_call_output',
        call_id: item.call_id,
        output: data,
      })
    }
  }
  throw Error('Too many steps. Try a simpler question.')
}
