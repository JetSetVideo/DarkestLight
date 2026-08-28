// All DOM UI: main menu, civ select, settings, Lexicon (filterable 3-per-row
// cards with rendered thumbnails), HUD with day/night clock & weather, side
// chronicle log, inspection panel, branching tech tree panel, build menu,
// messages and the end-of-game recap screen.
import * as THREE from 'three';
import { CIVS, CIV_KEYS, CLASSES, BUILDINGS, TECHS, FAVORS, JOB_LABEL } from './civs.js';
import { buildCatalog } from './models.js';
import { Creature, Animal, Monster, Building, ResourceNode } from './entities.js';
import { dnaString, dnaLociTable } from './entities.js';
import { GENES } from './dna.js';
import { fmtTime } from './util.js';
import { WEATHER_META } from './world.js';
import { resolveMatch, loadMatchDraft, saveMatchDraft } from './data/match.js';
import { traitsHtml } from './generation/traits.js';
import {
  detectPlatform, loadKeybinds, saveKeybinds, resetKeybinds,
  buildUserReport, downloadReport, KEYBIND_LABELS,
} from './platform.js';

const $ = (id) => document.getElementById(id);
const CAT_ICON = { unit: '🧍', animal: '🐾', monster: '👹', building: '🏛', flora: '🌿', object: '💎', spell: '✨' };

export class UI {
  constructor({ onStartGame, onQuitGame, onSelectTool, onSelectBuild, onCenterCamera, onKeybindsChange }) {
    this.onStartGame = onStartGame;
    this.onQuitGame = onQuitGame;
    this.onSelectTool = onSelectTool;
    this.onSelectBuild = onSelectBuild;
    this.onCenterCamera = onCenterCamera || (() => {});
    this.onKeybindsChange = onKeybindsChange || (() => {});
    this.settings = this.loadSettings();
    this.platform = detectPlatform();
    this.keybinds = loadKeybinds(this.platform.layout);
    this._listeningBind = null;
    this._pendingMode = null;
    this._pickedCiv = 'franks';
    this._galleryBuilt = false;
    this._inspected = null;
    this._logEntries = [];

    // ------- menu -------
    $('btn-battle').onclick = () => this.showCivSelect('battle');
    $('btn-construction').onclick = () => this.showCivSelect('construction');
    $('btn-story').onclick = () => this.msg('Story mode — the chronicles are still being written…');
    $('btn-gallery').onclick = () => this.showGallery();
    $('btn-settings').onclick = () => { this.renderPlatformBanner(); this.renderKeybinds(); this.showScreen('settings'); };
    $('btn-settings-back').onclick = () => { this.saveSettings(); this.showScreen('menu'); };
    $('btn-gallery-back').onclick = () => this.showScreen('menu');
    $('btn-end-menu').onclick = () => { this.showScreen('menu'); };
    $('btn-menu-ingame').onclick = () => { this.onQuitGame(); this.showScreen('menu'); };
    $('btn-civ-cancel').onclick = () => this.hideCivSelect();
    $('inspect-close').onclick = () => this.closeInspect();
    $('tech-close').onclick = () => $('tech-panel').classList.add('hidden');
    $('btn-tech').onclick = () => this.toggleTechPanel();
    $('ledger-close')?.addEventListener('click', () => $('ledger-panel').classList.add('hidden'));
    $('btn-ledger')?.addEventListener('click', () => this.openHearth());
    $('log-toggle').onclick = () => $('log-box').classList.toggle('hidden');
    $('btn-keybind-reset').onclick = () => {
      this.keybinds = resetKeybinds(this.platform.layout);
      this.onKeybindsChange(this.keybinds);
      this.renderKeybinds();
      this.msg(`Keybinds reset to ${this.platform.layout.toUpperCase()} defaults`);
    };
    $('btn-download-report').onclick = () => {
      const report = buildUserReport({ note: 'User-initiated support report' });
      downloadReport(report);
      this.msg('Report downloaded');
    };

    // civ select buttons
    const list = $('civ-list');
    for (const key of CIV_KEYS) {
      const civ = CIVS[key];
      const b = document.createElement('button');
      b.className = 'civ-btn';
      b.textContent = civ.name;
      b.style.setProperty('--civcolor', '#' + civ.color.toString(16).padStart(6, '0'));
      b.title = civ.desc;
      b.onclick = () => {
        this._pickedCiv = key;
        list.querySelectorAll('.civ-btn').forEach(el => el.classList.toggle('picked', el === b));
      };
      if (key === this._pickedCiv) b.classList.add('picked');
      list.appendChild(b);
    }

    $('btn-setup-start')?.addEventListener('click', () => {
      const match = this.collectMatch();
      if (!match) return;
      this.hideCivSelect();
      this.onStartGame(match);
    });
    $('setup-daylen')?.addEventListener('input', (e) => {
      const el = $('setup-daylen-val');
      if (el) el.textContent = `${e.target.value}s`;
    });
    $('setup-days')?.addEventListener('input', (e) => {
      const el = $('setup-days-val');
      if (el) el.textContent = e.target.value;
    });

    // civ filter options in Lexicon
    const fc = $('filter-civ');
    for (const key of CIV_KEYS) {
      const o = document.createElement('option');
      o.value = key; o.textContent = CIVS[key].name;
      fc.appendChild(o);
    }
    $('filter-category').onchange = () => this.filterGallery();
    $('filter-civ').onchange = () => this.filterGallery();
    $('filter-search').oninput = () => this.filterGallery();
    for (const tab of document.querySelectorAll('#lexicon-tabs .ltab')) {
      tab.onclick = () => {
        document.querySelectorAll('#lexicon-tabs .ltab').forEach(t => t.classList.remove('selected'));
        tab.classList.add('selected');
        const v = tab.dataset.tab;
        if ($('filter-category')) $('filter-category').value = v === 'object' ? 'object' : v;
        // "Divine" tab shows spells + objects
        this._lexTab = v;
        this.filterGallery();
      };
    }

    // settings inputs
    $('set-shadows').checked = this.settings.shadows;
    $('set-particles').checked = this.settings.particles;
    $('set-fog').checked = this.settings.fog;
    $('set-camspeed').value = this.settings.camspeed;
    $('set-matchlen').value = this.settings.matchlen;
    $('set-matchlen-val').textContent = this.settings.matchlen;
    $('set-matchlen').oninput = (e) => { $('set-matchlen-val').textContent = e.target.value; };

    // tools
    for (const btn of document.querySelectorAll('#hud-tools .tool')) {
      btn.onclick = () => {
        document.querySelectorAll('#hud-tools .tool').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        const tool = btn.dataset.tool;
        $('build-menu').classList.toggle('hidden', tool !== 'build');
        if (tool === 'build') this.renderBuildMenu();
        this.onSelectTool(tool);
      };
    }

    for (const [id, yields] of [['hud-food', 'food'], ['hud-wood', 'wood'], ['hud-rock', 'rock'], ['hud-metal', 'metal']]) {
      $(id)?.addEventListener('click', () => {
        if (!this._game) return;
        this._game.urgeGather('player', yields);
      });
    }

    // remappable key capture + in-game shortcuts
    window.addEventListener('keydown', (e) => this.onKeyDown(e));

    this.renderPlatformBanner();
    this.renderKeybinds();
    this.onKeybindsChange(this.keybinds);

    // launch toast with detected platform
    const hw = this.platform.isAppleSilicon ? 'Apple Silicon' : (this.platform.isMac ? 'Mac' : this.platform.platform);
    setTimeout(() => this.msg(
      `Detected ${this.platform.language} · ${hw} · ${this.platform.layout.toUpperCase()} keys`), 400);
  }

