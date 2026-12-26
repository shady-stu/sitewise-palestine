import { test, expect, devices } from '@playwright/test'

// Run against a server started without .env, for example
// PORT=5431 node server/app.js. TEST_URL points the tests elsewhere.
const base = process.env.TEST_URL || 'http://127.0.0.1:5431'
const page = (lang = 'en') => `${base}/?lang=${lang}`
const last = (p) => p.locator('article.nb-assistant').last()

// Draws the map on the graphics chip. In software each page takes seconds.
test.use({ launchOptions: { args: ['--use-gl=angle'] } })

test.beforeEach(async ({ page: p, context }) => {
  p.on('pageerror', (err) => {
    throw err
  })
  // Offline: only the local server may answer. The street basemap fails quietly.
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    return url.origin === new URL(base).origin
      ? route.continue()
      : route.abort()
  })
})

async function ask(p, text) {
  await p.getByRole('textbox').fill(text)
  await expect(p.locator('.nb-send')).toBeEnabled()
  await p.keyboard.press('Enter')
  await expect(p.getByRole('textbox')).toHaveValue('')
  await expect(p.locator('.nb-busy')).toHaveCount(0)
}

// Plays the server's AI chat. Each reply is a list of stream events.
async function mockAI(p, ...replies) {
  const bodies = []
  await p.route('**/api/chat', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { ready: true } })
    bodies.push(route.request().postDataJSON())
    const reply = replies.shift()
    if (!reply) return route.fulfill({ status: 500, json: { error: 'down' } })
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: reply.map((e) => JSON.stringify(e) + '\n').join(''),
    })
  })
  return bodies
}
const done = (text, ...calls) => [
  { type: 'delta', text },
  { type: 'done', text, calls },
]

async function ready(p, lang) {
  await p.goto(page(lang))
  await expect(p.locator('.nb-map')).toHaveAttribute('data-ready', 'true', {
    timeout: 20000,
  })
}

// Taps the real map canvas.
async function tap(p, at) {
  const point = await p.locator('.nb-map').evaluate((el, at) => {
    el.map.jumpTo({ center: at, zoom: 16.5 })
    const { x, y } = el.map.project(at)
    return { x, y }
  }, at)
  await p.locator('.nb-map canvas').click({ position: point })
  return at
}
const CAMPUS = [35.24663, 32.22087]
const TECHNICAL = /35\.\d{3}|score|undefined|NaN/i

test('a first-time visitor asks what to open and gets a business, a place and a reason', async ({
  page: p,
}) => {
  const bodies = await mockAI(
    p,
    done('Open a café around University Street.', {
      name: 'suggest_business',
      args: {},
    }),
    done('Open it on Zawata street.', {
      name: 'places_for_business',
      args: { business: 'cafes', order: 'fewer_competitors' },
    }),
  )
  await ready(p, 'en')
  await expect(p).toHaveTitle(/Sitewise Palestine.*Nablus/)
  await expect(
    p.getByRole('heading', { name: 'What should I open in Nablus?' }),
  ).toBeVisible()
  await expect(p.locator('.nb-shops button')).toHaveCount(2)
  await expect(p.locator('.nb-top-actions button')).toHaveCount(2)
  await p
    .getByRole('button', { name: 'Suggest a business and a place' })
    .click()
  const answer = last(p)
  await expect(answer).toContainText('Open a café around University Street.')
  const rows = answer.locator('.nb-place-row')
  await expect(rows).toHaveCount(4)
  await expect(p.locator('.nb-pin')).toHaveCount(4)
  // The number sits inside its circle.
  const num = await rows.first().locator('.nb-num').boundingBox()
  expect(num.width).toBeGreaterThan(20)
  await expect(rows.first()).toContainText(
    'An-Najah University, old campus, 190 m away',
  )
  await expect(answer).not.toContainText(TECHNICAL)
  expect(bodies[0]).toMatchObject({
    message: 'What should I open, and where?',
    language: 'en',
  })

  await rows.first().click()
  const card = p.locator('.nb-spot')
  await expect(card).toContainText('Open here: café')
  await expect(card).toContainText(
    'Cafés are found near universities 67% more often than in similar places',
  )
  await expect(card).not.toContainText(TECHNICAL)
  await expect(card.getByRole('link', { name: /Google Maps/ })).toHaveAttribute(
    'href',
    /query=32\.\d+,35\.\d+/,
  )

  await ask(p, 'A café with fewer rivals')
  await expect(last(p).locator('.nb-place-row').first()).toContainText(
    'No café within 300 m yet',
  )
  expect(bodies[1].history).toHaveLength(2)
  expect(bodies[1].state).toMatchObject({
    business: null,
    selected: expect.stringMatching(/^35\.\d+,32\.\d+$/),
  })
  await expect(p.locator('.nb-maphint')).toContainText('cafés today')
})

