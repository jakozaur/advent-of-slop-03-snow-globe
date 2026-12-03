import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SKY_ARC_HALF, SKY_ARC_MID } from './buildings';
import { CUT_Z, DISC_R, type Ring, SKY_R0, type SceneData, type Terrain, pointInRing, ringToModel, rng } from './world';

/** People and their machines are drawn larger than life, as in any model railway. */
const PEOPLE = 3.4;
const MASTS = 1.5;

const paint = (g: THREE.BufferGeometry, colour: (x: number, y: number, z: number, ny: number) => THREE.Color): THREE.BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  if (!flat.hasAttribute('normal')) flat.computeVertexNormals();
  const p = flat.getAttribute('position');
  const n = flat.getAttribute('normal');
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const col = colour(p.getX(i), p.getY(i), p.getZ(i), n.getY(i));
    c[i * 3] = col.r;
    c[i * 3 + 1] = col.g;
    c[i * 3 + 2] = col.b;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(c, 3));
  flat.deleteAttribute('uv');
  return flat;
};

const merged = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts);
  if (g === null) throw new Error('Could not merge model parts');
  return g;
};

const SNOW = new THREE.Color('#eef2f8');

/** A leafless park tree under hoarfrost, 1 m tall before scaling. */
const frostedTree = (seed: number): THREE.BufferGeometry => {
  const rand = rng(seed);
  const bark = new THREE.Color('#3b2f29');
  const twig = new THREE.Color('#8f8a8c');
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.018, 0.035, 0.5, 5);
  trunk.translate(0, 0.25, 0);
  parts.push(paint(trunk, () => bark));
  for (let i = 0; i < 7; i++) {
    const r = 0.13 + rand() * 0.13;
    const blob = new THREE.IcosahedronGeometry(r, 2);
    const p = blob.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const j = 0.82 + rand() * 0.36;
      p.setXYZ(k, p.getX(k) * j, p.getY(k) * j * 0.9, p.getZ(k) * j);
    }
    const a = rand() * Math.PI * 2;
    const out = i === 0 ? 0 : 0.1 + rand() * 0.16;
    blob.translate(Math.cos(a) * out, 0.55 + rand() * 0.3, Math.sin(a) * out);
    parts.push(paint(blob, (_x, _y, _z, ny) => twig.clone().lerp(SNOW, THREE.MathUtils.smoothstep(ny, -0.25, 0.55))));
  }
  return merged(parts);
};

/** A spruce with snow on its boughs, 1 m tall before scaling. */
const spruce = (): THREE.BufferGeometry => {
  const needle = new THREE.Color('#1f3a2b');
  const bark = new THREE.Color('#3b2f29');
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.02, 0.03, 0.2, 5);
  trunk.translate(0, 0.1, 0);
  parts.push(paint(trunk, () => bark));
  for (let i = 0; i < 5; i++) {
    const t = i / 5;
    const cone = new THREE.ConeGeometry(0.24 * (1 - t * 0.7), 0.3, 9, 1, true);
    cone.translate(0, 0.27 + t * 0.62, 0);
    parts.push(paint(cone, (_x, _y, _z, ny) => needle.clone().lerp(SNOW, THREE.MathUtils.smoothstep(ny, 0.2, 0.5) * 0.9)));
  }
  return merged(parts);
};

type Spot = { x: number; z: number; size: number; turn: number; tone: number };

