import * as THREE from 'three';
import { SKY_ARC_HALF, SKY_ARC_MID } from './buildings';
import { FLOOR_Y, GLOBE_R } from './world';

const EQUIRECT = /* glsl */ `
  vec3 room(sampler2D map, vec3 dir) {
    float u = atan(dir.z, dir.x) * 0.15915494309189535 + 0.5;
    float v = asin(clamp(dir.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5;
    return texture2D(map, vec2(u, v)).rgb;
  }
`;

/** Thin blown glass: what it shows is the room reflected in it, strongest at the rim. */
const glassMaterial = (env: THREE.Texture, inside: boolean): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: { uEnv: { value: env }, uInside: { value: inside ? 1 : 0 }, uGain: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vWorldN;
      varying vec3 vWorldP;
      void main() {
        vWorldN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorldP = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uEnv;
      uniform float uInside;
      uniform float uGain;
      varying vec3 vWorldN;
      varying vec3 vWorldP;
      ${EQUIRECT}
      void main() {
        vec3 n = normalize(vWorldN);
        vec3 v = normalize(cameraPosition - vWorldP);
        if (uInside > 0.5) n = -n;
        float nv = clamp(dot(n, v), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
        vec3 r = reflect(-v, n);
        vec3 refl = min(room(uEnv, r), vec3(24.0)) * uGain;
        // the far wall of the globe only returns its brightest lights
        float strength = mix(1.0, 0.35, uInside);
        // thick glass at the rim: a little darker, a little green
        float rim = pow(1.0 - nv, 3.0) * (1.0 - uInside);
        float alpha = clamp(fresnel * strength + rim * 0.22, 0.0, 1.0);
        vec3 col = refl * fresnel * strength + vec3(0.012, 0.02, 0.018) * rim;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: inside ? THREE.BackSide : THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

/** Blue hour painted in the air behind the skyline, fading into clear glass. */
const dusk = (): THREE.Mesh => {
  const geo = new THREE.SphereGeometry(GLOBE_R * 0.962, 96, 48);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMid: { value: SKY_ARC_MID }, uHalf: { value: SKY_ARC_HALF }, uFloor: { value: FLOOR_Y } },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uMid;
      uniform float uHalf;
      uniform float uFloor;
      varying vec3 vP;
      void main() {
        float az = atan(vP.x, -vP.z) - uMid;
        float side = 1.0 - smoothstep(uHalf * 0.8, uHalf * 1.45, abs(az));
        float h = (vP.y - uFloor) / 1.0;
        float up = 1.0 - smoothstep(0.1, 0.82, h);
        vec3 low = vec3(0.5, 0.26, 0.2);
        vec3 mid = vec3(0.1, 0.15, 0.36);
        vec3 high = vec3(0.025, 0.045, 0.14);
        vec3 col = mix(low, mid, smoothstep(0.02, 0.26, h));
        col = mix(col, high, smoothstep(0.22, 0.7, h));
        float a = side * up * 0.94 * step(0.0, h);
        gl_FragColor = vec4(col * a, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -2;
  return mesh;
};

const plaqueTexture = (): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } => {
  const w = 1536;
  const h = 512;
  const make = (bump: boolean): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx === null) throw new Error('2D canvas is not available');
    ctx.fillStyle = bump ? '#fff' : '#c9a25a';
    ctx.fillRect(0, 0, w, h);
    if (!bump) {
      // brushed along its length
      for (let i = 0; i < 2600; i++) {
        const y = Math.random() * h;
        ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? '255,236,190' : '70,48,16'},${0.03 + Math.random() * 0.05})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.random() * w * 0.6, y);
        ctx.lineTo(w * 0.4 + Math.random() * w * 0.6, y);
        ctx.stroke();
      }
    }
    const ink = bump ? '#000' : '#2a1c0a';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.strokeRect(26, 26, w - 52, h - 52);
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 40, w - 80, h - 80);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 118px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    ctx.fillText('Górka Szczęśliwicka', w / 2, 158);
    ctx.font = 'italic 62px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    ctx.fillText('Warsaw’s highest “mountain”', w / 2, 290);
    ctx.font = '500 40px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '5px';
    ctx.fillText('152 M ABOVE SEA LEVEL  ·  OCHOTA, WARSAW, POLAND', w / 2, 400);
    const tex = new THREE.CanvasTexture(c);
    if (!bump) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  };
  return { map: make(false), bump: make(true) };
};

