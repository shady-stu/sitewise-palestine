// Vocabulary and lookups for the Nablus app.
// Plain ESM so the tools can be tested in Node.

export const DATA_URL = '/palestine/study.json'
// Street names for small areas of the city, from scripts/places.mjs.
export const PLACES_URL = '/palestine-map/places.json'
// What is found near what, from scripts/patterns.py.
export const PATTERNS_URL = '/palestine/patterns.json'
// Stretches of street in Nablus where that is still missing, from
// scripts/spots.mjs.
export const SPOTS_URL = '/palestine/spots.json'
// Street lines, so a tapped point takes the name of the street next to it.
export const LABELS_URL = '/palestine-map/labels.geojson'

// Metres between two places. Good to a metre or two inside one city.
export const metres = (a, b) =>
  Math.hypot((a.lon - b.lon) * 94100, (a.lat - b.lat) * 110900)
// The circle drawn around a tapped point.
export const AROUND = 125

// Businesses with at least one pattern that held up.
export const BUSINESSES = {
  cafes: {
    en: 'cafés',
    one: 'café',
    ar: 'المقاهي',
    arOne: 'مقهى',
    arTwo: 'مقهيين',
    arFew: 'مقاهي',
  },
  restaurants: {
    en: 'restaurants',
    one: 'restaurant',
    ar: 'المطاعم',
    arOne: 'مطعم',
    arTwo: 'مطعمين',
    arFew: 'مطاعم',
  },
}
export const BUSINESS_KEYS = Object.keys(BUSINESSES)

// The "near what" of a pattern: [one, many] in each language.
export const LANDMARKS = {
  university: {
    en: ['a university', 'universities'],
    ar: ['جامعة', 'الجامعات'],
  },
}

// Arabic for the OpenStreetMap neighbourhood names in study.json.
const PLACES = {
  'Nablus - City Center': 'مركز مدينة نابلس',
  'Old City': 'البلدة القديمة',
  'Al Ein Camp': 'مخيم العين',
  'Rafidia Al-Balad': 'رفيديا البلد',
  'Al-Dahiah': 'الضاحية',
  'Al Makhfiyah': 'المخفية',
  'Industrial Area': 'المنطقة الصناعية',
  'Employee Area': 'منطقة الموظفين',
  'Al Amriyah': 'العامرية',
}

export function placeName(place, lang = 'en') {
  const ref = place?.near_area_ref
  if (!ref) return ''
  const name = ref.replace(/\s*\(.*$/, '')
  return lang === 'ar' ? PLACES[name] || name : name.replace('Nablus - ', '')
}

const DIRECTIONS = {
  n: ['north', 'شمال'],
  ne: ['northeast', 'شمال شرق'],
  e: ['east', 'شرق'],
  se: ['southeast', 'جنوب شرق'],
  s: ['south', 'جنوب'],
  sw: ['southwest', 'جنوب غرب'],
  w: ['west', 'غرب'],
  nw: ['northwest', 'شمال غرب'],
}

// What a person would call this spot: its main street or landmark.
export function placeTitle(place, lang = 'en') {
  const s = place?.where?.streets?.[0]
  if (s) return s[lang]
  const near = place?.where?.near
  if (near) return lang === 'ar' ? `قرب ${near.ar}` : `Near ${near.en}`
  const name = placeName(place, lang)
  if (name) return lang === 'ar' ? `قرب ${name}` : `Near ${name}`
  return lang === 'ar' ? 'أطراف نابلس' : 'Edge of Nablus'
}

// The same name inside a sentence: "around Al-Amriyah".
export const placeBare = (place, lang = 'en') =>
  placeTitle(place, lang).replace(/^(Near|قرب) /, '')

// Second line: the cross street and how far it is from the centre.
export function placeSub(place, lang = 'en') {
  const w = place?.where
  const ar = lang === 'ar'
  // A name known only in Arabic keeps its own direction inside English.
  const name = w.streets[1]?.[lang]
  const second =
    !ar && /[\u0600-\u06ff]/.test(name) ? `\u2068${name}\u2069` : name
  const km = (w.centre / 1000).toFixed(1).replace('.0', '')
  const [en, arabic] = DIRECTIONS[w.dir]
  const centre =
    w.centre < 300
      ? ar
        ? 'بوسط البلد'
        : 'in the city centre'
      : w.centre < 1000
        ? ar
          ? `${w.centre} م ${arabic} وسط البلد`
          : `${w.centre} m ${en} of the centre`
        : ar
          ? `${km} كم ${arabic} وسط البلد`
          : `${km} km ${en} of the centre`
  if (!second) return centre.charAt(0).toUpperCase() + centre.slice(1)
  return ar ? `جنب ${second} · ${centre}` : `By ${second} · ${centre}`
}

const CENTRE = { lon: 35.260754, lat: 32.221134 }
const COMPASS = ['e', 'ne', 'n', 'nw', 'w', 'sw', 's', 'se']

// How far a point is from a street line.
export function toLine(point, line) {
  let best = Infinity
  const at = ([lon, lat]) => [
    (lon - point.lon) * 94100,
    (lat - point.lat) * 110900,
  ]
  let [ax, ay] = at(line[0])
  for (const next of line.slice(1)) {
    const [bx, by] = at(next)
    const [dx, dy] = [bx - ax, by - ay]
    const t = -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)
    const s = Math.max(0, Math.min(1, t))
    best = Math.min(best, Math.hypot(ax + s * dx, ay + s * dy))
    ;[ax, ay] = [bx, by]
  }
  return best
}