const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], terrain: Terrain): THREE.InstancedMesh => {
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  const dummy = new THREE.Object3D();
  const colour = new THREE.Color();
  spots.forEach((s, i) => {
    dummy.position.set(s.x, terrain.height(s.x, s.z) - 0.3, s.z);
    dummy.rotation.set(0, s.turn, 0);
    dummy.scale.set(s.size * (0.85 + s.tone * 0.3), s.size, s.size * (0.85 + s.tone * 0.3));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, colour.setScalar(0.82 + s.tone * 0.18));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

/** True where the skyline stands, so nothing of the park is planted through it. */
const inSkyline = (x: number, z: number, margin: number): boolean =>
  Math.hypot(x, z) > SKY_R0 - margin && Math.abs(Math.atan2(x, -z) - SKY_ARC_MID) < SKY_ARC_HALF + 0.06;

export const buildTrees = (data: SceneData, terrain: Terrain): THREE.Group => {
  const group = new THREE.Group();
  const rand = rng(3);
  const piste = data.near.piste.map(ringToModel);
  const water = data.near.water.map(ringToModel);
  const footprints = data.near.buildings.map((b) => ringToModel(b.ring));
  const free = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) > DISC_R - 7 || z > CUT_Z - 5 || inSkyline(x, z, 20)) return false;
    for (const r of piste) if (pointInRing(x, z, r)) return false;
    for (const r of water) if (pointInRing(x, z, r)) return false;
    for (const r of footprints) if (pointInRing(x, z, r)) return false;
    return true;
  };

  const leafless: Spot[] = [];
  const evergreen: Spot[] = [];
  const plant = (x: number, z: number, scale: number): void => {
    const spot = { x, z, size: (9 + rand() * 7) * scale, turn: rand() * 6.28, tone: rand() };
    if (rand() < 0.16) evergreen.push({ ...spot, size: spot.size * 0.9 });
    else leafless.push(spot);
  };

  // mapped woods, filled at the density of a city park
  for (const ring of data.near.woods) {
    const m = ringToModel(ring);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i + 1 < m.length; i += 2) {
      minX = Math.min(minX, m[i] ?? 0);
      maxX = Math.max(maxX, m[i] ?? 0);
      minZ = Math.min(minZ, m[i + 1] ?? 0);
      maxZ = Math.max(maxZ, m[i + 1] ?? 0);
    }
    const tries = Math.ceil(((maxX - minX) * (maxZ - minZ)) / 110);
    for (let i = 0; i < tries; i++) {
      const x = minX + rand() * (maxX - minX);
      const z = minZ + rand() * (maxZ - minZ);
      if (pointInRing(x, z, m) && free(x, z)) plant(x, z, 1);
    }
  }
  // mapped single trees and rows
  for (let i = 0; i + 1 < data.near.trees.length; i += 2) {
    const [x, z] = ringToModel([data.near.trees[i] ?? 0, data.near.trees[i + 1] ?? 0]) as [number, number];
    if (free(x, z)) plant(x, z, 0.9);
  }
  // the trees of Ochota, between the park and the towers: they hide the feet of the skyline
  for (let a = SKY_ARC_MID - SKY_ARC_HALF - 0.12; a < SKY_ARC_MID + SKY_ARC_HALF + 0.12; a += 0.012) {
    for (let row = 0; row < 3; row++) {
      const r = SKY_R0 - 9 - row * 6 + rand() * 4;
      const aa = a + rand() * 0.012;
      const x = r * Math.sin(aa);
      const z = -r * Math.cos(aa);
      const spot = { x, z, size: (8 + rand() * 6) * (1 - row * 0.12), turn: rand() * 6.28, tone: rand() };
      leafless.push(spot);
    }
  }

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.1 });
  for (const seed of [1, 2, 3]) {
    const mine = leafless.filter((_s, i) => i % 3 === seed - 1);
    group.add(instanced(frostedTree(seed), material, mine, terrain));
  }
  group.add(instanced(spruce(), material, evergreen, terrain));
  return group;
};

/** Centre line and half widths of the piste, from its mapped outline. */
const pisteAxis = (ring: Ring): { at: (t: number) => { x: number; z: number; half: number; nx: number; nz: number } } => {
  let top: [number, number] = [0, 0];
  let bottom: [number, number] = [0, 0];
  let best = -1;
  for (let i = 0; i + 1 < ring.length; i += 2) {
    for (let j = i + 2; j + 1 < ring.length; j += 2) {
      const d = Math.hypot((ring[i] ?? 0) - (ring[j] ?? 0), (ring[i + 1] ?? 0) - (ring[j + 1] ?? 0));
      if (d > best) {
        best = d;
        top = [ring[i] ?? 0, ring[i + 1] ?? 0];
        bottom = [ring[j] ?? 0, ring[j + 1] ?? 0];
      }
    }
  }
  // the top of the run is the end nearer the viewer in this model
  if (top[1] < bottom[1]) [top, bottom] = [bottom, top];
  const dx = bottom[0] - top[0];
  const dz = bottom[1] - top[1];
  const len = Math.hypot(dx, dz);
  const nx = -dz / len;
  const nz = dx / len;
  const samples = 40;
  const mids: { x: number; z: number; half: number }[] = [];
  for (let s = 0; s <= samples; s++) {
    const t = 0.03 + (s / samples) * 0.94;
    const px = top[0] + dx * t;
    const pz = top[1] + dz * t;
    let lo = 0;
    let hi = 0;
    for (let o = -80; o <= 80; o += 1) {
      if (pointInRing(px + nx * o, pz + nz * o, ring)) {
        lo = Math.min(lo, o);
        hi = Math.max(hi, o);
      }
    }
    const mid = (lo + hi) / 2;
    mids.push({ x: px + nx * mid, z: pz + nz * mid, half: Math.max(3, (hi - lo) / 2) });
  }
  return {
    at: (t) => {
      const f = Math.min(0.9999, Math.max(0, t)) * samples;
      const i = Math.floor(f);
      const a = mids[i] ?? { x: 0, z: 0, half: 3 };
      const b = mids[i + 1] ?? a;
      const k = f - i;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, half: a.half + (b.half - a.half) * k, nx, nz };
    },
  };
};

