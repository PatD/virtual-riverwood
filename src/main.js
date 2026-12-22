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
import { PAVING, buildCobbles } from './world/cobbles.js';
import { paint } from './world/painter.js';
import { Interiors } from './world/interiors.js';
import { TouchControls, isTouchDevice } from './ui/touch.js';
import { Soundscape } from './audio.js';
import { TOPICS, opening, reply } from './life/dialogue.js';
import { doorOpen, nextOpening, formatHour, hoursFor } from './world/hours.js';
import { Settings, QUALITY } from './settings.js';
import { yuleYear } from './season.js';
import { LoadingBar } from './ui/loading.js';
import { makeRoomForBadge } from './ui/badge.js';
import { Panel, el } from './ui/panel.js';
import { settingsContent } from './ui/settingsPanel.js';
import { journalContent } from './ui/journalPanel.js';
import { BIRDS, Journal, RIDES, SIGHTS, clockTime, walkableStreets } from './journal.js';
import { PhotoMode, zoomedFov } from './photo.js';
import { Rides } from './life/rides.js';
import { RingCourse, layCourse } from './rings.js';
import { Tracks, pavedMap } from './world/tracks.js';
import { buildStories, storyAt } from './world/stories.js';
import { buildYule, planYule } from './world/yule.js';
import { getWeather, describe } from './weather.js';
import { registerSW } from 'virtual:pwa-register';
import { Updates, keepChecking } from './updates.js';

const $ = (id) => document.getElementById(id);
const text = $('loading-text'), enter = $('enter'), title = $('title');
const loading = new LoadingBar($('loading-bar'), text, [
  { ms: 700, says: 'Reading the old maps…' },
  { ms: 2000, says: 'Painting the snowfields…' },
  { ms: 3400, says: 'Raising the longhouses…' },
  { ms: 1500, says: 'Setting up the market…' },
  { ms: 700, says: 'Planting the pines…' },
  { ms: 1000, says: 'Letting the snow settle…' },
  { ms: 700, says: 'Waking the villagers…' },
  { ms: 1900, says: 'Lighting the lanterns…' },
]);
/** Let the browser draw. In a tab nobody is looking at it never does, so don't wait long. */
const breathe = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 250); });
let tStep = performance.now();
const step = async () => {
  if (import.meta.env.DEV) console.info(`[load] ${(performance.now() - tStep).toFixed(0)} ms, then: ${loading.stages[loading.at + 1].says}`);
  tStep = performance.now();
  loading.next();
  await breathe();
};

// Phones and tablets get touch controls and a lighter renderer.
const TOUCH = isTouchDevice();
const CULL = TOUCH ? 320 : 460; // metres before buildings and trees are hidden

// The visitor's own choices, and the panel they are made in.
const settings = new Settings();
const quality = () => QUALITY[settings.get('quality')];
const panel = new Panel($('panel'));
const YULE = yuleYear(); // the year, during Yule week; null otherwise
const openSettings = () => panel.show('settings', 'Settings', settingsContent(settings, { touch: TOUCH, baseFov: BASE_FOV, yule: YULE, again: openSettings }));
$('open-settings').addEventListener('click', openSettings);
makeRoomForBadge();

installLights();
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !TOUCH, powerPreference: 'high-performance' });
const pixelRatio = () => Math.min(window.devicePixelRatio, TOUCH ? 1.25 : 1.75) * quality().sharp;
renderer.setPixelRatio(pixelRatio());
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
const saveForOffline = () => registerSW({
  immediate: true,
  onNeedReload: () => updates.ready(),
  onRegisteredSW: (_url, registration) => keepChecking(registration, updates),
  onOfflineReady() { offlineNote.textContent = 'Saved for offline play. Riverwood will load without a connection next time.'; },
});
if (!navigator.onLine) offlineNote.textContent = 'Playing offline.';
else if (navigator.serviceWorker?.controller) offlineNote.textContent = 'Available offline on this device.';
// On a first visit, saving everything would compete with loading it, so that waits
// until the village is up. After that, look for a new version straight away.
const firstVisit = !navigator.serviceWorker?.controller;
if (!firstVisit) saveForOffline();