export type Globe = { group: THREE.Group; inner: THREE.Group };

export const buildGlobe = (env: THREE.Texture, textures: { wood: THREE.Texture; woodNormal: THREE.Texture; woodArm: THREE.Texture }): Globe => {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);

  const sphere = new THREE.SphereGeometry(GLOBE_R, 128, 96);
  const back = new THREE.Mesh(sphere, glassMaterial(env, true));
  back.renderOrder = -3;
  const front = new THREE.Mesh(sphere, glassMaterial(env, false));
  front.renderOrder = 20;
  group.add(back, dusk(), front);

  // ---- the turned base
  const lip = Math.sqrt(GLOBE_R * GLOBE_R - FLOOR_Y * FLOOR_Y);
  const top = FLOOR_Y + 0.012;
  const profile: [number, number][] = [
    [0, -1.08],
    [1.1, -1.08],
    [1.125, -1.065],
    [1.13, -1.02],
    [1.105, -0.985],
    [1.06, -0.965],
    [1.03, -0.93],
    [1.012, -0.68],
    [1.02, -0.64],
    [1.045, -0.61],
    [1.05, -0.57],
    [1.03, -0.54],
    [0.995, -0.52],
    [0.978, -0.47],
    [0.97, top - 0.012],
    [0.962, top],
    [lip + 0.012, top],
    [lip + 0.004, top - 0.03],
  ];
  const lathe = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    160,
  );
  const wood = textures.wood.clone();
  const woodNormal = textures.woodNormal.clone();
  const woodArm = textures.woodArm.clone();
  for (const t of [wood, woodNormal, woodArm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(5, 1.2);
    t.needsUpdate = true;
  }
  const baseMat = new THREE.MeshPhysicalMaterial({
    map: wood,
    normalMap: woodNormal,
    roughnessMap: woodArm,
    color: '#a8683c',
    roughness: 0.75,
    clearcoat: 0.7,
    clearcoatRoughness: 0.22,
  });
  const base = new THREE.Mesh(lathe, baseMat);
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // the dark groove the glass sits in, and a brass collar under it
  const groove = new THREE.Mesh(
    new THREE.TorusGeometry(lip + 0.006, 0.012, 8, 160).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#0b0908', roughness: 0.6 }),
  );
  groove.position.y = top;
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a25a', metalness: 1, roughness: 0.28 });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.012, 0.02, 12, 160).rotateX(Math.PI / 2), brass);
  collar.position.y = -0.655;
  const foot = new THREE.Mesh(new THREE.TorusGeometry(1.095, 0.016, 12, 160).rotateX(Math.PI / 2), brass);
  foot.position.y = -0.975;
  group.add(groove, collar, foot);

  // ---- the plaque
  const { map, bump } = plaqueTexture();
  const arc = 0.76;
  const plaqueGeo = new THREE.CylinderGeometry(1.026, 1.026, 0.2, 48, 1, true, -arc / 2, arc);
  const plaque = new THREE.Mesh(
    plaqueGeo,
    new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 1.4, metalness: 1, roughness: 0.36, envMapIntensity: 1.1 }),
  );
  plaque.position.y = -0.81;
  group.add(plaque);

  return { group, inner };
};

/** The table the globe stands on, with the soft shadow under its base. */
export const buildTable = (textures: { wood: THREE.Texture; woodNormal: THREE.Texture; woodArm: THREE.Texture }): THREE.Group => {
  const group = new THREE.Group();
  for (const t of [textures.wood, textures.woodNormal, textures.woodArm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(7, 7);
    t.anisotropy = 16;
  }
  const table = new THREE.Mesh(
    new THREE.CircleGeometry(16, 96).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      map: textures.wood,
      normalMap: textures.woodNormal,
      roughnessMap: textures.woodArm,
      aoMap: textures.woodArm,
      color: '#8a6a52',
      roughness: 0.85,
    }),
  );
  table.position.y = -1.08;
  table.receiveShadow = true;
  group.add(table);

  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx === null) throw new Error('2D canvas is not available');
  const g = ctx.createRadialGradient(256, 256, 60, 256, 256, 256);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.42, 'rgba(0,0,0,0.86)');
  g.addColorStop(0.56, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.78, 'rgba(0,0,0,0.12)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  shadow.position.set(0.12, -1.075, 0.1);
  group.add(shadow);
  return group;
};
