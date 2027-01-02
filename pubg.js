/* =========================================================
   PUBG Custom Squad & Kill/Damage Race Manager
   - 3v3 / 4v4 Team Balancer (Direct Pair + Fix + Handicap Balance)
   - Animated Draw Modes (Supply Drop / Roulette / Instant)
   - Round-by-Round Damage/Kill Race Scoreboard + Arithmetic Parser
   - Discord Chat Copy-Paste Parser + Top 10 Penalty Waiver + Chicken Bonus
   - Shared Firebase Roster (lol_rooms/main/roster) & PUBG Room Sync
   ========================================================= */

const STORAGE_KEYS = {
  PLAYERS: 'pubg_balancer_players_v1',
  PAIRS: 'pubg_balancer_pairs_v1',
  SETTINGS: 'pubg_balancer_settings_v1',
  CURRENT_MATCH: 'pubg_balancer_match_v1',
  RACE: 'pubg_balancer_race_v1',
  HISTORY: 'pubg_balancer_history_v1',
  CLOUD: 'pubg_balancer_cloud_v1',
  ROSTER_CACHE: 'pubg_balancer_roster_cache_v1',
};

const DEFAULT_FIREBASE_URL = 'https://lol-teammanager-cfab6-default-rtdb.asia-southeast1.firebasedatabase.app';
const DEFAULT_ROOM_ID = 'main';

// Default PUBG handicaps & common nicknames/aliases
const DEFAULT_HANDICAPS = [
  { canonical: '최혁준', aliases: ['혁준', '최혁준', 'futuremalbo', 'onlynewjeans'], pubgName: 'onlynewjeans', dmg: -200, kill: -2 },
  { canonical: '남경민', aliases: ['경민', '남경민', 'turbulence', '과거에 사는 사람', 'bolleyea'], pubgName: 'bolleyea', dmg: -100, kill: -1 },
  { canonical: '이진우', aliases: ['진우', '이진우', 'qpwksnekd', 'RulinS'], pubgName: 'RulinS', dmg: -100, kill: -1 },
  { canonical: '이루하', aliases: ['루하', '이루하', 'dallgomyee'], pubgName: 'dallgomyee', dmg: -50, kill: -1 },
  { canonical: '송보민', aliases: ['보민', '뽀민', '뽀민이', '송보민', 'Akapne', 'Welcome-BangSoo'], pubgName: 'Welcome-BangSoo', dmg: -200, kill: -2 },
  { canonical: '윤도현', aliases: ['도현', '윤도현', '기본에충실', 'sdktjs-sdko'], pubgName: 'sdktjs-sdko', dmg: -200, kill: -2 },
  { canonical: '임동윤', aliases: ['동윤', '임동윤', '생쇼메이커', 'hahahahaha627'], pubgName: 'hahahahaha627', dmg: -100, kill: -1 },
  { canonical: '오승민', aliases: ['승민', '오승민', '큰나무아래', 'sGch-_9s'], pubgName: 'sGch-_9s', dmg: -50, kill: -1 },
  { canonical: '전재영', aliases: ['재영', '전재영', 'A_hyeon_0411'], pubgName: 'A_hyeon_0411', dmg: -200, kill: -1 },
  { canonical: '전민규', aliases: ['민규', '전민규', '은지폭주'], dmg: 0, kill: 0 },
  { canonical: '이호형', aliases: ['호형', '이호형', '호디악'], dmg: 0, kill: 0 },
  { canonical: '배진환', aliases: ['진환', '배진환', 'YKKZ'], dmg: 0, kill: 0 },
  { canonical: '이형진', aliases: ['형진', '이형진', '나의 모든 이들에게'], dmg: 0, kill: 0 },
  { canonical: '황인규', aliases: ['인규', '황인규', '렝가합니'], dmg: 0, kill: 0 },
];

const DEFAULT_SETTINGS = {
  teamSize: 4, // 3 (3v3) or 4 (4v4)
  raceMode: 'DAMAGE', // 'DAMAGE' | 'KILL'
  balanceMode: 'HANDICAP_BALANCE', // 'HANDICAP_BALANCE' | 'RANDOM'
  targetScoreDamage: 10000,
  targetScoreKill: 50,
  chickenBonusDamage: 500,
  chickenBonusKill: 5,
  top10Waive: true,
  preventRepeat: true,
  soundEnabled: true,
  drawStyle: 'SUPPLY_DROP', // 'SUPPLY_DROP' | 'ROULETTE' | 'INSTANT'
};

const state = {
  mainView: 'arena', // 'arena' | 'history'
  players: [], // { id, name, dmgHandicap, killHandicap, fixTeam: 'NONE'|'A'|'B', active: true }
  pairs: [], // { id, aId, bId }
  roster: [], // shared LoL/PUBG roster from lol_rooms/main/roster
  settings: { ...DEFAULT_SETTINGS },
  currentMatch: null, // { teamA: [...], teamB: [...], metrics, createdAt }
  race: {
    teamExprA: '',
    teamExprB: '',
  },
  opggTracker: {
    appliedMatchIds: [],
    lastSyncAt: 0,
    lastError: '',
    recentMatches: [],
  },
  history: [], // saved race summaries
  cloud: {
    url: DEFAULT_FIREBASE_URL,
    roomId: DEFAULT_ROOM_ID,
    discordWebhook: '',
    status: 'offline', // 'offline' | 'syncing' | 'connected' | 'error'
    lastSyncAt: null,
    updatedAt: 0,
  },
  ui: {
    pairingSourceId: null,
    selectedSlot: null, // { team: 'A'|'B', idx }
    lastMatchSignature: '',
    drawCancelToken: null,
    isDrawing: false,
  },
};

// =========================================================
// DOM References
// =========================================================
const $ = (id) => document.getElementById(id);

const els = {
  mainViewTabs: $('main-view-tabs'),
  recordsTabBadge: $('records-tab-badge'),
  workspaceArena: $('workspace-arena'),
  workspaceHistory: $('workspace-history'),
  teamHeaderActions: $('team-header-actions'),
  btnBackToArena: $('btn-back-to-arena'),

  btnOpenRoster: $('btn-open-roster'),
  rosterCountBadge: $('roster-count-badge'),
  btnOpenBulk: $('btn-open-bulk'),
  btnOpenSync: $('btn-open-sync'),
  syncStatusDot: $('sync-status-dot'),
  syncStatusLabel: $('sync-status-label'),

  playerCountPill: $('player-count-pill'),
  btnApplyDefaultHandicaps: $('btn-apply-default-handicaps'),
  btnSaveToRoster: $('btn-save-to-roster'),
  quickRosterStrip: $('quick-roster-strip'),

  addPlayerForm: $('add-player-form'),
  inputName: $('input-name'),
  inputDmgHandicap: $('input-dmg-handicap'),
  inputKillHandicap: $('input-kill-handicap'),
  pairingBanner: $('pairing-banner'),
  pairingBannerText: $('pairing-banner-text'),
  btnCancelPairing: $('btn-cancel-pairing'),
  playerListEmpty: $('player-list-empty'),
  playerList: $('player-list'),

  pairCard: $('pair-card'),
  pairCountBadge: $('pair-count-badge'),
  btnClearPairs: $('btn-clear-pairs'),
  pairSelectA: $('pair-select-a'),
  pairSelectB: $('pair-select-b'),
  btnAddPair: $('btn-add-pair'),
  pairList: $('pair-list'),

  fixSummaryBadge: $('fix-summary-badge'),
  teamSizeGroup: $('team-size-group'),
  raceModeGroup: $('race-mode-group'),
  balanceModeGroup: $('balance-mode-group'),
  labelTargetScore: $('label-target-score'),
  inputTargetScore: $('input-target-score'),
  labelChickenBonus: $('label-chicken-bonus'),
  inputChickenBonus: $('input-chicken-bonus'),
  chkTop10Waive: $('chk-top10-waive'),
  chkPreventRepeat: $('chk-prevent-repeat'),
  chkSound: $('chk-sound'),
  drawStyleGroup: $('draw-style-group'),

  btnRoll: $('btn-roll'),
  btnRollText: $('btn-roll-text'),
  btnRerollUnfixed: $('btn-reroll-unfixed'),
  btnResetTeams: $('btn-reset-teams'),
  btnSwapSides: $('btn-swap-sides'),
  btnClearFixes: $('btn-clear-fixes'),
  btnCopyResult: $('btn-copy-result'),
  btnDiscordMatch: $('btn-discord-match'),

  drawStage: $('draw-stage'),
  drawStagePill: $('draw-stage-pill'),
  drawStageTitle: $('draw-stage-title'),
  btnSkipDraw: $('btn-skip-draw'),
  drawStageTicker: $('draw-stage-ticker'),
  drawStageGrid: $('draw-stage-grid'),

  matchBoardEmpty: $('match-board-empty'),
  emptyNeedCount: $('empty-need-count'),
  matchSummary: $('match-summary'),
  teamAHandicap: $('team-a-handicap'),
  teamASub: $('team-a-sub'),
  balanceGradeBadge: $('balance-grade-badge'),
  diffMetrics: $('diff-metrics'),
  teamBHandicap: $('team-b-handicap'),
  teamBSub: $('team-b-sub'),
  matchBoard: $('match-board'),
  swapHint: $('swap-hint'),

  raceSection: $('race-section'),
  raceModePill: $('race-mode-pill'),
  btnOpenDiscordParse: $('btn-open-discord-parse'),
  btnResetRace: $('btn-reset-race'),
  btnSaveRace: $('btn-save-race'),
  raceScoreboard: $('race-scoreboard'),
  raceOpggFeed: $('race-opgg-feed'),

  pubgKpiStrip: $('pubg-kpi-strip'),
  pubgHistoryList: $('pubg-history-list'),

  modalBulk: $('modal-bulk'),
  bulkTextarea: $('bulk-textarea'),
  chkBulkReplace: $('chk-bulk-replace'),
  btnApplyBulk: $('btn-apply-bulk'),

  modalRoster: $('modal-roster'),
  rosterAddForm: $('roster-add-form'),
  rosterInputName: $('roster-input-name'),
  rosterInputPubg: $('roster-input-pubg'),
  rosterInputDmg: $('roster-input-dmg'),
  rosterInputKill: $('roster-input-kill'),
  rosterList: $('roster-list'),

  modalDiscordParse: $('modal-discord-parse'),
  discordParseTextarea: $('discord-parse-textarea'),
  discordParsePreview: $('discord-parse-preview'),
  chkDiscordParseAppend: $('chk-discord-parse-append'),
  btnApplyDiscordParse: $('btn-apply-discord-parse'),

  modalSync: $('modal-sync'),
  syncModalStatePill: $('sync-modal-state-pill'),
  syncInputUrl: $('sync-input-url'),
  syncInputRoom: $('sync-input-room'),
  btnSyncPull: $('btn-sync-pull'),
  btnSyncPush: $('btn-sync-push'),
  discordStatusPill: $('discord-status-pill'),
  inputDiscordWebhook: $('input-discord-webhook'),
  btnSaveDiscord: $('btn-save-discord'),

  toastContainer: $('toast-container'),
};

