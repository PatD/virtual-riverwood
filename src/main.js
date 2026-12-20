import * as THREE from 'three';
import './style.css';
import { loadWorldData } from './world/data.js';
import { GroundMap } from './world/groundmap.js';
import { buildTerrain } from './world/terrain.js';
import { Atmosphere } from './world/atmosphere.js';
import { FogWall } from './world/fogwall.js';
import { makeMaterials } from './world/textures.js';
import { Village } from './world/houses.js';
import { buildVegetation } from './world/vegetation.js';
import { buildCommons } from './world/commons.js';
import { Collision } from './world/collision.js';
import { Effects } from './world/effects.js';
import { Life } from './life/life.js';
import { Player } from './player.js';
import { HUD } from './ui/hud.js';
import { Controls } from './controls.js';
import { chooseWaystones, buildWaystones } from './world/waystones.js';
import { Soundscape } from './audio.js';
import { getWeather, describe } from './weather.js';
import { registerSW } from 'virtual:pwa-register';

const $ = (id) => document.getElementById(id);
const bar = $('loading-bar'), text = $('loading-text'), enter = $('enter'), title = $('title');
let tStep = performance.now();
const step = async (frac, msg) => {
  if (import.meta.env.DEV) console.info(`[load] ${(performance.now() - tStep).toFixed(0)} ms, next: ${msg}`);
  tStep = performance.now();
  bar.style.width = `${Math.round(frac * 100)}%`;
  text.textContent = msg;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
};

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 2000);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Offline support: the service worker caches the whole site after the first visit.
const offlineNote = $('offline-note');
registerSW({
  immediate: true,
  onOfflineReady() { offlineNote.textContent = 'Saved for offline play. Riverwood will load without a connection next time.'; },
});
if (!navigator.onLine) offlineNote.textContent = 'Playing offline.';
else if (navigator.serviceWorker?.controller) offlineNote.textContent = 'Available offline on this device.';

