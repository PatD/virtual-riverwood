import * as THREE from 'three';
import { Crowd, EQUIPMENT, humanParts, quadrupedParts, chickenParts, rabbitParts } from './rig.js';
import { RoadGraph } from './roads.js';
import { mulberry32 } from '../world/data.js';
import { resolveCircle } from '../world/collision.js';
import { hoursFor, isOpen } from '../world/hours.js';
import { themeFor as themeOf } from '../world/businesses.js';

// Villagers and animals: who they are, where they go and how they move.

const SKIN = ['#e8c4a8', '#d9ab8a', '#c48e6c', '#a8765a', '#8a5c44', '#f0d0b8', '#6e4a36'];
const HAIR = ['#2a1e16', '#4a3222', '#7a5432', '#b08a5a', '#d6c08a', '#8a8a86', '#c9c6c0', '#6a3a22', '#1a1410'];
const TUNIC = ['#6a4a34', '#5a6a4a', '#7a3a2a', '#4a5a6a', '#8a7a5a', '#5a4a5a', '#7a6a4a', '#3e4a3a', '#6a5a3a', '#4a3a30'];
const FUR = ['#8a7a68', '#6a5a4a', '#a49884', '#4a4038', '#c4b8a4', '#7a6450'];
const TROUSERS = ['#4a3e34', '#3a3a3a', '#5a4a3a', '#4a4a3e', '#3e3428'];
const BOOTS = ['#3a2a20', '#2a2420', '#4a3628'];
const SHIELD = ['#2c3f6b', '#7a2228', '#2f5a3a', '#6b5a2a', '#4a2f5a'];
const CLOAK = ['#3a3a42', '#4a3a2e', '#2e3a34', '#5a2e26', '#3e3a30', '#2a3040'];

export const NAMES_F = ['Asgerd', 'Bodil', 'Freydis', 'Gunnhild', 'Ingrid', 'Jorunn', 'Magnhild', 'Ragna', 'Sigrun', 'Vigdis', 'Yrsa', 'Dagny', 'Eydis', 'Hallgerd', 'Inga', 'Liv', 'Runa', 'Solveig', 'Tove', 'Thora', 'Ase', 'Helga', 'Gyda', 'Ottilie', 'Brenna'];
export const NAMES_M = ['Halvar', 'Ketil', 'Leif', 'Njal', 'Orm', 'Torvald', 'Ulf', 'Arne', 'Brand', 'Finn', 'Geir', 'Kolbein', 'Vemund', 'Hakon', 'Steinar', 'Gisli', 'Rolf', 'Eystein', 'Bjarni', 'Asmund', 'Ivar', 'Sigvat', 'Tormod', 'Grim', 'Oddvar'];

// Said when you walk into someone.
const BUMP_LINES = [
  'Mind your step!', 'Easy there, friend.', 'Pardon me.', 'Watch where you are going.',
  'Oof. Plenty of room on the road, you know.', 'Careful. The ground is slick enough already.',
  'Do you mind?', 'Steady now.',
];
const BUMP_LINES_GUARD = ['Move along, citizen.', 'Watch yourself.', 'Keep your hands where I can see them.', 'Step aside.'];
const BUMP_LINES_KID = ['Hey! You nearly knocked me over!', 'You cannot catch me!', 'Sorry! Sorry!'];

// Collision shapes for animals: two circles along the body (offset, radius), scaled by size.
const BODY = { horse: [0.62, 0.4], elk: [0.55, 0.36], deer: [0.42, 0.3], goat: [0.22, 0.24], dog: [0.18, 0.2] };

const LINES = {
  any: [
    'Cold enough to freeze the river solid, they say.',
    'Mind the ice out on {street}. I went down hard this morning.',
    "Don't wander into the mist. Folk who try come back facing the way they started.",
    'Elk were down by the river walk at first light. Big bull, too.',
    "Smoke's thick tonight. Every hearth in Riverwood is going.",
    'Welcome, traveler. Warm yourself by a fire before you go on.',
    'The market by the old road has fresh bread, if you get there early.',
    "My hound got into the woodpile again. Logs everywhere.",
    'Snow on snow. Good for the sledding, bad for my back.',
    "You're not from {street}, are you? I know every face on this lane.",
    'The chickens stopped laying when the frost came. Stubborn birds.',
    'They say the clubhouse hall burns a fire all winter long.',
    'Keep your boots dry and your fire fed. That is all the wisdom I have.',
  ],
  woodcutter: ['Another cord before dark, or we freeze.', 'Mind the axe, friend. It bites.', 'Pine splits easy in the cold.'],
  vendor: ['Furs, wool and good salted fish. Have a look.', 'Best prices this side of the river.', 'Bread, cheese, honey. All local.'],
  sitter: ['Sit a while. The fire is free.', 'Nothing beats a fire on a night like this.', 'Pull up a log. We were just telling stories.'],
  knight: [
    'Keep to the lanes after dark, traveler.',
    'Quiet watch tonight. Just how I like it.',
    'The mist has been creeping closer. We keep an eye on it.',
    'Move along. Nothing to see but snow.',
    'I swore an oath to guard {street}. Cold work, but honest.',
  ],
  archer: [
    'Saw a fox by the treeline. Let it be, this time.',
    'Cold fingers make for crooked arrows.',
    'Nothing gets past these eyes. Not even you.',
    'If you hear a horn, get indoors.',
  ],
  driver: [
    'Whoa, easy. Easy. She spooks at the mist.',
    'Hauling to the market and back again before dark, if the snow holds.',
    'Mind the wheels, friend. They do not stop for anyone.',
    'The old mare knows these streets better than I do.',
  ],
  fisher: [
    'Shh. You will scare the perch.',
    'Ice is a hand thick. Safe as a floor.',
    'Two fish since dawn. Better than yesterday.',
    'Patience is the whole of it. That, and a warm stool.',
    'Something big down there. I can feel it nibbling.',
  ],
  fountain: [
    'The fountain keeps this pond open all winter. The fish like the moving water.',
    'Mind the line. It is out past the statues.',
    'Old Torvald there in the middle has been holding that fish up for forty years. Never caught one that size myself.',
    'A trout! No, a leaf. Again.',
  ],
  kid: ['Bet you cannot catch me!', 'We are building a snow fort by the pond!', "Mother says I can stay out till the lanterns are lit."],
};

const C = (h) => new THREE.Color(h);

function pick(arr, r) { return arr[Math.floor(r() * arr.length)]; }

// ---------------------------------------------------------------- poses

function humanWalk(pose, ph, amt, run = false) {
  const s = Math.sin(ph), k = run ? 1.4 : 1;
  pose.legL = [s * 0.55 * amt * k, 0, 0];
  pose.legR = [-s * 0.55 * amt * k, 0, 0];
  pose.shinL = [Math.max(0, -Math.cos(ph)) * 0.9 * amt * k, 0, 0];
  pose.shinR = [Math.max(0, Math.cos(ph)) * 0.9 * amt * k, 0, 0];
  pose.armL = [-s * 0.45 * amt * k, 0, 0.08];
  pose.armR = [s * 0.45 * amt * k, 0, -0.08];
  pose.foreL = [-0.35 * amt - (run ? 0.8 : 0), 0, 0];
  pose.foreR = [-0.35 * amt - (run ? 0.8 : 0), 0, 0];
  pose.torso = [run ? 0.18 : 0.04, 0, 0];
  pose.head = [run ? -0.15 : 0, 0, 0];
}

export function humanIdle(pose, t, seed) {
  for (const k of ['legL', 'legR', 'shinL', 'shinR']) pose[k] = [0, 0, 0];
  pose.armL = [0.05, 0, 0.1 + Math.sin(t * 0.8 + seed) * 0.02];
  pose.armR = [0.05, 0, -0.1];
  pose.foreL = [-0.2, 0, 0];
  pose.foreR = [-0.2, 0, 0];
  pose.torso = [Math.sin(t * 1.3 + seed) * 0.015, 0, 0];
  pose.head = [Math.sin(t * 0.3 + seed) * 0.08, Math.sin(t * 0.21 + seed * 3) * 0.5, 0];
}

export function humanTalk(pose, t, seed) {
  humanIdle(pose, t, seed);
  pose.armR = [-0.5 + Math.sin(t * 2.2 + seed) * 0.25, 0.2, -0.25];
  pose.foreR = [-1.0 + Math.sin(t * 3.1 + seed) * 0.3, 0, 0];
  pose.head = [Math.sin(t * 1.7) * 0.06, Math.sin(t * 0.5 + seed) * 0.15, 0];
}

function humanChop(pose, t) {
  const cyc = (t % 1.8) / 1.8;
  // 0-0.55 raise, 0.55-0.7 swing, 0.7-1 recover
  let a;
  if (cyc < 0.55) a = THREE.MathUtils.smoothstep(cyc, 0, 0.55);
  else if (cyc < 0.68) a = 1 - (cyc - 0.55) / 0.13 * 1.25;
  else a = -0.25 + (cyc - 0.68) / 0.32 * 0.25;
  const raise = -0.4 - a * 2.4;
  pose.armR = [raise, 0, 0.15];
  pose.armL = [raise, 0, -0.15];
  pose.foreR = [-0.4 - Math.max(a, 0) * 0.5, 0, 0];
  pose.foreL = [-0.4 - Math.max(a, 0) * 0.5, 0, 0];
  pose.torso = [0.25 - a * 0.25, 0, 0];
  pose.legL = [-0.15, 0, 0]; pose.legR = [0.15, 0, 0];
  pose.shinL = [0.1, 0, 0]; pose.shinR = [0.1, 0, 0];
  pose.head = [0.25, 0, 0];
  pose.tool = [1.4, 0, 0];
}

