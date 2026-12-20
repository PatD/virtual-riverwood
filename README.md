# Virtual Riverwood

A first-person winter walk through the Riverwood neighbourhood in Clayton, North Carolina, reimagined as a snowbound Nordic frontier village. Every street, footpath, pond and house sits where it really is. The houses become timber-and-stone longhouses with steep, snow-laden roofs. Villagers go about their day, deer and elk graze on the commons, and a wall of mist marks the edge of the world.

It's a static site (Vite + Three.js) with no server and no third-party art: textures, models and sound are all generated in code. It deploys as-is to Netlify's free tier.

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Walk |
| Shift | Run |
| Mouse | Look around |
| E | Greet the villager you're facing |
| M | Map |
| T | Pass an hour |
| V | Sound on/off |
| Esc | Pause |

This is built for desktop browsers.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run preview    # serve dist/
```

## Deploy to Netlify

`netlify.toml` already sets the build command (`npm run build`) and publish folder (`dist`). Connect the repo in Netlify, or drag `dist/` onto the Netlify dashboard. The baked map data in `public/data/` is committed, so the build doesn't need network access.

## Map data

`scripts/bake-data.mjs` downloads the neighbourhood from OpenStreetMap (`api.openstreetmap.org`) and elevation from AWS Terrain Tiles, then writes:

- `public/data/riverwood.json`: boundary, streets, building footprints (as oriented boxes), water, parks
- `public/data/height.bin`: a 4 m heightfield (uint16 centimetres)

The fog wall follows the OSM "Riverwood" neighbourhood outline, extended in the north-east to take in the Food Lion plaza on Pritchard Road and the Riverwood Ranch townhomes. That edge is `NE_EDGE` in the bake script.

```bash
NODE_USE_ENV_PROXY=1 node scripts/bake-data.mjs   # fresh download (cached in .cache/)
node scripts/bake-data.mjs --offline               # re-bake from the cache
```

## How it's put together

```
src/
  main.js            start-up, render loop, input
  player.js          first-person movement, collisions, fog-wall limit
  hud.js             compass, street names, greetings, clock, parchment map
  audio.js           synthesised wind, footsteps, fire and music (Web Audio)
  world/
    data.js          loads baked data; height, boundary and street lookups
    groundmap.js     paints the snow, cart tracks, paths and ice onto one big texture
    terrain.js       heightfield mesh with a sparkling-snow shader
    atmosphere.js    sky, sun, fog, falling snow, day/night
    fogwall.js       animated curtains of mist along the boundary
    meshkit.js       tiny procedural modelling kit (merged, world-UV boxes etc.)
    textures.js      procedural log, plank, stone, thatch and snow textures
    houses.js        one Nordic house per real footprint (door faces the street)
    props.js         woodpiles, barrels, carts, fences, stalls, wells, lanterns
    commons.js       market in the plaza, campfires and wells on the commons
    vegetation.js    snowy pines (instanced) and boulders
    effects.js       chimney smoke, flames, nearby fire and lantern lights
    collision.js     spatial hash for walls, props and trunks
  life/
    rig.js           instanced, articulated low-poly bodies (people and animals)
    roads.js         walkable graph of the real streets, with A* routing
    life.js          villagers' routines, animals' behaviour, greetings
```

## Art direction

The look is an original Nordic-frontier style inspired by classic snowy fantasy villages: dark log walls on fieldstone footings, steep thatch and shingle roofs under heavy snow, crossed gable boards, smoking chimneys, fur-clad villagers, pines, mist and low winter sun. It doesn't use or recreate any game's assets, characters, names or locations.

## Credits

- Streets, buildings and water: © OpenStreetMap contributors, ODbL
- Elevation: AWS Terrain Tiles (Mapzen)
- Fonts: Cinzel and Alegreya (SIL Open Font License), via Fontsource
- Rendering: three.js
