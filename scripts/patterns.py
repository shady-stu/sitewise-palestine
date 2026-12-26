"""Which businesses are found near which places in West Bank cities, measured
with a circle around each business, and what that means for Nablus.

  python3 scripts/patterns.py <folder that keeps the downloads>

Add --false-alarms to try the test on random places instead.

Writes patterns.json and patterns.csv to public/palestine, then runs spots.mjs,
which finds the openings along the streets of Nablus. Reads
  - the PCBS 2017 establishments census, every business at its own point,
  - OpenStreetMap (Geofabrik extract, ODbL),
  - Overture Maps places (business pages, CDLA Permissive 2.0).

A pattern says: within 250 m of A, business B turns up more often than within
250 m of other businesses in the same city that are just as busy. Every business
has its own circle, so no result depends on where the lines of an area are drawn
(the modifiable areal unit problem).

The downloads hold single census records. Keep them out of the repository: only
totals may be written to public/.

Needs NumPy, pyproj, curl, GDAL and Node, and DuckDB for the first download.
Overture keeps a release online for about two months. Set RELEASE to a newer
one if the download fails.
"""
import csv
import json
import math
import re
import subprocess
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
import pyproj

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/palestine'

RELEASE = '2026-12-16.0'
OSM = 'https://download.geofabrik.de/asia/israel-and-palestine-latest.osm.pbf'
PCBS = 'https://maps.pma.ps/mapserver/rest/services/Statistics2017/'
BOX = (34.90, 31.37, 35.42, 32.53)
HOME = 'نابلس'
# Public maps say little about shops in Gaza now.
NOT_TODAY = {'غزة', 'جباليا'}
CITY = 200     # dated records a place needs to count as a city
SURE = 0.5     # Overture's own confidence that the place exists

AROUND = 250   # metres, the circle
SIZES = (150, 200, 300)  # a pattern must also show with these
# `withoutAnyCity` is set just low enough for restaurants near universities, which
# reach 1.19 without Hebron and pass everything else. See methods.md.
PASS = dict(places=10, cities=5, times=1.25, q=0.05, second=0.05, sizes=0.05, withoutAnyCity=1.15)
RIVALS = 3     # at most this many of the same business within 300 m
# A street is busy enough for a suggestion with this many businesses within
# 250 m in the 2017 census, or this many places on today's maps.
ACTIVE = dict(census=30, maps=12)
LATTICE = 50   # metres between the points that carry 2017 totals to the page

# Codes of the 2017 census (ISIC).
CENSUS = dict(cafes=[56301], restaurants=[56101, 56102], clothing=[47711], shoes=[47714],
              gym=[93120, 93111])
LAW = [69101, 69102, 69103, 71101, 71102]
BUSINESSES = list(CENSUS)
# The pairs that are tested. methods.md says how they were chosen.
CHECKED = [('cafes', 'mall'), ('cafes', 'university'), ('cafes', 'law'),
           ('restaurants', 'university'), ('restaurants', 'fuel'), ('restaurants', 'law'),
           ('restaurants', 'pharmacy'), ('clothing', 'pharmacy'), ('clothing', 'hospital'),
           ('clothing', 'bank'), ('shoes', 'pharmacy'), ('gym', 'bank')]
# Landmarks people can look up by name on the page.
NAMED_ON_PAGE = ('bank', 'fuel', 'hospital', 'mall', 'pharmacy', 'university')
CLOTHES = {'clothing_store', 'womens_clothing_store', 'mens_clothing_store',
           'childrens_clothing_store', 'fashion_boutique', 'lingerie_store',
           'bridal_shop', 'fashion_and_apparel_store'}
GYMS = {'gym', 'fitness_center'}
# Only for listings whose own category is missing or vague.
NAMES = [
    ('shoes', r'أحذية|احذية|حذاء|shoe'),
    ('cafes', r'كافي|كوفي|قهوة|coffee|caf[eé](?!teria)'),
    ('restaurants', r'مطعم|restaurant'),
    ('clothing', r'ملابس|أزياء|ازياء|فاشن|fashion'),
]
# Map entries whose own name says they are something else.
NOT_A = dict(
    hospital=r'صيدلي|بصريات|مسجد|[إا]سعاف|مديري|منزل|ambulance|dent(al|ist)|smile|directorate|مسنين',
    mall=r'سوبر ?ماركت|supermarket', university=r'yeshiva|ورشة|مكتب|شؤون الطلبة')
# Entries checked by hand. A nameless pin in Nablus that no other source backs,
# and Shavei Hebron yeshiva, tagged as a university without a name.
NOT_REAL = {('university', 35.23413, 32.22609), ('university', 35.10577, 31.52514)}
# Too little to name a place with: a word for the kind, or a person's name.
GENERIC = {'صراف', 'Changer', 'صيدلية', 'Pharmacy', 'جهاد طوقان', 'رياض السخل',
           'معين شقو', 'Kalboneh', 'لوزا', 'سمير القادري'}
