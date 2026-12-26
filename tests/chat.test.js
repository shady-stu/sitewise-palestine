import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  BUSINESSES,
  BUSINESS_KEYS,
  LANDMARKS,
  indexStudy,
  metres,
  pointId,
  toLine,
  placeSub,
  placeTitle,
} from '../src/study.js'
import { execute, forModel, systemPrompt } from '../src/modelTools.js'
import { basicAnswer, fromResults, nextSteps } from '../src/plain.js'
import {
  findPlace,
  fitsHere,
  initialState,
  placesFor,
  runTool,
  suggest,
} from '../src/tools.js'
import { runModel } from '../src/model.js'
import { answer } from '../server/chat.js'

const at = (path) => new URL(path, import.meta.url)
const json = async (path) => JSON.parse(await readFile(at(path)))
const raw = await json('../public/palestine/patterns.json')
const study = indexStudy(
  await json('../public/palestine/study.json'),
  await json('../public/palestine-map/places.json'),
  raw,
  await json('../public/palestine-map/labels.geojson'),
  await json('../public/palestine/spots.json'),
)
const BY_THE_UNIVERSITY = study.spots.find(
  (s) =>
    s.business === 'cafes' &&
    study.at(s.point).near.university?.en?.match(/old/),
).point
// On Rafidia Street, across from the new campus.
const CAMPUS_GATE = '35.21980,32.22700'
const ELSEWHERE = '35.21154,32.22597'
const say_ = (message, state = initialState(), lang = 'en') =>
  basicAnswer(study, message, state, lang)
// Nothing technical, and no disclaimers, in what people read.
const PLAIN =
  /35\.\d{3}|score|q-value|undefined|NaN|null|census|not a guarantee/i

// Plays OpenAI: each entry is the output of one round.
function openai(rounds) {
  const seen = []
  return {
    seen,
    request: async (url, init) => {
      seen.push({ url, headers: init.headers, body: JSON.parse(init.body) })
      const output = rounds.shift()
      const text = output[0].content?.[0].text
      const events = [
        ...(text ? [{ type: 'response.output_text.delta', delta: text }] : []),
        { type: 'response.completed', response: { output } },
      ]
      return new Response(
        events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''),
        { headers: { 'content-type': 'text/event-stream' } },
      )
    },
  }
}
const say = (text) => [
  {
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text }],
  },
]
const call = (name, args, call_id = 'c1') => ({
  type: 'function_call',
  call_id,
  name,
  arguments: JSON.stringify(args),
})
async function chat(body, rounds) {
  const ai = openai(rounds)
  const events = []
  await answer(body, {
    start: () => (e) => events.push(e),
    request: ai.request,
    key: 'test',
  })
  return { events, seen: ai.seen, done: events.at(-1) }
}

test('chat asks GPT, runs the lookups and streams the answer', async () => {
  const { events, seen, done } = await chat(
    { message: 'بدي أفتح مقهى', language: 'en' },
    [
      [call('places_for_business', { business: 'cafes' })],
      say('بنصحك تفتح مقهى.'),
    ],
  )
  assert.equal(seen[0].url, 'https://api.openai.com/v1/responses')
  assert.equal(seen[0].body.model, 'gpt-6-luna')
  assert.equal(seen[0].body.store, false)
  assert.match(seen[0].body.instructions, /Reply in natural Palestinian Arabic/)
  const result = seen[1].body.input.at(-1)
  assert.equal(result.type, 'function_call_output')
  const { places } = JSON.parse(result.output)
  assert.ok(places.every((x) => /[\u0600-\u06ff]/.test(x.place)))
  const campus = places.find((x) => /جامعة النجاح/.test(x.reasons[0].nearby))
  assert.match(campus.reasons[0].pattern, /موجودة جنب الجامعات أكثر بـ67%/)
  assert.deepEqual(
    events.map((e) => e.type),
    ['tool', 'delta', 'done'],
  )
  assert.deepEqual(done, {
    type: 'done',
    text: 'بنصحك تفتح مقهى.',
    calls: [{ name: 'places_for_business', args: { business: 'cafes' } }],
  })
})

