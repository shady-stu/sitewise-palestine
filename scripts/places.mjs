// Offline street map and plain place names for the Nablus page.
// Writes to public/palestine-map: OpenMapTiles vector tiles, label fonts,
// street and neighbourhood labels, and street names for every small area of the
// city listed in study.json.
// Needs internet once. Data © OpenStreetMap contributors (ODbL), via OpenFreeMap.
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

const out = 'public/palestine-map'
const study = JSON.parse(await readFile('public/palestine/study.json'))
const city = JSON.parse(await readFile('scripts/nablus.geojson')).geometry
const meta = await (await fetch('https://tiles.openfreemap.org/planet')).json()

const X = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z)
const Y = (lat, z) =>
  Math.floor(
    (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 2 ** (z - 1),
  )
const [W, S, EE, N] = [35.19, 32.18, 35.325, 32.262]

await rm(`${out}/tiles`, { recursive: true, force: true })
await mkdir(`${out}/tiles`, { recursive: true })
const lines = []
const points = new Map()
const poi = []
for (const z of [11, 12, 13, 14]) {
  const pad = z < 13 ? 0.1 : 0.03
  for (let x = X(W - pad, z); x <= X(EE + pad, z); x++)
    for (let y = Y(N + pad / 2, z); y <= Y(S - pad / 2, z); y++) {
      const r = await fetch(
        meta.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y),
      )
      if (!r.ok) throw Error(`tile ${z}/${x}/${y}: ${r.status}`)
      const buf = new Uint8Array(await r.arrayBuffer())
      await writeFile(`${out}/tiles/${z}-${x}-${y}.pbf`, buf)
      if (z !== 14) continue
      const t = new VectorTile(new PbfReader(buf))
      const each = (k, f) => {
        const l = t.layers[k]
        for (let i = 0; l && i < l.length; i++)
          f(l.feature(i).toGeoJSON(x, y, z))
      }
      each('transportation_name', (f) => {
        const g = f.geometry
        for (const c of g.type === 'LineString'
          ? [g.coordinates]
          : g.coordinates)
          lines.push({ ...f.properties, c })
      })
      each('place', (f) => {
        if (['suburb', 'neighbourhood'].includes(f.properties.class))
          points.set(f.properties.name, f)
      })
      each('poi', (f) => {
        if (f.geometry.type === 'Point' && f.properties.name) poi.push(f)
      })
    }
}
for (const range of [
  '0-255',
  '256-511',
  '1536-1791',
  '8192-8447',
  '64256-64511',
  '64512-64767',
  '65024-65279',
]) {
  const r = await fetch(
    `https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/${range}.pbf`,
  )
  if (!r.ok) throw Error('font ' + range)
  await mkdir(`${out}/fonts/NotoSans`, { recursive: true })
  await writeFile(
    `${out}/fonts/NotoSans/${range}.pbf`,
    new Uint8Array(await r.arrayBuffer()),
  )
}

function inside([x, y]) {
  const rings = city.type === 'Polygon' ? [city.coordinates] : city.coordinates
  return rings.some(([ring]) => {
    let hit = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i]
      const [c, d] = ring[j]
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit
    }
    return hit
  })
}

// OpenStreetMap spells some streets several ways. One spelling per street,
// with an English reading where the map has none.
const names = JSON.parse(await readFile('scripts/street-names.json'))
const clean = (s) => s?.replace(/[\u200e\u200f]/g, '').trim() || ''
function street(p) {
  const raw = clean(p.name)
  if (!raw || /[\u0590-\u05ff]/.test(raw) || names.skip.includes(raw))
    return null
  const known = names.streets[raw] || names.streets[clean(p['name:ar'])]
  if (known) return { ar: known[0], en: known[1] }
  const ar = /[\u0600-\u06ff]/.test(raw) ? raw : clean(p['name:ar'])
  const en = clean(p['name:en']) || (/[a-z]/i.test(raw) ? raw : '')
  return { ar: ar || en, en: en || ar, partial: !ar || !en }
}

const rank = {
  primary: 6,
  trunk: 5,
  secondary: 5,
  tertiary: 4,
  minor: 2,
  service: 1,
  path: 1,
  track: 0,
}
const metres = (a, b) =>
  Math.hypot((a[0] - b[0]) * 94100, (a[1] - b[1]) * 110900)

