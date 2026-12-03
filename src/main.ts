import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { buildCity, buildParkBuildings } from './buildings';
import { buildGlobe, buildTable } from './globe';
import { buildProps, buildTrees } from './props';
import { buildSnow } from './snow';
import { buildTerrain } from './terrain';
import { FLOOR_Y, SCALE, loadWorld } from './world';

const need = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (el === null) throw new Error(`Missing ${selector} in index.html`);
  return el;
};

const status = need<HTMLElement>('#status');
const canvas = need<HTMLCanvasElement>('#view');

const texture = (url: string, srgb: boolean): Promise<THREE.Texture> =>
  new THREE.TextureLoader().loadAsync(url).then((t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });

/** Turns the room around the globe by a fraction of a full turn, by rolling the rows of the panorama. */
const turn = (panorama: THREE.DataTexture, fraction: number): void => {
  const { data, width, height } = panorama.image as { data: Uint16Array; width: number; height: number };
  const shift = Math.round(width * fraction) * 4;
  const row = new Uint16Array(width * 4);
  for (let y = 0; y < height; y++) {
    const line = data.subarray(y * width * 4, (y + 1) * width * 4);
    row.set(line.subarray(shift));
    row.set(line.subarray(0, shift), width * 4 - shift);
    line.set(row);
  }
  panorama.needsUpdate = true;
};

