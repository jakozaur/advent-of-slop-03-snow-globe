#!/usr/bin/env python3
"""Bakes scripts/raw/* (see fetch.sh) into public/data/scene.json and public/data/dem.bin.

All coordinates are metres in the EPSG:2180 grid, relative to the summit of the hill:
x to the east, y to the north.
"""
import json, math, struct, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')
OUT = os.path.join(HERE, '..', 'public', 'data')

DEM_X0, DEM_Y0, DEM_X1, DEM_Y1 = 633450.0, 483540.0, 634130.0, 484280.0
NEAR_RADIUS = 380.0          # metres around the summit kept in full detail
SKY_MIN_DIST = 1700.0        # skyline: nearer buildings are left out
SKY_BEARING = (17.0, 58.0)   # skyline: degrees clockwise from grid north
SKY_MIN_HEIGHT = 30.0


def to2180(lat, lon):
    a = 6378137.0; f = 1 / 298.257222101; e2 = f * (2 - f); k0 = 0.9993; lon0 = math.radians(19)
    phi = math.radians(lat); lam = math.radians(lon)
    n = a / math.sqrt(1 - e2 * math.sin(phi) ** 2); t = math.tan(phi) ** 2
    ep2 = e2 / (1 - e2); c = ep2 * math.cos(phi) ** 2; aa = (lam - lon0) * math.cos(phi)
    m = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * phi)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    x = k0 * n * (aa + (1 - t + c) * aa ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * aa ** 5 / 120) + 500000
    y = k0 * (m + n * math.tan(phi) * (aa * aa / 2 + (5 - t + 9 * c + 4 * c * c) * aa ** 4 / 24
                                       + (61 - 58 * t + t * t + 600 * c - 330 * ep2) * aa ** 6 / 720)) - 5300000
    return x, y


def read_dem():
    b = open(os.path.join(RAW, 'dem.tif'), 'rb').read()
    off = struct.unpack_from('<I', b, 4)[0]
    tags = {}
    for i in range(struct.unpack_from('<H', b, off)[0]):
        t, _ty, c, v = struct.unpack_from('<HHII', b, off + 2 + 12 * i)
        tags[t] = (c, v)
    w, h = tags[256][1], tags[257][1]
    if tags[259][1] != 1 or tags[258][1] != 32:
        sys.exit('dem.tif: expected uncompressed 32 bit samples')
    count, ptr = tags[273]
    offs = struct.unpack_from('<%dI' % count, b, ptr)
    lens = struct.unpack_from('<%dI' % count, b, tags[279][1])
    data = b''.join(b[o:o + n] for o, n in zip(offs, lens))
    return w, h, struct.unpack('<%df' % (w * h), data[:w * h * 4])


def num(s):
    if s is None:
        return None
    s = s.replace(',', '.').replace('m', '').strip()
    try:
        return float(s)
    except ValueError:
        return None


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy
        best, bi = 0.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if l2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
                d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def flat(pts):
    return [round(v, 1) for p in pts for v in p]