const labels = []
const seen = new Set()
for (const l of lines) {
  const s = street(l)
  if (!s || rank[l.class] === undefined || !l.c.some(inside)) continue
  const key = JSON.stringify(l.c)
  if (seen.has(key)) continue
  seen.add(key)
  labels.push({
    type: 'Feature',
    properties: {
      kind: 'street',
      en: /[a-z]/i.test(s.en) ? s.en : '',
      ar: s.ar,
      rank: rank[l.class],
    },
    geometry: {
      type: 'LineString',
      coordinates: l.c.map((p) => p.map((v) => +v.toFixed(5))),
    },
  })
}
for (const [raw, f] of points) {
  const known = names.areas[clean(raw)]
  if (!known || !inside(f.geometry.coordinates)) continue
  labels.push({
    type: 'Feature',
    properties: { kind: 'area', ar: known[0], en: known[1] },
    geometry: f.geometry,
  })
}
await writeFile(
  `${out}/labels.geojson`,
  JSON.stringify({ type: 'FeatureCollection', features: labels }),
)

const places = {}
const taken = new Set()
const missing = new Map()
// Busiest first, so the best-known area keeps the landmark's name.
for (const c of [...study.cells].sort(
  (a, b) => (b.locations ?? 0) - (a.locations ?? 0),
)) {
  const hit = ([lon, lat]) =>
    Math.abs(lon - c.lon) * 94100 <= 125 &&
    Math.abs(lat - c.lat) * 110900 <= 125
  const found = new Map()
  for (const l of lines) {
    const s = street(l)
    if (!s) continue
    let len = 0
    for (let i = 1; i < l.c.length; i++) {
      const d = metres(l.c[i - 1], l.c[i])
      const n = Math.max(1, Math.ceil(d / 8))
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n
        if (
          hit(
            [0, 1].map((q) => l.c[i - 1][q] + t * (l.c[i][q] - l.c[i - 1][q])),
          )
        )
          len += d / n
      }
    }
    // Skip a street that only clips a corner.
    if (len < 25) continue
    const landmark = names.landmarks.includes(s.ar)
    const e = found.get(s.ar) || { ...s, weight: 0, len: 0 }
    e.len += len
    e.weight = Math.max(e.weight, landmark ? 9 : (rank[l.class] ?? 0))
    found.set(s.ar, e)
  }
  // Tile edges repeat lines, so cap the length before weighing it.
  const best = [...found.values()].sort(
    (a, b) =>
      b.weight * 100 +
      Math.min(b.len, 250) -
      (a.weight * 100 + Math.min(a.len, 250)),
  )
  if (best[1] && names.landmarks.includes(best[0].ar) && taken.has(best[0].ar))
    [best[0], best[1]] = [best[1], best[0]]
  if (best[0]) taken.add(best[0].ar)
  for (const b of best.slice(0, 2))
    if (b.partial && c.is_occupied)
      missing.set(b.ar + '|' + b.en, (missing.get(b.ar + '|' + b.en) || 0) + 1)
  const here = [c.lon, c.lat]
  let near = null
  if (!best.length)
    for (const l of lines) {
      const s = street(l)
      if (!s) continue
      for (const p of l.c) {
        const m = metres(p, here)
        if (m < 500 && (!near || m < near.m)) near = { m, en: s.en, ar: s.ar }
      }
    }
  places[c.cell] = {
    streets: best.slice(0, 2).map(({ en, ar }) => ({ en, ar })),
    ...(near && { near: { en: near.en, ar: near.ar } }),
  }
}
await writeFile(`${out}/places.json`, JSON.stringify(places))
console.log(labels.length, 'labels;', Object.keys(places).length, 'areas')
console.log(
  'names without one language:',
  [...missing].sort((a, b) => b[1] - a[1]),
)
if (process.argv.includes('--show'))
  for (const c of study.cells.filter((c) => c.is_occupied))
    console.log(
      c.cell,
      places[c.cell].streets.map((s) => `${s.en} / ${s.ar}`).join(' + '),
    )