// =========================================================
// Utilities & Name Resolution
// =========================================================
function uid(prefix = 'p_') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeKey(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function showToast(message, type = 'info') {
  if (!els.toastContainer) return;
  while (els.toastContainer.children.length >= 3) {
    els.toastContainer.firstElementChild?.remove();
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

function getDefaultHandicapEntry(rawName) {
  const key = normalizeKey(rawName);
  if (!key) return null;
  for (const d of DEFAULT_HANDICAPS) {
    if (normalizeKey(d.canonical) === key) return d;
    if (d.aliases.some((a) => normalizeKey(a) === key)) return d;
  }
  return null;
}

function findRosterMember(rawName) {
  const key = normalizeKey(rawName);
  if (!key) return null;
  for (const m of state.roster) {
    if (!m || !m.name) continue;
    const candidates = [m.name, m.realName, m.riotId, String(m.riotId || '').split('#')[0], m.pubgName];
    if (Array.isArray(m.aliases)) candidates.push(...m.aliases);
    if (candidates.some((c) => normalizeKey(c) === key)) {
      return m;
    }
    // Partial short Korean given-name match (e.g. '보민' -> '송보민')
    if (key.length >= 2 && normalizeKey(m.name).endsWith(key)) {
      return m;
    }
  }
  return null;
}

function resolveCanonicalName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return '';
  const member = findRosterMember(trimmed);
  if (member) return member.name;
  const def = getDefaultHandicapEntry(trimmed);
  if (def) return def.canonical;
  return trimmed;
}

function getDefaultHandicapsForName(name) {
  const member = findRosterMember(name);
  const def = getDefaultHandicapEntry(name);
  const dmg = Number.isFinite(Number(member?.pubgDmgHandicap))
    ? Number(member.pubgDmgHandicap)
    : def
      ? def.dmg
      : 0;
  const kill = Number.isFinite(Number(member?.pubgKillHandicap))
    ? Number(member.pubgKillHandicap)
    : def
      ? def.kill
      : 0;
  return { dmg, kill };
}

function getCurrentTargetScore() {
  return state.settings.raceMode === 'KILL'
    ? Math.max(0, Number(state.settings.targetScoreKill) || 0)
    : Math.max(0, Number(state.settings.targetScoreDamage) || 0);
}

function getCurrentChickenBonus() {
  return state.settings.raceMode === 'KILL'
    ? Math.max(0, Number(state.settings.chickenBonusKill) || 0)
    : Math.max(0, Number(state.settings.chickenBonusDamage) || 0);
}

function getPlayerHandicap(player, raceMode = state.settings.raceMode) {
  if (!player) return 0;
  return raceMode === 'KILL'
    ? Math.round(Number(player.killHandicap) || 0)
    : Math.round(Number(player.dmgHandicap) || 0);
}

function fmtSigned(num) {
  const n = Math.round(Number(num) || 0);
  if (n > 0) return `+${n.toLocaleString()}`;
  return n.toLocaleString();
}

function ensureRaceState() {
  if (!state.race || typeof state.race !== 'object') {
    state.race = { teamExprA: '', teamExprB: '' };
  }
  if (typeof state.race.teamExprA !== 'string') state.race.teamExprA = '';
  if (typeof state.race.teamExprB !== 'string') state.race.teamExprB = '';
  if (!state.opggTracker || typeof state.opggTracker !== 'object') {
    state.opggTracker = { appliedMatchIds: [], lastSyncAt: 0, lastError: '', recentMatches: [] };
  }
  if (!Array.isArray(state.opggTracker.appliedMatchIds)) state.opggTracker.appliedMatchIds = [];
  if (!Array.isArray(state.opggTracker.recentMatches)) state.opggTracker.recentMatches = [];
}

// =========================================================
// Web Audio Sound Effects (Zero external asset dependency)
// =========================================================
let audioCtx = null;
function playBeep(freq = 540, duration = 0.08, type = 'triangle', gainVal = 0.07) {
  if (!state.settings.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // Ignore audio context restriction
  }
}

function playRevealSound(isLast = false) {
  if (!state.settings.soundEnabled) return;
  if (isLast) {
    playBeep(523.25, 0.09, 'triangle', 0.08);
    setTimeout(() => playBeep(659.25, 0.1, 'triangle', 0.08), 80);
    setTimeout(() => playBeep(783.99, 0.16, 'triangle', 0.09), 160);
  } else {
    playBeep(620, 0.06, 'sine', 0.06);
  }
}

// =========================================================
// Storage & Cloud Sync (Firebase RTDB)
// =========================================================
function normalizePlayer(raw) {
  const name = String(raw?.name || '').trim();
  if (!name) return null;
  const defs = getDefaultHandicapsForName(name);
  return {
    id: raw.id || uid('p_'),
    name,
    dmgHandicap: Number.isFinite(Number(raw.dmgHandicap)) ? Math.round(Number(raw.dmgHandicap)) : defs.dmg,
    killHandicap: Number.isFinite(Number(raw.killHandicap)) ? Math.round(Number(raw.killHandicap)) : defs.kill,
    fixTeam: raw.fixTeam === 'A' || raw.fixTeam === 'B' ? raw.fixTeam : 'NONE',
    active: raw.active !== false,
  };
}

function normalizeMatch(raw) {
  if (!raw || !Array.isArray(raw.teamA) || !Array.isArray(raw.teamB)) return null;
  const teamA = raw.teamA.map(normalizePlayer).filter(Boolean);
  const teamB = raw.teamB.map(normalizePlayer).filter(Boolean);
  if (teamA.length === 0 || teamB.length === 0) return null;
  return {
    teamA,
    teamB,
    metrics: computeMatchMetrics(teamA, teamB),
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

function normalizeRaceState(raw) {
  if (!raw || typeof raw !== 'object') return { teamExprA: '', teamExprB: '' };
  if (typeof raw.teamExprA === 'string' || typeof raw.teamExprB === 'string') {
    return {
      teamExprA: String(raw.teamExprA || ''),
      teamExprB: String(raw.teamExprB || ''),
    };
  }
  // Legacy round-based race migration
  if (Array.isArray(raw.rounds) && state.currentMatch) {
    const idsA = new Set(state.currentMatch.teamA.map((p) => p.id));
    const namesA = new Set(state.currentMatch.teamA.map((p) => normalizeKey(p.name)));
    const partsA = [];
    const partsB = [];
    for (const r of raw.rounds) {
      for (const [k, expr] of Object.entries(r?.entries || {})) {
        const parsed = evalScoreExpression(expr);
        if (!parsed.valid) continue;
        if (idsA.has(k) || namesA.has(normalizeKey(k))) partsA.push(String(parsed.value));
        else partsB.push(String(parsed.value));
      }
    }
    return {
      teamExprA: partsA.join(' + '),
      teamExprB: partsB.join(' + '),
    };
  }
  return { teamExprA: '', teamExprB: '' };
}

let cloudPushTimer = null;
let cloudPullTimer = null;

function saveState({ skipCloud = false } = {}) {
  try {
    localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(state.players));
    localStorage.setItem(STORAGE_KEYS.PAIRS, JSON.stringify(state.pairs));
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
    localStorage.setItem(STORAGE_KEYS.CURRENT_MATCH, JSON.stringify(state.currentMatch));
    localStorage.setItem(STORAGE_KEYS.RACE, JSON.stringify(state.race));
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history));
    localStorage.setItem(STORAGE_KEYS.CLOUD, JSON.stringify(state.cloud));
    localStorage.setItem(STORAGE_KEYS.ROSTER_CACHE, JSON.stringify(state.roster));
  } catch {
    // Ignore quota error
  }
  if (!skipCloud) {
    scheduleCloudPush();
  }
}

function loadState() {
  try {
    const rosterRaw = localStorage.getItem(STORAGE_KEYS.ROSTER_CACHE);
    if (rosterRaw) {
      const parsedRoster = JSON.parse(rosterRaw);
      if (Array.isArray(parsedRoster)) state.roster = parsedRoster;
    }

    const playersRaw = localStorage.getItem(STORAGE_KEYS.PLAYERS);
    if (playersRaw) {
      const parsed = JSON.parse(playersRaw);
      if (Array.isArray(parsed)) state.players = parsed.map(normalizePlayer).filter(Boolean);
    }

    const pairsRaw = localStorage.getItem(STORAGE_KEYS.PAIRS);
    if (pairsRaw) {
      const parsed = JSON.parse(pairsRaw);
      if (Array.isArray(parsed)) state.pairs = parsed;
    }

    const settingsRaw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (settingsRaw) {
      state.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(settingsRaw) };
    }

    const matchRaw = localStorage.getItem(STORAGE_KEYS.CURRENT_MATCH);
    if (matchRaw) {
      state.currentMatch = normalizeMatch(JSON.parse(matchRaw));
    }

    const raceRaw = localStorage.getItem(STORAGE_KEYS.RACE);
    if (raceRaw) {
      const r = JSON.parse(raceRaw);
      state.race = normalizeRaceState(r);
    }

    const historyRaw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (historyRaw) {
      const h = JSON.parse(historyRaw);
      if (Array.isArray(h)) state.history = h;
    }

    const cloudRaw = localStorage.getItem(STORAGE_KEYS.CLOUD);
    if (cloudRaw) {
      const c = JSON.parse(cloudRaw);
      if (c && typeof c === 'object') {
        state.cloud = {
          ...state.cloud,
          ...c,
          url: c.url || DEFAULT_FIREBASE_URL,
          roomId: c.roomId || DEFAULT_ROOM_ID,
          status: 'offline',
        };
      }
    }
  } catch {
    // Ignore parse errors
  }

  ensureRaceState();
  sanitizePairs();
}

function sanitizeRoomKey(roomId) {
  return String(roomId || 'main').trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'main';
}

function getPubgEndpoint() {
  const base = String(state.cloud.url || DEFAULT_FIREBASE_URL).replace(/\/+$/, '');
  const room = sanitizeRoomKey(state.cloud.roomId || 'main');
  return `${base}/lol_rooms/pubg_${encodeURIComponent(room)}.json`;
}

function getLolRosterEndpoint() {
  const base = String(state.cloud.url || DEFAULT_FIREBASE_URL).replace(/\/+$/, '');
  const room = sanitizeRoomKey(state.cloud.roomId || 'main');
  return `${base}/lol_rooms/${encodeURIComponent(room)}/roster.json`;
}

function getLolWebhookEndpoint() {
  const base = String(state.cloud.url || DEFAULT_FIREBASE_URL).replace(/\/+$/, '');
  const room = sanitizeRoomKey(state.cloud.roomId || 'main');
  return `${base}/lol_rooms/${encodeURIComponent(room)}/discordWebhook.json`;
}

function buildPubgCloudPayload() {
  return {
    version: 1,
    updatedAt: state.cloud.updatedAt || Date.now(),
    players: state.players,
    pairs: state.pairs,
    settings: state.settings,
    currentMatch: state.currentMatch,
    race: state.race,
    opggTracker: state.opggTracker,
    history: state.history,
  };
}

function applyPubgCloudPayload(data) {
  if (!data || typeof data !== 'object') return false;
  if (Array.isArray(data.players)) state.players = data.players.map(normalizePlayer).filter(Boolean);
  if (Array.isArray(data.pairs)) state.pairs = data.pairs;
  if (data.settings && typeof data.settings === 'object') {
    state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
  }
  state.currentMatch = data.currentMatch ? normalizeMatch(data.currentMatch) : null;
  if (data.race && typeof data.race === 'object') {
    state.race = normalizeRaceState(data.race);
  }
  if (data.opggTracker && typeof data.opggTracker === 'object') {
    state.opggTracker = {
      appliedMatchIds: Array.isArray(data.opggTracker.appliedMatchIds) ? data.opggTracker.appliedMatchIds : [],
      lastSyncAt: Number(data.opggTracker.lastSyncAt) || 0,
      lastError: String(data.opggTracker.lastError || ''),
      recentMatches: Array.isArray(data.opggTracker.recentMatches) ? data.opggTracker.recentMatches : [],
    };
  }
  if (Array.isArray(data.history)) {
    state.history = data.history;
  }
  if (Number.isFinite(Number(data.updatedAt))) {
    state.cloud.updatedAt = Number(data.updatedAt);
  }
  ensureRaceState();
  sanitizePairs();
  saveState({ skipCloud: true });
  renderAll();
  return true;
}

async function pullSharedRoster({ applyToPlayers = false } = {}) {
  try {
    const res = await fetch(getLolRosterEndpoint());
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        state.roster = data;
        if (applyToPlayers) {
          state.players = state.players.map((p) => {
            const m = findRosterMember(p.name);
            if (!m) return p;
            const next = { ...p };
            if (Number.isFinite(Number(m.pubgDmgHandicap))) next.dmgHandicap = Number(m.pubgDmgHandicap);
            if (Number.isFinite(Number(m.pubgKillHandicap))) next.killHandicap = Number(m.pubgKillHandicap);
            return next;
          });
        }
      }
    }
    if (!state.cloud.discordWebhook) {
      const whRes = await fetch(getLolWebhookEndpoint());
      if (whRes.ok) {
        const wh = await whRes.json();
        if (typeof wh === 'string' && wh.startsWith('http')) {
          state.cloud.discordWebhook = wh;
        }
      }
    }
  } catch {
    // Ignore roster fetch failure
  }
}

async function pushSharedRoster(updatedRoster) {
  try {
    const base = String(state.cloud.url || DEFAULT_FIREBASE_URL).replace(/\/+$/, '');
    const room = sanitizeRoomKey(state.cloud.roomId || 'main');
    const roomUrl = `${base}/lol_rooms/${encodeURIComponent(room)}.json`;
    const res = await fetch(roomUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const roomData = (await res.json()) || {};
    const existingRoster = Array.isArray(roomData.roster) ? roomData.roster : [];

    // Merge updates cleanly without erasing LoL fields
    const byName = new Map();
    for (const item of existingRoster) {
      if (item?.name) byName.set(normalizeKey(item.name), { ...item });
    }
    for (const item of updatedRoster) {
      const key = normalizeKey(item.name);
      const prev = byName.get(key);
      if (prev) {
        const nextPubg = typeof item.pubgName === 'string' ? item.pubgName.trim() : prev.pubgName || '';
        const pubgChanged = nextPubg && normalizeKey(nextPubg) !== normalizeKey(prev.pubgName || '');
        byName.set(key, {
          ...prev,
          pubgDmgHandicap: Number(item.pubgDmgHandicap) || 0,
          pubgKillHandicap: Number(item.pubgKillHandicap) || 0,
          ...(nextPubg ? { pubgName: nextPubg } : {}),
          ...(pubgChanged ? { pubgUserId: '' } : {}),
        });
      } else {
        byName.set(key, {
          id: item.id || uid('ros_'),
          name: item.name,
          realName: item.name,
          riotId: item.riotId || '',
          ...(item.pubgName ? { pubgName: item.pubgName.trim() } : {}),
          aliases: Array.isArray(item.aliases) ? item.aliases : [],
          tier: item.tier || 'UNRANKED',
          mmr: item.mmr || 1200,
          roles: Array.isArray(item.roles) ? item.roles : [],
          pubgDmgHandicap: Number(item.pubgDmgHandicap) || 0,
          pubgKillHandicap: Number(item.pubgKillHandicap) || 0,
        });
      }
    }
    const merged = [...byName.values()];
    state.roster = merged;
    const putRes = await fetch(getLolRosterEndpoint(), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged),
    });
    if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);
    saveState({ skipCloud: true });
    return true;
  } catch (err) {
    showToast(`멤버 풀 동기화 실패: ${err.message}`, 'error');
    return false;
  }
}

async function pullFromCloud({ silent = true } = {}) {
  state.cloud.status = 'syncing';
  renderSyncStatusUI();
  try {
    await pullSharedRoster();
    const res = await fetch(getPubgEndpoint());
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const remote = await res.json();
    if (remote && typeof remote === 'object') {
      const remoteTs = Number(remote.updatedAt) || 0;
      const localTs = Number(state.cloud.updatedAt) || 0;
      if (remoteTs >= localTs || state.players.length === 0) {
        applyPubgCloudPayload(remote);
      }
    }
    state.cloud.status = 'connected';
    state.cloud.lastSyncAt = Date.now();
    saveState({ skipCloud: true });
    renderAll();
    if (!silent) showToast('Firebase에서 최신 상태를 불러왔습니다!', 'success');
    return true;
  } catch (err) {
    state.cloud.status = 'error';
    renderSyncStatusUI();
    if (!silent) showToast(`불러오기 실패: ${err.message}`, 'error');
    return false;
  }
}

async function pushToCloud({ silent = true } = {}) {
  state.cloud.status = 'syncing';
  renderSyncStatusUI();
  try {
    state.cloud.updatedAt = Date.now();
    const res = await fetch(getPubgEndpoint(), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildPubgCloudPayload()),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.cloud.status = 'connected';
    state.cloud.lastSyncAt = Date.now();
    saveState({ skipCloud: true });
    renderSyncStatusUI();
    if (!silent) showToast('Firebase에 저장했습니다!', 'success');
    return true;
  } catch (err) {
    state.cloud.status = 'error';
    renderSyncStatusUI();
    if (!silent) showToast(`저장 실패: ${err.message}`, 'error');
    return false;
  }
}

