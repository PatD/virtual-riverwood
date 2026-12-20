// Real business listings (from OpenStreetMap) mapped to what a Nordic
// village might keep behind the same door. Pure data and lookups, so it can
// be unit-tested without a renderer.

/**
 * Interior themes. `label` is what the trade becomes in the village, used as
 * the subtitle under the business's real name.
 */
export const THEMES = {
  home: { label: 'Home' },
  market: { label: 'Market hall: bread, cheese, smoked fish and roots' },
  tavern: { label: 'Mead hall and kitchen' },
  bakery: { label: 'Bakehouse' },
  sweets: { label: 'Snow-cone and sweets counter' },
  apothecary: { label: 'Apothecary' },
  healer: { label: "Healer's house" },
  vet: { label: 'Animal healer' },
  bath: { label: 'Bathhouse and barber' },
  wash: { label: 'Washhouse' },
  store: { label: 'Trading post' },
  counting: { label: 'Counting house' },
  post: { label: 'Messenger post' },
  dance: { label: 'Dance hall' },
  nursery: { label: 'Nursery' },
  weaver: { label: "Weaver's workshop" },
  hall: { label: 'Great hall and schoolroom' },
};

const BY_AMENITY = {
  supermarket: 'market', restaurant: 'tavern', fast_food: 'tavern', cafe: 'tavern', ice_cream: 'sweets',
  pharmacy: 'apothecary', clinic: 'healer', doctors: 'healer', dentist: 'healer', veterinary: 'vet',
  fuel: 'store', atm: 'counting', bank: 'counting', post_depot: 'post', post_office: 'post',
  kindergarten: 'nursery', school: 'hall', sauna: 'bath', dance: 'dance',
};

// Keywords in a business name, checked in order. More specific words first.
const BY_NAME = [
  [/food lion|grocer|market/i, 'market'],
  [/bagel|bakery|bread|donut/i, 'bakery'],
  [/snoball|sno-?ball|ice cream|creamery|sweet/i, 'sweets'],
  [/coffee|caf[eé]|subway|pizza|domino|grill|wok|kitchen|taco|costeñ|restaurant/i, 'tavern'],
  [/drug|pharm/i, 'apothecary'],
  [/veterinar|animal|pet/i, 'vet'],
  [/dent|medic|pediatric|clinic|health/i, 'healer'],
  [/hair|nail|spa|massage|salon|barber/i, 'bath'],
  [/dry clean|laundr/i, 'wash'],
  [/credit union|bank|western union|money/i, 'counting'],
  [/postal|post|ship/i, 'post'],
  [/dance|pointe|ballet/i, 'dance'],
  [/child care|daycare|kids|preschool/i, 'nursery'],
  [/embroider|sew|tailor|stitch/i, 'weaver'],
  [/hugo|convenience|mart|store|shop/i, 'store'],
];

/** Interior theme for a business listing ({ name, amenity, leisure }). */
export function themeFor(poi) {
  const name = poi.name || '';
  for (const [re, theme] of BY_NAME) if (re.test(name)) return theme;
  return BY_AMENITY[poi.amenity] || BY_AMENITY[poi.leisure] || 'store';
}

/**
 * Named businesses inside (or within `margin` metres of) a building's oriented
 * footprint `{ c: [x, y], w, d, a }`. Sorted along the building's long side so
 * a strip of shops reads left to right as you walk in.
 */
export function businessesIn(building, pois, margin = 4) {
  const { c, w, d, a } = building;
  const ca = Math.cos(a), sa = Math.sin(a);
  const found = [];
  for (const p of pois) {
    if (!p.name) continue;
    const vx = p.p[0] - c[0], vy = p.p[1] - c[1];
    const lx = vx * ca + vy * sa;
    const lz = vx * sa - vy * ca;
    if (Math.abs(lx) <= w / 2 + margin && Math.abs(lz) <= d / 2 + margin) found.push({ ...p, along: w >= d ? lx : lz });
  }
  return found.sort((p, q) => p.along - q.along);
}

/** Everything the interior builder needs to know about one building. */
export function describeBuilding(home, pois, schools = []) {
  const b = home.building;
  const shops = businessesIn(b, pois);
  if (shops.length) {
    const sections = shops.slice(0, 6).map((p) => ({ theme: themeFor(p), name: p.name }));
    // Name a row of shops after its anchor: the grocery if there is one.
    const anchor = shops.find((p) => themeFor(p) === 'market') || shops[0];
    const title = shops.length === 1 ? anchor.name : `${anchor.name} and ${shops.length - 1} more`;
    return { title, subtitle: shops.length === 1 ? THEMES[sections[0].theme].label : 'Row of shops', sections };
  }
  const school = schools.find((s) => s.contains(b.c[0], b.c[1]));
  if (school || b.building === 'school') {
    return { title: school?.name || 'The great hall', subtitle: THEMES.hall.label, sections: [{ theme: 'hall', name: school?.name || 'Great hall' }] };
  }
  return null;
}
