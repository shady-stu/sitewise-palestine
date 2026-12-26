import React, { useEffect, useRef, useState } from 'react'
import {
  Map as MapLibre,
  Marker,
  Popup,
  NavigationControl,
  AttributionControl,
  setWorkerUrl,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  AROUND,
  LANDMARKS,
  bounds,
  placeSub,
  placeTitle,
  pointId,
  toLine,
} from './study.js'
import { fitsHere } from './tools.js'
import { WALL, labelLayers, mapStyle, tallBuildings } from './mapStyle.js'
import { cat, ui } from './text.js'

const CREDITS =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, Microsoft · <a href="https://overturemaps.org/" target="_blank" rel="noreferrer">Overture Maps</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · PCBS 2017 (via PMA) · WorldPop 2020 CC BY 4.0 · Copernicus DEM'

const PIN = '#1f5f52'
const SELECTED = '#14231e'
const TILT = 52

setWorkerUrl(workerUrl)
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
// Keeps the viewer's angle, or finishes a turn between flat and 3D that a new
// view would otherwise cut short.
const angle = (m, tilt) =>
  m.isMoving()
    ? { bearing: 0, pitch: tilt ? TILT : 0 }
    : { bearing: m.getBearing(), pitch: m.getPitch() }

function webgl() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

// What the picks on the map are about. A selected pick speaks for itself.
// So does any other open place where something fits.
export function focus(study, view) {
  const on = view.picks.filter((p) => p.point === view.selected)
  const own = !on.length && study?.at(view.selected)
  const [best] = own ? fitsHere(study, view.selected).items : []
  const picks = on.length ? on : best ? [best] : view.picks
  const kinds = [...new Set(picks.map((p) => p.business))]
  return { picks, business: kinds.length === 1 ? kinds[0] : null }
}

const points = (list) => ({
  type: 'FeatureCollection',
  features: list.map(({ lon, lat, ...properties }) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates: [lon, lat] },
  })),
})
// Today's shops of the business being discussed.
const shops = (study, view) => {
  const { business } = focus(study, view)
  return points(study.shops.filter((s) => s.kind === business))
}
// The landmarks the suggestions rest on, and those by the tapped point.
function landmarksOf(study, view) {
  const all = new Map()
  const add = (c, patterns = []) => {
    for (const p of patterns) {
      const l = c.near[p.near]
      if (l) all.set(l.lon + ',' + l.lat, l)
    }
  }
  for (const { point, business } of focus(study, view).picks) {
    const c = study.at(point)
    add(c, c.open[business]?.patterns)
  }
  const here = study.at(view.selected)
  if (here && !Object.keys(here.open).length)
    for (const { patterns } of Object.values(here.full)) add(here, patterns)
  return [...all.values()]
}
const marks = (study, view, lang) =>
  points(
    landmarksOf(study, view).map((l) => ({
      kind: l.kind,
      lon: l.lon,
      lat: l.lat,
      name: l[lang] || l.ar || l.en || LANDMARKS[l.kind][lang][0],
    })),
  )
// A campus is a whole area, so its outline is drawn too.
const campus = (study, view) => ({
  type: 'FeatureCollection',
  features: landmarksOf(study, view)
    .filter((l) => l.kind === 'university' && l.shape?.length > 2)
    .map((l) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[...l.shape, l.shape[0]]] },
    })),
})
// A suggestion is a stretch of street. A tapped point gets a circle around it.
const shapes = (study, view) =>
  [
    ...view.picks,
    ...(view.picks.some((p) => p.point === view.selected)
      ? []
      : [{ point: view.selected }]),
  ].flatMap((p) => {
    const c = study.at(p.point)
    const on = p.point === view.selected
    const line = study.line(p)
    return c ? [{ c, on, line }] : []
  })
