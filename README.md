# Virtual Riverwood

[![Netlify Status](https://api.netlify.com/api/v1/badges/fb651c5b-bb3c-48ae-ae1b-57b15602ef80/deploy-status)](https://app.netlify.com/projects/riverwoodskyrim/deploys)

**Play it: [riverwoodskyrim.netlify.app](https://riverwoodskyrim.netlify.app)**

A first-person winter walk through the Riverwood neighbourhood in Clayton, North Carolina, reimagined as a snowbound Nordic frontier village. Every street, footpath, pond and house sits where it really is. The houses become timber-and-stone longhouses with steep, snow-laden roofs. Villagers go about their day, deer and elk graze on the commons, and a wall of mist marks the edge of the world.

It's a static site (Vite + Three.js) with no server and no third-party art: textures, models and sound are all generated in code. It deploys as-is to Netlify's free tier.

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Walk |
| Shift | Run |
| Space | Jump |
| Mouse | Look around |
| E | Greet the villager you're facing, climb aboard a carriage or ferry, read a carved marker, or go through the door you're facing |
| M | Map (click a waystone, or press 1 to 8, to travel) |
| J | Your journal |
| P | Photo mode (click to take the picture, scroll to zoom) |
| T | Pass an hour |
| V | Mute / unmute sound (also the speaker button, top right; remembered between visits) |
| R | Turn into a raven and fly (look where you want to go, Space/C to climb or sink, Shift to fly fast); R again glides you down to open ground |
| Esc | Close the map, or pause |
| DRAGON | Typed in capitals: call the frost dragon down beside you |

A frost dragon sometimes wheels over the village, at most three times in any hour of play. Stand still for a few minutes while it is overhead and it comes down near you to roar and breathe a plume of frost; walk up to it and it takes off again. There is no fighting it.

One magician wanders the village, and only one. He walks the lanes for a few minutes, stopping to throw sparks, spin a whirl of light or send a star up over the rooftops, then vanishes and turns up on another street some minutes later. The star can be seen from a few streets away, if you want to find him. His spells are a small particle simulation with gravity, drag, wind and bouncing (`src/life/magician.js`), drawn in a single call.

On phones and tablets, the left thumb is a joystick (push it to the rim to run) and dragging anywhere on the right looks around. Buttons for Jump and Map sit at the bottom right, and a Use button appears with what it will do (Greet, Enter, Travel, Leave). The menu button at the top left pauses, and leads to the settings, the journal and photo mode. Phones get a lighter renderer: no shadows, a lower pixel ratio and a shorter draw distance.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve dist/
npm test           # unit tests (Vitest)
npm run e2e        # a robot plays the built village (run `npm run build` first)
```

GitHub Actions runs the tests, a production build and the robot's play-through on every push and pull request. The robot (`test/e2e/play.mjs`) opens the built site in Chromium and walks, flies, enters a shop, checks the journal, takes a photo and changes a setting, then walks, travels and rides on a phone-sized screen. If it gets stuck, the run keeps a screenshot. Locally it needs `npx playwright install chromium` once.

## Deploy to Netlify

`netlify.toml` already sets the build command (`npm run build`) and publish folder (`dist`). Connect the repo in Netlify, or drag `dist/` onto the Netlify dashboard. The baked map data in `public/data/` is committed, so the build doesn't need network access.

## Getting around

Eight carved waystones stand at street corners, chosen from the real intersections so they're spread evenly across the village. Walk up to one and press E, or press M anywhere, to open the map. Click a stone, or press its number, and a snow-blind whiteout carries you there.

The minimap in the bottom-right corner turns with you, so the way you're facing is always up. North rides around its rim, and waystones beyond its edge are pinned to the rim in their direction.

## Settings, journal and photographs

**Settings** (from the title or pause screen) has mouse or thumb speed, field of view, volume, head bob, and the picture: "Best looking" is the full picture, while "Balanced" and "Faster" give up sharpness and distance for smoothness. Choices are kept in the browser (`src/settings.js`).

**The journal** (`src/journal.js`, J) fills itself in: streets walked, shops visited, birds spotted, sights seen, stories read, rides taken and your fastest raven ring flight. It lives in the browser too, so it is there next time on the same device and nowhere else.

**Photo mode** (`src/photo.js`, P) clears the screen and lets you walk, frame and zoom, then prints the picture as a postcard to save, with the street's name on it.

## Rides and the raven's rings

Carriages stop for anyone who walks up to them. Press E to climb up, say where to, and the driver takes you there by the real streets; E again steps down. At each jetty on the Neuse a ferryman waits to row you to the other one (`src/life/rides.js`).

In raven form a gold ring hangs over the fountain. Fly through it and a course of rings lights up round the village, against the clock (`src/rings.js`).

## Tracks in the snow

Boots, hooves, paws, wheels and runners all leave marks (`src/world/tracks.js`), which fill in again over a few minutes, faster when it snows hard. The last 4,000 are remembered and drawn in one call.

## Yule

From December 20th to 26th, Clayton time, the village decorates: wreaths and candles at the doors, garlands on the lantern posts, and a bonfire, a spruce and a straw goat beside the fountain (`src/world/yule.js`). It is on by itself that week, can be put away in the settings, and is gone the rest of the year (`src/season.js`).

## Carved markers

Eight roofed boards tell short true stories of the Neuse, Clayton and Riverwood at the places they belong to. The texts are in `src/world/stories.js`.

## The fountain plaza

A walk begins on the paved ring round the fountain in the Athletic Club Boulevard roundabout (`src/world/plaza.js`), laid out from the satellite view of the real one: a round pond about half the island across, grass, a ring walk near the kerb and a wider paved landing on the north side. Where the real fountain has five jets, five stone statues stand on plinths in the water (a knight, a maiden with a ewer, an archer, a howling wolf and an old fisher with his catch), each arcing a jet back toward the middle, where a fisherman lifts a great fish over a two-tier fountain. The moving water keeps the pond from freezing, so people fish from stools on the bank. Wooden benches face the water. The island is graded level in `WorldData.levelPlaza()`, and the statues are posed villager and animal figures frozen into stone (`posedGeometry` in `src/life/rig.js`).

## Going indoors

Every house, hall and shop can be entered: face the door and press E (or tap Enter). Rooms are sized from the real footprint and furnished for whoever is inside. Houses get a hearth, beds, a table and the household. Buildings with businesses use the real OpenStreetMap listings to guess what a Nordic village would keep there: Food Lion becomes a market hall, Subway and Las Costeñas mead halls, Realo Discount Drugs an apothecary, the dentist and pediatrician healers' houses, the nail and hair salons a bathhouse, the credit union a counting house, and so on. Every real business inside the walls has a front door of its own with a hanging sign carrying its real name and an emblem of its trade, so a strip like the Food Lion plaza has a row of doors along its front, one per shop, in the order they stand. Doors go on the side of the street in the business's address, even when a back lane or car park runs closer (`frontagePoint` in `src/world/shops.js`). A business with no mapped building (the credit union, for one) gets a small shop built where the listing is, facing the street (`src/world/shops.js`, signs in `src/world/signs.js`). The schools are great halls. The trade mapping lives in `src/world/businesses.js`.

## The entrance sign

Where Athletic Club Boulevard meets Pritchard Road, a carved timber board reading RIVERWOOD hangs between two posts on the median, under a small shingled roof on a dry-stone footing (`src/world/entrance.js`). It is carved on both faces and has lanterns that light at dusk. Its spot is worked out from the two mapped carriageways, and its lettering shares the street signs' carved wood texture.

## Cobbled streets

Every street is laid by hand, so to speak (`src/world/cobbles.js`). Stones are packed biggest-first, middling ones fill the gaps and small chips wedge into what is left, then each stone is grown out to meet its neighbours, so there are no rows and no two stones match. Each gets its own rock colour and its own amount of dirt: some scrubbed clean, some caked in mud, moss or soot, with broad unswept patches and snow lodged in the joints. Footpaths and garden paths use bigger, looser stones with bare earth between them. No street runs quite true: each drifts a few per cent from side to side and each edge wanders on its own (`WOBBLE` in `cobbles.js`), easing back to the mapped line at junctions. Houses are built 5% smaller than their real footprints so neighbours have a little more room between them.

## People and ice fishing

Villagers and animals are built from rounded, smooth-shaded parts: horses, deer, elk, dogs, goats and foxes have barrel bodies, tapered necks and muzzles, and legs that swell into the shoulder and hip. Knights of the Watch (helm, sword and round shield) and archers (hood, bow and quiver) patrol the streets day and night, and archers stop to draw their bows. Every pond and pool has frozen flat and become an ice-fishing camp: augered holes, stools, buckets and hide windbreaks, with fishers jigging their lines by day.

## Talking and the village day

Press E (or tap Use) next to someone to talk. They greet you by the time of day, and they remember if you've spoken before. Pick a topic with the number keys (or tap it): how things are (they talk about the weather and the hour), what's around (directions to the nearest real businesses, and whether they're open), or what keeps them busy (their trade, or a shopkeeper's opening hours). E or Farewell ends the talk, and so does walking away (`src/life/dialogue.js`). People answer with short wordless voices synthesised on the fly, and some hum or say hello as you pass.

Every business keeps realistic hours (`src/world/hours.js`). The bakery opens at 6 AM and the tavern stays open until 2 AM. A closed door tells you when it opens. Villagers run errands to open shops by day, and head to the fires or the tavern in the evening. Some come home with an armful of firewood. Neighbours shovel their paths in the morning and mid-afternoon, shopkeepers sweep their steps at opening and closing time, people warm their hands at the fires after dark, and children throw snowballs. Walkers keep to their own side when they pass each other, and people standing about turn to talk to whoever is beside them.

## Bumping into things

People, horses, deer, goats, dogs and carriages are solid, and so are fences, benches, banner poles, hall porch posts and braziers. Walk into someone and they turn and say something about it. Villagers glance at you as you pass, people standing about turn to face you when you come close, and walkers step to the far side of the lane and slow down rather than walk through you. You climb door steps one at a time (anything up to 45 cm), steep banks slow you and cliffs stop you, and movement is swept in short substeps so running can't carry you through a thin rail (`src/world/collision.js`, `src/player.js`).

## Horses and carriages

Sixteen horse-drawn carriages work the real streets: covered coaches behind a pair, carts loaded with barrels, logs or sacks, and sleighs on runners (`src/life/carriages.js`). Each has a carter on the bench, keeps to the right of the road, follows it round every bend and pulls up rather than run you down. More horses stand tied outside the shops and in yards, and a few small herds graze loose in the open ground.

## Birds

Cardinals (he is scarlet, she is buff with a red crest), sparrows, blue jays and crows live in the village all winter (`src/life/birds.js`). They sit on roof ridges, fence rails and street signs and feed on open snow in the yards and round the fountain. Walk up to them and they flush together and settle somewhere else nearby; left alone, they look about, peck, hop and move on now and then. Flocks of blackbirds or crows cross the sky by day. Each kind has a soft call that fades with distance, and they go quiet and tuck their heads in at night. All of them share one instanced figure and the villagers' shader, and only flocks close enough to see are moved or drawn.

## Hills

Riverwood's real relief is gentle, so the terrain exaggerates it: real heights are multiplied by 1.76 and up to 5.6 m of rolling hills are added on top. Height lookups follow the exact triangles of the terrain mesh, so posts, steps, roads and people meet the snow. Both numbers are `TERRAIN` in `src/world/data.js`.

## Sky and live weather

The sky is a single shader: drifting, sun-lit clouds whose coverage follows the weather, warm sunrise and sunset bands, a sun halo, and at night twinkling stars, the moon and slow aurora curtains in the northern sky on clear nights.

On load the game asks [Open-Meteo](https://open-meteo.com/) (free, no API key) for the current conditions in Clayton and sets cloud cover, snowfall, wind (which drives drifting snow, chimney smoke and cloud movement) and fog to match. Real rain falls as wet snow, because Riverwood is always in winter. The title screen and the clock show what it found. The last good report is kept in the browser for 3 days, so an offline visit uses recent conditions. With no report, the village keeps its classic light snow.

## Loading

The village is built in the browser on every visit, which takes a few seconds, so the wait is kept short and honest:

- `index.html` asks for the map and a still picture of the village before the code has arrived. The picture stands behind the title until the real view is drawn.
- The cobbles and the carved street signs are painted on spare processor cores (`src/world/painter.js`), pixel for pixel the same as before. A browser that can't do that paints them in the usual way.
- The loading bar (`src/ui/loading.js`) glides through each stage, and remembers how fast the device was for next time.
- "Enter the village" lights up only once the first frames are drawn. The whole village is there by then: nothing is left to appear later, so a raven can take off at once.

## Offline play

The site is a Progressive Web App. After the first online visit, a service worker has cached everything the game needs: code, fonts and the map and terrain. That copy is made once the village is up, so it doesn't slow down the first load. From then on it loads and plays with no connection. In Chrome or Edge you can also install it from the address bar, and it opens full-screen like a desktop app.

### How updates reach visitors

Every merge to `main` makes a new build, stamped with its commit (shown at the foot of the title screen, so you can check what you're looking at). Someone who has visited before starts on their saved copy while the new one downloads; the page then reloads itself if they're still on the title screen. If they're already walking, a "New version ready" button appears instead, since a reload would send them back to the start. Pages left open check hourly and whenever they come back into view, and a walk left for over 30 minutes just reloads. The rules are in `src/updates.js`. Offline play is unaffected: the saved copy is replaced only once the new one has fully downloaded, and unchanged map files aren't downloaded again.

## Map data

`scripts/bake-data.mjs` downloads the neighbourhood from OpenStreetMap (`api.openstreetmap.org`) and elevation from AWS Terrain Tiles, then writes:

- `public/data/riverwood.json`: boundary, streets, building footprints (as oriented boxes), water, parks
- `public/data/height.bin`: a 4 m heightfield (uint16 centimetres)
- `public/data/trees.bin`: every tree, 6 bytes each (position, height, how evergreen), from `scripts/bake-trees.mjs`
- `public/data/land.pack`: the terrain and trees again, squeezed from 1 MB to a third of that. This is what the game downloads. The bake scripts write it at the end (`npm run pack-land` does it alone), and a test checks it matches

The fog wall follows the OSM "Riverwood" neighbourhood outline, extended in the north-east to take in the Food Lion plaza on Pritchard Road and the Riverwood Ranch townhomes (`NE_EDGE` in the bake script), and in the west out past the far bank of the Neuse River, so the river and the Clayton River Walk along its east bank are in play.

### Homes newer than the map

Walton Farms (Gretzky Parkway, Picabo Street, Club Connection Boulevard, Favre Street and Thorpe Street) was built faster than OpenStreetMap could draw it: the streets are mapped but the homes aren't. `scripts/fetch-new-homes.py` fills the gap from the [Overture Maps](https://overturemaps.org/) release on AWS and writes `scripts/new-homes.json`, which the bake merges in:

- **Footprints** around Gretzky Parkway and Picabo Street are Microsoft's building outlines (ODbL).
- **Favre and Thorpe Streets** are too new for any open footprint set. Each home stands at its point in the US DOT's National Address Database, set back from the street and given the typical outline of its neighbours.
- **The apartment blocks** on Club Connection Boulevard are placed one per address.

An OSM building on the same spot always wins, so these retire as the map catches up. The fog wall is moved out in the south to take in Favre Street, Thorpe Street and the pond below them (`SW_EDGE` in the bake script).

```bash
pip install pyarrow shapely
python3 scripts/fetch-new-homes.py        # then npm run bake-data
```

### The Neuse River and the River Walk

The bake chains the OSM centreline of the Neuse into one line and measures each bank from the mapped river-area outline, storing `river.pts` as `[x, y, width to east bank, width to west bank]`. In the game (`src/world/riverpath.js`, `src/world/river.js`) the channel is cut into the terrain, the water surface sits just under the lower bank and never runs uphill, and the water itself is a ribbon whose shader races foam, chop and swirls downstream, breaks white round rocks in the rapids and rims the banks with ice. The river is too fast to wade: you're held at the water's edge, though the two jetties are safe to walk out on. Its roar and the babble over the stones grow as you get near (`audio.js`). Fishers sit on the bank and at the ends of the jetties, rowboats run down with the current or pull upstream, one is anchored with two people fishing, and empty boats are tied up at the jetties (`src/life/boats.js`). Walkers, some with dogs, stroll the River Walk and back, past benches facing the water, waymarks and the footbridges over the side streams.

### Schools

Riverwood Elementary (108 Athletic Club Blvd) and Riverwood Middle (204 Athletic Club Blvd) stand where their OSM grounds are. The Middle School's building is mapped as a multipolygon with courtyards, which the bake now reads. Each school is split into its real blocks (classroom wings, the hall and the link corridors), each turned to its own wall direction (`blocksOf` in `footprints.js`), and built as a hall of its own, one or two storeys from the lidar. The bake checks the outlines against the USGS lidar's building points on the school grounds and adds what the map is missing, such as the elementary's mobile classrooms (`node scripts/bake-buildings.mjs --school-map` writes a picture of the check to `.cache/school-lidar.png`).

A walk starts on the green in the middle of the Athletic Club Boulevard roundabout, the village commons, with a well, a fire ringed by benches and the village banner (`src/world/start.js`).

```bash
NODE_USE_ENV_PROXY=1 npm run bake-data             # streets, terrain, then trees (cached in .cache/)
node scripts/bake-data.mjs --offline               # re-bake the streets and terrain from the cache
npm run bake-trees                                 # trees only (run after bake-data)
```

### Our own copy of the sources

The downloads behind the map are saved in [`sources/`](sources/README.md), with where each came from and what its licence asks, so the map can be rebuilt if a service disappears. The lidar (about 180 MB) is kept apart as `riverwood-lidar.tar`. To rebuild with no network:

```bash
npm run restore-sources -- path/to/riverwood-lidar.tar   # fills .cache/ and checks every file
node scripts/bake-data.mjs --offline && npm run bake-trees && npm run bake-buildings
```

### Trees

Every tree stands where a real one does. Two sources go into `trees.bin`:

- **Where, and how tall:** the 1 m High Resolution Canopy Height Map from WRI and Meta. It is built from Maxar satellite imagery of this area taken between December 2018 and April 2019, and calibrated against NASA's GEDI space lidar. The bake picks out individual crowns as height peaks. The model is smooth, so a wood is often one flat top, and the rest of each canopy patch is filled at a natural trunk spacing using the canopy height at each spot. The result keeps the real wooded buffers between streets, the open fairways and the scattered yard trees.
- **Evergreen or bare:** the USGS 3D Elevation Program lidar for Johnston County (2014), flown in winter with the leaves off. Laser pulses pass through bare hardwoods to the ground but stop in pine needles. The share of last returns caught in the canopy (over about 12 m) says how evergreen each spot is. Pines become snow-laden conifers and hardwoods become leafless winter trees, so the mix of each stand matches the real one.

Trunks are kept off the streets and out of the houses, and the band right at the fog wall stays clear. There are about 19,000 trees, 12,000 of them inside the neighbourhood, which is close to the old procedural forest's budget.

### Building shapes and roofs

Homes are built in their real shape and height (`scripts/bake-buildings.mjs`, `src/world/footprints.js`):

- **Footprints:** each OpenStreetMap outline that isn't a plain rectangle (L-shapes, attached garages, bump-outs) is broken into rectangles, largest first. The main block gets the full house treatment. Each wing gets one storey of the same timber on the same floor level, under its own gable roof kept below the main ridge, so L-shapes read as cross-gables and garages sit under lower roofs. Doors and yard props stay out of the wings, and each wing has its own collision box.
- **Height and storeys:** the USGS 3DEP lidar (Johnston County, 2014) classifies points that hit buildings. The 95th-percentile roof height above the ground gives the storeys: under 7.6 m is one storey, and anything taller is two.
- **Roof form:** the roof points are fitted to a gable, a hip, a gable running across the short side, or a flat roof. Hip-roofed homes get hipped roofs with snow down the hips. Homes whose ridge runs across get turned to match. The plaza's flat commercial roofs are recorded but still built as steep Nordic gables, as is any home whose points fit flat (usually too few or too noisy points).

Long single-storey homes often get dormers lighting the loft. Windows and doors sit back in deep frames. On slopes, the floor is set just above the ground at the door, and the back of the house is banked into the hill (up to 1.2 m) instead of perching on a tall stone plinth with a long flight of steps.

## How it's put together

```
src/
  main.js            start-up and the render loop
  controls.js        keyboard commands, pause, map and travel states (Safari-safe)
  player.js          first-person movement, collisions, fog-wall limit
  ui/
    hud.js           compass, street names, prompts, clock, minimap, map, whiteout
    mapart.js        shared map drawing: roads, homes, water, waystone glyphs
    touch.js         joystick, look-drag and buttons for phones and tablets
  audio.js           synthesised wind, footsteps, fire and music (Web Audio)
  updates.js         when to switch to a newly published version
  weather.js         live conditions from Open-Meteo, cached for offline visits
  world/
    data.js          loads baked data; height, boundary and street lookups
    groundmap.js     paints the snow, cart tracks, paths and ice onto one big texture
    terrain.js       heightfield mesh with a sparkling-snow shader
    atmosphere.js    sky shader (clouds, sunsets, moon, stars, aurora), sun, fog, snow, day/night
    fogwall.js       animated curtains of mist along the boundary
    meshkit.js       tiny procedural modelling kit (merged, world-UV boxes etc.)
    textures.js      procedural log, plank, stone, thatch and snow textures
    entrance.js      the carved RIVERWOOD sign at Pritchard Road
    houses.js        one Nordic house per real footprint (door faces the street)
    props.js         woodpiles, barrels, carts, fences, stalls, wells, lanterns
    commons.js       market in the plaza, campfires and wells on the commons
    waystones.js     picks eight evenly spread intersections and carves the stones
    cobbles.js       cobbled street and stone path ribbons with procedural stone textures
    icefishing.js    fishing holes and camps on the frozen ponds and pools
    businesses.js    real business listings mapped to village trades
    shops.js         matches each business to its building, or builds one
    signs.js         hanging shop signs with each business's name and emblem
    doors.js         which door you're at and who lives or trades behind it
    interiors.js     builds the room behind a door, with its furniture and people
    vegetation.js    real trees (instanced snowy pines and bare hardwoods) and boulders
    effects.js       chimney smoke, flames, nearby fire and lantern lights
    collision.js     spatial hash for walls, props and trunks
    tracks.js        footprints, hoofprints and ruts that fill in again
    yule.js          the decorations of December 20th to 26th
    stories.js       the carved markers and what they say
  life/
    rig.js           instanced, articulated low-poly bodies (people and animals)
    roads.js         walkable graph of the real streets, with A* routing
    life.js          villagers' routines, animals' behaviour, greetings
    birds.js         songbirds and crows on roofs, fences and signs, and passing flocks
    magician.js      the one wandering magician and his spell particles
    carriages.js     horse-drawn coaches, carts and sleighs on the streets
    rides.js         riding along in a carriage or the ferry
test/                Vitest unit tests (terrain, ice, routing, collision, weather, waystones, keys, shops, doors, carriages, touch, journal, rides, rings, Yule)
test/e2e/            a robot that plays the built village in a real browser
```

## Inside the buildings

Every interior is built from the house you just walked into. The room takes the
real main block's size as seen from the door, the door sits where it is on the
facade, and each ground-floor window outside becomes a window on the matching
inside wall (big buildings keep them at least 1.6 m apart). Wider homes get a
bedroom behind a log partition and a kitchen corner by the hearth; homes the
lidar measured as two storeys get a steep stair up to a ceiling hatch. Deep
shops get a storeroom at the back. Daylight spills in at the windows and fades
with the hour, the panes go dark at night, and the main fire casts real shadows
(desktop only; phones skip indoor shadows to keep the frame rate).

## Finishing touches

- **Doors** swing. Going in is a half-second blink with a creak and a thud,
  and the door is still closing behind you when you turn around. Going out, it
  swings open onto the snow first.
- **Log corners** are notched: on desktop the wall logs cross at each corner
  and their ends stick out course by course (phones keep square posts).
- **Winter sky light.** A small stand-in sky is baked into an environment map
  whenever the hour or cloud cover changes, so walls pick up sky blue from
  above and snow glare from below.
- **Sharper textures.** On desktop the timber, stone and roof textures are
  painted at twice the resolution (1024 px) with fine grain added; phones keep
  512 px to save memory.

## Art direction

The look is an original Nordic-frontier style inspired by classic snowy fantasy villages: dark log walls on fieldstone footings, steep thatch and shingle roofs under heavy snow, crossed gable boards, smoking chimneys, fur-clad villagers, pines, mist and low winter sun. It doesn't use or recreate any game's assets, characters, names or locations.

Every surface is painted in code at start-up (`src/world/textures.js`). Each texture also yields a height field, which becomes a normal map (rounded logs, raised fieldstones, shingle edges, straw) and a roughness map. A world-space shader then weathers the timber and stone so no two walls match: an offset second sample hides the texture repeat, patches of grime, moss and sun-bleaching vary the colour, dark streaks run down walls, and snow settles on anything facing up (sills, rails, beam tops, steps). Rooms indoors use the same materials without the snow. Icicles hang in ragged rows under the eaves, and the ground snow has its own fine relief.

## Credits

- Streets, buildings and water: © OpenStreetMap contributors, ODbL
- Elevation: AWS Terrain Tiles (Mapzen)
- Tree positions and heights: High Resolution Canopy Height Maps by WRI and Meta (Tolan et al. 2024), CC BY 4.0, from Maxar imagery
- Evergreen/hardwood split: U.S. Geological Survey 3D Elevation Program lidar (public domain)
- Weather: Open-Meteo (CC BY 4.0)
- Fonts: Cinzel and Alegreya (SIL Open Font License), via Fontsource
- Rendering: three.js