# Hand corrections for Nablus names, from the map's Arabic or English name.
NAMED = {
    'البنك العربي رفيديا': ('البنك العربي، رفيديا', 'Arab Bank, Rafidia'),
    'الشخشير': ('صيدلية الشخشير', 'Al-Shakhshir Pharmacy'),
    'محطة محروقات الهدى': ('محطة الهدى', 'Al-Huda petrol station'),
    'صيدلية المخفية': ('صيدلية المخفية', 'Al-Makhfiyah Pharmacy'),
    'صيدلية دار الدواء': ('صيدلية دار الدواء', 'Dar Al-Dawa Pharmacy'),
    'Bank of palestine': ('بنك فلسطين', 'Bank of Palestine'),
    'Bank of Palestine': ('بنك فلسطين', 'Bank of Palestine'),
    'البنك الفلسطيني': ('بنك فلسطين', 'Bank of Palestine'),
    'Hajnimr Tamimico': ('محطة الحاج نمر التميمي', 'Haj Nimr Tamimi petrol station'),
    'Tplus Bazzar تي بلس بازار': ('تي بلس بازار', 'T Plus Bazaar'),
    'جامعة النجاح الوطنية - الحرم القديم': ('جامعة النجاح، الحرم القديم', 'An-Najah University, old campus'),
    'الخليل الجديدة': ('صيدلية الخليل الجديدة', 'Al-Khalil Pharmacy'),
    'صيدلية الغدير': ('صيدلية الغدير', 'Al-Ghadeer Pharmacy'),
    'مستشفى الاتحاد': ('مستشفى الاتحاد', 'Al-Ittihad Hospital'),
    'صيدلية دعاء': ('صيدلية دعاء', 'Duaa Pharmacy'),
    'صيدلية الزهراء': ('صيدلية الزهراء', 'Al-Zahra Pharmacy'),
    'صيدلية الاتحاد': ('صيدلية الاتحاد', 'Al-Ittihad Pharmacy'),
    'صيدلية المها': ('صيدلية المها', 'Al-Maha Pharmacy'),
    'صيدلية راس العين': ('صيدلية راس العين', 'Ras Al-Ain Pharmacy'),
    'Safa': ('بنك الصفا', 'Safa Bank'),
    'مول نابلس': ('مول نابلس', 'Nablus Mall'),
    'عبد الله الكوني للصرافة': ('الكوني للصرافة', 'Al-Koni money changer'),
    'العميد للصرافه': ('العميد للصرافة', 'Al-Ameed money changer'),
    'الخليلي للصرافة': ('الخليلي للصرافة', 'Al-Khalili money changer'),
    'المستشفى الوطني': ('المستشفى الوطني', 'Al-Watani Hospital'),
    'بنك القاهر عمان': ('بنك القاهرة عمان', 'Cairo Amman Bank'),
    'محطة كنعان للمحروقات': ('محطة كنعان', 'Kanaan petrol station'),
    'صيدليه عبير': ('صيدلية عبير', 'Abeer Pharmacy'),
    'صيدليه فادي': ('صيدلية فادي', 'Fadi Pharmacy'),
    'بنك الاردن': ('بنك الأردن', 'Bank of Jordan'),
    'بنك الاردن والكويت': ('البنك الأردني الكويتي', 'Jordan Kuwait Bank'),
    'بنك الرفاة': ('بنك الرفاه', 'Al-Rafah Bank'),
    'شركة مسير للمحروقات': ('محطة مسير', 'Maseer petrol station'),
    'كفر قليل': ('محطة كفر قليل', 'Kafr Qallil petrol station'),
    'وزارة الصحة - بلاطة البلد': ('صيدلية بلاطة البلد', 'Balata Al-Balad health ministry pharmacy'),
    'Arab Bank': ('البنك العربي', 'Arab Bank'),
    'صيدلية ساهر.': ('صيدلية ساهر', 'Saher Pharmacy'),
    'جامعة النجاح الوطنية - الحرم الجديد': ('جامعة النجاح، الحرم الجديد', 'An-Najah University, new campus'),
    'مستشفى جامعة النجاح': ('مستشفى جامعة النجاح', 'An-Najah University Hospital'),
    'المستشفى العربي': ('المستشفى العربي التخصصي', 'Specialized Arab Hospital'),
    'المستشفى العربي التخصصي': ('المستشفى العربي التخصصي', 'Specialized Arab Hospital'),
    'المستشفى الانجيلي العربي': ('المستشفى الإنجيلي العربي', "St Luke's Hospital"),
    'مستشفى الأمل للعلاج الطبيعي': ('مركز الأمل للعلاج الطبيعي', 'Al-Amal physiotherapy centre'),
    'مركز الهلال الأحمر': ('مركز الهلال الأحمر', 'Red Crescent centre'),
    'محطة محروقات': ('', ''),
    'غاز الجسر': ('غاز الجسر', 'Al-Jisr gas'),
    'النور للصرافة': ('النور للصرافة', 'Al-Nour money changer'),
    'الاندلس للصرافة': ('الأندلس للصرافة', 'Al-Andalus money changer'),
    'البنك التجاري الاردني': ('البنك التجاري الأردني', 'Jordan Commercial Bank'),
    'جامعة القدس المفتوحه': ('جامعة القدس المفتوحة', 'Al-Quds Open University'),
    'صيدلية سفير': ('صيدلية سفير', ''),
    'صيدلية الكندي': ('صيدلية الكندي', "Al-Kindi Pharmacy"),
    'صيدلية الجامعه': ('صيدلية الجامعة', "Al-Jamia Pharmacy"),
    'صيدلية سناء': ('صيدلية سناء', "Sanaa Pharmacy"),
    'صيدلية الأكاديمية': ('صيدلية الأكاديمية', "Al-Akademiya Pharmacy"),
    'صيدلية المخفيه': ('صيدلية المخفية', "Al-Makhfiyah Pharmacy"),
    'صيدلية خورشيد': ('صيدلية خورشيد', "Khorshid Pharmacy"),
    'صيدلية شرف': ('صيدلية شرف', "Sharaf Pharmacy"),
    'صيدلية الحنبلي': ('صيدلية الحنبلي', "Al-Hanbali Pharmacy"),
    'صيدلية لانا كير': ('صيدلية لانا كير', "Lana Care Pharmacy"),
    'صيدلية المعتصم': ('صيدلية المعتصم', "Al-Mu'tasim Pharmacy"),
    'صيدلية انعام': ('صيدلية إنعام', "Inaam Pharmacy"),
    'صيدلية الشخشير': ('صيدلية الشخشير', 'Al-Shakhshir Pharmacy'),
    'صيدلية سنا': ('صيدلية سنا', 'Sana Pharmacy'),
}


