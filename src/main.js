import * as THREE from 'three';
import './style.css';
import { loadWorldData } from './world/data.js';
import { GroundMap } from './world/groundmap.js';
import { buildTerrain } from './world/terrain.js';
import { Atmosphere } from './world/atmosphere.js';
import { FogWall } from './world/fogwall.js';
import { makeMaterials } from './world/textures.js';
import { freeAfterUpload } from './world/memory.js';
import { installLights } from './world/lights.js';
import { cullDetails } from './world/details.js';
import { shadowInView, viewFrustum } from './world/viewcull.js';
import { Village } from './world/houses.js';
import { buildVegetation } from './world/vegetation.js';
import { buildCommons } from './world/commons.js';
import { buildPlaza } from './world/plaza.js';
import { Collision } from './world/collision.js';
import { Effects } from './world/effects.js';
import { Life } from './life/life.js';
import { Magician } from './life/magician.js';
import { Player } from './player.js';
import { RavenLens, findLandingSpot } from './raven.js';
import { HUD } from './ui/hud.js';
import { Dragon } from './dragon.js';
import { Controls, keyOf } from './controls.js';
import { chooseWaystones, buildWaystones } from './world/waystones.js';
import { buildStreetSigns } from './world/streetsigns.js';
import { chooseHoles, buildIceFishing } from './world/icefishing.js';
import { Doors } from './world/doors.js';
import { placeShops } from './world/shops.js';
import { Carriages } from './life/carriages.js';
import { Birds } from './life/birds.js';
import { Boats } from './life/boats.js';
import { buildRiver } from './world/river.js';
import { startPose } from './world/start.js';
import { buildCobbles } from './world/cobbles.js';
import { Interiors } from './world/interiors.js';
import { TouchControls, isTouchDevice } from './ui/touch.js';
import { Soundscape } from './audio.js';
import { TOPICS, opening, reply } from './life/dialogue.js';
import { doorOpen, nextOpening, formatHour, hoursFor } from './world/hours.js';
import { getWeather, describe } from './weather.js';
import { registerSW } from 'virtual:pwa-register';
import { Updates, keepChecking } from './updates.js';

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

installLights();
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, TOUCH ? 1.25 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !TOUCH;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const BASE_FOV = TOUCH ? 75 : 70;
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 2000);
// The raven's eye: a wider view bent by a light fish-eye lens while flying.
const lens = new RavenLens(renderer);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  lens.setSize();
});