function humanShovel(pose, t, seed) {
  // Scoop, lift, toss to the side, back down: a 2.4 s cycle, bent over the blade.
  const c = ((t + seed) % 2.4) / 2.4;
  const lift = c < 0.45 ? 0 : c < 0.7 ? (c - 0.45) / 0.25 : 1 - (c - 0.7) / 0.3;
  const toss = c > 0.6 && c < 0.8 ? Math.sin(((c - 0.6) / 0.2) * Math.PI) : 0;
  pose.legL = [-0.25, 0, 0]; pose.legR = [0.3, 0, 0];
  pose.shinL = [0.35, 0, 0]; pose.shinR = [0.2, 0, 0];
  pose.torso = [0.55 - lift * 0.35, toss * 0.6, 0];
  pose.armR = [-0.55 - lift * 0.5, 0, -0.15];
  pose.foreR = [-0.5, 0, 0];
  pose.armL = [-0.95 - lift * 0.4, 0, 0.25];
  pose.foreL = [-0.6, 0, 0];
  pose.head = [0.2, toss * -0.3, 0];
  pose.shovel = [0.9 - lift * 0.4, 0, 0];
}

function humanSweep(pose, t, seed) {
  const sw = Math.sin((t + seed) * 3.2);
  for (const k of ['legL', 'legR', 'shinL', 'shinR']) pose[k] = [0, 0, 0];
  pose.legL = [-0.1, 0, 0];
  pose.torso = [0.3, sw * 0.25, 0];
  pose.armR = [-0.35, 0, -0.1 + sw * 0.15];
  pose.foreR = [-0.4, 0, 0];
  pose.armL = [-0.8, 0, 0.3 + sw * 0.1];
  pose.foreL = [-0.5, 0, 0];
  pose.head = [0.35, sw * -0.2, 0];
  pose.broom = [0.55, 0, sw * 0.2];
}

function humanWarm(pose, t, seed) {
  // Standing at a fire with both hands held out to it, rubbing them now and then.
  humanIdle(pose, t, seed);
  const rub = (t * 0.2 + seed) % 1 < 0.3 ? Math.sin(t * 9) * 0.12 : 0;
  pose.armL = [-1.05, 0, 0.12 + rub]; pose.armR = [-1.05, 0, -0.12 - rub];
  pose.foreL = [-0.55, 0, 0]; pose.foreR = [-0.55, 0, 0];
  pose.torso = [0.08, 0, 0];
  pose.head = [0.18, Math.sin(t * 0.3 + seed) * 0.2, 0];
}

/** Arms wrapped round an armful of firewood, on top of a walk. */
function holdBundle(pose) {
  pose.armL = [-0.7, 0, 0.35]; pose.armR = [-0.7, 0, -0.35];
  pose.foreL = [-1.35, 0, 0]; pose.foreR = [-1.35, 0, 0];
  pose.torso = [-0.04, 0, 0];
}

function kidThrow(pose, t, seed) {
  // Wind up and throw a snowball, then scoop up another.
  humanIdle(pose, t, seed);
  const c = ((t + seed) % 2) / 2;
  if (c < 0.5) { pose.armR = [-2.6 * (c / 0.5), 0, -0.3]; pose.foreR = [-1.2, 0, 0]; pose.torso = [0, -0.4 * (c / 0.5), 0]; }
  else if (c < 0.62) { pose.armR = [-2.6 + ((c - 0.5) / 0.12) * 2.4, 0, -0.2]; pose.foreR = [-0.2, 0, 0]; pose.torso = [0.15, 0.4, 0]; }
  else { pose.torso = [0.7, 0, 0]; pose.armR = [-0.9, 0, -0.1]; pose.armL = [-0.9, 0, 0.1]; pose.legL = [-0.4, 0, 0]; pose.shinL = [0.6, 0, 0]; }
}

export function humanSit(pose, t, seed) {
  pose.legL = [-1.5, 0, 0.08]; pose.legR = [-1.5, 0, -0.08];
  pose.shinL = [1.45, 0, 0]; pose.shinR = [1.45, 0, 0];
  pose.armL = [-0.75, 0, 0.15]; pose.armR = [-0.75, 0, -0.15];
  pose.foreL = [-0.7 + Math.sin(t * 0.7 + seed) * 0.05, 0, 0]; pose.foreR = [-0.7, 0, 0];
  pose.torso = [0.18, 0, 0];
  pose.head = [Math.sin(t * 0.4 + seed) * 0.1, Math.sin(t * 0.25 + seed) * 0.35, 0];
}

function archerDraw(pose, t) {
  // Bow raised to the left, string hand drawn back to the cheek.
  const pull = Math.min(1, ((t % 10) / 4) * 2);
  pose.armL = [-1.45, 0.35, 0.1];
  pose.foreL = [-0.1, 0, 0];
  pose.armR = [-1.4, -0.55, -0.2];
  pose.foreR = [-1.4 * pull - 0.4, 0, 0];
  pose.torso = [0, 0.55, 0];
  pose.head = [0, -0.5, 0];
}

function humanFish(pose, t, seed) {
  humanSit(pose, t, seed);
  // Elbows on knees, jigging the rod over the hole; now and then a strike.
  const strike = (t * 0.07 + seed) % 1 > 0.94;
  pose.armR = [-0.55 - (strike ? 0.9 : 0), 0, -0.1];
  pose.foreR = [-0.5 + Math.sin(t * 2.4 + seed) * 0.08, 0, 0];
  pose.torso = [0.32, 0, 0];
  pose.head = [0.35, 0, 0];
}

/** Rowing, facing the stern: c = 1 at the catch (reaching forward), -1 at the finish (pulled in). */
export function humanRow(pose, c) {
  humanSit(pose, 0, 0);
  const k = (c + 1) / 2; // 1 = catch, 0 = finish
  pose.torso = [-0.22 + 0.6 * k, 0, 0];
  pose.armL = [-0.55 - 0.8 * k, 0, 0.28]; pose.armR = [-0.55 - 0.8 * k, 0, -0.28];
  pose.foreL = [-1.45 + 1.3 * k, 0, 0]; pose.foreR = [-1.45 + 1.3 * k, 0, 0];
  pose.legL = [-1.25 - 0.35 * k, 0, 0.12]; pose.legR = [-1.25 - 0.35 * k, 0, -0.12];
  pose.shinL = [1.2 + 0.5 * k, 0, 0]; pose.shinR = [1.2 + 0.5 * k, 0, 0];
  pose.head = [0.1 - 0.2 * k, 0, 0];
}

function quadWalk(pose, ph, amt, run) {
  const s = Math.sin(ph) * (run ? 0.9 : 0.45) * amt;
  pose.legFL = [s, 0, 0]; pose.legBR = [s, 0, 0];
  pose.legFR = [-s, 0, 0]; pose.legBL = [-s, 0, 0];
  pose.body = [run ? Math.sin(ph * 2) * 0.06 : 0, 0, 0];
  pose.neck = [run ? 0.9 : 0.55, 0, 0];
  pose.head = [run ? -0.7 : -0.45, 0, 0];
  pose.tail = [-0.3, Math.sin(ph * 2) * 0.2, 0];
}

function quadIdle(pose, t, seed, graze) {
  for (const k of ['legFL', 'legFR', 'legBL', 'legBR']) pose[k] = [0, 0, 0];
  pose.body = [0, 0, 0];
  if (graze) {
    pose.neck = [2.1 + Math.sin(t * 2 + seed) * 0.05, 0, 0];
    pose.head = [0.2 + Math.sin(t * 6 + seed) * 0.08, 0, 0];
  } else {
    pose.neck = [0.35, 0, 0];
    pose.head = [-0.3 + Math.sin(t * 0.5 + seed) * 0.1, Math.sin(t * 0.37 + seed) * 0.5, 0];
  }
  pose.tail = [-0.2, Math.sin(t * 3 + seed) * 0.25, 0];
  pose.earL = [0, 0, Math.sin(t * 1.3 + seed) * 0.2];
  pose.earR = [0, 0, -Math.sin(t * 1.1 + seed) * 0.2];
}

const POSES = { walk: humanWalk, idle: humanIdle, talk: humanTalk };

// ---------------------------------------------------------------- Life

