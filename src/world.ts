// Shared numbers and the baked data: OpenStreetMap features and the GUGiK terrain model.
// Baked coordinates are metres relative to the summit, x east, y north (see scripts/bake.py).

export type Ring = number[];

export type SkyExtra = { colour?: string; material?: string; roof?: string; roofh?: number };
export type SkyBuilding = [height: number, minHeight: number, ring: Ring, extra?: SkyExtra];

export type SceneData = {
  dem: { w: number; h: number; res: number; x0: number; y1: number; base: number; scale: number; ground: number; peak: number };
  near: {
    piste: Ring[];
    lifts: { kind: string; line: Ring }[];
    pylons: Ring[];
    buildings: { h: number; ring: Ring; name: string }[];
    water: Ring[];
    paths: Ring[];
    woods: Ring[];
    trees: number[];
    lamps: number[];
    roads: Ring[];
  };
  skyline: SkyBuilding[];
  named: { name: string; x: number; y: number; h: number }[];
};

// ---- the globe, in world units
export const GLOBE_R = 1;
export const FLOOR_Y = -0.4;

// ---- the diorama, in metres inside a group scaled by SCALE
/** Radius of the piece of the park that fits in the globe. */
export const DISC_R = 185;
export const SCALE = 0.875 / DISC_R;
/** The model looks along this bearing, square to the piste, so the run crosses the globe from right to left. */
export const VIEW_BEARING = 70;
/** Centre of the disc, as metres ahead and to the right of the summit in the view frame. */
export const CENTRE_AHEAD = 108;
export const CENTRE_RIGHT = -80;
/** Vertical exaggeration of the terrain. */
export const Z_EXAG = 1.7;
/** The hill is cut open this many metres in front of the centre (towards the viewer). */
export const CUT_Z = 134;

// ---- the skyline: the view from the summit through a long lens
/** Bearing from the summit to the middle of the skyline. */
export const SKY_CENTRE_BEARING = 38;
/** How much the long lens magnifies angles. */
export const SKY_MAGNIFY = 4.4;
/** Where the skyline stands in the model, metres from the centre of the disc. */
export const SKY_R0 = 146;
export const SKY_DEPTH = 26;
/** Where the middle of the skyline stands in the model, degrees to the right of straight behind the hill. */
export const SKY_ARC_MID_DEG = -27;
export const SKY_NEAR = 2400;
export const SKY_FAR = 5600;
export const SKY_Z_EXAG = 1.7;
/** Each tower is drawn this much larger than its slot, so the towers crowd each other as they do through a long lens. */
export const SKY_GROW = 1.4;
/** The Palace of Culture stands almost exactly behind Varso Tower from the summit. It is moved this many degrees to the right, into the clear. */
export const PALACE_NUDGE_DEG = 1.5;
/** And it is drawn this much larger than the towers around it: it is the one everybody looks for. */
export const PALACE_BOOST = 1.2;

const rad = (deg: number): number => (deg * Math.PI) / 180;
const fx = Math.sin(rad(VIEW_BEARING));
const fy = Math.cos(rad(VIEW_BEARING));

/** East and north of the summit to model x (right) and z (towards the viewer). */
export const toModel = (east: number, north: number): [number, number] => {
  const ahead = east * fx + north * fy - CENTRE_AHEAD;
  const right = east * fy - north * fx - CENTRE_RIGHT;
  return [right, -ahead];
};

export const fromModel = (x: number, z: number): [number, number] => {
  const ahead = -z + CENTRE_AHEAD;
  const right = x + CENTRE_RIGHT;
  return [ahead * fx + right * fy, ahead * fy - right * fx];
};

export class Terrain {
  private readonly data: Float32Array;

  constructor(
    private readonly dem: SceneData['dem'],
    raw: Uint16Array,
  ) {
    if (raw.length !== dem.w * dem.h) {
      throw new Error(`dem.bin has ${raw.length} samples, scene.json says ${dem.w * dem.h}`);
    }
    this.data = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      this.data[i] = Math.max(0, dem.base + (raw[i] ?? 0) * dem.scale - dem.ground);
    }
  }

  /** Real height above the park, metres, at a point east and north of the summit. */
  real(east: number, north: number): number {
    const { w, h, res, x0, y1 } = this.dem;
    const cx = Math.min(w - 1.001, Math.max(0, (east - x0) / res - 0.5));
    const cy = Math.min(h - 1.001, Math.max(0, (y1 - north) / res - 0.5));
    const ix = Math.floor(cx);
    const iy = Math.floor(cy);
    const tx = cx - ix;
    const ty = cy - iy;
    const at = (x: number, y: number): number => this.data[y * w + x] ?? 0;
    return (
      (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty
    );
  }

  /** Model height at model x, z, ignoring the cut. */
  uncut(x: number, z: number): number {
    const [e, n] = fromModel(x, z);
    // the hill is wider than the globe: its far flanks are eased down to the floor before the glass
    const r = Math.hypot(x, z);
    const t = Math.min(1, Math.max(0, (DISC_R - 6 - r) / 42));
    return this.real(e, n) * Z_EXAG * t * t * (3 - 2 * t);
  }

  /** Model height at model x, z: flat in front of the cut. */
  height(x: number, z: number): number {
    return z > CUT_Z ? 0 : this.uncut(x, z);
  }
}

export const loadWorld = async (): Promise<{ data: SceneData; terrain: Terrain }> => {
  const [sceneRes, demRes] = await Promise.all([fetch('./data/scene.json'), fetch('./data/dem.bin')]);
  if (!sceneRes.ok) throw new Error(`data/scene.json: HTTP ${sceneRes.status}`);
  if (!demRes.ok) throw new Error(`data/dem.bin: HTTP ${demRes.status}`);
  const data = (await sceneRes.json()) as SceneData;
  const terrain = new Terrain(data.dem, new Uint16Array(await demRes.arrayBuffer()));
  return { data, terrain };
};

/** Small deterministic random source, so every visit shows the same model. */
export const rng = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const pointInRing = (x: number, y: number, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const x1 = ring[i] ?? 0;
    const y1 = ring[i + 1] ?? 0;
    const x2 = ring[j] ?? 0;
    const y2 = ring[j + 1] ?? 0;
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

/** A baked ring or line, east and north pairs, as model x and z pairs. */
export const ringToModel = (ring: Ring): Ring => {
  const out: number[] = [];
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const [x, z] = toModel(ring[i] ?? 0, ring[i + 1] ?? 0);
    out.push(x, z);
  }
  return out;
};