function spots(study, view) {
  return {
    type: 'FeatureCollection',
    features: shapes(study, view).map(({ c, on, line }) => {
      const ring = Array.from({ length: 49 }, (_, i) => {
        const a = (i / 48) * 2 * Math.PI
        return [
          c.lon + (AROUND * Math.cos(a)) / 94100,
          c.lat + (AROUND * Math.sin(a)) / 110900,
        ]
      })
      return {
        type: 'Feature',
        properties: { color: on ? SELECTED : PIN },
        geometry: line
          ? { type: 'LineString', coordinates: line }
          : { type: 'Polygon', coordinates: [ring] },
      }
    }),
  }
}
// Buildings on the suggested street, or in the circle, take its colour.
function tint(study, view) {
  const rules = shapes(study, view).flatMap(({ c, on, line }) => [
    [
      '<',
      [
        'distance',
        line
          ? { type: 'LineString', coordinates: line }
          : { type: 'Point', coordinates: [c.lon, c.lat] },
      ],
      line ? 25 : AROUND,
    ],
    on ? '#4f8577' : '#86bfac',
  ])
  return rules.length ? ['case', ...rules, WALL] : WALL
}
// The part of the city with most of the businesses.
const start = (study) => bounds(study.cells.filter((c) => c.locations >= 15))