export class Life {
  constructor(scene, world, village, spots, collision, ground) {
    this.world = world;
    this.village = village;
    this.spots = spots;
    this.collision = collision;
    this.ground = ground;
    this.rand = mulberry32(2026);
    this.time = 0;
    this.hour = 10; // set each frame from the sky clock
    this.magician = null; // the one Magician, once main.js has made him
    this.onNotice = null; // (agent, distance) when someone first looks your way
    this.graph = new RoadGraph(world.layout.roads);

    this.crowds = {
      human: new Crowd(scene, humanParts(), 380, { smooth: true }),
      deer: new Crowd(scene, quadrupedParts({ antlers: 'deer' }), 60, { smooth: true }),
      elk: new Crowd(scene, quadrupedParts({ bodyL: 1.5, bodyH: 0.7, bodyW: 0.5, legH: 1.0, neckL: 0.65, neckW: 0.28, headL: 0.52, headH: 0.26, headW: 0.24, antlers: 'elk' }), 24, { smooth: true }),
      dog: new Crowd(scene, quadrupedParts({ bodyL: 0.7, bodyH: 0.3, bodyW: 0.26, legH: 0.36, legW: 0.08, neckL: 0.25, neckW: 0.15, headL: 0.3, headH: 0.17, headW: 0.16, tailL: 0.35 }), 40, { smooth: true }),
      horse: new Crowd(scene, quadrupedParts({ bodyL: 1.7, bodyH: 0.7, bodyW: 0.55, legH: 1.0, legW: 0.14, neckL: 0.85, neckW: 0.3, headL: 0.62, headH: 0.28, headW: 0.24, tailL: 0.75, mane: true }), 160, { smooth: true }),
      goat: new Crowd(scene, quadrupedParts({ bodyL: 0.8, bodyH: 0.4, bodyW: 0.3, legH: 0.45, legW: 0.08, neckL: 0.3, neckW: 0.14, headL: 0.28, headH: 0.16, headW: 0.14, tailL: 0.1, antlers: 'horns' }), 50, { smooth: true }),
      fox: new Crowd(scene, quadrupedParts({ bodyL: 0.6, bodyH: 0.22, bodyW: 0.2, legH: 0.26, legW: 0.06, neckL: 0.18, neckW: 0.12, headL: 0.25, headH: 0.13, headW: 0.13, tailL: 0.45, tuft: true }), 12, { smooth: true }),
      rabbit: new Crowd(scene, rabbitParts(), 50, { shadows: false, smooth: true }),
      chicken: new Crowd(scene, chickenParts(), 220, { shadows: false, smooth: true }),
    };
    this.agents = Object.fromEntries(Object.keys(this.crowds).map((k) => [k, []]));
    this.populate();
  }

  // -------------------------------------------------------------- setup
  newAgent(kind, x, y, extra = {}) {
    const a = {
      kind, pos: new THREE.Vector3(x, this.world.heightAt(x, y), -y), yaw: this.rand() * Math.PI * 2,
      size: 1, colors: [], pose: {}, hidden: new Set(), phase: this.rand() * 10, seed: this.rand() * 100,
      state: 'idle', timer: this.rand() * 10, speed: 0, ...extra,
    };
    this.agents[kind].push(a);
    return a;
  }

  dress(a, r, role) {
    const female = r() < 0.5;
    const parts = this.crowds.human.parts;
    const tunic = pick(TUNIC, r), skin = pick(SKIN, r), hair = pick(HAIR, r), cloak = pick(CLOAK, r);
    const col = {
      pelvis: '#3a2a1e', torso: tunic, mantle: pick(FUR, r), cloak, head: skin, hair, hood: cloak, beard: hair,
      armL: tunic, foreL: tunic, handL: skin, armR: tunic, foreR: tunic, handR: skin, tool: '#5a4a3a', shovel: '#6e5a44', broom: '#8a7a52', bundle: '#7a6248', snowball: '#f2f5fa',
      legL: pick(TROUSERS, r), shinL: pick(BOOTS, r), skirt: female ? pick(TUNIC, r) : tunic,
    };
    col.legR = col.legL; col.shinR = col.shinL;
    Object.assign(col, { helm: '#9aa1a8', sword: '#c9ced4', shield: pick(SHIELD, r), bow: '#6a4a2a', quiver: '#5a3e28', rod: '#7a5a3a' });
    if (role === 'knight') {
      const tabard = pick(SHIELD, r);
      Object.assign(col, { torso: '#7c838c', armL: '#7c838c', armR: '#7c838c', foreL: '#6a7078', foreR: '#6a7078', handL: '#4a3a2c', handR: '#4a3a2c', mantle: tabard, cloak: tabard, skirt: '#6a7078', legL: '#5a5f66', legR: '#5a5f66', pelvis: '#3a2a1e' });
    } else if (role === 'archer') {
      const green = pick(['#3e4a32', '#4a4a30', '#34402e'], r);
      Object.assign(col, { torso: '#6a5038', armL: green, armR: green, foreL: '#5a4230', foreR: '#5a4230', mantle: green, hood: green, cloak: green });
    }
    a.colors = parts.map((p) => C(col[p.name] || '#888'));
    a.female = role === 'knight' ? r() < 0.25 : female;
    a.name = a.female ? pick(NAMES_F, r) : pick(NAMES_M, r);
    for (const e of EQUIPMENT) a.hidden.add(e);
    if (role === 'knight') {
      for (const e of ['helm', 'sword', 'shield']) a.hidden.delete(e);
      for (const e of ['hair', 'hood', 'beard', 'tool']) a.hidden.add(e);
      if (r() < 0.5) a.hidden.add('cloak');
      a.hidden.add('skirt');
      a.role = role;
      a.size = 1.02 + r() * 0.1;
      return;
    }
    if (role === 'archer') {
      for (const e of ['bow', 'quiver']) a.hidden.delete(e);
      for (const e of ['hair', 'skirt', 'tool']) a.hidden.add(e);
      if (r() < 0.5) a.hidden.add('beard');
      a.role = role;
      a.size = 0.96 + r() * 0.1;
      return;
    }
    if (role === 'fisher') a.hidden.delete('rod');
    if (!female || r() < 0.3) a.hidden.add('skirt');
    if (female || r() < 0.35) a.hidden.add('beard');
    if (r() < 0.35 || role === 'fisher') a.hidden.add('hair'); else a.hidden.add('hood');
    if (r() < 0.4) a.hidden.add('cloak');
    if (role !== 'woodcutter') a.hidden.add('tool');
    a.role = role;
    a.size = role === 'kid' ? 0.62 + r() * 0.1 : 0.94 + r() * 0.12;
  }

  openSpot(cx, cy, radius, tries = 30) {
    const r = this.rand;
    for (let i = 0; i < tries; i++) {
      const x = cx + (r() - 0.5) * 2 * radius, y = cy + (r() - 0.5) * 2 * radius;
      if (!this.world.insideBoundary(x, y)) continue;
      if (this.world.boundaryDistance(x, y).d < 8) continue;
      if (this.collision.blocked(x, -y, 0.6)) continue;
      return [x, y];
    }
    return null;
  }

