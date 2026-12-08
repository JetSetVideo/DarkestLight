# En Arché (Ἀρχή) — formerly *Darkest Light*

A minimalist 3D real-time-strategy god game — **Spore × Black & White 1/2 × Godus** — written in plain JavaScript
on **Three.js r160** (one vendored module, `lib/three.module.js`). Every 3D model and its mechanics are generated
procedurally. The in-game title is *Ἀρχή* ("Arché — to begin").

**Status:** playable prototype (`data/version.json`: 0.01). Battle and Construction modes are playable; Story mode
has a first chapter set (3 tutorials + 1 mission).

Project page: <https://maximilien-pelletier.vercel.app/en/en-arche>

## Run it locally

No build step is required: `index.html` loads `src/main.js` through an import map that points `three` at the
vendored module. Any static file server works:

```bash
python3 -m http.server 8123   # same as the package.json "start" script
# then open http://localhost:8123
```

With Deno 2 (Vite dev server, tasks from `deno.json`):

```bash
deno task dev       # vite --host, port 5173 (vite.config.ts)
deno task build     # vite build -> dist/
deno task preview
```

Dev hook: `?auto=battle&civ=franks` (or `?auto=construction`) skips the menu and starts a match.

## The game

- **A match** puts your civilization and one **AI god** on a procedurally generated island. Before the start you
  choose the map size (islet, island, continent), the island shape (hexagon, octagon, round, disk, cycle), the
  climate (mixed, temperate, tropical, arctic, arid, volcanic), the weather (auto or locked), the length
  (5–60 days of 30–180 s; default 20 days × 60 s = 20 minutes) and the seed (`src/data/match.js`).
- **Three ways to win** — *love*, *wrath* and *judgement* — each can be switched on or off in the setup;
  otherwise the score decides when the time runs out. An end-of-game recap shows a population chart and full
  statistics for both sides.
- **Six civilizations**: Chinese, Vikings, Franks, Orcs, Elves, Aztecs — each with its own colours, stat bonus,
  roaming animal (panda, wolf, boar, warg, deer, jaguar) and monster (dragon, troll, griffin, ogre, ent, serpent).
- **Creatures** carry DNA (9 genes, including night sight) mixed from both parents, with mutation at birth. Age
  applies stat penalties (monsters are mythical and do not age). Jobs — worker, warrior, sage, royals — each run
  their own decision tree, and individuals **accumulate titles** on top of them (royal blood makes Warrior
  Princes; the best worker becomes Worker Chief, with an aura for nearby peers).
- **Awareness**: workers claim resource nodes so nobody doubles up, threatened creatures spread an **alert** to
  nearby kin, groups walk side by side (separation steering), and everyone but the night watch sleeps by the fire
  after dusk.
- **Belief**: every intelligent creature fears, loves, respects or hates each god on the map. Temples, princes and
  princesses, rain and terror shift belief; at high enough devotion, enemies **convert**.
- **Economy and tech**: food and wood gathering; the **campfire is the tribe's heart** (click it for a tribe
  report; its flame shows how the tribe is doing). A **branching tech tree** (trunk → subsistence / construction /
  war / faith branches with either/or choices, plus one capstone per civilization) is gated by **achievements** and
  paid in **Divine Points (✦)**, plus purchasable **god favours**.
- **World simulation**: terraced terrain with thermal erosion, rivers, tides, and paths worn into the ground where
  creatures walk. Day/night with a sun/moon clock and weather icon in the HUD; the moon rises 2 nights in 3 and
  extends vision by each unit's night sight. Weather: sunny, cloudy, rain, storms with lightning strikes, snow,
  blizzard, heatwave — with wind that sways trees and slants the rain.
- **Fog of war remembers**: enemy structures and monsters stay visible as grey **ghosts** where your units last
  saw them, until the area is scouted again.
- A collapsible **chronicle log** records every event; click an entry to move the camera there.

## Controls