// Names come from public maps, so they are never trusted as HTML.
const safe = (s) =>
  String(s).replace(/[&<>"']/g, (x) => `&#${x.charCodeAt(0)};`)
const tip = (title, body) =>
  `<strong>${safe(title)}</strong><span>${safe(body)}</span>`

export default function MapView({ study, view, lang, onSelect, tilt }) {
  const box = useRef(null)
  const map = useRef(null)
  const markers = useRef([])
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const latest = useRef({})
  latest.current = { view, lang, onSelect, tilt }

  useEffect(() => {
    if (!webgl()) {
      setFailed(true)
      return
    }
    let m
    try {
      m = new MapLibre({
        container: box.current,
        style: mapStyle(),
        bounds: start(study),
        fitBoundsOptions: { padding: 30 },
        attributionControl: false,
        pitch: latest.current.tilt ? TILT : 0,
        maxPitch: 70,
        maxZoom: 17,
        minZoom: 11,
      })
    } catch {
      setFailed(true)
      return
    }
    map.current = m
    // Lets browser tests click real map positions.
    box.current.map = m
    const popup = new Popup({
      closeButton: false,
      closeOnClick: false,
      className: 'nb-tip',
      offset: 8,
    })
    m.on('load', () => {
      const { view, lang } = latest.current
      const add = (id, data) => m.addSource(id, { type: 'geojson', data })
      add('campus', campus(study, view))
      m.addLayer({
        id: 'campus',
        type: 'fill',
        source: 'campus',
        paint: { 'fill-color': '#2c5fb3', 'fill-opacity': 0.16 },
      })
      m.addLayer({
        id: 'campus-edge',
        type: 'line',
        source: 'campus',
        paint: { 'line-color': '#2c5fb3', 'line-width': 2 },
      })
      add('spots', spots(study, view))
      m.addLayer({
        id: 'spots',
        type: 'fill',
        source: 'spots',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.2 },
      })
      m.addLayer({
        id: 'spots-edge',
        type: 'line',
        source: 'spots',
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'line-color': ['get', 'color'], 'line-width': 2 },
      })
      const stretch = (id, color, wide) =>
        m.addLayer({
          id,
          type: 'line',
          source: 'spots',
          filter: ['==', ['geometry-type'], 'LineString'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': color,
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              12,
              wide,
              16,
              wide * 2,
            ],
          },
        })
      stretch('stretch-edge', '#ffffff', 8)
      stretch('stretch', ['get', 'color'], 5)
      m.addLayer(tallBuildings)
      const dot = (id, color, small, big) =>
        m.addLayer({
          id,
          type: 'circle',
          source: id,
          paint: {
            'circle-color': color,
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              11,
              small,
              16,
              big,
            ],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 1.4,
          },
        })
      add('shops', shops(study, view))
      dot('shops', '#d2601a', 2, 6)
      add('marks', marks(study, view, lang))
      dot('marks', '#2c5fb3', 3, 8)
      for (const l of labelLayers(lang)) m.addLayer(l)
      m.addLayer({
        id: 'mark-names',
        type: 'symbol',
        source: 'marks',
        minzoom: 13.5,
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['NotoSans'],
          'text-size': 13,
          'text-offset': [0, 0.9],
          'text-anchor': 'top',
          'text-max-width': 9,
        },
        paint: {
          'text-color': '#1f4a92',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2,
        },
      })
      const leave = () => {
        m.getCanvas().style.cursor = ''
        popup.remove()
      }
      m.on('mousemove', (e) => {
        const { lang } = latest.current
        const [dot] = m.queryRenderedFeatures(e.point, {
          layers: ['marks', 'shops'],
        })
        const c = study.at(pointId(e.lngLat))
        // Outside Nablus.
        if (!dot && !c) return leave()
        m.getCanvas().style.cursor = 'pointer'
        const { name, kind } = dot?.properties || {}
        const what =
          dot?.layer.id === 'marks'
            ? LANDMARKS[kind][lang][0]
            : cat(kind, lang, true)
        popup
          .setLngLat(dot ? dot.geometry.coordinates : e.lngLat)
          .setHTML(
            dot
              ? tip(name || what, name ? what : '')
              : tip(placeTitle(c, lang), placeSub(c, lang)),
          )
          .addTo(m)
      })
      m.on('mouseout', leave)
      m.on('click', (e) => {
        const id = pointId(e.lngLat)
        if (!study.at(id)) return
        // On a street that is already marked, that suggestion opens.
        const { view, onSelect } = latest.current
        const drawn = view.picks.find((p) => {
          const line = study.line(p)
          return line && toLine(study.at(id), line) <= 40
        })
        onSelect?.(id, drawn?.point)
      })
      setLoaded(true)
    })
    return () => {
      popup.remove()
      m.remove()
      map.current = null
    }
  }, [study])

  useEffect(() => {
    const m = map.current
    if (!loaded || !m) return
    m.getSource('campus').setData(campus(study, view))
    m.getSource('spots').setData(spots(study, view))
    m.getSource('shops').setData(shops(study, view))
    m.getSource('marks').setData(marks(study, view, lang))
    m.setPaintProperty(
      'buildings-3d',
      'fill-extrusion-color',
      tint(study, view),
    )
    for (const mk of markers.current) mk.remove()
    markers.current = view.picks.map(({ point }, i) => {
      const c = study.at(point)
      const el = document.createElement('button')
      el.className = 'nb-pin' + (view.selected === point ? ' nb-pin-on' : '')
      el.type = 'button'
      el.textContent = String(i + 1)
      el.setAttribute('aria-label', `${i + 1}. ${placeTitle(c, lang)}`)
      el.onclick = (e) => {
        e.stopPropagation()
        latest.current.onSelect?.(point)
      }
      // The open one steps off the street, so the stretch shows.
      const offset = view.selected === point ? [0, -26] : [0, 0]
      return new Marker({ element: el, anchor: 'center', offset })
        .setLngLat([c.lon, c.lat])
        .addTo(m)
    })
    // The exact point that was tapped.
    const c = study.at(view.selected)
    if (c && !view.picks.some((p) => p.point === view.selected)) {
      const el = document.createElement('span')
      el.className = 'nb-point'
      markers.current.push(
        new Marker({ element: el, anchor: 'center' })
          .setLngLat([c.lon, c.lat])
          .addTo(m),
      )
    }
  }, [loaded, view, lang])

  useEffect(() => {
    const m = map.current
    if (!loaded || !m) return
    for (const l of labelLayers(lang))
      m.setLayoutProperty(l.id, 'text-field', ['get', lang])
  }, [loaded, lang])

  // Hills and buildings stand up, or everything lies flat.
  useEffect(() => {
    const m = map.current
    if (!loaded || !m) return
    m.setTerrain(tilt ? { source: 'hills' } : null)
    m.setLayoutProperty('buildings-3d', 'visibility', tilt ? 'visible' : 'none')
    m.setLayoutProperty('buildings', 'visibility', tilt ? 'none' : 'visible')
    const turn = tilt ? 'enable' : 'disable'
    m.dragRotate[turn]()
    m.touchPitch[turn]()
    m.touchZoomRotate[turn + 'Rotation']()
    if (tilt !== m.getPitch() > 0)
      m.easeTo({
        pitch: tilt ? TILT : 0,
        bearing: 0,
        duration: still() ? 0 : 700,
      })
    box.current?.setAttribute('data-tilt', String(tilt))
  }, [loaded, tilt])

  // Controls follow the reading direction.
  useEffect(() => {
    const m = map.current
    if (!loaded || !m) return
    const rtl = lang === 'ar'
    const nav = new NavigationControl({ visualizePitch: true })
    const attrib = new AttributionControl({
      compact: true,
      customAttribution: CREDITS,
    })
    m.addControl(nav, rtl ? 'bottom-left' : 'bottom-right')
    m.addControl(attrib, rtl ? 'bottom-right' : 'bottom-left')
    // On a phone the open credits cover the zoom buttons. The i opens them.
    if (m.getContainer().clientWidth < 500) {
      const box = m.getContainer().querySelector('.maplibregl-ctrl-attrib')
      box?.classList.remove('maplibregl-compact-show')
      box?.removeAttribute('open')
    }
    return () => {
      m.removeControl(nav)
      m.removeControl(attrib)
    }
  }, [loaded, lang])

  useEffect(() => {
    const m = map.current
    if (!loaded || !m || !view.fitKey) return
    if (!view.fit?.length) {
      const small = m.getContainer().clientWidth < 500
      m.fitBounds(start(study), {
        padding: small ? 16 : 36,
        duration: 450,
        ...angle(m, latest.current.tilt),
      })
      return
    }
    const places = [...new Set(view.fit)]
      .map((id) => study.at(id))
      .filter(Boolean)
    if (!places.length) return
    const { clientWidth, clientHeight } = m.getContainer()
    const small = window.innerWidth <= 820
    const open = latest.current.view.selected
    // The card of the open place covers one side, or the bottom on a phone.
    const sheet = small && open ? clientHeight * 0.58 : 0
    const wide = !small && open ? Math.min(390, clientWidth * 0.69) : 0
    const rtl = latest.current.lang === 'ar'
    const move = {
      ...angle(m, latest.current.tilt),
      duration: still() ? 0 : 700,
    }
    if (places.length === 1) {
      m.easeTo({
        ...move,
        center: [places[0].lon, places[0].lat],
        zoom: Math.max(15.6, m.getZoom()),
        offset: [((rtl ? 1 : -1) * wide) / 2, -sheet / 2],
      })
      return
    }
    const base = small || wide ? 25 : 70
    m.fitBounds(bounds(places), {
      ...move,
      padding: {
        top: base + 40,
        bottom: base + sheet,
        left: base + (rtl ? wide : 0),
        right: base + (rtl ? 0 : wide),
      },
      maxZoom: 15.2,
    })
  }, [loaded, view.fitKey])

  if (failed)
    return <SvgMap study={study} view={view} lang={lang} onSelect={onSelect} />
  return (
    <div ref={box} className="nb-map" data-ready={loaded ? 'true' : 'false'} />
  )
}