test('someone who knows the business gets places, with and without AI', async ({
  page: p,
}) => {
  await ready(p, 'en')
  await expect(p.locator('.nb-ai-off')).toBeVisible()
  await p.locator('.nb-shops button', { hasText: 'Restaurant' }).click()
  await expect(last(p)).toContainText('Open a restaurant on')
  await expect(last(p).locator('.nb-place-row')).toHaveCount(3)
  await expect(last(p)).not.toContainText(TECHNICAL)
  await ask(p, 'I want to open a café')
  await expect(last(p).locator('.nb-place-row')).toHaveCount(5)
  await p
    .locator('.nb-suggest button', { hasText: 'fewer competitors' })
    .click()
  await expect(last(p)).toContainText('No café within 300 m yet')
  await ask(p, 'I want to open a gym')
  await expect(last(p)).toContainText("I don't suggest places")
  await expect(last(p).locator('.nb-place-row')).toHaveCount(0)

  await p.goto(page('ar'))
  await p.getByRole('button', { name: 'من جديد' }).click()
  await expect(p.locator('html')).toHaveAttribute('dir', 'rtl')
  await p.locator('.nb-shops button', { hasText: 'مقهى' }).click()
  await expect(last(p)).toHaveAttribute('dir', 'rtl')
  await expect(last(p)).toContainText('بنصحك تفتح مقهى عند شارع الجامعة')
  await expect(last(p).locator('.nb-place-row').first()).toContainText(
    'جامعة النجاح، الحرم القديم على بعد 190 متر',
  )
})

test('a tapped place says what fits there', async ({ page: p }) => {
  await ready(p, 'en')
  await p.getByRole('button', { name: 'What fits a place I pick?' }).click()
  await expect(p.locator('.nb-picking')).toBeVisible()
  await tap(p, CAMPUS)
  await expect(p.locator('.nb-picking')).toHaveCount(0)
  await expect(last(p)).toContainText(
    /Open a café (on|around) University Street/,
  )
  await expect(last(p)).not.toContainText(TECHNICAL)
  await p.locator('.nb-spot').getByRole('button', { name: 'Close' }).click()
  await expect(p.locator('.nb-spot')).toHaveCount(0)
  // Without the question, a tap just opens the place.
  await tap(p, [35.2715, 32.2212])
  await expect(p.locator('.nb-spot')).toContainText('Abu Bakr Street')
  await expect(p.locator('article.nb-assistant')).toHaveCount(1)
})

test('next to the busy new campus the answer names it and a quieter street', async ({
  page: p,
}) => {
  await ready(p, 'ar')
  await p.getByRole('button', { name: 'شو بيزبط بمكان أختاره؟' }).click()
  await tap(p, [35.2198, 32.227])
  await expect(last(p)).toContainText('جامعة النجاح، الحرم الجديد على بعد')
  await expect(last(p)).toContainText(/11 مقهى و14 مطعم ضمن 300 متر/)
  await expect(last(p)).toContainText('شارع الجنيد')
  await expect(last(p)).not.toContainText('ما طلع إشي')
  // The campus is drawn as an area, not only as a dot.
  const areas = await p
    .locator('.nb-map')
    .evaluate(
      async (el) => (await el.map.getSource('campus').getData()).features,
    )
  expect(areas).toHaveLength(1)
  const card = p.locator('.nb-spot')
  await expect(card).toContainText('جامعة النجاح، الحرم الجديد')
  await expect(card).toContainText('من أكثر المناطق حركة')
})

