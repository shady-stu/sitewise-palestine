// Street map of Nablus from local OpenStreetMap tiles, so it needs no internet.
const road = (classes, ...width) => ({
  filter: ['in', ['get', 'class'], ['literal', classes]],
  width: ['interpolate', ['exponential', 1.5], ['zoom'], ...width],
})
const MAIN = road(
  ['motorway', 'trunk', 'primary', 'secondary'],
  11,
  1.2,
  14,
  5,
  17,
  20,
)
const MID = road(['tertiary'], 11, 0.6, 14, 3.4, 17, 14)
const SMALL = road(['minor', 'service'], 12, 0.3, 14, 1.8, 17, 10)
const line = (id, r, color, extra = 0) => ({
  id,
  type: 'line',
  source: 'streets',
  'source-layer': 'transportation',
  filter: r.filter,
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: {
    'line-color': color,
    'line-width': extra
      ? [
          'interpolate',
          ['exponential', 1.5],
          ['zoom'],
          ...r.width.slice(3).map((v, i) => (i % 2 ? v + extra : v)),
        ]
      : r.width,
  },
})

const hills = () => ({
  type: 'raster-dem',
  tiles: [`${location.origin}/palestine-map/terrain/{z}-{x}-{y}.png`],
  tileSize: 256,
  encoding: 'terrarium',
  minzoom: 10,
  maxzoom: 12,
  bounds: [35.02, 32.08, 35.49, 32.36],
})

export const WALL = '#ddd2bd'
export const mapStyle = () => ({
  version: 8,
  light: { anchor: 'viewport', color: '#ffffff', intensity: 0.22 },
  glyphs: `${location.origin}/palestine-map/fonts/{fontstack}/{range}.pbf`,
  sources: {
    streets: {
      type: 'vector',
      tiles: [`${location.origin}/palestine-map/tiles/{z}-{x}-{y}.pbf`],
      minzoom: 11,
      maxzoom: 14,
      bounds: [35.16, 32.165, 35.355, 32.277],
    },
    labels: { type: 'geojson', data: '/palestine-map/labels.geojson' },
    houses: {
      type: 'vector',
      tiles: [`${location.origin}/palestine-map/buildings/{z}-{x}-{y}.pbf`],
      minzoom: 13,
      maxzoom: 14,
      bounds: [35.165, 32.165, 35.35, 32.278],
    },
    hills: hills(),
    // The map needs its own copy to shade the slopes.
    shade: hills(),
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#f3f1ea' } },
    {
      id: 'green',
      type: 'fill',
      source: 'streets',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
      paint: { 'fill-color': '#dfe9d6', 'fill-opacity': 0.7 },
    },
    {
      id: 'parks',
      type: 'fill',
      source: 'streets',
      'source-layer': 'park',
      paint: { 'fill-color': '#d5e6cc' },
    },
    {
      id: 'shade',
      type: 'hillshade',
      source: 'shade',
      paint: {
        'hillshade-exaggeration': 0.22,
        'hillshade-shadow-color': '#6b6a58',
        'hillshade-highlight-color': '#ffffff',
        'hillshade-accent-color': '#8d8a76',
      },
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'houses',
      'source-layer': 'building',
      minzoom: 13.5,
      paint: { 'fill-color': '#e2dccf' },
    },
    line('road-small-edge', SMALL, '#dcd7ca', 1),
    line('road-mid-edge', MID, '#d3cdbe', 1.4),
    line('road-main-edge', MAIN, '#cdbf9c', 1.6),
    line('road-small', SMALL, '#ffffff'),
    line('road-mid', MID, '#ffffff'),
    line('road-main', MAIN, '#fbeec4'),
  ],
})

// Most heights are estimated from the nearest recorded ones.
export const tallBuildings = {
  id: 'buildings-3d',
  type: 'fill-extrusion',
  source: 'houses',
  'source-layer': 'building',
  minzoom: 13,
  layout: { visibility: 'none' },
  paint: {
    'fill-extrusion-color': WALL,
    'fill-extrusion-height': ['get', 'h'],
    'fill-extrusion-opacity': 0.95,
  },
}

// Added after the suggestions so names stay readable on top of them.
export const labelLayers = (lang) => [
  {
    id: 'street-names',
    type: 'symbol',
    source: 'labels',
    filter: ['==', ['get', 'kind'], 'street'],
    minzoom: 13,
    layout: {
      'symbol-placement': 'line',
      'symbol-sort-key': ['-', 0, ['get', 'rank']],
      'symbol-spacing': 320,
      'text-field': ['get', lang],
      'text-font': ['NotoSans'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 16, 14],
    },
    paint: {
      'text-color': '#5d5a50',
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.6,
    },
  },
  {
    id: 'area-names',
    type: 'symbol',
    source: 'labels',
    filter: ['==', ['get', 'kind'], 'area'],
    layout: {
      'text-field': ['get', lang],
      'text-font': ['NotoSans'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 11, 12, 15, 17],
      'text-max-width': 8,
    },
    paint: {
      'text-color': '#2f3a35',
      'text-halo-color': '#ffffff',
      'text-halo-width': 2.2,
    },
  },
]