const skierGeometry = (): THREE.BufferGeometry => {
  const jacket = new THREE.Color(1, 1, 1);
  const trousers = new THREE.Color(0.1, 0.1, 0.12);
  const skin = new THREE.Color(0.9, 0.7, 0.6);
  const ski = new THREE.Color(0.25, 0.25, 0.3);
  const legs = new THREE.CapsuleGeometry(0.2, 0.5, 2, 6);
  legs.translate(0, 0.45, 0);
  const torso = new THREE.CapsuleGeometry(0.24, 0.45, 2, 6);
  torso.rotateX(0.35);
  torso.translate(0, 1.15, 0.1);
  const head = new THREE.SphereGeometry(0.17, 8, 6);
  head.translate(0, 1.68, 0.22);
  const skis = new THREE.BoxGeometry(0.42, 0.05, 1.9);
  skis.translate(0, 0.03, 0.15);
  return merged([paint(legs, () => trousers), paint(torso, () => jacket), paint(head, () => skin), paint(skis, () => ski)]);
};

export type Props = { group: THREE.Group; lights: THREE.Object3D[]; update: (time: number) => void };

export const buildProps = (data: SceneData, terrain: Terrain): Props => {
  const group = new THREE.Group();
  const lights: THREE.Object3D[] = [];
  const updates: ((time: number) => void)[] = [];
  const rand = rng(21);
  const steel = new THREE.MeshStandardMaterial({ color: '#59616b', roughness: 0.45, metalness: 0.8, envMapIntensity: 0.9 });
  const dummy = new THREE.Object3D();
  const colour = new THREE.Color();

  // ---- the lifts, on their mapped lines, as the surface tows of the rebuilt slope
  const pylons = data.near.pylons.map((p) => ringToModel(p) as [number, number]);
  const skier = skierGeometry();
  const people = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, envMapIntensity: 0.6 });
  for (const lift of data.near.lifts) {
    const line = ringToModel(lift.line);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i + 1 < line.length; i += 2) pts.push(new THREE.Vector3(line[i] ?? 0, 0, line[i + 1] ?? 0));
    const flat = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    const length = flat.getLength();
    const mastH = 7.5 * MASTS;
    const cablePts: THREE.Vector3[] = [];
    for (let s = 0; s <= 60; s++) {
      const p = flat.getPointAt(s / 60);
      cablePts.push(new THREE.Vector3(p.x, terrain.height(p.x, p.z) + mastH, p.z));
    }
    const cable = new THREE.CatmullRomCurve3(cablePts);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(cable, 120, 0.16, 4, false), steel);
    group.add(rope);

    const mine = pylons.filter(([x, z]) => pts.some((p) => Math.hypot(p.x - x, p.z - z) < 4));
    const ends = [pts[0], pts[pts.length - 1]].filter((p): p is THREE.Vector3 => p !== undefined).map((p) => [p.x, p.z] as [number, number]);
    const mastGeo = merged([
      new THREE.CylinderGeometry(0.28, 0.42, mastH, 6).translate(0, mastH / 2, 0),
      new THREE.BoxGeometry(3.4, 0.35, 0.35).translate(0, mastH, 0),
    ]);
    const masts = new THREE.InstancedMesh(mastGeo, steel, mine.length + ends.length);
    [...mine, ...ends].forEach(([x, z], i) => {
      dummy.position.set(x, terrain.height(x, z) - 0.4, z);
      dummy.rotation.set(0, Math.atan2(pts[0] ? (pts[pts.length - 1]?.x ?? 0) - pts[0].x : 0, pts[0] ? (pts[pts.length - 1]?.z ?? 0) - pts[0].z : 1), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      masts.setMatrixAt(i, dummy.matrix);
    });
    masts.castShadow = true;
    group.add(masts);

    // riders being pulled up, each on a hanger
    const riders = Math.max(2, Math.round(length / 34));
    const hangerGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 4).translate(0, 0.5, 0);
    const hangers = new THREE.InstancedMesh(hangerGeo, steel, riders);
    const towed = new THREE.InstancedMesh(skier, people, riders);
    const hues = Array.from({ length: riders }, () => rand());
    const taken = Array.from({ length: riders }, () => rand() < 0.62);
    // the baked line runs from the bottom station to the top
    const uphill = (pts[0]?.z ?? 0) < (pts[pts.length - 1]?.z ?? 0) ? 1 : -1;
    updates.push((time) => {
      for (let i = 0; i < riders; i++) {
        const raw = (i / riders + (time * 2.4) / length) % 1;
        const t = uphill > 0 ? raw : 1 - raw;
        const p = flat.getPointAt(t);
        const ahead = flat.getPointAt(Math.min(1, Math.max(0, t + 0.01 * uphill)));
        const ground = terrain.height(p.x, p.z);
        const heading = Math.atan2(ahead.x - p.x, ahead.z - p.z);
        const seat = taken[i] ? PEOPLE * 1.1 : mastH * 0.45;
        dummy.position.set(p.x, ground + seat, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, mastH - seat, 1);
        dummy.updateMatrix();
        hangers.setMatrixAt(i, dummy.matrix);
        dummy.position.set(p.x, ground, p.z);
        dummy.rotation.set(0, heading, 0);
        dummy.scale.setScalar(taken[i] ? PEOPLE : 0.0001);
        dummy.updateMatrix();
        towed.setMatrixAt(i, dummy.matrix);
        towed.setColorAt(i, colour.setHSL(hues[i] ?? 0, 0.7, 0.5));
      }
      hangers.instanceMatrix.needsUpdate = true;
      towed.instanceMatrix.needsUpdate = true;
      if (towed.instanceColor) towed.instanceColor.needsUpdate = true;
    });
    group.add(hangers, towed);
  }

  // ---- skiers on the piste
  const pisteRing = data.near.piste[0];
  if (pisteRing === undefined) throw new Error('scene.json has no piste outline');
  const axis = pisteAxis(ringToModel(pisteRing));
  const downhill = 13;
  const skiers = new THREE.InstancedMesh(skier, people, downhill);
  const runs = Array.from({ length: downhill }, (_v, i) => ({
    phase: rand(),
    speed: 0.028 + rand() * 0.02,
    swing: 0.45 + rand() * 0.35,
    turns: 5 + rand() * 4,
    // the first one down wears rust red
    hue: i === 0 ? 0.03 : rand(),
    sat: i === 0 ? 0.75 : 0.55 + rand() * 0.3,
  }));
  updates.push((time) => {
    runs.forEach((run, i) => {
      const t = (run.phase + time * run.speed) % 1;
      const a = axis.at(t);
      const side = Math.sin(t * run.turns * Math.PI * 2 + run.phase * 9);
      const x = a.x + a.nx * side * a.half * run.swing;
      const z = a.z + a.nz * side * a.half * run.swing;
      const b = axis.at(t + 0.01);
      const side2 = Math.sin((t + 0.01) * run.turns * Math.PI * 2 + run.phase * 9);
      const x2 = b.x + b.nx * side2 * b.half * run.swing;
      const z2 = b.z + b.nz * side2 * b.half * run.swing;
      dummy.position.set(x, terrain.height(x, z), z);
      dummy.rotation.set(0, Math.atan2(x2 - x, z2 - z), 0);
      dummy.scale.setScalar(PEOPLE);
      dummy.updateMatrix();
      skiers.setMatrixAt(i, dummy.matrix);
      skiers.setColorAt(i, colour.setHSL(run.hue, run.sat, 0.45));
    });
    skiers.instanceMatrix.needsUpdate = true;
    if (skiers.instanceColor) skiers.instanceColor.needsUpdate = true;
  });
  group.add(skiers);

  // ---- floodlights down both edges of the piste
  const mastH = 13 * MASTS;
  const lampHead = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#fff1d6', emissiveIntensity: 9, roughness: 0.4 });
  const poleGeo = new THREE.CylinderGeometry(0.22, 0.34, mastH, 6).translate(0, mastH / 2, 0);
  const headGeo = new THREE.BoxGeometry(2.2, 0.7, 1.1).translate(0, mastH, 0);
  const stations = [0.06, 0.3, 0.54, 0.78, 0.97];
  const poles = new THREE.InstancedMesh(poleGeo, steel, stations.length * 2);
  const heads = new THREE.InstancedMesh(headGeo, lampHead, stations.length * 2);
  stations.forEach((t, i) => {
    const a = axis.at(t);
    for (const side of [-1, 1]) {
      const x = a.x + a.nx * side * (a.half + 5);
      const z = a.z + a.nz * side * (a.half + 5);
      const y = terrain.height(x, z);
      dummy.position.set(x, y - 0.4, z);
      dummy.rotation.set(0, Math.atan2(a.nx * -side, a.nz * -side), 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      const k = i * 2 + (side > 0 ? 1 : 0);
      poles.setMatrixAt(k, dummy.matrix);
      heads.setMatrixAt(k, dummy.matrix);
      if ((i + (side > 0 ? 1 : 0)) % 2 === 0 && i < 4) {
        const light = new THREE.SpotLight('#ffe9c8', 1, 0, 0.62, 0.85, 2);
        light.position.set(x, y + mastH, z);
        const c = axis.at(Math.min(1, t + 0.07));
        light.target.position.set(c.x, terrain.height(c.x, c.z), c.z);
        light.userData['reach'] = 150;
        lights.push(light, light.target);
      }
    }
  });
  poles.castShadow = true;
  group.add(poles, heads);

  // ---- the lamps of the park, where they are mapped
  const lampSpots: [number, number][] = [];
  for (let i = 0; i + 1 < data.near.lamps.length; i += 2) {
    const [x, z] = ringToModel([data.near.lamps[i] ?? 0, data.near.lamps[i + 1] ?? 0]) as [number, number];
    if (Math.hypot(x, z) < DISC_R - 6 && z < CUT_Z - 3 && !inSkyline(x, z, 16)) lampSpots.push([x, z]);
  }
  const lampH = 5 * MASTS;
  const lampPoles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.16, lampH, 5).translate(0, lampH / 2, 0), steel, lampSpots.length);
  const bulbs = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.5, 8, 6).translate(0, lampH, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 4.4, 2.2) }),
    lampSpots.length,
  );
  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx === null) throw new Error('2D canvas is not available');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const pools = new THREE.InstancedMesh(
    new THREE.CircleGeometry(11, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: new THREE.Color(0.75, 0.46, 0.2),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
    lampSpots.length,
  );
  lampSpots.forEach(([x, z], i) => {
    const y = terrain.height(x, z);
    dummy.position.set(x, y - 0.3, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    lampPoles.setMatrixAt(i, dummy.matrix);
    bulbs.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, y + 0.5, z);
    dummy.updateMatrix();
    pools.setMatrixAt(i, dummy.matrix);
  });
  group.add(lampPoles, bulbs, pools);

  // ---- the gate at the foot of the run, for the opening
  const foot = axis.at(0.93);
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(foot.half * 0.8, 1.3, 8, 28, Math.PI),
    new THREE.MeshStandardMaterial({ color: '#b3202a', roughness: 0.55, envMapIntensity: 0.6 }),
  );
  arch.position.set(foot.x, terrain.height(foot.x, foot.z) - 0.5, foot.z);
  arch.rotation.y = Math.atan2(foot.nz, -foot.nx) + Math.PI / 2;
  arch.castShadow = true;
  group.add(arch);

  return {
    group,
    lights,
    update: (time) => {
      for (const u of updates) u(time);
    },
  };
};
