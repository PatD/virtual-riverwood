#!/usr/bin/env python3
"""Homes that are standing in Riverwood but not in OpenStreetMap yet.

Writes scripts/new-homes.json, which bake-data.mjs merges with the OSM
buildings (an OSM outline always wins once somebody maps the house).

    pip install pyarrow shapely
    python3 scripts/fetch-new-homes.py [overture-release]

Sources, both read from the Overture Maps release on AWS:
- Footprints around Gretzky Parkway: Microsoft ML Buildings (ODbL).
- Address points: National Address Database, US DOT (public domain). Where a
  home has an address but nobody has traced its outline, it is given the
  typical outline of its neighbours, set back from the street behind its
  address point. NOT_STANDING lists lots with no house on them yet.
Run it after bake-data (it reads the streets), then bake again.
The apartment blocks on Club Connection Boulevard have one address per
building; their centres are set by hand against current satellite views.
"""
import json, math, os, statistics, sys
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq
import shapely.wkb
from shapely.geometry import LineString, Point, Polygon

ROOT = Path(__file__).resolve().parent.parent
RELEASE = sys.argv[1] if len(sys.argv) > 1 else '2026-12-16.0'
O = {'lat': 35.6906264, 'lon': -78.429813}  # ORIGIN in bake-data.mjs
KY = 6378137 * math.pi / 180
KX = math.cos(math.radians(O['lat'])) * KY
local = lambda lon, lat: ((lon - O['lon']) * KX, (lat - O['lat']) * KY)
latlon = lambda x, y: [round(O['lat'] + y / KY, 7), round(O['lon'] + x / KX, 7)]

# Walton Farms and the streets west of it, in local metres: x0, y0, x1, y1.
AREA = (-200, -1190, 345, -760)
ADDRESS_STREETS = {'FAVRE Street': 'Favre Street', 'THORPE Street': 'Thorpe Street'}
NOT_STANDING = {('37', 'FAVRE Street'), ('54', 'FAVRE Street'), ('17', 'THORPE Street'), ('100', 'THORPE Street')}
# Single homes elsewhere whose outline is missing from every footprint source.
ADDRESS_HOMES = {('105', 'HANSEN Run'): 'Hansen Run', ('109', 'HANSEN Run'): 'Hansen Run',
                 ('261', 'East WEBBER Lane'): 'East Webber Lane', ('284', 'East WEBBER Lane'): 'East Webber Lane'}
# Number on Club Connection Boulevard: centre x, y and turn (radians).
APARTMENTS = {'90': (104.1, -899, -1.2), '80': (114, -925.5, -1.34), '70': (118.5, -951.3, -1.41),
              '75': (72.2, -920, -1.3), '85': (78.6, -948.5, -1.41),
              '30': (130.5, -1023.5, -1.42), '20': (135, -1052, -1.42), '10': (141, -1077, -1.36),
              '45': (87.5, -1006, -1.42), '35': (91.4, -1033, -1.42), '25': (95.8, -1061, -1.42), '15': (101.5, -1087, -1.36)}
APARTMENT_SIZE = (17.4, 17)
CLUBHOUSE = (173, -1113, 18, 13, 0.6)


def fetch(theme, kind):
    cache = ROOT / '.cache' / f'overture-{RELEASE}-{kind}.parquet'
    if cache.exists():
        return pq.read_table(cache).to_pylist()
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'),
                         **({'tls_ca_file_path': os.environ['SSL_CERT_FILE']} if os.environ.get('SSL_CERT_FILE') else {}))
    d = ds.dataset(f'overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/', filesystem=s3, format='parquet')
    b = lambda k: pc.field('bbox', k)
    near = (b('xmin') < -78.414) & (b('xmax') > -78.4445) & (b('ymin') < 35.7025) & (b('ymax') > 35.675)
    table = d.to_table(filter=near)
    cache.parent.mkdir(exist_ok=True)
    pq.write_table(table, cache)
    return table.to_pylist()


def rect(x, y, w, d, a):
    c, s = math.cos(a), math.sin(a)
    return [(x + u * w / 2 * c - v * d / 2 * s, y + u * w / 2 * s + v * d / 2 * c) for u, v in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]