function scheduleCloudPush() {
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => {
    pushToCloud({ silent: true });
  }, 1000);
}

function startCloudAutoSync() {
  clearInterval(cloudPullTimer);
  cloudPullTimer = setInterval(async () => {
    try {
      const res = await fetch(getPubgEndpoint());
      if (!res.ok) return;
      const remote = await res.json();
      const remoteTs = Number(remote?.updatedAt) || 0;
      const localTs = Number(state.cloud.updatedAt) || 0;
      if (remote && remoteTs > localTs) {
        applyPubgCloudPayload(remote);
      }
      await pullSharedRoster();
      renderQuickRosterStrip();
      renderRosterModal();
    } catch {
      // Ignore background poll errors
    }
  }, 12000);
}

// =========================================================
// Player & Pair Management
// =========================================================
function getActivePlayers() {
  return state.players.filter((p) => p.active);
}

function sanitizePairs() {
  const validIds = new Set(state.players.map((p) => p.id));
  const seen = new Set();
  const next = [];
  for (const pair of state.pairs) {
    if (!pair || !validIds.has(pair.aId) || !validIds.has(pair.bId) || pair.aId === pair.bId) continue;
    if (seen.has(pair.aId) || seen.has(pair.bId)) continue;
    seen.add(pair.aId);
    seen.add(pair.bId);
    next.push(pair);
  }
  state.pairs = next;
}

function getPartnerId(playerId) {
  for (const pair of state.pairs) {
    if (pair.aId === playerId) return pair.bId;
    if (pair.bId === playerId) return pair.aId;
  }
  return null;
}

function removePairByPlayer(playerId) {
  const before = state.pairs.length;
  state.pairs = state.pairs.filter((pair) => pair.aId !== playerId && pair.bId !== playerId);
  return state.pairs.length !== before;
}

function createPair(idA, idB) {
  if (!idA || !idB || idA === idB) return false;
  const pA = state.players.find((p) => p.id === idA);
  const pB = state.players.find((p) => p.id === idB);
  if (!pA || !pB) return false;

  if (pA.fixTeam !== 'NONE' && pB.fixTeam !== 'NONE' && pA.fixTeam === pB.fixTeam) {
    showToast(`${pA.name}과(와) ${pB.name}은(는) 같은 팀으로 Fix되어 있어 맞밸을 묶을 수 없습니다.`, 'error');
    return false;
  }

  removePairByPlayer(idA);
  removePairByPlayer(idB);
  state.pairs.push({ id: uid('pair_'), aId: idA, bId: idB });
  state.ui.pairingSourceId = null;
  saveState();
  renderAll();
  showToast(`맞밸 등록: ${pA.name} VS ${pB.name}`, 'success');
  return true;
}

function addPlayer(rawName, dmgHandicap, killHandicap, { silent = false } = {}) {
  const cleanName = resolveCanonicalName(rawName);
  if (!cleanName) return false;

  const existing = state.players.find((p) => normalizeKey(p.name) === normalizeKey(cleanName));
  if (existing) {
    if (!existing.active) {
      existing.active = true;
      saveState();
      renderAll();
      if (!silent) showToast(`${existing.name}을(를) 참가자에 다시 넣었습니다.`, 'success');
      return true;
    }
    if (!silent) showToast(`${cleanName}은(는) 이미 명단에 있습니다.`, 'error');
    return false;
  }

  const defs = getDefaultHandicapsForName(cleanName);
  const dmgVal = Number.isFinite(Number(dmgHandicap)) ? Math.round(Number(dmgHandicap)) : defs.dmg;
  const killVal = Number.isFinite(Number(killHandicap)) ? Math.round(Number(killHandicap)) : defs.kill;

  const player = {
    id: uid('p_'),
    name: cleanName,
    dmgHandicap: dmgVal,
    killHandicap: killVal,
    fixTeam: 'NONE',
    active: true,
  };
  state.players.push(player);
  saveState();
  renderAll();
  if (!silent) showToast(`${cleanName} 추가됨`, 'success');
  return true;
}

function togglePlayerFromRoster(rosterMember) {
  const cleanName = resolveCanonicalName(rosterMember.name);
  const existing = state.players.find((p) => normalizeKey(p.name) === normalizeKey(cleanName));
  if (existing) {
    state.players = state.players.filter((p) => p.id !== existing.id);
    sanitizePairs();
    saveState();
    renderAll();
    return;
  }
  const defs = getDefaultHandicapsForName(cleanName);
  addPlayer(cleanName, defs.dmg, defs.kill, { silent: true });
}

function applyDefaultHandicapsToList() {
  let count = 0;
  for (const p of state.players) {
    const def = getDefaultHandicapEntry(p.name);
    if (def) {
      p.dmgHandicap = def.dmg;
      p.killHandicap = def.kill;
      count++;
    }
  }
  if (state.currentMatch) {
    const byId = new Map(state.players.map((p) => [p.id, p]));
    state.currentMatch.teamA = state.currentMatch.teamA.map((p) => byId.get(p.id) || p);
    state.currentMatch.teamB = state.currentMatch.teamB.map((p) => byId.get(p.id) || p);
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.teamA, state.currentMatch.teamB);
  }
  saveState();
  renderAll();
  showToast(`기본 핸디캡 ${count}명에게 적용 완료!`, 'success');
}

function parseBulkLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const nums = trimmed.match(/[+-]?\d+/g) || [];
  let name = trimmed.replace(/[+-]?\d+/g, '').trim();
  name = resolveCanonicalName(name);
  if (!name) return null;
  const defs = getDefaultHandicapsForName(name);
  let dmg = defs.dmg;
  let kill = defs.kill;
  if (nums.length >= 1) {
    const v0 = Math.round(Number(nums[0]));
    if (state.settings.raceMode === 'KILL' && nums.length === 1 && Math.abs(v0) <= 15) {
      kill = v0;
    } else {
      dmg = v0;
    }
  }
  if (nums.length >= 2) {
    kill = Math.round(Number(nums[1]));
  }
  return { name, dmg, kill };
}

// =========================================================
// Team Balance Solver (3v3 / 4v4 + Pair + Fix)
// =========================================================
function computeMatchMetrics(teamA, teamB) {
  const dmgA = teamA.reduce((s, p) => s + (Number(p.dmgHandicap) || 0), 0);
  const dmgB = teamB.reduce((s, p) => s + (Number(p.dmgHandicap) || 0), 0);
  const killA = teamA.reduce((s, p) => s + (Number(p.killHandicap) || 0), 0);
  const killB = teamB.reduce((s, p) => s + (Number(p.killHandicap) || 0), 0);

  const isKill = state.settings.raceMode === 'KILL';
  const sumA = isKill ? killA : dmgA;
  const sumB = isKill ? killB : dmgB;
  const diff = Math.abs(sumA - sumB);

  let grade = 'S';
  let gradeLabel = '초접전';
  if (isKill) {
    if (diff === 0) {
      grade = 'S';
      gradeLabel = '완벽 균형';
    } else if (diff <= 1) {
      grade = 'A';
      gradeLabel = '균형';
    } else if (diff <= 2) {
      grade = 'B';
      gradeLabel = '무난';
    } else {
      grade = 'C';
      gradeLabel = '차이 있음';
    }
  } else {
    if (diff <= 50) {
      grade = 'S';
      gradeLabel = '완벽 균형';
    } else if (diff <= 150) {
      grade = 'A';
      gradeLabel = '균형';
    } else if (diff <= 250) {
      grade = 'B';
      gradeLabel = '무난';
    } else {
      grade = 'C';
      gradeLabel = '차이 있음';
    }
  }

  let pairsSplit = 0;
  const idToTeam = new Map();
  teamA.forEach((p) => idToTeam.set(p.id, 'A'));
  teamB.forEach((p) => idToTeam.set(p.id, 'B'));
  let activePairs = 0;
  for (const pair of state.pairs) {
    const tA = idToTeam.get(pair.aId);
    const tB = idToTeam.get(pair.bId);
    if (tA && tB) {
      activePairs++;
      if (tA !== tB) pairsSplit++;
    }
  }

  return {
    dmgA,
    dmgB,
    killA,
    killB,
    sumA,
    sumB,
    diff,
    grade,
    gradeLabel,
    pairsSplit,
    totalPairs: activePairs,
  };
}

function getMatchSignature(teamA, teamB) {
  const a = teamA.map((p) => p.id).sort().join(',');
  const b = teamB.map((p) => p.id).sort().join(',');
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function validateAndGetPool() {
  const size = Number(state.settings.teamSize) === 3 ? 3 : 4;
  const need = size * 2;
  const active = getActivePlayers();

  if (active.length < need) {
    return {
      ok: false,
      message: `${size}대${size} 추첨에는 최소 ${need}명이 필요합니다. (현재 ${active.length}명)`,
    };
  }
  const pool = active.slice(0, need);
  const fixedA = pool.filter((p) => p.fixTeam === 'A');
  const fixedB = pool.filter((p) => p.fixTeam === 'B');
  if (fixedA.length > size) {
    return { ok: false, message: `A팀 Fix 인원이 ${fixedA.length}명입니다. (최대 ${size}명)` };
  }
  if (fixedB.length > size) {
    return { ok: false, message: `B팀 Fix 인원이 ${fixedB.length}명입니다. (최대 ${size}명)` };
  }

  const poolIds = new Set(pool.map((p) => p.id));
  const activePairs = state.pairs.filter((pair) => poolIds.has(pair.aId) && poolIds.has(pair.bId));
  for (const pair of activePairs) {
    const pA = pool.find((p) => p.id === pair.aId);
    const pB = pool.find((p) => p.id === pair.bId);
    if (pA && pB && pA.fixTeam !== 'NONE' && pB.fixTeam !== 'NONE' && pA.fixTeam === pB.fixTeam) {
      return {
        ok: false,
        message: `맞밸 페어(${pA.name} VS ${pB.name})가 같은 팀으로 Fix되어 있습니다.`,
      };
    }
  }

  return { ok: true, size, pool, activePairs };
}

function solvePubgTeams(pool, size, activePairs) {
  const n = pool.length; // 6 or 8
  const idxById = new Map(pool.map((p, i) => [p.id, i]));
  const pairIdxList = activePairs.map((pair) => [idxById.get(pair.aId), idxById.get(pair.bId)]);

  const splits = [];
  for (let mask = 0; mask < (1 << n); mask++) {
    // Bitcount === size
    let cnt = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) cnt++;
    if (cnt !== size) continue;
    // Symmetry breaking only when no fix constraint breaks it; keeping full check is tiny (max 70 splits for 8 players!)
    let valid = true;
    for (let i = 0; i < n; i++) {
      const inA = Boolean(mask & (1 << i));
      if (pool[i].fixTeam === 'A' && !inA) {
        valid = false;
        break;
      }
      if (pool[i].fixTeam === 'B' && inA) {
        valid = false;
        break;
      }
    }
    if (!valid) continue;

    for (const [ia, ib] of pairIdxList) {
      const inA1 = Boolean(mask & (1 << ia));
      const inA2 = Boolean(mask & (1 << ib));
      if (inA1 === inA2) {
        valid = false;
        break;
      }
    }
    if (!valid) continue;

    const teamA = [];
    const teamB = [];
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) teamA.push(pool[i]);
      else teamB.push(pool[i]);
    }
    splits.push({ teamA, teamB, metrics: computeMatchMetrics(teamA, teamB) });
  }

  if (splits.length === 0) return null;

  let candidates = splits;
  if (state.settings.preventRepeat && state.ui.lastMatchSignature) {
    const nonRepeat = splits.filter((s) => getMatchSignature(s.teamA, s.teamB) !== state.ui.lastMatchSignature);
    if (nonRepeat.length > 0) candidates = nonRepeat;
  }

  let chosen;
  if (state.settings.balanceMode === 'RANDOM') {
    chosen = candidates[Math.floor(Math.random() * candidates.length)];
  } else {
    candidates.sort((x, y) => x.metrics.diff - y.metrics.diff);
    const bestDiff = candidates[0].metrics.diff;
    const tol = state.settings.raceMode === 'KILL' ? 1 : 50;
    const topTier = candidates.filter((c) => c.metrics.diff <= bestDiff + tol);
    chosen = topTier[Math.floor(Math.random() * topTier.length)];
  }

  // Shuffle intra-team display order
  const shuffle = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const teamA = shuffle(chosen.teamA);
  const teamB = shuffle(chosen.teamB);
  return {
    teamA,
    teamB,
    metrics: computeMatchMetrics(teamA, teamB),
    createdAt: Date.now(),
  };
}

