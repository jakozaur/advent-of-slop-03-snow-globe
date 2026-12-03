import * as THREE from 'three';
import { CUT_Z, DISC_R, type Ring, type SceneData, type Terrain, ringToModel, rng } from './world';

const MASK = 2048;
const WALL_W = 4096;
const WALL_H = 1024;
/** Metres of height covered by the texture of the cut. */
const WALL_TOP = 96;

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx === null) throw new Error('2D canvas is not available');
  return [c, ctx];
};

const trace = (ctx: CanvasRenderingContext2D, ring: Ring, close: boolean): void => {
  const k = MASK / (2 * DISC_R);
  ctx.beginPath();
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const x = ((ring[i] ?? 0) + DISC_R) * k;
    const y = ((ring[i + 1] ?? 0) + DISC_R) * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (close) ctx.closePath();
};

/** Tileable snow grain as a normal map. */
const grainNormal = (): THREE.CanvasTexture => {
  const n = 256;
  const rand = rng(7);
  const height = new Float32Array(n * n);
  for (let octave = 0; octave < 5; octave++) {
    const cells = 8 << octave;
    const grid = new Float32Array(cells * cells).map(() => rand());
    const amp = 1 / (1 << octave);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const gx = (x / n) * cells;
        const gy = (y / n) * cells;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);
        const tx = gx - ix;
        const ty = gy - iy;
        const sx = tx * tx * (3 - 2 * tx);
        const sy = ty * ty * (3 - 2 * ty);
        const at = (cx: number, cy: number): number => grid[(cy % cells) * cells + (cx % cells)] ?? 0;
        const v = (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
        height[y * n + x] = (height[y * n + x] ?? 0) + v * amp;
      }
    }
  }
  const [c, ctx] = canvas(n, n);
  const img = ctx.createImageData(n, n);
  const at = (x: number, y: number): number => height[((y + n) % n) * n + ((x + n) % n)] ?? 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * n + x) * 4;
      img.data[o] = (-dx / len) * 127 + 128;
      img.data[o + 1] = (-dy / len) * 127 + 128;
      img.data[o + 2] = (1 / len) * 127 + 128;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.channel = 1;
  return tex;
};