test('the circle is drawn around the exact point that was tapped', async ({
  page: p,
}) => {
  await ready(p, 'ar')
  // How far the drawn circle's centre is from the tap, in metres.
  const miss = (at) =>
    p.locator('.nb-map').evaluate(async (el, [lon, lat]) => {
      const { features } = await el.map.getSource('spots').getData()
      const drawn = features.filter((f) => f.geometry.type === 'Polygon')
      const away = drawn.map((f) => {
        const ring = f.geometry.coordinates[0].slice(1)
        const mean = (i) => ring.reduce((a, c) => a + c[i], 0) / ring.length
        return Math.hypot((mean(0) - lon) * 94100, (mean(1) - lat) * 110900)
      })
      return Math.min(...away)
    }, at)
  const first = await tap(p, [35.2221, 32.2268])
  await expect(p.locator('.nb-spot')).toBeVisible()
  await expect(p.locator('.nb-point')).toHaveCount(1)
  await expect.poll(() => miss(first)).toBeLessThan(15)
  await p.locator('.nb-spot .nb-icon').click()

  await p.getByRole('button', { name: 'شو بيزبط بمكان أختاره؟' }).click()
  const second = await tap(p, [35.2206, 32.225])
  await expect(last(p)).toBeVisible()
  await expect.poll(() => miss(second)).toBeLessThan(15)

  // Suggestions are stretches of street, and a tap on one opens it.
  await p.getByRole('button', { name: 'من جديد' }).click()
  await ask(p, 'بدي أفتح مقهى')
  await expect(p.locator('.nb-pin')).toHaveCount(5)
  const lines = await p.locator('.nb-map').evaluate(async (el) => {
    const { features } = await el.map.getSource('spots').getData()
    return features.map((f) => f.geometry)
  })
  expect(lines.map((l) => l.type)).toEqual(Array(5).fill('LineString'))
  await tap(p, lines[0].coordinates.at(-1))
  await expect(p.locator('.nb-pin-on')).toHaveCount(1)
})

test('an AI failure is stated and a basic answer takes over', async ({
  page: p,
}) => {
  await mockAI(p)
  await ready(p, 'en')
  await p.locator('.nb-shops button', { hasText: 'Restaurant' }).click()
  await expect(last(p).locator('.nb-notice')).toContainText(
    'The AI did not answer',
  )
  await expect(last(p).locator('.nb-place-row')).toHaveCount(3)
})

test('the methods and the result tables can be downloaded', async ({
  request,
}) => {
  for (const file of [
    'methods.md',
    'patterns.csv',
    'opportunities.csv',
    'opportunities.geojson',
  ])
    expect((await request.get(`${base}/palestine/${file}`)).status()).toBe(200)
})

test('how do you know shows the patterns, and a reload keeps the conversation', async ({
  page: p,
}) => {
  await ready(p, 'en')
  await p.locator('.nb-shops button', { hasText: 'Café' }).click()
  await ask(p, 'How do you know?')
  await expect(last(p).locator('.nb-bars li')).toHaveCount(2)
  await expect(last(p).locator('.nb-source p').last()).toBeHidden()
  await last(p).locator('.nb-source summary').click()
  await expect(last(p).locator('.nb-source')).toContainText('only 2 stayed')
  await p.reload()
  await expect(p.locator('article.nb-assistant')).toHaveCount(2)
  await expect(p.locator('.nb-pin')).toHaveCount(5)
})

test('a model on this computer answers through the same lookups, or falls back', async ({
  page: p,
}) => {
  const bodies = []
  let down = false
  await p.route('http://localhost:1234/v1/chat/completions', async (route) => {
    if (down) return route.fulfill({ status: 500, body: 'down' })
    const body = route.request().postDataJSON()
    bodies.push(body)
    const reply =
      body.messages.at(-1).role === 'tool'
        ? { content: 'Open a restaurant by the campus.' }
        : {
            content: '',
            tool_calls: [
              {
                id: 'c1',
                type: 'function',
                function: {
                  name: 'places_for_business',
                  arguments: '{"business":"restaurants"}',
                },
              },
            ],
          }
    await route.fulfill({ json: { choices: [{ message: reply }] } })
  })
  await p.goto(page('en'))
  await p.getByRole('button', { name: 'Who answers' }).click()
  await p.getByRole('radio', { name: /LM Studio/ }).check()
  await expect(p.locator('.nb-form input')).toHaveCount(1)
  await p.getByRole('combobox', { name: 'Model' }).fill('test-model')
  await p.getByRole('button', { name: 'Save' }).click()
  await ask(p, 'Where should a restaurant go?')
  await expect(last(p)).toContainText('Open a restaurant by the campus.')
  await expect(last(p).locator('.nb-place-row')).toHaveCount(3)
  expect(bodies[0].tools.map((t) => t.function.name)).toContain(
    'suggest_business',
  )
  down = true
  await ask(p, 'And a café?')
  await expect(last(p).locator('.nb-notice')).toContainText(
    'The AI did not answer',
  )
  await expect(last(p).locator('.nb-place-row')).toHaveCount(5)
})

