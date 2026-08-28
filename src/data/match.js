// Match setup — every battle/construction session is a bag of parameters
// the menu collects and the world, cycles, populate and asset pipeline consume.
import { CIV_KEYS } from '../civs.js';

/** Island footprint and mesh resolution. Smaller maps start faster. */
export const MAP_SIZES = {
  islet:      { key: 'islet',      label: 'Islet',      worldSize: 96,  seg: 80,  flora: 0.55, fauna: 0.6,  triMul: 1.25 },
  island:     { key: 'island',     label: 'Island',     worldSize: 160, seg: 128, flora: 1.0,  fauna: 1.0,  triMul: 1.0 },
  continent:  { key: 'continent',  label: 'Continent',  worldSize: 220, seg: 160, flora: 1.35, fauna: 1.2,  triMul: 0.82 },
};

export const CLIMATES = {
  mixed:     { key: 'mixed',     label: 'Mixed',     tempBias: 0,    humBias: 0,    volBias: 0,    rugged: 0.45 },
  temperate: { key: 'temperate', label: 'Temperate', tempBias: 0.04, humBias: 0.08, volBias: 0,    rugged: 0.35 },
  tropical:  { key: 'tropical',  label: 'Tropical',  tempBias: 0.28, humBias: 0.22, volBias: 0.05, rugged: 0.4 },
  arctic:    { key: 'arctic',    label: 'Arctic',    tempBias: -0.38,humBias: -0.06,volBias: 0,    rugged: 0.55 },
  arid:      { key: 'arid',      label: 'Arid',      tempBias: 0.22, humBias: -0.38,volBias: 0.08, rugged: 0.3 },
  volcanic:  { key: 'volcanic',  label: 'Volcanic',  tempBias: 0.18, humBias: -0.12,volBias: 0.55, rugged: 0.85 },
};

export const WEATHERS = ['auto', 'sunny', 'cloudy', 'rain', 'storm', 'snow', 'blizzard', 'heatwave'];

export const TERRAIN_SHAPES = ['hexagon', 'octagon', 'round', 'disk', 'cycle'];

export const PATH_AXES = ['faith', 'war', 'craft', 'nature'];

export const DEFAULT_MATCH = {
  mode: 'battle',
  playerCiv: 'franks',
  enemyCiv: 'orcs',
  aiCount: 1,
  mapSize: 'island',
  terrain: 'octagon',
  climate: 'mixed',
  weather: 'auto',
  lockWeather: false,
  dayLength: 60,
  days: 20,
  seed: '',
  victory: { love: true, wrath: true, judgement: true },
};

export function loadMatchDraft() {
  try {
    const raw = JSON.parse(localStorage.getItem('dl-match') || '{}');
    return resolveMatch({ ...DEFAULT_MATCH, ...raw, victory: { ...DEFAULT_MATCH.victory, ...(raw.victory || {}) } });
  } catch {
    return resolveMatch(DEFAULT_MATCH);
  }
}

export function saveMatchDraft(match) {
  try {
    const slim = {
      mapSize: match.mapSize, terrain: match.terrain, climate: match.climate,
      weather: match.weather, lockWeather: match.lockWeather,
      dayLength: match.dayLength, days: match.days, aiCount: match.aiCount,
      playerCiv: match.playerCiv, victory: match.victory, seed: match.seed || '',
    };
    localStorage.setItem('dl-match', JSON.stringify(slim));
  } catch { /* ignore */ }
}

/**
 * Normalise a partial setup (menu, URL, mission, simulate.mjs) into the
 * bag every system reads. Unknown keys are ignored; missing ones default.
 */
export function resolveMatch(raw = {}) {
  const mode = raw.mode === 'construction' || raw.mode === 'story' ? raw.mode : 'battle';
  const size = MAP_SIZES[raw.mapSize] || MAP_SIZES[raw.size] || MAP_SIZES.island;
  const climate = CLIMATES[raw.climate] || CLIMATES[raw.climateKey] || CLIMATES.mixed;
  const terrain = TERRAIN_SHAPES.includes(raw.terrain) ? raw.terrain
    : TERRAIN_SHAPES.includes(raw.mapShape) ? raw.mapShape : 'octagon';
  const playerCiv = CIV_KEYS.includes(raw.playerCiv) ? raw.playerCiv : DEFAULT_MATCH.playerCiv;
  let enemyCiv = CIV_KEYS.includes(raw.enemyCiv) ? raw.enemyCiv : DEFAULT_MATCH.enemyCiv;
  if (enemyCiv === playerCiv) enemyCiv = CIV_KEYS.find((k) => k !== playerCiv) || 'orcs';
  const aiCount = mode === 'construction' ? 0 : Math.max(0, Math.min(1, raw.aiCount ?? 1));
  const dayLength = clampNum(raw.dayLength ?? raw.dayLen, 30, 180, 60);
  const days = mode === 'construction' ? Infinity : clampNum(raw.days, 5, 60, 20);
  const weather = WEATHERS.includes(raw.weather) ? raw.weather : 'auto';
  const vicIn = raw.victory || {};
  const victory = {
    love: vicIn.love !== false,
    wrath: vicIn.wrath !== false,
    judgement: vicIn.judgement !== false,
  };
  if (!victory.love && !victory.wrath && !victory.judgement) victory.judgement = true;

  // Settings.matchlen (minutes) is the legacy timer; days × dayLength is the
  // new one. If a caller only passed matchlen, honour it as sim-seconds/60.
  let timeLeft;
  if (mode !== 'battle') timeLeft = Infinity;
  else if (Number.isFinite(days) && days > 0) timeLeft = days * dayLength;
  else if (raw.settings?.matchlen) timeLeft = raw.settings.matchlen * 60;
  else timeLeft = 20 * 60;

  return {
    mode,
    playerCiv,
    enemyCiv,
    aiCount,
    pvp: mode === 'battle' && aiCount > 0,
    mapSize: size.key,
    worldSize: size.worldSize,
    seg: size.seg,
    floraMul: size.flora,
    faunaMul: size.fauna,
    triMul: size.triMul,
    terrain,
    climate: climate.key,
    climateBias: climate,
    weather,
    lockWeather: !!raw.lockWeather,
    dayLength,
    days: Number.isFinite(days) ? days : Infinity,
    timeLeft,
    seed: raw.seed ?? raw.worldSeed ?? '',
    victory,
    rugged: climate.rugged,
  };
}

export function matchSummary(m) {
  const days = m.days === Infinity ? 'endless' : `${m.days} days`;
  const ai = m.aiCount ? `1 AI (${m.enemyCiv})` : 'no AI';
  const vic = Object.entries(m.victory).filter(([, v]) => v).map(([k]) => k).join('/');
  return `${m.mapSize} ${m.terrain} · ${m.climate} · ${days} × ${m.dayLength}s · ${ai} · ${vic || 'judgement'}`;
}

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}
