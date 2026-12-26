// The questions the page can answer. The chat model, the buttons and the basic
// answers all go through these, so a place is always backed by a pattern.
import {
  AROUND,
  BUSINESSES,
  BUSINESS_KEYS,
  metres,
  placeName,
  pointId,
  toLine,
} from './study.js'

export const initialState = () => ({
  business: null,
  shortlist: [],
  selected: null,
})

// The same business on public maps today, around one place.
function nearbyToday(study, point, business) {
  const away = study.shops
    .filter((s) => s.kind === business)
    .map((s) => metres(s, point))
  const nearest = Math.min(...away)
  return {
    within300: away.filter((d) => d <= 300).length,
    nearest: away.length ? Math.round(nearest / 50) * 50 : null,
  }
}

// How busy a place is, next to the other places in the city.
export const busyness = (n) =>
  n >= 20 ? 'most' : n >= 6 ? 'many' : n >= 2 ? 'some' : 'few'

function pick(study, c, business) {
  const { patterns, score } = c.open[business] || c.full[business]
  const line = study.line({ point: c.point, business })
  return {
    point: c.point,
    business,
    // The stretch of street, for a suggestion. A tapped point has none.
    ...(line && { line }),
    score,
    // Something people can point at comes before "in the area".
    because: patterns
      .map((p) => ({ pattern: p, landmark: c.near[p.near] || null }))
      .sort(
        (a, b) =>
          !!b.landmark - !!a.landmark || b.pattern.times - a.pattern.times,
      ),
    today: nearbyToday(study, c, business),
    locations: c.locations,
    residents500m: c.pop_500m,
  }
}

const ORDERS = {
  best: (a, b) => b.score - a.score || b.locations - a.locations,
  fewer_competitors: (a, b) =>
    a.today.within300 - b.today.within300 || b.score - a.score,
  busy_area: (a, b) => b.locations - a.locations || b.score - a.score,
  more_residents: (a, b) =>
    b.residents500m - a.residents500m || b.score - a.score,
}

// Places for one business. They stay 150 m apart, so the list is not the same
// corner five times.
export function placesFor(study, business, order = 'best', limit = 5) {
  const all = study.spots
    .filter((s) => s.business === business)
    .map((s) => pick(study, study.at(s.point), business))
    .sort(ORDERS[order])
  // Every campus gets a place before one gets a second, unless the person asked
  // for something else.
  const by = (x) => x.because[0].landmark.lon
  if (order === 'best') {
    const turn = new Map(
      all.map((x) => [x, all.find((y) => by(y) === by(x)) !== x]),
    )
    all.sort((a, b) => turn.get(a) - turn.get(b))
  }
  const items = []
  for (const it of all) {
    if (apart(study, it, items, 150)) items.push(it)
    if (items.length === limit) break
  }
  return { business, order, items }
}
const apart = (study, it, others, m) =>
  others.every((x) => metres(study.at(x.point), study.at(it.point)) >= m)

// Two places for each business, the strongest pattern first, by as many
// different campuses as it can.
export function suggest(study, limit = 4) {
  const lists = BUSINESS_KEYS.map((k) => placesFor(study, k).items).sort(
    (a, b) => b[0].because[0].pattern.times - a[0].because[0].pattern.times,
  )
  const items = []
  const used = (x) =>
    items.filter((y) => y.because[0].landmark.lon === x.because[0].landmark.lon)
      .length
  for (const list of lists)
    for (let i = 0; i < 2 && list.length; i++) {
      const next = list.reduce((a, b) => (used(b) < used(a) ? b : a))
      items.push(next)
      list.splice(list.indexOf(next), 1)
    }
  return { items: items.slice(0, limit) }
}

// What could open at one place, or the closest street with an answer.
export function fitsHere(study, id) {
  const c = study.at(id)
  const items = Object.keys(c.open)
    .map((k) => pick(study, c, k))
    .sort((a, b) => b.because[0].pattern.times - a.because[0].pattern.times)
  // Where a pattern already shows, the strongest and best known first.
  const full = Object.keys(c.full)
    .map((k) => pick(study, c, k))
    .sort(
      (a, b) =>
        b.because[0].pattern.times - a.because[0].pattern.times ||
        b.today.within300 - a.today.within300,
    )
  if (items.length) return { point: id, items, full }
  // Then one of those in a quieter street, by the same landmark if it can.
  const away = (s) => metres(study.at(s.point), c)
  const by = study.spots.filter((s) => {
    const top = full.find((f) => f.business === s.business)
    const { pattern, landmark } = top?.because[0] || {}
    const l = study.at(s.point).near[pattern?.near]
    return l && l.lon === landmark?.lon && l.lat === landmark?.lat
  })
  const alike = study.spots.filter((s) =>
    full.some((f) => f.business === s.business),
  )
  const rivals = (s) => study.at(s.point).open[s.business].rivals
  const nearer = (a, b) => away(a) - away(b)
  // By the same campus the quietest wins, otherwise the closest.
  const [next] = by.length
    ? by.sort((a, b) => rivals(a) - rivals(b) || nearer(a, b))
    : [...(alike.length ? alike : study.spots)].sort(nearer)
  return {
    point: id,
    items,
    full,
    closest: {
      sameLandmark: by.includes(next),
      metres: Math.max(50, Math.round(away(next) / 50) * 50),
      ...pick(study, study.at(next.point), next.business),
    },
  }
}

const patternsFor = (study, business) => ({
  business: business || null,
  items: study.patterns
    .filter((p) => !business || p.business === business)
    .sort((a, b) => b.times - a.times),
  cities: study.cities,
  checked: study.checked,
  sizes: study.sizes,
})