test('chat keeps context, corrects bad input and answers greetings without data', async () => {
  const { seen, done } = await chat(
    {
      message: 'and here?',
      history: [{ role: 'user', content: 'a café?' }],
      state: {
        business: 'cafes',
        shortlist: [BY_THE_UNIVERSITY],
        selected: ELSEWHERE,
      },
    },
    [
      [call('what_fits_here', { point: '35.10000,32.10000' })],
      [call('what_fits_here', { point: ELSEWHERE })],
      say('Open a café.'),
    ],
  )
  assert.match(
    seen[0].body.instructions,
    new RegExp(`"point":"${BY_THE_UNIVERSITY}","place":"University Street`),
  )
  assert.equal(seen[0].body.input[0].content, 'a café?')
  assert.match(seen[1].body.input.at(-1).output, /Invalid study input/)
  assert.deepEqual(
    done.calls.map((c) => c.name),
    ['what_fits_here'],
  )
  const hello = await chat({ message: 'hi' }, [say('Hello!')])
  assert.deepEqual(hello.done.calls, [])
  await assert.rejects(answer({ message: ' ' }, { start: () => () => {} }))
  await assert.rejects(
    answer(
      { message: 'hi' },
      {
        start: () => () => {},
        key: 'x',
        request: async () => new Response('no', { status: 401 }),
      },
    ),
    /OpenAI returned 401/,
  )
})

test('the model is told to be direct, never to claim a cause and never to invent', () => {
  const prompt = systemPrompt(initialState(), 'en', study)
  assert.match(prompt, /start with "Open a …" or "بنصحك تفتح …"/)
  assert.match(prompt, /Do not add disclaimers/)
  assert.match(prompt, /Never say one thing caused the other/)
  assert.match(prompt, /you do not suggest places for it/)
  for (const [name, args] of [
    ['nope', {}],
    ['places_for_business', {}],
    ['places_for_business', { business: 'pharmacy' }],
    ['places_for_business', { business: 'gym' }],
    ['places_for_business', { business: 'cafes', order: 'cheapest' }],
    ['what_fits_here', { point: '1_1' }],
    ['suggest_business', { extra: 'x' }],
    ['find_place', { name: 'Atlantis' }],
  ])
    assert.throws(() => execute(study, name, args), undefined, name)
})

test('lookups give the model names and reasons, not statistics', () => {
  for (const [name, args] of [
    ['suggest_business', {}],
    ['places_for_business', { business: 'restaurants' }],
    ['what_fits_here', { point: BY_THE_UNIVERSITY }],
    ['place_details', { point: BY_THE_UNIVERSITY }],
    ['find_place', { name: 'Rafidia Street' }],
    ['patterns', { business: 'cafes' }],
  ])
    for (const lang of ['en', 'ar']) {
      const out = forModel(study, name, execute(study, name, args).data, {
        lang,
      })
      assert.doesNotMatch(out, /score|"q"|undefined|NaN/, name)
    }
  const { howWellThisWorks } = JSON.parse(
    forModel(study, 'patterns', runTool(study, 'patterns').data, {
      lang: 'en',
    }),
  )
  assert.match(howWellThisWorks, /12 patterns and only 2 stayed/)
})

test('both patterns pass every check, with circles of every size', () => {
  assert.deepEqual(
    study.patterns.map((p) => [p.business, p.near, p.metres]),
    [
      ['cafes', 'university', 250],
      ['restaurants', 'university', 250],
    ],
  )
  for (const p of study.patterns) {
    assert.ok(p.both >= 10 && p.cities >= 5)
    assert.ok(p.times >= 1.25 && p.q < 0.05 && p.second < 0.05)
    assert.ok(Math.abs(p.both / p.places - p.rate) < 0.001)
    assert.ok(Math.abs(p.rate / p.usual - p.times) < 0.02)
    assert.deepEqual(Object.keys(p.sizes), ['150', '200', '300'])
    assert.ok(Object.values(p.sizes).every((x) => x.p < 0.05 && x.times > 1.25))
    // No single city can carry a pattern.
    assert.ok(p.lowest >= 1.15)
  }
})