to_grid = pyproj.Transformer.from_crs(4326, 28191, always_xy=True)
to_map = pyproj.Transformer.from_crs(28191, 4326, always_xy=True)


def download(layer, fields):
    """Every record of a PMA layer as [x, y, *fields], in grid metres."""
    url = f'{PCBS}{layer}/MapServer/0/query?'

    def get(**args):
        data = json.loads(subprocess.check_output(
            ['curl', '-fsS', '--retry', '4', '--max-time', '90',
             url + urlencode(dict(f='json', where='1=1', **args))]))
        if 'error' in data:
            raise RuntimeError(data['error'])
        return data

    def page(start):
        return get(outFields='OBJECTID,' + fields, outSR=28191, returnGeometry='true',
                   orderByFields='OBJECTID', resultOffset=start, resultRecordCount=2000)['features']

    total = get(returnCountOnly='true')['count']
    with ThreadPoolExecutor(4) as pool:
        rows = [r for part in pool.map(page, range(0, total, 2000)) for r in part]
    if len({r['attributes']['OBJECTID'] for r in rows}) != total or len(rows) != total:
        raise ValueError('Missing or repeated records')
    where = [r.get('geometry') or {} for r in rows]
    return [[g.get('x'), g.get('y'), *(r['attributes'][k] for k in fields.split(','))]
            for g, r in zip(where, rows)]


def fetch(folder):
    folder.mkdir(parents=True, exist_ok=True)
    pbf, places = folder / 'osm.pbf', folder / 'overture_wb.json'
    if not pbf.exists():
        part = pbf.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '2', OSM, '-o', str(part)], check=True)
        part.rename(pbf)
    if not places.exists():
        import duckdb
        db = duckdb.connect()
        db.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
        w, s, e, n = BOX
        # Contact details are never downloaded.
        db.execute(f"""copy (select names.primary as name, basic_category as basic,
            taxonomy.primary as kind, confidence, bbox.xmin as lon, bbox.ymin as lat
            from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/*')
            where bbox.xmin between {w} and {e} and bbox.ymin between {s} and {n})
            to '{places}' (format json)""")
    for layer, where in (
            ('points', "other_tags LIKE '%shop%' OR other_tags LIKE '%amenity%' OR "
                       "other_tags LIKE '%leisure%' OR other_tags LIKE '%office%'"),
            ('multipolygons', 'amenity IS NOT NULL OR shop IS NOT NULL OR leisure IS NOT NULL '
                              'OR office IS NOT NULL')):
        path = folder / f'osm_wb_{layer}.geojson'
        if not path.exists():
            subprocess.run(['ogr2ogr', '-f', 'GeoJSON', str(path), str(pbf), layer,
                            '-spat', *map(str, BOX), '-where', where],
                           check=True, capture_output=True)
    for name, layer, fields in (('census', 'PCBS_Establishments_2017', 'isic5,Type'),
                                ('poi', 'PCBS_POI', 'Activity,ActivityYear,City,Locality')):
        path = folder / f'{name}.json'
        if not path.exists():
            path.write_text(json.dumps(download(layer, fields), ensure_ascii=False))
    return folder


def osm_shop(t):
    shop, amenity = t.get('shop'), t.get('amenity')
    if shop == 'shoes':
        return 'shoes'
    if shop in ('clothes', 'boutique', 'fashion'):
        return 'clothing'
    if amenity == 'cafe':
        return 'cafes'
    if amenity in ('restaurant', 'fast_food', 'food_court'):
        return 'restaurants'
    if t.get('leisure') == 'fitness_centre':
        return 'gym'