export function details(study, id) {
  const c = study.at(id)
  const today = {}
  for (const s of study.shops)
    if (metres(s, c) <= AROUND && BUSINESSES[s.kind])
      today[s.kind] = (today[s.kind] || 0) + 1
  return {
    point: id,
    locations: c.locations,
    residents500m: c.pop_500m,
    roadMetres: c.dist_road_m == null ? null : Math.round(c.dist_road_m),
    steep: c.slope_deg > 12,
    today,
    fits: Object.keys(c.open).map((k) => pick(study, c, k)),
    full: fitsHere(study, id).full,
  }
}

// Names are typed in many ways: with or without "al-", hamza or "street".
const foldName = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^a-z0-9\u0621-\u064a]+/g, ' ')
    .split(' ')
    .map((w) => w.replace(/^ال(?=..)/, ''))
    .filter(
      (w) => w && !['al', 'el', 'street', 'st', 'شارع', 'the'].includes(w),
    )
    .join(' ')

// Finds a point for a name: on the street, at the landmark, or in the area.
export function findPlace(study, name, limit = 3) {
  const q = foldName(name)
  if (q.length < 3) return { error: 'unknown_place' }
  const same = (s) => s && ` ${foldName(s)} `.includes(` ${q} `)
  const named = (x) => same(x.en) || same(x.ar)
  const streets = study.streets.filter(named)
  const at = ([lng, lat]) => study.at(pointId({ lng, lat }))
  const busiest = (list) =>
    list.filter(Boolean).sort((a, b) => b.locations - a.locations)
  let found
  if (streets.length) {
    // Where something could open on that street, then its busiest part.
    const on = (c) =>
      streets.some((s) => toLine(c, s.line) < 5) && named(c.where.streets[0])
    found = [
      ...study.spots
        .map((s) => ({ c: study.at(s.point), business: s.business }))
        .filter(({ c }) => on(c))
        .sort((a, b) => b.c.open[b.business].score - a.c.open[a.business].score)
        .map((x) => x.c),
      ...busiest(streets.flatMap((s) => s.line.map(at))),
    ]
  } else
    found = busiest([
      ...study.landmarks.filter(named).map((l) => at([l.lon, l.lat])),
      ...study.cells
        .filter(
          (c) =>
            c.is_occupied &&
            parseInt(c.near_area_ref?.match(/~(\d+)/)?.[1]) < 400 &&
            (same(placeName(c, 'en')) || same(placeName(c, 'ar'))),
        )
        .map((c) => at([c.lon, c.lat])),
    ])
  const items = []
  for (const c of found) {
    if (items.length === limit) break
    if (apart(study, c, items, 300)) items.push({ point: c.point })
  }
  return items.length ? { name, items } : { error: 'unknown_place' }
}

const none = { type: 'object', properties: {} }
const point = {
  type: 'string',
  description: 'The point of a place, exactly as given.',
}
const business = { type: 'string', enum: BUSINESS_KEYS }
export const TOOL_SPECS = [
  {
    name: 'suggest_business',
    description:
      'What to open in Nablus and on which street, for someone who has not chosen a business. Up to two places per business, the strongest pattern first.',
    parameters: none,
  },
  {
    name: 'places_for_business',
    description:
      'The best streets in Nablus to open one kind of business: stretches with the pattern where that business is still missing. Use order for a preference the user states.',
    parameters: {
      type: 'object',
      properties: {
        business,
        order: { type: 'string', enum: Object.keys(ORDERS) },
      },
      required: ['business'],
    },
  },
  {
    name: 'what_fits_here',
    description:
      'What someone could open at one place. If no pattern fits there, returns the closest place where one does. Needs the point of the selected or named place.',
    parameters: { type: 'object', properties: { point }, required: ['point'] },
  },
  {
    name: 'patterns',
    description:
      'The patterns themselves: which businesses are found near what, how often, in how many cities, and how they were checked. For "how do you know", "what works near a university" and similar questions.',
    parameters: { type: 'object', properties: { business } },
  },
  {
    name: 'find_place',
    description:
      'Looks up a street, landmark or neighbourhood the user names, in English or Arabic, and returns points. Use it before what_fits_here or place_details when the place is not in the current context.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string', maxLength: 80 } },
      required: ['name'],
    },
  },
  {
    name: 'place_details',
    description:
      'Facts about one place: how busy it is, who lives around it, the shops on the map today and what fits there. Needs a point.',
    parameters: { type: 'object', properties: { point }, required: ['point'] },
  },
]

const view = (items) => ({
  picks: items.map(({ point, business }) => ({ point, business })),
  fit: items.map((i) => i.point),
})

// Every lookup returns its data and what the map should show with it.
export function runTool(study, name, args = {}) {
  switch (name) {
    case 'suggest_business': {
      const data = suggest(study)
      return { data, view: { ...view(data.items), select: null } }
    }
    case 'places_for_business': {
      const data = placesFor(study, args.business, args.order)
      return { data, view: { ...view(data.items), select: null } }
    }
    case 'what_fits_here': {
      const data = fitsHere(study, args.point)
      const at = data.items.length ? args.point : data.closest.point
      return {
        data,
        view: {
          picks: data.items.length ? [] : [data.closest],
          fit: [args.point, at],
          select: args.point,
        },
      }
    }
    case 'patterns':
      return { data: patternsFor(study, args.business), view: null }
    case 'find_place': {
      const data = findPlace(study, String(args.name))
      return {
        data,
        view: data.error ? null : { fit: data.items.map((i) => i.point) },
      }
    }
    case 'place_details':
      return {
        data: details(study, args.point),
        view: { select: args.point, fit: [args.point] },
      }
  }
}
