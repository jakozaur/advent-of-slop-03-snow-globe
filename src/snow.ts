import * as THREE from 'three';
import { FLOOR_Y, GLOBE_R, SCALE, type Terrain, rng } from './world';

const INNER = GLOBE_R * 0.955;

export type Snow = { points: THREE.Points; update: (dt: number, time: number) => void; shake: (strength: number) => void; resize: (pixelHeight: number) => void };

/**
 * Snow in the liquid of the globe. It falls all the time, since it is snowing in Warsaw;
 * a shake lifts what has settled and stirs everything round.
 */
export const buildSnow = (terrain: Terrain, count: number): Snow => {
  const rand = rng(12);
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const seed = new Float32Array(count);
  const settled = new Uint8Array(count);

  const ground = (x: number, z: number): number => FLOOR_Y + terrain.height(x / SCALE, z / SCALE) * SCALE;
  const drop = (i: number, anywhere: boolean): void => {
    for (;;) {
      const x = (rand() * 2 - 1) * INNER;
      const z = (rand() * 2 - 1) * INNER;
      const y = anywhere ? FLOOR_Y + rand() * (INNER - FLOOR_Y) : INNER * (0.45 + rand() * 0.5);
      if (x * x + y * y + z * z < INNER * INNER * 0.96 && y > ground(x, z)) {
        pos[i * 3] = x;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = z;
        break;
      }
    }
    vel[i * 3] = vel[i * 3 + 1] = vel[i * 3 + 2] = 0;
    settled[i] = 0;
  };
  for (let i = 0; i < count; i++) {
    drop(i, true);
    const r = rand();
    size[i] = r > 0.985 ? 1.9 + rand() * 1.2 : 0.55 + rand() * 0.8;
    seed[i] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float seed;
      uniform float uScale;
      varying float vSeed;
      varying float vFade;
      void main() {
        vSeed = seed;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = size * uScale / -mv.z;
        vFade = clamp(px, 0.35, 1.0);
        gl_PointSize = max(px * 1.6, 1.4);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vSeed;
      varying float vFade;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        // not quite round: flakes clump
        float a = atan(p.y, p.x);
        float r = length(p) * (1.0 + 0.08 * sin(a * 3.0 + vSeed * 40.0));
        float alpha = smoothstep(0.5, 0.05, r) * vFade * (0.55 + 0.4 * vSeed);
        gl_FragColor = vec4(vec3(0.86, 0.9, 1.0) * (0.75 + 0.5 * vSeed) * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;

  let energy = 0;
  let spin = 1;

  const update = (dt: number, time: number): void => {
    energy *= Math.exp(-dt / 1.3);
    const fall = 0.05;
    for (let i = 0; i < count; i++) {
      if (settled[i]) continue;
      const o = i * 3;
      const x = pos[o] ?? 0;
      const y = pos[o + 1] ?? 0;
      const z = pos[o + 2] ?? 0;
      const s = seed[i] ?? 0;
      // slow eddies of the liquid, plus the one big swirl a shake leaves behind
      const ex = Math.sin(y * 5.1 + time * 0.31 + s * 20) * 0.012 + Math.sin(z * 3.7 + time * 0.17) * 0.008;
      const ez = Math.cos(x * 4.3 + time * 0.27 + s * 13) * 0.012 + Math.cos(y * 3.1 + time * 0.21) * 0.008;
      const tx = ex + -z * energy * 1.5 * spin;
      const tz = ez + x * energy * 1.5 * spin;
      const ty = -fall * (0.6 + 0.8 * s) + energy * 0.35 * Math.sin(s * 50 + time * 3 + x * 9);
      const k = Math.min(1, dt * 3.5);
      const vx = (vel[o] ?? 0) + (tx - (vel[o] ?? 0)) * k;
      const vy = (vel[o + 1] ?? 0) + (ty - (vel[o + 1] ?? 0)) * k;
      const vz = (vel[o + 2] ?? 0) + (tz - (vel[o + 2] ?? 0)) * k;
      vel[o] = vx;
      vel[o + 1] = vy;
      vel[o + 2] = vz;
      let nx = x + vx * dt;
      let ny = y + vy * dt;
      let nz = z + vz * dt;
      const r = Math.hypot(nx, ny, nz);
      if (r > INNER) {
        nx *= INNER / r;
        ny *= INNER / r;
        nz *= INNER / r;
      }
      if (ny <= ground(nx, nz) + 0.002) {
        if (energy > 0.25) {
          ny = ground(nx, nz) + 0.004;
        } else if (i % 4 === 0) {
          // some of it lies where it lands, ready for the next shake
          settled[i] = 1;
          ny = ground(nx, nz) + 0.002;
        } else {
          drop(i, false);
          continue;
        }
      }
      pos[o] = nx;
      pos[o + 1] = ny;
      pos[o + 2] = nz;
    }
    geo.getAttribute('position').needsUpdate = true;
  };

  const shake = (strength: number): void => {
    energy = Math.min(1.6, energy + strength);
    spin = rand() > 0.5 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      if (!settled[i]) continue;
      settled[i] = 0;
      vel[i * 3] = (rand() - 0.5) * 0.9;
      vel[i * 3 + 1] = 0.25 + rand() * 0.9;
      vel[i * 3 + 2] = (rand() - 0.5) * 0.9;
    }
  };

  return {
    points,
    update,
    shake,
    resize: (pixelHeight) => {
      const u = mat.uniforms['uScale'];
      // sizes are in pixels for a flake in the middle of the globe at the default distance
      if (u) u.value = pixelHeight * 0.0075;
    },
  };
};