test('the files for class match the page, and hold no single census record', async () => {
  const table = (await readFile(at('../public/palestine/patterns.csv'), 'utf8'))
    .trim()
    .split('\n')
  assert.equal(table.length, 1 + 2 * study.checked)
  assert.equal(table.filter((l) => l.trim().endsWith(',yes')).length, 2)
  // Totals sit on points 50 m apart, not on businesses.
  for (const [lon, lat, n, had] of raw.around) {
    assert.ok(Number.isInteger(n) && had.every((k) => BUSINESSES[k]))
    const near = raw.around.filter(
      ([a, b]) => metres({ lon, lat }, { lon: a, lat: b }) < 45,
    )
    assert.equal(near.length, 1)
  }
})

test('every suggested street is near a university, all along, and has room', () => {
  assert.ok(study.spots.length >= 10)
  assert.deepEqual(
    [...new Set(study.spots.map((s) => s.business))],
    BUSINESS_KEYS,
  )
  const campuses = raw.landmarks.filter(([kind]) => kind === 'university')
  for (const s of study.spots) {
    let length = 0
    s.line.forEach(([lon, lat], i) => {
      const here = { lon, lat }
      const last = s.line[i - 1]
      if (last) length += metres(here, { lon: last[0], lat: last[1] })
      // Checked from the raw lists, not through the code that made the spots.
      const label = s.business + s.point
      const shops = raw.shops
        .filter(([kind]) => kind === s.business)
        .map(([, , lon, lat]) => metres(here, { lon, lat }))
      assert.ok(
        shops.every((d) => d > 124),
        label,
      )
      const { lon: x, lat: y } = study.at(s.point).near.university
      const limit = raw.limits[s.business][`${x},${y}`] ?? raw.rivals
      assert.ok(shops.filter((d) => d <= 299).length <= limit, label)
      const [, , in2017, had] = raw.around.reduce((a, b) =>
        metres(here, { lon: b[0], lat: b[1] }) <
        metres(here, { lon: a[0], lat: a[1] })
          ? b
          : a,
      )
      assert.ok(!had.includes(s.business), label)
      const today = raw.busy.filter(
        ([lon, lat]) => metres(here, { lon, lat }) <= 250,
      ).length
      assert.ok(in2017 >= 30 || today >= 12, label)
      assert.ok(
        campuses.some(([, , , lon, lat, shape]) =>
          shape
            ? toLine(here, [...shape, shape[0]]) <= 251
            : metres(here, { lon, lat }) <= 251,
        ),
        label,
      )
    })
    assert.ok(length >= 35 && length <= 160, s.business + s.point + length)
    const middle = study.at(s.point)
    assert.ok(middle.open[s.business].patterns.length)
    // It sits on the street it is named after.
    const on = study.streets.filter((x) => x.ar === middle.where.streets[0].ar)
    assert.ok(
      on.some((x) => toLine(middle, x.line) < 2),
      s.point,
    )
  }
})

test('every campus has a street for both businesses, and shows in the lists', () => {
  const campus = (i) => i.because[0].landmark.en
  for (const k of BUSINESS_KEYS)
    assert.equal(
      new Set(placesFor(study, k).items.slice(0, 3).map(campus)).size,
      3,
      k,
    )
  assert.equal(new Set(suggest(study).items.map(campus)).size, 3)
  // Only the crowded campus goes past the usual number.
  assert.ok(
    Object.values(raw.limits).every((x) =>
      Object.keys(x).every((l) => l === '35.22183,32.22855'),
    ),
  )
})

test('the same shop is on the map once', () => {
  const near = ([, , a, b]) =>
    metres({ lon: a, lat: b }, { lon: 35.2256, lat: 32.2262 }) < 150
  const kfc = raw.shops.filter((s) => /kfc/i.test(s[1]) && near(s))
  assert.equal(kfc.length, 1)
})

