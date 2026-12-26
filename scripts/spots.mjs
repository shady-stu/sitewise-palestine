// Where in Nablus the patterns are missing their business: walks every named
// street and keeps the stretches where something fits.
//
//   node scripts/spots.mjs
//
// Every 10 m is judged by study.at, the same rules as a tapped point. A
// suggestion is at most 150 m of street on which the reason holds throughout.
// Writes spots.json, opportunities.csv and opportunities.geojson, and the
// `limits` of patterns.json.
import { readFileSync, writeFileSync } from 'node:fs'
import {
  BUSINESS_KEYS,
  indexStudy,
  metres,
  limitKey,
  placeTitle,
  pointId,
  toLine,
} from '../src/study.js'

const at = (p) => new URL('../public/' + p, import.meta.url)
const read = (p) => JSON.parse(readFileSync(at(p)))
const STEP = 10
const REACH = 75 // metres each way from the middle of a suggestion
const SHORTEST = 40

// How many of the same business a street may have within 300 m. A big campus
// carries more than others, so one that is full everywhere takes the number at
// its quietest stretch, by business and landmark.
const patterns = read('palestine/patterns.json')
patterns.limits = {}
const index = () =>
  indexStudy(
    read('palestine/study.json'),
    read('palestine-map/places.json'),
    patterns,
    read('palestine-map/labels.geojson'),
    [],
  )
let study = index()
const kinds = new Set(patterns.patterns.map((p) => p.near))
const marks = study.landmarks.filter((l) => kinds.has(l.kind))
const MOST = 20

// Points every few metres along a line, its corners included.
function walk(line) {
  const out = []
  line.slice(1).forEach(([lon, lat], i) => {
    const [a, b] = line[i]
    const n = Math.max(
      1,
      Math.ceil(metres({ lon: a, lat: b }, { lon, lat }) / STEP),
    )
    for (let k = i ? 1 : 0; k <= n; k++)
      out.push([a + ((lon - a) * k) / n, b + ((lat - b) * k) / n])
  })
  let along = 0
  return out.map(([lon, lat], i) => {
    if (i)
      along += metres({ lon, lat }, { lon: out[i - 1][0], lat: out[i - 1][1] })
    const place = study.at(pointId({ lng: lon, lat }))
    return { along, place }
  })
}

function findSpots() {
  const spots = []
  for (const street of study.streets) {
    // Nobody knows "Street 17" by that name.
    if (/\d/.test(street.en + street.ar)) continue
    // Too far from every landmark to matter.
    if (!marks.some((l) => toLine(l, street.line) < 1000)) continue
    const points = walk(street.line)
    for (const business of BUSINESS_KEYS) {
      const why = (p) => {
        const o = p.place?.open[business]
        return o && o.score.toFixed(4) + o.patterns.map((x) => x.id)
      }
      // Stretches with one and the same reason.
      const runs = []
      points.forEach((p, i) => {
        const w = why(p)
        if (!w) return
        if (i && w === why(points[i - 1])) runs.at(-1).push(p)
        else runs.push([p])
      })
      for (const run of runs) {
        const start = run[0].along
        const length = run.at(-1).along - start
        if (length < SHORTEST) continue
        const parts = Math.ceil(length / (2 * REACH))
        for (let k = 0; k < parts; k++) {
          const [from, to] = [k, k + 1].map((x) => start + (length * x) / parts)
          const part = run.filter((p) => p.along >= from && p.along <= to)
          const half = (from + to) / 2
          const off = (p) =>
            Math.abs(p.along - half) +
            // Named after its own street, not the one it crosses.
            (p.place.where.streets[0].ar === street.ar ? 0 : 1000)
          const middle = part.reduce((a, b) => (off(b) < off(a) ? b : a))
          if (part.length < 2 || off(middle) > 1000) continue
          // Some streets are in the map data twice.
          const same = (s) =>
            s.business === business && s.point === middle.place.point
          if (spots.some(same)) continue
          spots.push({
            business,
            point: middle.place.point,
            line: part.map((p) => [p.place.lon, p.place.lat]),
          })
        }
      }
    }
  }
  return spots
}

let spots = findSpots()
for (let most = patterns.rivals + 1; most <= MOST; most++) {
  const served = new Set(
    spots.map((s) => s.business + limitKey(study.at(s.point).near)),
  )
  const full = marks.flatMap((l) =>
    BUSINESS_KEYS.filter((b) => !served.has(b + limitKey({ [l.kind]: l }))).map(
      (b) => [b, limitKey({ [l.kind]: l })],
    ),
  )
  if (!full.length) break
  for (const [b, key] of full) (patterns.limits[b] ??= {})[key] = most
  study = index()
  spots = findSpots()
}
// One that never got a place keeps the usual number.
for (const list of Object.values(patterns.limits))
  for (const [key, n] of Object.entries(list)) if (n === MOST) delete list[key]
study = index()
spots.sort(
  (a, b) =>
    BUSINESS_KEYS.indexOf(a.business) - BUSINESS_KEYS.indexOf(b.business) ||
    study.at(b.point).open[b.business].score -
      study.at(a.point).open[a.business].score,
)

const rows = spots.map(({ business, point }) => {
  const c = study.at(point)
  const o = c.open[business]
  return {
    business,
    street: placeTitle(c, 'en'),
    street_ar: placeTitle(c, 'ar'),
    lon: c.lon,
    lat: c.lat,
    near: o.patterns.map((p) => p.near).join(' + '),
    score: +o.score.toFixed(4),
    same_business_within_300m: o.rivals,
  }
})
const names = Object.keys(rows[0])
const quote = (v) => (/[",]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)
const save = (name, text) => writeFileSync(at('palestine/' + name), text)
save('patterns.json', JSON.stringify(patterns))
save(
  'opportunities.csv',
  [names, ...rows.map((r) => names.map((n) => quote(r[n])))]
    .map((r) => r.join(',') + '\n')
    .join(''),
)
save(
  'opportunities.geojson',
  JSON.stringify({
    type: 'FeatureCollection',
    features: spots.map(({ line }, i) => ({
      type: 'Feature',
      properties: rows[i],
      geometry: { type: 'LineString', coordinates: line },
    })),
  }),
)
save(
  'spots.json',
  JSON.stringify(spots.map((s) => [s.business, s.point, s.line])),
)
console.log(
  'street spots',
  spots.length,
  Object.fromEntries(
    BUSINESS_KEYS.map((k) => [k, spots.filter((s) => s.business === k).length]),
  ),
)