  renderPlatformBanner() {
    const el = $('platform-banner');
    if (!el) return;
    const p = this.platform;
    const hw = p.isAppleSilicon ? 'Apple Silicon (M-series likely)' : (p.isMac ? 'macOS' : p.platform);
    el.innerHTML = `<strong>Detected</strong><br>
      Language: ${p.language}<br>
      Hardware: ${hw} · ${p.cores || '?'} cores${p.memoryGiB ? ` · ~${p.memoryGiB} GiB` : ''}<br>
      Keyboard layout: <strong>${p.layout.toUpperCase()}</strong> (defaults applied; remappable below)<br>
      Screen: ${p.screen.w}×${p.screen.h} @${p.screen.dpr}x · ${p.timezone}`;
  }

  renderKeybinds() {
    const box = $('keybind-list');
    if (!box) return;
    box.innerHTML = '';
    for (const [id, label] of Object.entries(KEYBIND_LABELS)) {
      const row = document.createElement('div');
      row.className = 'keybind-row';
      const lab = document.createElement('span');
      lab.textContent = label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = (this.keybinds[id] || '?').toUpperCase();
      btn.dataset.bind = id;
      if (this._listeningBind === id) {
        btn.classList.add('listening');
        btn.textContent = '…';
      }
      btn.onclick = () => {
        this._listeningBind = id;
        this.renderKeybinds();
      };
      row.appendChild(lab);
      row.appendChild(btn);
      box.appendChild(row);
    }
  }

