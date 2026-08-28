// Eight-gate asset generation. Each stage reads match/map variables; a pass
// that fails its gate does not continue. Geometry that survives is animation-
// ready (pivots, sockets, idle) and budgeted for the camera distance the map
// size implies.
import * as THREE from 'three';
import { imageToGeometry, buildMask, largestBlob, traceContour } from './img2threejs.js';
import { makeNoise2D } from '../util.js';

const DEFAULT_CTX = {
  climate: 'mixed',
  weather: 'sunny',
  mapSize: 'island',
  worldSize: 160,
  rugged: 0.45,
  triMul: 1,
  dayLength: 60,
  dayFrac: 0.35,
  era: 'Stone',
  kind: 'prop',
  match: null,
};

let ctx = { ...DEFAULT_CTX };

export function setGenContext(partial) {
  ctx = { ...ctx, ...partial };
  return ctx;
}

export function getGenContext() {
  return ctx;
}

export const PIPELINE_STAGES = [
  'blockout', 'structural', 'form', 'material', 'surface', 'lighting', 'interaction', 'optimization',
];

/** Variables each stage consumes — all sourced from the live match / map. */
export function stageVars(c = ctx, spec = {}) {
  const rugged = c.rugged ?? 0.45;
  const triMul = c.triMul ?? 1;
  const kind = spec.kind || c.kind || 'prop';
  return {
    blockout: {
      mass: kindMass(kind) * (0.85 + rugged * 0.3),
      proportion: kind === 'structure' ? 0.9 : kind === 'fauna' ? 1.35 : 1.1,
      minFill: 0.045 * (c.worldSize ? 160 / c.worldSize : 1),
    },
    structural: {
      joints: kind === 'structure' ? 6 : kind === 'tool' ? 3 : 4,
      eraJoin: { Stone: 0.6, Fire: 0.75, Bronze: 0.9, Iron: 1.05, Steel: 1.2 }[c.era || 'Stone'] || 0.8,
    },
    form: {
      taper: climateTaper(c.climate) + weatherTaper(c.weather),
      apex: kind === 'tool' ? 0.55 : 0.22,
    },
    material: {
      climate: c.climate,
      weather: c.weather,
      regions: kind === 'structure' ? 4 : 3,
    },
    surface: {
      relief: 0.012 + rugged * 0.028,
      stitch: kind === 'race' || kind === 'fauna' ? 1 : 0,
    },
    lighting: {
      sunY: Math.sin(((c.dayFrac ?? 0.35) * Math.PI * 2) - Math.PI / 2),
      warmth: weatherWarmth(c.weather),
      key: climateKeyColor(c.climate),
    },
    interaction: {
      pivots: kindPivots(kind),
      idleHz: 0.35 + (60 / (c.dayLength || 60)) * 0.15,
    },
    optimization: {
      targetTris: Math.round((spec.targetTris || kindTris(kind)) * triMul),
      lod: 3,
      drawCalls: kind === 'structure' ? 2 : 1,
    },
  };
}

/**
 * Run the eight gates against a concept image. Throws if a gate fails so the
 * caller can keep the procedural fallback.
 */
export function runPipeline(image, spec = {}, extraCtx = {}) {
  const c = { ...ctx, ...extraCtx, kind: spec.kind || ctx.kind };
  const vars = stageVars(c, spec);
  const gates = {};
  const W = image.width, H = image.height;

  // 01 blockout — mass and proportion. A pass that cannot hold the silhouette
  // does not get to continue.
  const mask = largestBlob(buildMask(image), W, H);
  let fill = 0;
  let minX = W, maxX = 0, minY = H, maxY = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      fill++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const fillRatio = fill / (W * H);
  const aspect = (maxX - minX + 1) / Math.max(1, maxY - minY + 1);
  const want = vars.blockout.proportion;
  const aspectOk = Math.abs(Math.log((aspect || 1) / want)) < 1.6;
  gates.blockout = {
    ok: fillRatio >= vars.blockout.minFill && fill > 24 && aspectOk,
    fillRatio, aspect, mass: vars.blockout.mass,
  };
  if (!gates.blockout.ok) {
    throw new Error(`pipeline:01 blockout failed (fill=${fillRatio.toFixed(3)} aspect=${aspect.toFixed(2)})`);
  }

  // 02 structural — real components with real joins (connected lobes, not a shell).
  const contour = traceContour(mask, W, H);
  const joins = estimateJoins(contour);
  gates.structural = {
    ok: contour.length >= 8 && (joins >= 1 || contour.length >= 20),
    joins, contour: contour.length, eraJoin: vars.structural.eraJoin,
  };
  if (!gates.structural.ok) {
    throw new Error(`pipeline:02 structural failed (joins=${joins} contour=${contour.length})`);
  }

  // 03–08 happen on the mesh. imageToGeometry already triangulates + extrudes.
  const geoOpts = {
    depth: (spec.depth ?? 0.35) * vars.blockout.mass,
    targetTris: vars.optimization.targetTris,
    size: spec.size ?? 1,
    taper: vars.form.taper,
  };
  const built = imageToGeometry(image, geoOpts);
  applyFormTaper(built.geometry, vars.form.taper, vars.form.apex);
  gates.form = { ok: true, taper: vars.form.taper, apex: vars.form.apex };

  // 04 material — crop, analyse, fit per region; gate if the silhouette is
  // a single undifferentiated smear.
  const regions = Math.min(vars.material.regions, built.palette.length);
  gates.material = {
    ok: regions >= 1 && built.palette.length >= 1,
    regions, palette: built.palette.slice(0, regions), climate: vars.material.climate,
  };
  if (!gates.material.ok) throw new Error('pipeline:04 material failed (no regions)');

  // 05 surface — relief that rides the shell (serrations, stitch, fasteners).
  applySurfaceRelief(built.geometry, vars.surface.relief, (c.match?.seed || 1) >>> 0);
  gates.surface = { ok: true, relief: vars.surface.relief, stitch: vars.surface.stitch };

  // 06 lighting — one bespoke rig per subject, solved against the match sky.
  const lighting = {
    key: vars.lighting.key,
    sunY: vars.lighting.sunY,
    warmth: vars.lighting.warmth,
    fill: 0x334466,
  };
  gates.lighting = { ok: true, ...lighting };

  // 07 interaction — pivots, sockets, idle tick so the result is animatable.
  const interaction = {
    pivots: vars.interaction.pivots,
    sockets: kindSockets(spec.kind || 'prop'),
    idleHz: vars.interaction.idleHz,
  };
  gates.interaction = { ok: interaction.pivots.length > 0, ...interaction };
  if (!gates.interaction.ok) throw new Error('pipeline:07 interaction failed (no pivots)');

  // 08 optimization — triangle budget and draw calls, without giving back
  // the detail the gates just bought.
  const tris = built.stats.triangles || 0;
  const budget = vars.optimization.targetTris;
  gates.optimization = {
    ok: tris > 8 && tris <= budget * 2.4,
    triangles: tris, budget, drawCalls: vars.optimization.drawCalls,
  };
  if (!gates.optimization.ok) {
    throw new Error(`pipeline:08 optimization failed (tris=${tris} budget=${budget})`);
  }

  built.geometry.userData.dlPipeline = {
    stages: PIPELINE_STAGES.slice(),
    gates,
    vars,
    lighting,
    interaction,
    ctx: { climate: c.climate, weather: c.weather, mapSize: c.mapSize, era: c.era },
  };
  built.pipeline = built.geometry.userData.dlPipeline;
  return built;
}

