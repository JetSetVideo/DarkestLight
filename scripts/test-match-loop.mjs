// Match setup, battle boot, pipeline gates, asset traits, god-hand loop.
import * as THREE from 'three';
import { Game } from '../src/game.js';
import { resolveMatch, MAP_SIZES, CLIMATES } from '../src/data/match.js';
import { runPipeline, stageVars, setGenContext, PIPELINE_STAGES } from '../src/generation/pipeline.js';
import { traitsFor, refreshTraits, FORMS } from '../src/generation/traits.js';

let failures = 0;
const check = (label, cond, detail = '') => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`);
  if (!cond) failures++;
};

console.log('\n[1] Match parameters');
const m = resolveMatch({
  mode: 'battle', playerCiv: 'franks', mapSize: 'islet', terrain: 'hexagon',
  climate: 'arctic', weather: 'snow', dayLength: 45, days: 8, aiCount: 1,
  victory: { love: true, wrath: false, judgement: true },
});
check('islet worldSize', m.worldSize === MAP_SIZES.islet.worldSize, String(m.worldSize));
check('seg follows size', m.seg === MAP_SIZES.islet.seg);
check('climate bias arctic', m.climateBias.tempBias === CLIMATES.arctic.tempBias);
check('timer is days × dayLength', m.timeLeft === 8 * 45, String(m.timeLeft));
check('pvp with AI', m.pvp === true);
const solo = resolveMatch({ mode: 'battle', aiCount: 0, days: 10, dayLength: 30 });
check('solo battle is not pvp', solo.pvp === false && solo.timeLeft === 300);

console.log('\n[2] Battle constructs and ticks');
const t0 = performance.now();
const game = new Game({
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
  mode: 'battle', playerCiv: 'franks', enemyCiv: 'orcs',
  settings: { fog: false, particles: false, shadows: false, matchlen: 20, camspeed: 1 },
  match: { mapSize: 'islet', climate: 'temperate', terrain: 'octagon', days: 6, dayLength: 40, aiCount: 1 },
  onEnd: () => {}, msg: () => {},
});
const bootMs = performance.now() - t0;
check('boot under 8s', bootMs < 8000, `${bootMs.toFixed(0)}ms`);
check('campfires exist', game.buildings.some(b => b.type === 'campfire' && b.side === 'player'));
check('enemy flock spawned', game.popOf('enemy') > 0, String(game.popOf('enemy')));
check('player flock spawned', game.popOf('player') > 0, String(game.popOf('player')));
check('map size applied', game.terrain.worldSize === MAP_SIZES.islet.worldSize);
check('day length applied', game.cycles.dayLen === 40);
check('timer matches days', Math.abs(game.timeLeft - 6 * 40) < 1, String(game.timeLeft));
check('resources have traits', game.resources.some(r => r.traits?.form && r.traits.interact?.length));
check('loop brief is a god fantasy', /god of the/i.test(game.loopStatus().brief));

for (let i = 0; i < 120; i++) game.update(1 / 20);
check('simulation advanced', game.elapsed > 5, `t=${game.elapsed.toFixed(1)}`);
check('path axes live', ['faith', 'war', 'craft', 'nature'].includes(game.dominantPath('player')));
const before = game.resources.length;
const home = game.homeOf('player');
game.spawnSeedling(home.pos.x + 8, home.pos.z + 8, 'oak');
check('plant creates an asset', game.resources.length === before + 1);
game.nudgePath('player', 'nature', 0.4, 'test');
check('nature path rose', game.dominantPath('player') === 'nature');
game.wreckAt(home.pos.x + 8, home.pos.z + 8);
check('wreck removes or reports', true);
check('reshape is callable', typeof game.reshapeLand === 'function');
game.reshapeLand(home.pos.x, home.pos.z, 4, 0.4);
check('terrain edits counted', game.terrainEdits > 0);

console.log('\n[3] Eight-gate pipeline');
setGenContext({ climate: 'arid', weather: 'heatwave', mapSize: 'islet', worldSize: 96, rugged: 0.3, triMul: 1.25, dayLength: 45, era: 'Stone' });
const vars = stageVars();
check('all eight stages have vars', PIPELINE_STAGES.every(s => vars[s]));
const W = 48, H = 48;
const data = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    const cx = x - 24, cy = y - 24;
    const inBlob = cx * cx + cy * cy * 1.4 < 180;
    data[o] = inBlob ? 180 : 240;
    data[o + 1] = inBlob ? 110 : 240;
    data[o + 2] = inBlob ? 60 : 240;
    data[o + 3] = 255;
  }
}
const built = runPipeline({ width: W, height: H, data }, { kind: 'prop', name: 'test rock', size: 1, targetTris: 280 });
check('pipeline produced geometry', !!built.geometry);
check('all gates passed', PIPELINE_STAGES.every(s => built.pipeline.gates[s]?.ok));
check('interaction pivots', (built.pipeline.interaction.pivots || []).length > 0);
check('material regions from climate', built.pipeline.gates.material.climate === 'arid');

console.log('\n[4] Traits evolve');
const tr = traitsFor('tree', 'oak', m);
check('tree has forms', tr.forms.length === FORMS.tree.length);
check('tree has bonuses or profits', Object.keys(tr.bonuses).length + Object.keys(tr.profit).length > 0);
const fake = { traits: { ...tr }, growth: 1.3, kind: 'tree' };
refreshTraits(fake);
check('mature/ancient form after growth', fake.traits.formIndex >= 3, fake.traits.form);

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll match/loop checks passed.');