// Used when WebGL is unavailable. The streets, with taps and suggestions.
function SvgMap({ study, view, lang, onSelect }) {
  const [[w, s], [e, n]] = bounds(study.cells)
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180)
  const W = 1000
  const H = (W * (n - s)) / ((e - w) * k)
  const px = ([x, y]) => [((x - w) / (e - w)) * W, ((n - y) / (n - s)) * H]
  const path = (line) => 'M' + line.map((p) => px(p).join(',')).join('L')
  const tap = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect()
    const id = pointId({
      lng: w + ((ev.clientX - box.left) / box.width) * (e - w),
      lat: n - ((ev.clientY - box.top) / box.height) * (n - s),
    })
    if (study.at(id)) onSelect?.(id)
  }
  return (
    <div className="nb-map nb-svgmap" data-ready="true">
      <svg
        viewBox={`-10 -10 ${W + 20} ${H + 20}`}
        role="img"
        aria-label={ui(lang).subtitle}
      >
        <g fill="none" stroke="#c9cfc8" strokeWidth="2">
          {study.streets.map((x, i) => (
            <path key={i} d={path(x.line)} />
          ))}
        </g>
        <rect width={W} height={H} fill="transparent" onClick={tap} />
        {shapes(study, view).map(({ c, on, line }) => {
          const [x, y] = px([c.lon, c.lat])
          return (
            <g
              key={c.point}
              className="nb-svgspot"
              stroke={on ? SELECTED : PIN}
              fill={on ? SELECTED : PIN}
              onClick={() => onSelect?.(c.point)}
            >
              <title>{placeTitle(c, lang)}</title>
              {line && <path d={path(line)} fill="none" strokeWidth="7" />}
              <circle cx={x} cy={y} r="7" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}