const start = async (): Promise<void> => {
  const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, phone ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // nothing that casts a shadow moves, so the shadow map is drawn once
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const [{ data, terrain }, env, wood, woodNormal, woodArm] = await Promise.all([
    loadWorld(),
    new HDRLoader().loadAsync('./assets/room_1k.hdr'),
    texture('./assets/table_diff.jpg', true),
    texture('./assets/table_nor_gl.jpg', false),
    texture('./assets/table_arm.jpg', false),
  ]);

  const scene = new THREE.Scene();
  // the room is turned so its lit tree and fairy lights sit behind the globe
  turn(env, 0.09);
  env.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = env;
  scene.background = env;
  scene.backgroundBlurriness = 0.13;
  scene.backgroundIntensity = 0.3;
  scene.environmentIntensity = 0.9;

  const camera = new THREE.PerspectiveCamera(24, 1, 0.5, 80);
  const target = new THREE.Vector3(0, -0.12, 0);

  // ---- the object
  const globe = buildGlobe(env, { wood, woodNormal, woodArm });
  scene.add(globe.group, buildTable({ wood, woodNormal, woodArm }));

  const diorama = new THREE.Group();
  diorama.scale.setScalar(SCALE);
  diorama.position.y = FLOOR_Y;
  globe.inner.add(diorama);
  const city = buildCity(data);
  const props = buildProps(data, terrain);
  diorama.add(buildTerrain(data, terrain), buildTrees(data, terrain), buildParkBuildings(data, terrain), city.mesh, city.beacons, props.group);
  for (const light of props.lights) {
    diorama.add(light);
    if (light instanceof THREE.SpotLight) light.intensity = 0.2;
  }

  const snow = buildSnow(terrain, phone ? 1300 : 2600);
  globe.inner.add(snow.points);

  // ---- light: the last of the day through a window, cool, from the upper left
  const sky = new THREE.DirectionalLight('#8aa6ff', 0.62);
  scene.add(new THREE.HemisphereLight('#7f9df0', '#28304e', 0.55));
  sky.position.set(-2.2, 3.4, 2.4);
  sky.castShadow = true;
  sky.shadow.mapSize.setScalar(phone ? 2048 : 4096);
  const sc = sky.shadow.camera;
  sc.left = sc.bottom = -1.7;
  sc.right = sc.top = 1.7;
  sc.near = 1;
  sc.far = 9;
  sky.shadow.bias = -0.0004;
  sky.shadow.normalBias = 0.006;
  sky.shadow.radius = 3;
  scene.add(sky);

  // ---- picture
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: phone ? 2 : 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.55, 1.1);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.rotateSpeed = 0.5;
  controls.minPolarAngle = 1.0;
  controls.maxPolarAngle = 1.52;
  controls.minAzimuthAngle = -0.85;
  controls.maxAzimuthAngle = 0.85;

  let homeDistance = 7;
  const resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    // fit the globe and its base: by height on a wide window, by width on a tall one
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const previous = homeDistance;
    homeDistance = Math.max(1.4 / half, 1.42 / (half * camera.aspect));
    controls.minDistance = homeDistance * 0.42;
    controls.maxDistance = homeDistance * 1.25;
    camera.updateProjectionMatrix();
    const offset = camera.position.clone().sub(controls.target);
    if (offset.lengthSq() < 0.01) offset.set(0, 0.2, 1).normalize().multiplyScalar(homeDistance);
    else offset.multiplyScalar(homeDistance / previous);
    camera.position.copy(controls.target).add(offset);
    snow.resize(h * renderer.getPixelRatio());
    const size = need<HTMLElement>('#app').style;
    size.setProperty('--h', `${h}px`);
  };
  camera.position.set(0, 0, 0).copy(target);
  window.addEventListener('resize', resize);
  resize();

  // ---- shaking
  let wobble = 0;
  const shake = (strength: number): void => {
    snow.shake(strength);
    wobble = Math.min(1, wobble + strength);
  };
  need<HTMLButtonElement>('#shake').addEventListener('click', () => {
    shake(1);
    const motion = window.DeviceMotionEvent as (typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }) | undefined;
    // on a phone, a real shake works too, once the browser allows it
    if (motion?.requestPermission) void motion.requestPermission().catch(() => undefined);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      shake(1);
    }
  });
  window.addEventListener('devicemotion', (e) => {
    const a = e.acceleration;
    if (a && Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0) > 16) shake(0.6);
  });
  // a hard flick of the pointer stirs it as well
  let lastX = 0;
  let lastT = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    const now = performance.now();
    const speed = Math.abs(e.clientX - lastX) / Math.max(1, now - lastT);
    if (lastT > 0 && now - lastT < 60 && speed > 2.4) shake(0.25);
    lastX = e.clientX;
    lastT = now;
  });

  let idleSince = performance.now();
  let touched = false;
  controls.addEventListener('start', () => {
    touched = true;
  });
  controls.addEventListener('end', () => {
    idleSince = performance.now();
    touched = false;
  });

  // ---- the story panel
  const story = need<HTMLElement>('#story');
  const toggle = need<HTMLButtonElement>('#story-toggle');
  const setStory = (open: boolean): void => {
    story.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setStory(story.hasAttribute('hidden')));
  need<HTMLButtonElement>('#story-close').addEventListener('click', () => setStory(false));

  // ---- name tags over the towers
  const tagLayer = need<HTMLElement>('#tags');
  const tagToggle = need<HTMLButtonElement>('#tags-toggle');
  const tags = city.landmarks.map((mark, i) => {
    const el = document.createElement('span');
    el.textContent = mark.name;
    if (i === 0) el.className = 'main';
    tagLayer.append(el);
    return { el, at: mark.position, world: new THREE.Vector3() };
  });
  tagToggle.addEventListener('click', () => {
    const show = tagLayer.hasAttribute('hidden');
    tagLayer.toggleAttribute('hidden', !show);
    tagToggle.setAttribute('aria-pressed', String(show));
  });
  const placeTags = (): void => {
    if (tagLayer.hasAttribute('hidden')) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const spots = tags.map((tag) => {
      tag.world.copy(tag.at);
      diorama.localToWorld(tag.world).project(camera);
      return { tag, x: (tag.world.x * 0.5 + 0.5) * w, y: (-tag.world.y * 0.5 + 0.5) * h };
    });
    // neighbours on screen get stems of different lengths, so the names do not collide
    spots.sort((a, b) => a.x - b.x);
    const placed: { x: number; y: number; half: number }[] = [];
    spots.forEach((s) => {
      // the shortest stem that keeps this name clear of the ones already placed
      const half = s.tag.el.offsetWidth * 0.5 + 6;
      let stem = 14;
      for (let row = 0; row < 7; row++, stem += 17) {
        const y = s.y - stem;
        if (placed.every((p) => Math.abs(p.x - s.x) > p.half + half || Math.abs(p.y - y) > 15)) break;
      }
      placed.push({ x: s.x, y: s.y - stem, half });
      s.tag.el.style.setProperty('--stem', `${stem}px`);
      s.tag.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  };

  const timer = new THREE.Timer();
  let time = 0;
  let first = true;
  renderer.setAnimationLoop(() => {
    timer.update();
    const dt = Math.min(0.05, timer.getDelta());
    if (document.hidden) return;
    time += dt;
    props.update(time);
    city.update(time);
    snow.update(dt, time);

    wobble *= Math.exp(-dt / 0.35);
    globe.group.rotation.z = Math.sin(time * 38) * 0.035 * wobble;
    globe.group.position.x = Math.sin(time * 31) * 0.03 * wobble;

    // left alone, the camera drifts slowly from side to side
    if (!still && !touched && performance.now() - idleSince > 4000) {
      const az = controls.getAzimuthalAngle();
      const want = Math.sin(time * 0.11) * 0.22;
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, (want - az) * Math.min(1, dt * 0.25));
      camera.position.copy(controls.target).add(offset);
    }
    controls.update();
    composer.render(dt);
    placeTags();
    if (first) {
      first = false;
      renderer.shadowMap.needsUpdate = true;
      canvas.classList.add('ready');
      status.textContent = '';
      (window as unknown as { __ready: boolean }).__ready = true;
    }
  });

  // for taking the still: a fixed moment, a fixed camera
  (window as unknown as { __globe: unknown }).__globe = { camera, controls, shake, renderer, bloom, sky, scene };
};

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  status.classList.add('failed');
  status.textContent = `The globe could not be drawn here: ${message}`;
  console.error(error);
});
