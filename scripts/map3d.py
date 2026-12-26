"""Hills and buildings for the 3D Nablus map. Offline once built.

Writes to public/palestine-map:
  buildings/{z}-{x}-{y}.pbf  outlines from OpenStreetMap and Microsoft, through
                             Overture Maps (ODbL)
  terrain/{z}-{x}-{y}.png    Copernicus GLO-30 heights, Terrarium encoding

Few buildings have a recorded height. The rest borrow the usual number of
floors of the nearest recorded ones, so `est` is 1 on those.

  python3 scripts/map3d.py <folder that keeps the downloads>

Needs NumPy and GDAL, and DuckDB (pip install duckdb) for the first download.
"""
import json
import math
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

RELEASE = '2026-12-16.0'  # Overture Maps, as in patterns.py

OUT = Path(__file__).resolve().parents[1] / 'public/palestine-map'
DEM = ('/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N32_00_E035_00_DEM/'
       'Copernicus_DSM_COG_10_N32_00_E035_00_DEM.tif')
BOX = (35.165, 32.165, 35.35, 32.278)
LAND = (35.02, 32.08, 35.49, 32.36)  # the hills carry on past the city
FLOOR = 3.2
EARTH = 20037508.342789244


def tile(lon, lat, z):
    n = 2 ** z
    return (int((lon + 180) / 360 * n),
            int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n))


def buildings(folder, tmp):
    raw = folder / 'buildings.geojson'
    if not raw.exists():
        import duckdb
        w, s, e, n = BOX
        db = duckdb.connect()
        db.execute("install httpfs; load httpfs; install spatial; load spatial;"
                   "set geometry_always_xy=true; set s3_region='us-west-2'")
        db.execute(f"""copy (select height, num_floors, sources[1].dataset as source, geometry
            from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=buildings/type=building/*')
            where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n})
            to '{raw}' (format gdal, driver 'GeoJSON')""")
    rows = json.loads(raw.read_text())['features']
    first = lambda g: np.array(g['coordinates'][0] if g['type'] == 'Polygon' else g['coordinates'][0][0])[:, :2]
    rings = [first(f['geometry']) * (94100, 110900) for f in rows]
    middle = np.array([r.mean(0) for r in rings])
    area = np.array([abs((r[:-1, 0] * r[1:, 1] - r[1:, 0] * r[:-1, 1]).sum()) / 2
                     for r in (r - r[0] for r in rings)])
    known = np.array([f['properties'].get('height') or (f['properties'].get('num_floors') or 0) * FLOOR
                      for f in rows], float)
    known[known > 90] = 0
    given = np.flatnonzero(known > 0)
    for i, f in enumerate(rows):
        h = known[i]
        if not h:
            near = given[np.argsort(((middle[given] - middle[i]) ** 2).sum(1))[:7]]
            h = FLOOR if area[i] < 45 else float(np.median(known[near]))
        f['properties'] = dict(h=round(h, 1), est=int(not known[i]))
    print(len(rows), 'buildings,', len(given), 'with a recorded height')
    path = Path(tmp) / 'buildings.geojson'
    path.write_text(json.dumps(dict(type='FeatureCollection', features=rows)))
    subprocess.run(['ogr2ogr', '-f', 'MVT', f'{tmp}/mvt', str(path), '-dsco', 'MINZOOM=13',
                    '-dsco', 'MAXZOOM=14', '-dsco', 'COMPRESS=NO', '-dsco', 'MAX_SIZE=5000000',
                    '-dsco', 'MAX_FEATURES=200000', '-nln', 'building', '-nlt', 'PROMOTE_TO_MULTI'],
                   check=True)
    target = OUT / 'buildings'
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    for p in Path(tmp, 'mvt').rglob('*.pbf'):
        shutil.copy(p, target / '-'.join(p.relative_to(Path(tmp, 'mvt')).parts))
    return target


def terrain(tmp):
    target = OUT / 'terrain'
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True)
    w, s, e, n = LAND
    for z in (10, 11, 12):
        (x0, y0), (x1, y1) = tile(w, n, z), tile(e, s, z)
        side = 2 * EARTH / 2 ** z
        wide, high = (x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256
        raw = f'{tmp}/dem{z}.bin'
        subprocess.run(['gdalwarp', '-q', '-overwrite', '-t_srs', 'EPSG:3857', '-r', 'cubicspline',
                        '-te', *(str(v) for v in (x0 * side - EARTH, EARTH - (y1 + 1) * side,
                                                 (x1 + 1) * side - EARTH, EARTH - y0 * side)),
                        '-ts', str(wide), str(high), '-ot', 'Float32', '-of', 'ENVI', DEM, raw],
                       check=True)
        v = np.fromfile(raw, '<f4').reshape(high, wide) + 32768
        rgb = np.stack([v // 256, v % 256, (v % 1) * 256]).astype('u1')
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                a, b = (y - y0) * 256, (x - x0) * 256
                src = Path(tmp) / 'tile.bin'
                rgb[:, a:a + 256, b:b + 256].tofile(src)
                src.with_suffix('.hdr').write_text(
                    'ENVI\nsamples = 256\nlines = 256\nbands = 3\ndata type = 1\ninterleave = bsq\n')
                subprocess.run(['gdal_translate', '-q', '-of', 'PNG', str(src),
                                str(target / f'{z}-{x}-{y}.png')], check=True)
    for extra in target.glob('*.xml'):
        extra.unlink()
    return target


def main():
    with TemporaryDirectory() as tmp:
        for folder in (buildings(Path(sys.argv[1]), tmp), terrain(tmp)):
            files = list(folder.iterdir())
            print(folder.name, len(files), 'tiles', round(sum(f.stat().st_size for f in files) / 1e6, 1), 'MB')


if __name__ == '__main__':
    main()