// =========================================================
// Animated Team Draw Stage
// =========================================================
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runDrawAnimation(result) {
  const style = state.settings.drawStyle;
  if (style === 'INSTANT') return true;

  const token = Symbol('draw');
  state.ui.drawCancelToken = token;
  state.ui.isDrawing = true;

  const size = result.teamA.length;
  const allNames = [...result.teamA, ...result.teamB].map((p) => p.name);

  els.drawStage.classList.remove('hidden');
  els.matchBoardEmpty.classList.add('hidden');
  els.matchSummary.classList.add('hidden');
  els.matchBoard.classList.add('hidden');
  els.swapHint.classList.add('hidden');

  els.drawStagePill.textContent = style === 'ROULETTE' ? '슬롯 머신 회전 중' : '보급상자 투하 중';
  els.drawStageTitle.textContent =
    style === 'ROULETTE' ? `${size}v${size} 스쿼드 룰렛 추첨 중...` : `${size}v${size} 보급상자 순차 오픈 중...`;
  els.drawStageTicker.textContent = '배정 준비 중...';

  const makeSlotCard = (teamKey, idx) =>
    `<div class="draw-crate" id="draw-crate-${teamKey}-${idx}"><span>#${idx + 1} 대기 중...</span><span>?</span></div>`;

  els.drawStageGrid.innerHTML = `
    <div class="draw-team-col team-a">
      <div class="draw-team-title">ALPHA SQUAD (A팀)</div>
      ${Array.from({ length: size }, (_, i) => makeSlotCard('A', i)).join('')}
    </div>
    <div class="draw-team-col team-b">
      <div class="draw-team-title">BRAVO SQUAD (B팀)</div>
      ${Array.from({ length: size }, (_, i) => makeSlotCard('B', i)).join('')}
    </div>
  `;

  // Interleave reveal order: A0, B0, A1, B1, ...
  const steps = [];
  for (let i = 0; i < size; i++) {
    steps.push({ team: 'A', idx: i, player: result.teamA[i] });
    steps.push({ team: 'B', idx: i, player: result.teamB[i] });
  }

  for (let sIdx = 0; sIdx < steps.length; sIdx++) {
    if (state.ui.drawCancelToken !== token) return false;
    const step = steps[sIdx];
    const crateEl = $(`draw-crate-${step.team}-${step.idx}`);
    const teamLabel = step.team === 'A' ? 'ALPHA (A팀)' : 'BRAVO (B팀)';

    if (crateEl) crateEl.classList.add('spinning');

    const spinFrames = style === 'ROULETTE' ? 6 : 3;
    const frameDelay = style === 'ROULETTE' ? 65 : 75;
    for (let f = 0; f < spinFrames; f++) {
      if (state.ui.drawCancelToken !== token) return false;
      const randName = allNames[Math.floor(Math.random() * allNames.length)];
      els.drawStageTicker.textContent = `${teamLabel} #${step.idx + 1} 추첨 중 → ${randName}`;
      if (crateEl) {
        crateEl.innerHTML = `<span>#${step.idx + 1} ${escapeHtml(randName)}</span><span>...</span>`;
      }
      playBeep(360 + f * 35, 0.035, 'sine', 0.03);
      await sleep(frameDelay);
    }

    if (state.ui.drawCancelToken !== token) return false;
    const hd = getPlayerHandicap(step.player);
    const hdText = hd !== 0 ? fmtSigned(hd) : '0';
    if (crateEl) {
      crateEl.classList.remove('spinning');
      crateEl.classList.add('revealed');
      crateEl.innerHTML = `<span>#${step.idx + 1} ${escapeHtml(step.player.name)}</span><span>${hdText}</span>`;
    }
    els.drawStageTicker.textContent = `확정! ${teamLabel} #${step.idx + 1} → ${step.player.name}`;
    playRevealSound(sIdx === steps.length - 1);
    await sleep(sIdx === steps.length - 1 ? 360 : 180);
  }

  state.ui.isDrawing = false;
  state.ui.drawCancelToken = null;
  els.drawStage.classList.add('hidden');
  return true;
}

function finishDrawImmediately() {
  state.ui.drawCancelToken = null;
  state.ui.isDrawing = false;
  els.drawStage.classList.add('hidden');
  renderArena();
}

async function rollTeams({ keepFixed = false } = {}) {
  const check = validateAndGetPool();
  if (!check.ok) {
    showToast(check.message, 'error');
    return;
  }
  const res = solvePubgTeams(check.pool, check.size, check.activePairs);
  if (!res) {
    showToast('현재 Fix 및 맞밸 조건을 동시에 만족하는 팀 조합이 없습니다.', 'error');
    return;
  }

  state.ui.selectedSlot = null;
  state.ui.lastMatchSignature = getMatchSignature(res.teamA, res.teamB);
  state.currentMatch = res;
  ensureRaceState();
  if (!keepFixed) {
    state.opggTracker = {
      appliedMatchIds: [],
      lastSyncAt: 0,
      lastError: '',
      recentMatches: [],
    };
  }
  saveState();

  const completed = await runDrawAnimation(res);
  if (completed) {
    renderAll();
    showToast(
      keepFixed ? '고정 인원 제외 재추첨 완료!' : `${check.size}v${check.size} 팀 추첨 완료!`,
      'success'
    );
  }
}

function resetAssignedTeams() {
  state.ui.drawCancelToken = null;
  state.ui.isDrawing = false;
  state.ui.selectedSlot = null;
  state.currentMatch = null;
  els.drawStage.classList.add('hidden');
  saveState();
  renderAll();
  showToast('배정된 팀을 초기화했습니다.', 'info');
}

// =========================================================
// Arithmetic Expression & Race Score Calculations
// =========================================================
function evalScoreExpression(rawExpr) {
  const cleaned = String(rawExpr || '').replace(/,/g, '').trim();
  if (!cleaned) return { valid: false, empty: true, value: 0, terms: [] };

  // Match signed integer/decimal terms across spaces or slashes (e.g. "+18", "1591", "-102 / -150", "1844 - 102")
  const tokens = cleaned.match(/[+-]?\s*\d+(?:\.\d+)?/g);
  if (!tokens || tokens.length === 0) {
    return { valid: false, empty: false, value: 0, terms: [] };
  }

  const terms = tokens.map((t) => Number(t.replace(/\s+/g, ''))).filter((n) => Number.isFinite(n));
  if (terms.length === 0) return { valid: false, empty: false, value: 0, terms: [] };
  const sum = Math.round(terms.reduce((a, b) => a + b, 0));
  return { valid: true, empty: false, value: sum, terms };
}

function computeFullRaceSummary() {
  if (!state.currentMatch) return null;
  ensureRaceState();
  const { teamA, teamB } = state.currentMatch;
  const parsedA = evalScoreExpression(state.race.teamExprA);
  const parsedB = evalScoreExpression(state.race.teamExprB);
  const totalA = parsedA.valid ? parsedA.value : 0;
  const totalB = parsedB.valid ? parsedB.value : 0;
  const teamHdA = teamA.reduce((s, p) => s + getPlayerHandicap(p), 0);
  const teamHdB = teamB.reduce((s, p) => s + getPlayerHandicap(p), 0);

  const target = getCurrentTargetScore();
  let winner = null;
  if (target > 0) {
    if (totalA >= target && totalA > totalB) winner = 'A';
    else if (totalB >= target && totalB > totalA) winner = 'B';
    else if (totalA >= target && totalB >= target) winner = totalA >= totalB ? 'A' : 'B';
  }

  return {
    totalA,
    totalB,
    parsedA,
    parsedB,
    teamHdA,
    teamHdB,
    target,
    winner,
  };
}

// =========================================================
// Discord Chat Paste Parser
// =========================================================
function buildSpeakerLookup() {
  const map = new Map();
  const addEntry = (alias, player) => {
    const k = normalizeKey(alias);
    if (k && !map.has(k)) map.set(k, player);
  };

  const activeList = state.currentMatch
    ? [...state.currentMatch.teamA, ...state.currentMatch.teamB]
    : state.players;

  for (const p of activeList) {
    addEntry(p.name, p);
    const member = findRosterMember(p.name);
    if (member) {
      if (member.realName) addEntry(member.realName, p);
      if (member.riotId) {
        addEntry(member.riotId, p);
        addEntry(String(member.riotId).split('#')[0], p);
      }
      if (Array.isArray(member.aliases)) {
        member.aliases.forEach((a) => addEntry(a, p));
      }
    }
    const def = getDefaultHandicapEntry(p.name);
    if (def) {
      def.aliases.forEach((a) => addEntry(a, p));
    }
    const clean = normalizeKey(p.name);
    if (clean.length >= 3) {
      addEntry(clean.slice(1), p); // e.g. '송보민' -> '보민'
    }
  }
  return map;
}

function matchSpeakerToPlayer(speakerRaw, lookup) {
  const k = normalizeKey(speakerRaw);
  if (!k) return null;
  if (lookup.has(k)) return lookup.get(k);
  for (const [aliasKey, player] of lookup.entries()) {
    if (aliasKey.length >= 2 && (k.includes(aliasKey) || aliasKey.includes(k))) {
      return player;
    }
  }
  return null;
}

