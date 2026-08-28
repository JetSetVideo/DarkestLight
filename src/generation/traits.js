// Bonuses, maluses, costs, profits and evolving forms for every interactable.
// Values are scaled by the live match (map size, climate, weather, day length)
// so the same oak on an arctic islet is not the same oak on a tropical continent.
import { getGenContext } from './pipeline.js';

/** Ordered life-stages. Index is derived from growth / build progress / age. */
export const FORMS = {
  tree:     ['sprout', 'sapling', 'young', 'mature', 'ancient'],
  bush:     ['shoot', 'leafing', 'fruiting', 'withered'],
  rock:     ['pebble', 'boulder', 'outcrop'],
  metal:    ['seam', 'vein', 'lode'],
  building: ['site', 'raised', 'settled', 'monument'],
  creature: ['child', 'adult', 'elder'],
  animal:   ['young', 'grown', 'alpha'],
  stick:    ['twig', 'staff'],
  relic:    ['shard', 'relic'],
};

const FORM_BONUS = {
  tree: {
    sprout:   { bonuses: { nature: 0.04 }, maluses: { wood: 0.6 }, profit: { wood: 1 },  cost: { dp: 2 } },
    sapling:  { bonuses: { nature: 0.08, faith: 0.02 }, maluses: { wood: 0.3 }, profit: { wood: 3 }, cost: { dp: 3 } },
    young:    { bonuses: { nature: 0.12, food: 0.04 }, maluses: {}, profit: { wood: 8 }, cost: { dp: 5 } },
    mature:   { bonuses: { nature: 0.18, faith: 0.06, wood: 0.1 }, maluses: { war: 0.04 }, profit: { wood: 14 }, cost: { dp: 5 } },
    ancient:  { bonuses: { nature: 0.28, faith: 0.14 }, maluses: { war: 0.1, craft: 0.04 }, profit: { wood: 22, dp: 1 }, cost: { dp: 8 } },
  },
  bush: {
    shoot:    { bonuses: { nature: 0.03 }, maluses: {}, profit: { food: 4 }, cost: { dp: 1 } },
    leafing:  { bonuses: { nature: 0.06, food: 0.04 }, maluses: {}, profit: { food: 10 }, cost: { dp: 2 } },
    fruiting: { bonuses: { nature: 0.1, food: 0.12 }, maluses: {}, profit: { food: 20 }, cost: { dp: 2 } },
    withered: { bonuses: {}, maluses: { food: 0.4, nature: 0.06 }, profit: { food: 2 }, cost: { dp: 1 } },
  },
  rock: {
    pebble:  { bonuses: { craft: 0.04 }, maluses: {}, profit: { rock: 3 }, cost: { dp: 2 } },
    boulder: { bonuses: { craft: 0.1 }, maluses: { nature: 0.04 }, profit: { rock: 10 }, cost: { dp: 4 } },
    outcrop: { bonuses: { craft: 0.16, war: 0.04 }, maluses: { nature: 0.08 }, profit: { rock: 16 }, cost: { dp: 6 } },
  },
  metal: {
    seam: { bonuses: { craft: 0.12, war: 0.06 }, maluses: { nature: 0.06 }, profit: { metal: 4 }, cost: { dp: 6 } },
    vein: { bonuses: { craft: 0.2, war: 0.1 }, maluses: { nature: 0.1 }, profit: { metal: 7 }, cost: { dp: 8 } },
    lode: { bonuses: { craft: 0.3, war: 0.16 }, maluses: { nature: 0.16, faith: 0.04 }, profit: { metal: 12 }, cost: { dp: 10 } },
  },
  building: {
    site:     { bonuses: { craft: 0.04 }, maluses: { nature: 0.06 }, profit: {}, cost: { wood: 8, dp: 4 } },
    raised:   { bonuses: { craft: 0.08, faith: 0.04 }, maluses: { nature: 0.08 }, profit: { dp: 0.2 }, cost: { wood: 12 } },
    settled:  { bonuses: { craft: 0.12, faith: 0.08, war: 0.04 }, maluses: { nature: 0.1 }, profit: { dp: 0.4 }, cost: {} },
    monument: { bonuses: { faith: 0.22, craft: 0.1 }, maluses: { nature: 0.12 }, profit: { dp: 0.8 }, cost: {} },
  },
};

const KIND_INTERACT = {
  tree:     ['grab', 'shake', 'chop', 'plant', 'wreck'],
  bush:     ['scoop', 'pick', 'wreck'],
  rock:     ['grab', 'smash', 'wreck'],
  metal:    ['dig', 'wreck'],
  building: ['inspect', 'work', 'wreck'],
  creature: ['pet', 'slap', 'lift', 'drop'],
  animal:   ['lift', 'tame', 'hunt'],
  stick:    ['grab', 'offer'],
  relic:    ['claim'],
};

export function formIndex(kind, ent) {
  const forms = FORMS[kind] || FORMS.tree;
  if (kind === 'tree') {
    const g = ent.growth ?? 0.5;
    if (g < 0.28) return 0;
    if (g < 0.5) return 1;
    if (g < 0.85) return 2;
    if (g < 1.2) return 3;
    return 4;
  }
  if (kind === 'bush') {
    const a = ent.amount ?? 10;
    if (a < 4) return 3;
    if (a < 10) return 0;
    if (a < 16) return 1;
    return 2;
  }
  if (kind === 'building') {
    if (ent.constructing) return 0;
    const hp = (ent.hp ?? 1) / (ent.maxHp ?? 1);
    if (hp < 0.45) return 1;
    if ((ent.game?.elapsed ?? 0) > 400 && hp > 0.85) return 3;
    return 2;
  }
  if (kind === 'rock') return Math.min(2, Math.floor((ent.amount || 6) / 7));
  if (kind === 'metal') return Math.min(2, Math.floor((ent.amount || 4) / 5));
  return Math.min(forms.length - 1, 1);
}