def overture_shop(p):
    kind, basic, name = p['kind'] or '', p['basic'] or '', p['name'] or ''
    if kind == 'shoe_store':
        return 'shoes'
    if kind in CLOTHES:
        return 'clothing'
    if basic in ('cafe', 'coffee_shop') and kind != 'internet_cafe':
        return 'cafes'
    if basic in ('restaurant', 'fast_food_restaurant') or kind in (
            'sandwich_shop', 'diner', 'cafeteria', 'food_and_drink'):
        return 'restaurants'
    if kind in GYMS or basic in GYMS:
        return 'gym'
    if kind in ('', 'shopping', 'professional_service') and not re.search(
            r'cyber|انترنت', name, re.I):
        return next((k for k, rule in NAMES if re.search(rule, name, re.I)), None)


def landmark(t):
    """Places that bring people, tested as the "near what" of a pattern."""
    a = t.get('amenity')
    # Some branches of a university are tagged as a college.
    if a == 'college' and re.search(r'جامع[ةه]|universit', ' '.join(
            t.get(k) or '' for k in ('name', 'name:ar', 'name:en')), re.I):
        return 'university'
    if a in ('university', 'hospital', 'bank', 'pharmacy', 'fuel'):
        return a
    if a == 'bureau_de_change':
        return 'bank'
    if t.get('shop') == 'mall':
        return 'mall'


def read_maps(folder):
    shops, marks = [], defaultdict(list)
    for layer in ('points', 'multipolygons'):
        for f in json.loads((folder / f'osm_wb_{layer}.geojson').read_text())['features']:
            p = f['properties']
            t = dict(re.findall(r'"([^"]+)"=>"((?:[^"\\]|\\.)*)"', p.get('other_tags') or ''))
            t.update({k: v for k, v in p.items() if v})
            c = f['geometry']['coordinates']
            ring = np.array([c] if layer == 'points' else c[0][0], float)
            lon, lat = ring.mean(0)
            xy = np.array(to_grid.transform(ring[:, 0], ring[:, 1])).T
            kind, mark = osm_shop(t), landmark(t)
            if kind:
                shops.append(dict(kind=kind, name=t.get('name'), lon=float(lon), lat=float(lat),
                                  source='osm', sure=True, xy=xy.mean(0)))
            # Hebrew-only names are Israeli institutions outside these cities.
            names = ' '.join(filter(None, (t.get('name'), t.get('name:en'), t.get('name:ar'))))
            if mark and not re.search('[\u0590-\u05ff]', names) and not (
                    mark in NOT_A and re.search(NOT_A[mark], names, re.I)) and (
                    mark, round(float(lon), 5), round(float(lat), 5)) not in NOT_REAL:
                marks[mark].append(dict(
                    kind=mark, xy=xy, lon=float(lon), lat=float(lat), ar=t.get('name:ar') or t.get('name'),
                    en=t.get('name:en') or t.get('name')))
    rows = [json.loads(line) for line in (folder / 'overture_wb.json').read_text().splitlines()]
    spot = lambda p: (round(p['lon'], 4), round(p['lat'], 4))
    stack = Counter(map(spot, rows))
    x, y = to_grid.transform([p['lon'] for p in rows], [p['lat'] for p in rows])
    for p, a, b in zip(rows, x, y):
        # Pages without an address are all pinned to the middle of a city.
        if stack[spot(p)] >= 8:
            continue
        kind, sure = overture_shop(p), p['confidence'] >= SURE
        if kind:
            shops.append(dict(kind=kind, name=p['name'], lon=p['lon'], lat=p['lat'],
                              source='overture', sure=sure, xy=np.array([a, b])))
    # Every place on the maps, position only, to say how busy a street is today.
    here = [(p['lon'], p['lat']) for p in rows if stack[spot(p)] < 8 and p['confidence'] >= SURE]
    return shops, marks, here


def label(mark):
    """Arabic and English name, or nothing when the map only says what it is."""
    ar, en = (mark[k] or '' for k in ('ar', 'en'))
    if ar in GENERIC or en in GENERIC or 'مستودع' in ar:
        return '', ''
    if ar in NAMED or en in NAMED:
        return NAMED.get(ar) or NAMED[en]
    if re.search('[\u0600-\u06ff]', en):
        en = ''
    # Many are mapped as a bare name, such as "Omar" for a pharmacy.
    for kind, has, pre, inEnglish, post in (
            ('pharmacy', 'صيدل', 'صيدلية ', 'pharm', ' Pharmacy'),
            ('fuel', 'محطة|محروقات|غاز', 'محطة ', 'station|gas', ' petrol station')):
        if mark['kind'] == kind:
            ar = pre + ar if ar and not re.search(has, ar) else ar
            en = en + post if en and not re.search(inEnglish, en, re.I) else en
    return ar, en


def shape(mark):
    """Outline of a building or campus, measured to its nearest corner."""
    lon, lat = to_map.transform(mark['xy'][:, 0], mark['xy'][:, 1])
    return [[round(float(a), 5), round(float(b), 5)] for a, b in zip(lon, lat)]