async function init() {
  // Ask for the weather straight away; it arrives while the village is built.
  const weatherPromise = getWeather();
  await step();
  // The cobbles need nothing from the map, so other processor cores start on them now.
  const paving = Promise.all([paint('stonePixels', PAVING.path), paint('stonePixels', PAVING.street)]);
  const world = await loadWorldData();

  await step();
  const ground = new GroundMap(world);
  const materials = makeMaterials({ detail: TOUCH ? 1 : 2 });

  await step();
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

  await step();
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
  // Carved markers with true stories of the river, the town and the neighbourhood.
  const stories = buildStories(world, ground, village, river);
  scene.add(stories.group);
  // Room for the Yule fire, in its season, before anything grows there.
  const yuleSite = YULE ? planYule(world, ground) : null;
  if (yuleSite) ground.blockCircle(yuleSite.x, yuleSite.y, 9.5);
  commons.spots.push(...river.spots);
  world.trail = river.trail;

  await step();
  const trees = buildVegetation(world, ground, village);
  scene.add(trees);

  await step();
  const terrain = buildTerrain(world, ground.texture(), materials.snow.normalMap);
  const [path, street] = await paving;
  const cobbles = buildCobbles(world, village.homes, { path, street }, plaza ? plaza.walks : []);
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

  await step();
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

  // ---- Yule week ----
  let yuleOn = false;
  const yule = YULE ? buildYule(world, village, materials, yuleSite) : null;
  if (yule) {
    scene.add(yule.group);
    if (yule.fire) {
      yule.flames = effects.blaze(scene, yule.fire);
      yule.fire.great = true;
      const who = (p, behavior, extra) => {
        const a = life.newAgent('human', p[0], p[1], { behavior, state: behavior === 'sitter' ? 'sit' : 'idle', street: 'the Yule fire', ...extra });
        life.dress(a, life.rand, 'villager');
        a.yaw = Math.atan2(yule.fire.x - a.pos.x, yule.fire.z - a.pos.z);
        return a;
      };
      yule.people = [...yule.seats.slice(0, 5).map((p) => who(p, 'sitter')), ...yule.stand.map((p) => who(p, 'warmer', { shift: -1 }))];
      life.agents.human = life.agents.human.filter((a) => !yule.people.includes(a));
      yule.spot = { type: 'fire', p: [yule.x, yule.y] };
      for (const c of yule.circles) { collision.insert(c, c.x, c.z, c.r, 'circle'); c.at = c.x; c.x = 1e9; }
    }
    yule.group.visible = false;
    if (yule.flames) yule.flames.visible = false;
  }
  /** Put the decorations up or take them down, people, fire and all. */
  const setYule = (on) => {
    if (!yule || on === yuleOn) return;
    yuleOn = yule.group.visible = on;
    if (!yule.fire) return;
    yule.flames.visible = on;
    for (const c of yule.circles) c.x = on ? c.at : 1e9;
    if (on) { village.fires.push(yule.fire); life.spots.push(yule.spot); life.agents.human.push(...yule.people); return; }
    village.fires.splice(village.fires.indexOf(yule.fire), 1);
    life.spots.splice(life.spots.indexOf(yule.spot), 1);
    life.agents.human = life.agents.human.filter((a) => !yule.people.includes(a));
  };

  // Prints and ruts in the snow behind everyone who passes.
  const tracks = new Tracks(scene, world, pavedMap(world, village.homes, plaza ? plaza.walks : []), { max: TOUCH ? 1200 : 4000 });

  const player = new Player(camera, canvas, world, collision);
  const hud = new HUD(world, waystones);
  hud.touch = TOUCH;
  const sound = new Soundscape();
  const rides = new Rides({ carriages, boats, player });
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
  /** Open ground to come down on or step off to, nearest (x, z) in the scene. */
  const clearSpot = (x, z) => findLandingSpot(x, z, {
    blocked: (x, z, r) => collision.blocked(x, z, r),
    roofAt: (x, z) => collision.roofAt(x, z, 1.2),
    // Inside the wall and never in the river (a raven over the Neuse lands on the bank).
    inside: (x, z) => world.boundaryDistance(x, -z).d > 7 && !world.inRiver(x, -z, -1.5),
    groundAt: (x, z) => world.groundAt(x, z),
    occupied: (x, z) => { const p = { x, z }; return !!(carriages.pushOut(p, 1) || life.pushOut(p, 1)); },
  });
  /** R on a keyboard, or the Fly button: take raven form, or glide down to land. */
  function toggleRaven() {
    if (busy || inside || player.landing) return;
    if (player.flying) {
      const spot = clearSpot(player.pos.x, player.pos.z);
      if (!spot) { hud.flash('There is nowhere clear to land here.', 2); return; }
      player.landAt(spot.x, spot.z);
      sound.flap(0.8);
      return;
    }
    if (talk) endTalk();
    if (ask) endAsk();
    if (player.takeOff()) {
      sound.caw();
      const rings = course && journal.ringBest === null ? ' A golden ring hangs over the fountain, if you fancy a race.' : '';
      hud.flash((TOUCH ? 'You take the form of a raven. Look up to climb; tap Land to come down.' : 'You take the form of a raven. Look where you want to go; R to land.') + rings, rings ? 6 : 4);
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
      if (d < 160) journal.note('sights', 'star');
      if (!lightsSeen && d > 40) { lightsSeen = true; hud.flash('Strange lights break over the rooftops.', 4); }
    },
  };
  /** Typing DRAGON (in capitals) calls it down beside you. */
  function summonDragon() {
    const f = player.forward;
    const r = dragon.summon({ x: player.pos.x, z: player.pos.z, fx: f.x, fz: f.z, onFoot: !player.flying && !player.landing && !player.ride && !busy, indoors: !!inside });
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

  // ---- the discovery journal ----
  const journal = new Journal();
  journal.list('streets', walkableStreets(world));
  journal.list('shops', [...new Set(doors.homes.map((h) => doors.info(h)).filter((d) => d.shop).map((d) => d.title))].sort((a, b) => a.localeCompare(b)));
  const named = (o) => Object.entries(o).map(([id, label]) => ({ id, label }));
  journal.list('birds', named(BIRDS));
  journal.list('sights', named(SIGHTS).filter((s) => s.id !== 'yule' || YULE || journal.has('sights', 'yule')));
  journal.list('stories', stories.list.map((s) => ({ id: s.id, label: s.title })));
  journal.list('rides', named(RIDES));
  journal.onFound = (_section, entry) => hud.noteFound(`Added to your journal: ${entry.label}`);

  // ---- the raven's ring course ----
  const topAt = (x, y, r = 10) => {
    let top = Math.max(world.heightAt(x, y), collision.roofAt(x, -y, r));
    const T = world.trees;
    if (T) for (let i = 0; i < T.count; i++) if (Math.abs(T.x[i] - x) < r && Math.abs(T.y[i] - y) < r) top = Math.max(top, world.heightAt(T.x[i], T.y[i]) + T.h[i]);
    return top;
  };
  const course = plaza ? new RingCourse(scene, layCourse({ x: plaza.center[0], y: plaza.center[1] }, waystones.map((w) => ({ x: w.stone[0], y: w.stone[1] })), {
    topAt, edge: (x, y) => world.boundaryDistance(x, y).d,
  })) : null;
  if (course) course.on = {
    start() { sound.bells([660, 880]); hud.flash('The rings are lit. Follow the gold ones!', 3); },
    ring(n) { sound.bells([660 * 2 ** ([0, 2, 4, 7, 9][n % 5] / 12)]); },
    finish(t) {
      const before = journal.ringBest, best = journal.ringTime(t);
      sound.bells([660, 830, 990, 1320], 0.13);
      hud.flash(`You flew the rings in ${clockTime(t)}. ${best ? (before === null ? 'It is in your journal.' : 'Your fastest yet!') : `Your best is ${clockTime(journal.ringBest)}.`}`, 6);
    },
    quit() { hud.flash('You leave the rings behind.', 2.5); },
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

  await step();
  // The graphics card can prepare its shaders while the last sign is being carved.
  const shaders = renderer.compileAsync(scene, camera);
  await streetSigns.painted;
  await Promise.race([shaders, new Promise((r) => { setTimeout(r, 10e3); })]);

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
      if (info.shop) journal.note('shops', info.title);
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
    return { hour, weather: atmosphere.weather, places: near, shop, yule: yuleOn };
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

  // ---- rides ----
  let ask = null; // a driver's question: { options, pick(i) }
  const endAsk = () => { ask = null; hud.closeDialog(); };
  rides.onEnd = () => { if (ask) endAsk(); };
  const rideAhead = () => (inside || player.ride ? null : rides.near(player.pos.x, player.pos.z, player.forward.x, player.forward.z));
  const market = (world.layout.pois || []).find((p) => p.name === 'Food Lion');
  const DESTINATIONS = [
    plaza && { label: 'The fountain', p: plaza.center },
    market && { label: 'The Market Hall', p: market.p },
    river.trail.length && { label: 'The River Walk', p: river.trail[Math.floor(river.trail.length / 2)] },
  ].filter(Boolean);

  function board(ride) {
    busy = true;
    hud.doorway(() => rides.board(ride), { dark: atmosphere.darkness > 0.5 }).then(() => {
      busy = false;
      journal.note('rides', ride.type);
      if (ride.b) { hud.say(ride.who.name, 'Sit easy. I will put you ashore at the other jetty, or sooner if you ask.'); return; }
      const { c, who } = ride;
      const options = [...DESTINATIONS.map((d) => d.label), 'Wherever you are headed.'];
      const pick = (i) => {
        if (!ask || i < 0 || i >= options.length) return;
        endAsk();
        c.hold = 0;
        const d = DESTINATIONS[i];
        if (!d) { hud.say(who.name, 'Along for the ride, then. Hold on to something.'); return; }
        if (Math.hypot(player.pos.x - d.p[0], player.pos.z + d.p[1]) < 70) { hud.say(who.name, 'You are looking at it, friend. I will take you round the lanes instead.'); return; }
        if (!carriages.goTo(c, d.p[0], d.p[1])) { hud.say(who.name, 'No road there from here, I am sorry to say. We will see where this one goes.'); return; }
        c.bound = d.label;
        c.onArrive = () => { hud.say(who.name, 'Here we are. Mind the step.'); rides.now && (rides.now.arrived = 8); };
        hud.say(who.name, 'Right you are. Hold on!');
      };
      ask = { options, pick };
      hud.openDialog(who.name, life.roleLabel(who), 'Up you come. Where to?', options, pick);
      sound.voice('greet', voiceOf(who), 2);
    });
  }

  function stepOff() {
    const r = rides.now, side = player.forward;
    // Off to the right, away from the middle of the road; from a boat, onto the bank.
    const from = r.b ? (r.b.trip?.done ? r.b.far.jetty.shore : null) : [player.pos.x - side.z * 2.5, -(player.pos.z + side.x * 2.5)];
    const spot = clearSpot(from ? from[0] : player.pos.x, from ? -from[1] : player.pos.z);
    if (!spot) { hud.flash('There is nowhere to step off here.', 2); return; }
    busy = true;
    hud.doorway(() => { rides.end(); player.placeAt(spot.x, -spot.z, player.yaw); }, { dark: atmosphere.darkness > 0.5 }).then(() => { busy = false; });
  }

  const storyAhead = () => { const [px, py] = layoutPos(), [fx, fy] = layoutFwd(); return inside ? null : storyAt(stories.list, px, py, fx, fy); };
  function readStory(s) {
    journal.note('stories', s.id);
    panel.show('story', s.title, [el('p', { textContent: s.text })], { closeLabel: 'Walk on' });
  }

  /** E on a keyboard, or the Use button on a touch screen. */
  function interact() {
    if (busy || player.flying) return;
    if (ask) { ask.pick(ask.options.length - 1); return; }
    if (player.ride) { stepOff(); return; }
    if (talk) { chooseTopic(TOPICS.length - 1); return; }
    if (inside) {
      if (interiors.nearDoor(player.pos, player.forward)) { goOutside(); return; }
      const a = interiors.talkTarget(camera.position, player.forward);
      if (a) startTalk(a, true);
      return;
    }
    if (nearStone()) { journal.note('sights', 'waystones'); controls.openMap(); return; }
    const story = storyAhead();
    if (story) { readStory(story); return; }
    const ride = rideAhead();
    if (ride) { board(ride); return; }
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
    if (talk || ask || player.flying || photo.active) return hud.setPrompt(null);
    const riding = rides.now;
    if (riding) {
      const boat = !!riding.b;
      if (boat && riding.b.trip?.done) riding.arrived = 1;
      if (riding.arrived > 0 || riding.fresh > 0) return hud.setPrompt(boat ? 'Rowboat' : riding.who.name, riding.arrived > 0 ? 'You have arrived' : boat ? 'On the Neuse' : riding.c.bound || 'Around the village', boat ? 'Step ashore' : 'Step down');
      hud.setPrompt(null);
      hud.onAction?.(boat ? 'Step ashore' : 'Step down');
      return undefined;
    }
    if (inside) {
      if (interiors.nearDoor(player.pos, player.forward)) return hud.setPrompt(inside.info.title, 'Door', 'Leave');
      const a = interiors.talkTarget(camera.position, player.forward);
      return a ? hud.setPrompt(a.name, interiors.roleLabel(a), 'Greet') : hud.setPrompt(null);
    }
    const stone = nearStone();
    if (stone) return hud.setPrompt(stone.name, 'Waystone', 'Travel');
    const story = storyAhead();
    if (story) return hud.setPrompt(story.title, 'Carved marker', 'Read');
    const ride = rideAhead();
    if (ride) return hud.setPrompt(ride.who.name, ride.b ? 'Boatman, bound for the other jetty' : { coach: 'Coach driver', wagon: 'Carter', sleigh: 'Sleigh driver' }[ride.type], ride.b ? 'Climb aboard' : 'Hop on');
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

  // ---- photo mode ----
  const photo = new PhotoMode({
    canvas, renderer, panel, touch: TOUCH,
    resized: () => lens.setSize(),
    caption: () => ({
      place: inside ? inside.info.title : player.flying && player.altitude > 60 ? 'from the air' : hud.lastStreet || (riverDistance(player.pos.x, -player.pos.z) < 40 ? 'on the Neuse' : ''),
      greeting: yuleOn ? 'Glad Yule!' : '',
    }),
    onShutter: () => sound.shutter(),
  });
  const takePhotos = () => { if (talk) endTalk(); if (!ask) photo.enter(); };
  canvas.addEventListener('mousedown', (e) => { if (e.button === 0 && player.locked) photo.shoot(); });

  // ---- the journal ----
  const openJournal = () => panel.show('journal', 'Your journal', journalContent(journal, { again: openJournal }), { closeLabel: 'Close the journal' });

  const pickOption = (i) => (ask ? ask.pick(i) : chooseTopic(i));
  const controls = new Controls({
    canvas, player, hud, panel,
    canOpenMap: () => !inside,
    intercept: (code) => photo.key(code),
    onPause() {
      photo.leave();
      if (ask) ask.pick(ask.options.length - 1);
      for (const id of ['open-photo', 'open-journal']) $(id).hidden = false;
      title.classList.remove('hidden');
      enter.textContent = 'Return to the village';
      text.textContent = 'Paused';
    },
    actions: {
      KeyE: interact,
      Digit1: () => pickOption(0), Digit2: () => pickOption(1), Digit3: () => pickOption(2), Digit4: () => pickOption(3),
      Numpad1: () => pickOption(0), Numpad2: () => pickOption(1), Numpad3: () => pickOption(2), Numpad4: () => pickOption(3),
      KeyJ: openJournal,
      KeyP: takePhotos,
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
    onMenu() { player.touch = false; touch.hide(); controls.onPause(); },
  }) : null;
  if (touch) hud.onAction = (label) => touch.setAction(label);

  enter.addEventListener('click', () => {
    if (!started) {
      hud.flash(describe(weather), 4);
      if (yuleOn && yule.fire) setTimeout(() => hud.flash('Glad Yule! A bonfire burns near the fountain this week.', 5), 5500);
    }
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
  $('open-journal').addEventListener('click', openJournal);
  $('open-photo').addEventListener('click', () => { enter.click(); takePhotos(); });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) title.classList.add('hidden');
  });
  // Clicking the world (not the map) after closing it takes the pointer back.
  canvas.addEventListener('click', () => { if (started && !player.active && !controls.held) player.lock(); });

  // ---- the settings, put into effect ----
  const applySettings = (name) => {
    sound.setVolume(settings.get('volume'));
    player.bobbing = settings.get('bob');
    if (name === null || name === 'quality') {
      renderer.setPixelRatio(pixelRatio());
      lens.setSize();
      const every = quality().shadowEvery;
      renderer.shadowMap.autoUpdate = every === 1;
      renderer.shadowMap.needsUpdate = true;
    }
    setYule(!!yule && settings.get('yuleOff') !== YULE);
  };
  settings.onChange = applySettings;
  applySettings(null);

  /** What is worth writing down about where you are and what is in view. Called a few times a second. */
  const inView = (p, r) => frustum.intersectsSphere(sight.set(p, r));
  const sight = new THREE.Sphere();
  function lookAround() {
    const [x, y] = layoutPos(), eye = camera.position;
    if (player.flying) { if (player.altitude > 40) journal.note('sights', 'aloft'); if (player.altitude > 800) journal.note('sights', 'summit'); }
    else {
      if (plaza && plaza.distance(x, y) < 9) journal.note('sights', 'fountain');
      if (riverDistance(x, y) < 7) journal.note('sights', 'river');
    }
    if (yuleOn && yule.fire && yule.fire.distanceTo(eye) < 16) journal.note('sights', 'yule');
    if (dragon.visible && dragon.pos.distanceTo(eye) < 260 && inView(dragon.pos, 6)) journal.note('sights', 'dragon');
    if (magician.out && magician.camDist < 30 && inView(magician.agent.pos, 1.5)) journal.note('sights', 'magician');
    for (const f of birds.flocks) if (f.pos.distanceTo(eye) < 20 && inView(f.pos, 0.6)) journal.note('birds', f.kind);
    const over = birds.passing;
    if (over && over.pos.distanceTo(eye) < 160 && inView(over.pos, 4)) journal.note('birds', over.kind);
  }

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
      if (!window.riverwood?.freeCam && !controls.held) {
        player.lookScale = settings.get('look') / photo.zoom;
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
        onFoot: !player.flying && !player.landing && !player.ride && !busy, indoors: !!inside,
        paused: !started || controls.paused || controls.held,
      });
      dragon.frost.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    }
    // Raven form: wider fish-eye view, a longer sight line and thinner fog up
    // high, the mist wall rising to hide the world's edge, rushing air.
    const flying = player.flying && !inside;
    lensAmt += ((flying ? 1 : 0) - lensAmt) * (1 - Math.exp(-dt * 3));
    if (!flying && lensAmt < 0.002) lensAmt = 0;
    const alt = flying ? player.altitude : 0;
    const fov = zoomedFov(BASE_FOV + settings.get('fov') + 26 * lensAmt, photo.zoom);
    const far = 2000 + 2600 * Math.min(1, alt / 400);
    if (Math.abs(camera.fov - fov) > 0.01 || camera.far !== far) { camera.fov = fov; camera.far = far; camera.updateProjectionMatrix(); }
    viewFrustum(camera, frustum);
    atmosphere.fogScale = 1 / (1 + alt / 40);
    atmosphere.shadowFocus = flying ? shadowFocus.set(camera.position.x, camera.position.y - alt, camera.position.z) : null;
    touch?.setFlying(player.flying);
    touch?.setThrough(!!hud.mapOpen, !!hud.dialogOpen);
    cullR = CULL * quality().reach * Math.min(2, Math.max(1, photo.zoom * 0.7)) + Math.min(alt * 2, TOUCH ? 700 : 2200);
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
      if (rides.now) {
        rides.update(dt);
        const r = rides.now;
        if (r) { r.fresh = (r.fresh ?? 7) - dt; r.arrived = (r.arrived || 0) - dt; }
      }
      life.hour = atmosphere.hour;
      life.update(dt, camera.position, atmosphere.darkness);
      const v = Math.hypot(player.vel.x, player.vel.z);
      tracks.update(dt, { x: player.pos.x, z: player.pos.z, who: player, walking: v > 0.4 && !player.flying && !player.ride && !player.airborne, running: v > 6 },
        life, carriages.list, { snow: atmosphere.weather.snow, fogDensity: scene.fog.density });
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
      if (course) {
        course.update(dt, camera.position, flying && !player.landing);
        const g = flying ? course.goal.pos : null;
        hud.setGoal(g && { x: g.x, y: -g.z });
        hud.setRace(course.racing ? `Ring ${course.next || course.total} of ${course.total} · ${clockTime(course.time)}` : null);
      }
      if (!controls.paused && !controls.held) {
        if (!inside && !player.flying && !player.ride) journal.onFoot(dt, player.pos.x, -player.pos.z, (x, y) => world.nearestStreet(x, y, 13)?.n || null);
        else journal.offFoot();
        if (!inside && frame % 20 === 0) lookAround();
      }
      // Yule ends on the stroke of midnight, even for someone still walking.
      if (yuleOn && frame % 1200 === 0 && yuleYear() !== YULE) setYule(false);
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
      if (yuleOn) cullDetails(yule.small, camera.position.x, camera.position.z, alt, renderer.domElement.height / 1080);
    }
    // Leave out of the shadow pass whatever can only cast shadows out of sight.
    if (!inside && renderer.shadowMap.enabled) {
      sunward.subVectors(atmosphere.sun.target.position, atmosphere.sun.position).normalize();
      for (const o of casters) if (o.visible) o.castShadow = shadowInView(frustum, o.boundingSphere || o.geometry.boundingSphere, sunward);
    }
    if (quality().shadowEvery > 1 && frame % quality().shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    const draw = () => {
      if (lensAmt > 0 && !inside) lens.render(scene, camera, lensAmt);
      else renderer.render(inside ? interiors.scene : scene, camera);
    };
    draw();
    photo.afterFrame(draw);
    requestAnimationFrame(loop);
  };
  loop();

  // Handy for debugging in the console.
  window.riverwood = { settings, journal, photo, panel, rides, course, tracks, stories, yule, board, stepOff, setYule, birds, streetSigns, magician, effects, dragon, lens, plaza, world, village, collision, life, carriages, boats, river, sound, player, atmosphere, scene, renderer, camera, hud, waystones, controls, doors, interiors, goInside, goOutside, interact, get inside() { return inside; } };

  // The first pictures take the longest, so only offer the way in once they are drawn.
  await breathe();
  await breathe();
  loading.finish('Riverwood awaits.');
  enter.disabled = false;
  $('open-journal').hidden = journal.empty;
  document.body.classList.add('ready'); // the still picture gives way to the village
  if (firstVisit) setTimeout(saveForOffline, 3000);
}

init().catch((e) => {
  console.error(e);
  text.textContent = 'Something went wrong loading Riverwood. Try refreshing the page.';
});