  onKeyDown(e) {
    const key = e.key.toLowerCase();
    if (this._listeningBind) {
      e.preventDefault();
      if (key !== 'escape') {
        this.keybinds[this._listeningBind] = key;
        saveKeybinds(this.keybinds);
        this.onKeybindsChange(this.keybinds);
      }
      this._listeningBind = null;
      this.renderKeybinds();
      return;
    }
    // ignore when typing in inputs
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    const b = this.keybinds;
    const toolMap = {
      [b.toolHand]: 'hand', [b.toolSpell]: 'spell', [b.toolPlant]: 'plant',
      [b.toolDig]: 'dig', [b.toolRaise]: 'raise', [b.toolBuild]: 'build',
    };
    if (toolMap[key] && !$('hud').classList.contains('hidden')) {
      const tool = toolMap[key];
      document.querySelectorAll('#hud-tools .tool').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.tool === tool);
      });
      $('build-menu').classList.toggle('hidden', tool !== 'build');
      if (tool === 'build') this.renderBuildMenu();
      this.onSelectTool(tool);
    }
    if (key === b.tech && !$('hud').classList.contains('hidden')) this.toggleTechPanel();
    if (key === b.log && !$('hud').classList.contains('hidden')) $('log-box').classList.toggle('hidden');
    if (key === b.cancel) {
      $('tech-panel').classList.add('hidden');
      this.closeInspect?.();
    }
  }

  // ---------------- settings ----------------
  loadSettings() {
    try {
      return Object.assign(
        { shadows: true, particles: true, fog: true, camspeed: 1.4, matchlen: 20 },
        JSON.parse(localStorage.getItem('dl-settings') || '{}'));
    } catch { return { shadows: true, particles: true, fog: true, camspeed: 1.4, matchlen: 20 }; }
  }
  saveSettings() {
    this.settings = {
      shadows: $('set-shadows').checked,
      particles: $('set-particles').checked,
      fog: $('set-fog').checked,
      camspeed: parseFloat($('set-camspeed').value),
      matchlen: parseInt($('set-matchlen').value, 10),
    };
    localStorage.setItem('dl-settings', JSON.stringify(this.settings));
  }

  // ---------------- screens ----------------
  showScreen(name) {
    for (const s of ['menu', 'settings', 'gallery', 'end']) $('screen-' + s).classList.add('hidden');
    $('hud').classList.add('hidden');
    $('inspect').classList.add('hidden');
    $('tech-panel').classList.add('hidden');
    $('ledger-panel')?.classList.add('hidden');
    if (name) $('screen-' + name)?.classList.remove('hidden');
    if (name === 'menu') this.hideCivSelect();
  }
  showHUD() {
    this.showScreen(null);
    $('hud').classList.remove('hidden');
  }
  // choosing a mode swaps the menu buttons for the match setup (with Cancel)
  showCivSelect(mode) {
    this._pendingMode = mode;
    $('menu-buttons').classList.add('hidden');
    $('civ-select').classList.remove('hidden');
    this.fillMatchForm(mode);
    const battle = mode === 'battle';
    $('setup-ai-row')?.classList.toggle('hidden', !battle);
    $('setup-days-row')?.classList.toggle('hidden', !battle);
    $('setup-victory')?.classList.toggle('hidden', !battle);
    const start = $('btn-setup-start');
    if (start) start.textContent = battle ? 'Begin battle' : 'Begin';
  }
  hideCivSelect() {
    $('civ-select').classList.add('hidden');
    $('menu-buttons').classList.remove('hidden');
  }

  fillMatchForm(mode) {
    const d = loadMatchDraft();
    const set = (id, val) => { const el = $(id); if (el) el.value = val; };
    set('setup-size', d.mapSize);
    set('setup-terrain', d.terrain);
    set('setup-climate', d.climate);
    set('setup-ai', String(mode === 'construction' ? 0 : d.aiCount));
    set('setup-weather', d.weather);
    const lock = $('setup-lockwx'); if (lock) lock.checked = !!d.lockWeather;
    set('setup-daylen', d.dayLength);
    const dlv = $('setup-daylen-val'); if (dlv) dlv.textContent = `${d.dayLength}s`;
    set('setup-days', Number.isFinite(d.days) ? d.days : 20);
    const dv = $('setup-days-val'); if (dv) dv.textContent = String(Number.isFinite(d.days) ? d.days : 20);
    const love = $('setup-vic-love'); if (love) love.checked = d.victory.love !== false;
    const wrath = $('setup-vic-wrath'); if (wrath) wrath.checked = d.victory.wrath !== false;
    const jud = $('setup-vic-judgement'); if (jud) jud.checked = d.victory.judgement !== false;
    if (d.seed) set('map-seed', d.seed);
    this._pickedCiv = d.playerCiv || this._pickedCiv;
    document.querySelectorAll('#civ-list .civ-btn').forEach((el, i) => {
      el.classList.toggle('picked', CIV_KEYS[i] === this._pickedCiv);
    });
  }

  collectMatch() {
    const mode = this._pendingMode || 'battle';
    const raw = {
      mode,
      playerCiv: this._pickedCiv || 'franks',
      mapSize: $('setup-size')?.value,
      terrain: $('setup-terrain')?.value,
      climate: $('setup-climate')?.value,
      aiCount: mode === 'construction' ? 0 : parseInt($('setup-ai')?.value || '1', 10),
      weather: $('setup-weather')?.value,
      lockWeather: !!$('setup-lockwx')?.checked,
      dayLength: parseInt($('setup-daylen')?.value || '60', 10),
      days: parseInt($('setup-days')?.value || '20', 10),
      seed: $('map-seed')?.value?.trim() || '',
      victory: {
        love: !!$('setup-vic-love')?.checked,
        wrath: !!$('setup-vic-wrath')?.checked,
        judgement: !!$('setup-vic-judgement')?.checked,
      },
    };
    const match = resolveMatch(raw);
    saveMatchDraft(match);
    return match;
  }

  // ---------------- messages & chronicle ----------------
  msg(text, pos) {
    if (!text) return;
    // transient toast
    const box = $('hud-msg');
    const div = document.createElement('div');
    div.className = 'msg';
    div.textContent = text;
    box.appendChild(div);
    setTimeout(() => div.remove(), 4200);
    while (box.children.length > 4) box.firstChild.remove();
    // permanent chronicle entry (click → jump camera to the event)
    const g = this._game;
    this._logEntries.push({ text, pos: pos || null, t: g ? g.elapsed : 0 });
    if (this._logEntries.length > 60) this._logEntries.shift();
    this.renderLog();
  }
  renderLog() {
    const el = $('log-entries');
    if (!el) return;
    el.innerHTML = '';
    for (let i = this._logEntries.length - 1; i >= 0; i--) {
      const e = this._logEntries[i];
      const div = document.createElement('div');
      div.className = 'log-entry' + (e.pos ? ' locatable' : '');
      div.innerHTML = `<span class="lt">${fmtTime(e.t)}</span>${e.text}`;
      if (e.pos) div.onclick = () => this.onCenterCamera(e.pos);
      el.appendChild(div);
    }
  }
  clearLog() { this._logEntries = []; this.renderLog(); }

  // ---------------- HUD ----------------
  updateHUD(game) {
    if (!game) return;
    const st = game.state.player;
    $('hud-food').textContent = `🍖 ${Math.floor(st.food)}`;
    $('hud-wood').textContent = `🪵 ${Math.floor(st.wood)}`;
    const rockEl = $('hud-rock'), metalEl = $('hud-metal');
    if (rockEl) rockEl.textContent = `🪨 ${Math.floor(st.rock || 0)}`;
    if (metalEl) metalEl.textContent = `⚙️ ${Math.floor(st.metal || 0)}`;
    $('hud-pop').textContent = `👥 ${game.popOf('player')}/${game.popCap('player')}`;
    $('hud-dp').textContent = `✦ ${Math.floor(st.dp)}`;
    $('hud-timer').textContent = game.timeLeft === Infinity ? fmtTime(game.elapsed) : fmtTime(game.timeLeft);
    const cy = game.cycles;
    // warcraft-3-style clock: sun & moon ride opposite ends of a rotating dial
    $('clock-dial').style.transform = `rotate(${(cy.dayFrac - 0.25) * 360}deg)`;
    $('clock-sun').style.transform = `rotate(${-(cy.dayFrac - 0.25) * 360}deg)`;
    $('clock-moon').style.transform = `rotate(${-(cy.dayFrac - 0.25) * 360}deg)`;
    $('clock-moon').style.opacity = cy.moonOut ? 1 : 0.25;
    const wm = WEATHER_META[cy.weather] || WEATHER_META.sunny;
    const wx = $('clock-wx');
    if (wx) wx.textContent = wm.icon;
    const dayEl = $('clock-day');
    if (dayEl) dayEl.textContent = String((cy.day || 0) + 1);
    const clock = $('clock');
    if (clock) clock.title = `${wm.label} · Day ${(cy.day || 0) + 1} · ${cy.season}`;
    $('hud-weather') && ($('hud-weather').textContent = wm.icon);
    const faith = game.faithLevel('player');
    const cal = game.calendarInfo?.() || { label: cy.isNight ? 'Night' : 'Day', stanceLabel: 'Indifferent' };
    const hudWx = $('hud-weather');
    if (hudWx) {
      hudWx.title = wm.label + ` · Faith ${Math.round(faith * 100)}%` +
        (cy.isNight && cy.moonOut ? ' · moonlit night' : cy.isNight ? ' · moonless night' : '');
    }
    $('hud-season').textContent = `${cy.season} · ${cal.label} · ${cy.isNight ? (cy.moonOut ? 'Moonlit night' : 'Dark night') : 'Day'} ${cy.day + 1} · ${wm.label} · Faith ${Math.round(faith * 100)}%`;
    const stanceEl = $('hud-stance');
    if (stanceEl) {
      const urge = cal.urge;
      stanceEl.textContent = urge
        ? `Urge ${urge.yields} ${Math.ceil(urge.ttl)}s · ${cal.stanceLabel}`
        : cal.stanceLabel;
      stanceEl.title = 'Peoples drift toward harmony, opposition, or indifference across days';
    }
    for (const [id, y] of [['hud-food', 'food'], ['hud-wood', 'wood'], ['hud-rock', 'rock'], ['hud-metal', 'metal']]) {
      $(id)?.classList.toggle('urging', !!(cal.urge && cal.urge.yields === y));
    }
    const loop = game.loopStatus?.() || {};
    const goalEl = $('hud-goal');
    const flockEl = $('hud-flock');
    const loveEl = $('hud-love');
    const questEl = $('hud-quest');
    const scoreEl = $('hud-score');
    if (goalEl) goalEl.textContent = loop.fantasy || (game.mode === 'battle' ? 'Be their god' : 'Tend the island');
    if (flockEl) {
      flockEl.textContent = game.mode === 'battle' && game.match?.pvp
        ? `Flock ${loop.flock?.[0] ?? 0} vs ${loop.flock?.[1] ?? 0}`
        : `Flock ${loop.flock?.[0] ?? game.popOf('player')}`;
    }
    const pathEl = $('hud-path');
    if (pathEl) {
      const p = loop.path || game.dominantPath?.('player') || 'nature';
      pathEl.textContent = `Path ${p}`;
      pathEl.title = 'The path your people are taking — shaped by what you plant, wreck and raise';
    }
    const loveWrap = $('hud-love-wrap');
    if (loveEl) {
      if (game.mode === 'battle' && game.match?.pvp) {
        const pct = Math.round((loop.love || 0) * 100);
        loveEl.textContent = `Love ${pct}%`;
        loveEl.classList.toggle('hot', pct >= 45);
        if (loveWrap) loveWrap.style.display = '';
      } else if (loveWrap) {
        loveWrap.style.display = 'none';
      }
    }
    if (questEl) questEl.textContent = loop.questLine || (game.mode === 'battle' ? '—' : 'No clock · shape freely');
    if (scoreEl) {
      if (game.mode === 'battle' && game.match?.pvp) {
        const [pv, ev] = loop.vp || [0, 0];
        scoreEl.textContent = `VP ${pv}–${ev}`;
        scoreEl.classList.toggle('ahead', pv > ev);
        scoreEl.classList.toggle('behind', pv < ev);
      } else if (game.mode === 'battle') {
        const [pv] = loop.vp || [0];
        scoreEl.textContent = `VP ${pv}`;
        scoreEl.classList.remove('ahead', 'behind');
      } else {
        scoreEl.textContent = '';
        scoreEl.classList.remove('ahead', 'behind');
      }
    }
    const align = game.alignmentInfo?.();
    const alignEl = $('hud-align');
    if (alignEl && align) alignEl.textContent = align.quadrantLabel || align.label;
    if (game.paused && game.focusQueue?.length) {
      const q = $('hud-focusq');
      if (q) q.textContent = `Focus ×${game.focusQueue.length}`;
    } else {
      const q = $('hud-focusq');
      if (q) q.textContent = '';
    }
    if (this._inspected) this.renderInspect(game, this._inspected);
    $('ledger-panel')?.classList.add('hidden');
  }

  openHearth() {
    const game = this._game;
    const home = game?.homeOf?.('player');
    if (home) this.inspect(game, home);
  }

  toggleLedger() {
    this.openHearth();
  }

  _preserveFolds(el, html) {
    const open = [...el.querySelectorAll('details.fold')].filter(d => d.open).map(d => d.dataset.fold);
    el.innerHTML = html;
    for (const id of open) {
      const d = el.querySelector(`details[data-fold="${id}"]`);
      if (d) d.open = true;
    }
  }

  ledgerFoldHtml(game) {
    const s = game.ledgerStats();
    const align = game.alignmentInfo();
    const cal = game.calendarInfo?.() || { label: '—', stanceLabel: 'Indifferent', stance: 0 };
    const culture = game.culture?.player;
    const medGenes = ['speed', 'strength', 'intelligence', 'aggression', 'faithAffinity', 'swim', 'fertility', 'skinTone'];
    const bars = medGenes.map(g => {
      const v = s.medians[g] ?? 0.5;
      return `<div class="kv"><b>${g}</b><span>${Math.round(v * 100)}</span></div>
        <div class="bar"><i style="width:${Math.round(v * 100)}%"></i></div>`;
    }).join('');
    const races = Object.entries(s.races).map(([k, n]) =>
      `<div class="kv"><b>${k}</b><span>${n}</span></div>`).join('') || '<div class="kv"><b>—</b><span>0</span></div>';
    return `
      <div class="kv"><b>Alignment</b><span>${align.quadrantLabel || align.label}</span></div>
      <div class="kv"><b>Peoples</b><span>${cal.stanceLabel}</span></div>
      <div class="kv"><b>Hybrids</b><span>${s.hybrids}</span></div>
      <div class="kv"><b>Flora / Fauna</b><span>${s.flora} / ${s.fauna}</span></div>
      <div class="kv"><b>Culture</b><span>${culture ? `${culture.symbol} ${culture.style}` : '—'}</span></div>
      <h4>Races</h4>${races}
      <h4>Median DNA</h4>${bars}`;
  }

  renderLedger(game) {
    const el = $('ledger-body');
    if (!el || !game) return;
    el.innerHTML = this.ledgerFoldHtml(game);
  }

  // ---------------- inspection ----------------
  inspect(game, ent) {
    if (!ent) { this.closeInspect(); return; }
    if (ent instanceof Creature && ent.side !== 'player') {
      this.msg(`${ent.name} does not worship you… yet`);
      return;
    }
    this._inspected = ent;
    game.setSelected(ent); // gold ring
    $('inspect').classList.remove('hidden');
    this.renderInspect(game, ent);
  }
  _paintPortrait(canvas, ent) {
    if (!canvas || !ent) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#1a2030';
    ctx.fillRect(0, 0, w, h);
    const skinT = ent.dna?.skinTone ?? 0.5;
    const hairT = ent.dna?.hairTone ?? 0.5;
    const r = Math.round(80 + skinT * 120);
    const g = Math.round(55 + skinT * 90);
    const b = Math.round(40 + skinT * 70);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.48, 16, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgb(${Math.round(30 + hairT * 80)},${Math.round(22 + hairT * 40)},${Math.round(18 + hairT * 30)})`;
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.32, 17, 10, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1a1410';
    ctx.beginPath(); ctx.arc(w / 2 - 6, h * 0.48, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w / 2 + 6, h * 0.48, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3a2a22';
    ctx.beginPath(); ctx.moveTo(w / 2 - 5, h * 0.62); ctx.quadraticCurveTo(w / 2, h * 0.68, w / 2 + 5, h * 0.62); ctx.stroke();
  }

  closeInspect() {
    this._inspected = null;
    this._game?.setSelected(null);
    $('inspect').classList.add('hidden');
  }
  renderInspect(game, ent) {
    const el = $('inspect-body');
    const kv = (k, v) => `<div class="kv"><b>${k}</b><span>${v}</span></div>`;
    const bar = (v) => `<div class="bar"><i style="width:${Math.round(v * 100)}%"></i></div>`;

    if (ent instanceof Creature) {
      if (!game.creatures.includes(ent)) { this.closeInspect(); return; }
      const job = JOB_LABEL[ent.cls] || CLASSES[ent.cls].name;
      const lover = ent.lover && game.creatures.includes(ent.lover) ? ent.lover.name
        : ent.family?.spouse && game.creatures.includes(ent.family.spouse) ? ent.family.spouse.name : null;
      const xpLine = ['gather', 'hunt', 'fight', 'build', 'fish']
        .filter(k => (ent.jobXp?.[k] || 0) > 0.5)
        .map(k => `${k} ${ent.jobLevel(k)}`)
        .join(' · ');
      const carryBits = [];
      if (ent.carrying.food) carryBits.push(`🍖${Math.floor(ent.carrying.food)}`);
      if (ent.carrying.wood) carryBits.push(`🪵${Math.floor(ent.carrying.wood)}`);
      if (ent.carrying.rock) carryBits.push(`🪨${Math.floor(ent.carrying.rock)}`);
      if (ent.carrying.metal) carryBits.push(`⚙️${Math.floor(ent.carrying.metal)}`);
      this._preserveFolds(el, `
        <div class="portrait-row">
          <canvas class="portrait" width="56" height="68" id="unit-portrait"></canvas>
          <div>
            <h3 class="inspect-name">${ent.name}<span class="job-tag">${job}</span></h3>
            <div class="titleline">${Math.floor(ent.age)}y · ${ent.lifeStage} · ${ent.sex === 'F' ? '♀' : '♂'}</div>
            ${lover ? kv('Loves', lover) : ''}
            ${xpLine ? `<div class="xp-row">${xpLine}</div>` : ''}
            ${carryBits.length ? kv('Carrying', carryBits.join(' ')) : ''}
            ${kv('Doing', ent.task === 'sleep' ? 'sleeping' : ent.task)}
            ${ent.traits ? traitsHtml(ent.traits) : ''}
          </div>
        </div>
        <details class="fold" data-fold="faith">
          <summary>Faith</summary>
          ${kv('Toward you', ent.attitudeToward('player') + ` (${Math.round(ent.beliefs.player)})`)}
        </details>
        <details class="fold" data-fold="dna">
          <summary>DNA</summary>
          <div class="dna">${dnaString(ent.genome || ent.dna)}</div>
          <div class="dna muted">${dnaLociTable(ent.genome, 12)}</div>
        </details>`);
      this._paintPortrait($('unit-portrait'), ent);
    } else if (ent instanceof Building) {
      if (!game.buildings.includes(ent)) { this.closeInspect(); return; }
      const def = BUILDINGS[ent.type];
      if (ent.type === 'campfire') {
        const side = ent.side;
        const pop = game.popOf(side);
        const health = game.tribeHealth(side);
        const label = health > 0.7 ? '🔥 Thriving — the flame burns tall and golden'
          : health > 0.35 ? '🔥 Stable — a steady orange fire'
          : '🔥 Struggling — the embers are turning red';
        const jobs = {};
        const emotions = {};
        let belief = 0;
        for (const c of game.creatures) {
          if (c.side !== side) continue;
          const j = JOB_LABEL[c.cls] || c.cls;
          jobs[j] = (jobs[j] || 0) + 1;
          emotions[c.emotion] = (emotions[c.emotion] || 0) + 1;
          belief += c.beliefs[side];
        }
        this._preserveFolds(el, `
          <h3>Hearth — ${CIVS[game.civOf(side)].name}</h3>
          <div class="titleline">${label}</div>
          <h4>Tribe</h4>${bar(health)}
          ${kv('People', `${pop} / ${game.popCap(side)}`)}
          ${kv('Circle', `${pop} stones · ${Math.max(0, game.popCap(side) - pop)} empty to the age`)}
          ${kv('Hearth fuel', `${Math.round(ent.fuel || 0)}`)}
          ${kv('Faith', Math.round(game.faithLevel(side) * 100) + '%')}
          ${kv('Age', game.eraOf?.(side) || 'Stone')}
          <h4>Work</h4>
          ${Object.entries(jobs).map(([k, v]) => kv(k, v)).join('') || '<div class="ach">nobody left</div>'}
          <details class="fold" data-fold="hearts">
            <summary>Hearts</summary>
            ${Object.entries(emotions).map(([k, v]) => kv(k, v)).join('')}
            ${kv('Devotion', pop ? Math.round(belief / pop) : 0)}
          </details>
          <details class="fold" data-fold="people">
            <summary>People &amp; DNA</summary>
            ${this.ledgerFoldHtml(game)}
          </details>
          <h4>Hearth</h4>${bar(ent.hp / ent.maxHp)}`);
        return;
      }
      const deps = game.creatures
        .filter(c => c.side === ent.side)
        .filter(c => ent.type === 'farm' ? c.cls === 'farmer' :
          ent.type === 'barracks' ? c.cls === 'knight' :
          ent.type === 'temple' ? c.cls === 'philosopher' : false)
        .slice(0, 8);
      el.innerHTML = `
        <h3>${def.name}${ent.constructing ? ' (building…)' : ''}</h3>
        ${kv('Role', def.role || '—')}
        ${kv('Allegiance', ent.side === 'player' ? 'Your civilization' : 'Enemy civilization')}
        ${ent.constructing ? kv('Progress', Math.round(ent.buildProgress / ent.buildNeeded * 100) + '%') + kv('Workers', ent.workers.size) : ''}
        <h4>Institutional intent</h4>
        <div style="font-size:13px;color:var(--dim)">“${def.intent}”</div>
        <h4>Condition</h4>${bar(ent.hp / ent.maxHp)}
        ${kv('HP', `${Math.ceil(ent.hp)}/${ent.maxHp}`)}
        ${ent.traits ? traitsHtml(ent.traits) : ''}
        <h4>Depends on it</h4>
        ${deps.length ? deps.map(c => `<div class="ach done">${c.name} — ${CLASSES[c.cls].name}, ${c.task}</div>`).join('') : '<div class="ach">no one right now</div>'}`;
    } else if (ent instanceof Monster) {
      el.innerHTML = `
        <h3>${ent.type[0].toUpperCase() + ent.type.slice(1)}</h3>
        ${kv('Nature', 'mythical — does not age')}
        ${kv('Behavior', 'territorial predator')}
        <h4>Health</h4>${bar(ent.hp / ent.maxHp)}`;
    } else if (ent instanceof Animal) {
      const behavior = ent.type === 'snake' ? 'slithers about, bites the careless'
        : ent.type === 'fish' ? 'schools in the waters, sometimes leaps'
        : 'roams, fears the divine hand';
      el.innerHTML = `
        <h3>${ent.type[0].toUpperCase() + ent.type.slice(1)}</h3>
        ${kv('Behavior', behavior)}
        ${kv('HP', Math.ceil(ent.hp))}
        ${ent.traits ? traitsHtml(ent.traits) : ''}`;
    } else if (ent instanceof ResourceNode) {
      el.innerHTML = `
        <h3>${ent.kind[0].toUpperCase() + ent.kind.slice(1)}</h3>
        ${kv('Yields', ent.yields)}
        ${ent.kind === 'tree' ? kv('Growth', Math.round(ent.growth / 1.35 * 100) + '%') + kv('Grains', ent.grains || '—') : ''}
        ${kv('Remaining', Math.ceil(ent.amount))}
        ${ent.traits ? traitsHtml(ent.traits) : ''}
        <button class="hbtn" id="urge-node" style="margin-top:10px">Urge tribe to harvest (8 ✦)</button>`;
      $('urge-node')?.addEventListener('click', () => {
        game.urgeGather('player', ent.yields, { node: ent, x: ent.pos.x, z: ent.pos.z });
      });
    } else {
      el.innerHTML = `<h3>Ancient Relic</h3><div class="ach">Walk a follower close to claim +100 ✦</div>`;
    }
  }

  // ---------------- build menu ----------------
  renderBuildMenu() {
    const el = $('build-menu');
    el.innerHTML = '';
    const g = this._game;
    for (const [key, def] of Object.entries(BUILDINGS)) {
      if (key === 'campfire') continue;
      const b = document.createElement('button');
      const free = g && g.mode === 'construction';
      const cost = free ? '(free)' :
        `(🪵${def.wood || 0}${def.rock ? ` 🪨${def.rock}` : ''}${def.metal ? ` ⚙️${def.metal}` : ''}${def.dp ? ` ✦${def.dp}` : ''})`;
      b.textContent = `${def.name} ${cost}`;
      b.title = `${def.desc} · role: ${def.role || '—'}` + (def.tech ? ` — requires ${def.tech}` : '');
      b.disabled = g ? !g.canBuild('player', key) : false;
      b.onclick = () => this.onSelectBuild(key);
      el.appendChild(b);
    }
  }
  attachGame(game) { this._game = game; if (game) this.clearLog(); }

  // ---------------- tech tree panel ----------------
  toggleTechPanel() {
    const p = $('tech-panel');
    if (p.classList.contains('hidden')) { p.classList.remove('hidden'); this.renderTechPanel(); }
    else p.classList.add('hidden');
  }
  renderTechPanel() {
    const g = this._game;
    if (!g) return;
    const st = g.state.player;
    const el = $('tech-body');
    const era = g.eraOf?.('player') || 'Stone';
    const techs = g.techsFor('player');
    const tiers = [...new Set(techs.map(t => t.tier))].sort((a, b) => a - b);
    const tierName = ['Stone Age', 'Settlement', 'Craft', 'Mastery', 'Legacy'];

    let html = `<div class="era-banner">${era} Age — spend ✦ down a branch</div><div class="tech-tree">`;
    for (const tier of tiers) {
      html += `<div class="tech-tier"><div class="tier-label">${tierName[tier] || 'Era ' + tier}</div>`;
      for (const t of techs.filter(x => x.tier === tier)) {
        const owned = !!st.techs[t.key];
        const lockedByChoice = t.excludes && st.techs[t.excludes];
        const reqsOk = t.req.every(r => st.techs[r]);
        const achOk = g.achievementDone('player', t);
        const canUnlock = !owned && !lockedByChoice && reqsOk && achOk && st.dp >= t.dp;
        const cls = owned ? 'owned' : lockedByChoice ? 'locked-choice' : !reqsOk ? 'locked' : '';
        html += `
          <div class="tech-item ${cls}">
            <div class="tname">${t.civ ? '★ ' : ''}${t.name} — ${t.dp} ✦</div>
            <div class="tdesc">${t.desc}</div>
            ${t.req.length ? `<div class="treq">requires: ${t.req.map(r => TECHS.find(x => x.key === r)?.name).join(', ')}</div>` : ''}
            ${t.excludes ? `<div class="treq choice">⚖ either/or with ${TECHS.find(x => x.key === t.excludes)?.name}</div>` : ''}
            ${t.civ ? `<div class="treq">exclusive to the ${CIVS[t.civ].name}</div>` : ''}
            <div class="ach ${achOk ? 'done' : ''}">${achOk ? '✓' : '○'} ${t.achDesc}</div>
            ${owned ? '<div class="ach done">✓ Unlocked</div>'
              : lockedByChoice ? '<div class="ach">✗ Path not taken</div>'
              : `<button data-tech="${t.key}" ${!canUnlock ? 'disabled' : ''}>Unlock</button>`}
          </div>`;
      }
      html += '</div>';
    }
    html += '</div>';

    html += '<h4 style="margin-top:18px">Divine favors</h4>';
    for (const f of FAVORS) {
      const active = g.favorActive('player', f.key);
      html += `
        <div class="tech-item ${active ? 'owned' : ''}">
          <div class="tname">${f.name} — ${f.dp} ✦</div>
          <div class="tdesc">${f.desc}</div>
          ${active ? `<div class="ach done">✓ Active (${Math.ceil(g.favors.player[f.key])}s)</div>`
            : `<button data-favor="${f.key}" ${st.dp < f.dp ? 'disabled' : ''}>Invoke</button>`}
        </div>`;
    }
    el.innerHTML = html;
    for (const b of el.querySelectorAll('button[data-tech]'))
      b.onclick = () => { g.unlockTech('player', b.dataset.tech); this.renderTechPanel(); };
    for (const b of el.querySelectorAll('button[data-favor]'))
      b.onclick = () => { g.buyFavor('player', b.dataset.favor); this.renderTechPanel(); };
  }

  // ---------------- Lexicon ----------------
  showGallery() {
    this.showScreen('gallery');
    if (!this._galleryBuilt) {
      this.buildGallery();
      this._galleryBuilt = true;
    }
  }
  buildGallery() {
    const catalog = buildCatalog();
    const W = 320, H = 200;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(W, H);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141824);
    const cam = new THREE.PerspectiveCamera(38, W / H, 0.1, 100);
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const dir = new THREE.DirectionalLight(0xfff3d8, 2.2);
    dir.position.set(3, 5, 4);
    scene.add(dir);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: 0x1d2333 }));
    scene.add(floor);

    const grid = $('gallery-grid');
    grid.innerHTML = '';
    for (const item of catalog) {
      const model = item.factory();
      scene.add(model);
      const bb = new THREE.Box3().setFromObject(model);
      const size = bb.getSize(new THREE.Vector3());
      const center = bb.getCenter(new THREE.Vector3());
      const r = Math.max(size.x, size.y, size.z);
      cam.position.set(center.x + r * 1.6, center.y + r * 1.1, center.z + r * 1.9);
      cam.lookAt(center);
      renderer.render(scene, cam);
      const src = renderer.domElement.toDataURL('image/png');
      scene.remove(model);

      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.category = item.category;
      card.dataset.civ = item.civ;
      card.dataset.name = item.name.toLowerCase();
      const civColor = item.civ !== 'all' ? '#' + CIVS[item.civ].color.toString(16).padStart(6, '0') : 'var(--gold)';
      card.style.setProperty('--accent', civColor);
      const stats = Object.entries(item.stats)
        .map(([k, v]) => `<div class="st"><b>${k}</b><span>${v}</span></div>`).join('');
      const geneList = item.category === 'flora'
        ? ['vigor', 'branch', 'trunk', 'height', 'moistureAffinity', 'heatTolerance', 'coldTolerance']
        : (item.category === 'unit' || item.category === 'animal') ? GENES : null;
      const geneRows = geneList
        ? geneList.map(g => `<div class="gene"><b>${g}</b><span>0–9 ×4</span></div>`).join('')
        : stats;
      card.innerHTML = `
        <div class="card-inner">
          <div class="card-front">
            <div class="card-img">
              <img src="${src}" alt="${item.name}">
              <span class="card-cat">${CAT_ICON[item.category] || '·'} ${item.category}</span>
            </div>
            <div class="card-body">
              <div class="card-name">${item.name}</div>
              <div class="card-tags">${item.civ !== 'all' ? CIVS[item.civ].name : 'All civilizations'}</div>
              <div class="card-stats">${stats}</div>
            </div>
          </div>
          <div class="card-back">
            <div class="card-name">${item.name} · DNA</div>
            ${geneRows}
            <p class="dna">Age, calories and task XP shift these loci over generations.</p>
          </div>
        </div>`;
      card.onclick = () => card.classList.toggle('flipped');
      grid.appendChild(card);
    }
    renderer.dispose();
  }
  filterGallery() {
    const tab = this._lexTab || $('filter-category')?.value || 'all';
    const civ = $('filter-civ').value;
    const q = $('filter-search').value.toLowerCase();
    for (const card of $('gallery-grid').children) {
      const c = card.dataset.category;
      let okCat = tab === 'all' || c === tab;
      if (tab === 'object') okCat = c === 'object' || c === 'spell';
      if (tab === 'animal') okCat = c === 'animal' || c === 'monster';
      const okCiv = civ === 'all' || card.dataset.civ === civ || card.dataset.civ === 'all';
      const okQ = !q || card.dataset.name.includes(q);
      card.style.display = okCat && okCiv && okQ ? '' : 'none';
    }
  }

  // ---------------- end recap ----------------
  showEnd(result) {
    this.showScreen('end');
    const pathTitle = {
      love: result.won ? 'VICTORY · Love' : 'DEFEAT',
      wrath: result.won ? 'VICTORY · Wrath' : 'DEFEAT',
      judgement: result.won ? 'VICTORY · Judgement' : 'DEFEAT · Judgement',
      fallen: 'DEFEAT',
    };
    $('end-title').textContent = pathTitle[result.path] || (result.won ? 'VICTORY' : 'DEFEAT');
    $('end-title').style.color = result.won ? 'var(--gold)' : '#c0504d';
    const st = result.state, es = result.enemyState;
    const bd = result.breakdown;
    const row = (label, a, b) => `
      <div class="recap-row"><span class="rl">${label}</span><span class="rv you">${a}</span><span class="rv foe">${b}</span></div>`;
    const vpRows = bd ? `
      ${row('Victory points', result.vp ?? bd.player.total, result.enemyVp ?? bd.enemy.total)}
      ${row('Land held', `${bd.player.landPct}%`, `${bd.enemy.landPct}%`)}
      ${row('Era', bd.player.era, bd.enemy.era)}
      ${row('Faith shrines', bd.player.faithStructures, bd.enemy.faithStructures)}
      ${row('Quest VP', bd.player.questVP, bd.enemy.questVP)}` : row('Score', result.score, result.enemyScore);
    $('end-body').innerHTML = `
      <p style="color:var(--dim);margin-bottom:14px">${result.how}</p>
      <div class="recap-row head"><span class="rl"></span><span class="rv you">You</span><span class="rv foe">Enemy</span></div>
      ${vpRows}
      ${row('Population', result.pop, result.enemyPop)}
      ${row('Births', st.ach.births, es.ach.births)}
      ${row('Deaths', st.deaths, es.deaths)}
      ${row('Kills', st.kills, es.kills)}
      ${row('Conversions', st.conversions, es.conversions)}
      ${row('Technologies', Object.keys(st.techs).length, Object.keys(es.techs).length)}
      ${row('Food gathered', Math.floor(st.ach.food), Math.floor(es.ach.food))}
      ${row('Wood gathered', Math.floor(st.ach.wood), Math.floor(es.ach.wood))}
      ${row('Spells cast', st.ach.spells, es.ach.spells)}
      ${row('Relics found', st.ach.relics, es.ach.relics)}
      <div class="chart-label">Population over time</div>`;
    this.drawEndChart(result.samples || []);
  }
  drawEndChart(samples) {
    const cv = $('end-chart');
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (samples.length < 2) return;
    const maxPop = Math.max(4, ...samples.map(s => Math.max(s.p, s.e)));
    const maxT = samples[samples.length - 1].t || 1;
    const X = (t) => 30 + (t / maxT) * (cv.width - 40);
    const Y = (v) => cv.height - 18 - (v / maxPop) * (cv.height - 30);
    // axes
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.moveTo(30, 6); ctx.lineTo(30, cv.height - 18); ctx.lineTo(cv.width - 8, cv.height - 18); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '10px monospace';
    ctx.fillText(String(maxPop), 6, 12);
    ctx.fillText('0', 18, cv.height - 16);
    ctx.fillText(fmtTime(maxT), cv.width - 44, cv.height - 4);
    const line = (key, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      samples.forEach((s, i) => { const x = X(s.t), y = Y(s[key]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
    };
    line('p', '#f5c518');
    line('e', '#c0504d');
    ctx.fillStyle = '#f5c518'; ctx.fillText('You', 40, 14);
    ctx.fillStyle = '#c0504d'; ctx.fillText('Enemy', 70, 14);
  }
}