def distance(points, mark):
    """Metres to a pin or to the edge of a building or campus. Inside is 0."""
    ring = mark['xy']
    if len(ring) < 3:
        return np.sqrt(((points[:, None] - ring[None]) ** 2).sum(2)).min(1)
    a, b = ring, np.roll(ring, -1, 0)
    side = b - a
    t = ((points[:, None] - a) * side).sum(2) / np.maximum((side ** 2).sum(1), 1e-9)
    foot = a + np.clip(t, 0, 1)[..., None] * side
    out = np.sqrt(((points[:, None] - foot) ** 2).sum(2)).min(1)
    x, y = points[:, :1], points[:, 1:]
    with np.errstate(divide='ignore', invalid='ignore'):
        cross = ((a[:, 1] > y) != (b[:, 1] > y)) & (
            x < side[:, 0] * (y - a[:, 1]) / side[:, 1] + a[:, 0])
    return np.where(cross.sum(1) % 2 == 1, 0, out)


def words(name):
    return re.sub(r'[^a-z0-9\u0621-\u064a]+', ' ', (name or '').lower()).strip()


# Say what a shop is or where, not which one it is.
PLAIN = set("""restaurant restaurants resto rest cafe caffe cafeteria coffee shop house pizza burger
    shawarma shawerma sandwiches the and nablus palestine rafidia rafedeya مطعم مطاعم مقهى مقهي كافيه كافي
    كوفي شوب كافتيريا بيتزا برغر شاورما شورما و نابلس فلسطين رفيديا""".split())
LETTERS = dict(zip('ابتثجحخدذرزسشصضطظعغفقكلمنهءئؤىآأإةويpvcqxzuoiaeyw',
                   ' bttjhhddrssSsdtd gfkklmnh          bfkkks       '))


def sounds(name):
    """The name in rough consonants, alike in Arabic and English letters."""
    name = re.sub(r"[’'.\u064b-\u0652]", '', (name or '').lower())
    name = name.replace('é', 'e').replace('è', 'e').replace('ڤ', 'v')
    out = []
    for w in re.findall(r'[a-z0-9\u0621-\u064a]+', name):
        if w in PLAIN:
            continue
        w = re.sub('^ال', '', w).replace('sh', 'S').replace('kh', 'h').replace('gh', 'g')
        out.append(re.sub(r'(.)\1+', r'\1', ''.join(LETTERS.get(c, c) for c in w).replace(' ', '')))
    return ''.join(out)


def merge(places):
    """One entry when both sources, or two pages, describe the same shop."""
    kept = []
    for p in sorted(places, key=lambda p: (not p['sure'], p['source'] != 'osm')):
        a, x = words(p['name']), sounds(p['name'])
        for q in kept:
            if q['kind'] != p['kind'] or np.hypot(*(p['xy'] - q['xy'])) >= 150:
                continue
            b, y = words(q['name']), sounds(q['name'])
            if a and b and (a in b or b in a or SequenceMatcher(None, a, b).ratio() > 0.75
                            or min(len(x), len(y)) >= 3
                            and SequenceMatcher(None, x, y).ratio() > 0.85):
                break
        else:
            kept.append(p)
    return kept