def inside(pt, ring):
    x, y = pt; r = False
    for i in range(len(ring)):
        x1, y1 = ring[i]; x2, y2 = ring[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            r = not r
    return r


def main():
    w, h, z = read_dem()
    peak = max(range(w * h), key=lambda i: z[i])
    px, py = peak % w, peak // w
    res = (DEM_X1 - DEM_X0) / w
    ox = DEM_X0 + (px + 0.5) * res
    oy = DEM_Y1 - (py + 0.5) * res
    ground = sorted(z)[len(z) // 20]

    def loc(lat, lon):
        x, y = to2180(lat, lon)
        return (x - ox, y - oy)

    def geom(e):
        return [loc(p['lat'], p['lon']) for p in e['geometry']]

    def rings(e):
        """Outer rings of a way or multipolygon relation."""
        if e['type'] == 'way':
            return [geom(e)] if 'geometry' in e else []
        segs = [[loc(p['lat'], p['lon']) for p in m['geometry']]
                for m in e.get('members', []) if m['type'] == 'way' and m.get('role') != 'inner' and 'geometry' in m]
        out = []
        while segs:
            ring = segs.pop()
            grew = True
            while ring[0] != ring[-1] and grew:
                grew = False
                for i, s in enumerate(segs):
                    if s[0] == ring[-1]:
                        ring += s[1:]
                    elif s[-1] == ring[-1]:
                        ring += s[-2::-1]
                    else:
                        continue
                    segs.pop(i); grew = True
                    break
            if ring[0] == ring[-1] and len(ring) > 3:
                out.append(ring)
        return out

    def near(pts, r=NEAR_RADIUS):
        return any(math.hypot(x, y) < r for x, y in pts)

    def height(t):
        v = num(t.get('height'))
        if v is None:
            lv = num(t.get('building:levels'))
            v = lv * 3.2 if lv is not None else None
        return v

    # ---- the hill and the park around it
    hill = json.load(open(os.path.join(RAW, 'hill.json')))
    near_out = {'piste': [], 'lifts': [], 'pylons': [], 'buildings': [], 'water': [], 'paths': [], 'woods': [],
                'trees': [], 'lamps': [], 'roads': []}
    for e in hill['elements']:
        t = e.get('tags')
        if not t:
            continue
        if e['type'] == 'node':
            p = loc(e['lat'], e['lon'])
            if not near([p]):
                continue
            if t.get('aerialway') == 'pylon':
                near_out['pylons'].append(flat([p]))
            elif t.get('highway') == 'street_lamp':
                near_out['lamps'] += flat([p])
            elif t.get('natural') == 'tree':
                near_out['trees'] += flat([p])
            continue
        if e['type'] == 'relation' and t.get('type') != 'multipolygon':
            continue
        if 'bounds' not in e:
            continue
        b = e['bounds']
        corner = [loc(b['minlat'], b['minlon']), loc(b['maxlat'], b['maxlon'])]
        if min(abs(corner[0][0]), abs(corner[1][0])) > 2000:
            continue
        rs = rings(e)
        if not rs or not any(near(r) for r in rs):
            continue
        if t.get('piste:type') and t.get('area') == 'yes':
            near_out['piste'] += [flat(simplify(r, 0.5)) for r in rs]
        elif t.get('aerialway') in ('platter', 'chair_lift', 'drag_lift', 't-bar'):
            near_out['lifts'].append({'kind': t['aerialway'], 'line': flat(rs[0])})
        elif 'building' in t and t['building'] not in ('no', 'roof'):
            for r in rs:
                near_out['buildings'].append({'h': height(t) or 4.0, 'ring': flat(simplify(r, 0.4)),
                                              'name': t.get('name', '')})
        elif t.get('natural') == 'water':
            near_out['water'] += [flat(simplify(r, 0.8)) for r in rs]
        elif t.get('landuse') == 'forest' or t.get('natural') in ('wood', 'scrub'):
            near_out['woods'] += [flat(simplify(r, 1.0)) for r in rs if near(r)]
        elif t.get('natural') == 'tree_row' and e['type'] == 'way':
            line = geom(e)
            for i in range(len(line) - 1):
                (x1, y1), (x2, y2) = line[i], line[i + 1]
                n = max(1, int(math.hypot(x2 - x1, y2 - y1) / 7))
                for k in range(n):
                    p = (x1 + (x2 - x1) * k / n, y1 + (y2 - y1) * k / n)
                    if near([p]):
                        near_out['trees'] += flat([p])
        elif e['type'] == 'way' and t.get('highway') in ('footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track'):
            if t.get('area') != 'yes':
                near_out['paths'].append(flat(simplify(geom(e), 0.5)))
        elif e['type'] == 'way' and t.get('highway') in ('service', 'residential', 'unclassified', 'tertiary',
                                                         'secondary', 'living_street'):
            near_out['roads'].append(flat(simplify(geom(e), 0.5)))

    # ---- the skyline
    sky = json.load(open(os.path.join(RAW, 'skyline.json')))
    cands = []
    for e in sky['elements']:
        t = e.get('tags', {})
        hh = height(t)
        if hh is None or hh < SKY_MIN_HEIGHT:
            continue
        for r in rings(e):
            cx = sum(p[0] for p in r[:-1]) / (len(r) - 1); cy = sum(p[1] for p in r[:-1]) / (len(r) - 1)
            d = math.hypot(cx, cy); bearing = math.degrees(math.atan2(cx, cy))
            if d < SKY_MIN_DIST or not (SKY_BEARING[0] <= bearing <= SKY_BEARING[1]):
                continue
            mh = num(t.get('min_height')) or 0.0
            if mh >= hh:
                continue
            cands.append({'part': 'building:part' in t, 'ring': r, 'c': (cx, cy), 'h': hh, 'mh': mh,
                          'name': t.get('name', ''), 'colour': t.get('building:colour', ''),
                          'material': t.get('building:material', ''),
                          'roof': t.get('roof:shape', ''), 'roofh': num(t.get('roof:height')) or 0.0,
                          'id': e['id']})
    parts = [c for c in cands if c['part']]
    out_sky, named = [], []
    for c in cands:
        if not c['part']:
            if c['name']:
                named.append({'name': c['name'], 'x': round(c['c'][0]), 'y': round(c['c'][1]), 'h': c['h']})
            # 3D buildings rule: an outline with parts inside is drawn by its parts only
            if any(inside(p['c'], c['ring']) for p in parts):
                continue
        b = [round(c['h'], 1), round(c['mh'], 1), flat(simplify(c['ring'], 1.2))]
        extra = {k: c[k] for k in ('colour', 'material', 'roof') if c[k]}
        if c['roofh']:
            extra['roofh'] = c['roofh']
        if extra:
            b.append(extra)
        out_sky.append(b)
    named.sort(key=lambda n: -n['h'])

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'dem.bin'), 'wb') as f:
        f.write(struct.pack('<%dH' % (w * h), *[max(0, min(65535, round((v - 100.0) * 100))) for v in z]))
    scene = {
        'dem': {'w': w, 'h': h, 'res': res, 'x0': round(DEM_X0 - ox, 2), 'y1': round(DEM_Y1 - oy, 2),
                'base': 100.0, 'scale': 0.01, 'ground': round(ground, 2), 'peak': round(z[peak], 2)},
        'near': near_out,
        'skyline': out_sky,
        'named': named[:40],
    }
    with open(os.path.join(OUT, 'scene.json'), 'w') as f:
        json.dump(scene, f, separators=(',', ':'), ensure_ascii=False)
    print('peak %.2f m, ground %.2f m' % (z[peak], ground))
    print({k: len(v) for k, v in near_out.items()})
    print('skyline buildings', len(out_sky), 'named', [n['name'] for n in named[:25]])
    print('scene.json %d bytes' % os.path.getsize(os.path.join(OUT, 'scene.json')))


main()
