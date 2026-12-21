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
import { chooseHoles, buildIceFishing } from './world/icefishing.js';
import { Doors } from './world/doors.js';
import { placeShops } from './world/shops.js';
import { Carriages } from './life/carriages.js';
import { buildCobbles } from './world/cobbles.js';
import { Interiors } from './world/interiors.js';
import { TouchControls, isTouchDevice } from './ui/touch.js';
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

// Phones and tablets get touch controls and a lighter renderer.
const TOUCH = isTouchDevice();
const CULL = TOUCH ? 320 : 460; // metres before buildings and trees are hidden

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, TOUCH ? 1.25 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !TOUCH;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(TOUCH ? 75 : 70, window.innerWidth / window.innerHeight, 0.1, 2000);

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
  // Every real business gets a door of its own; listings with no mapped
  // building get a small shop built where they stand.
  const shopPlan = placeShops(world.layout.buildings, world.layout.pois || [], {
    inside: (x, y) => world.insideBoundary(x, y),
    nearestRoad: (x, y) => village.nearestRoadPoint(x, y),
  });
  for (const [b, list] of shopPlan.assigned) b.shops = list;
  await document.fonts?.load('600 40px Cinzel').catch(() => {});
  scene.add(village.build());

  await step(0.6, 'Setting up the market…');
  const commons = buildCommons(world, ground, village, materials);
  scene.add(commons.group);

  // Waystones go in before the trees so no pine grows through one.
  const waystones = chooseWaystones(world, 8);
  scene.add(buildWaystones(world, ground, village, waystones));
  // Frozen ponds and pools become ice-fishing camps.
  const fishing = buildIceFishing(world, village, chooseHoles(world));
  scene.add(fishing.group);
  commons.spots.push(...fishing.spots);

  await step(0.68, 'Planting the pines…');
  const trees = buildVegetation(world, ground, village);
  scene.add(trees);

  await step(0.78, 'Letting the snow settle…');
  scene.add(buildTerrain(world, ground.texture(), materials.snow.normalMap));
  scene.add(buildCobbles(world, village.homes));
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
  const collision = new Collision(village.colliders, village.circles, village.platforms);
  const effects = new Effects(scene, village, materials);

  await step(0.88, 'Waking the villagers…');
  const life = new Life(scene, world, village, commons.spots, collision, ground);
  const carriages = new Carriages(scene, world, life, materials);
  const doors = new Doors(world, village.homes);
  const interiors = new Interiors(materials, life);

  const player = new Player(camera, canvas, world, collision);
  const hud = new HUD(world, waystones);
  hud.touch = TOUCH;
  const sound = new Soundscape();
  player.onStep = (run) => sound.step(run);
  // Walking into people, animals and carts: they push back, and people speak up.
  player.movers = (p, r) => carriages.pushOut(p, r) || life.pushOut(p, r);
  let bumpCool = 0;
  player.onBump = (thing) => {
    if (bumpCool > 0) return;
    bumpCool = 4;
    if (thing.kind === 'human' && thing.name) hud.say(thing.name, life.bump(thing));
    else if (thing.driver?.name) hud.say(thing.driver.name, ['Whoa there! Mind the wheels.', 'Out of the road, if you please!', 'Easy, easy. You will spook the horses.'][Math.floor(Math.random() * 3)]);
    else bumpCool = 1.5;
  };
  let wallToast = 0;
  player.onWall = () => {
    if (wallToast <= 0) { hud.flash('The mist is too thick to go any further.'); wallToast = 8; }
  };

  // Start beside a commons fire, looking at it.
  const fire = commons.spots.find((s) => s.type === 'fire') || { p: [0, 0] };
  const start = [fire.p[0] - 9, fire.p[1] - 6];
  player.placeAt(start[0], start[1], Math.atan2(-(fire.p[0] - start[0]), (fire.p[1] - start[1])));
  // Point the camera there now, so the title screen shows the village from the
  // ground rather than from the origin, under the hills.
  player.update(1e-4);

  // Distance-cull merged chunks and tree instances
  const cullables = [];
  const lastCull = new THREE.Vector3(1e9, 0, 1e9);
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

  // ---------------------------------------------------------------- doing things
  let started = false;
  let inside = null; // { home, info } while indoors
  let busy = false; // during a door transition

  const layoutPos = () => [player.pos.x, -player.pos.z];
  const layoutFwd = () => { const f = player.forward; return [f.x, -f.z]; };
  const nearStone = () => {
    if (inside) return null;
    const [px, py] = layoutPos();
    return waystones.find((w) => Math.hypot(w.stone[0] - px, w.stone[1] - py) < 4.5) || null;
  };
  const doorAhead = () => {
    if (inside) return null;
    const [px, py] = layoutPos(), [fx, fy] = layoutFwd();
    return doors.at(px, py, fx, fy);
  };

  function goInside(home) {
    if (busy) return;
    busy = true;
    const info = doors.info(home);
    hud.whiteout(() => {
      const room = interiors.enter(home, info.shop ? info : null, info.seed);
      inside = { home, info };
      player.setSpace(room.space);
      player.placeAt(room.spawn[0], room.spawn[1], room.facing);
      hud.setIndoors(info.title, info.subtitle);
    }, info.title, { dark: true }).then(() => { busy = false; });
  }

  function goOutside() {
    if (busy || !inside) return;
    busy = true;
    const { home } = inside;
    hud.whiteout(() => {
      interiors.leave();
      inside = null;
      player.setSpace(null);
      const p = doors.exitPose(home);
      player.placeAt(p.x, p.y, p.facing);
      hud.setIndoors(null);
    }, 'Back out into the snow', { dark: true }).then(() => { busy = false; });
  }

  /** E on a keyboard, or the Use button on a touch screen. */
  function interact() {
    if (busy) return;
    if (inside) {
      if (interiors.nearDoor(player.pos, player.forward)) { goOutside(); return; }
      const a = interiors.talkTarget(camera.position, player.forward);
      if (a) hud.say(a.name, interiors.greet(a));
      return;
    }
    if (nearStone()) { controls.openMap(); return; }
    const a = life.talkTarget(camera.position, player.forward);
    if (a) { hud.say(a.name, life.greet(a)); return; }
    const door = doorAhead();
    if (door) goInside(door);
  }

  /** What E would do right now, shown as the prompt (and the touch Use button). */
  function updatePrompt() {
    if (inside) {
      if (interiors.nearDoor(player.pos, player.forward)) return hud.setPrompt(inside.info.title, 'Door', 'Leave');
      const a = interiors.talkTarget(camera.position, player.forward);
      return a ? hud.setPrompt(a.name, interiors.roleLabel(a), 'Greet') : hud.setPrompt(null);
    }
    const stone = nearStone();
    if (stone) return hud.setPrompt(stone.name, 'Waystone', 'Travel');
    const a = life.talkTarget(camera.position, player.forward);
    if (a) return hud.setPrompt(a.name, life.roleLabel(a), 'Greet');
    const door = doorAhead();
    if (door) { const info = doors.info(door); return hud.setPrompt(info.title, info.subtitle, 'Enter'); }
    hud.setPrompt(null);
  }

  const controls = new Controls({
    canvas, player, hud,
    canOpenMap: () => !inside,
    onPause() {
      title.classList.remove('hidden');
      enter.textContent = 'Return to the village';
      text.textContent = 'Paused';
    },
    actions: {
      KeyE: interact,
      KeyT() {
        atmosphere.hour = (atmosphere.hour + 1) % 24;
        hud.flash('You wait for an hour to pass.', 2);
      },
      KeyV() { hud.flash(sound.toggle() ? 'Sound on' : 'Sound off', 1.5); },
    },
  });

  const touch = TOUCH ? new TouchControls(player, {
    onUse: interact,
    onJump: () => player.jump(),
    onMap: () => controls.toggleMap(),
  }) : null;
  if (touch) hud.onAction = (label) => touch.setAction(label);

  enter.addEventListener('click', () => {
    if (!started) hud.flash(describe(weather), 4);
    started = true;
    controls.active = true;
    sound.start();
    title.classList.add('hidden');
    hud.show();
    if (touch) {
      player.touch = true;
      touch.show();
      try { document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {}); } catch { /* not on iPhone */ }
    } else player.lock();
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) title.classList.add('hidden');
  });
  // Clicking the world (not the map) after closing it takes the pointer back.
  canvas.addEventListener('click', () => { if (started && !player.active && !hud.mapOpen) player.lock(); });

  const timer = new THREE.Timer();
  let frame = 0;
  let clock = 0;
  const loop = () => {
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    clock += dt;
    frame++;
    if (started) {
      atmosphere.hour = (atmosphere.hour + dt / 120) % 24; // one hour every two minutes
      if (!window.riverwood?.freeCam && !hud.mapOpen) player.update(dt);
      wallToast -= dt;
      bumpCool -= dt;
    }
    if (inside) {
      interiors.update(dt, clock, camera.position);
      // The village carries on outside, measured from the door you came in by.
      const doorPos = new THREE.Vector3(inside.home.door[0], 0, -inside.home.door[1]);
      carriages.update(dt, doorPos);
      life.update(dt, doorPos, atmosphere.darkness);
    } else {
      const near = Math.max(0, 1 - player.wallDist / 45);
      atmosphere.extraFog = near * near * 0.035;
      atmosphere.update(dt, camera.position);
      fogwall.update(dt, scene.fog.color);
      effects.update(dt, camera.position, atmosphere.darkness, scene.fog, atmosphere.weather);
      carriages.update(dt, camera.position);
      life.update(dt, camera.position, atmosphere.darkness);
    }
    if (started) {
      hud.update(dt, player, atmosphere.hour, weather);
      if (frame % 6 === 0) updatePrompt();
      let fd = Infinity;
      if (inside) fd = interiors.fireDistance(camera.position);
      else for (const f of village.fires) fd = Math.min(fd, Math.hypot(f.x - camera.position.x, f.z - camera.position.z));
      sound.setFireDistance(fd);
      if (hud.mapOpen && frame % 10 === 0) hud.drawMap(player);
    }
    // Re-cull every 15 frames, or straight away after a jump (fast travel, doors).
    const jumped = Math.hypot(camera.position.x - lastCull.x, camera.position.z - lastCull.z) > 40;
    if (!inside && (frame % 15 === 0 || jumped)) {
      lastCull.copy(camera.position);
      for (const o of cullables) {
        const c = o.userData.center;
        o.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < CULL;
      }
    }
    renderer.render(inside ? interiors.scene : scene, camera);
    requestAnimationFrame(loop);
  };
  loop();

  // Handy for debugging in the console.
  window.riverwood = { world, village, collision, life, carriages, player, atmosphere, scene, renderer, camera, hud, waystones, controls, doors, interiors, goInside, goOutside, interact, get inside() { return inside; } };
}

init().catch((e) => {
  console.error(e);
  text.textContent = 'Something went wrong loading Riverwood. Try refreshing the page.';
});