// Offline support: the service worker caches the whole site after the first visit.
const offlineNote = $('offline-note');
const updateButton = $('update');
const updates = new Updates({
  reload: () => window.location.reload(),
  offer: () => { updateButton.hidden = false; },
});
updateButton.addEventListener('click', () => window.location.reload());
$('version').textContent = `Version ${__VERSION__}`;
registerSW({
  immediate: true,
  onNeedReload: () => updates.ready(),
  onRegisteredSW: (_url, registration) => keepChecking(registration, updates),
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
  const materials = makeMaterials({ detail: TOUCH ? 1 : 2 });

  await step(0.42, 'Raising the longhouses…');
  const village = new Village(world, ground, materials, { joinery: !TOUCH });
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
  // The fountain plaza in the roundabout, where a walk begins.
  const plaza = buildPlaza(world, ground, village, materials);
  if (plaza) { scene.add(plaza.group); commons.spots.push(...plaza.spots); }

  // Waystones go in before the trees so no pine grows through one.
  const waystones = chooseWaystones(world, 8);
  scene.add(buildWaystones(world, ground, village, waystones));
  // A carved street sign at every corner but the roundabout.
  const streetSigns = buildStreetSigns(world, ground, village);
  scene.add(streetSigns.group);
  // Frozen ponds and pools become ice-fishing camps.
  const fishing = buildIceFishing(world, village, chooseHoles(world));
  scene.add(fishing.group);
  commons.spots.push(...fishing.spots);
  // The Neuse and the River Walk: open water, jetties, bank fishers' stools.
  const river = buildRiver(world, ground, village, materials);
  scene.add(river.group);
  commons.spots.push(...river.spots);
  world.trail = river.trail;

  await step(0.68, 'Planting the pines…');
  const trees = buildVegetation(world, ground, village);
  scene.add(trees);

  await step(0.78, 'Letting the snow settle…');
  const terrain = buildTerrain(world, ground.texture(), materials.snow.normalMap);
  const cobbles = buildCobbles(world, village.homes, plaza ? plaza.walks : []);
  scene.add(terrain, cobbles);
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
  const boats = new Boats(scene, world, life, materials, river);
  const birds = new Birds(scene, world, village, collision, ground, { density: TOUCH ? 0.25 : 0.42 });
  const doors = new Doors(world, village.homes);
  const interiors = new Interiors(materials, life);
  interiors.shadows = !TOUCH;
  // One wandering magician, somewhere out there (made last so nobody else changes places).
  const magician = (life.magician = new Magician(scene, life));
  effects.magic = magician.light;

  const player = new Player(camera, canvas, world, collision);
  const hud = new HUD(world, waystones);
  hud.touch = TOUCH;
  const sound = new Soundscape();
  // Mute: V anywhere (title, pause, map, indoors, aloft), or the speaker button.
  const soundButton = document.getElementById('sound');
  const showSound = (on) => {
    soundButton.classList.toggle('off', !on);
    soundButton.setAttribute('aria-pressed', String(!on));
    soundButton.title = on ? 'Mute (V)' : 'Unmute (V)';
  };
  sound.onChange = showSound;
  showSound(sound.enabled);
  const toggleSound = () => { const on = sound.toggle(); if (!document.getElementById('hud').hidden) hud.flash(on ? 'Sound on' : 'Sound muted', 1.5); };
  soundButton.addEventListener('click', (e) => { e.stopPropagation(); toggleSound(); });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return; // Shift+V is part of a shout, not a mute
    if (keyOf(e) !== 'KeyV' || e.target?.closest?.('input, textarea, [contenteditable]')) return;
    e.preventDefault();
    toggleSound();
  });
  birds.onCall = (kind, d, pan) => sound.bird(kind, d, pan);
  birds.onFlush = (kind, d, n) => sound.flutter(d, n);
  player.onStep = (run) => sound.step(run);
  // Walking into people, animals and carts: they push back, and people speak up.
  player.movers = (p, r) => carriages.pushOut(p, r) || life.pushOut(p, r);
  let bumpCool = 0;
  player.onBump = (thing) => {
    if (bumpCool > 0) return;
    bumpCool = 4;
    if (thing.kind === 'human' && thing.name) { hud.say(thing.name, life.bump(thing)); sound.voice('grunt', voiceOf(thing), 1); }
    else if (thing.driver?.name) hud.say(thing.driver.name, ['Whoa there! Mind the wheels.', 'Out of the road, if you please!', 'Easy, easy. You will spook the horses.'][Math.floor(Math.random() * 3)]);
    else bumpCool = 1.5;
  };
  // ---- raven form ----
  player.onFlap = (k) => sound.flap(k);
  let ceilingToast = 0;
  player.onCeiling = () => {
    if (ceilingToast <= 0) { hud.flash('The air grows too thin to climb any higher.', 3); ceilingToast = 10; }
  };
  player.onLanded = () => sound.caw();
  /** R on a keyboard, or the Fly button: take raven form, or glide down to land. */
  function toggleRaven() {
    if (busy || inside || player.landing) return;
    if (player.flying) {
      const spot = findLandingSpot(player.pos.x, player.pos.z, {
        blocked: (x, z, r) => collision.blocked(x, z, r),
        roofAt: (x, z) => collision.roofAt(x, z, 1.2),
        // Inside the wall and never in the river (a raven over the Neuse lands on the bank).
        inside: (x, z) => world.boundaryDistance(x, -z).d > 7 && !world.inRiver(x, -z, -1.5),
        groundAt: (x, z) => world.groundAt(x, z),
        occupied: (x, z) => { const p = { x, z }; return !!(carriages.pushOut(p, 1) || life.pushOut(p, 1)); },
      });
      if (!spot) { hud.flash('There is nowhere clear to land here.', 2); return; }
      player.landAt(spot.x, spot.z);
      sound.flap(0.8);
      return;
    }
    if (talk) endTalk();
    if (player.takeOff()) {
      sound.caw();
      hud.flash(TOUCH ? 'You take the form of a raven. Look up to climb; tap Land to come down.' : 'You take the form of a raven. Look where you want to go; R to land.', 4);
    }
  }

  // ---- the frost dragon ----
  // Open ground for it to land on: clear of buildings, trees, the river and the fog wall.
  const dragon = new Dragon(scene, {
    groundAt: (x, z) => world.groundAt(x, z),
    clear: (x, z, r) => world.boundaryDistance(x, -z).d > r + 20 && !world.inRiver(x, -z, r) && collision.roofAt(x, z, r) === -Infinity && !collision.blocked(x, z, r),
  });
  const DRAGON_SHOUTS = [
    'Dragon! Get down, get down!', 'By the old gods... stay still. It is only looking.', 'Don\'t run. Whatever you do, don\'t run.',
    'A frost drake, here? Mind your fingers, it bites with cold.', 'Easy now. It has come for a look at you, not a meal.', 'Gods, the size of it!',
  ];
  dragon.on = {
    sighted(d) { hud.flash('A dragon wheels high above the rooftops.', 4); sound.roar(d, 0.8); },
    landed(d) {
      sound.thud(d);
      // Someone nearby always has something to say about it.
      let who = null, best = 50;
      for (const a of life.agents.human || []) {
        const dd = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
        if (a.name && !a.hidden.has('*') && dd < best) { best = dd; who = a; }
      }
      if (who) setTimeout(() => { hud.say(who.name, DRAGON_SHOUTS[Math.floor(Math.random() * DRAGON_SHOUTS.length)]); sound.voice('grunt', voiceOf(who), best); }, 900);
    },
    roar(d) { sound.roar(d); },
    breath(d) { sound.frostBreath(d); },
    wingbeat(d, amp) { sound.dragonWing(d, amp); },
    thud(d) { sound.thud(d); },
    fled(d) { if (d < 60) hud.flash('The dragon beats its great wings and takes to the sky.', 3); },
  };
  // ---- the magician ----
  let lightsSeen = false;
  magician.on = {
    spell(name, d) { if (!inside && started) sound.spell(name, d); },
    burst(d) {
      if (inside || !started) return;
      sound.starburst(d);
      if (!lightsSeen && d > 40) { lightsSeen = true; hud.flash('Strange lights break over the rooftops.', 4); }
    },
  };
  /** Typing DRAGON (in capitals) calls it down beside you. */
  function summonDragon() {
    const f = player.forward;
    const r = dragon.summon({ x: player.pos.x, z: player.pos.z, fx: f.x, fz: f.z, onFoot: !player.flying && !player.landing && !busy, indoors: !!inside });
    if (r === 'indoors') hud.flash('Somewhere far off, something vast answers. It will not come to you indoors.', 4);
    else if (r === 'aloft') hud.flash('A dragon will not answer a raven. Land first.', 3);
    else if (r === 'nowhere') hud.flash('A dragon answers your call, but finds nowhere open to land here.', 4);
    else if (r === 'here') hud.flash('The dragon lifts its head and answers you.', 3);
    else { hud.flash('You call out, and far off a dragon answers.', 4); setTimeout(() => sound.roar(Math.max(300, dragon.distTo(player.pos.x, player.pos.z)), 0.9), 1200); }
  }

  let wallToast = 0;
  player.onWall = () => {
    if (wallToast <= 0) { hud.flash('The mist is too thick to go any further.'); wallToast = 8; }
  };
  player.onRiver = () => {
    if (wallToast <= 0) { hud.flash('The river runs too fast and cold to wade.'); wallToast = 8; }
  };
  /** Metres from a layout point to the river's nearer bank (rough beyond 45 m). */
  const riverDistance = (x, y) => {
    const R = world.river;
    if (!R) return Infinity;
    const q = R.query(x, y);
    if (q) return Math.max(0, -q.edge);
    let best = Infinity;
    for (let i = 0; i < R.n; i += 2) best = Math.min(best, Math.hypot(R.x[i] - x, R.y[i] - y) - Math.max(R.l[i], R.r[i]));
    return best;
  };

  // Start on the walk round the fountain plaza in the Athletic Club Boulevard roundabout.
  const start = startPose(world, collision);
  player.placeAt(start.x, start.y, start.facing);
  // Point the camera there now, so the title screen shows the village from the
  // ground rather than from the origin, under the hills.
  player.update(1e-4);

  // Distance-cull merged chunks and tree instances
  const cullables = [];
  const lastCull = new THREE.Vector3(1e9, 0, 1e9);
  scene.traverse((o) => {
    if ((o.isMesh || o.isInstancedMesh) && o.geometry?.boundingSphere && !o.userData.center && o.parent && ((o.parent.parent?.name === 'village' && o.parent !== village.detailGroup) || o.parent.name === 'vegetation')) {
      o.userData.center = o.geometry.boundingSphere.center.clone();
    }
    if (o.userData.center) cullables.push(o);
  });
  const casters = [...cullables, ...village.detailGroup.children].filter((o) => o.castShadow);

  // Once on the graphics card, the big static shapes and paintings needn't stay here too.
  freeAfterUpload(village.group, streetSigns.group, terrain, cobbles);
  // If the card ever resets (driver update, laptop waking), build it all afresh.
  canvas.addEventListener('webglcontextrestored', () => window.location.reload());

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
    // A quick blink through the doorway; inside, the door swings shut behind you.
    sound.door(true);
    hud.doorway(() => {
      const room = interiors.enter(home, info.shop ? info : null, info.seed);
      inside = { home, info };
      player.setSpace(room.space);
      player.placeAt(room.spawn[0], room.spawn[1], room.facing);
      hud.setIndoors(info.title, info.subtitle);
    }).then(() => { busy = false; });
  }

  function goOutside() {
    if (busy || !inside) return;
    busy = true;
    const { home } = inside;
    // The door swings open onto the snow, then a quick blink to the daylight.
    sound.door(false);
    interiors.openDoor().then(() => hud.doorway(() => {
      interiors.leave();
      inside = null;
      player.setSpace(null);
      const p = doors.exitPose(home);
      player.placeAt(p.x, p.y, p.facing);
      hud.setIndoors(null);
    }, { dark: atmosphere.darkness > 0.5 })).then(() => { busy = false; });
  }

  // ---- conversations ----
  // Every business door, for answering "what's around here?"
  const places = [];
  for (const h of village.homes) {
    if (!h.shops) continue;
    const info = doors.info(h);
    if (!places.some((p) => p.name === info.title)) places.push({ name: info.title, door: h.door, sections: info.sections });
  }
  let talk = null; // { a, indoors }
  const voiceOf = (a) => ({ female: a.female, kid: a.role === 'kid', seed: a.seed });
  // A passing "hm" or a greeting from some of the people who look your way.
  life.onNotice = (a, d) => { if (!talk && Math.random() < 0.35) sound.voice(Math.random() < 0.6 ? 'hm' : 'greet', voiceOf(a), d); };
  function talkContext(a, indoors) {
    const hour = atmosphere.hour;
    const at = indoors ? inside.home.door : [a.pos.x, -a.pos.z];
    const near = places.map((p) => {
      const dx = p.door[0] - at[0], dy = p.door[1] - at[1];
      return { name: p.name, dx, dy, dist: Math.hypot(dx, dy), open: doorOpen(p.sections, hour), opens: formatHour(nextOpening(p.sections, hour) ?? 9) };
    }).sort((p, q) => p.dist - q.dist);
    let shop = null;
    if (indoors && inside.info.shop) {
      const [o, c] = hoursFor(inside.info.sections?.[0]?.theme);
      shop = { title: inside.info.title, hours: `${formatHour(o)} to ${formatHour(c)}`, closesSoon: ((c - hour + 24) % 24) < 1 };
    }
    return { hour, weather: atmosphere.weather, places: near, shop };
  }
  function showTalk(text) {
    const a = talk.a;
    hud.openDialog(a.name, talk.indoors ? interiors.roleLabel(a) : life.roleLabel(a), text, TOPICS.map((t) => t.label), chooseTopic);
  }
  function startTalk(a, indoors) {
    talk = { a, indoors };
    const text = opening(a, talkContext(a, indoors));
    a.met = (a.met || 0) + 1;
    a.listening = 60;
    showTalk(text);
    sound.voice('greet', voiceOf(a), 2);
  }
  function chooseTopic(i) {
    if (!talk || !TOPICS[i]) return;
    const t = TOPICS[i], a = talk.a;
    const text = reply(a, t.id, talkContext(a, talk.indoors));
    a.listening = 60;
    if (t.id === 'bye') { endTalk(); hud.say(a.name, text); sound.voice('hm', voiceOf(a), 2); return; }
    showTalk(text);
    sound.voice(Math.random() < 0.2 ? 'laugh' : 'hm', voiceOf(a), 2);
  }
  function endTalk() {
    if (!talk) return;
    talk.a.listening = 1.5;
    talk = null;
    hud.closeDialog();
  }

  /** E on a keyboard, or the Use button on a touch screen. */
  function interact() {
    if (busy || player.flying) return;
    if (talk) { chooseTopic(TOPICS.length - 1); return; }
    if (inside) {
      if (interiors.nearDoor(player.pos, player.forward)) { goOutside(); return; }
      const a = interiors.talkTarget(camera.position, player.forward);
      if (a) startTalk(a, true);
      return;
    }
    if (nearStone()) { controls.openMap(); return; }
    const a = life.talkTarget(camera.position, player.forward);
    if (a) { startTalk(a, false); return; }
    const door = doorAhead();
    if (door) {
      const info = doors.info(door);
      if (info.shop && !doorOpen(info.sections, atmosphere.hour)) {
        hud.flash(`${info.title} is closed. It opens at ${formatHour(nextOpening(info.sections, atmosphere.hour))}.`, 3);
        return;
      }
      goInside(door);
    }
  }

  /** What E would do right now, shown as the prompt (and the touch Use button). */
  function updatePrompt() {
    if (talk || player.flying) return hud.setPrompt(null);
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
    if (door) {
      const info = doors.info(door);
      if (info.shop && !doorOpen(info.sections, atmosphere.hour)) return hud.setPrompt(info.title, `Closed until ${formatHour(nextOpening(info.sections, atmosphere.hour))}`, 'Knock');
      return hud.setPrompt(info.title, info.subtitle, 'Enter');
    }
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
      Digit1: () => chooseTopic(0), Digit2: () => chooseTopic(1), Digit3: () => chooseTopic(2), Digit4: () => chooseTopic(3),
      Numpad1: () => chooseTopic(0), Numpad2: () => chooseTopic(1), Numpad3: () => chooseTopic(2), Numpad4: () => chooseTopic(3),
      KeyT() {
        atmosphere.hour = (atmosphere.hour + 1) % 24;
        hud.flash('You wait for an hour to pass.', 2);
      },
      KeyR: toggleRaven,
    },
    words: { DRAGON: summonDragon },
  });

  const touch = TOUCH ? new TouchControls(player, {
    onUse: interact,
    onJump: () => player.jump(),
    onMap: () => controls.toggleMap(),
    onRaven: toggleRaven,
  }) : null;
  if (touch) hud.onAction = (label) => touch.setAction(label);

  enter.addEventListener('click', () => {
    if (!started) hud.flash(describe(weather), 4);
    started = updates.walking = true;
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
  let lensAmt = 0; // 0 on foot, 1 as a raven
  let cullR = CULL;
  const shadowFocus = new THREE.Vector3();
  const frustum = new THREE.Frustum(), sunward = new THREE.Vector3(), birdSide = new THREE.Vector3();
  let lastFrame = 0;
  const loop = () => {
    // Behind the title and pause screens, a gentle pace is plenty and lets the computer rest.
    const now = performance.now(), resting = (!started || controls.paused) && !window.riverwood?.freeCam;
    if (resting && now - lastFrame < 60) { requestAnimationFrame(loop); return; }
    lastFrame = now;
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    clock += dt;
    frame++;
    if (started) {
      atmosphere.hour = (atmosphere.hour + dt / 120) % 24; // one hour every two minutes
      if (!window.riverwood?.freeCam && !hud.mapOpen) {
        player.update(dt);
        // A roar close by shakes the ground under you.
        if (dragon.shake > 0 && !inside) {
          const s = dragon.shake * 0.12;
          camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s; camera.position.z += (Math.random() - 0.5) * s;
        }
      }
      wallToast -= dt;
      ceilingToast -= dt;
      bumpCool -= dt;
      if (talk) {
        const d = talk.a.pos.distanceTo(camera.position);
        if (d > 5.5 || (talk.indoors !== !!inside)) endTalk();
      }
    }
    river.update(dt);
    plaza?.update(dt);
    {
      const f = player.forward;
      dragon.update(dt, {
        x: player.pos.x, z: player.pos.z, fx: f.x, fz: f.z,
        onFoot: !player.flying && !player.landing && !busy, indoors: !!inside,
        paused: !started || controls.paused || hud.mapOpen,
      });
      dragon.frost.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    }
    // Raven form: wider fish-eye view, a longer sight line and thinner fog up
    // high, the mist wall rising to hide the world's edge, rushing air.
    const flying = player.flying && !inside;
    lensAmt += ((flying ? 1 : 0) - lensAmt) * (1 - Math.exp(-dt * 3));
    if (!flying && lensAmt < 0.002) lensAmt = 0;
    const alt = flying ? player.altitude : 0;
    const fov = BASE_FOV + 26 * lensAmt;
    const far = 2000 + 2600 * Math.min(1, alt / 400);
    if (Math.abs(camera.fov - fov) > 0.01 || camera.far !== far) { camera.fov = fov; camera.far = far; camera.updateProjectionMatrix(); }
    viewFrustum(camera, frustum);
    atmosphere.fogScale = 1 / (1 + alt / 40);
    atmosphere.shadowFocus = flying ? shadowFocus.set(camera.position.x, camera.position.y - alt, camera.position.z) : null;
    touch?.setFlying(player.flying);
    cullR = CULL + Math.min(alt * 2, TOUCH ? 700 : 2200);
    if (started) sound.setFlight(flying ? Math.min(1, Math.hypot(player.vel.x, player.vy, player.vel.z) / 50) * 0.8 + 0.2 : 0);
    if (inside) {
      interiors.update(dt, clock, camera.position, atmosphere.hour);
      // The village carries on outside, measured from the door you came in by.
      const doorPos = new THREE.Vector3(inside.home.door[0], 0, -inside.home.door[1]);
      carriages.update(dt, doorPos);
      boats.update(dt, doorPos);
      life.hour = atmosphere.hour;
      life.update(dt, doorPos, atmosphere.darkness);
    } else {
      const near = Math.max(0, 1 - player.wallDist / 45);
      atmosphere.extraFog = near * near * 0.035;
      atmosphere.update(dt, camera.position);
      fogwall.update(dt, scene.fog.color, flying ? (alt + 60) * 1.8 : 0);
      effects.update(dt, camera.position, atmosphere.darkness, scene.fog, atmosphere.weather, frustum);
      carriages.update(dt, camera.position);
      boats.update(dt, camera.position);
      life.hour = atmosphere.hour;
      life.update(dt, camera.position, atmosphere.darkness);
      birds.update(dt, camera.position, {
        darkness: atmosphere.darkness, snow: atmosphere.weather.snow, frustum, people: life.visibleHumans,
        quiet: !started || controls.paused, right: birdSide.setFromMatrixColumn(camera.matrixWorld, 0),
      });
      const w = atmosphere.weather;
      magician.updateMagic(dt, {
        darkness: atmosphere.darkness, fogDensity: scene.fog.density,
        wind: [w.windDir.x * w.windSpeed * 0.12, w.windDir.y * w.windSpeed * 0.12], // sheltered between the houses
        scale: renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))),
      });
    }
    if (started) {
      hud.update(dt, player, atmosphere.hour, weather);
      if (frame % 6 === 0) updatePrompt();
      let fd = Infinity;
      if (inside) fd = interiors.fireDistance(camera.position);
      else for (const f of village.fires) fd = Math.min(fd, Math.hypot(f.x - camera.position.x, f.z - camera.position.z));
      sound.setFireDistance(fd);
      if (frame % 5 === 0) sound.setRiverDistance(inside ? Infinity : Math.min(riverDistance(player.pos.x, -player.pos.z), plaza ? 6 + plaza.distance(player.pos.x, -player.pos.z) * 2.5 : Infinity));
      if (hud.mapOpen && frame % 10 === 0) hud.drawMap(player);
    }
    // Re-cull every 15 frames, or straight away after a jump (fast travel, doors).
    const jumped = Math.hypot(camera.position.x - lastCull.x, camera.position.z - lastCull.z) > 40;
    if (!inside && (frame % 15 === 0 || jumped)) {
      lastCull.copy(camera.position);
      for (const o of cullables) {
        const c = o.userData.center;
        o.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < cullR;
      }
      cullDetails(village.detailGroup, camera.position.x, camera.position.z, alt, renderer.domElement.height / 1080);
    }
    // Leave out of the shadow pass whatever can only cast shadows out of sight.
    if (!inside && renderer.shadowMap.enabled) {
      sunward.subVectors(atmosphere.sun.target.position, atmosphere.sun.position).normalize();
      for (const o of casters) if (o.visible) o.castShadow = shadowInView(frustum, o.boundingSphere || o.geometry.boundingSphere, sunward);
    }
    if (lensAmt > 0 && !inside) lens.render(scene, camera, lensAmt);
    else renderer.render(inside ? interiors.scene : scene, camera);
    requestAnimationFrame(loop);
  };
  loop();

  // Handy for debugging in the console.
  window.riverwood = { birds, streetSigns, magician, effects, dragon, lens, plaza, world, village, collision, life, carriages, boats, river, sound, player, atmosphere, scene, renderer, camera, hud, waystones, controls, doors, interiors, goInside, goOutside, interact, get inside() { return inside; } };
}

init().catch((e) => {
  console.error(e);
  text.textContent = 'Something went wrong loading Riverwood. Try refreshing the page.';
});