  populate() {
    const r = this.rand;
    const homes = this.village.homes.filter((h) => h.kind === 'house');
    this.homes = homes;
    // Shop doors (a little out in front, so errand-runners stop on the step).
    this.shopDoors = this.village.homes.filter((h) => h.shops).map((h) => {
      const dx = h.door[0] - h.building.c[0], dy = h.door[1] - h.building.c[1], L = Math.hypot(dx, dy) || 1;
      return { out: [h.door[0] + (dx / L) * 1.5, h.door[1] + (dy / L) * 1.5], road: h.road, theme: h.shops[0]?.theme || themeOf(h.shops[0]) };
    });
    const spots = this.spots;
    const street = (x, y) => this.world.nearestStreet(x, y)?.n || 'the lane';

    // Walkers
    const nWalk = Math.min(150, Math.floor(homes.length * 0.14));
    for (let i = 0; i < nWalk; i++) {
      const home = homes[Math.floor(r() * homes.length)];
      const a = this.newAgent('human', home.door[0], home.door[1], { home, behavior: 'walker', lateral: (r() - 0.5) * 3.2 });
      this.dress(a, r, 'villager');
      a.street = street(home.door[0], home.door[1]);
      a.speedBase = 1.15 + r() * 0.35;
      this.planTrip(a);
      if (r() < 0.65 && a.path) { a.pathT = r() * a.pathLen; a.state = 'walk'; }
      else { a.state = 'inside'; a.timer = r() * 60; a.hidden.add('*'); }
      if (r() < 0.12) this.addDog(a);
    }
    // Woodcutters
    for (const b of this.village.blocks) {
      if (r() > 0.6) continue;
      const ang = r() * Math.PI * 2;
      const x = b[0] + Math.cos(ang) * 0.95, y = b[1] + Math.sin(ang) * 0.95;
      const a = this.newAgent('human', x, y, { behavior: 'woodcutter' });
      this.dress(a, r, 'woodcutter');
      a.street = street(x, y);
      a.yaw = Math.atan2(b[0] - x, -(b[1] - y));
      a.state = 'chop';
    }
    // Neighbours clearing snow from their paths, mornings and afternoons
    for (let i = 0; i < Math.min(45, homes.length * 0.05); i++) {
      const home = homes[Math.floor(r() * homes.length)];
      const dx = home.road[0] - home.door[0], dy = home.road[1] - home.door[1], L = Math.hypot(dx, dy);
      if (L < 4) continue;
      const t = 2.2 + r() * Math.min(5, L - 3);
      const x = home.door[0] + (dx / L) * t + (-dy / L) * 0.7, y = home.door[1] + (dy / L) * t + (dx / L) * 0.7;
      const a = this.newAgent('human', x, y, { behavior: 'shoveller', home, shift: r() });
      this.dress(a, r, 'villager');
      a.role = 'shoveller';
      a.street = street(x, y);
      a.yaw = Math.atan2(dx, -dy) + (r() - 0.5) * 1.2;
      a.hidden.delete('shovel');
    }
    // Shopkeepers sweeping their steps when they open up and close
    for (const h of this.village.homes) {
      if (!h.shops || r() < 0.35) continue;
      const dx = h.door[0] - h.building.c[0], dy = h.door[1] - h.building.c[1], L = Math.hypot(dx, dy) || 1;
      const x = h.door[0] + (dx / L) * 0.8 + (-dy / L) * 1.2, y = h.door[1] + (dy / L) * 0.8 + (dx / L) * 1.2;
      const a = this.newAgent('human', x, y, { behavior: 'sweeper', shop: h, theme: h.shops[0]?.theme || themeOf(h.shops[0]) });
      this.dress(a, r, 'villager');
      a.role = 'sweeper';
      a.street = h.shops[0]?.name || street(x, y);
      a.yaw = Math.atan2(dx, -dy) + Math.PI / 2;
      a.hidden.delete('broom');
    }
    // Spots: market vendors, fire sitters, gossipers, kids
    for (const s of spots) {
      if (s.type === 'market') {
        const a = this.newAgent('human', s.p[0], s.p[1], { behavior: 'vendor' });
        this.dress(a, r, 'vendor');
        a.yaw = Math.atan2(Math.cos(s.face), -Math.sin(s.face));
        a.state = 'talk';
        a.street = 'the market';
        if (r() < 0.6) this.addHorse(s.p[0] + 4, s.p[1] + 3);
      } else if (s.type === 'fire') {
        const n = 2 + Math.floor(r() * 3);
        const seats = [0.4, 2.3, 4.2, 1.35, 3.25].slice(0, n);
        for (const ang of seats) {
          const x = s.p[0] + Math.cos(ang) * 2.0, y = s.p[1] + Math.sin(ang) * 2.0;
          const a = this.newAgent('human', x, y, { behavior: 'sitter' });
          this.dress(a, r, 'sitter');
          a.yaw = Math.atan2(s.p[0] - x, -(s.p[1] - y));
          a.state = 'sit';
          a.street = 'the fire';
        }
        // A couple more stand warming their hands, mostly in the evening.
        for (const ang of [5.2, 0.9 + r()].slice(0, 1 + Math.floor(r() * 2))) {
          const x = s.p[0] + Math.cos(ang) * 2.7, y = s.p[1] + Math.sin(ang) * 2.7;
          const a = this.newAgent('human', x, y, { behavior: 'warmer', shift: r() });
          this.dress(a, r, 'villager');
          a.yaw = Math.atan2(s.p[0] - x, -(s.p[1] - y));
          a.street = 'the fire';
        }
      } else if (s.type === 'well' || s.type === 'commons') {
        // Two neighbours chatting
        for (const k of [0, 1]) {
          const x = s.p[0] + (k ? 0.8 : -0.8), y = s.p[1];
          const a = this.newAgent('human', x, y, { behavior: 'gossip' });
          this.dress(a, r, 'villager');
          a.yaw = k ? -Math.PI / 2 : Math.PI / 2;
          a.state = 'talk';
          a.street = street(x, y);
        }
      } else if (s.type === 'play' || (s.type === 'yard' && r() < 0.5)) {
        const n = 3 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const a = this.newAgent('human', s.p[0], s.p[1], { behavior: 'kid', center: s.p, radius: 3 + r() * 4, angle: r() * 6.28, dir: r() < 0.5 ? 1 : -1, thrower: r() < 0.6 });
          this.dress(a, r, 'kid');
          a.state = 'run';
          a.street = 'the playground';
        }
      }
    }

    // Knights and archers patrol the lanes, day and night.
    const nodes = this.graph.nodes.filter((n, i) => this.graph.comp[i] === this.graph.mainComp && this.world.insideBoundary(n.x, n.y));
    for (let i = 0; i < 30 && nodes.length; i++) {
      const n = nodes[Math.floor(r() * nodes.length)];
      const role = i % 5 < 3 ? 'knight' : 'archer';
      const a = this.newAgent('human', n.x, n.y, { behavior: 'guard', lateral: (r() - 0.5) * 2 });
      this.dress(a, r, role);
      a.street = street(n.x, n.y);
      a.speedBase = role === 'knight' ? 1.05 + r() * 0.15 : 1.3 + r() * 0.2;
      a.at = [n.x, n.y];
      this.planPatrol(a);
      if (a.path) a.pathT = r() * a.pathLen;
    }

    // Ice fishers on the frozen ponds (they head home at night).
    for (const s of spots) {
      if (s.type !== 'fishing' || r() < 0.25) continue;
      const a = this.newAgent('human', s.p[0], s.p[1], { behavior: 'fisher', spot: s });
      this.dress(a, r, 'fisher');
      a.yaw = Math.atan2(s.hole[0] - s.p[0], -(s.hole[1] - s.p[1]));
      a.state = 'sit';
      a.street = s.kind === 'pool' ? 'the frozen pool' : s.kind === 'river' ? (s.jetty ? 'the jetty' : 'the river bank') : s.kind === 'fountain' ? 'the fountain' : 'the pond';
      if (s.kind === 'river' || s.kind === 'fountain') { a.hidden.add('rod'); a.hidden.delete('longrod'); }
      if (s.kind === 'fountain') a.role = 'fountain';
    }

    // Walkers on the River Walk, some with a dog, strolling its length and back.
    const trail = this.world.trail;
    if (trail && trail.length > 4) {
      const segLen = [];
      let total = 0;
      for (let i = 0; i < trail.length - 1; i++) { const l = Math.hypot(trail[i + 1][0] - trail[i][0], trail[i + 1][1] - trail[i][1]) || 0.01; segLen.push(l); total += l; }
      for (let i = 0; i < 7; i++) {
        const a = this.newAgent('human', trail[0][0], trail[0][1], { behavior: 'hiker' });
        this.dress(a, r, r() < 0.15 ? 'kid' : 'villager');
        Object.assign(a, { path: trail, segLen, pathLen: total, seg: 0, segStart: 0, pathT: r() * total, dir: r() < 0.5 ? 1 : -1, state: 'walk', speedBase: 1.15 + r() * 0.3, street: 'the River Walk' });
        a.lateral = 0.55;
        if (r() < 0.45) this.addDog(a);
      }
    }

