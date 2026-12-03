import * as THREE from 'three';
import {
  DISC_R,
  SKY_CENTRE_BEARING,
  SKY_DEPTH,
  PALACE_BOOST,
  PALACE_NUDGE_DEG,
  SKY_FAR,
  SKY_GROW,
  SKY_MAGNIFY,
  SKY_NEAR,
  SKY_R0,
  SKY_Z_EXAG,
  type SceneData,
  type Terrain,
  SKY_ARC_MID_DEG,
  rng,
  toModel,
} from './world';

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Where a point of the city lands in the model: its bearing from the summit, magnified, on a shallow arc. */
export const skyPoint = (east: number, north: number): { x: number; z: number; r: number; d: number } => {
  const d = Math.hypot(east, north);
  const bearing = Math.atan2(east, north);
  const a = rad(SKY_ARC_MID_DEG) + SKY_MAGNIFY * (bearing - rad(SKY_CENTRE_BEARING));
  const r = SKY_R0 + ((d - SKY_NEAR) / (SKY_FAR - SKY_NEAR)) * SKY_DEPTH;
  return { x: r * Math.sin(a), z: -r * Math.cos(a), r, d };
};

/** Half of the angle the skyline covers in the model, and its middle, seen from the centre of the disc. */
export const SKY_ARC_MID = rad(SKY_ARC_MID_DEG);
export const SKY_ARC_HALF = SKY_MAGNIFY * rad(15.5);

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const NAMED: Record<string, string> = {
  white: '#f0f0f0',
  grey: '#8c8c8c',
  gray: '#8c8c8c',
  silver: '#b8bcc0',
  black: '#1c1c1e',
  dodgerblue: '#3f7fc0',
  blue: '#345f9c',
  brown: '#6b4a32',
  beige: '#d8cbb0',
  yellow: '#d9c36a',
  red: '#9c3b30',
  green: '#4e7a54',
};