addresses = []
for r in fetch('addresses', 'address'):
    p = shapely.wkb.loads(r['geometry'])
    addresses.append((r['number'], r['street'], r['unit'], Point(local(p.x, p.y))))

osm, traced = [], []
for r in fetch('buildings', 'building'):
    g = shapely.wkb.loads(r['geometry'])
    for part in getattr(g, 'geoms', [g]):
        poly = Polygon([local(*q[:2]) for q in part.exterior.coords])
        (osm if r['sources'][0]['dataset'] == 'OpenStreetMap' else traced).append(poly)

title = lambda s: ' '.join(w if w[0].isupper() and w[1:].islower() else w.capitalize() for w in s.split())
out, placed = [], []


def add(ring, slack=4, **tags):
    poly = Polygon(ring)
    clash = [q for q in placed + osm if q.intersection(poly).area > slack]
    if clash:
        return False
    placed.append(poly)
    out.append({**tags, 'ring': [latlon(x, y) for x, y in ring]})
    return True


# Apartments first, so the one Microsoft outline among them is not used twice.
for n, (x, y, a) in APARTMENTS.items():
    add(rect(x, y, *APARTMENT_SIZE, a), building='apartments', levels=2, num=n, street='Club Connection Boulevard')
add(rect(*CLUBHOUSE), building='yes', levels=1, num='3131', street='Covered Bridge Road')
if (hit := next((q for q in traced if q.contains(Point(127, -997))), None)):
    add(list(hit.exterior.coords)[:-1], building='apartments', levels=2, num='40', street='Club Connection Boulevard')

# Traced homes: match each to its address.
sizes = []
for q in traced:
    c = q.centroid
    if not (AREA[0] < c.x < AREA[2] and AREA[1] < c.y < AREA[3]) or q.area < 60 or q.contains(Point(127, -997)):
        continue
    near = min((a for a in addresses if not a[2]), key=lambda a: q.distance(a[3]))
    tags = {'num': near[0], 'street': title(near[1])} if q.distance(near[3]) < 6 else {}
    if tags.get('street') == 'Covered Bridge Road':
        continue
    r = q.minimum_rotated_rectangle.exterior.coords
    sizes.append(sorted((math.dist(r[0], r[1]), math.dist(r[1], r[2]))))
    add(list(q.exterior.coords)[:-1], building='house', levels=2, **tags)
width, depth = (statistics.median(s[i] for s in sizes) for i in (0, 1))
print(f'{len(sizes)} traced homes, typically {width:.1f} x {depth:.1f} m')

# Homes known only by address: set back from the street, square to it.
layout = json.loads((ROOT / 'public/data/riverwood.json').read_text())
roads = [LineString(r['pts']) for r in layout['roads'] if r['t'] == 'residential']
for num, street, unit, p in addresses:
    name = ADDRESS_STREETS.get(street) or ADDRESS_HOMES.get((num, street))
    if not name or unit or (num, street) in NOT_STANDING:
        continue
    road = min(roads, key=lambda r: r.distance(p))
    foot = road.interpolate(road.project(p))
    dx, dy = p.x - foot.x, p.y - foot.y
    dist = math.hypot(dx, dy)
    back = max(dist + 3.5, 17)
    x, y = foot.x + dx / dist * back, foot.y + dy / dist * back
    gap = min((p.distance(a[3]) for a in addresses if a[3].distance(p) > 1 and not a[2]), default=99)
    w = max(7.5, min(width, gap - 1.4))
    # On tight bends the neighbours' back corners meet: try a smaller house.
    if not any(add(rect(x, y, w * k, depth * k, math.atan2(dy, dx) - math.pi / 2), slack=0.5, building='house', levels=2, num=num, street=name) for k in (1, 0.88, 0.76, 0.66)):
        print('no room for', num, name)

(ROOT / 'scripts/new-homes.json').write_text(
    '{"source":"Overture Maps %s: Microsoft ML Buildings (ODbL), National Address Database (public domain)","homes":[\n' % RELEASE
    + ',\n'.join(json.dumps(h, separators=(',', ':')) for h in out) + '\n]}\n')
print(len(out), 'homes written')