test('suggestions differ from each other and follow what the person prefers', () => {
  const ideas = suggest(study).items
  assert.deepEqual(
    ideas.map((i) => i.business),
    ['cafes', 'cafes', 'restaurants', 'restaurants'],
  )
  assert.equal(new Set(ideas.map((i) => i.point)).size, 4)
  assert.deepEqual(BUSINESS_KEYS, ['cafes', 'restaurants'])
  for (const k of BUSINESS_KEYS) {
    const { items } = placesFor(study, k)
    assert.ok(items.length >= 2, k)
    for (const a of items)
      for (const b of items) {
        const [p, q] = [a, b].map((x) => study.at(x.point))
        if (a !== b) assert.ok(metres(p, q) >= 150, k)
      }
  }
  const rivals = placesFor(study, 'cafes', 'fewer_competitors').items
  assert.equal(rivals[0].today.within300, 0)
  const busy = placesFor(study, 'cafes', 'busy_area').items
  for (let i = 1; i < busy.length; i++)
    assert.ok(busy[i - 1].locations >= busy[i].locations)
})

test('next to a busy campus the page names it and a quieter street by it', () => {
  const place = study.at(CAMPUS_GATE)
  assert.deepEqual(place.open, {})
  assert.equal(place.near.university.en, 'An-Najah University, new campus')
  assert.ok(place.near.university.exact < 60)
  const d = fitsHere(study, CAMPUS_GATE)
  assert.ok(d.full.some((f) => f.business === 'cafes' && f.today.within300 > 3))
  assert.ok(d.closest.sameLandmark && d.closest.today.within300 <= 6)
  assert.match(study.at(d.closest.point).near.university.en, /new campus/)
  for (const [text, expected] of [
    ['What could I open here, at Rafidia Street?', /new campus.*cafés within/],
    ['شو ممكن أفتح هون، عند شارع رفيديا؟', /الحرم الجديد.*مقهى و.*مطعم ضمن/],
  ]) {
    const a = say_(text, { ...initialState(), selected: CAMPUS_GATE })
    assert.match(a.text[0], expected)
    assert.doesNotMatch(a.text[0], /Nothing stands out|ما طلع إشي/)
    assert.doesNotMatch(a.text[0], PLAIN)
  }
  const told = JSON.parse(forModel(study, 'what_fits_here', d, { lang: 'en' }))
  assert.match(told.alreadyHere[0].reasons[0].nearby, /new campus/)
  assert.match(told.note, /Never say there is no pattern here/)
  assert.ok(told.quieterPlace.place)
  // Inside the campus is at the campus, however far its corners are.
  assert.equal(study.at('35.22220,32.22820').near.university.exact, 0)
})

test('a place with no pattern sends people to the closest one that has', () => {
  const empty = study.at(ELSEWHERE)
  assert.deepEqual([empty.open, empty.full], [{}, {}])
  const d = fitsHere(study, empty.point)
  assert.equal(d.items.length, 0)
  assert.ok(d.closest.metres > 0 && d.closest.because.length)
  const { view, state } = fromResults(
    [
      {
        name: 'what_fits_here',
        ...runTool(study, 'what_fits_here', { point: empty.point }),
      },
    ],
    initialState(),
  )
  assert.equal(state.selected, empty.point)
  assert.equal(view.picks[0].point, d.closest.point)
})

test('a tapped point is judged from where it is, by the same rules', () => {
  const id = CAMPUS_GATE
  const p = study.at(id)
  assert.equal(p.point, id)
  for (const l of Object.values(p.near))
    if (!l.shape) assert.ok(Math.abs(metres(p, l) - l.metres) <= 5)
  assert.equal(study.at('35.10000,32.10000'), undefined)
  assert.equal(study.at('nonsense'), undefined)

  // "Here" is the tapped point even when the message names a street.
  for (const text of [
    'What could I open here, at Rafidia Street?',
    'شو ممكن أفتح هون، عند شارع رفيديا؟',
  ]) {
    const a = say_(text, { ...initialState(), selected: id })
    assert.equal(a.state.selected, id)
    assert.equal(a.view.select, id)
    assert.doesNotMatch(a.text.join(' '), /35\.\d{3}/)
  }
  assert.equal(execute(study, 'what_fits_here', { point: id }).data.point, id)
})