type Solid = {
  /** Footprint in model x, z, without the closing point. */
  points: [number, number][];
  /** The same corners in real metres, for the spacing of the windows. */
  real: [number, number][];
  y0: number;
  y1: number;
  /** Real heights of the bottom and the top, metres. */
  h0: number;
  h1: number;
  /** Height of a pyramid roof in model units, 0 for a flat one. */
  roof: number;
  colour: THREE.Color;
  /** 0 concrete, 1 glass, 2 floodlit stone, 3 a building in the park. */
  kind: number;
  dist: number;
  seed: number;
};

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly info: number[] = [];
  readonly idx: number[] = [];

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, s: Solid): number {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(s.colour.r, s.colour.g, s.colour.b);
    this.info.push(s.seed, s.dist, s.kind);
    return this.pos.length / 3 - 1;
  }

  add(s: Solid): void {
    const n = s.points.length;
    if (n < 3) return;
    let area = 0;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      const [x1, z1] = s.points[i] ?? [0, 0];
      const [x2, z2] = s.points[(i + 1) % n] ?? [0, 0];
      area += x1 * z2 - x2 * z1;
      cx += x1 / n;
      cz += z1 / n;
    }
    const sign = area > 0 ? 1 : -1;
    const wallTop = s.y1 - s.roof;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const [x1, z1] = s.points[i] ?? [0, 0];
      const [x2, z2] = s.points[(i + 1) % n] ?? [0, 0];
      const [e1, n1] = s.real[i] ?? [0, 0];
      const [e2, n2] = s.real[(i + 1) % n] ?? [0, 0];
      const len = Math.hypot(e2 - e1, n2 - n1);
      const dx = x2 - x1;
      const dz = z2 - z1;
      const l = Math.hypot(dx, dz) || 1;
      const nx = (dz / l) * sign;
      const nz = (-dx / l) * sign;
      const a = this.vert(x1, s.y0, z1, nx, 0, nz, along, s.h0, s);
      const b = this.vert(x2, s.y0, z2, nx, 0, nz, along + len, s.h0, s);
      const c = this.vert(x1, wallTop, z1, nx, 0, nz, along, s.h1, s);
      const d = this.vert(x2, wallTop, z2, nx, 0, nz, along + len, s.h1, s);
      if (sign > 0) this.idx.push(a, c, b, b, c, d);
      else this.idx.push(a, b, c, b, d, c);
      if (s.roof > 0) {
        const ny = l / Math.hypot(l, s.roof);
        const e = this.vert(x1, wallTop, z1, nx, ny, nz, 0, 0, s);
        const f = this.vert(x2, wallTop, z2, nx, ny, nz, 0, 0, s);
        const g = this.vert(cx, s.y1, cz, nx, ny, nz, 0, 0, s);
        if (sign > 0) this.idx.push(e, g, f);
        else this.idx.push(e, f, g);
      }
      along += len;
    }
    if (s.roof > 0) return;
    const contour = s.points.map(([x, z]) => new THREE.Vector2(x, z));
    const first = this.pos.length / 3;
    for (const [x, z] of s.points) this.vert(x, s.y1, z, 0, 1, 0, 0, 0, s);
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const [a, b, c] = tri as [number, number, number];
      // seen from above, x right and z towards the viewer: keep the faces looking up
      const [ax, az] = s.points[a] ?? [0, 0];
      const [bx, bz] = s.points[b] ?? [0, 0];
      const [qx, qz] = s.points[c] ?? [0, 0];
      const up = (bx - ax) * (qz - az) - (bz - az) * (qx - ax) < 0;
      if (up) this.idx.push(first + a, first + b, first + c);
      else this.idx.push(first + a, first + c, first + b);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('info', new THREE.Float32BufferAttribute(this.info, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const cityMaterial = (): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: {
      uSky: { value: new THREE.Color(0.1, 0.16, 0.34) },
      uGround: { value: new THREE.Color(0.07, 0.055, 0.06) },
      uHaze: { value: new THREE.Color(0.16, 0.15, 0.27) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec3 info;
      varying vec3 vN;
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vInfo;
      void main() {
        vN = normal;
        vUv = uv;
        vCol = color;
        vInfo = info;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSky;
      uniform vec3 uGround;
      uniform vec3 uHaze;
      varying vec3 vN;
      varying vec2 vUv;
      varying vec3 vCol;
      varying vec3 vInfo;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 n = normalize(vN);
        float seed = vInfo.x;
        float kind = vInfo.z;
        float roof = smoothstep(0.35, 0.8, n.y);
        float glassy = step(0.5, kind) * step(kind, 1.5);
        float stone = step(1.5, kind) * step(kind, 2.5);
        float park = step(2.5, kind) * step(kind, 3.5);
        float clock = step(3.5, kind);

        // blue hour: light from the sky above, a little bounce from the snow below
        vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
        vec3 albedo = mix(vCol, vCol * vec3(0.26, 0.34, 0.48), glassy);
        vec3 col = albedo * amb * 1.1;
        // curtain walls mirror the sky: deep blue above, the last warm light near the horizon
        vec3 mirror = mix(vec3(0.5, 0.3, 0.26), uSky * 1.5, smoothstep(0.0, 120.0, vUv.y));
        float mullion = 0.82 + 0.18 * step(0.12, fract(vUv.x / 1.5));
        col += glassy * mirror * 0.3 * mullion * (0.7 + 0.6 * hash(vec2(seed, 4.0)));
        // snow on the roofs
        col = mix(col, vec3(0.86, 0.9, 0.97) * uSky * 2.2, roof * 0.9);

        // windows: bays of 3 m, floors of 3.6 m, lit in runs as offices are
        vec2 g = vec2(vUv.x / 3.0, vUv.y / 3.6);
        vec2 cell = floor(g);
        vec2 f = fract(g);
        float run = hash(vec2(floor(cell.x / 5.0), cell.y) + seed * 31.0);
        float one = hash(cell + seed * 57.0);
        float wholeFloor = hash(vec2(cell.y, seed * 17.0));
        // some towers are busy tonight, some nearly dark
        float busy = 0.35 + 1.1 * hash(vec2(seed * 7.3, 1.7));
        float share = (mix(0.13, 0.24, glassy) + park * 0.25) * busy;
        float on = max(step(1.0 - share, run * 0.65 + one * 0.35), step(0.94, wholeFloor));
        float mask = smoothstep(0.1, 0.2, f.x) * smoothstep(0.9, 0.8, f.x) * smoothstep(0.22, 0.32, f.y) * smoothstep(0.86, 0.76, f.y);
        vec2 fw = fwidth(g);
        float detail = 1.0 - smoothstep(0.3, 0.9, max(fw.x, fw.y));
        float lit = mix(share * 0.45, mask * on, detail);
        float warm = hash(vec2(seed * 3.7, floor(cell.y / 3.0)));
        vec3 lamp = mix(vec3(1.0, 0.72, 0.4), vec3(0.8, 0.9, 1.0), step(0.52, warm) * (0.4 + 0.6 * glassy));
        lamp *= 0.7 + 0.6 * one;
        float plain = (1.0 - stone) * (1.0 - clock);
        col += lamp * lit * mix(1.5, 2.4, detail) * (1.0 - roof) * plain;

        // the Palace of Culture stands in floodlight: ribbed sandstone, brightest where the lamps
        // sit at the foot of each stage, with rows of small dark windows
        float rib = 0.78 + 0.22 * smoothstep(0.25, 0.4, fract(vUv.x / 3.2)) * smoothstep(0.95, 0.8, fract(vUv.x / 3.2));
        float pane = 1.0 - 0.45 * detail * mask * step(0.3, one);
        float wash = 0.75 + 0.6 * exp(-fract(vUv.y / 26.0) * 2.2) + 0.5 * smoothstep(120.0, 205.0, vUv.y);
        vec3 flood = vec3(1.0, 0.8, 0.58) * vCol * rib * pane * wash * 1.25;
        flood += vec3(1.0, 0.8, 0.55) * 0.5 * roof;
        col = mix(col, flood, stone);

        // its clock: four faces, each a lit white disc
        vec2 dial = vec2(mod(vUv.x, 2.0 * vInfo.y + 1.0) - vInfo.y, vUv.y - vInfo.x);
        float disc = 1.0 - smoothstep(vInfo.y * 0.86, vInfo.y * 0.96, length(dial));
        float hand = step(abs(dial.x), 0.35) * step(0.0, dial.y) * step(dial.y, vInfo.y * 0.7);
        hand = max(hand, step(abs(dial.y), 0.35) * step(0.0, dial.x) * step(dial.x, vInfo.y * 0.5));
        vec3 face = mix(vec3(0.5, 0.4, 0.28), vec3(3.4, 3.2, 2.7) * (1.0 - 0.9 * hand), disc);
        col = mix(col, face, clock);

        // distance
        float far = clamp((vInfo.y - 1500.0) / 3500.0, 0.0, 1.0);
        float hazy = (1.0 - park) * (1.0 - clock);
        col = mix(col, uHaze, (0.05 + 0.2 * far) * hazy * (1.0 - stone * 0.6));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

const facade = (extra: { colour?: string; material?: string } | undefined, rand: () => number): { colour: THREE.Color; kind: number } => {
  const colour = new THREE.Color();
  const raw = extra?.colour?.trim().toLowerCase() ?? '';
  const css = HEX.test(raw) ? raw : NAMED[raw];
  const glass = extra?.material === 'glass';
  if (css !== undefined) colour.set(css);
  else colour.setHSL(0.08 + rand() * 0.06, 0.05 + rand() * 0.08, glass ? 0.45 : 0.5 + rand() * 0.25);
  const hsl = { h: 0, s: 0, l: 0 };
  colour.getHSL(hsl);
  // tall glass reads bluish; pale mapped colours are mostly glass too
  const kind = glass || (hsl.h > 0.5 && hsl.h < 0.7 && hsl.s > 0.15) ? 1 : 0;
  return { colour, kind };
};

export type Landmark = { name: string; position: THREE.Vector3 };
export type City = { mesh: THREE.Mesh; beacons: THREE.Points; landmarks: Landmark[]; update: (time: number) => void };

/** Centre of the Palace of Culture and Science, and the bearing of its long axis, read from its mapped parts. */
const PALACE = { east: 3250.5, north: 3170, axis: rad(66.2) };
const PALACE_STONE = '#c9b083';

/** Towers that get a name tag, with the name the city knows them by. */
const TAGS: Record<string, string> = {
  'Varso Tower': 'Varso Tower',
  'Warsaw Spire': 'Warsaw Spire',
  'Złota 44': 'Złota 44',
  'Rondo 1': 'Rondo 1',
  Q22: 'Q22',
  Skyliner: 'Skyliner',
  'Warsaw Unit': 'Warsaw Unit',
  'Centrum LIM': 'Marriott',
};

type Block = { real: [number, number][]; h0: number; h1: number; roofH: number; colour: THREE.Color; kind: number; seed?: number; dist?: number };

/**
 * The Palace of Culture and Science, modelled by hand from its known proportions: OpenStreetMap carries it as
 * eight plain boxes, and it is the one building everybody must recognise.
 */
const palaceBlocks = (): Block[] => {
  const stone = new THREE.Color(PALACE_STONE);
  const gold = new THREE.Color('#e3b63c');
  const ca = Math.cos(PALACE.axis);
  const sa = Math.sin(PALACE.axis);
  const nudge = rad(PALACE_NUDGE_DEG);
  // u along the long axis of the building, v across it; then the whole palace is swung about the summit
  const place = (u: number, v: number): [number, number] => {
    const e = PALACE.east + u * sa + v * ca;
    const n = PALACE.north + u * ca - v * sa;
    return [e * Math.cos(nudge) + n * Math.sin(nudge), -e * Math.sin(nudge) + n * Math.cos(nudge)];
  };
  const blocks: Block[] = [];
  const box = (u: number, v: number, hu: number, hv: number, h0: number, h1: number, roofH = 0, colour = stone, kind = 2, extra: Partial<Block> = {}): void => {
    const real: [number, number][] = [place(u - hu, v - hv), place(u + hu, v - hv), place(u + hu, v + hv), place(u - hu, v + hv)];
    // a clock face is measured from the start of its wide side
    if (hu < hv) real.push(real.shift() as [number, number]);
    blocks.push({
      real,
      h0,
      h1,
      roofH,
      colour,
      kind,
      ...extra,
    });
  };
  /** A square stage with a pinnacle on each corner, as on every setback of the Palace. */
  const stage = (half: number, h0: number, h1: number, pin: number): void => {
    box(0, 0, half, half, h0, h1);
    for (const su of [-1, 1]) for (const sv of [-1, 1]) box(su * (half - pin * 0.5), sv * (half - pin * 0.5), pin * 0.5, pin * 0.5, h1, h1 + pin * 2.6, pin * 1.5);
    // the attic: a low parapet that reads as a pale line under floodlight
    box(0, 0, half + 0.8, half + 0.8, h1 - 2.5, h1 + 1.2);
  };
  // the low wings: congress hall, theatres, museums
  box(0, 0, 118, 24, 0, 24);
  box(0, 0, 30, 96, 0, 22);
  for (const su of [-1, 1]) box(su * 96, 0, 22, 40, 0, 30);
  // the body, stepping in
  stage(44, 0, 44, 5);
  stage(36, 44, 70, 4.5);
  stage(27.5, 70, 118, 4);
  // four corner turrets rising beside the shaft
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      box(su * 30, sv * 30, 7.5, 7.5, 44, 104);
      box(su * 30, sv * 30, 5.5, 5.5, 104, 128, 12);
    }
  }
  stage(19, 118, 142, 3.2);
  // the clock stage
  stage(11.5, 142, 172, 2.4);
  for (const [du, dv] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const face = 5.2;
    box(du * 11.9, dv * 11.9, du === 0 ? face : 0.5, dv === 0 ? face : 0.5, 158 - face, 158 + face, 0, stone, 4, { seed: 158, dist: face });
  }
  box(0, 0, 7.5, 7.5, 172, 187);
  box(0, 0, 6, 6, 187, 206, 19);
  // the spire
  box(0, 0, 1.9, 1.9, 200, 237, 37, gold);
  return blocks;
};

export const buildCity = (data: SceneData): City => {
  const builder = new Builder();
  const rand = rng(2026);
  const beaconPos: number[] = [];
  const beaconPhase: number[] = [];
  const landmarks: Landmark[] = [];
  const tops = new Map<string, { x: number; z: number; top: number }>();

  // parts of one tower grow about the same point, so they stay together
  const anchors = data.named.map((n) => ({ e: n.x, n: n.y }));
  const anchorFor = (e: number, n: number): { e: number; n: number } => {
    let best = { e, n };
    let bestD = 110;
    for (const a of anchors) {
      const d = Math.hypot(a.e - e, a.n - n);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  };

  const add = (block: Block, anchor: { e: number; n: number }, boost = 1): { x: number; z: number; top: number } | null => {
    const centre = skyPoint(anchor.e, anchor.n);
    if (centre.d < SKY_NEAR || centre.d > SKY_FAR) return null;
    if (Math.abs(Math.atan2(centre.x, -centre.z) - SKY_ARC_MID) > SKY_ARC_HALF) return null;
    const grow = SKY_GROW * boost;
    const s = ((SKY_MAGNIFY * centre.r) / centre.d) * SKY_Z_EXAG * grow;
    builder.add({
      points: block.real.map(([e, n]) => {
        const p = skyPoint(e, n);
        return [centre.x + (p.x - centre.x) * grow, centre.z + (p.z - centre.z) * grow];
      }),
      real: block.real,
      y0: block.h0 * s,
      y1: block.h1 * s,
      h0: block.h0,
      h1: block.h1,
      roof: block.roofH * s,
      colour: block.colour,
      kind: block.kind,
      dist: block.dist ?? centre.d,
      seed: block.seed ?? rand(),
    });
    return { x: centre.x, z: centre.z, top: block.h1 * s };
  };

  for (const [h, mh, ring, extra] of data.skyline) {
    const real: [number, number][] = [];
    for (let i = 0; i + 3 < ring.length; i += 2) real.push([ring[i] ?? 0, ring[i + 1] ?? 0]);
    let ce = 0;
    let cn = 0;
    for (const [e, n] of real) {
      ce += e / real.length;
      cn += n / real.length;
    }
    // the Palace is modelled by hand below
    if (Math.hypot(ce - PALACE.east, cn - PALACE.north) < 150) continue;
    const look = facade(extra, rand);
    const roofShape = extra?.roof ?? 'flat';
    const pointed = roofShape === 'pyramidal' || roofShape === 'cone' || roofShape === 'dome' || roofShape === 'onion';
    const roofH = pointed ? Math.min(extra?.roofh ?? (h - mh) * 0.5, h - mh) : 0;
    const placed = add({ real, h0: mh, h1: h, roofH, colour: look.colour, kind: look.kind }, anchorFor(ce, cn));
    if (placed && h >= 150) {
      // one light per tower, on its highest point
      const key = `${placed.x.toFixed(2)},${placed.z.toFixed(2)}`;
      if ((tops.get(key)?.top ?? 0) < placed.top) tops.set(key, placed);
    }
  }
  for (const top of tops.values()) {
    beaconPos.push(top.x, top.top + 0.5, top.z);
    beaconPhase.push(rand());
  }

  const palaceAnchorReal = palaceBlocks()[0]?.real ?? [];
  const palaceAnchor = {
    e: palaceAnchorReal.reduce((sum, p) => sum + p[0] / palaceAnchorReal.length, 0),
    n: palaceAnchorReal.reduce((sum, p) => sum + p[1] / palaceAnchorReal.length, 0),
  };
  let palaceTop: { x: number; z: number; top: number } | null = null;
  for (const block of palaceBlocks()) {
    const placed = add(block, palaceAnchor, PALACE_BOOST);
    if (placed && (palaceTop === null || placed.top > palaceTop.top)) palaceTop = placed;
  }
  if (palaceTop === null) throw new Error('The Palace of Culture fell outside the skyline');
  beaconPos.push(palaceTop.x, palaceTop.top + 0.4, palaceTop.z);
  beaconPhase.push(0.5);
  landmarks.push({ name: 'Pałac Kultury i Nauki', position: new THREE.Vector3(palaceTop.x, palaceTop.top, palaceTop.z) });

  for (const n of data.named) {
    const tag = TAGS[n.name];
    if (tag === undefined) continue;
    const c = skyPoint(n.x, n.y);
    if (c.d < SKY_NEAR || c.d > SKY_FAR) continue;
    const s = ((SKY_MAGNIFY * c.r) / c.d) * SKY_Z_EXAG * SKY_GROW;
    landmarks.push({ name: tag, position: new THREE.Vector3(c.x, n.h * s, c.z) });
  }

  const mesh = new THREE.Mesh(builder.geometry(), cityMaterial());

  // red obstruction lights on the tallest tops
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(beaconPos, 3));
  bg.setAttribute('phase', new THREE.Float32BufferAttribute(beaconPhase, 1));
  const beaconMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSize: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float phase;
      uniform float uTime;
      uniform float uSize;
      varying float vOn;
      void main() {
        vOn = 0.35 + 0.65 * smoothstep(0.55, 0.75, sin(uTime * 2.1 + phase * 6.283) * 0.5 + 0.5);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uSize * 14.0 / -mv.z, 2.0, 7.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vOn;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d);
        gl_FragColor = vec4(vec3(5.0, 0.35, 0.2) * vOn * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beacons = new THREE.Points(bg, beaconMat);
  return {
    mesh,
    beacons,
    landmarks,
    update: (time) => {
      const u = beaconMat.uniforms['uTime'];
      if (u) u.value = time;
    },
  };
};

/** The buildings of the park itself, at their mapped footprints. */
export const buildParkBuildings = (data: SceneData, terrain: Terrain): THREE.Mesh => {
  const builder = new Builder();
  const rand = rng(88);
  for (const b of data.near.buildings) {
    const real: [number, number][] = [];
    for (let i = 0; i + 3 < b.ring.length; i += 2) real.push([b.ring[i] ?? 0, b.ring[i + 1] ?? 0]);
    const points = real.map(([e, n]) => toModel(e, n));
    let cx = 0;
    let cz = 0;
    for (const [x, z] of points) {
      cx += x / points.length;
      cz += z / points.length;
    }
    const r = Math.hypot(cx, cz);
    if (r > DISC_R - 8) continue;
    // behind the skyline there is no park left in the model
    if (r > SKY_R0 - 14 && Math.abs(Math.atan2(cx, -cz) - SKY_ARC_MID) < SKY_ARC_HALF + 0.1) continue;
    const base = Math.min(...points.map(([x, z]) => terrain.height(x, z)));
    const colour = new THREE.Color().setHSL(0.08 + rand() * 0.04, 0.12 + rand() * 0.1, 0.5 + rand() * 0.2);
    builder.add({ points, real, y0: base - 1, y1: base + b.h * 1.35, h0: 0, h1: b.h, roof: 0, colour, kind: 3, dist: 0, seed: rand() });
  }
  const mesh = new THREE.Mesh(builder.geometry(), cityMaterial());
  return mesh;
};