async function init() {
  // Ask for the weather straight away; it arrives while the village is built.
  const weatherPromise = getWeather();
  await step(0.05, 'Reading the old maps…');
  const world = await loadWorldData((f) => (bar.style.width = `${f * 100}%`));

  await step(0.32, 'Painting the snowfields…');
  const ground = new GroundMap(world);
  const materials = makeMaterials();

  await step(0.42, 'Raising the longhouses…');
  const village = new Village(world, ground, materials);
  scene.add(village.build());

  await step(0.6, 'Setting up the market…');
  const commons = buildCommons(world, ground, village, materials);
  scene.add(commons.group);

  // Waystones go in before the trees so no pine grows through one.
  const waystones = chooseWaystones(world, 8);
  scene.add(buildWaystones(world, ground, village, waystones));

  await step(0.68, 'Planting the pines…');
  const trees = buildVegetation(world, ground, village);
  scene.add(trees);

  await step(0.78, 'Letting the snow settle…');
  scene.add(buildTerrain(world, ground.texture()));
  const atmosphere = new Atmosphere(scene, renderer);
  let weather = null;
  weatherPromise.then((w) => {
    weather = w;
    if (w) {
      atmosphere.setWeather(w);
      // Start already looking like the real sky rather than easing into it.
      Object.assign(atmosphere.weather, { clouds: w.clouds, snow: w.snow, fog: w.fog, windSpeed: w.windSpeed });
      atmosphere.weather.windDir.copy(w.windDir);
    }
    $('weather-note').textContent = describe(w);
  });
  const fogwall = new FogWall(scene, world);
  const collision = new Collision(village.colliders, village.circles);
  const effects = new Effects(scene, village, materials);

  await step(0.88, 'Waking the villagers…');
  const life = new Life(scene, world, village, commons.spots, collision, ground);

  const player = new Player(camera, canvas, world, collision);
  const hud = new HUD(world, waystones);
  const sound = new Soundscape();
  player.onStep = (run) => sound.step(run);
  let wallToast = 0;
  player.onWall = () => {
    if (wallToast <= 0) { hud.flash('The mist is too thick to go any further.'); wallToast = 8; }
  };

  // Start beside a commons fire, looking at it.
  const fire = commons.spots.find((s) => s.type === 'fire') || { p: [0, 0] };
  const start = [fire.p[0] - 9, fire.p[1] - 6];
  player.placeAt(start[0], start[1], Math.atan2(-(fire.p[0] - start[0]), (fire.p[1] - start[1])));

  // Distance-cull merged chunks and tree instances
  const cullables = [];
  scene.traverse((o) => {
    if ((o.isMesh || o.isInstancedMesh) && o.geometry?.boundingSphere && !o.userData.center && o.parent && (o.parent.parent?.name === 'village' || o.parent.name === 'vegetation')) {
      o.userData.center = o.geometry.boundingSphere.center.clone();
    }
    if (o.userData.center) cullables.push(o);
  });

  await step(1, 'Riverwood awaits.');
  enter.disabled = false;
  enter.textContent = 'Enter the village';
  renderer.compile(scene, camera);

  let started = false;
  const nearStone = () => {
    const px = player.pos.x, py = -player.pos.z;
    return waystones.find((w) => Math.hypot(w.stone[0] - px, w.stone[1] - py) < 4.5) || null;
  };
  const controls = new Controls({
    canvas, player, hud, nearStone,
    onPause() {
      title.classList.remove('hidden');
      enter.textContent = 'Return to the village';
      text.textContent = 'Paused';
    },
    actions: {
      KeyE() {
        const a = life.talkTarget(camera.position, player.forward);
        if (a) hud.say(a.name, life.greet(a));
      },
      KeyT() {
        atmosphere.hour = (atmosphere.hour + 1) % 24;
        hud.flash('You wait for an hour to pass.', 2);
      },
      KeyV() { hud.flash(sound.toggle() ? 'Sound on' : 'Sound off', 1.5); },
    },
  });
  enter.addEventListener('click', () => {
    if (!started) hud.flash(describe(weather), 4);
    started = true;
    controls.active = true;
    sound.start();
    title.classList.add('hidden');
    hud.show();
    player.lock();
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) title.classList.add('hidden');
  });
  // Clicking the world (not the map) after closing it takes the pointer back.
  canvas.addEventListener('click', () => { if (started && !player.locked && !hud.mapOpen) player.lock(); });

  const timer = new THREE.Timer();
  let frame = 0;
  const loop = () => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    frame++;
    if (started) {
      atmosphere.hour = (atmosphere.hour + dt / 120) % 24; // one hour every two minutes
      if (!window.riverwood?.freeCam) player.update(dt);
      wallToast -= dt;
    }
    const near = Math.max(0, 1 - player.wallDist / 45);
    atmosphere.extraFog = near * near * 0.035;
    atmosphere.update(dt, camera.position);
    fogwall.update(dt, scene.fog.color);
    effects.update(dt, camera.position, atmosphere.darkness, scene.fog, atmosphere.weather);
    life.update(dt, camera.position, atmosphere.darkness);
    if (started) {
      hud.update(dt, player, atmosphere.hour, weather);
      if (frame % 6 === 0) {
        const stone = nearStone();
        const a = stone ? null : life.talkTarget(camera.position, player.forward);
        if (stone) hud.setPrompt(stone.name, 'Waystone', 'Travel');
        else if (a) hud.setPrompt(a.name, life.roleLabel(a), 'Greet');
        else hud.setPrompt(null);
      }
      const fires = village.fires;
      let fd = Infinity;
      for (const f of fires) fd = Math.min(fd, Math.hypot(f.x - camera.position.x, f.z - camera.position.z));
      sound.setFireDistance(fd);
      if (hud.mapOpen && frame % 10 === 0) hud.drawMap(player);
    }
    if (frame % 15 === 0) {
      for (const o of cullables) {
        const c = o.userData.center;
        o.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < 460;
      }
    }
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();

  // Handy for debugging in the console.
  window.riverwood = { world, village, life, player, atmosphere, scene, renderer, camera, hud, waystones, controls };
}

init().catch((e) => {
  console.error(e);
  text.textContent = 'Something went wrong loading Riverwood. Try refreshing the page.';
});