class Points:
    """Points sorted into bins, to look around many places at once."""

    SIZE = 400  # bins, and the furthest any distance is looked for

    def __init__(self, xy):
        self.xy, self.bins = xy, self.group(xy)

    @classmethod
    def group(cls, xy):
        if not len(xy):
            return {}
        k = np.floor(xy / cls.SIZE).astype(int)
        order = np.lexsort((k[:, 1], k[:, 0]))
        k = k[order]
        cut = np.r_[0, np.flatnonzero(np.any(np.diff(k, axis=0), 1)) + 1, len(k)]
        return {tuple(k[a]): order[a:b] for a, b in zip(cut[:-1], cut[1:])}

    def around(self, at, sizes, kinds=None, n=1):
        """How many points lie within each size, and the nearest of each kind."""
        kinds = np.zeros(len(self.xy), int) if kinds is None else kinds
        near, count = np.full((n, len(at)), np.inf), {r: np.zeros(len(at), int) for r in sizes}
        for (i, j), here in self.group(at).items():
            pool = [self.bins[i + u, j + v] for u in (-1, 0, 1) for v in (-1, 0, 1)
                    if (i + u, j + v) in self.bins]
            if not pool:
                continue
            pool = np.concatenate(pool)
            for m in np.array_split(here, len(here) // 1500 + 1):
                d = np.hypot(at[m, 0][:, None] - self.xy[pool, 0],
                             at[m, 1][:, None] - self.xy[pool, 1])
                for r in sizes:
                    count[r][m] += (d <= r).sum(1)
                for k in range(n):
                    of = kinds[pool] == k
                    if of.any():
                        near[k, m] = np.minimum(near[k, m], d[:, of].min(1))
        return count, near

    def around_shape(self, mark, sizes, kinds=None, n=1):
        """The same for a building or campus, from its edge."""
        low, high = mark['xy'].min(0) - self.SIZE, mark['xy'].max(0) + self.SIZE
        i = np.flatnonzero((self.xy >= low).all(1) & (self.xy <= high).all(1))
        d = distance(self.xy[i], mark) if len(i) else np.zeros(0)
        kinds = np.zeros(len(self.xy), int) if kinds is None else kinds
        return ({r: int((d <= r).sum()) for r in sizes},
                np.array([d[kinds[i] == k].min(initial=np.inf) for k in range(n)]))


def ndtr(z):
    return .5 * math.erfc(z / math.sqrt(2))


def shared(d, r):
    """The part of a circle covered by another of the same size, d metres away."""
    x = np.clip(d / (2 * r), 0, 1)
    return 2 / np.pi * (np.arccos(x) - x * np.sqrt(1 - x * x))


def bh_fdr(p):
    p = np.array(p)
    order = np.argsort(p)
    q = np.minimum.accumulate((p[order] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
    out = np.empty(len(p))
    out[order] = np.minimum(q, 1)
    return out


def level(n):
    """Steps of about 40% in how busy a place is."""
    return np.round(2 * np.log2(np.maximum(n, 1))).astype(int)


def compare(a, y, group, xy, r):
    """How many circles around A have the business, against the share among the
    other businesses of the same group. Two circles that overlap say partly the
    same thing, so they count as related by the part they share."""
    group = np.unique(group, return_inverse=True)[1]
    n, near = np.bincount(group), np.bincount(group, a)
    others = n - near
    share = np.bincount(group, y & ~a) / np.maximum(others, 1)
    i = np.flatnonzero(a & (others >= 10)[group])
    usual = share[group[i]]
    places, both, expected = len(i), int(y[i].sum()), float(usual.sum())
    if not expected:
        return dict(places=places, both=both, times=0.0, p=1.0, mask=i)
    sd, spread = np.sqrt(usual * (1 - usual)), 0.0
    for m in np.array_split(np.arange(places), places // 800 + 1):
        d = np.hypot(xy[i[m], 0][:, None] - xy[i, 0], xy[i[m], 1][:, None] - xy[i, 1])
        spread += float((shared(d, r) * sd[m][:, None] * sd).sum())
    p = ndtr((both - expected - .5) / math.sqrt(spread)) if spread > 1e-9 else 1.0
    return dict(places=places, both=both, rate=both / places, usual=expected / places,
                times=both / expected, p=p, mask=i)


class Cities:
    """Every business of the 2017 census in the West Bank cities, every landmark,
    and what lies around each of them."""

    def __init__(self, folder, shops, marks, here):
        dated = [r for r in json.loads((folder / 'poi.json').read_text())
                 if r[0] and isinstance(r[3], int) and 1800 < r[3] <= 2017]
        names = [(r[4] or r[5] or '').strip() for r in dated]
        self.names = sorted(c for c, n in Counter(names).items() if c and n >= CITY)
        inside = [i for i, c in enumerate(names) if c in self.names]
        # The census has no city, so a place takes that of the nearest dated record.
        where = Points(np.array([dated[i][:2] for i in inside]))
        of = np.array([self.names.index(names[i]) for i in inside])

        def city(xy):
            near = where.around(xy, (), of, len(self.names))[1]
            skip = [self.names.index(c) for c in NOT_TODAY]
            best = near.argmin(0)
            return np.where((near.min(0) <= 300) & ~np.isin(best, skip), best, -1)

        census = json.loads((folder / 'census.json').read_text())
        xy, isic = np.array([r[:2] for r in census], float), np.array([r[2] or 0 for r in census])
        in_city = city(xy)
        keep = in_city >= 0
        self.census = Points(xy)
        # Shops outside the cities still count when they are around the edge.
        self.kind = np.full(len(isic), -1)
        for i, codes in enumerate(CENSUS.values()):
            self.kind[np.isin(isic, codes)] = i
        flat = [m for places in marks.values() for m in places]
        middle = np.array([m['xy'].mean(0) for m in flat])
        mark_city = city(middle)
        ok = mark_city >= 0
        self.marks = [m for m, k in zip(flat, ok) if k]
        self.businesses = int(keep.sum())
        self.xy = np.r_[xy[keep], middle[ok]]
        self.city = np.r_[in_city[keep], mark_city[ok]]
        self.base = np.arange(len(self.xy)) < self.businesses
        kinds = np.array([m['kind'] for m in self.marks])
        pad = lambda v: np.r_[np.zeros(self.businesses, bool), v]
        self.near = {k: pad(kinds == k) for k in {a for _, a in CHECKED} - {'law'}}
        self.near['law'] = np.r_[np.isin(isic[keep], LAW), np.zeros(len(self.marks), bool)]

        sizes, n = (*SIZES, AROUND), len(BUSINESSES)
        self.shops = Points(np.array([s['xy'] for s in shops if s['sure']]))
        self.shop_kind = np.array([BUSINESSES.index(s['kind']) for s in shops if s['sure']])
        self.today = Points(here)
        self.busy, self.in2017 = self.census.around(self.xy, sizes, self.kind, n)
        self.listed, _ = self.today.around(self.xy, sizes)
        self.now = self.shops.around(self.xy, (), self.shop_kind, n)[1]
        self.same = [Points(self.shops.xy[self.shop_kind == k]) for k in range(n)]
        self.same_n = [p.around(self.xy, sizes)[0] for p in self.same]
        for r in sizes:
            self.busy[r][self.base] -= 1  # not itself
        for i, m in enumerate(self.marks, self.businesses):
            if len(m['xy']) < 3:
                continue
            count, self.in2017[:, i] = self.census.around_shape(m, sizes, self.kind, n)
            listed, _ = self.today.around_shape(m, sizes)
            _, self.now[:, i] = self.shops.around_shape(m, (), self.shop_kind, n)
            for r in sizes:
                self.busy[r][i], self.listed[r][i] = count[r], listed[r]
            for p, total in zip(self.same, self.same_n):
                for r, v in p.around_shape(m, sizes)[0].items():
                    total[r][i] = v

    def ask(self, business, near, kind, r=AROUND, without=None, second=False):
        """`found`: is the business within r of A today? `opened`: the same where
        the 2017 census had none within r."""
        b = BUSINESSES.index(business)
        use = (self.near[near] | self.base) & (self.busy[r] >= 1) & (self.city != without)
        if kind == 'opened':
            use &= self.in2017[b] > r
        i = np.flatnonzero(use)
        group = self.city[i] * 100 + level(self.busy[r][i])
        if second:
            # Again, against places with as many other listings on today's maps.
            other = np.maximum(self.listed[r][i] - self.same_n[b][r][i], 0)
            group = group * 100 + level(other + 1)
        a, y = self.near[near][i], self.now[b][i] <= r
        out = compare(a, y, group, self.xy[i], r)
        m = out.pop('mask')
        return dict(out, cities=len(set(self.city[i[m]][y[m]])))

    def check(self):
        rows = []
        # Every pattern is asked in both ways, and all of them share the correction.
        for business, near in CHECKED:
            for kind in ('found', 'opened'):
                r = self.ask(business, near, kind)
                rows.append(dict(r, business=business, near=near, kind=kind, metres=AROUND))
        tested = [r for r in rows if r['places'] >= 15 and r['both'] >= PASS['places']
                  and r['cities'] >= PASS['cities']]
        for r, q in zip(tested, bh_fdr([r['p'] for r in tested])):
            key = r['business'], r['near'], r['kind']
            r['q'] = float(q)
            r['second'] = self.ask(*key, second=True)['p']
            r['sizes'] = {s: {k: v for k, v in self.ask(*key, r=s).items() if k in ('times', 'p')}
                          for s in SIZES}
            alone = [self.ask(*key, without=c) for c in set(self.city)]
            r['lowest'] = min(x['times'] for x in alone)
            r['alone'] = max(x['p'] for x in alone)
        for r in rows:
            r['kept'] = 'q' in r and (
                r['times'] >= PASS['times'] and r['q'] < PASS['q'] and r['second'] < PASS['second']
                and max(s['p'] for s in r['sizes'].values()) < PASS['sizes']
                and r['lowest'] >= PASS['withoutAnyCity'])
        return rows

    def usual(self, business):
        """The share of businesses this busy that have it within the circle today."""
        have = self.now[BUSINESSES.index(business)][self.base] <= AROUND
        step = level(self.busy[AROUND][self.base])
        return [(have[step == s].sum() + 1) / ((step == s).sum() + 4) for s in range(step.max() + 1)]

    def clumping(self):
        """Ripley's K at 250 m in Nablus, against businesses spread evenly over
        the ground within 250 m of any of them."""
        i = np.flatnonzero(self.base & (self.city == self.names.index(HOME)))
        xy = self.xy[i]
        own = Points(xy).around(xy, (AROUND,))[0][AROUND] - 1
        low, high = xy.min(0) - AROUND, xy.max(0) + AROUND
        x, y = (np.arange(low[k], high[k], 25.) for k in (0, 1))
        ground = np.array(np.meshgrid(x, y)).reshape(2, -1).T
        area = (Points(xy).around(ground, (), None, 1)[1][0] <= AROUND).sum() * 25 ** 2
        return dict(businesses=len(i), around=float(own.mean()),
                    even=float((len(i) - 1) * math.pi * AROUND ** 2 / area))


def lattice(c, marks):
    """2017 totals on points every 50 m around the landmarks of the patterns in
    Nablus: how many businesses within 250 m, and whether a business of each
    kind was within 125 m. Single records are never written."""
    points = set()
    for m in marks:
        low, high = m['xy'].min(0) - 300, m['xy'].max(0) + 300
        x, y = (np.arange(math.floor(low[k] / LATTICE), high[k] / LATTICE) * LATTICE for k in (0, 1))
        at = np.array(np.meshgrid(x, y)).reshape(2, -1).T
        points |= set(map(tuple, at[distance(at, m) <= 300]))
    at = np.array(sorted(points), float).reshape(-1, 2)
    count, near = c.census.around(at, (AROUND,), c.kind, len(BUSINESSES))
    lon, lat = to_map.transform(at[:, 0], at[:, 1])
    return at, lon, lat, count[AROUND], near <= 125


def false_alarms(c, sets=100):
    """The test on random places, where there is nothing to find. It should
    call about 5% of them or fewer a pattern at p below 0.05."""
    rng = np.random.default_rng(1)
    i = np.flatnonzero(c.base & (c.busy[AROUND] >= 1))
    xy, group = c.xy[i], c.city[i] * 100 + level(c.busy[AROUND][i])
    for clumped in (False, True):
        for size in (28, 200):
            p = []
            for _ in range(sets):
                a = np.zeros(len(i), bool)
                if clumped:
                    for s in rng.choice(len(i), size // 4, False):
                        a[rng.choice(np.flatnonzero(np.hypot(*(xy - xy[s]).T) <= 400), 4)] = True
                else:
                    a[rng.choice(len(i), size, False)] = True
                p += [compare(a, c.now[b][i] <= AROUND, group, xy, AROUND)['p'] for b in range(len(BUSINESSES))]
            print('clumped' if clumped else 'spread out', size, 'places:', len(p), 'tests,',
                  f'{np.mean(np.array(p) < .05):.1%} false alarms')


def main():
    folder = fetch(Path(sys.argv[1]))
    study = json.loads((OUT / 'study.json').read_text())
    shops, marks, here = read_maps(folder)
    c = Cities(folder, shops, marks, np.array(to_grid.transform(*np.array(here).T)).T)
    if '--false-alarms' in sys.argv:
        return false_alarms(c)
    rows = c.check()
    for r in rows:
        print(f"{r['business']:12}{r['near']:11}{r['kind']:7}{r['both']:4}/{r['places']:<5} x{r['times']:.2f} p{r['p']:.4f}",
              f"q{r['q']:.3f} second {r['second']:.3f} sizes " + ' '.join(
                  f"{s}:x{v['times']:.2f} p{v['p']:.3f}" for s, v in r['sizes'].items())
              + f" without a city x{r['lowest']:.2f} p{r['alone']:.3f} cities {r['cities']}"
              if 'q' in r else 'too few', '  KEPT' if r['kept'] else '')
    kept = sorted((r for r in rows if r['kept']), key=lambda r: -r['times'])
    offered = [b for b in BUSINESSES if any(r['business'] == b for r in kept)]
    for i, r in enumerate(kept):
        r['id'] = i
    clumping = c.clumping()
    print('businesses', c.businesses, 'cities', len(set(c.city)), 'clumping', clumping)

    # Every landmark in and around Nablus, so the page can judge any point.
    middle = np.array([[x['x_28191'], x['y_28191']] for x in study['cells']], float)
    around = [m for k in NAMED_ON_PAGE for m in marks[k] if distance(middle, m).min() <= 700]
    at, lon, lat, busy, had = lattice(c, [m for m in around if m['kind'] in {r['near'] for r in kept}])
    in_nablus = lambda xy: np.abs(middle - xy).max(1).min() <= 125
    seen = [s for s in merge([s for s in shops if s['kind'] in offered]) if in_nablus(s['xy'])]
    point = lambda s: [round(s['lon'], 5), round(s['lat'], 5)]
    usual = {b: c.usual(b) for b in offered}
    data = dict(
        release=RELEASE, cities=len(set(c.city)), census=c.businesses,
        checked=len(CHECKED), sizes=[*SIZES, AROUND], rules=PASS, rivals=RIVALS, active=ACTIVE,
        patterns=[{k: ({s: {x: round(y, 4) for x, y in t.items()} for s, t in v.items()} if k == 'sizes'
                       else round(float(v), 4) if isinstance(v, float) else v)
                   for k, v in r.items() if k != 'kept'} for r in kept],
        # Points with 2017 totals: businesses within 250 m, and which kinds were within 125 m.
        around=[[round(a, 5), round(b, 5), int(n), [k for k in offered if had[BUSINESSES.index(k), i]]]
                for i, (a, b, n) in enumerate(zip(lon, lat, busy))],
        usual={b: [round(float(x), 4) for x in v] for b, v in usual.items()},
        landmarks=[[m['kind'], *label(m), round(m['lon'], 5), round(m['lat'], 5),
                    *([shape(m)] if len(m['xy']) > 1 else [])] for m in around],
        busy=[[round(a, 5), round(b, 5)] for (a, b), xy in zip(here, c.today.xy) if in_nablus(xy)],
        unsure=[[s['kind'], *point(s)] for s in seen if not s['sure']],
        shops=[[s['kind'], s['name'] or '', *point(s)] for s in seen if s['sure']])
    (OUT / 'patterns.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')))
    with open(OUT / 'patterns.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['business', 'near', 'within_m', 'question', 'places_near', 'places_with_business', 'share_near',
                    'share_in_equally_busy_places', 'times', 'p', 'q', 'second_check_p',
                    *(f'p_at_{s}_m' for s in SIZES), 'lowest_times_without_a_city',
                    'highest_p_without_a_city', 'cities', 'kept'])
        g = lambda v: f'{v:.2g}'
        for r in rows:
            w.writerow([r['business'], r['near'], r['metres'], r['kind'], r['places'], r['both'],
                        *([round(r['rate'], 3), round(r['usual'], 3), round(r['times'], 2)] if r.get('usual') else ['', '', '']),
                        *([g(r['p']), g(r['q']), g(r['second']), *(g(r['sizes'][s]['p']) for s in SIZES),
                           round(r['lowest'], 2), g(r['alone'])] if 'q' in r else ['too few'] + [''] * (len(SIZES) + 4)),
                        r['cities'], 'yes' if r['kept'] else 'no'])
    subprocess.run(['node', str(ROOT / 'scripts/spots.mjs')], check=True)


if __name__ == '__main__':
    main()