export function traitsFor(kind, variant, match) {
  const ctx = getGenContext();
  const m = match || ctx.match || {};
  const climate = m.climate || ctx.climate || 'mixed';
  const weather = ctx.weather || m.weather || 'sunny';
  const sizeMul = m.floraMul || 1;
  const forms = FORMS[kind] || ['idle'];
  const form = forms[0];
  const base = (FORM_BONUS[kind] && FORM_BONUS[kind][form]) || {
    bonuses: {}, maluses: {}, profit: {}, cost: { dp: 3 },
  };
  const climateTilt = climateTiltOf(climate);
  const weatherTilt = weatherTiltOf(weather);
  return {
    kind,
    variant: variant || kind,
    form,
    forms,
    formIndex: 0,
    bonuses: scaleMap(base.bonuses, sizeMul, climateTilt, weatherTilt, 1),
    maluses: scaleMap(base.maluses, sizeMul, climateTilt, weatherTilt, 1),
    profit: { ...base.profit },
    cost: { ...base.cost },
    interact: KIND_INTERACT[kind] || ['inspect'],
    climate,
    weather,
  };
}

export function refreshTraits(ent) {
  if (!ent?.traits) return ent?.traits;
  const kind = ent.traits.kind;
  const forms = FORMS[kind] || ent.traits.forms;
  const idx = formIndex(kind, ent);
  const form = forms[Math.min(idx, forms.length - 1)];
  if (form === ent.traits.form && idx === ent.traits.formIndex) return ent.traits;
  const pack = (FORM_BONUS[kind] && FORM_BONUS[kind][form]) || {
    bonuses: ent.traits.bonuses, maluses: ent.traits.maluses,
    profit: ent.traits.profit, cost: ent.traits.cost,
  };
  const ctx = getGenContext();
  const climateTilt = climateTiltOf(ctx.climate);
  const weatherTilt = weatherTiltOf(ctx.weather);
  ent.traits.form = form;
  ent.traits.formIndex = idx;
  ent.traits.bonuses = scaleMap(pack.bonuses || {}, 1, climateTilt, weatherTilt, 1);
  ent.traits.maluses = scaleMap(pack.maluses || {}, 1, climateTilt, weatherTilt, 1);
  if (pack.profit) ent.traits.profit = { ...pack.profit };
  return ent.traits;
}

export function traitsHtml(traits) {
  if (!traits) return '';
  const fmt = (obj, sign) => Object.entries(obj || {})
    .filter(([, v]) => v)
    .map(([k, v]) => `${sign}${typeof v === 'number' && v < 2 ? Math.round(v * 100) + '% ' : v + ' '}${k}`)
    .join(' · ');
  const bonus = fmt(traits.bonuses, '+');
  const malus = fmt(traits.maluses, '−');
  const profit = Object.entries(traits.profit || {}).map(([k, v]) => `+${v} ${k}`).join(', ');
  const cost = Object.entries(traits.cost || {}).map(([k, v]) => `${v} ${k}`).join(', ');
  return `
    <div class="kv"><b>Form</b><span>${traits.form}${traits.forms ? ` (${traits.formIndex + 1}/${traits.forms.length})` : ''}</span></div>
    ${bonus ? `<div class="kv"><b>Bonus</b><span class="bonus">${bonus}</span></div>` : ''}
    ${malus ? `<div class="kv"><b>Malus</b><span class="malus">${malus}</span></div>` : ''}
    ${profit ? `<div class="kv"><b>Yield</b><span>${profit}</span></div>` : ''}
    ${cost ? `<div class="kv"><b>Cost</b><span>${cost}</span></div>` : ''}
    <div class="kv"><b>Interact</b><span>${(traits.interact || []).join(' · ')}</span></div>`;
}

function climateTiltOf(climate) {
  return {
    tropical: { nature: 1.2, food: 1.15, faith: 1.05 },
    arctic:   { nature: 0.75, food: 0.7, craft: 1.1 },
    arid:     { nature: 0.65, food: 0.6, craft: 1.15, war: 1.1 },
    volcanic: { nature: 0.7, war: 1.25, craft: 1.2, faith: 1.1 },
    temperate:{ nature: 1.1, food: 1.05 },
  }[climate] || {};
}

function weatherTiltOf(weather) {
  return {
    rain: { nature: 1.15, food: 1.1 },
    storm: { war: 1.2, nature: 0.9 },
    snow: { food: 0.8, craft: 1.05 },
    blizzard: { food: 0.6, war: 0.85, nature: 0.7 },
    heatwave: { food: 0.75, nature: 0.8, war: 1.1 },
  }[weather] || {};
}

function scaleMap(map, sizeMul, climateTilt, weatherTilt, extra) {
  const out = {};
  for (const [k, v] of Object.entries(map || {})) {
    const c = climateTilt[k] ?? 1;
    const w = weatherTilt[k] ?? 1;
    out[k] = +(v * sizeMul * c * w * extra).toFixed(3);
  }
  return out;
}