// Metres to a pin or to the edge of a building or campus. Inside is 0.
function toLandmark(point, { lon, lat, shape }) {
  if (!shape || shape.length < 3) return metres(point, { lon, lat })
  let inside = false
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape.at(i - 1)
    if (
      ay > point.lat !== by > point.lat &&
      point.lon < ((bx - ax) * (point.lat - ay)) / (by - ay) + ax
    )
      inside = !inside
  })
  return inside ? 0 : toLine(point, [...shape, shape[0]])
}

// Street names and position, measured from the point itself.
function wherePoint(streets, point, area) {
  const near = new Map()
  for (const { en, ar, line } of streets) {
    const d = toLine(point, line)
    if (d <= 200 && d < (near.get(ar)?.d ?? Infinity))
      near.set(ar, { d, en: en || ar, ar })
  }
  // Few people know a street by its number, so a real name comes first.
  const numbered = (s) => /\d/.test(s.en + s.ar)
  const names = [...near.values()]
    .sort((a, b) => numbered(a) - numbered(b) || a.d - b.d)
    .slice(0, 2)
  const away = metres(point, CENTRE)
  const angle = Math.atan2(
    (point.lat - CENTRE.lat) * 110900,
    (point.lon - CENTRE.lon) * 94100,
  )
  return {
    ...area.where,
    ...(names.length && { streets: names.map(({ en, ar }) => ({ en, ar })) }),
    centre: Math.round(away / 100) * 100,
    dir: COMPASS[(Math.round(angle / (Math.PI / 4)) + 8) % 8],
  }
}

// A place is any point on the map, "35.24519,32.22081", and everything about it
// is measured from there. The 2017 census comes as totals around points 50 m
// apart, and only near the landmarks of a pattern.
const POINT = /^35\.\d{1,6},32\.\d{1,6}$/
export const pointId = ({ lng, lat }) => `${lng.toFixed(5)},${lat.toFixed(5)}`

// The university a point is by, as patterns.json names it.
export const limitKey = ({ university: l }) => `${l.lon},${l.lat}`