function parseDiscordChatText(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  const lookup = buildSpeakerLookup();

  // Header patterns: "뽀민이 — 어제 오후 11:24", "진우 - 11:30", "진우 [오후 11:30]"
  const headerRe = /^(.+?)\s*(?:—|–|-|\[)\s*(?:오늘|어제|\d{4}[.\-/]|\d{1,2}:\d{2}|오전|오후|AM|PM|앱|BOT).*$/i;
  // Single line "이름 : +18" or "이름 +18"
  const inlineColonRe = /^([가-힣a-zA-Z0-9_ ]{2,16})\s*[:：]\s*(.+)$/;

  let currentSpeaker = null;
  const buckets = new Map(); // speakerName -> { speakerRaw, player, tokens: [], sum: 0 }

  const ensureBucket = (speakerRaw) => {
    const clean = String(speakerRaw || '').trim();
    const key = clean || '미지정';
    if (!buckets.has(key)) {
      buckets.set(key, {
        speakerRaw: clean,
        player: matchSpeakerToPlayer(clean, lookup),
        exprParts: [],
      });
    }
    return buckets.get(key);
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Ignore pure Discord timestamp/image/tag noise
    if (/^(?:이미지|첨부파일|편집됨|\(수정됨\)|APP|BOT)$/i.test(line)) continue;

    const hMatch = line.match(headerRe);
    if (hMatch) {
      currentSpeaker = hMatch[1].trim();
      ensureBucket(currentSpeaker);
      continue;
    }

    const cMatch = line.match(inlineColonRe);
    if (cMatch && !/^https?$/i.test(cMatch[1])) {
      const candidatePlayer = matchSpeakerToPlayer(cMatch[1], lookup);
      if (candidatePlayer) {
        currentSpeaker = cMatch[1].trim();
        const b = ensureBucket(currentSpeaker);
        const restClean = cMatch[2].replace(/,/g, '');
        const nums = restClean.match(/[+-]?\s*\d+(?:\.\d+)?/g);
        if (nums) b.exprParts.push(...nums.map((n) => n.replace(/\s+/g, '')));
        continue;
      }
    }

    // Standalone speaker line (no numbers)
    if (!/\d/.test(line)) {
      const maybePlayer = matchSpeakerToPlayer(line, lookup);
      if (maybePlayer) {
        currentSpeaker = line;
        ensureBucket(currentSpeaker);
        continue;
      }
    }

    // Inline "이름 숫자" (e.g. "진우 1844")
    const inlineSpace = line.match(/^([가-힣a-zA-Z0-9_]{2,14})\s+([+-]?\s*[\d,]+(?:\s*[+\-/]\s*[+-]?\s*[\d,]+)*)$/);
    if (inlineSpace && matchSpeakerToPlayer(inlineSpace[1], lookup)) {
      const b = ensureBucket(inlineSpace[1]);
      const nums = inlineSpace[2].replace(/,/g, '').match(/[+-]?\s*\d+(?:\.\d+)?/g);
      if (nums) b.exprParts.push(...nums.map((n) => n.replace(/\s+/g, '')));
      continue;
    }

    // Numeric / arithmetic line for currentSpeaker
    const cleaned = line.replace(/,/g, '');
    const nums = cleaned.match(/[+-]?\s*\d+(?:\.\d+)?/g);
    if (nums && currentSpeaker) {
      const b = ensureBucket(currentSpeaker);
      b.exprParts.push(...nums.map((n) => n.replace(/\s+/g, '')));
    }
  }

  // Merge buckets that resolved to the same player
  const mergedByPlayerId = new Map();
  const unmatched = [];
  for (const b of buckets.values()) {
    if (b.exprParts.length === 0) continue;
    if (b.player) {
      if (!mergedByPlayerId.has(b.player.id)) {
        mergedByPlayerId.set(b.player.id, {
          player: b.player,
          speakers: new Set(),
          exprParts: [],
        });
      }
      const m = mergedByPlayerId.get(b.player.id);
      m.speakers.add(b.speakerRaw);
      m.exprParts.push(...b.exprParts);
    } else {
      const expr = b.exprParts.join(' / ');
      const parsed = evalScoreExpression(expr);
      unmatched.push({ speakerRaw: b.speakerRaw, expr, value: parsed.value });
    }
  }

  const matched = [...mergedByPlayerId.values()].map((m) => {
    const expr = m.exprParts.join(' / ');
    const parsed = evalScoreExpression(expr);
    return {
      player: m.player,
      speakers: [...m.speakers],
      expr,
      value: parsed.value,
    };
  });

  return { matched, unmatched };
}

// =========================================================
// Rendering Functions
// =========================================================
function renderSyncStatusUI() {
  const c = state.cloud;
  if (els.syncStatusDot) {
    els.syncStatusDot.className = 'sync-dot';
    if (c.status === 'connected') els.syncStatusDot.classList.add('online');
    else if (c.status === 'syncing') els.syncStatusDot.classList.add('syncing');
    else if (c.status === 'error') els.syncStatusDot.classList.add('error');
    else els.syncStatusDot.classList.add('offline');
  }
  if (els.syncStatusLabel) {
    els.syncStatusLabel.textContent = c.status === 'connected' ? 'FB' : 'DB';
  }
  if (els.syncModalStatePill) {
    els.syncModalStatePill.className = 'sync-badge-pill';
    if (c.status === 'connected') {
      els.syncModalStatePill.classList.add('ok');
      const t = c.lastSyncAt
        ? new Date(c.lastSyncAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : '';
      els.syncModalStatePill.textContent = `연결됨${t ? ` (${t})` : ''}`;
    } else if (c.status === 'syncing') {
      els.syncModalStatePill.textContent = '동기화 중...';
    } else if (c.status === 'error') {
      els.syncModalStatePill.textContent = '연결 오류';
    } else {
      els.syncModalStatePill.textContent = '대기';
    }
  }
  if (els.syncInputUrl && document.activeElement !== els.syncInputUrl) {
    els.syncInputUrl.value = c.url || DEFAULT_FIREBASE_URL;
  }
  if (els.syncInputRoom && document.activeElement !== els.syncInputRoom) {
    els.syncInputRoom.value = c.roomId || DEFAULT_ROOM_ID;
  }
  if (els.inputDiscordWebhook && document.activeElement !== els.inputDiscordWebhook) {
    els.inputDiscordWebhook.value = c.discordWebhook || '';
  }
  if (els.discordStatusPill) {
    els.discordStatusPill.className = `sync-badge-pill${c.discordWebhook ? ' ok' : ''}`;
    els.discordStatusPill.textContent = c.discordWebhook ? '연결됨' : '미설정';
  }
}

function renderMainView() {
  const isHistory = state.mainView === 'history';
  els.workspaceArena.classList.toggle('hidden', isHistory);
  els.workspaceHistory.classList.toggle('hidden', !isHistory);
  els.teamHeaderActions?.classList.toggle('hidden', isHistory);

  els.mainViewTabs?.querySelectorAll('[data-main-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mainView === state.mainView);
  });

  if (els.recordsTabBadge) {
    els.recordsTabBadge.textContent = `${state.history.length}판`;
  }
  if (els.rosterCountBadge) {
    els.rosterCountBadge.textContent = String(state.roster.length);
  }
}

function renderQuickRosterStrip() {
  if (!els.quickRosterStrip) return;
  if (state.roster.length === 0) {
    els.quickRosterStrip.innerHTML = '';
    return;
  }
  const activeNames = new Set(state.players.map((p) => normalizeKey(p.name)));
  const isKill = state.settings.raceMode === 'KILL';

  els.quickRosterStrip.innerHTML = state.roster
    .map((m) => {
      const joined = activeNames.has(normalizeKey(m.name));
      const defs = getDefaultHandicapsForName(m.name);
      const hd = isKill ? defs.kill : defs.dmg;
      const hdHtml = hd !== 0 ? `<span class="chip-hd">${fmtSigned(hd)}</span>` : '';
      return `
        <button type="button" class="quick-roster-chip${joined ? ' joined' : ''}" data-roster-toggle="${escapeHtml(m.name)}" title="클릭해서 참가자 명단에 추가/제외">
          <span>${escapeHtml(m.name)}</span>
          ${hdHtml}
        </button>
      `;
    })
    .join('');
}

function renderPlayerList() {
  const size = Number(state.settings.teamSize) === 3 ? 3 : 4;
  const need = size * 2;
  const active = getActivePlayers();

  if (els.playerCountPill) {
    els.playerCountPill.textContent = `${active.length} / ${need}명`;
    els.playerCountPill.className = 'status-pill';
    if (active.length === need) els.playerCountPill.classList.add('ok');
    else if (active.length > need) els.playerCountPill.classList.add('over');
    else els.playerCountPill.classList.add('warn');
  }
  if (els.emptyNeedCount) els.emptyNeedCount.textContent = `${need}명`;

  const pairingSrc = state.ui.pairingSourceId
    ? state.players.find((p) => p.id === state.ui.pairingSourceId)
    : null;
  if (pairingSrc) {
    els.pairingBanner.classList.remove('hidden');
    els.pairingBannerText.textContent = `${pairingSrc.name}과(와) 맞밸 상대를 클릭하세요`;
  } else {
    els.pairingBanner.classList.add('hidden');
  }

  if (state.players.length === 0) {
    els.playerListEmpty.classList.remove('hidden');
    els.playerList.innerHTML = '';
    return;
  }
  els.playerListEmpty.classList.add('hidden');

  const isKill = state.settings.raceMode === 'KILL';
  let activeRank = 0;

  els.playerList.innerHTML = state.players
    .map((p) => {
      const idxLabel = p.active ? String(++activeRank) : '휴';
      const isBench = !p.active || activeRank > need;
      const partnerId = getPartnerId(p.id);
      const partner = partnerId ? state.players.find((x) => x.id === partnerId) : null;
      const isPairingSource = state.ui.pairingSourceId === p.id;
      const isPairingTarget = Boolean(state.ui.pairingSourceId && state.ui.pairingSourceId !== p.id);

      const fixClass = p.fixTeam === 'A' ? 'active-a' : p.fixTeam === 'B' ? 'active-b' : '';
      const activeHd = isKill ? p.killHandicap : p.dmgHandicap;
      const dmgClass = p.dmgHandicap < 0 ? 'neg' : p.dmgHandicap > 0 ? 'pos' : '';
      const killClass = p.killHandicap < 0 ? 'neg' : p.killHandicap > 0 ? 'pos' : '';

      return `
        <div class="player-item${p.fixTeam !== 'NONE' ? ' is-fixed' : ''}${isPairingSource ? ' is-pairing-source' : ''}${isPairingTarget ? ' is-pairing-target' : ''}${isBench ? ' is-bench' : ''}" data-player-id="${p.id}">
          <div class="player-top-row">
            <input type="checkbox" data-action="toggle-active" ${p.active ? 'checked' : ''} title="참여 여부" />
            <span class="player-index">${idxLabel}</span>
            <input type="text" class="player-name-input" data-action="edit-name" value="${escapeHtml(p.name)}" maxlength="20" />
            <label class="player-hd-wrap player-hd-dmg" title="딜 내전 판당 핸디캡">
              <span>딜</span>
              <input type="number" step="10" class="player-hd-input ${dmgClass}" data-action="edit-dmg" value="${p.dmgHandicap}" />
            </label>
            <label class="player-hd-wrap player-hd-kill" title="킬 내전 판당 핸디캡">
              <span>킬</span>
              <input type="number" step="1" class="player-hd-input ${killClass}" data-action="edit-kill" value="${p.killHandicap}" />
            </label>
            <button type="button" class="btn-icon danger" data-action="remove" title="삭제">✕</button>
          </div>
          <div class="player-bottom-row">
            <span class="hd-summary-chip">현재(${isKill ? '킬' : '딜'}): <strong>${fmtSigned(activeHd)}</strong></span>
            <div class="fix-controls">
              <button type="button" class="pair-btn${partner ? ' paired' : ''}${isPairingSource ? ' picking' : ''}" data-action="pair">
                ${isPairingSource ? '선택 중...' : partner ? `VS ${escapeHtml(partner.name)}` : '맞밸'}
              </button>
              <select class="fix-select ${fixClass}" data-action="fix-team" title="팀 고정 (Fix)">
                <option value="NONE" ${p.fixTeam === 'NONE' ? 'selected' : ''}>자유</option>
                <option value="A" ${p.fixTeam === 'A' ? 'selected' : ''}>A팀 Fix</option>
                <option value="B" ${p.fixTeam === 'B' ? 'selected' : ''}>B팀 Fix</option>
              </select>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderPairPanel() {
  els.pairCountBadge.textContent = `${state.pairs.length}쌍`;

  const options = ['<option value="">선수 선택</option>']
    .concat(state.players.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`))
    .join('');
  const prevA = els.pairSelectA.value;
  const prevB = els.pairSelectB.value;
  els.pairSelectA.innerHTML = options;
  els.pairSelectB.innerHTML = options;
  if (state.players.some((p) => p.id === prevA)) els.pairSelectA.value = prevA;
  if (state.players.some((p) => p.id === prevB)) els.pairSelectB.value = prevB;

  if (state.pairs.length === 0) {
    els.pairList.innerHTML = '<span class="pair-empty-hint">지정된 맞밸 페어가 없습니다. (같은 페어는 항상 상대 팀으로 배정)</span>';
    return;
  }

  els.pairList.innerHTML = state.pairs
    .map((pair) => {
      const a = state.players.find((p) => p.id === pair.aId);
      const b = state.players.find((p) => p.id === pair.bId);
      if (!a || !b) return '';
      return `
        <span class="pair-chip">
          <span>${escapeHtml(a.name)}</span>
          <span class="pair-chip-vs">VS</span>
          <span>${escapeHtml(b.name)}</span>
          <button type="button" class="pair-chip-remove" data-remove-pair="${pair.id}" title="해제">✕</button>
        </span>
      `;
    })
    .join('');
}

function renderSettings() {
  const s = state.settings;
  const fixedCount = state.players.filter((p) => p.active && p.fixTeam !== 'NONE').length;
  els.fixSummaryBadge.textContent = `Fix ${fixedCount}명`;

  els.teamSizeGroup.querySelectorAll('[data-size]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.size) === Number(s.teamSize));
  });
  els.raceModeGroup.querySelectorAll('[data-race]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.race === s.raceMode);
  });
  els.balanceModeGroup.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === s.balanceMode);
  });
  els.drawStyleGroup.querySelectorAll('[data-style]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.style === s.drawStyle);
  });

  const isKill = s.raceMode === 'KILL';
  els.labelTargetScore.textContent = isKill ? '목표 킬수 (0 = 무제한)' : '목표 딜량 (0 = 무제한)';
  els.inputTargetScore.step = isKill ? '5' : '500';
  if (document.activeElement !== els.inputTargetScore) {
    els.inputTargetScore.value = String(getCurrentTargetScore());
  }

  els.labelChickenBonus.textContent = isKill ? '치킨(1등) 킬 보너스' : '치킨(1등) 딜 보너스';
  els.inputChickenBonus.step = isKill ? '1' : '50';
  if (document.activeElement !== els.inputChickenBonus) {
    els.inputChickenBonus.value = String(getCurrentChickenBonus());
  }

  els.chkTop10Waive.checked = Boolean(s.top10Waive);
  els.chkPreventRepeat.checked = Boolean(s.preventRepeat);
  els.chkSound.checked = Boolean(s.soundEnabled);
}

