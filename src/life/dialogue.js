// Short conversations with villagers. Each greeting opens a few topics to ask
// about; the answers draw on the moment (time of day, weather, the street, the
// real businesses nearby and whether they are open) and on whether you have
// talked before. Pure functions, so they can be tested without a scene.

export const TOPICS = [
  { id: 'chat', label: 'How are things?' },
  { id: 'around', label: "What's around here?" },
  { id: 'work', label: 'What keeps you busy?' },
  { id: 'bye', label: 'Farewell.' },
];

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];

export function partOfDay(hour) {
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

const CARD = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Compass word for a direction (dx east, dy north). */
export function compass(dx, dy) {
  const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
  return CARD[Math.round(((deg + 360) % 360) / 45) % 8];
}

function howFar(d) {
  if (d < 90) return 'just over there';
  if (d < 220) return 'a short walk';
  if (d < 500) return 'a fair walk';
  return 'a good long walk';
}

/** First thing said when you greet someone. */
export function opening(npc, ctx) {
  const r = rng(npc.seed * 31 + (npc.met || 0));
  const part = partOfDay(ctx.hour);
  if (npc.met > 0) {
    return pick([
      'Back again? What is it, friend?', 'You again. Good. What can I do for you?',
      'Still wandering about? Ask away.', `Twice in one ${part === 'night' ? 'night' : 'day'}. People will talk.`,
    ], r);
  }
  if (ctx.yule && npc.role !== 'magician' && r() < 0.45) return pick(YULE_HELLO[npc.role === 'kid' ? 'kid' : 'any'], r);
  if (npc.role === 'kid') return pick(['Hi! Are you new? You talk funny.', 'Do you want to see how far I can throw?', 'I am not supposed to talk to strangers. But hello.'], r);
  if (npc.role === 'knight' || npc.role === 'archer') return pick(['Halt. Ah, a traveller. Speak, then.', 'Keep to the lanes after dark. What do you need?', `${part === 'night' ? 'Late to be out' : 'Quiet watch so far'}. Something on your mind?`], r);
  if (npc.role === 'magician') return pick(['Ah. You followed the lights. Most folk walk the other way.', 'Stand a little to the left, friend. Sparks do not look where they are going.', 'You can see me? Good. Some days I am not certain of it myself.'], r);
  if (ctx.shop) return pick([`Welcome to ${ctx.shop.title}. Take your time.`, `Come in out of the cold. This is ${ctx.shop.title}.`, 'Welcome, welcome. Looking for anything in particular?'], r);
  const hello = { morning: ['Morning.', 'Good morning to you.', 'Up early, are we?'], afternoon: ['Afternoon.', 'Good day.', 'Hail, traveller.'], evening: ['Evening.', 'Good evening, friend.', 'Getting dark already.'], night: ['Out late, are you?', 'Evening. Or morning, nearly.', "Can't sleep either?"] }[part];
  return `${pick(hello, r)} ${pick(['What can I do for you?', 'Need something?', 'You look like you have a question.', 'Cold one, isn\'t it?'], r)}`;
}

// Said only in Yule week, while the decorations are up.
const YULE_HELLO = {
  any: ['Glad Yule to you, friend!', 'A good Yule! Have you been to the fire yet?', 'Glad Yule! Warm hands and a full table to you.'],
  kid: ['Glad Yule! Did you see the straw goat? It is HUGE.', 'Glad Yule! I am allowed to stay up for the bonfire.'],
};
const YULE_NEWS = [
  'We lit the Yule fire near the fountain. It burns until the week is out.',
  'Every door on {street} has its wreath up. Ours is the straightest.',
  'The candles on the steps are for anyone still out on the road.',
  'Somebody has to guard the straw goat. The young ones have ideas about it.',
];

function weatherWords(w = {}) {
  if ((w.snow || 0) > 0.6) return ['Snow is coming down hard. Mind the drifts on the side lanes.', 'Look at it come down. We will be digging out the doors by morning.'];
  if ((w.fog || 0) > 0.5) return ['Thick mist today. You can lose your own feet in it.', 'Fog like this, I stay near the lamps.'];
  if ((w.windSpeed || 0) > 7) return ['That wind cuts right through the furs.', 'Wind off the river again. Keep your hood up.'];
  if ((w.clouds || 0) < 0.3) return ['Clear and bitter. The kind of cold that makes your teeth ache.', 'Bright out. The snow nearly blinds you at midday.'];
  return ['Grey and cold, same as yesterday.', 'Light snow, nothing to worry about.'];
}

const WORK = {
  villager: ['Keeping the house warm and the larder full. That is work enough in winter.', 'I mend nets and boots for half the street.', 'Visiting, mostly. Someone has to keep track of the news.'],
  woodcutter: ['Splitting wood, as you can see. A house burns a cord a month in this cold.', 'Every log on {street} came off this block.'],
  vendor: ['Trading at the market. Furs, roots, whatever the wagons bring.', 'Selling, haggling, freezing. Mostly freezing.'],
  sitter: ['Keeping this fire company. It does not talk back.', 'Resting my old bones. I did my share of shovelling years ago.'],
  knight: ['Walking the Watch. Someone has to keep the lanes safe.', 'Patrol, from {street} to the river and back.'],
  archer: ['Watching the tree line. Wolves come close in deep winter.', 'I keep my eye on the far fields and my bow strung.'],
  fountain: ['Fishing the fountain pond. It never freezes, so the trout gather here.', 'Watching my line and the statues. Neither has moved all morning.'],
  fisher: ['Fishing the ice. Perch, mostly, if they are biting.', 'Sitting over a hole in the ice, waiting. It is more fun than it sounds.'],
  kid: ['Snowballs! And hiding from chores.', 'I am the fastest runner on {street}. Want to race?'],
  driver: ['Hauling goods from one end of Riverwood to the other.', 'Driving the cart. The horses know the way better than I do.'],
  shoveller: ['Clearing the path before it freezes over. Again.', 'Digging out. It never ends in winter.'],
  sweeper: ['Sweeping the step so customers do not slip on the way in.', 'Opening up. Or closing. The broom does not care which.'],
  magician: ['Teaching light to dance. It is a slow pupil, but it never complains of the cold.', 'I walk until a lane feels too quiet, and then I mend that.', 'A little fire, a little frost, a star now and then. Watch, once we are done talking.'],
  keeper: ['Running this place, morning till close.', 'Minding the shop. Ask if you need anything.'],
};

/** Reply to a topic. */
export function reply(npc, topic, ctx) {
  const r = rng(npc.seed * 97 + (npc.met || 0) * 13 + topic.length);
  const fill = (s) => s.replace(/\{street\}/g, npc.street || 'the lane');
  if (topic === 'bye') return pick(['Safe travels.', 'Keep warm.', 'Mind the ice.', 'Go well, friend.'], r);
  if (topic === 'chat') {
    const part = partOfDay(ctx.hour);
    const time = {
      morning: ['Busy morning. Everyone is out before the next snow.', 'The bakers have been up since before dawn.'],
      afternoon: ['Quiet this time of day. Folk are at work or by their fires.', 'Market is busiest about now.'],
      evening: ['Lamps are lit. The tavern will be full soon.', 'People are heading home for supper.'],
      night: ['Most folk are abed. Just the Watch and the owls now.', 'The tavern keeps late hours. Everything else is shut.'],
    }[part];
    let s = `${pick(weatherWords(ctx.weather), r)} ${pick(ctx.yule && r() < 0.6 ? YULE_NEWS : time, r)}`;
    if (ctx.shop && ctx.shop.closesSoon) s += ' We close soon, mind.';
    return fill(s);
  }
  if (topic === 'around') {
    const places = (ctx.places || []).filter((p) => p.dist > 15).slice(0, 2);
    if (!places.length) return fill(`Just houses along {street} this way, and the Watch keeps an eye on them all.`);
    return places.map((p, i) => {
      const where = `${howFar(p.dist)} ${p.dist < 90 ? '' : `to the ${compass(p.dx, p.dy)}`}`.trim();
      const state = p.open ? pick(['and it is open now', 'open at this hour', 'they will serve you now'], r) : `but it is shut until ${p.opens}`;
      return `${i ? 'And ' : ''}${p.name} is ${where}, ${state}.`;
    }).join(' ');
  }
  const pool = ctx.shop ? WORK.keeper : WORK[npc.role] || WORK.villager;
  let s = pick(pool, r);
  if (ctx.shop && ctx.shop.hours) s += ` We are open ${ctx.shop.hours}.`;
  return fill(s);
}