test('OpenRouter answers on the visitor’s own key, which stays in the tab', async ({
  page: p,
}) => {
  const KEY = 'sk-or-test-1234'
  const own = []
  p.on('request', (r) => {
    if (new URL(r.url()).origin === new URL(base).origin)
      own.push(r.url() + JSON.stringify(r.headers()) + (r.postData() || ''))
  })
  const seen = []
  let status = 200
  await p.route('https://openrouter.ai/api/v1/**', async (route) => {
    const r = route.request()
    const path = new URL(r.url()).pathname
    expect(r.headers().authorization).toBe('Bearer ' + KEY)
    if (path.endsWith('/key'))
      return status === 200
        ? route.fulfill({ json: { data: {} } })
        : route.fulfill({ status, json: { error: {} } })
    if (path.endsWith('/models'))
      return route.fulfill({
        json: {
          data: [
            { id: 'maker/looks-up', supported_parameters: ['tools'] },
            { id: 'maker/only-talks', supported_parameters: ['seed'] },
          ],
        },
      })
    if (status !== 200) return route.fulfill({ status, json: { error: {} } })
    const body = r.postDataJSON()
    seen.push(body)
    const asked = body.messages.at(-1)
    const call = (id, name, args) => ({
      id,
      type: 'function',
      function: { name, arguments: args },
    })
    await route.fulfill({
      json: {
        choices: [
          {
            message:
              asked.content === 'Hello'
                ? { content: 'Hi! What do you want to open?' }
                : asked.role === 'user'
                  ? { content: null, tool_calls: [call('1', 'nothing', '{}')] }
                  : asked.tool_call_id === '1'
                    ? {
                        content: null,
                        tool_calls: [
                          call(
                            '2',
                            'places_for_business',
                            '{"business":"restaurants"}',
                          ),
                        ],
                      }
                    : { content: 'Open a restaurant by the campus.' },
          },
        ],
      },
    })
  })
  await p.goto(page('en'))
  const who = p.getByRole('button', { name: 'Who answers' })
  await expect(who).toContainText('OpenAI')
  await who.click()
  await p.getByRole('radio', { name: /OpenRouter/ }).check()
  await expect(p.getByRole('button', { name: 'Save' })).toBeDisabled()
  await p.getByLabel(/Your OpenRouter key/).fill(KEY)
  status = 401
  await p.getByRole('button', { name: 'Test connection' }).click()
  await expect(p.getByRole('alert')).toContainText('did not accept this key')
  status = 200
  await p.getByRole('button', { name: 'Test connection' }).click()
  await expect(p.locator('.nb-good')).toHaveText('Connected')
  expect(
    await p
      .locator('#nb-models option')
      .evaluateAll((o) => o.map((x) => x.value)),
  ).toEqual(['maker/looks-up'])
  await p.getByRole('combobox', { name: 'Model' }).fill('maker/looks-up')
  await p.getByRole('button', { name: 'Save' }).click()
  await expect(who).toContainText('OpenRouter')

  await ask(p, 'Hello')
  await expect(last(p)).toContainText('What do you want to open?')
  await expect(last(p).locator('.nb-notice')).toHaveCount(0)
  // A wrong lookup is handed back to the model, which corrects itself.
  await ask(p, 'Where should a restaurant go?')
  await expect(last(p)).toContainText('Open a restaurant by the campus.')
  await expect(last(p).locator('.nb-place-row')).toHaveCount(3)
  expect(seen.every((b) => b.model === 'maker/looks-up')).toBe(true)

  await p.reload()
  await expect(who).toContainText('OpenRouter')
  for (const [code, words] of [
    [401, 'did not accept the key'],
    [402, 'no credit left'],
  ]) {
    status = code
    await ask(p, 'And a café?')
    await expect(last(p).locator('.nb-notice')).toContainText(words)
    await expect(last(p).locator('.nb-place-row')).toHaveCount(5)
  }

  expect(await p.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    KEY,
  )
  expect(own.join()).not.toContain(KEY)
  // A new tab has no key, so our own answers.
  await p.evaluate(() => sessionStorage.clear())
  await p.reload()
  await expect(who).toContainText('OpenAI')
})