    // Chickens, goats and horses in yards
    for (const h of homes) {
      const roll = r();
      if (roll < 0.14) {
        const n = 3 + Math.floor(r() * 4);
        const yard = this.yardPoint(h, 6);
        if (!yard) continue;
        const col = pick(['#ece4d4', '#8a5a3a', '#3a3430', '#c08a50'], r);
        for (let i = 0; i < n; i++) {
          const a = this.newAgent('chicken', yard[0] + (r() - 0.5) * 3, yard[1] + (r() - 0.5) * 3, { anchor: yard, radius: 6 });
          const body = C(r() < 0.7 ? col : pick(['#ece4d4', '#8a5a3a', '#3a3430'], r));
          a.colors = this.crowds.chicken.parts.map((p) => ({ beak: C('#d8a030'), legL: C('#d8a030'), legR: C('#d8a030'), comb: C('#c0302a') }[p.name] || body));
        }
      } else if (roll < 0.165) {
        const yard = this.yardPoint(h, 7);
        if (!yard) continue;
        const n = 2 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          const a = this.newAgent('goat', yard[0] + (r() - 0.5) * 3, yard[1] + (r() - 0.5) * 3, { anchor: yard, radius: 6 });
          const c = C(pick(['#d8d0c0', '#8a7a6a', '#3a3430', '#b0a080'], r));
          a.colors = this.crowds.goat.parts.map((p) => (p.name === 'antlers' ? C('#5a5048') : c));
          if (r() < 0.4) a.hidden.add('antlers');
        }
      } else if (roll < 0.215) {
        const yard = this.yardPoint(h, 5);
        if (yard) this.addHorse(yard[0], yard[1]);
      }
    }

    // Horses tied up outside the shops while their riders are inside
    for (const h of this.village.homes) {
      if (!h.shops || r() > 0.5) continue;
      const dx = h.door[0] - h.building.c[0], dy = h.door[1] - h.building.c[1], L = Math.hypot(dx, dy) || 1;
      const side = r() < 0.5 ? -1 : 1;
      const x = h.door[0] + (dx / L) * 2.5 + (-dy / L) * side * 3.6, y = h.door[1] + (dy / L) * 2.5 + (dx / L) * side * 3.6;
      const a = this.addHorse(x, y);
      if (a) a.yaw = Math.atan2(-dx, dy); // nose to the wall, as if tethered
    }

    // Deer and elk herds in the open ground; foxes and rabbits roaming.
    const opens = [];
    for (let i = 0; i < 4000 && opens.length < 120; i++) {
      const x = this.world.minX + r() * (this.world.maxX - this.world.minX);
      const y = this.world.minY + r() * (this.world.maxY - this.world.minY);
      if (!this.world.insideBoundary(x, y) || this.world.boundaryDistance(x, y).d < 15) continue;
      if (this.ground.isBlocked(x, y) || this.collision.blocked(x, -y, 14)) continue;
      opens.push([x, y]);
    }
    this.opens = opens;
    for (let h = 0; h < 9 && opens.length; h++) {
      const c = opens[Math.floor(r() * opens.length)];
      const elk = h % 3 === 2;
      const n = elk ? 2 + Math.floor(r() * 2) : 3 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const p = this.openSpot(c[0], c[1], 10) || c;
        const a = this.newAgent(elk ? 'elk' : 'deer', p[0], p[1], { anchor: c.slice(), radius: 22, state: 'graze' });
        const buck = i === 0 || r() < 0.15;
        if (!buck) a.hidden.add('antlers');
        const crowd = this.crowds[a.kind];
        const body = elk ? '#6a5440' : pick(['#8a6a4a', '#7a5c40', '#93724f'], r);
        a.colors = crowd.parts.map((p) => C({ neck: elk ? '#4a3a2c' : body, head: elk ? '#4f3e30' : '#7a5c40', tail: elk ? '#c8b89a' : '#f0ebe0', antlers: '#d8ccb4', legFL: elk ? '#3a2e24' : '#6a5038', legFR: elk ? '#3a2e24' : '#6a5038', legBL: elk ? '#3a2e24' : '#6a5038', legBR: elk ? '#3a2e24' : '#6a5038' }[p.name] || body));
        a.size = elk ? 1.1 + r() * 0.2 : 0.85 + r() * 0.2;
      }
    }
    // A few loose horses grazing in the open
    for (let hh = 0; hh < 4 && opens.length; hh++) {
      const c = opens[Math.floor(r() * opens.length)];
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const p = this.openSpot(c[0], c[1], 8) || c;
        const a = this.addHorse(p[0], p[1], { anchor: c.slice(), radius: 18, state: 'graze', loose: true });
        if (a) a.yaw = r() * Math.PI * 2;
      }
    }
    for (let i = 0; i < 8 && opens.length; i++) {
      const c = opens[Math.floor(r() * opens.length)];
      const a = this.newAgent('fox', c[0], c[1], { anchor: c.slice(), radius: 70 });
      a.colors = this.crowds.fox.parts.map((p) => C(p.name.startsWith('leg') ? '#3a2a20' : p.name === 'tail' ? '#c86a30' : '#b5602a'));
    }
    for (let i = 0; i < 40 && opens.length; i++) {
      const c = opens[Math.floor(r() * opens.length)];
      const a = this.newAgent('rabbit', c[0], c[1], { anchor: c.slice(), radius: 15 });
      const fur = C(pick(['#a0907a', '#e8e4dc', '#8a7a68'], r));
      a.colors = this.crowds.rabbit.parts.map((p) => (p.name === 'tail' ? C('#f4f2ee') : fur));
    }
  }

  yardPoint(home, dist) {
    // Somewhere beside the house, away from the door.
    const b = home.building;
    const r = this.rand;
    for (let i = 0; i < 12; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.max(b.w, b.d) / 2 + dist * (0.6 + r() * 0.6);
      const x = b.c[0] + Math.cos(ang) * rad, y = b.c[1] + Math.sin(ang) * rad;
      if (this.world.insideBoundary(x, y) && !this.collision.blocked(x, -y, 0.5) && !this.ground.isBlocked(x, y)) return [x, y];
    }
    return null;
  }

  addDog(owner) {
    const r = this.rand;
    const a = this.newAgent('dog', owner.pos.x + 1, -owner.pos.z, { owner, behavior: 'follow' });
    const c = C(pick(['#6a5a4a', '#3a3430', '#a08a6a', '#d8d0c0', '#8a6a4a', '#c0a070'], r));
    const dark = c.clone().multiplyScalar(0.7);
    a.colors = this.crowds.dog.parts.map((p) => (p.name.startsWith('ear') || p.name === 'tail' ? dark : c));
    a.size = 0.8 + r() * 0.5;
    owner.dog = a;
  }

  addHorse(x, y, extra = {}) {
    const free = extra.hitched || extra.loose;
    if (!free && this.collision.blocked(x, -y, 1.0)) return null;
    const r = this.rand;
    const a = this.newAgent('horse', x, y, { state: 'stand', ...extra });
    const c = C(pick(['#5a4030', '#3a2a20', '#8a7a6a', '#d0c8b8', '#6a5040', '#2a2420'], r));
    const mane = c.clone().multiplyScalar(0.55);
    a.colors = this.crowds.horse.parts.map((p) => (p.name === 'mane' || p.name === 'tail' ? mane : p.name.startsWith('leg') && r() < 0.3 ? C('#e8e0d0') : c));
    if (!free) this.collision.insert({ x: a.pos.x, z: a.pos.z, r: 1.0 }, a.pos.x, a.pos.z, 1.0, 'circle');
    a.size = 0.95 + r() * 0.12;
    return a;
  }

  /** A carter for a horse-drawn carriage; the carriage moves and seats them. */
  addDriver() {
    const r = this.rand;
    const a = this.newAgent('human', 0, 0, { behavior: 'driver' });
    this.dress(a, r, 'driver');
    a.role = 'driver';
    a.street = 'the road';
    a.hidden.add('*');
    return a;
  }

  // -------------------------------------------------------------- trips
  planTrip(a) {
    const r = this.rand;
    const from = a.atHome === false && a.dest ? a.dest : a.home;
    let dest;
    const roll = r();
    const h = this.hour;
    const evening = h >= 17 && h < 23, day = h >= 7.5 && h < 17;
    const openShops = (this.shopDoors || []).filter((d) => isOpen(d.theme, h));
    if (a.atHome === false) {
      dest = { door: a.home.door, road: a.home.road, home: true };
      // Some come home with an armful of firewood.
      if (r() < 0.3) { a.carry = true; a.hidden.delete('bundle'); }
    } else if (evening && roll < 0.5) {
      // Evenings: to a fire, or to the tavern if it's open.
      const tav = openShops.filter((d) => d.theme === 'tavern');
      const fires = this.spots.filter((s) => s.type === 'fire');
      if (tav.length && r() < 0.5) { const d = tav[Math.floor(r() * tav.length)]; dest = { door: d.out, road: d.road }; }
      else if (fires.length) { const s = fires[Math.floor(r() * fires.length)]; dest = { door: s.p, road: s.p, spot: s }; }
    } else if (day && roll < 0.35 && openShops.length) {
      // Daytime errands at a shop that's open.
      const d = openShops[Math.floor(r() * openShops.length)];
      dest = { door: d.out, road: d.road };
    }
    if (dest || a.atHome === false) { /* chosen above */ }
    else if (roll < 0.45) {
      // Visit a neighbour within ~500 m
      let h = null;
      for (let i = 0; i < 10; i++) {
        const c = this.homes[Math.floor(r() * this.homes.length)];
        if (Math.hypot(c.door[0] - a.home.door[0], c.door[1] - a.home.door[1]) < 500) { h = c; break; }
      }
      dest = h ? { door: h.door, road: h.road } : null;
    } else if (roll < 0.8 && this.spots.length) {
      const s = this.spots[Math.floor(r() * this.spots.length)];
      dest = { door: s.p, road: s.p, spot: s };
    }
    if (!dest) {
      const node = this.graph.nodes[this.graph.nearest(a.home.road[0] + (r() - 0.5) * 600, a.home.road[1] + (r() - 0.5) * 600)];
      if (node) dest = { door: [node.x, node.y], road: [node.x, node.y] };
    }
    if (!dest) { a.path = null; return; }
    const fromRoad = from.road || from.door, fromDoor = from.door;
    const n0 = this.graph.nearest(fromRoad[0], fromRoad[1]);
    const n1 = this.graph.nearest(dest.road[0], dest.road[1]);
    const route = this.graph.route(n0, n1) || [];
    const pts = [fromDoor, fromRoad, ...route, dest.road, dest.door];
    // Drop zero-length steps and precompute lengths
    const clean = [pts[0]];
    for (const p of pts.slice(1)) if (Math.hypot(p[0] - clean.at(-1)[0], p[1] - clean.at(-1)[1]) > 0.3) clean.push(p);
    if (clean.length < 2) { a.path = null; return; }
    a.path = clean;
    a.segLen = [];
    let total = 0;
    for (let i = 0; i < clean.length - 1; i++) { const l = Math.hypot(clean[i + 1][0] - clean[i][0], clean[i + 1][1] - clean[i][1]); a.segLen.push(l); total += l; }
    a.pathLen = total;
    a.pathT = 0;
    a.seg = 0;
    a.segStart = 0;
    a.dest = dest;
  }

  /** A guard's next leg: from where they stand to a street corner a few hundred metres off. */
  planPatrol(a) {
    const r = this.rand;
    const g = this.graph;
    const n0 = g.nearest(a.at[0], a.at[1]);
    if (n0 < 0) { a.path = null; return; }
    let route = null;
    for (let i = 0; i < 6 && !route; i++) {
      const n1 = g.nearest(a.at[0] + (r() - 0.5) * 700, a.at[1] + (r() - 0.5) * 700);
      if (n1 >= 0 && n1 !== n0) route = g.route(n0, n1);
    }
    if (!route || route.length < 2) { a.path = null; return; }
    a.path = route;
    a.segLen = [];
    let total = 0;
    for (let i = 0; i < route.length - 1; i++) { const l = Math.hypot(route[i + 1][0] - route[i][0], route[i + 1][1] - route[i][1]) || 0.01; a.segLen.push(l); total += l; }
    a.pathLen = total;
    a.pathT = 0; a.seg = 0; a.segStart = 0;
    a.state = 'walk';
  }

  pointOnPath(a, t) {
    // Advance a.seg forward (paths are walked in order)
    if (t < a.segStart) { a.seg = 0; a.segStart = 0; }
    while (a.seg < a.segLen.length - 1 && t > a.segStart + a.segLen[a.seg]) { a.segStart += a.segLen[a.seg]; a.seg++; }
    const i = a.seg, p = a.path[i], q = a.path[i + 1], l = a.segLen[i] || 1;
    const f = Math.min(Math.max((t - a.segStart) / l, 0), 1);
    const dx = (q[0] - p[0]) / l, dy = (q[1] - p[1]) / l;
    // Keep to one side of the lane, except on the first and last legs (door paths).
    const lat = (i === 0 || i >= a.segLen.length - 1 ? 0 : a.lateral) + (a.dodge || 0);
    return [p[0] + (q[0] - p[0]) * f - dy * lat, p[1] + (q[1] - p[1]) * f + dx * lat, dx, dy];
  }

  // -------------------------------------------------------------- update
  update(dt, cam, darkness) {
    this.time += dt;
    const t = this.time;
    const camX = cam.x, camZ = cam.z;
    const VIS = 150 * 150;
    const night = darkness > 0.65;

    // ---- humans ----
    // Walkers near the player, for steering round each other (only where it can be seen).
    this.walkersNear = (this.visibleHumans || []).filter((o) => o.state === 'walk' && (o.pos.x - cam.x) ** 2 + (o.pos.z - cam.z) ** 2 < 60 * 60);
    const visHumans = [];
    const near = (this.near = []);
    this.cam = cam;
    for (const a of this.agents.human) {
      this.updateHuman(a, dt, t, night, camX, camZ);
      if (a.hidden.has('*')) continue;
      const d2 = (a.pos.x - camX) ** 2 + (a.pos.z - camZ) ** 2;
      if (d2 < VIS) visHumans.push(a);
      if (d2 < 100) { this.notice(a, dt, camX, camZ, Math.sqrt(d2)); if (d2 < 49 && a.behavior !== 'driver') near.push(a); }
      else a.lookAmt = 0;
    }
    // The magician has a figure of his own; everyone else shares one.
    const mage = this.magician?.agent;
    this.crowds.human.draw(mage ? visHumans.filter((a) => a !== mage) : visHumans);
    this.magician?.draw(visHumans.includes(mage));
    this.visibleHumans = visHumans;

    // ---- animals ----
    for (const kind of ['deer', 'elk', 'dog', 'horse', 'goat', 'fox', 'rabbit', 'chicken']) {
      const vis = [];
      const range = kind === 'chicken' || kind === 'rabbit' ? 70 * 70 : VIS;
      for (const a of this.agents[kind]) {
        const d2 = (a.pos.x - camX) ** 2 + (a.pos.z - camZ) ** 2;
        if (d2 > 300 * 300 && kind !== 'dog') continue; // far-off animals just wait
        this.updateAnimal(a, dt, t, camX, camZ, Math.sqrt(d2));
        if (a.hidden.has('*')) continue;
        if (d2 < range) vis.push(a);
        if (d2 < 49 && BODY[kind]) near.push(a);
      }
      this.crowds[kind].draw(vis);
    }
  }

  setGround(a, lift = 0) {
    a.pos.y = this.world.groundAt(a.pos.x, a.pos.z) + lift;
  }

  updateHuman(a, dt, t, night, camX, camZ) {
    if (a.behavior === 'magician') { this.magician.step(a, dt, t, camX, camZ, POSES); return; }
    const pose = a.pose;
    if (a.listening > 0) {
      a.listening -= dt;
      const want = Math.atan2(camX - a.pos.x, camZ - a.pos.z);
      a.yaw = turnToward(a.yaw, want, dt * 4);
      if (a.state === 'sit') humanSit(pose, t, a.seed); else humanTalk(pose, t, a.seed);
      if (a.state !== 'sit') pose.head = [0, 0, 0];
      return;
    }
    switch (a.behavior) {
      case 'walker': {
        if (a.state === 'inside') {
          a.timer -= dt;
          if (a.timer <= 0 && !(night && this.rand() < 0.8)) {
            a.atHome = true;
            this.planTrip(a);
            if (a.path) { a.state = 'walk'; a.hidden.delete('*'); if (a.dog) a.dog.hidden.delete('*'); }
            else a.timer = 30;
          } else if (a.timer <= 0) a.timer = 60 + this.rand() * 120;
          if (a.dog && a.state === 'inside') a.dog.hidden.add('*');
          return;
        }
        if (a.state === 'walk' && !a.path) { a.state = 'inside'; a.hidden.add('*'); a.timer = 30; return; }
        if (a.state === 'walk') {
          a.pathT += dt * a.speedBase * this.giveWay(a, dt, camX, camZ);
          const [x, y, dx, dy] = this.pointOnPath(a, a.pathT);
          a.pos.x = x; a.pos.z = -y;
          this.setGround(a, Math.abs(Math.sin(a.phase)) * 0.03);
          a.yaw = turnToward(a.yaw, Math.atan2(dx, -dy), dt * 6);
          a.phase += dt * a.speedBase * 3.4;
          humanWalk(pose, a.phase, 1);
          if (a.carry) holdBundle(pose);
          if (a.pathT >= a.pathLen) {
            if (a.carry) { a.carry = false; a.hidden.add('bundle'); }
            if (a.dest?.home) { a.state = 'inside'; a.hidden.add('*'); a.timer = night ? 300 + this.rand() * 600 : 20 + this.rand() * 90; a.atHome = true; }
            else { a.state = 'linger'; a.timer = 15 + this.rand() * 50; a.atHome = false; a.chat = this.rand() < 0.5; }
          }
        } else if (a.state === 'linger') {
          a.timer -= dt;
          if (a.chat) humanTalk(pose, t, a.seed); else humanIdle(pose, t, a.seed);
          // Turn to whoever else is standing about close by, so pairs face each other.
          if (a.partner === undefined || (t + a.seed) % 5 < dt) a.partner = this.nearestLinger(a);
          if (a.partner) { a.chat = true; a.yaw = turnToward(a.yaw, Math.atan2(a.partner.pos.x - a.pos.x, a.partner.pos.z - a.pos.z), dt * 2); }
          if (a.dest?.spot?.face !== undefined && a.dest.spot.type === 'market') a.yaw = turnToward(a.yaw, Math.atan2(-Math.cos(a.dest.spot.face), Math.sin(a.dest.spot.face)), dt);
          if (a.timer <= 0) { a.atHome = false; a.partner = undefined; this.planTrip(a); a.state = a.path ? 'walk' : 'linger'; a.timer = 20; }
        }
        return;
      }
      case 'guard': {
        if (a.state === 'walk' && a.path) {
          a.pathT += dt * a.speedBase * this.giveWay(a, dt, camX, camZ);
          const [x, y, dx, dy] = this.pointOnPath(a, Math.min(a.pathT, a.pathLen));
          a.pos.x = x; a.pos.z = -y;
          this.setGround(a, Math.abs(Math.sin(a.phase)) * 0.025);
          a.yaw = turnToward(a.yaw, Math.atan2(dx, -dy), dt * 5);
          a.phase += dt * a.speedBase * 3.2;
          humanWalk(pose, a.phase, 0.9);
          if (a.role === 'knight') { pose.armL = [-0.35, 0, 0.12]; pose.foreL = [-1.1, 0, 0]; } // shield up
          if (a.pathT >= a.pathLen) { a.at = [x, y]; a.state = 'watch'; a.timer = 6 + this.rand() * 14; }
        } else {
          a.timer -= dt;
          this.setGround(a);
          humanIdle(pose, t, a.seed);
          if (a.role === 'archer' && (t + a.seed) % 10 < 4) archerDraw(pose, t + a.seed);
          if (a.timer <= 0) { a.at = [a.pos.x, -a.pos.z]; this.planPatrol(a); if (!a.path) a.timer = 10; }
        }
        return;
      }
      case 'shoveller': {
        // Out in the morning and mid-afternoon, a little staggered.
        const h = (this.hour + a.shift * 1.5) % 24;
        const out = (h > 7.5 && h < 10.5) || (h > 13.5 && h < 15.5);
        if (!out) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        humanShovel(pose, t, a.seed);
        return;
      }
      case 'sweeper': {
        // Sweeping the step at opening and closing time.
        const [o, c] = hoursFor(a.theme);
        const h = this.hour, close = c % 24;
        const out = (h >= o - 0.5 && h < o + 0.6) || (h >= close - 0.6 && h < close + 0.3);
        if (!out) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        humanSweep(pose, t, a.seed);
        return;
      }
      case 'warmer': {
        // At the fire from late afternoon into the night; a few at midday.
        const h = this.hour;
        const out = a.shift < 0 || (h > 16 || h < 0.5) || (a.shift < 0.3 && h > 11 && h < 14);
        if (!out) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        humanWarm(pose, t, a.seed);
        return;
      }
      case 'hiker': {
        if (night) { a.hidden.add('*'); if (a.dog) a.dog.hidden.add('*'); return; }
        a.hidden.delete('*'); if (a.dog) a.dog.hidden.delete('*');
        if (a.state === 'linger') {
          // A pause at the end of the walk, looking out at the river.
          a.timer -= dt;
          humanIdle(pose, t, a.seed);
          this.setGround(a);
          if (a.timer <= 0) { a.state = 'walk'; a.dir = -a.dir; }
          return;
        }
        a.pathT += a.dir * dt * a.speedBase * this.giveWay(a, dt, camX, camZ);
        if (a.pathT <= 0 || a.pathT >= a.pathLen) {
          a.pathT = Math.max(0, Math.min(a.pathLen, a.pathT));
          a.state = 'linger'; a.timer = 10 + this.rand() * 25;
        }
        a.lateral = 0.55 * a.dir;
        const [x, y, dx, dy] = this.pointOnPath(a, a.pathT);
        a.pos.x = x; a.pos.z = -y;
        this.setGround(a, Math.abs(Math.sin(a.phase)) * 0.03);
        a.yaw = turnToward(a.yaw, Math.atan2(dx * a.dir, -dy * a.dir), dt * 6);
        a.phase += dt * a.speedBase * 3.4;
        humanWalk(pose, a.phase, 1);
        return;
      }
      case 'boater': {
        // Placed on its seat by Boats.update each frame; here only the pose.
        if (a.boatPose === 'row' || a.boatPose === 'steer') humanRow(pose, a.stroke || 0);
        else if (a.boatPose === 'fish') humanFish(pose, t, a.seed);
        else humanTalk(pose, t, a.seed), (pose.legL = [-1.5, 0, 0.08]), (pose.legR = [-1.5, 0, -0.08]), (pose.shinL = [1.45, 0, 0]), (pose.shinR = [1.45, 0, 0]);
        return;
      }
      case 'fisher': {
        if (night) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        a.pos.y = a.spot.level + 0.54 - 0.95 * a.size; // on the stool
        humanFish(pose, t, a.seed);
        return;
      }
      case 'woodcutter':
        if (night) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        if ((t + a.seed) % 40 < 8) humanIdle(pose, t, a.seed); else humanChop(pose, t + a.seed);
        return;
      case 'vendor':
        if (night) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        if ((t + a.seed) % 14 < 6) humanTalk(pose, t, a.seed); else humanIdle(pose, t, a.seed);
        return;
      case 'sitter':
        a.pos.y = this.world.groundAt(a.pos.x, a.pos.z) - 0.5 * a.size;
        humanSit(pose, t, a.seed);
        return;
      case 'gossip':
        if (night) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        this.setGround(a);
        if ((t * 0.3 + a.seed) % 2 < 1) humanTalk(pose, t, a.seed); else humanIdle(pose, t, a.seed);
        return;
      case 'kid': {
        if (night) { a.hidden.add('*'); return; }
        a.hidden.delete('*');
        const runFor = (t + a.seed) % 12;
        if (runFor < 9) {
          a.angle += (dt * 2.6 * a.dir) / a.radius;
          const x = a.center[0] + Math.cos(a.angle) * a.radius, y = a.center[1] + Math.sin(a.angle) * a.radius;
          const dx = x - a.pos.x, dz = -y - a.pos.z;
          a.pos.x = x; a.pos.z = -y;
          if (dx || dz) a.yaw = Math.atan2(dx, dz);
          a.phase += dt * 9;
          this.setGround(a, Math.abs(Math.sin(a.phase)) * 0.06);
          humanWalk(pose, a.phase, 1, true);
        } else if (a.thrower) {
          this.setGround(a);
          kidThrow(pose, t, a.seed);
          const c = ((t + a.seed) % 2) / 2;
          if (c < 0.55) a.hidden.delete('snowball'); else a.hidden.add('snowball');
        } else {
          this.setGround(a);
          humanIdle(pose, t, a.seed);
          pose.armL = [-2.6, 0, 0.3 + Math.sin(t * 8) * 0.2]; // waving
        }
        if (runFor < 9) a.hidden.add('snowball');
        return;
      }
      case 'driver':
        // Seated on the bench, reins held out in front
        humanSit(pose, t, a.seed);
        pose.armL = [-1.05, 0, 0.12]; pose.armR = [-1.05, 0, -0.12];
        pose.foreL = [-0.55 + Math.sin(t * 2 + a.seed) * 0.05, 0, 0]; pose.foreR = [-0.55, 0, 0];
        return;
      default:
        humanIdle(pose, t, a.seed);
    }
  }

  updateAnimal(a, dt, t, camX, camZ, camDist) {
    const pose = a.pose;
    const kind = a.kind;
    const quad = kind !== 'chicken' && kind !== 'rabbit';

    if (kind === 'dog' && a.owner) {
      const o = a.owner;
      a.hidden = o.hidden.has('*') ? new Set(['*']) : new Set();
      if (o.hidden.has('*')) return;
      const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
      const tx = o.pos.x - fx * 1.4 + fz * 0.9, tz = o.pos.z - fz * 1.4 - fx * 0.9;
      const dx = tx - a.pos.x, dz = tz - a.pos.z, d = Math.hypot(dx, dz);
      if (d > 30) { a.pos.x = tx; a.pos.z = tz; }
      const sp = d > 0.4 ? Math.min(d * 2.5, 5) : 0;
      if (sp > 0.1) {
        a.pos.x += (dx / d) * sp * dt; a.pos.z += (dz / d) * sp * dt;
        a.yaw = turnToward(a.yaw, Math.atan2(dx, dz), dt * 8);
        a.phase += dt * sp * 5;
        quadWalk(pose, a.phase, 1, sp > 2.5);
        pose.tail = [-0.9, Math.sin(t * 14) * 0.5, 0];
      } else {
        quadIdle(pose, t, a.seed, false);
        pose.tail = [-0.9, Math.sin(t * 10) * 0.4, 0];
      }
      this.setGround(a);
      return;
    }

    if (kind === 'horse' && a.hitched) {
      // Positioned by its carriage; walks while the carriage rolls.
      if (a.walking) quadWalk(pose, a.walkPhase, 1, false);
      else quadIdle(pose, t, a.seed, false);
      pose.tail = [0.1, Math.sin(t * 1.7 + a.seed) * 0.3, 0];
      return;
    }
    if (kind === 'horse' && !a.anchor) {
      this.setGround(a);
      quadIdle(pose, t, a.seed, (t + a.seed) % 30 < 12);
      pose.tail = [0.2, Math.sin(t * 1.5 + a.seed) * 0.35, 0];
      return;
    }

    // Wanderers: deer, elk, goats, foxes, rabbits, chickens
    const skittish = { deer: 22, elk: 18, fox: 20, rabbit: 9, chicken: 2.5, goat: 3, horse: 4 }[kind];
    const runSpeed = { deer: 8, elk: 7, fox: 6, rabbit: 5, chicken: 2.5, goat: 2.5, horse: 5 }[kind];
    const walkSpeed = { deer: 1.1, elk: 1.0, fox: 1.8, rabbit: 1.6, chicken: 0.6, goat: 0.7, horse: 0.9 }[kind];
    if (camDist < skittish && a.state !== 'flee') {
      a.state = 'flee';
      a.timer = kind === 'chicken' || kind === 'goat' ? 1.2 : 3 + this.rand();
      const away = Math.atan2(a.pos.x - camX, a.pos.z - camZ) + (this.rand() - 0.5) * 0.6;
      a.target = [a.pos.x + Math.sin(away) * 40, a.pos.z + Math.cos(away) * 40];
    }
    a.timer -= dt;
    let moving = false, speed = 0;
    if (a.state === 'flee' || a.state === 'move') {
      speed = a.state === 'flee' ? runSpeed : walkSpeed;
      const dx = a.target[0] - a.pos.x, dz = a.target[1] - a.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.5 || a.timer <= 0) {
        if (a.state === 'flee' && kind !== 'chicken' && kind !== 'goat') { a.anchor = [a.pos.x, -a.pos.z]; }
        a.state = 'graze';
        a.timer = 3 + this.rand() * 10;
      } else {
        let step = speed * dt;
        // Rabbits hop: move only during the hop phase.
        if (kind === 'rabbit') { a.phase += dt * (a.state === 'flee' ? 10 : 6); step *= Math.max(0, Math.sin(a.phase)) * 2; }
        const nx = a.pos.x + (dx / d) * step, nz = a.pos.z + (dz / d) * step;
        const p = { x: nx, z: nz };
        const hit = this.collision.resolve(p, kind === 'elk' || kind === 'deer' ? 0.6 : 0.25);
        const ly = -p.z;
        if (!this.world.insideBoundary(p.x, ly) || this.world.boundaryDistance(p.x, ly).d < 4) {
          a.state = 'graze'; a.timer = 2;
        } else {
          a.pos.x = p.x; a.pos.z = p.z;
          if (hit && a.state === 'move') a.timer = Math.min(a.timer, 0.5);
        }
        a.yaw = turnToward(a.yaw, Math.atan2(dx, dz), dt * 6);
        moving = true;
      }
    } else if (a.timer <= 0) {
      // Pick a new nearby spot to wander to
      const ang = this.rand() * Math.PI * 2, rad = this.rand() * a.radius;
      a.target = [a.anchor[0] + Math.cos(ang) * rad, -(a.anchor[1] + Math.sin(ang) * rad)];
      a.state = 'move';
      a.timer = 12;
    }

    this.setGround(a);
    if (kind === 'chicken') {
      if (moving) {
        a.phase += dt * 14;
        pose.legL = [Math.sin(a.phase) * 0.6, 0, 0]; pose.legR = [-Math.sin(a.phase) * 0.6, 0, 0];
        pose.body = [0, 0, 0]; pose.head = [Math.sin(a.phase * 0.5) * 0.2, 0, 0];
      } else {
        const peck = Math.sin(t * 5 + a.seed) > 0.6;
        pose.body = [peck ? 0.5 : 0, 0, 0];
        pose.head = [peck ? 0.9 : Math.sin(t + a.seed) * 0.2, Math.sin(t * 0.7 + a.seed) * 0.6, 0];
        pose.legL = [peck ? -0.5 : 0, 0, 0]; pose.legR = [peck ? -0.5 : 0, 0, 0];
      }
      return;
    }
    if (kind === 'rabbit') {
      const hop = moving ? Math.max(0, Math.sin(a.phase)) : 0;
      a.pos.y += hop * 0.18;
      pose.body = [moving ? -Math.sin(a.phase) * 0.3 : 0, 0, 0];
      pose.legB = [moving ? -Math.sin(a.phase) * 0.8 : 0, 0, 0];
      pose.earL = [-0.2, 0, 0.15 + Math.sin(t * 2 + a.seed) * 0.1]; pose.earR = [-0.2, 0, -0.15];
      pose.head = [moving ? 0 : Math.sin(t * 3 + a.seed) * 0.1 + 0.2, 0, 0];
      return;
    }
    if (quad) {
      if (moving) {
        a.phase += dt * speed * (kind === 'fox' ? 4 : 2.4) / (a.size || 1);
        quadWalk(pose, a.phase, 1, a.state === 'flee');
      } else {
        const grazing = a.state === 'graze' && camDist > skittish * 1.6 && (t * 0.1 + a.seed) % 1 < 0.7;
        quadIdle(pose, t, a.seed, grazing && kind !== 'fox');
        if (!grazing && camDist < skittish * 1.6) {
          // Alert: look at the player
          const look = Math.atan2(camX - a.pos.x, camZ - a.pos.z) - a.yaw;
          pose.neck = [0.15, 0, 0];
          pose.head = [-0.15, THREE.MathUtils.clamp(wrapAngle(look), -1.2, 1.2), 0];
        }
      }
    }
  }

  /** Someone else standing about within 3.5 m, to talk with. */
  nearestLinger(a) {
    let best = null, bd = 3.5;
    for (const o of this.visibleHumans || []) {
      if (o === a || (o.state !== 'linger' && o.behavior !== 'gossip')) continue;
      const d = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  // -------------------------------------------------------------- reacting to the player
  /**
   * Walkers who see you ahead on their path drift to the far side of it and
   * slow down as they pass. Returns a pace factor (0..1) for this frame.
   */
  giveWay(a, dt, camX, camZ) {
    const dx = a.dirX ?? 0, dy = a.dirY ?? 1;
    const rx = camX - a.pos.x, ry = -camZ + a.pos.z; // player relative, layout coords
    const along = rx * dx + ry * dy, side = -rx * dy + ry * dx;
    const d = Math.hypot(rx, ry);
    let want = 0;
    if (along > -0.6 && along < 4 && Math.abs(side) < 1.5) want = (side >= 0 ? -1 : 1) * (1.6 - Math.abs(side) * 0.5);
    // Other walkers coming the other way: both keep to their own right.
    else for (const o of this.walkersNear || []) {
      if (o === a) continue;
      const ox = o.pos.x - a.pos.x, oy = -o.pos.z + a.pos.z;
      const oa = ox * dx + oy * dy, os = -ox * dy + oy * dx;
      if (oa > 0 && oa < 3.5 && Math.abs(os) < 1.1) { want = os >= 0 ? -0.9 : 0.9; break; }
    }
    a.dodge = (a.dodge || 0) + (want - (a.dodge || 0)) * Math.min(1, dt * 2.2);
    const pace = d < 1.1 && along > 0 ? 0.25 : d < 2 && along > 0 ? 0.6 : 1;
    a.pace = (a.pace ?? 1) + (pace - (a.pace ?? 1)) * Math.min(1, dt * 4);
    // Remember the path direction for next frame.
    if (a.path) { const q = this.pointOnPath(a, a.pathT), k = a.dir || 1; a.dirX = q[2] * k; a.dirY = q[3] * k; }
    return a.pace;
  }

  /**
   * People near you look at you: the head turns first, and people standing
   * about turn to face you if you come close.
   */
  notice(a, dt, camX, camZ, d) {
    if (a.listening > 0 || a.behavior === 'driver') return;
    const want = Math.atan2(camX - a.pos.x, camZ - a.pos.z);
    const look = wrapAngle(want - a.yaw);
    const seen = d < (a.behavior === 'guard' ? 9 : 6) && Math.abs(look) < 2.1;
    const was = a.lookAmt || 0;
    a.lookAmt = was + ((seen ? 1 : 0) - was) * Math.min(1, dt * 3);
    if (was < 0.5 && a.lookAmt >= 0.5 && this.time - (a.nodAt ?? -99) > 60) { a.nodAt = this.time; this.onNotice?.(a, d); }
    if (a.lookAmt < 0.02) return;
    const standing = a.state !== 'walk' && ['walker', 'guard', 'vendor', 'gossip', 'woodcutter'].includes(a.behavior);
    if (standing && d < 2.6) a.yaw = turnToward(a.yaw, want, dt * 1.6);
    const h = a.pose.head || [0, 0, 0];
    const yawLook = THREE.MathUtils.clamp(wrapAngle(want - a.yaw), -1.15, 1.15);
    a.pose.head = [h[0] * (1 - a.lookAmt), h[1] * (1 - a.lookAmt) + yawLook * a.lookAmt, h[2]];
  }

  /** Push the player's circle (p, radius r) out of nearby people and animals. Returns what it hit. */
  pushOut(p, r) {
    let hit = null;
    const c = { x: 0, z: 0, r: 0 };
    for (const a of this.near || []) {
      if (a.hidden.has('*')) continue;
      if (a.kind === 'human') {
        c.x = a.pos.x; c.z = a.pos.z; c.r = 0.32 * a.size;
        if (resolveCircle(c, p, r)) hit = a;
        continue;
      }
      const [off, rad] = BODY[a.kind];
      const s = a.size || 1, fx = Math.sin(a.yaw) * off * s, fz = Math.cos(a.yaw) * off * s;
      for (const k of [1, -1]) {
        c.x = a.pos.x + fx * k; c.z = a.pos.z + fz * k; c.r = rad * s;
        if (resolveCircle(c, p, r)) hit = a;
      }
    }
    return hit;
  }

  /** A short line from someone you walked into; they turn to look at you. */
  bump(a) {
    const r = this.rand;
    a.listening = 2.5;
    const pool = a.role === 'knight' || a.role === 'archer' ? BUMP_LINES_GUARD : a.role === 'kid' ? BUMP_LINES_KID : BUMP_LINES;
    return pick(pool, r);
  }

  // -------------------------------------------------------------- interaction
  /** Closest villager in front of the camera, within reach. */
  talkTarget(cam, dir) {
    let best = null, bestScore = Infinity;
    for (const a of this.visibleHumans || []) {
      const dx = a.pos.x - cam.x, dz = a.pos.z - cam.z, d = Math.hypot(dx, dz);
      if (d > 4.5 || d < 0.1) continue;
      const dot = (dx * dir.x + dz * dir.z) / d;
      if (dot < 0.8) continue;
      const score = d * (2 - dot);
      if (score < bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  greet(a) {
    const r = this.rand;
    const pool = (LINES[a.role] && r() < 0.6 ? LINES[a.role] : LINES.any);
    a.listening = 6;
    return pick(pool, r).replace('{street}', a.street || 'the lane');
  }

  roleLabel(a) {
    if (a.behavior === 'boater') return a.role === 'fisher' ? 'River fisher' : a.role === 'boatman' ? 'Boatman' : 'Passenger';
    if (a.spot?.kind === 'river') return 'River fisher';
    if (a.spot?.kind === 'fountain') return 'Fisher at the fountain';
    if (a.behavior === 'hiker') return 'Walker on the River Walk';
    return { shoveller: 'Neighbour', sweeper: 'Shopkeeper', woodcutter: 'Woodcutter', vendor: 'Merchant', sitter: 'Villager', kid: 'Child', villager: 'Villager', knight: 'Knight of the Watch', archer: 'Archer of the Watch', fisher: 'Ice fisher', driver: 'Carter', magician: 'Wandering magician' }[a.role] || 'Villager';
  }

  firesNear(x, z, r) {
    return this.village.fires.filter((f) => Math.hypot(f.x - x, f.z - z) < r);
  }
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnToward(cur, want, maxStep) {
  const d = wrapAngle(want - cur);
  return cur + THREE.MathUtils.clamp(d, -maxStep, maxStep);
}