/** Colour and roughness of the ground, drawn from the OpenStreetMap features. */
const groundMaps = (near: SceneData['near']): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } => {
  const [colour, c] = canvas(MASK, MASK);
  const [rough, r] = canvas(MASK, MASK);
  const k = MASK / (2 * DISC_R);
  c.fillStyle = '#eef2f8';
  c.fillRect(0, 0, MASK, MASK);
  r.fillStyle = 'rgb(0,235,0)';
  r.fillRect(0, 0, MASK, MASK);

  // soft drifts, so the snow is not one flat colour
  const rand = rng(11);
  for (let i = 0; i < 900; i++) {
    const x = rand() * MASK;
    const y = rand() * MASK;
    const rad = 20 + rand() * 90;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    const tone = rand() > 0.5 ? '255,255,255' : '196,208,226';
    g.addColorStop(0, `rgba(${tone},0.10)`);
    g.addColorStop(1, `rgba(${tone},0)`);
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // frozen ponds: dark ice under blown snow
  for (const ring of near.water) {
    const m = ringToModel(ring);
    trace(c, m, true);
    c.fillStyle = '#8fa3b6';
    c.fill();
    c.save();
    c.clip();
    for (let i = 0; i < 260; i++) {
      const x = rand() * MASK;
      const y = rand() * MASK;
      const rad = 10 + rand() * 60;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(238,243,250,0.55)');
      g.addColorStop(1, 'rgba(238,243,250,0)');
      c.fillStyle = g;
      c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    c.restore();
    c.lineWidth = 3 * k;
    c.strokeStyle = 'rgba(238,242,248,0.9)';
    c.stroke();
    trace(r, m, true);
    r.fillStyle = 'rgb(0,70,0)';
    r.fill();
  }

  c.lineCap = c.lineJoin = 'round';
  for (const road of near.roads) {
    trace(c, ringToModel(road), false);
    c.lineWidth = 6.5 * k;
    c.strokeStyle = 'rgba(120,128,140,0.75)';
    c.stroke();
    c.lineWidth = 2.2 * k;
    c.strokeStyle = 'rgba(70,74,84,0.55)';
    c.stroke();
  }
  for (const path of near.paths) {
    trace(c, ringToModel(path), false);
    c.lineWidth = 3.4 * k;
    c.strokeStyle = 'rgba(176,186,202,0.6)';
    c.stroke();
    c.lineWidth = 1.2 * k;
    c.strokeStyle = 'rgba(138,146,160,0.5)';
    c.stroke();
  }

  // the piste: groomed, brighter, with corduroy along the fall line
  for (const ring of near.piste) {
    const m = ringToModel(ring);
    trace(c, m, true);
    c.save();
    c.clip();
    c.fillStyle = '#fbfdff';
    c.fillRect(0, 0, MASK, MASK);
    const top = [m[0] ?? 0, m[1] ?? 0];
    let far = top;
    let best = 0;
    for (let i = 0; i + 1 < m.length; i += 2) {
      const d = Math.hypot((m[i] ?? 0) - (top[0] ?? 0), (m[i + 1] ?? 0) - (top[1] ?? 0));
      if (d > best) {
        best = d;
        far = [m[i] ?? 0, m[i + 1] ?? 0];
      }
    }
    const angle = Math.atan2((far[1] ?? 0) - (top[1] ?? 0), (far[0] ?? 0) - (top[0] ?? 0));
    c.translate(MASK / 2, MASK / 2);
    c.rotate(angle);
    c.strokeStyle = 'rgba(150,170,200,0.22)';
    c.lineWidth = 1;
    for (let y = -MASK; y < MASK; y += 3) {
      c.beginPath();
      c.moveTo(-MASK, y);
      c.lineTo(MASK, y);
      c.stroke();
    }
    c.restore();
    trace(r, m, true);
    r.fillStyle = 'rgb(0,200,0)';
    r.fill();
  }

  const map = new THREE.CanvasTexture(colour);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 8;
  const roughTex = new THREE.CanvasTexture(rough);
  roughTex.flipY = false;
  return { map, rough: roughTex };
};

/** The cut through the hill: rubble of the ruined city, then the city's waste, then soil. */
const cutTexture = (profile: (x: number) => number, halfWidth: number): THREE.CanvasTexture => {
  const [c, ctx] = canvas(WALL_W, WALL_H);
  const rand = rng(1945);
  const px = (x: number): number => ((x + halfWidth) / (2 * halfWidth)) * WALL_W;
  const py = (y: number): number => (1 - y / WALL_TOP) * WALL_H;
  const m = WALL_W / (2 * halfWidth);

  ctx.fillStyle = '#2b2622';
  ctx.fillRect(0, 0, WALL_W, WALL_H);

  // layers follow the shape of the heap as it grew
  const bands: [number, string][] = [
    [1.0, '#4a3c30'],
    [0.9, '#55463a'],
    [0.78, '#5f4a3c'],
    [0.62, '#6a4f40'],
    [0.47, '#63483b'],
    [0.33, '#5b453a'],
    [0.2, '#4d3f37'],
    [0.09, '#3a332f'],
  ];
  for (const [frac, fill] of bands) {
    const wobble = rand() * 10;
    ctx.beginPath();
    ctx.moveTo(0, WALL_H);
    for (let x = -halfWidth; x <= halfWidth; x += 2) {
      const y = profile(x) * frac + Math.sin(x * 0.05 + wobble) * 1.4 * frac + Math.sin(x * 0.013 + wobble * 2) * 2.5 * frac;
      ctx.lineTo(px(x), py(Math.max(0, y)));
    }
    ctx.lineTo(WALL_W, WALL_H);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  const chunk = (x: number, y: number, w: number, h: number, rot: number, fill: string): void => {
    ctx.save();
    ctx.translate(px(x), py(y));
    ctx.rotate(rot);
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = fill;
    ctx.fillRect((-w * m) / 2, (-h * m) / 2, w * m, h * m);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect((-w * m) / 2, (-h * m) / 2, w * m, Math.max(1, h * m * 0.22));
    ctx.restore();
  };

  // whole pieces of wall, bricks still in their courses
  for (let i = 0; i < 46; i++) {
    const x = (rand() * 2 - 1) * halfWidth * 0.96;
    const rel = 0.14 + rand() * 0.52;
    const y = profile(x) * rel;
    if (y < 1.5) continue;
    const w = 7 + rand() * 9;
    const h = 4 + rand() * 5;
    ctx.save();
    ctx.translate(px(x), py(y));
    ctx.rotate((rand() - 0.5) * 1.6);
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = `hsl(${12 + rand() * 10},${38 + rand() * 18}%,${24 + rand() * 9}%)`;
    ctx.fillRect((-w * m) / 2, (-h * m) / 2, w * m, h * m);
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(214,200,180,0.38)';
    ctx.lineWidth = 1;
    const course = 0.75 * m;
    for (let row = 0; row * course < h * m; row++) {
      const yy = (-h * m) / 2 + row * course;
      ctx.beginPath();
      ctx.moveTo((-w * m) / 2, yy);
      ctx.lineTo((w * m) / 2, yy);
      ctx.stroke();
      for (let xx = (-w * m) / 2 + (row % 2 ? course : 0); xx < (w * m) / 2; xx += course * 2) {
        ctx.beginPath();
        ctx.moveTo(xx, yy);
        ctx.lineTo(xx, yy + course);
        ctx.stroke();
      }
    }
    // an empty window, sometimes
    if (rand() > 0.45) {
      ctx.fillStyle = '#15110f';
      ctx.fillRect(-w * m * 0.14, -h * m * 0.3, w * m * 0.26, h * m * 0.6);
    }
    ctx.restore();
  }

  // loose rubble
  for (let i = 0; i < 11000; i++) {
    const x = (rand() * 2 - 1) * halfWidth;
    const top = profile(x);
    if (top < 1) continue;
    const rel = rand() ** 0.8;
    const y = top * rel * 0.975;
    const rot = (rand() - 0.5) * Math.PI;
    const pick = rand();
    if (rel < 0.1) {
      if (pick < 0.5) chunk(x, y, 0.8 + rand() * 1.4, 0.5 + rand(), rot, `hsl(28,${6 + rand() * 8}%,${22 + rand() * 12}%)`);
    } else if (rel < 0.72) {
      if (pick < 0.56) {
        chunk(x, y, 1.5 + rand() * 1.5, 0.75 + rand() * 0.6, rot, `hsl(${6 + rand() * 18},${42 + rand() * 26}%,${27 + rand() * 20}%)`);
      } else if (pick < 0.8) {
        chunk(x, y, 1.2 + rand() * 3.4, 0.9 + rand() * 2, rot, `hsl(${30 + rand() * 20},${3 + rand() * 7}%,${42 + rand() * 24}%)`);
      } else if (pick < 0.9) {
        chunk(x, y, 1 + rand() * 2.2, 0.7 + rand() * 1.1, rot, `hsl(${38 + rand() * 12},${18 + rand() * 16}%,${62 + rand() * 16}%)`);
      } else {
        chunk(x, y, 1 + rand() * 2.6, 0.5 + rand() * 0.9, rot, `hsl(20,${4 + rand() * 6}%,${7 + rand() * 7}%)`);
      }
    } else if (pick < 0.42) {
      // the later years: municipal waste and soil
      const hue = [205, 32, 48, 30, 20][Math.floor(rand() * 5)] ?? 30;
      chunk(x, y, 0.7 + rand() * 1.5, 0.4 + rand() * 0.7, rot, `hsl(${hue},${6 + rand() * 14}%,${26 + rand() * 30}%)`);
    }
  }

  // bent steel
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const x = (rand() * 2 - 1) * halfWidth * 0.97;
    const y = profile(x) * (0.12 + rand() * 0.58);
    if (y < 1.5) continue;
    const len = 5 + rand() * 13;
    const a = (rand() - 0.5) * 2.4;
    ctx.strokeStyle = `hsl(${14 + rand() * 12},${45 + rand() * 25}%,${16 + rand() * 12}%)`;
    ctx.lineWidth = (0.35 + rand() * 0.45) * m;
    ctx.beginPath();
    ctx.moveTo(px(x), py(y));
    ctx.quadraticCurveTo(
      px(x + Math.cos(a) * len * 0.5) + (rand() - 0.5) * 50,
      py(y + Math.sin(a) * len * 0.5) + (rand() - 0.5) * 50,
      px(x + Math.cos(a) * len),
      py(y + Math.sin(a) * len),
    );
    ctx.stroke();
  }

  // topsoil, then the first centimetres of snow
  for (const [depth, style, width] of [
    [1.2, '#3a2b20', 2.2],
    [0.1, '#eef2f8', 0.9],
  ] as const) {
    ctx.beginPath();
    for (let x = -halfWidth; x <= halfWidth; x += 2) {
      const y = Math.max(0, profile(x) - depth);
      if (x === -halfWidth) ctx.moveTo(px(x), py(y));
      else ctx.lineTo(px(x), py(y));
    }
    ctx.strokeStyle = style;
    ctx.lineWidth = width * m;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 8;
  return tex;
};

export const buildTerrain = (data: SceneData, terrain: Terrain): THREE.Group => {
  const group = new THREE.Group();
  const { map, rough } = groundMaps(data.near);
  const grain = grainNormal();
  const snow = new THREE.MeshStandardMaterial({
    map,
    roughnessMap: rough,
    roughness: 1,
    metalness: 0,
    normalMap: grain,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMapIntensity: 0.08,
  });

  // ---- the ground, from the terrain model, as far forward as the cut
  const step = 2;
  const cols = Math.floor((2 * DISC_R) / step) + 1;
  const rows = Math.floor((DISC_R + CUT_Z) / step) + 1;
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const uv1 = new Float32Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = -DISC_R + i * step;
      const z = CUT_Z - j * step;
      const o = j * cols + i;
      pos[o * 3] = x;
      pos[o * 3 + 1] = terrain.uncut(x, z);
      pos[o * 3 + 2] = z;
      uv[o * 2] = (x + DISC_R) / (2 * DISC_R);
      uv[o * 2 + 1] = (z + DISC_R) / (2 * DISC_R);
      uv1[o * 2] = x / 14;
      uv1[o * 2 + 1] = z / 14;
    }
  }
  const index: number[] = [];
  const limit = (DISC_R + step) ** 2;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const x = -DISC_R + i * step;
      const z = CUT_Z - j * step;
      if (x * x + z * z > limit && (x + step) ** 2 + (z - step) ** 2 > limit) continue;
      const a = j * cols + i;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  ground.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  ground.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  ground.setIndex(index);
  ground.computeVertexNormals();
  const groundMesh = new THREE.Mesh(ground, snow);
  groundMesh.receiveShadow = true;
  groundMesh.castShadow = true;
  group.add(groundMesh);

  // ---- the flat floor under it all, seen in front of the cut
  const floor = new THREE.CircleGeometry(DISC_R + 3, 96);
  floor.rotateX(-Math.PI / 2);
  const fp = floor.getAttribute('position');
  const fuv = new Float32Array(fp.count * 2);
  const fuv1 = new Float32Array(fp.count * 2);
  for (let i = 0; i < fp.count; i++) {
    fuv[i * 2] = (fp.getX(i) + DISC_R) / (2 * DISC_R);
    fuv[i * 2 + 1] = (fp.getZ(i) + DISC_R) / (2 * DISC_R);
    fuv1[i * 2] = fp.getX(i) / 14;
    fuv1[i * 2 + 1] = fp.getZ(i) / 14;
  }
  floor.setAttribute('uv', new THREE.BufferAttribute(fuv, 2));
  floor.setAttribute('uv1', new THREE.BufferAttribute(fuv1, 2));
  const floorMesh = new THREE.Mesh(floor, snow);
  floorMesh.position.y = -0.25;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // ---- a bank of snow against the glass
  const bank = new THREE.TorusGeometry(DISC_R + 1, 5, 10, 120);
  bank.rotateX(Math.PI / 2);
  bank.scale(1, 0.55, 1);
  const bankMesh = new THREE.Mesh(bank, new THREE.MeshStandardMaterial({ color: '#eef2f8', roughness: 0.95, envMapIntensity: 0.22 }));
  bankMesh.receiveShadow = true;
  group.add(bankMesh);

  // ---- the cut
  const halfWidth = Math.sqrt(DISC_R * DISC_R - CUT_Z * CUT_Z);
  const profile = (x: number): number => terrain.uncut(x, CUT_Z);
  const wallTex = cutTexture(profile, halfWidth);
  const segs = Math.floor((2 * halfWidth) / step);
  const wp: number[] = [];
  const wuv: number[] = [];
  const widx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const x = -halfWidth + (i / segs) * 2 * halfWidth;
    const top = profile(x);
    wp.push(x, -0.3, CUT_Z, x, top, CUT_Z);
    wuv.push(i / segs, 1, i / segs, 1 - top / WALL_TOP);
    if (i < segs) {
      const a = i * 2;
      widx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
  wall.setIndex(widx);
  wall.computeVertexNormals();
  const wallMesh = new THREE.Mesh(
    wall,
    new THREE.MeshStandardMaterial({ map: wallTex, bumpMap: wallTex, bumpScale: 2.5, roughness: 0.92, envMapIntensity: 0.35 }),
  );
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  // pieces that stand proud of the cut, and those that have fallen out of it
  const rand = rng(44);
  const count = 900;
  const chunks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.35 }),
    count,
  );
  const dummy = new THREE.Object3D();
  const colour = new THREE.Color();
  let placed = 0;
  for (let tries = 0; placed < count && tries < count * 20; tries++) {
    const fallen = placed % 6 === 0;
    const x = (rand() * 2 - 1) * halfWidth * 0.97;
    const top = profile(x);
    const pick = rand();
    if (fallen) {
      if (top < 6) continue;
      dummy.position.set(x, rand() * 0.6, CUT_Z + 1 + rand() ** 2 * Math.min(16, top * 0.4));
    } else {
      const rel = 0.1 + rand() * 0.62;
      if (top < 4) continue;
      dummy.position.set(x, top * rel, CUT_Z + rand() * 0.5);
    }
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    if (pick < 0.62) {
      dummy.scale.set(1.1 + rand() * 0.7, 0.5 + rand() * 0.3, 0.5 + rand() * 0.35);
      colour.setHSL(0.02 + rand() * 0.045, 0.4 + rand() * 0.2, 0.16 + rand() * 0.13);
    } else if (pick < 0.9) {
      dummy.scale.set(0.8 + rand() * 1.8, 0.6 + rand() * 0.9, 0.5 + rand() * 0.7);
      colour.setHSL(0.09, 0.04 + rand() * 0.05, 0.24 + rand() * 0.2);
    } else {
      dummy.scale.set(3 + rand() * 5, 0.25, 0.25);
      colour.setHSL(0.05, 0.5, 0.1 + rand() * 0.08);
    }
    dummy.updateMatrix();
    chunks.setMatrixAt(placed, dummy.matrix);
    chunks.setColorAt(placed, colour);
    placed++;
  }
  chunks.count = placed;
  chunks.castShadow = true;
  chunks.receiveShadow = true;
  group.add(chunks);

  // snow lying on the lip of the cut
  const lip: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i += 2) {
    const x = -halfWidth + (i / segs) * 2 * halfWidth;
    lip.push(new THREE.Vector3(x, profile(x) + 0.2, CUT_Z));
  }
  const lipMesh = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lip), segs, 0.9, 6, false),
    new THREE.MeshStandardMaterial({ color: '#f1f4f9', roughness: 0.95, envMapIntensity: 0.22 }),
  );
  lipMesh.castShadow = true;
  group.add(lipMesh);

  return group;
};