function placeAt(study, raw, id) {
  if (!POINT.test(id)) return undefined
  const [lon, lat] = id.split(',').map(Number)
  const point = { lon, lat }
  const off = (c) =>
    Math.max(Math.abs(c.lon - lon) * 94100, Math.abs(c.lat - lat) * 110900)
  // The small area it falls in has the residents, slope and area name.
  const area = study.cells.reduce((a, b) => (off(b) < off(a) ? b : a))
  if (off(area) > 130) return undefined
  const near = {}
  for (const l of study.landmarks.filter((l) => LANDMARKS[l.kind])) {
    const d = toLandmark(point, l)
    if (d < (near[l.kind]?.exact ?? 700))
      near[l.kind] = { metres: Math.round(d / 10) * 10, exact: d, ...l }
  }
  const open = {}
  // The pattern is here and so is the business, many times over.
  const full = {}
  const [, , in2017 = 0, had = []] =
    raw.around.find(
      ([lon, lat]) =>
        Math.abs(lon - point.lon) * 94100 <= 26 &&
        Math.abs(lat - point.lat) * 110900 <= 26,
    ) || []
  const busy = (m) =>
    raw.busy.filter(([lon, lat]) => metres(point, { lon, lat }) <= m).length
  const active = in2017 >= raw.active.census || busy(250) >= raw.active.maps
  // How many businesses this busy have one of these close by.
  const usual = (business) => {
    const all = raw.usual[business]
    const step = Math.round(2 * Math.log2(Math.max(in2017, 1)))
    return all[Math.min(step, all.length - 1)]
  }
  for (const business of BUSINESS_KEYS) {
    const patterns = study.patterns.filter(
      (p) => p.business === business && near[p.near]?.exact <= p.metres,
    )
    const within = (list, m) =>
      list.filter((s) => s.kind === business && metres(s, point) <= m).length
    const rivals = within(study.shops, 300)
    if (!patterns.length) continue
    const limit = raw.limits[business]?.[limitKey(near)] ?? raw.rivals
    if (rivals > limit) full[business] = { patterns, rivals }
    else if (
      active &&
      !had.includes(business) &&
      !within(study.shops, AROUND) &&
      !within(study.unsure, AROUND)
    )
      open[business] = {
        patterns,
        rivals,
        score: patterns.reduce((a, p) => a * p.times, usual(business)),
      }
  }
  // Shown only when a pattern here rests on it, and close enough to point at.
  const used = [open, full].flatMap((x) =>
    Object.values(x).flatMap((o) => o.patterns),
  )
  for (const [kind, l] of Object.entries(near))
    if (!used.some((p) => p.near === kind && l.exact <= p.metres))
      delete near[kind]
  return {
    ...area,
    point: id,
    lon,
    lat,
    near,
    open,
    full,
    // Everything on today's maps this close, to say how busy it is.
    locations: busy(AROUND),
    where: wherePoint(study.streets, point, area),
  }
}

// `cells` are small areas of the city, 250 m apart. They carry neighbourhood
// names, slopes and residents. No pattern uses them.
export function indexStudy(study, places, patterns, labels, spots) {
  const landmarks = patterns.landmarks.map(
    ([kind, ar, en, lon, lat, shape]) => ({ kind, ar, en, lon, lat, shape }),
  )
  const cells = study.cells.map((c) => ({ ...c, where: places[c.cell] }))
  const shops = patterns.shops.map(([kind, name, lon, lat]) => ({
    kind,
    name,
    lon,
    lat,
  }))
  const out = {
    cells,
    landmarks,
    // Suggested stretches of street, the best first for each business. `point`
    // is the point in the middle.
    spots: spots.map(([business, point, line]) => ({ business, point, line })),
    streets: labels.features
      .filter((f) => f.properties.kind === 'street')
      .map((f) => ({ ...f.properties, line: f.geometry.coordinates })),
    unsure: patterns.unsure.map(([kind, lon, lat]) => ({ kind, lon, lat })),
    patterns: patterns.patterns,
    cities: patterns.cities,
    census: patterns.census,
    checked: patterns.checked,
    sizes: patterns.sizes,
    shops,
  }
  const lines = new Map(out.spots.map((s) => [s.business + s.point, s.line]))
  out.line = (it) => lines.get(it.business + it.point)
  // The same points are asked for on every redraw.
  const seen = new Map()
  out.at = (id) => {
    if (!id) return undefined
    if (!seen.has(id)) {
      if (seen.size > 5000) seen.clear()
      seen.set(id, placeAt(out, patterns, id))
    }
    return seen.get(id)
  }
  return out
}

// The map frame around these places, with some room.
export function bounds(places) {
  const lons = places.map((p) => p.lon)
  const lats = places.map((p) => p.lat)
  const [dx, dy] = [AROUND / 94100, AROUND / 110900]
  return [
    [Math.min(...lons) - dx, Math.min(...lats) - dy],
    [Math.max(...lons) + dx, Math.max(...lats) + dy],
  ]
}