function renderArena() {
  if (state.ui.isDrawing) return;

  const hasMatch = Boolean(state.currentMatch);
  els.btnRerollUnfixed.disabled = !hasMatch;
  els.btnResetTeams.disabled = !hasMatch;
  els.btnSwapSides.disabled = !hasMatch;
  els.btnCopyResult.disabled = !hasMatch;
  els.btnDiscordMatch.disabled = !hasMatch;

  if (!hasMatch) {
    els.matchBoardEmpty.classList.remove('hidden');
    els.matchSummary.classList.add('hidden');
    els.matchBoard.classList.add('hidden');
    els.swapHint.classList.add('hidden');
    els.raceSection.classList.add('hidden');
    return;
  }

  els.matchBoardEmpty.classList.add('hidden');
  els.matchSummary.classList.remove('hidden');
  els.matchBoard.classList.remove('hidden');
  els.swapHint.classList.remove('hidden');
  els.raceSection.classList.remove('hidden');

  const m = state.currentMatch.metrics;
  const isKill = state.settings.raceMode === 'KILL';
  els.teamAHandicap.textContent = fmtSigned(m.sumA);
  els.teamBHandicap.textContent = fmtSigned(m.sumB);
  els.teamASub.textContent = `판당 ${isKill ? '킬' : '딜'} 핸디캡 합`;
  els.teamBSub.textContent = `판당 ${isKill ? '킬' : '딜'} 핸디캡 합`;

  els.balanceGradeBadge.className = `grade-badge grade-${m.grade.toLowerCase()}`;
  els.balanceGradeBadge.textContent = `${m.grade} · ${m.gradeLabel}`;

  const pairInfo = m.totalPairs > 0 ? ` · 맞밸 ${m.pairsSplit}/${m.totalPairs}` : '';
  els.diffMetrics.textContent = `핸디캡 차 ${m.diff.toLocaleString()}${pairInfo}`;

  const renderSquadCol = (teamKey, label, list) => {
    const cls = teamKey === 'A' ? 'team-a' : 'team-b';
    const cards = list
      .map((p, idx) => {
        const isSel =
          state.ui.selectedSlot && state.ui.selectedSlot.team === teamKey && state.ui.selectedSlot.idx === idx;
        const hd = getPlayerHandicap(p);
        const hdCls = hd < 0 ? 'neg' : hd > 0 ? 'pos' : '';
        const isPinned = p.fixTeam === teamKey;
        return `
          <div class="slot-card${isSel ? ' selected' : ''}${isPinned ? ' fixed' : ''}" data-slot-team="${teamKey}" data-slot-idx="${idx}">
            <div class="slot-left">
              <span class="slot-num">${idx + 1}</span>
              <span class="slot-name">${escapeHtml(p.name)}</span>
            </div>
            <div class="slot-right">
              <span class="hd-badge ${hdCls}">${isKill ? '킬' : '딜'} ${fmtSigned(hd)}</span>
              <button type="button" class="pin-btn${isPinned ? ' pinned' : ''}" data-pin-team="${teamKey}" data-pin-idx="${idx}" title="이 팀에 고정(Fix)">
                ${isPinned ? '고정됨' : 'Fix'}
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="squad-column ${cls}">
        <div class="squad-col-head">
          <span>${label} (${list.length}명)</span>
          <span>합계 ${fmtSigned(teamKey === 'A' ? m.sumA : m.sumB)}</span>
        </div>
        ${cards}
      </div>
    `;
  };

  els.matchBoard.innerHTML =
    renderSquadCol('A', 'ALPHA SQUAD (A팀)', state.currentMatch.teamA) +
    renderSquadCol('B', 'BRAVO SQUAD (B팀)', state.currentMatch.teamB);

  renderRaceSection();
}

function renderRaceSection() {
  if (!state.currentMatch) return;
  ensureRaceState();
  const summary = computeFullRaceSummary();
  if (!summary) return;

  const isKill = state.settings.raceMode === 'KILL';
  const unit = isKill ? '킬' : '딜';
  const targetText = summary.target > 0 ? `목표 ${summary.target.toLocaleString()}${unit}` : '무제한 누적';
  els.raceModePill.textContent = `${isKill ? '킬 내전' : '딜 내전'} · ${targetText}`;

  const chickenBonus = getCurrentChickenBonus();

  const renderScoreCard = (teamKey, label, total, expr, teamHd) => {
    const pct = summary.target > 0 ? Math.max(0, Math.min(100, Math.round((total / summary.target) * 100))) : 0;
    const isWinner = summary.winner === teamKey;
    const remain = summary.target > 0 ? Math.max(0, summary.target - total) : null;
    const cls = teamKey === 'A' ? 'team-a' : 'team-b';

    const quickBtns = [];
    if (teamHd < 0) {
      quickBtns.push(`<button type="button" class="race-quick-btn penalty" data-team-delta="${teamKey}" data-delta="${teamHd}">핸디캡 ${teamHd}</button>`);
    }
    if (chickenBonus > 0) {
      quickBtns.push(`<button type="button" class="race-quick-btn bonus" data-team-delta="${teamKey}" data-delta="${chickenBonus}">치킨 +${chickenBonus.toLocaleString()}</button>`);
    }
    if (isKill) {
      quickBtns.push(`<button type="button" class="race-quick-btn" data-team-delta="${teamKey}" data-delta="1">+1</button>`);
      quickBtns.push(`<button type="button" class="race-quick-btn" data-team-delta="${teamKey}" data-delta="5">+5</button>`);
    } else {
      quickBtns.push(`<button type="button" class="race-quick-btn" data-team-delta="${teamKey}" data-delta="100">+100</button>`);
      quickBtns.push(`<button type="button" class="race-quick-btn" data-team-delta="${teamKey}" data-delta="500">+500</button>`);
    }

    return `
      <div class="race-team-score-card ${cls}${isWinner ? ' winner' : ''}" data-score-card="${teamKey}">
        <div class="race-score-top">
          <span class="race-team-label">${label}${isWinner ? ' · 목표 달성!' : ''}</span>
          <span class="race-total-val">${total.toLocaleString()}</span>
        </div>
        ${
          summary.target > 0
            ? `<div class="race-progress-track"><div class="race-progress-fill" style="width:${pct}%"></div></div>`
            : ''
        }
        <div class="race-score-meta">
          <span>${summary.target > 0 ? `달성률 ${pct}%` : '목표 무제한'}</span>
          <span>${remain !== null ? (remain === 0 ? '달성 완료' : `남은 ${unit}: ${remain.toLocaleString()}`) : ''}</span>
        </div>
        <div class="race-team-input-block">
          <input
            type="text"
            class="race-team-expr-input"
            data-team-expr="${teamKey}"
            value="${escapeHtml(expr)}"
            placeholder="${isKill ? '누적 수식 입력 (예: 8 + 12 - 2)' : '누적 수식 입력 (예: 1844 + 1591 - 450)'}"
          />
          <div class="race-quick-btns">${quickBtns.join('')}</div>
        </div>
      </div>
    `;
  };

  els.raceScoreboard.innerHTML =
    renderScoreCard('A', 'ALPHA SQUAD (A팀)', summary.totalA, state.race.teamExprA, summary.teamHdA) +
    renderScoreCard('B', 'BRAVO SQUAD (B팀)', summary.totalB, state.race.teamExprB, summary.teamHdB);

  renderOpggFeed();
}

function summarizeOpggPlayerStats() {
  const tracker = state.opggTracker || {};
  const matches = Array.isArray(tracker.recentMatches) ? tracker.recentMatches : [];
  const seenKeys = new Set();
  const teamTotals = {
    A: { games: 0, totalRawDmg: 0, totalRawKill: 0, totalNet: 0, top10: 0, chicken: 0 },
    B: { games: 0, totalRawDmg: 0, totalRawKill: 0, totalNet: 0, top10: 0, chicken: 0 },
  };
  const map = new Map();

  const teamOfName = new Map();
  if (state.currentMatch) {
    (state.currentMatch.teamA || []).forEach((p) => teamOfName.set(resolveCanonicalName(p.name), 'A'));
    (state.currentMatch.teamB || []).forEach((p) => teamOfName.set(resolveCanonicalName(p.name), 'B'));
  }

  for (const m of matches) {
    if (!m || typeof m !== 'object') continue;
    const tk = m.teamKey === 'B' ? 'B' : 'A';
    const dedupKey = m.entryKey || (m.matchId ? `${m.matchId}:${tk}` : `${tk}:${m.syncedAt || ''}:${m.mapLabel || ''}:${m.placement || 0}:${m.rawDmg || 0}`);
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const tt = teamTotals[tk];
    tt.games += 1;
    tt.totalRawDmg += Number(m.rawDmg) || 0;
    tt.totalRawKill += Number(m.rawKill) || 0;
    tt.totalNet += Number(m.netDelta) || 0;
    if (m.chicken || (Number(m.placement) > 0 && Number(m.placement) <= 10)) tt.top10 += 1;
    if (m.chicken || Number(m.placement) === 1) tt.chicken += 1;

    for (const p of Array.isArray(m.players) ? m.players : []) {
      const cname = resolveCanonicalName(p.name || p.pubgName || '');
      if (!cname) continue;
      if (!map.has(cname)) {
        const rm = findRosterMember(cname);
        map.set(cname, {
          name: cname,
          pubgName: p.pubgName || rm?.pubgName || '',
          teamKey: teamOfName.get(cname) || tk,
          games: 0,
          totalDmg: 0,
          totalKills: 0,
          maxDmg: 0,
          zeroDmgGames: 0,
        });
      }
      const cur = map.get(cname);
      const dmg = Math.max(0, Math.round(Number(p.damage) || 0));
      const kills = Math.max(0, Math.round(Number(p.kills) || 0));
      cur.games += 1;
      cur.totalDmg += dmg;
      cur.totalKills += kills;
      if (dmg > cur.maxDmg) cur.maxDmg = dmg;
      if (dmg === 0) cur.zeroDmgGames += 1;
      if (!cur.pubgName && p.pubgName) cur.pubgName = p.pubgName;
    }
  }

  const players = Array.from(map.values())
    .map((p) => ({
      ...p,
      avgDmg: p.games > 0 ? Math.round(p.totalDmg / p.games) : 0,
      avgKills: p.games > 0 ? Number((p.totalKills / p.games).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.avgDmg - a.avgDmg || b.totalDmg - a.totalDmg || b.totalKills - a.totalKills);

  return {
    matchCount: seenKeys.size,
    teams: {
      A: {
        ...teamTotals.A,
        avgRawDmg: teamTotals.A.games > 0 ? Math.round(teamTotals.A.totalRawDmg / teamTotals.A.games) : 0,
      },
      B: {
        ...teamTotals.B,
        avgRawDmg: teamTotals.B.games > 0 ? Math.round(teamTotals.B.totalRawDmg / teamTotals.B.games) : 0,
      },
    },
    players,
  };
}

function renderOpggFeed() {
  if (!els.raceOpggFeed) return;
  const tracker = state.opggTracker || {};
  const matches = Array.isArray(tracker.recentMatches) ? tracker.recentMatches : [];
  const lastSyncStr = tracker.lastSyncAt
    ? new Date(tracker.lastSyncAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '대기 중';

  if (matches.length === 0 && !tracker.lastSyncAt && !tracker.lastError) {
    els.raceOpggFeed.innerHTML =
      '<div class="opgg-feed-head"><span class="opgg-feed-title">OP.GG 스팀 전적 자동 반영</span><span>게임 종료 후 OP.GG 반영 시 봇이 자동으로 팀 스코어에 합산합니다. (수동: /배그 전적동기화)</span></div>';
    return;
  }

  const playerStats = summarizeOpggPlayerStats();
  const teamStatsHtml =
    playerStats.teams.A.games > 0 || playerStats.teams.B.games > 0
      ? `
        <div class="opgg-team-summary-row">
          <div class="opgg-team-stat team-a">
            <strong>ALPHA (A팀)</strong>
            <span>${playerStats.teams.A.games}판 · 판당 평균 <b>${playerStats.teams.A.avgRawDmg.toLocaleString()}딜</b> · 총 ${playerStats.teams.A.totalRawDmg.toLocaleString()}딜 / ${playerStats.teams.A.totalRawKill}킬 · Top10 ${playerStats.teams.A.top10}회 · 치킨 ${playerStats.teams.A.chicken}회</span>
          </div>
          <div class="opgg-team-stat team-b">
            <strong>BRAVO (B팀)</strong>
            <span>${playerStats.teams.B.games}판 · 판당 평균 <b>${playerStats.teams.B.avgRawDmg.toLocaleString()}딜</b> · 총 ${playerStats.teams.B.totalRawDmg.toLocaleString()}딜 / ${playerStats.teams.B.totalRawKill}킬 · Top10 ${playerStats.teams.B.top10}회 · 치킨 ${playerStats.teams.B.chicken}회</span>
          </div>
        </div>
      `
      : '';

  const playerCardsHtml =
    playerStats.players.length > 0
      ? `
        <div class="opgg-player-stats-wrap">
          <div class="opgg-subhead">개인별 OP.GG 딜량 · 판수 통계 (${playerStats.matchCount}경기 기준)</div>
          <div class="opgg-player-grid">
            ${playerStats.players
              .map((p, idx) => {
                const tCls = p.teamKey === 'A' ? 'team-a' : p.teamKey === 'B' ? 'team-b' : '';
                const tBadge = p.teamKey === 'A' ? 'A' : p.teamKey === 'B' ? 'B' : '-';
                return `
                  <div class="opgg-player-stat-card ${tCls}">
                    <div class="opgg-ps-top">
                      <span class="opgg-ps-name"><span class="opgg-ps-rank">#${idx + 1}</span> <span class="opgg-ps-team ${tCls}">${tBadge}</span> ${escapeHtml(p.name)}${p.pubgName ? ` <small>${escapeHtml(p.pubgName)}</small>` : ''}</span>
                      <span class="opgg-ps-avg">${p.avgDmg.toLocaleString()}<small>평균딜</small></span>
                    </div>
                    <div class="opgg-ps-meta">
                      <span><b>${p.games}</b>판</span>
                      <span>총 <b>${p.totalDmg.toLocaleString()}</b>딜</span>
                      <span><b>${p.totalKills}</b>킬 (${p.avgKills})</span>
                      <span>최고 <b>${p.maxDmg.toLocaleString()}</b></span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `
      : '';

  const rowsHtml = matches
    .slice(0, 60)
    .map((m) => {
      const teamLabel = m.teamKey === 'A' ? 'ALPHA (A팀)' : 'BRAVO (B팀)';
      const cls = m.teamKey === 'A' ? 'team-a' : 'team-b';
      const rankTag = m.chicken ? '1위 치킨' : m.waived ? `#${m.placement} (Top10 면제)` : `#${m.placement}`;
      const sign = m.netDelta >= 0 ? `+${Number(m.netDelta).toLocaleString()}` : Number(m.netDelta).toLocaleString();
      const playerLine = (m.players || [])
        .map((p) => `${escapeHtml(p.name)} ${Number(p.damage || 0).toLocaleString()}딜/${Number(p.kills || 0)}킬`)
        .join(' · ');
      return `
        <div class="opgg-match-item ${cls}">
          <div class="opgg-match-top">
            <span>${teamLabel} · ${escapeHtml(m.mapLabel || '매치')} · ${rankTag}</span>
            <span class="opgg-match-net">${sign}</span>
          </div>
          <div class="opgg-match-players">딜 ${Number(m.rawDmg || 0).toLocaleString()} · 킬 ${Number(m.rawKill || 0)} · 핸디캡 ${Number(m.handicapApplied || 0)}${m.chickenBonus ? ` · 치킨 +${m.chickenBonus}` : ''} | ${playerLine}</div>
        </div>
      `;
    })
    .join('');

  els.raceOpggFeed.innerHTML = `
    <div class="opgg-feed-head">
      <span class="opgg-feed-title">OP.GG 스팀 전적 자동 반영 (${matches.length}건)</span>
      <span>최근 동기화: ${escapeHtml(lastSyncStr)}${tracker.lastError ? ` · 오류: ${escapeHtml(tracker.lastError)}` : ''}</span>
    </div>
    ${teamStatsHtml}
    ${playerCardsHtml}
    ${rowsHtml ? `<div class="opgg-subhead" style="margin-top:4px;">매치별 상세 내역</div><div class="opgg-feed-list">${rowsHtml}</div>` : ''}
  `;
}

function renderHistoryView() {
  const totalGames = state.history.length;
  const dmgGames = state.history.filter((h) => h.raceMode !== 'KILL').length;
  const killGames = state.history.filter((h) => h.raceMode === 'KILL').length;

  els.pubgKpiStrip.innerHTML = `
    <div class="kpi-card"><div class="kpi-label">총 내전 기록</div><div class="kpi-value">${totalGames}판</div></div>
    <div class="kpi-card"><div class="kpi-label">딜 내전</div><div class="kpi-value">${dmgGames}판</div></div>
    <div class="kpi-card"><div class="kpi-label">킬 내전</div><div class="kpi-value">${killGames}판</div></div>
  `;

  if (totalGames === 0) {
    els.pubgHistoryList.innerHTML =
      '<div class="empty-state"><p>아직 저장된 배그 내전 기록이 없습니다.</p><p class="empty-hint">누적 레이스 점수판에서 [결과 저장]을 누르면 여기에 기록됩니다.</p></div>';
    return;
  }

  els.pubgHistoryList.innerHTML = state.history
    .map((h) => {
      const modeLabel = h.raceMode === 'KILL' ? '킬 내전' : '딜 내전';
      const winTeam = h.winner === 'A' ? 'ALPHA (A팀) 승' : h.winner === 'B' ? 'BRAVO (B팀) 승' : '무승부/진행중';
      return `
        <article class="history-card">
          <div class="history-card-head">
            <div>
              <div class="history-card-title">${escapeHtml(h.label || `${modeLabel} 결과`)} · ${winTeam}</div>
              <div class="history-card-meta">${escapeHtml(h.date || '')} · ${modeLabel} · 최종 ${Number(h.totalA || 0).toLocaleString()} vs ${Number(h.totalB || 0).toLocaleString()}</div>
            </div>
            <button type="button" class="btn btn-xs btn-danger-ghost" data-delete-history="${h.id}">삭제</button>
          </div>
          <div class="history-teams-grid">
            <div class="history-team-box${h.winner === 'A' ? ' winner' : ''}">
              <strong>ALPHA (A팀) — ${Number(h.totalA || 0).toLocaleString()}</strong>
              <div>${(h.teamA || []).map((n) => escapeHtml(n)).join(' · ')}</div>
            </div>
            <div class="history-team-box${h.winner === 'B' ? ' winner' : ''}">
              <strong>BRAVO (B팀) — ${Number(h.totalB || 0).toLocaleString()}</strong>
              <div>${(h.teamB || []).map((n) => escapeHtml(n)).join(' · ')}</div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderRosterModal() {
  if (!els.rosterList) return;
  if (state.roster.length === 0) {
    els.rosterList.innerHTML =
      '<div class="empty-state"><p>등록된 공유 멤버가 없습니다.</p></div>';
    return;
  }
  const activeNames = new Set(state.players.map((p) => normalizeKey(p.name)));
  els.rosterList.innerHTML = state.roster
    .map((m) => {
      const joined = activeNames.has(normalizeKey(m.name));
      const defs = getDefaultHandicapsForName(m.name);
      const dmg = Number.isFinite(Number(m.pubgDmgHandicap)) ? Number(m.pubgDmgHandicap) : defs.dmg;
      const kill = Number.isFinite(Number(m.pubgKillHandicap)) ? Number(m.pubgKillHandicap) : defs.kill;
      return `
        <div class="roster-card${joined ? ' in-lobby' : ''}">
          <div class="roster-info">
            <div class="roster-name">${escapeHtml(m.name)}${m.pubgName ? `<span class="roster-pubg-pill">${escapeHtml(m.pubgName)}</span>` : ''}${m.riotId ? ` <span style="font-size:11px;color:var(--text-muted);font-weight:500;">(${escapeHtml(m.riotId)})</span>` : ''}</div>
            <div class="roster-meta">딜 ${fmtSigned(dmg)} · 킬 ${fmtSigned(kill)}</div>
          </div>
          <div class="roster-card-actions">
            <button type="button" class="btn btn-xs ${joined ? 'btn-secondary' : 'btn-primary'}" data-roster-modal-toggle="${escapeHtml(m.name)}">
              ${joined ? '명단 제외' : '명단 추가'}
            </button>
            <button type="button" class="btn btn-xs btn-ghost" data-roster-modal-edit="${escapeHtml(m.name)}">수정</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderAll() {
  renderSyncStatusUI();
  renderMainView();
  renderQuickRosterStrip();
  renderPlayerList();
  renderPairPanel();
  renderSettings();
  renderArena();
  renderHistoryView();
  renderRosterModal();
}

// =========================================================
// Discord Webhook & Copy Result
// =========================================================
function buildMatchSummaryText() {
  if (!state.currentMatch) return '';
  const { teamA, teamB, metrics } = state.currentMatch;
  const isKill = state.settings.raceMode === 'KILL';
  const summary = computeFullRaceSummary();

  const fmtTeam = (arr) =>
    arr.map((p, idx) => `${idx + 1}. ${p.name} (${fmtSigned(getPlayerHandicap(p))})`).join('\n');

  let text = `[PUBG ${teamA.length}v${teamB.length} ${isKill ? '킬' : '딜'} 내전 대진표]\n`;
  text += `핸디캡 합: A팀 ${fmtSigned(metrics.sumA)} vs B팀 ${fmtSigned(metrics.sumB)} (차이 ${metrics.diff})\n\n`;
  text += `ALPHA SQUAD (A팀)\n${fmtTeam(teamA)}\n\n`;
  text += `BRAVO SQUAD (B팀)\n${fmtTeam(teamB)}`;

  if (summary && (summary.totalA !== 0 || summary.totalB !== 0)) {
    text += `\n\n현재 스코어: A팀 ${summary.totalA.toLocaleString()} vs B팀 ${summary.totalB.toLocaleString()}`;
    if (summary.target > 0) text += ` (목표 ${summary.target.toLocaleString()})`;
  }
  return text;
}

async function sendDiscordResult() {
  if (!state.currentMatch) return;
  if (!state.cloud.discordWebhook) {
    showToast('먼저 상단 DB 버튼에서 Discord 웹훅 URL을 설정하세요.', 'error');
    els.modalSync.classList.remove('hidden');
    return;
  }
  const { teamA, teamB, metrics } = state.currentMatch;
  const isKill = state.settings.raceMode === 'KILL';
  const summary = computeFullRaceSummary();

  const fmtField = (arr) =>
    arr.map((p, i) => `\`#${i + 1}\` **${p.name}** (${fmtSigned(getPlayerHandicap(p))})`).join('\n');

  const fields = [
    { name: 'ALPHA SQUAD (A팀)', value: fmtField(teamA), inline: true },
    { name: 'BRAVO SQUAD (B팀)', value: fmtField(teamB), inline: true },
  ];
  if (summary) {
    fields.push({
      name: '현재 레이스 스코어',
      value: `A팀 **${summary.totalA.toLocaleString()}** vs B팀 **${summary.totalB.toLocaleString()}**${summary.target > 0 ? ` (목표 ${summary.target.toLocaleString()})` : ''}`,
      inline: false,
    });
  }

  try {
    const res = await fetch(state.cloud.discordWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title: `배그 ${teamA.length}v${teamB.length} ${isKill ? '킬 내전' : '딜 내전'}`,
            description: `밸런스 **${metrics.grade}** · 핸디캡 합 A(${fmtSigned(metrics.sumA)}) vs B(${fmtSigned(metrics.sumB)})`,
            color: 2447295,
            fields,
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showToast('Discord 채널로 대진표/스코어를 전송했습니다!', 'success');
  } catch (err) {
    showToast(`Discord 전송 실패: ${err.message}`, 'error');
  }
}

// =========================================================
// Event Bindings
// =========================================================
function bindEvents() {
  // Main view switcher
  els.mainViewTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-main-view]');
    if (!btn) return;
    state.mainView = btn.dataset.mainView === 'history' ? 'history' : 'arena';
    renderMainView();
  });
  els.btnBackToArena?.addEventListener('click', () => {
    state.mainView = 'arena';
    renderMainView();
  });

  // Modal open/close
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $(btn.dataset.close)?.classList.add('hidden');
    });
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  els.btnOpenBulk?.addEventListener('click', () => els.modalBulk.classList.remove('hidden'));
  els.btnOpenRoster?.addEventListener('click', () => {
    renderRosterModal();
    els.modalRoster.classList.remove('hidden');
  });
  els.btnOpenSync?.addEventListener('click', () => {
    renderSyncStatusUI();
    els.modalSync.classList.remove('hidden');
  });

  // Quick roster strip toggle
  els.quickRosterStrip?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-roster-toggle]');
    if (!chip) return;
    const member = state.roster.find((m) => m.name === chip.dataset.rosterToggle);
    if (member) togglePlayerFromRoster(member);
  });

  // Apply default handicaps
  els.btnApplyDefaultHandicaps?.addEventListener('click', applyDefaultHandicapsToList);

  // Save current participants' handicaps to shared roster
  els.btnSaveToRoster?.addEventListener('click', async () => {
    if (state.players.length === 0) {
      showToast('저장할 참가자가 없습니다.', 'error');
      return;
    }
    const updates = state.players.map((p) => ({
      name: p.name,
      pubgDmgHandicap: p.dmgHandicap,
      pubgKillHandicap: p.killHandicap,
    }));
    const ok = await pushSharedRoster(updates);
    if (ok) {
      renderAll();
      showToast('공유 멤버 풀에 배그 핸디캡을 저장했습니다!', 'success');
    }
  });

  // Add player form
  els.addPlayerForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const rawName = els.inputName.value.trim();
    if (!rawName) return;
    const canonical = resolveCanonicalName(rawName);
    const defs = getDefaultHandicapsForName(canonical);
    const dmgInput = Number(els.inputDmgHandicap.value);
    const killInput = Number(els.inputKillHandicap.value);
    const dmg = dmgInput !== 0 ? dmgInput : defs.dmg;
    const kill = killInput !== 0 ? killInput : defs.kill;

    if (addPlayer(canonical, dmg, kill)) {
      els.inputName.value = '';
      els.inputDmgHandicap.value = '0';
      els.inputKillHandicap.value = '0';
      els.inputName.focus();
    }
  });

  // Auto-fill defaults when typing known name
  els.inputName?.addEventListener('change', () => {
    const canonical = resolveCanonicalName(els.inputName.value);
    if (!canonical) return;
    const defs = getDefaultHandicapsForName(canonical);
    if (Number(els.inputDmgHandicap.value) === 0 && defs.dmg !== 0) {
      els.inputDmgHandicap.value = String(defs.dmg);
    }
    if (Number(els.inputKillHandicap.value) === 0 && defs.kill !== 0) {
      els.inputKillHandicap.value = String(defs.kill);
    }
  });

  els.btnCancelPairing?.addEventListener('click', () => {
    state.ui.pairingSourceId = null;
    renderPlayerList();
  });

  // Player list interactions
  els.playerList?.addEventListener('click', (e) => {
    const item = e.target.closest('.player-item');
    if (!item) return;
    const id = item.dataset.playerId;
    const player = state.players.find((p) => p.id === id);
    if (!player) return;

    if (state.ui.pairingSourceId && state.ui.pairingSourceId !== id && !e.target.closest('[data-action="remove"]')) {
      createPair(state.ui.pairingSourceId, id);
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'remove') {
      state.players = state.players.filter((p) => p.id !== id);
      if (state.ui.pairingSourceId === id) state.ui.pairingSourceId = null;
      sanitizePairs();
      saveState();
      renderAll();
    } else if (action === 'pair') {
      if (state.ui.pairingSourceId === id) state.ui.pairingSourceId = null;
      else if (getPartnerId(id)) {
        removePairByPlayer(id);
        saveState();
        renderAll();
        showToast(`${player.name} 맞밸 페어를 해제했습니다.`, 'info');
        return;
      } else {
        state.ui.pairingSourceId = id;
      }
      renderPlayerList();
    }
  });

  els.playerList?.addEventListener('change', (e) => {
    const item = e.target.closest('.player-item');
    if (!item) return;
    const id = item.dataset.playerId;
    const player = state.players.find((p) => p.id === id);
    if (!player) return;

    const action = e.target.dataset.action;
    if (action === 'toggle-active') {
      player.active = e.target.checked;
    } else if (action === 'edit-name') {
      const nextName = resolveCanonicalName(e.target.value);
      if (nextName) player.name = nextName;
    } else if (action === 'edit-dmg') {
      player.dmgHandicap = Math.round(Number(e.target.value) || 0);
    } else if (action === 'edit-kill') {
      player.killHandicap = Math.round(Number(e.target.value) || 0);
    } else if (action === 'fix-team') {
      player.fixTeam = e.target.value;
    }

    if (state.currentMatch) {
      const byId = new Map(state.players.map((p) => [p.id, p]));
      state.currentMatch.teamA = state.currentMatch.teamA.map((p) => byId.get(p.id) || p);
      state.currentMatch.teamB = state.currentMatch.teamB.map((p) => byId.get(p.id) || p);
      state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.teamA, state.currentMatch.teamB);
    }
    saveState();
    renderAll();
  });

  // Pair builder
  els.btnAddPair?.addEventListener('click', () => {
    createPair(els.pairSelectA.value, els.pairSelectB.value);
  });
  els.btnClearPairs?.addEventListener('click', () => {
    state.pairs = [];
    state.ui.pairingSourceId = null;
    saveState();
    renderAll();
  });
  els.pairList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-pair]');
    if (!btn) return;
    state.pairs = state.pairs.filter((pair) => pair.id !== btn.dataset.removePair);
    saveState();
    renderAll();
  });

  // Settings controls
  els.teamSizeGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-size]');
    if (!btn) return;
    state.settings.teamSize = Number(btn.dataset.size) === 3 ? 3 : 4;
    saveState();
    renderAll();
  });
  els.raceModeGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-race]');
    if (!btn) return;
    state.settings.raceMode = btn.dataset.race === 'KILL' ? 'KILL' : 'DAMAGE';
    if (state.currentMatch) {
      state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.teamA, state.currentMatch.teamB);
    }
    saveState();
    renderAll();
  });
  els.balanceModeGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    state.settings.balanceMode = btn.dataset.mode === 'RANDOM' ? 'RANDOM' : 'HANDICAP_BALANCE';
    saveState();
    renderSettings();
  });
  els.drawStyleGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-style]');
    if (!btn) return;
    state.settings.drawStyle = btn.dataset.style;
    saveState();
    renderSettings();
  });

  els.inputTargetScore?.addEventListener('change', () => {
    const val = Math.max(0, Math.round(Number(els.inputTargetScore.value) || 0));
    if (state.settings.raceMode === 'KILL') state.settings.targetScoreKill = val;
    else state.settings.targetScoreDamage = val;
    saveState();
    renderRaceSection();
  });
  els.inputChickenBonus?.addEventListener('change', () => {
    const val = Math.max(0, Math.round(Number(els.inputChickenBonus.value) || 0));
    if (state.settings.raceMode === 'KILL') state.settings.chickenBonusKill = val;
    else state.settings.chickenBonusDamage = val;
    saveState();
    renderRaceSection();
  });
  els.chkTop10Waive?.addEventListener('change', () => {
    state.settings.top10Waive = els.chkTop10Waive.checked;
    saveState();
    renderRaceSection();
  });
  els.chkPreventRepeat?.addEventListener('change', () => {
    state.settings.preventRepeat = els.chkPreventRepeat.checked;
    saveState();
  });
  els.chkSound?.addEventListener('change', () => {
    state.settings.soundEnabled = els.chkSound.checked;
    saveState();
  });

  // Arena toolbar
  els.btnRoll?.addEventListener('click', () => rollTeams({ keepFixed: false }));
  els.btnRerollUnfixed?.addEventListener('click', () => rollTeams({ keepFixed: true }));
  els.btnSkipDraw?.addEventListener('click', finishDrawImmediately);
  els.btnResetTeams?.addEventListener('click', resetAssignedTeams);

  els.btnSwapSides?.addEventListener('click', () => {
    if (!state.currentMatch) return;
    const tmp = state.currentMatch.teamA;
    state.currentMatch.teamA = state.currentMatch.teamB;
    state.currentMatch.teamB = tmp;
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.teamA, state.currentMatch.teamB);
    saveState();
    renderArena();
    showToast('A팀과 B팀 진영을 바꿨습니다.', 'info');
  });

  els.btnClearFixes?.addEventListener('click', () => {
    state.players.forEach((p) => {
      p.fixTeam = 'NONE';
    });
    if (state.currentMatch) {
      state.currentMatch.teamA.forEach((p) => (p.fixTeam = 'NONE'));
      state.currentMatch.teamB.forEach((p) => (p.fixTeam = 'NONE'));
    }
    saveState();
    renderAll();
    showToast('모든 Fix 고정을 해제했습니다.', 'info');
  });

  els.btnCopyResult?.addEventListener('click', async () => {
    const text = buildMatchSummaryText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('대진표를 클립보드에 복사했습니다!', 'success');
    } catch {
      showToast('클립보드 복사에 실패했습니다.', 'error');
    }
  });

  els.btnDiscordMatch?.addEventListener('click', sendDiscordResult);

  // Match board click (pin or manual swap)
  els.matchBoard?.addEventListener('click', (e) => {
    if (!state.currentMatch) return;
    const pinBtn = e.target.closest('[data-pin-team]');
    if (pinBtn) {
      e.stopPropagation();
      const teamKey = pinBtn.dataset.pinTeam;
      const idx = Number(pinBtn.dataset.pinIdx);
      const list = teamKey === 'A' ? state.currentMatch.teamA : state.currentMatch.teamB;
      const slotPlayer = list[idx];
      if (!slotPlayer) return;
      const nextFix = slotPlayer.fixTeam === teamKey ? 'NONE' : teamKey;
      slotPlayer.fixTeam = nextFix;
      const real = state.players.find((p) => p.id === slotPlayer.id);
      if (real) real.fixTeam = nextFix;
      saveState();
      renderAll();
      return;
    }

    const card = e.target.closest('.slot-card');
    if (!card) return;
    const teamKey = card.dataset.slotTeam;
    const idx = Number(card.dataset.slotIdx);
    const prev = state.ui.selectedSlot;

    if (!prev) {
      state.ui.selectedSlot = { team: teamKey, idx };
      renderArena();
      return;
    }
    if (prev.team === teamKey && prev.idx === idx) {
      state.ui.selectedSlot = null;
      renderArena();
      return;
    }

    const list1 = prev.team === 'A' ? state.currentMatch.teamA : state.currentMatch.teamB;
    const list2 = teamKey === 'A' ? state.currentMatch.teamA : state.currentMatch.teamB;
    const tmp = list1[prev.idx];
    list1[prev.idx] = list2[idx];
    list2[idx] = tmp;

    state.ui.selectedSlot = null;
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.teamA, state.currentMatch.teamB);
    saveState();
    renderArena();
    showToast('두 선수의 자리를 맞바꿨습니다.', 'info');
  });

  // Continuous Race Scoreboard events
  els.btnResetRace?.addEventListener('click', () => {
    state.race = { teamExprA: '', teamExprB: '' };
    state.opggTracker = { appliedMatchIds: [], lastSyncAt: 0, lastError: '', recentMatches: [] };
    saveState();
    renderRaceSection();
    showToast('누적 레이스 점수를 0으로 초기화했습니다.', 'info');
  });

  els.raceScoreboard?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-team-expr]');
    if (!inp) return;
    ensureRaceState();
    const teamKey = inp.dataset.teamExpr;
    if (teamKey === 'A') state.race.teamExprA = inp.value;
    else state.race.teamExprB = inp.value;

    const summary = computeFullRaceSummary();
    if (summary) {
      const isKill = state.settings.raceMode === 'KILL';
      const unit = isKill ? '킬' : '딜';
      els.raceScoreboard.querySelectorAll('.race-team-score-card').forEach((sc, idx) => {
        const key = idx === 0 ? 'A' : 'B';
        const total = idx === 0 ? summary.totalA : summary.totalB;
        const isWinner = summary.winner === key;
        const labelEl = sc.querySelector('.race-team-label');
        if (labelEl) {
          labelEl.textContent = `${key === 'A' ? 'ALPHA SQUAD (A팀)' : 'BRAVO SQUAD (B팀)'}${isWinner ? ' · 목표 달성!' : ''}`;
        }
        const valEl = sc.querySelector('.race-total-val');
        if (valEl) valEl.textContent = total.toLocaleString();
        const fillEl = sc.querySelector('.race-progress-fill');
        if (fillEl && summary.target > 0) {
          fillEl.style.width = `${Math.max(0, Math.min(100, Math.round((total / summary.target) * 100)))}%`;
        }
        const metaEl = sc.querySelector('.race-score-meta');
        if (metaEl) {
          const pct = summary.target > 0 ? Math.max(0, Math.min(100, Math.round((total / summary.target) * 100))) : 0;
          const rem = summary.target > 0 ? Math.max(0, summary.target - total) : null;
          metaEl.innerHTML = `<span>${summary.target > 0 ? `달성률 ${pct}%` : '목표 무제한'}</span><span>${rem !== null ? (rem === 0 ? '달성 완료' : `남은 ${unit}: ${rem.toLocaleString()}`) : ''}</span>`;
        }
        sc.classList.toggle('winner', isWinner);
      });
    }
    saveState();
  });

  els.raceScoreboard?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-team-delta]');
    if (!btn) return;
    ensureRaceState();
    const teamKey = btn.dataset.teamDelta;
    const delta = Number(btn.dataset.delta) || 0;
    if (!delta) return;
    const prop = teamKey === 'A' ? 'teamExprA' : 'teamExprB';
    const prev = String(state.race[prop] || '').trim();
    const token = delta >= 0 ? (prev ? `+ ${delta}` : `${delta}`) : `- ${Math.abs(delta)}`;
    state.race[prop] = prev ? `${prev} ${token}` : token;
    saveState();
    renderRaceSection();
  });

  els.btnSaveRace?.addEventListener('click', () => {
    if (!state.currentMatch) return;
    const summary = computeFullRaceSummary();
    if (!summary) return;
    const winSide = summary.totalA > summary.totalB ? 'A' : summary.totalB > summary.totalA ? 'B' : 'DRAW';
    const item = {
      id: uid('pubgh_'),
      date: new Date().toISOString().slice(0, 10),
      label: `${state.currentMatch.teamA.length}v${state.currentMatch.teamB.length} ${state.settings.raceMode === 'KILL' ? '킬' : '딜'} 내전`,
      raceMode: state.settings.raceMode,
      totalA: summary.totalA,
      totalB: summary.totalB,
      winner: winSide,
      teamA: state.currentMatch.teamA.map((p) => p.name),
      teamB: state.currentMatch.teamB.map((p) => p.name),
      createdAt: Date.now(),
    };
    state.history.unshift(item);
    saveState();
    renderAll();
    showToast('배그 내전 기록에 저장했습니다!', 'success');
  });

  // History delete
  els.pubgHistoryList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delete-history]');
    if (!btn) return;
    state.history = state.history.filter((h) => h.id !== btn.dataset.deleteHistory);
    saveState();
    renderAll();
    showToast('기록을 삭제했습니다.', 'info');
  });

  // Bulk import
  els.btnApplyBulk?.addEventListener('click', () => {
    const raw = els.bulkTextarea.value || '';
    const lines = raw.split(/\r?\n/);
    const replace = els.chkBulkReplace.checked;

    if (replace) {
      state.players = [];
      state.pairs = [];
      state.ui.pairingSourceId = null;
    }

    let added = 0;
    const pendingPairs = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const vsMatch = trimmed.split(/\s+(?:vs|VS|↔|<->)\s+/);
      if (vsMatch.length === 2) {
        const p1 = parseBulkLine(vsMatch[0]);
        const p2 = parseBulkLine(vsMatch[1]);
        if (p1 && addPlayer(p1.name, p1.dmg, p1.kill, { silent: true })) added++;
        if (p2 && addPlayer(p2.name, p2.dmg, p2.kill, { silent: true })) added++;
        if (p1 && p2) pendingPairs.push([p1.name, p2.name]);
        continue;
      }
      const parsed = parseBulkLine(trimmed);
      if (parsed && addPlayer(parsed.name, parsed.dmg, parsed.kill, { silent: true })) added++;
    }

    for (const [n1, n2] of pendingPairs) {
      const a = state.players.find((p) => normalizeKey(p.name) === normalizeKey(n1));
      const b = state.players.find((p) => normalizeKey(p.name) === normalizeKey(n2));
      if (a && b) createPair(a.id, b.id);
    }

    els.modalBulk.classList.add('hidden');
    saveState();
    renderAll();
    showToast(`${added}명 일괄 적용 완료!`, 'success');
  });

  // Roster modal interactions
  els.rosterAddForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = resolveCanonicalName(els.rosterInputName.value);
    if (!name) return;
    const pubgName = String(els.rosterInputPubg?.value || '').trim();
    const dmg = Math.round(Number(els.rosterInputDmg.value) || 0);
    const kill = Math.round(Number(els.rosterInputKill.value) || 0);

    const existing = findRosterMember(name);
    const payload = existing
      ? [{ ...existing, pubgName: pubgName || existing.pubgName || '', pubgDmgHandicap: dmg, pubgKillHandicap: kill }]
      : [{ id: uid('ros_'), name, ...(pubgName ? { pubgName } : {}), pubgDmgHandicap: dmg, pubgKillHandicap: kill }];

    const ok = await pushSharedRoster(payload);
    if (ok) {
      // Update active player if present
      const p = state.players.find((x) => normalizeKey(x.name) === normalizeKey(name));
      if (p) {
        p.dmgHandicap = dmg;
        p.killHandicap = kill;
        saveState();
      }
      els.rosterInputName.value = '';
      if (els.rosterInputPubg) els.rosterInputPubg.value = '';
      els.rosterInputDmg.value = '0';
      els.rosterInputKill.value = '0';
      renderAll();
      showToast(`${name} 정보/핸디캡이 공유 멤버 풀에 반영되었습니다!`, 'success');
    }
  });

  els.rosterList?.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-roster-modal-toggle]');
    if (toggleBtn) {
      const m = state.roster.find((x) => x.name === toggleBtn.dataset.rosterModalToggle);
      if (m) togglePlayerFromRoster(m);
      return;
    }
    const editBtn = e.target.closest('[data-roster-modal-edit]');
    if (editBtn) {
      const m = state.roster.find((x) => x.name === editBtn.dataset.rosterModalEdit);
      if (!m) return;
      const defs = getDefaultHandicapsForName(m.name);
      const dmg = Number.isFinite(Number(m.pubgDmgHandicap)) ? Number(m.pubgDmgHandicap) : defs.dmg;
      const kill = Number.isFinite(Number(m.pubgKillHandicap)) ? Number(m.pubgKillHandicap) : defs.kill;
      els.rosterInputName.value = m.name;
      if (els.rosterInputPubg) els.rosterInputPubg.value = m.pubgName || '';
      els.rosterInputDmg.value = String(dmg);
      els.rosterInputKill.value = String(kill);
      els.rosterInputName.focus();
    }
  });

  // Discord chat parser modal
  const updateDiscordPreview = () => {
    const { matched, unmatched } = parseDiscordChatText(els.discordParseTextarea.value);
    if (matched.length === 0 && unmatched.length === 0) {
      els.discordParsePreview.innerHTML =
        '<div class="pair-empty-hint">채팅 내용을 붙여넣으면 선수별 인식 결과가 여기에 미리 표시됩니다.</div>';
      return;
    }
    const matchedHtml = matched
      .map(
        (m) => `
        <div class="parse-preview-row">
          <span><strong>${escapeHtml(m.player.name)}</strong> (${m.speakers.map(escapeHtml).join(', ')})</span>
          <span><code>${escapeHtml(m.expr)}</code> → 합계 <strong>${m.value.toLocaleString()}</strong></span>
        </div>
      `
      )
      .join('');
    const unmatchedHtml = unmatched
      .map(
        (u) => `
        <div class="parse-preview-row unmatched">
          <span>미매칭: <strong>${escapeHtml(u.speakerRaw)}</strong></span>
          <span><code>${escapeHtml(u.expr)}</code> (${u.value.toLocaleString()})</span>
        </div>
      `
      )
      .join('');
    els.discordParsePreview.innerHTML = matchedHtml + unmatchedHtml;
  };

  els.btnOpenDiscordParse?.addEventListener('click', () => {
    updateDiscordPreview();
    els.modalDiscordParse.classList.remove('hidden');
  });
  els.discordParseTextarea?.addEventListener('input', updateDiscordPreview);

  els.btnApplyDiscordParse?.addEventListener('click', () => {
    if (!state.currentMatch) {
      showToast('먼저 팀 추첨을 완료하세요.', 'error');
      return;
    }
    const { matched } = parseDiscordChatText(els.discordParseTextarea.value);
    if (matched.length === 0) {
      showToast('현재 대진표 선수와 일치하는 점수를 찾지 못했습니다.', 'error');
      return;
    }
    ensureRaceState();
    const idsA = new Set(state.currentMatch.teamA.map((p) => p.id));
    let sumA = 0;
    let sumB = 0;
    for (const m of matched) {
      if (idsA.has(m.player.id)) sumA += m.value;
      else sumB += m.value;
    }
    const appendMode = els.chkDiscordParseAppend.checked;
    const applyTeam = (prop, delta) => {
      if (delta === 0) return;
      const prev = String(state.race[prop] || '').trim();
      if (!appendMode || !prev) {
        state.race[prop] = String(delta);
      } else {
        state.race[prop] = `${prev} ${delta >= 0 ? `+ ${delta}` : `- ${Math.abs(delta)}`}`;
      }
    };
    applyTeam('teamExprA', sumA);
    applyTeam('teamExprB', sumB);

    els.modalDiscordParse.classList.add('hidden');
    saveState();
    renderRaceSection();
    showToast(`${matched.length}명의 점수를 A팀(${fmtSigned(sumA)}) / B팀(${fmtSigned(sumB)})에 반영했습니다!`, 'success');
  });

  // Sync & Discord Webhook modal
  els.btnSyncPull?.addEventListener('click', async () => {
    state.cloud.url = els.syncInputUrl.value.trim() || DEFAULT_FIREBASE_URL;
    state.cloud.roomId = els.syncInputRoom.value.trim() || DEFAULT_ROOM_ID;
    await pullFromCloud({ silent: false });
  });
  els.btnSyncPush?.addEventListener('click', async () => {
    state.cloud.url = els.syncInputUrl.value.trim() || DEFAULT_FIREBASE_URL;
    state.cloud.roomId = els.syncInputRoom.value.trim() || DEFAULT_ROOM_ID;
    await pushToCloud({ silent: false });
  });
  els.btnSaveDiscord?.addEventListener('click', () => {
    state.cloud.discordWebhook = els.inputDiscordWebhook.value.trim();
    saveState({ skipCloud: true });
    renderSyncStatusUI();
    showToast(
      state.cloud.discordWebhook ? 'Discord 웹훅 URL을 저장했습니다.' : 'Discord 웹훅을 해제했습니다.',
      'success'
    );
  });
}

// =========================================================
// Bootstrap
// =========================================================
loadState();
bindEvents();
renderAll();
pullFromCloud({ silent: true }).then((ok) => {
  if (ok) startCloudAutoSync();
});