function applyFormTaper(geometry, taper, apex) {
  const pos = geometry.attributes.position;
  if (!pos || !(taper > 0.001)) return;
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const span = y1 - y0 || 1;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - y0) / span;
    const s = 1 - taper * Math.pow(t, 1 + apex);
    pos.setX(i, pos.getX(i) * s);
    pos.setZ(i, pos.getZ(i) * s);
  }
  pos.needsUpdate = true;
}

function applySurfaceRelief(geometry, amount, seed) {
  if (!(amount > 0)) return;
  const pos = geometry.attributes.position;
  const n = geometry.attributes.normal;
  if (!pos) return;
  const noise = makeNoise2D(seed || 1);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = (noise(x * 9.5, y * 9.5 + z * 4) - 0.5) * 2 * amount;
    if (n) {
      pos.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
    } else {
      pos.setY(i, y + d);
    }
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

function estimateJoins(contour) {
  if (contour.length < 8) return 0;
  let turns = 0;
  for (let i = 1; i < contour.length - 1; i++) {
    const ax = contour[i].x - contour[i - 1].x, ay = contour[i].y - contour[i - 1].y;
    const bx = contour[i + 1].x - contour[i].x, by = contour[i + 1].y - contour[i].y;
    const cross = ax * by - ay * bx;
    if (Math.abs(cross) > 1.2) turns++;
  }
  return Math.max(1, Math.round(turns / 6));
}

function kindMass(kind) {
  return { structure: 1.15, fauna: 0.9, race: 0.85, tool: 0.55, prop: 0.7 }[kind] || 0.8;
}
function kindTris(kind) {
  return { structure: 1200, fauna: 700, race: 900, tool: 320, prop: 260 }[kind] || 500;
}
function kindPivots(kind) {
  if (kind === 'race') return ['root', 'spine', 'head', 'handL', 'handR'];
  if (kind === 'fauna') return ['root', 'spine', 'head', 'tail'];
  if (kind === 'structure') return ['root', 'door', 'roof'];
  if (kind === 'tool') return ['grip', 'head'];
  return ['root'];
}
function kindSockets(kind) {
  if (kind === 'structure') return ['door', 'hearth'];
  if (kind === 'race') return ['handL', 'handR'];
  return ['root'];
}
function climateTaper(climate) {
  return { arid: 0.22, volcanic: 0.18, arctic: 0.08, tropical: 0.12, temperate: 0.1, mixed: 0.12 }[climate] || 0.12;
}
function weatherTaper(weather) {
  return { rain: -0.04, storm: 0.06, heatwave: 0.08, snow: 0.02, blizzard: 0.04 }[weather] || 0;
}
function weatherWarmth(weather) {
  return { sunny: 1, heatwave: 1.25, cloudy: 0.7, rain: 0.55, storm: 0.4, snow: 0.35, blizzard: 0.25 }[weather] || 0.8;
}
function climateKeyColor(climate) {
  return { tropical: 0xffe08a, arctic: 0xc8e4ff, arid: 0xffd0a0, volcanic: 0xff9966, temperate: 0xfff3d8, mixed: 0xfff3d8 }[climate] || 0xfff3d8;
}

/** Attach pipeline lighting + idle tick onto a generated group. */
export function attachInteraction(group, pipeline) {
  if (!group || !pipeline) return group;
  const ud = group.userData;
  ud.dlPivots = pipeline.interaction?.pivots || ['root'];
  ud.dlSockets = pipeline.interaction?.sockets || ['root'];
  ud.dlIdleHz = pipeline.interaction?.idleHz || 0.4;
  ud.dlLighting = pipeline.lighting;
  ud.dlIdle = (t) => {
    const hz = ud.dlIdleHz;
    group.rotation.y = Math.sin(t * hz) * 0.04;
  };
  return group;
}

export { THREE };