| Input | Action |
|---|---|
| Left click | Inspect a creature or building |
| Left drag (Hand) | Grab a creature, animal, monster, tree or rock |
| Fast release | Throw it |
| Wiggle while holding | Shake it (trees drop wood, creatures tremble) |
| Spell tool + drag | Draw a sigil (table below) |
| Plant / Dig / Raise | Terraform and reforest (costs ✦ in Battle mode) |
| Build | Place structures |
| WASD / arrows | Pan the camera |
| Right drag | Rotate the camera |
| Scroll | Zoom |

Keys can be rebound in **Settings → Keybindings**.

### Sigils (`src/civs.js` `SPELLS`, recognised by `recognizeShape()` in `src/util.js`)

| Draw | Spell | Cost |
|---|---|---|
| closed circle | Rain of Life — heals, grows bushes, raises devotion | 30 ✦ |
| gentle circle over wounded kin | Healing Aura | 35 ✦ |
| firm circle while holding the right button | Shield Bubble | 45 ✦ |
| straight line | Lightning | 40 ✦ |
| zigzag (at least 3 turns) | Fireball | 50 ✦ |
| long jagged line | Earthquake | 65 ✦ |
| spiral | Tempest Spiral — wind and rain | 55 ✦ |
| 5-point star | Meteor — digs a crater | 70 ✦ |

## Menu

- **Story mode** — chapters: three tutorials and a first mission (`data/missions/*.json`, schema in
  `data/schemas/mission.schema.json`)
- **Battle mode** — timed match against the AI god; divine actions cost ✦
- **Construction mode** — sandbox: no timer, no AI god, every divine action is free
- **Lexicon** — every generated 3D model rendered into filterable cards (units, fauna, spells, buildings)
- **Settings** — shadows, rain particles, fog of war, camera speed, match length, keybindings

## Project structure

```
index.html            UI shell (menu, HUD, Lexicon, panels); loads src/main.js
style.css
lib/three.module.js   vendored Three.js r160
data/                 missions, settings defaults, tiles, sound effects, version
src/main.js           bootstrap (?auto=… dev hook)
src/game.js           economy, belief, conversion, spells, tech, AI god, score, win/lose
src/entities.js       creatures, decision trees, titles, animals, monsters, buildings
src/dna.js            genes and inheritance
src/civs.js           civilizations, classes, buildings, spells, techs, favours
src/world.js          terrain, biomes, day/night, weather, fog of war
src/models.js         procedural model factory + Lexicon catalogue
src/cursor.js         divine hand + camera rig
src/ui.js             menus, HUD, inspection, tech panel, Lexicon
src/util.js           PRNG, value noise, sigil recognition
src/ai/               swarm behaviour, daily schedule, crafting
src/engine/           roads, ecology, alignment, victory rules
src/generation/       island population, rivers, relief, asset pipeline
src/quests/           quest engine + campaign
src/data/match.js     match setup (map, climate, length, victory paths)
scripts/              headless simulation and test scripts (Node)
docs/                 design notes (architecture, map generation, rendering, UI/UX, roadmap…)
```

`src/main.ts` with `src/runtime/`, `src/screens/`, `src/render/` and `src/mapgen/` is a separate TypeScript
prototype (title screen shader, generated music, map generation) described in `docs/ARCHITECTURE.md` and
`docs/ROADMAP.md`; it is not loaded by `index.html`.

## Headless simulation and tests

The simulation layer has no DOM dependency, so a full match runs in Node (population, economy, deaths and outcome
are printed per minute):

```bash
node scripts/simulate.mjs franks orcs
node scripts/test-match-loop.mjs    # match setup, battle boot, asset pipeline, god-hand loop
node scripts/test-ecology.mjs       # also: test-phase3..6.mjs, test-asset-bridge.mjs
```

## Roadmap

From `docs/ROADMAP.md` (TypeScript prototype): ECS-style game loop (units, selection, commands), selection box and
contextual UI, a richer biome model (temperature, rainfall, wind, erosion), rivers with tributaries, lakes and
deltas, 3D terrain meshing with fog, layered procedural music with spatial sound, JSON save/load.

## Links

- Project page: <https://maximilien-pelletier.vercel.app/en/en-arche>
- Design notes: [`docs/`](docs/)

No licence file is included in this repository.
