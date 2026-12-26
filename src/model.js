// Who answers. "server" is the default: the hosted model behind /api/chat, on
// our OpenAI key. OpenRouter runs on the visitor's own key, straight from the
// browser. Ollama and LM Studio run on this computer. "local" uses no AI.
// Every lookup uses the same tools.
import { TOOL_SPECS, execute, forModel, systemPrompt } from './modelTools.js'
import { runTool } from './tools.js'
import { lines } from './lines.js'

export const PROVIDERS = {
  server: { model: '' },
  openrouter: {
    url: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-6-luna',
    needsKey: true,
  },
  ollama: { url: 'http://localhost:11434/v1', model: 'qwen3:8b' },
  lmstudio: { url: 'http://localhost:1234/v1', model: '' },
  local: { model: '' },
}

const STORE = 'sitewise-nablus-answers'
// The visitor's key stays in this tab. It never reaches our server.
const KEY_STORE = 'sitewise-nablus-openrouter-key'
const DEFAULT = { provider: 'server', model: '', key: '' }

export function loadSettings() {
  try {
    const { provider, model } = JSON.parse(localStorage.getItem(STORE))
    const key = sessionStorage.getItem(KEY_STORE) || ''
    if (
      Object.hasOwn(PROVIDERS, provider) &&
      typeof model === 'string' &&
      (key || !PROVIDERS[provider].needsKey)
    )
      return { provider, model, key }
    return { ...DEFAULT, key }
  } catch {}
  return DEFAULT
}

export function saveSettings({ provider, model, key }) {
  localStorage.setItem(STORE, JSON.stringify({ provider, model }))
  if (key) sessionStorage.setItem(KEY_STORE, key)
  else sessionStorage.removeItem(KEY_STORE)
}

function endpoint({ provider }) {
  if (!Object.hasOwn(PROVIDERS, provider) || !PROVIDERS[provider].url)
    throw Error('Unknown provider')
  return PROVIDERS[provider].url
}

// Answers through runModel in the browser rather than through our server.
export const runsInBrowser = (s) => !!PROVIDERS[s?.provider]?.url
export const isLocal = (s) =>
  runsInBrowser(s) && !PROVIDERS[s.provider].needsKey

// The key only ever goes to the provider it belongs to.
async function call(s, path, { body, signal } = {}) {
  const r = await fetch(endpoint(s) + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
    redirect: 'error',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(PROVIDERS[s.provider].needsKey && {
        Authorization: 'Bearer ' + s.key.trim(),
      }),
    },
    ...(body && { body: JSON.stringify(body) }),
  })
  if (!r.ok)
    throw Object.assign(Error(`HTTP ${r.status}`), { status: r.status })
  return r.json()
}

// Checks the connection and lists the models that can use our lookups.
export async function listModels(s) {
  const signal = AbortSignal.timeout(8000)
  const [{ data = [] }] = await Promise.all([
    call(s, '/models', { signal }),
    // OpenRouter lists models for anyone, so the key is checked on its own.
    PROVIDERS[s.provider].needsKey && call(s, '/key', { signal }),
  ])
  return data
    .filter(
      (m) =>
        !m.supported_parameters || m.supported_parameters.includes('tools'),
    )
    .map((m) => m.id)
}

export async function runModel({
  settings,
  study,
  message,
  history,
  state,
  lang,
  signal,
}) {
  const tools = TOOL_SPECS.map((t) => ({ type: 'function', function: t }))
  const messages = [
    {
      role: 'system',
      content: systemPrompt(state, lang, study),
    },
    ...history.slice(-6),
    { role: 'user', content: message },
  ]
  const results = []
  const local = isLocal(settings)
  for (let round = 0; round < 6; round++) {
    const reply = await call(settings, '/chat/completions', {
      body: {
        model: settings.model.trim(),
        messages,
        tools,
        tool_choice: 'auto',
        ...(local && { temperature: 0.2 }),
      },
      signal,
    })
    const m = reply.choices?.[0]?.message
    if (!m) throw Error('Empty model response')
    const calls = m.tool_calls || []
    if (!calls.length) {
      // Small local models tend to make things up instead of looking them up.
      if (local && !results.length) throw Error('No study evidence')
      const text = (m.content || '').trim()
      if (!text) throw Error('Empty model response')
      return { text, results }
    }
    messages.push({
      role: 'assistant',
      content: m.content || '',
      tool_calls: calls,
      ...(m.reasoning_details && { reasoning_details: m.reasoning_details }),
    })
    for (const c of calls) {
      let content
      try {
        const args = JSON.parse(c.function.arguments || '{}')
        const out = execute(study, c.function.name, args)
        content = forModel(study, out.name, out.data, { lang })
        results.push(out)
      } catch (e) {
        // Let the model correct its request.
        content = JSON.stringify({ error: e.message })
      }
      messages.push({ role: 'tool', tool_call_id: c.id, content })
    }
  }
  throw Error('Too many tool rounds')
}

// The hosted model. The server runs the tools and streams the wording; the
// same calls are repeated here to draw the cards and the map.
export async function askServer({
  study,
  message,
  history,
  state,
  lang,
  signal,
  onText,
}) {
  const r = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      message,
      history,
      language: lang,
      state: {
        business: state.business,
        shortlist: state.shortlist,
        selected: state.selected,
      },
    }),
  })
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || r.status)
  let text = ''
  for await (const line of lines(r.body)) {
    if (!line.trim()) continue
    const e = JSON.parse(line)
    if (e.type === 'delta') onText((text += e.text))
    // Words written before a lookup are not the answer.
    else if (e.type === 'tool') onText((text = ''))
    else if (e.type === 'error') throw Error(e.error)
    else if (e.type === 'done')
      return {
        text: e.text,
        results: e.calls.map((c) => ({
          ...c,
          ...runTool(study, c.name, c.args),
        })),
      }
  }
  throw Error('The answer was interrupted.')
}