test('places have readable names in both languages and can be looked up', () => {
  for (const c of study.cells) {
    assert.doesNotMatch(placeTitle(c, 'en'), /undefined/)
    assert.match(placeTitle(c, 'ar'), /[\u0600-\u06ff]/)
    const place = study.at(pointId({ lng: c.lon, lat: c.lat }))
    assert.doesNotMatch(placeSub(place, 'en'), /undefined|NaN/)
  }
  for (const [, ar] of raw.landmarks)
    if (ar) assert.match(ar, /[\u0600-\u06ff]/)
  for (const name of ['Rafidia Street', 'rafidia st', 'شارع رفيديا'])
    assert.match(
      placeTitle(study.at(findPlace(study, name).items[0].point)),
      /Rafidia Street/,
    )
  // A landmark leads to the landmark, an area to the area.
  const [mall] = findPlace(study, 'Nablus Mall').items
  const { lon, lat } = study.landmarks.find((l) => l.en === 'Nablus Mall')
  assert.ok(metres(study.at(mall.point), { lon, lat }) < 2)
  assert.ok(findPlace(study, 'المخفية').items.length)
  assert.equal(findPlace(study, 'Paris').error, 'unknown_place')
})

test('basic answers are short, direct and plain in both languages', () => {
  for (const [question, block, expected] of [
    ['What should I open, and where?', 'suggestions', /^Open a café/],
    ['شو أفتح، ووين؟', 'suggestions', /^بنصحك تفتح \*\*مقهى/],
    ['I want to open a restaurant', 'places', /^Open a restaurant/],
    ['بدي أفتح مطعم، وين أفتحه؟', 'places', /^بنصحك تفتح \*\*مطعم/],
    ['And a café?', 'places', /^Open a café/],
    ['How do you know?', 'patterns', /19 of 26 universities/],
    ['شو بيفتح جنب الجامعة؟', 'patterns', /19 من 26 جامعة/],
    ['Tell me about University Street', 'fits', /^Open a .*University Street/],
  ]) {
    const r = say_(question)
    assert.match(r.text[0], expected, question)
    assert.doesNotMatch(r.text[0], PLAIN)
    assert.ok(r.text[0].split(' ').length < 60, question)
    assert.equal(r.blocks[0].type, block, question)
    assert.ok(nextSteps(r.blocks, r.lang).length >= 2)
  }
  for (const other of [
    'a pharmacy',
    'a gym',
    'a clothing shop',
    'a shoe store',
  ])
    assert.match(
      say_('I want to open ' + other).text[0],
      /I don't suggest places for that one/,
    )
  assert.equal(say_('بدي أفتح مكتب عقارات').blocks.length, 0)
  assert.equal(say_('بدي أفتح صيدلية').blocks.length, 0)
  const first = say_('بدي أفتح مقهى')
  const next = say_('بدي منافسة أقل', first.state)
  assert.equal(next.blocks[0].data.order, 'fewer_competitors')
  assert.equal(next.state.business, 'cafes')
})

test('a local model answers through the same lookups and only at its fixed address', async (t) => {
  const asked = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    asked.push(url)
    const message =
      body.messages.at(-1).role === 'tool'
        ? { content: 'Open a café.' }
        : {
            tool_calls: [
              {
                id: 'c1',
                function: { name: 'suggest_business', arguments: '{}' },
              },
            ],
          }
    return Response.json({ choices: [{ message }] })
  })
  const ask = {
    study,
    message: 'what should I open?',
    history: [],
    state: initialState(),
    lang: 'en',
  }
  const out = await runModel({
    ...ask,
    settings: { provider: 'ollama', model: 'x' },
  })
  assert.equal(out.text, 'Open a café.')
  assert.equal(out.results[0].name, 'suggest_business')
  assert.ok(asked.every((u) => u.startsWith('http://localhost:11434/v1/')))
  await assert.rejects(
    runModel({ ...ask, settings: { provider: 'https://x', model: 'x' } }),
  )
})

test('the lookup table keeps the fields the page reads', () => {
  for (const c of study.cells)
    for (const k of ['locations', 'is_occupied', 'pop_500m'])
      assert.notEqual(c[k], undefined, `${c.point} has no ${k}`)
  assert.ok(study.cells.filter((c) => c.near_area_ref).length > 300)
})