test('the choice of who answers reads well in Arabic and closes with Escape', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 568 })
  await p.goto(page('ar'))
  await p.getByRole('button', { name: 'مين بجاوب' }).click()
  const box = p.getByRole('dialog', { name: 'مين بجاوب؟' })
  await expect(box.getByRole('radio')).toHaveCount(5)
  await box.getByRole('radio', { name: /Ollama/ }).check()
  await expect(box).toContainText(`OLLAMA_ORIGINS=${new URL(base).origin}`)
  expect(
    await box.evaluate((e) => e.scrollWidth - e.clientWidth),
  ).toBeLessThanOrEqual(1)
  await box.getByRole('button', { name: 'فحص الاتصال' }).click()
  await expect(box.getByRole('alert')).toContainText('Ollama ما ردّ')
  await p.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
})

test('without WebGL the places still show and can be picked', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return /webgl/.test(type) ? null : original.call(this, type, ...args)
    }
  })
  await p.goto(page('en'))
  await p.locator('.nb-shops button', { hasText: 'Café' }).click()
  await expect(p.locator('.nb-svgspot')).toHaveCount(5)
  await p.locator('.nb-svgspot circle').first().click()
  await expect(p.locator('.nb-spot')).toContainText('Open here: café')
  await p.locator('.nb-svgmap rect').click({ position: { x: 250, y: 150 } })
  await expect(p.locator('.nb-svgspot')).toHaveCount(6)
})

test.describe('phone', () => {
  const { defaultBrowserType, ...phone } = devices['iPhone 13']
  test.use(phone)
  test('phone layout switches between chat and map, with the pin in view', async ({
    page: p,
  }) => {
    await ready(p, 'ar')
    await p.locator('.nb-big').click()
    await expect(last(p).locator('.nb-place-row')).toHaveCount(4)
    const width = await p.evaluate(() => [
      document.documentElement.scrollWidth,
      innerWidth,
    ])
    expect(width[0]).toBeLessThanOrEqual(width[1])
    await last(p).locator('.nb-place-row').first().click()
    await expect(p.getByRole('tab', { name: 'الخريطة' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    const card = p.locator('.nb-spot')
    await expect(card).toContainText('شارع الجامعة')
    await expect
      .poll(async () => {
        const pin = await p.locator('.nb-pin-on').boundingBox()
        return (await card.boundingBox()).y - pin.y - pin.height
      })
      .toBeGreaterThan(0)
    await p.getByRole('tab', { name: 'المحادثة' }).click()
    await expect(p.getByRole('textbox')).toBeVisible()
  })
})

test('the smallest screens fit in both directions', async ({ page: p }) => {
  await p.setViewportSize({ width: 320, height: 568 })
  for (const lang of ['en', 'ar']) {
    await p.goto(page(lang))
    await expect(p.locator('.nb-brand')).toBeVisible()
    const brand = await p.locator('.nb-brand').boundingBox()
    const actions = await p.locator('.nb-top-actions').boundingBox()
    expect(
      lang === 'ar'
        ? actions.x + actions.width <= brand.x
        : brand.x + brand.width <= actions.x,
    ).toBeTruthy()
    await ask(p, lang === 'ar' ? 'وين أفتح مقهى؟' : 'Where can a café go?')
    await expect(last(p).locator('.nb-place-row').first()).toBeVisible()
    expect(
      await p
        .locator('.nb-messages')
        .evaluate((e) => e.scrollWidth - e.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
})

test('a new conversation opens the map on Nablus', async ({ page: p }) => {
  await ready(p, 'en')
  const { lng, lat, streets } = await p.locator('.nb-map').evaluate((el) => ({
    ...el.map.getCenter(),
    streets: el.map.getZoom() > 12,
  }))
  expect(Math.abs(lng - 35.25)).toBeLessThan(0.05)
  expect(Math.abs(lat - 32.225)).toBeLessThan(0.05)
  expect(streets).toBe(true)
})

test('the map stands up in 3D and can lie flat', async ({ page: p }) => {
  await ready(p, 'en')
  const map = p.locator('.nb-map')
  const pitch = () => map.evaluate((el) => Math.round(el.map.getPitch()))
  await expect(map).toHaveAttribute('data-tilt', 'true')
  expect(await pitch()).toBeGreaterThan(40)
  await p.getByRole('button', { name: 'Flat map' }).click()
  await expect.poll(pitch).toBe(0)
  await p.reload()
  await expect(p.getByRole('button', { name: '3D map' })).toBeVisible()
  await p.getByRole('button', { name: '3D map' }).click()
  await expect.poll(pitch).toBeGreaterThan(40)
})
