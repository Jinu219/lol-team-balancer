// =========================================================
// LoL 5v5 내전 팀 밸런서 - Core Logic & UI
// =========================================================

const LANES = [
  { id: 'TOP', label: 'TOP', short: 'TOP', icon: '' },
  { id: 'JGL', label: 'JUG', short: 'JUG', icon: '' },
  { id: 'MID', label: 'MID', short: 'MID', icon: '' },
  { id: 'ADC', label: 'ADC', short: 'ADC', icon: '' },
  { id: 'SUP', label: 'SUP', short: 'SUP', icon: '' },
];

const LANE_MAP = Object.fromEntries(LANES.map((l, idx) => [l.id, { ...l, idx }]));

const TIERS = [
  { id: 'TIER_1', label: '1티어', short: '1티어', mmr: 1500, badgeClass: 'tier-1' },
  { id: 'TIER_2', label: '2티어', short: '2티어', mmr: 1300, badgeClass: 'tier-2' },
  { id: 'TIER_3', label: '3티어', short: '3티어', mmr: 1100, badgeClass: 'tier-3' },
  { id: 'TIER_4', label: '4티어', short: '4티어', mmr: 900, badgeClass: 'tier-4' },
  { id: 'UNRANKED', label: '배치 전 / 직접', short: '배치', mmr: 1200, badgeClass: 'tier-unranked' },
];

const TIER_MAP = Object.fromEntries(TIERS.map((t) => [t.id, t]));

function mapLegacyTierToInhouse(rawTier, rawMmr) {
  if (TIER_MAP[rawTier]) return rawTier;
  const m = Number(rawMmr);
  if (Number.isFinite(m) && m > 0) {
    if (m >= 2100) return 'TIER_1';
    if (m >= 1550) return 'TIER_2';
    if (m >= 1050) return 'TIER_3';
    return 'TIER_4';
  }
  const id = String(rawTier || '').toUpperCase();
  if (/^(CHALLENGER|GRANDMASTER|MASTER|DIAMOND)/.test(id)) return 'TIER_1';
  if (/^(EMERALD|PLATINUM_1|PLATINUM_2)/.test(id)) return 'TIER_2';
  if (/^(PLATINUM|GOLD)/.test(id)) return 'TIER_3';
  if (/^(SILVER|BRONZE|IRON)/.test(id)) return 'TIER_4';
  return 'UNRANKED';
}

function getInhouseTierByRating(powerRating, games = 1) {
  if (!games || games <= 0) return TIER_MAP.UNRANKED;
  if (powerRating >= 1340) return TIER_MAP.TIER_1;
  if (powerRating >= 1220) return TIER_MAP.TIER_2;
  if (powerRating >= 1100) return TIER_MAP.TIER_3;
  return TIER_MAP.TIER_4;
}

const STORAGE_KEYS = {
  PLAYERS: 'lol_balancer_players_v1',
  PAIRS: 'lol_balancer_pairs_v1',
  ROSTER: 'lol_balancer_roster_v1',
  SETTINGS: 'lol_balancer_settings_v2',
  FEARLESS: 'lol_balancer_fearless_v1',
  RECORDS: 'lol_balancer_records_v1',
  TIER_PROFILES: 'lol_balancer_tier_profiles_v1',
  CLOUD_SYNC: 'lol_balancer_cloud_sync_v1',
};

const CHAMPIONS = Array.isArray(window.LOL_CHAMPIONS) ? window.LOL_CHAMPIONS : [];
const CHAMPION_MAP = Object.fromEntries(CHAMPIONS.map((c) => [c.id, c]));
const DDRAGON_VERSION = window.LOL_DDRAGON_VERSION || '16.24.1';

function getChampionIconUrl(champId) {
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/champion/${encodeURIComponent(champId)}.png`;
}

const CHOSEONG_LIST = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

function extractChoseong(str) {
  let out = '';
  for (const ch of str) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const idx = Math.floor((code - 0xac00) / 588);
      out += CHOSEONG_LIST[idx];
    } else if (ch !== ' ') {
      out += ch.toLowerCase();
    }
  }
  return out;
}

function createEmptyFearlessGame() {
  return {
    blue: [null, null, null, null, null],
    red: [null, null, null, null, null],
    blueNames: [null, null, null, null, null],
    redNames: [null, null, null, null, null],
  };
}

const DEFAULT_FEARLESS_EXEMPT_CHAMPS = ['Nautilus'];

function createEmptyRecordSide() {
  return LANES.map(() => ({
    name: '',
    champId: '',
    kills: '',
    deaths: '',
    assists: '',
    damage: '',
  }));
}

function getItemIconUrl(itemId) {
  const id = Number(itemId);
  if (!Number.isFinite(id) || id <= 0) return '';
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img/item/${id}.png`;
}

function createEmptyRecordDraft() {
  const today = new Date().toISOString().slice(0, 10);
  return {
    editingId: null,
    date: today,
    label: '',
    durationMin: '',
    winner: 'BLUE',
    blue: createEmptyRecordSide(),
    red: createEmptyRecordSide(),
  };
}

// =========================================================
// State
// =========================================================
const DEFAULT_CLOUD_CONFIG = {
  provider: 'firebase',
  url: 'https://lol-teammanager-cfab6-default-rtdb.asia-southeast1.firebasedatabase.app',
  key: '',
  roomId: 'main',
};

const state = {
  players: [], // { id, name, tier, mmr, laneTiers?: {}, roles: [], fixTeam, fixLane, active }
  pairs: [],   // { id, a: playerId, b: playerId }
  roster: [],  // { id, name, tier, mmr, laneTiers?: {}, roles: [], signatureChampId?: string, fearlessExempt?: boolean }
  tierProfiles: {}, // { [playerName]: { manualTier: '', manualRating: null, laneTiers: {}, note: '' } }
  settings: {
    balanceMode: 'PAIR_MATCH', // 'PAIR_MATCH' | 'LANE_MATCH' | 'TOTAL_ONLY' | 'RANDOM'
    useRoles: true,
    useLaneTiers: false,
    pairSameLane: true,
    preventRepeat: true,
    randomness: 30,
  },
  cloud: {
    provider: DEFAULT_CLOUD_CONFIG.provider, // 'none' | 'firebase' | 'supabase'
    url: DEFAULT_CLOUD_CONFIG.url,
    key: DEFAULT_CLOUD_CONFIG.key,
    roomId: DEFAULT_CLOUD_CONFIG.roomId,
    discordWebhook: '',
    status: 'offline', // 'offline' | 'online' | 'syncing' | 'error'
    lastSyncAt: 0,
    updatedAt: 0,
  },
  mainView: 'team', // 'team' | 'records'
  fearless: {
    activeTab: 'arena', // 'arena' | 'fearless'
    totalGames: 5,
    currentGameIdx: 0,
    games: Array.from({ length: 5 }, createEmptyFearlessGame),
    exemptChamps: [...DEFAULT_FEARLESS_EXEMPT_CHAMPS],
    exemptEditorOpen: false,
    selectedSlot: { team: 'blue', laneIdx: 0 },
    search: '',
    tagFilter: 'ALL',
    hideBanned: false,
  },
  records: [],
  recordsUI: {
    formOpen: false,
    subtab: 'overview',
    sortKey: 'games',
    sortDir: 'desc',
    minGamesFilter: 1,
    searchPlayer: '',
    selectedPlayer: null,
    historySearch: '',
    expandedMatchIds: {},
    matchTabById: {},
    draft: createEmptyRecordDraft(),
    roflPending: [],
  },
  currentMatch: null,
  history: [],
  historyIdx: -1,
  selectedSlot: null,
  pairingSourceId: null,
  lastSignature: null,
};

// =========================================================
// DOM References
// =========================================================
const els = {
  appShell: document.getElementById('app-shell'),
  addForm: document.getElementById('add-player-form'),
  inputName: document.getElementById('input-name'),
  inputTier: document.getElementById('input-tier'),
  inputMmr: document.getElementById('input-mmr'),
  inputRoles: document.getElementById('input-roles'),

  pairingBanner: document.getElementById('pairing-banner'),
  pairingBannerText: document.getElementById('pairing-banner-text'),
  btnCancelPairing: document.getElementById('btn-cancel-pairing'),

  playerList: document.getElementById('player-list'),
  playerListEmpty: document.getElementById('player-list-empty'),
  playerCountPill: document.getElementById('player-count-pill'),
  fixSummaryBadge: document.getElementById('fix-summary-badge'),

  pairCard: document.getElementById('pair-card'),
  pairCountBadge: document.getElementById('pair-count-badge'),
  btnClearPairs: document.getElementById('btn-clear-pairs'),
  pairSelectA: document.getElementById('pair-select-a'),
  pairSelectB: document.getElementById('pair-select-b'),
  btnAddPair: document.getElementById('btn-add-pair'),
  pairList: document.getElementById('pair-list'),

  balanceModeGroup: document.getElementById('balance-mode-group'),
  btnSyncRecordTiers: document.getElementById('btn-sync-record-tiers'),
  chkUseRoles: document.getElementById('chk-use-roles'),
  laneTiersWrap: document.getElementById('lane-tiers-wrap'),
  chkUseLaneTiers: document.getElementById('chk-use-lane-tiers'),
  pairSameLaneWrap: document.getElementById('pair-same-lane-wrap'),
  chkPairSameLane: document.getElementById('chk-pair-same-lane'),
  chkPreventRepeat: document.getElementById('chk-prevent-repeat'),
  randomnessRow: document.getElementById('randomness-row'),
  sliderRandomness: document.getElementById('slider-randomness'),
  randomnessLabel: document.getElementById('randomness-label'),

  btnRoll: document.getElementById('btn-roll'),
  btnRollText: document.getElementById('btn-roll-text'),
  btnRerollUnfixed: document.getElementById('btn-reroll-unfixed'),
  btnSwapSides: document.getElementById('btn-swap-sides'),
  btnClearFixes: document.getElementById('btn-clear-fixes'),
  btnCopyResult: document.getElementById('btn-copy-result'),
  btnShareMatchLink: document.getElementById('btn-share-match-link'),
  btnDiscordMatch: document.getElementById('btn-discord-match'),

  matchSummary: document.getElementById('match-summary'),
  blueTotalMmr: document.getElementById('blue-total-mmr'),
  blueAvgMmr: document.getElementById('blue-avg-mmr'),
  redTotalMmr: document.getElementById('red-total-mmr'),
  redAvgMmr: document.getElementById('red-avg-mmr'),
  balanceGradeBadge: document.getElementById('balance-grade-badge'),
  diffMetrics: document.getElementById('diff-metrics'),

  matchBoardEmpty: document.getElementById('match-board-empty'),
  matchBoard: document.getElementById('match-board'),
  arenaFooter: document.getElementById('arena-footer'),
  swapHint: document.getElementById('swap-hint'),
  historyBar: document.getElementById('history-bar'),

  btnOpenBulk: document.getElementById('btn-open-bulk'),
  btnApplyBulk: document.getElementById('btn-apply-bulk'),
  bulkTextarea: document.getElementById('bulk-textarea'),
  chkBulkReplace: document.getElementById('chk-bulk-replace'),

  btnOpenRoster: document.getElementById('btn-open-roster'),
  btnSaveToRoster: document.getElementById('btn-save-to-roster'),
  rosterCountBadge: document.getElementById('roster-count-badge'),
  rosterAddForm: document.getElementById('roster-add-form'),
  rosterInputName: document.getElementById('roster-input-name'),
  rosterInputRiot: document.getElementById('roster-input-riot'),
  rosterInputPubg: document.getElementById('roster-input-pubg'),
  rosterInputTier: document.getElementById('roster-input-tier'),
  rosterInputMmr: document.getElementById('roster-input-mmr'),
  rosterInputSig: document.getElementById('roster-input-sig'),
  rosterInputExempt: document.getElementById('roster-input-exempt'),
  rosterList: document.getElementById('roster-list'),
  btnRosterClear: document.getElementById('btn-roster-clear'),

  btnOpenSync: document.getElementById('btn-open-sync'),
  syncStatusDot: document.getElementById('sync-status-dot'),
  syncStatusLabel: document.getElementById('sync-status-label'),
  syncModalStatePill: document.getElementById('sync-modal-state-pill'),
  syncProviderGroup: document.getElementById('sync-provider-group'),
  syncFieldsWrap: document.getElementById('sync-fields-wrap'),
  syncUrlLabel: document.getElementById('sync-url-label'),
  syncInputUrl: document.getElementById('sync-input-url'),
  syncKeyWrap: document.getElementById('sync-key-wrap'),
  syncInputKey: document.getElementById('sync-input-key'),
  syncInputRoom: document.getElementById('sync-input-room'),
  syncSetupGuide: document.getElementById('sync-setup-guide'),
  btnSyncConnect: document.getElementById('btn-sync-connect'),
  btnSyncPull: document.getElementById('btn-sync-pull'),
  btnSyncPush: document.getElementById('btn-sync-push'),
  btnCopyShareSnapshot: document.getElementById('btn-copy-share-snapshot'),
  btnCopyDbInvite: document.getElementById('btn-copy-db-invite'),
  discordStatusPill: document.getElementById('discord-status-pill'),
  inputDiscordWebhook: document.getElementById('input-discord-webhook'),
  btnSaveDiscord: document.getElementById('btn-save-discord'),
  btnTestDiscord: document.getElementById('btn-test-discord'),

  mainViewTabs: document.getElementById('main-view-tabs'),
  teamHeaderActions: document.getElementById('team-header-actions'),
  workspaceTeam: document.getElementById('workspace-team'),
  workspaceRecords: document.getElementById('workspace-records'),
  btnBackToTeam: document.getElementById('btn-back-to-team'),

  rightTabs: document.getElementById('right-tabs'),
  tabArena: document.getElementById('tab-arena'),
  tabFearless: document.getElementById('tab-fearless'),
  tabRecords: document.getElementById('tab-records'),
  fearlessTabBadge: document.getElementById('fearless-tab-badge'),
  recordsTabBadge: document.getElementById('records-tab-badge'),
  btnSendToFearless: document.getElementById('btn-send-to-fearless'),
  btnSendToRecords: document.getElementById('btn-send-to-records'),
  btnFearlessToRecords: document.getElementById('btn-fearless-to-records'),

  btnToggleRecordForm: document.getElementById('btn-toggle-record-form'),
  btnRecordsExport: document.getElementById('btn-records-export'),
  btnRecordsImport: document.getElementById('btn-records-import'),
  inputRecordsImport: document.getElementById('input-records-import'),
  roflDropzone: document.getElementById('rofl-dropzone'),
  inputRoflFiles: document.getElementById('input-rofl-files'),
  btnRoflBrowse: document.getElementById('btn-rofl-browse'),
  quickArenaRecordBox: document.getElementById('quick-arena-record-box'),
  roflPreviewWrap: document.getElementById('rofl-preview-wrap'),
  recordsKpiStrip: document.getElementById('records-kpi-strip'),
  recordFormCard: document.getElementById('record-form-card'),
  recordFormTitle: document.getElementById('record-form-title'),
  btnRfFromArena: document.getElementById('btn-rf-from-arena'),
  btnRfFromFearless: document.getElementById('btn-rf-from-fearless'),
  btnRfSwapTeams: document.getElementById('btn-rf-swap-teams'),
  btnRfClose: document.getElementById('btn-rf-close'),
  rfDate: document.getElementById('rf-date'),
  rfLabel: document.getElementById('rf-label'),
  rfDuration: document.getElementById('rf-duration'),
  rfWinnerGroup: document.getElementById('rf-winner-group'),
  rfTeamsGrid: document.getElementById('rf-teams-grid'),
  rfPlayerDatalist: document.getElementById('rf-player-datalist'),
  rfLivePreview: document.getElementById('rf-live-preview'),
  btnRfReset: document.getElementById('btn-rf-reset'),
  btnRfSave: document.getElementById('btn-rf-save'),
  recordsSubtabs: document.getElementById('records-subtabs'),
  recordsHistoryCount: document.getElementById('records-history-count'),
  recordsViewOverview: document.getElementById('records-view-overview'),
  recordsViewMatchups: document.getElementById('records-view-matchups'),
  recordsViewChampions: document.getElementById('records-view-champions'),
  recordsViewHistory: document.getElementById('records-view-history'),

  fearlessBoGroup: document.getElementById('fearless-bo-group'),
  fearlessCustomCount: document.getElementById('fearless-custom-count'),
  btnFearlessSyncNames: document.getElementById('btn-fearless-sync-names'),
  btnFearlessCopy: document.getElementById('btn-fearless-copy'),
  btnDiscordFearless: document.getElementById('btn-discord-fearless'),
  fearlessGameTabs: document.getElementById('fearless-game-tabs'),
  fearlessExcludedPill: document.getElementById('fearless-excluded-pill'),
  fearlessAvailablePill: document.getElementById('fearless-available-pill'),
  fearlessDraftTitle: document.getElementById('fearless-draft-title'),
  fearlessDraftSub: document.getElementById('fearless-draft-sub'),
  btnFearlessClearGame: document.getElementById('btn-fearless-clear-game'),
  btnFearlessNextGame: document.getElementById('btn-fearless-next-game'),
  fearlessSlotsGrid: document.getElementById('fearless-slots-grid'),
  fearlessExcludedCount: document.getElementById('fearless-excluded-count'),
  fearlessExcludedNote: document.getElementById('fearless-excluded-note'),
  fearlessExcludedList: document.getElementById('fearless-excluded-list'),
  fearlessExemptPill: document.getElementById('fearless-exempt-pill'),
  fearlessExemptEditor: document.getElementById('fearless-exempt-editor'),
  fearlessExemptChips: document.getElementById('fearless-exempt-chips'),
  fearlessExemptSelect: document.getElementById('fearless-exempt-select'),
  btnFearlessExemptAdd: document.getElementById('btn-fearless-exempt-add'),
  btnFearlessExemptReset: document.getElementById('btn-fearless-exempt-reset'),
  btnFearlessExemptClose: document.getElementById('btn-fearless-exempt-close'),
  fearlessSearch: document.getElementById('fearless-search'),
  btnFearlessSearchClear: document.getElementById('btn-fearless-search-clear'),
  fearlessTagFilters: document.getElementById('fearless-tag-filters'),
  chkFearlessHideBanned: document.getElementById('chk-fearless-hide-banned'),
  fearlessChampGrid: document.getElementById('fearless-champ-grid'),

  toastContainer: document.getElementById('toast-container'),
};

// =========================================================
// Utilities
// =========================================================
function uid(prefix = 'p_') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function showToast(msg, type = 'info') {
  while (els.toastContainer.children.length >= 3) {
    els.toastContainer.firstElementChild.remove();
  }
  const div = document.createElement('div');
  div.className = `toast ${type}`;
  div.textContent = msg;
  els.toastContainer.appendChild(div);
  setTimeout(() => {
    div.style.opacity = '0';
    div.style.transform = 'translateY(8px)';
    div.style.transition = 'all 0.2s ease';
    setTimeout(() => div.remove(), 220);
  }, 2600);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shuffled(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

let cloudPushTimer = null;
let cloudPullTimer = null;

function saveState({ skipCloud = false } = {}) {
  try {
    localStorage.setItem(STORAGE_KEYS.PLAYERS, JSON.stringify(state.players));
    localStorage.setItem(STORAGE_KEYS.PAIRS, JSON.stringify(state.pairs));
    localStorage.setItem(STORAGE_KEYS.ROSTER, JSON.stringify(state.roster));
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
    localStorage.setItem(
      STORAGE_KEYS.FEARLESS,
      JSON.stringify({ ...state.fearless, mainView: state.mainView })
    );
    localStorage.setItem(STORAGE_KEYS.RECORDS, JSON.stringify(state.records));
    localStorage.setItem(STORAGE_KEYS.TIER_PROFILES, JSON.stringify(state.tierProfiles));
    localStorage.setItem(
      STORAGE_KEYS.CLOUD_SYNC,
      JSON.stringify({
        provider: state.cloud.provider,
        url: state.cloud.url,
        key: state.cloud.key,
        roomId: state.cloud.roomId,
        discordWebhook: state.cloud.discordWebhook,
        updatedAt: state.cloud.updatedAt,
      })
    );
  } catch (_) {
    // Ignore quota errors
  }

  if (!skipCloud && state.cloud.provider !== 'none' && state.cloud.url) {
    state.cloud.updatedAt = Date.now();
    try {
      localStorage.setItem(
        STORAGE_KEYS.CLOUD_SYNC,
        JSON.stringify({
          provider: state.cloud.provider,
          url: state.cloud.url,
          key: state.cloud.key,
          roomId: state.cloud.roomId,
          discordWebhook: state.cloud.discordWebhook,
          updatedAt: state.cloud.updatedAt,
        })
      );
    } catch (_) {
      // Ignore
    }
    scheduleCloudPush();
  }
}

function normalizeRecordEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cleanSide = (arr) =>
    LANES.map((_, idx) => {
      const item = Array.isArray(arr) ? arr[idx] : null;
      const toNumOrNull = (v) => {
        if (v === '' || v === null || v === undefined) return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
      };
      const items = Array.isArray(item?.items)
        ? item.items.slice(0, 7).map((id) => {
            const n = Number(id);
            return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
          })
        : null;
      return {
        name: typeof item?.name === 'string' ? item.name.trim() : '',
        champId: typeof item?.champId === 'string' && CHAMPION_MAP[item.champId] ? item.champId : '',
        level: toNumOrNull(item?.level),
        kills: toNumOrNull(item?.kills),
        deaths: toNumOrNull(item?.deaths),
        assists: toNumOrNull(item?.assists),
        damage: toNumOrNull(item?.damage),
        physDmg: toNumOrNull(item?.physDmg),
        magicDmg: toNumOrNull(item?.magicDmg),
        trueDmg: toNumOrNull(item?.trueDmg),
        dmgTaken: toNumOrNull(item?.dmgTaken),
        dmgMitigated: toNumOrNull(item?.dmgMitigated),
        healAlly: toNumOrNull(item?.healAlly),
        shieldAlly: toNumOrNull(item?.shieldAlly),
        cs: toNumOrNull(item?.cs),
        gold: toNumOrNull(item?.gold),
        goldSpent: toNumOrNull(item?.goldSpent),
        vision: toNumOrNull(item?.vision),
        wardsPlaced: toNumOrNull(item?.wardsPlaced),
        wardsKilled: toNumOrNull(item?.wardsKilled),
        controlWards: toNumOrNull(item?.controlWards),
        ccTime: toNumOrNull(item?.ccTime),
        firstBloodKill: Boolean(item?.firstBloodKill),
        firstBloodAssist: Boolean(item?.firstBloodAssist),
        firstTowerKill: Boolean(item?.firstTowerKill),
        doubleKills: toNumOrNull(item?.doubleKills),
        tripleKills: toNumOrNull(item?.tripleKills),
        quadraKills: toNumOrNull(item?.quadraKills),
        pentaKills: toNumOrNull(item?.pentaKills),
        turretDmg: toNumOrNull(item?.turretDmg),
        objDmg: toNumOrNull(item?.objDmg),
        deadSec: toNumOrNull(item?.deadSec),
        items,
      };
    });

  const blue = cleanSide(raw.blue);
  const red = cleanSide(raw.red);
  if (blue.every((p) => !p.name) && red.every((p) => !p.name)) return null;

  return {
    id: typeof raw.id === 'string' ? raw.id : uid('rec_'),
    date: typeof raw.date === 'string' && raw.date ? raw.date : new Date().toISOString().slice(0, 10),
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    durationMin: Number.isFinite(Number(raw.durationMin)) && Number(raw.durationMin) > 0 ? Math.round(Number(raw.durationMin)) : null,
    durationSec: Number.isFinite(Number(raw.durationSec)) && Number(raw.durationSec) > 0 ? Math.round(Number(raw.durationSec)) : null,
    winner: raw.winner === 'RED' ? 'RED' : 'BLUE',
    source: typeof raw.source === 'string' ? raw.source : 'manual',
    objectives: raw.objectives && typeof raw.objectives === 'object' ? raw.objectives : null,
    blue,
    red,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
  };
}

function normalizeFearlessState(raw, { keepView = false } = {}) {
  if (!state.fearless || typeof state.fearless !== 'object') {
    state.fearless = {
      activeTab: 'arena',
      totalGames: 5,
      currentGameIdx: 0,
      games: Array.from({ length: 5 }, createEmptyFearlessGame),
      exemptChamps: [...DEFAULT_FEARLESS_EXEMPT_CHAMPS],
      exemptEditorOpen: false,
      selectedSlot: { team: 'blue', laneIdx: 0 },
      search: '',
      tagFilter: 'ALL',
      hideBanned: false,
    };
  }
  if (!raw || typeof raw !== 'object') return state.fearless;
  const total = Math.max(1, Math.min(15, parseInt(raw.totalGames, 10) || 5));
  const games = Array.isArray(raw.games) ? raw.games : [];
  const normalizedGames = Array.from({ length: total }, (_, idx) => {
    const g = games[idx];
    const base = createEmptyFearlessGame();
    if (!g || typeof g !== 'object') return base;
    for (let i = 0; i < 5; i++) {
      base.blue[i] = typeof g.blue?.[i] === 'string' && CHAMPION_MAP[g.blue[i]] ? g.blue[i] : null;
      base.red[i] = typeof g.red?.[i] === 'string' && CHAMPION_MAP[g.red[i]] ? g.red[i] : null;
      base.blueNames[i] = typeof g.blueNames?.[i] === 'string' ? g.blueNames[i] : null;
      base.redNames[i] = typeof g.redNames?.[i] === 'string' ? g.redNames[i] : null;
    }
    return base;
  });

  state.fearless.totalGames = total;
  state.fearless.games = normalizedGames;
  state.fearless.exemptChamps = Array.isArray(raw.exemptChamps)
    ? raw.exemptChamps.filter((cid) => typeof cid === 'string' && CHAMPION_MAP[cid])
    : [...DEFAULT_FEARLESS_EXEMPT_CHAMPS];
  state.fearless.currentGameIdx = Math.max(0, Math.min(total - 1, parseInt(raw.currentGameIdx, 10) || 0));
  if (!keepView) {
    if (raw.mainView === 'records' || raw.activeTab === 'records') {
      state.mainView = 'records';
    } else {
      state.mainView = 'team';
    }
    state.fearless.activeTab = raw.activeTab === 'fearless' ? 'fearless' : 'arena';
  }
  state.fearless.hideBanned = Boolean(raw.hideBanned);
  state.fearless.tagFilter = typeof raw.tagFilter === 'string' ? raw.tagFilter : 'ALL';
  return state.fearless;
}

function normalizeNameKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function parseAliasesList(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : String(raw || '')
        .split(/[,/]+/)
        .map((s) => s.trim());
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = String(item || '').trim();
    const key = normalizeNameKey(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function getRosterIdentityKeys(member) {
  if (!member || typeof member !== 'object') return [];
  const rawValues = [];
  if (member.name) rawValues.push(member.name);
  if (member.realName) rawValues.push(member.realName);
  if (member.riotId) {
    rawValues.push(member.riotId);
    const gameName = String(member.riotId).split('#')[0].trim();
    if (gameName) rawValues.push(gameName);
  }
  if (member.pubgName) {
    rawValues.push(member.pubgName);
  }
  if (Array.isArray(member.aliases)) {
    rawValues.push(...member.aliases);
  }
  const seen = new Set();
  const keys = [];
  for (const val of rawValues) {
    const k = normalizeNameKey(val);
    if (k && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys;
}

function migratePlayerTierObj(item) {
  if (!item || typeof item !== 'object') return item;
  const isLegacyTier = item.tier && !TIER_MAP[item.tier];
  const nextTier = mapLegacyTierToInhouse(item.tier, item.mmr);
  const tierDef = TIER_MAP[nextTier] || TIER_MAP.UNRANKED;
  let nextMmr = Number(item.mmr);
  if (isLegacyTier || !Number.isFinite(nextMmr) || nextMmr <= 0) {
    nextMmr = tierDef.mmr;
  }
  const cleanLaneTiers = {};
  if (item.laneTiers && typeof item.laneTiers === 'object') {
    for (const lane of LANES) {
      const lt = item.laneTiers[lane.id];
      if (lt && TIER_MAP[lt]) cleanLaneTiers[lane.id] = lt;
    }
  }
  const signatureChampId =
    typeof item.signatureChampId === 'string' && CHAMPION_MAP[item.signatureChampId]
      ? item.signatureChampId
      : '';
  const riotId = typeof item.riotId === 'string' ? item.riotId.trim() : '';
  const realName = typeof item.realName === 'string' ? item.realName.trim() : '';
  const pubgName = typeof item.pubgName === 'string' ? item.pubgName.trim() : '';
  const pubgUserId = typeof item.pubgUserId === 'string' ? item.pubgUserId.trim() : '';
  const aliases = parseAliasesList(item.aliases);
  const roles = Array.isArray(item.roles) ? item.roles.filter((r) => LANE_MAP[r]) : [];
  const fixTeam = item.fixTeam === 'BLUE' || item.fixTeam === 'RED' ? item.fixTeam : 'NONE';
  const fixLane = LANE_MAP[item.fixLane] ? item.fixLane : 'NONE';
  const active = item.active !== false;
  return {
    ...item,
    tier: nextTier,
    mmr: Math.round(nextMmr),
    laneTiers: cleanLaneTiers,
    roles,
    fixTeam,
    fixLane,
    active,
    signatureChampId,
    fearlessExempt: item.fearlessExempt !== false,
    ...(riotId ? { riotId } : {}),
    ...(realName ? { realName } : {}),
    ...(pubgName ? { pubgName } : {}),
    ...(pubgUserId ? { pubgUserId } : {}),
    ...(aliases.length ? { aliases } : {}),
  };
}

function getRosterMemberByName(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const exact = state.roster.find((m) => m.name.trim() === clean);
  if (exact) return exact;
  const targetKey = normalizeNameKey(clean);
  const targetGameKey = normalizeNameKey(clean.split('#')[0]);
  return (
    state.roster.find((m) => {
      const keys = getRosterIdentityKeys(m);
      return keys.includes(targetKey) || (targetGameKey && keys.includes(targetGameKey));
    }) || null
  );
}

function resolveCanonicalPlayerName(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) return '';
  const member = getRosterMemberByName(clean);
  return member ? member.name.trim() : clean;
}

function getPlayerNickHint(name) {
  const member = getRosterMemberByName(name);
  if (!member?.riotId) return '';
  const gameNick = String(member.riotId).split('#')[0].trim();
  if (!gameNick || normalizeNameKey(gameNick) === normalizeNameKey(member.name)) return '';
  return gameNick;
}

function getPlayerSignatureRule(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const member = getRosterMemberByName(clean);
  if (member && member.signatureChampId && CHAMPION_MAP[member.signatureChampId]) {
    return {
      champId: member.signatureChampId,
      exempt: member.fearlessExempt !== false,
    };
  }
  const key = normalizeNameKey(clean);
  if ((key === '오승민' || key === '큰나무아래') && CHAMPION_MAP.Nautilus) {
    return { champId: 'Nautilus', exempt: true };
  }
  return null;
}

function getPlayerEffectiveMmr(player, laneId = null) {
  if (!player) return 1200;
  if (state.settings.useLaneTiers && laneId && LANE_MAP[laneId]) {
    const cleanName = String(player.name || '').trim();
    const profile = cleanName ? state.tierProfiles[cleanName] : null;
    const profLaneTier = profile?.laneTiers?.[laneId];
    if (profLaneTier && TIER_MAP[profLaneTier]) {
      return TIER_MAP[profLaneTier].mmr;
    }
    const pLaneTier = player.laneTiers?.[laneId];
    if (pLaneTier && TIER_MAP[pLaneTier]) {
      return TIER_MAP[pLaneTier].mmr;
    }
    const rosterMember = getRosterMemberByName(cleanName);
    const rLaneTier = rosterMember?.laneTiers?.[laneId];
    if (rLaneTier && TIER_MAP[rLaneTier]) {
      return TIER_MAP[rLaneTier].mmr;
    }
  }
  return Number.isFinite(Number(player.mmr)) ? Number(player.mmr) : 1200;
}

function loadState() {
  try {
    const p = localStorage.getItem(STORAGE_KEYS.PLAYERS);
    const pr = localStorage.getItem(STORAGE_KEYS.PAIRS);
    const r = localStorage.getItem(STORAGE_KEYS.ROSTER);
    const s = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const f = localStorage.getItem(STORAGE_KEYS.FEARLESS);
    const rec = localStorage.getItem(STORAGE_KEYS.RECORDS);
    const tp = localStorage.getItem(STORAGE_KEYS.TIER_PROFILES);
    const cs = localStorage.getItem(STORAGE_KEYS.CLOUD_SYNC);

    if (p) {
      const parsedPlayers = JSON.parse(p);
      if (Array.isArray(parsedPlayers)) state.players = parsedPlayers.map(migratePlayerTierObj);
    }
    if (pr) state.pairs = JSON.parse(pr);
    if (r) {
      const parsedRoster = JSON.parse(r);
      if (Array.isArray(parsedRoster)) state.roster = parsedRoster.map(migratePlayerTierObj);
    }
    if (s) state.settings = { ...state.settings, ...JSON.parse(s) };
    if (f) normalizeFearlessState(JSON.parse(f));
    if (rec) {
      const parsed = JSON.parse(rec);
      if (Array.isArray(parsed)) {
        state.records = parsed.map(normalizeRecordEntry).filter(Boolean);
      }
    }
    if (tp) {
      const parsedTp = JSON.parse(tp);
      if (parsedTp && typeof parsedTp === 'object') {
        state.tierProfiles = parsedTp;
      }
    }
    if (cs) {
      const parsedCs = JSON.parse(cs);
      if (parsedCs && typeof parsedCs === 'object') {
        const hasExplicitCloud =
          (parsedCs.provider === 'firebase' || parsedCs.provider === 'supabase') &&
          typeof parsedCs.url === 'string' &&
          parsedCs.url.trim().length > 0;
        if (hasExplicitCloud) {
          state.cloud = {
            ...state.cloud,
            provider: parsedCs.provider,
            url: parsedCs.url,
            key: typeof parsedCs.key === 'string' ? parsedCs.key : '',
            roomId: typeof parsedCs.roomId === 'string' && parsedCs.roomId ? parsedCs.roomId : 'main',
            discordWebhook: typeof parsedCs.discordWebhook === 'string' ? parsedCs.discordWebhook : '',
            updatedAt: Number.isFinite(Number(parsedCs.updatedAt)) ? Number(parsedCs.updatedAt) : 0,
          };
        } else {
          state.cloud = {
            ...state.cloud,
            provider: DEFAULT_CLOUD_CONFIG.provider,
            url: DEFAULT_CLOUD_CONFIG.url,
            key: DEFAULT_CLOUD_CONFIG.key,
            roomId: DEFAULT_CLOUD_CONFIG.roomId,
            discordWebhook: typeof parsedCs.discordWebhook === 'string' ? parsedCs.discordWebhook : '',
            updatedAt: 0,
          };
        }
      }
    }

    // Clean orphaned pairs
    const validIds = new Set(state.players.map((pl) => pl.id));
    state.pairs = state.pairs.filter((pair) => validIds.has(pair.a) && validIds.has(pair.b) && pair.a !== pair.b);
  } catch (_) {
    // Ignore parse errors
  }
}

function getActivePlayers() {
  return state.players.filter((p) => p.active !== false);
}

function getActivePairs() {
  const activeIds = new Set(getActivePlayers().map((p) => p.id));
  return state.pairs.filter((pair) => activeIds.has(pair.a) && activeIds.has(pair.b));
}

function getPartnerId(playerId, pairsList = state.pairs) {
  for (const pair of pairsList) {
    if (pair.a === playerId) return pair.b;
    if (pair.b === playerId) return pair.a;
  }
  return null;
}

function arePaired(id1, id2, pairsList = state.pairs) {
  return pairsList.some((pair) => (pair.a === id1 && pair.b === id2) || (pair.a === id2 && pair.b === id1));
}

function createPair(idA, idB, { silent = false } = {}) {
  if (!idA || !idB || idA === idB) {
    if (!silent) showToast('서로 다른 두 명을 선택해주세요.', 'error');
    return false;
  }
  const pA = state.players.find((p) => p.id === idA);
  const pB = state.players.find((p) => p.id === idB);
  if (!pA || !pB) return false;

  if (arePaired(idA, idB)) {
    if (!silent) showToast(`${pA.name} ↔ ${pB.name} 는 이미 맞밸 페어입니다.`, 'info');
    return false;
  }

  // Remove any previous pair involving either player so 1:1 pairing remains clean
  state.pairs = state.pairs.filter((pair) => pair.a !== idA && pair.b !== idA && pair.a !== idB && pair.b !== idB);
  state.pairs.push({ id: uid('pair_'), a: idA, b: idB });

  if (!silent) {
    showToast(`${pA.name} - ${pB.name} 맞밸 페어로 묶었습니다!`, 'success');
  }
  return true;
}

function removePairByPlayer(playerId) {
  const pair = state.pairs.find((pr) => pr.a === playerId || pr.b === playerId);
  if (!pair) return;
  state.pairs = state.pairs.filter((pr) => pr.id !== pair.id);
}

function getMatchSignature(blue, red) {
  const b = blue.map((p, i) => `${i}:${p.id}`).join(',');
  const r = red.map((p, i) => `${i}:${p.id}`).join(',');
  return `${b}|${r}`;
}

function isNoTierMode(mode = state.settings.balanceMode) {
  return mode === 'PAIR_MATCH' || mode === 'RANDOM';
}

// =========================================================
// Initialization & Form Controls
// =========================================================
function initTierSelect() {
  els.inputTier.innerHTML = TIERS.map(
    (t) => `<option value="${t.id}" ${t.id === 'TIER_2' ? 'selected' : ''}>${t.label} (${t.mmr})</option>`
  ).join('');
  els.inputMmr.value = TIER_MAP['TIER_2'].mmr;

  els.inputTier.addEventListener('change', () => {
    const t = TIER_MAP[els.inputTier.value];
    if (t) els.inputMmr.value = t.mmr;
  });
}

function getSelectedInputRoles() {
  const activeBtns = [...els.inputRoles.querySelectorAll('.role-chip.active')];
  return activeBtns.map((b) => b.dataset.role).filter((r) => r !== 'ALL');
}

function initInputRoleChips() {
  els.inputRoles.addEventListener('click', (e) => {
    const btn = e.target.closest('.role-chip');
    if (!btn) return;
    const role = btn.dataset.role;

    if (role === 'ALL') {
      els.inputRoles.querySelectorAll('.role-chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    } else {
      btn.classList.toggle('active');
      const allBtn = els.inputRoles.querySelector('[data-role="ALL"]');
      const anySpecific = [...els.inputRoles.querySelectorAll('.role-chip.active')].some(
        (b) => b.dataset.role !== 'ALL'
      );
      if (anySpecific) allBtn.classList.remove('active');
      else allBtn.classList.add('active');
    }
  });
}

function resetInputRolesToAll() {
  els.inputRoles.querySelectorAll('.role-chip').forEach((b) => {
    b.classList.toggle('active', b.dataset.role === 'ALL');
  });
}

// =========================================================
// Player CRUD
// =========================================================
function addPlayer({
  name,
  tier = 'TIER_2',
  mmr,
  roles = [],
  laneTiers = {},
  fixTeam = 'NONE',
  fixLane = 'NONE',
  active = true,
}) {
  const rawClean = name.trim();
  if (!rawClean) return null;

  const rosterMember = getRosterMemberByName(rawClean);
  const cleanName = rosterMember ? rosterMember.name.trim() : rawClean;
  const effectiveTierInput = tier === 'TIER_2' && mmr === undefined && rosterMember?.tier ? rosterMember.tier : tier;
  const effectiveMmrInput = mmr === undefined && rosterMember?.mmr ? rosterMember.mmr : mmr;
  const mappedTier = mapLegacyTierToInhouse(effectiveTierInput, effectiveMmrInput);
  const tierObj = TIER_MAP[mappedTier] || TIER_MAP['UNRANKED'];
  const finalMmr = Number.isFinite(Number(effectiveMmrInput)) && Number(effectiveMmrInput) > 0 ? Math.round(Number(effectiveMmrInput)) : tierObj.mmr;
  const mergedLaneTiers = { ...(rosterMember?.laneTiers || {}), ...(laneTiers || {}) };
  const resolvedRoles = Array.isArray(roles) && roles.length > 0
    ? roles.filter((r) => LANE_MAP[r])
    : Array.isArray(rosterMember?.roles)
      ? rosterMember.roles.filter((r) => LANE_MAP[r])
      : [];

  const newPlayer = {
    id: uid('p_'),
    name: cleanName,
    tier: tierObj.id,
    mmr: finalMmr,
    laneTiers: mergedLaneTiers,
    roles: resolvedRoles,
    fixTeam,
    fixLane,
    active,
  };
  state.players.push(newPlayer);
  return newPlayer;
}

// =========================================================
// Bulk Text Parser
// =========================================================
function parseBulkLine(line) {
  const raw = line.trim();
  if (!raw) return null;

  const tokens = raw.replace(/[,|·]/g, ' ').split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  let tier = null;
  let mmr = null;
  const roles = [];
  const nameTokens = [];

  const tierPatterns = [
    { re: /^(1티어|1t|t1|tier1)$/i, id: 'TIER_1' },
    { re: /^(2티어|2t|t2|tier2)$/i, id: 'TIER_2' },
    { re: /^(3티어|3t|t3|tier3)$/i, id: 'TIER_3' },
    { re: /^(4티어|4t|t4|tier4)$/i, id: 'TIER_4' },
    { re: /^(배치|배치전|언랭|unranked)$/i, id: 'UNRANKED' },
    { re: /^(챌린저|챌|그랜드마스터|그마|마스터|다이아\d?|다\d?|challenger|grandmaster|master|d\d?|gm|c|m)$/i, id: 'TIER_1' },
    { re: /^(에메랄드\d?|에메\d?|에\d?|e\d?|플래티넘[12]|플래[12]|플[12]|p[12])$/i, id: 'TIER_2' },
    { re: /^(플래티넘\d?|플래\d?|플\d?|p\d?|골드\d?|골\d?|g\d?)$/i, id: 'TIER_3' },
    { re: /^(실버\d?|실\d?|s\d?|브론즈\d?|브\d?|b\d?|아이언\d?|아\d?|i\d?)$/i, id: 'TIER_4' },
  ];

  const roleMap = {
    '탑': 'TOP', top: 'TOP',
    '정글': 'JGL', jg: 'JGL', jgl: 'JGL', jug: 'JGL', jungle: 'JGL',
    '미드': 'MID', mid: 'MID',
    '원딜': 'ADC', 원: 'ADC', 바텀: 'ADC', adc: 'ADC', bot: 'ADC',
    '서폿': 'SUP', 서포터: 'SUP', sup: 'SUP', supp: 'SUP', support: 'SUP',
  };

  for (const tok of tokens) {
    if (tok.includes('/')) {
      const parts = tok.split('/').map((x) => x.trim().toLowerCase());
      if (parts.every((p) => roleMap[p])) {
        parts.forEach((p) => {
          if (!roles.includes(roleMap[p])) roles.push(roleMap[p]);
        });
        continue;
      }
    }

    const lower = tok.toLowerCase();
    if (roleMap[lower]) {
      if (!roles.includes(roleMap[lower])) roles.push(roleMap[lower]);
      continue;
    }

    let matchedTier = false;
    for (const tp of tierPatterns) {
      if (tp.re.test(tok)) {
        tier = tp.id;
        matchedTier = true;
        break;
      }
    }
    if (matchedTier) continue;

    if (/^\d{3,4}$/.test(tok)) {
      mmr = parseInt(tok, 10);
      tier = 'UNRANKED';
      continue;
    }

    nameTokens.push(tok);
  }

  const name = nameTokens.join(' ').trim();
  if (!name) return null;

  const rosterMember = getRosterMemberByName(name);
  const resolvedTier = tier || rosterMember?.tier || 'TIER_2';
  const resolvedMmr = mmr ?? (tier ? TIER_MAP[resolvedTier]?.mmr : rosterMember?.mmr) ?? TIER_MAP[resolvedTier].mmr;

  return {
    name: rosterMember ? rosterMember.name.trim() : name,
    tier: resolvedTier,
    mmr: resolvedMmr,
    roles,
  };
}

// =========================================================
// Fix & Pair Validation + Balance Engine
// =========================================================
function validateConstraints(activePlayers, activePairs, balanceMode) {
  if (activePlayers.length !== 10) {
    return {
      ok: false,
      reason: `참가 중인 인원이 ${activePlayers.length}명입니다. 5대5 내전은 정확히 10명이 필요합니다.`,
    };
  }

  const blueCount = activePlayers.filter((p) => p.fixTeam === 'BLUE').length;
  const redCount = activePlayers.filter((p) => p.fixTeam === 'RED').length;
  if (blueCount > 5) {
    return { ok: false, reason: `블루팀 고정(Fix) 인원이 ${blueCount}명입니다. 최대 5명까지만 가능합니다.` };
  }
  if (redCount > 5) {
    return { ok: false, reason: `레드팀 고정(Fix) 인원이 ${redCount}명입니다. 최대 5명까지만 가능합니다.` };
  }

  for (const lane of LANES) {
    const blueLane = activePlayers.filter((p) => p.fixTeam === 'BLUE' && p.fixLane === lane.id);
    const redLane = activePlayers.filter((p) => p.fixTeam === 'RED' && p.fixLane === lane.id);
    const totalLane = activePlayers.filter((p) => p.fixLane === lane.id);

    if (blueLane.length > 1) {
      return {
        ok: false,
        reason: `블루팀 [${lane.label}] 자리에 2명 이상(${blueLane.map((p) => p.name).join(', ')}) 고정되어 있습니다.`,
      };
    }
    if (redLane.length > 1) {
      return {
        ok: false,
        reason: `레드팀 [${lane.label}] 자리에 2명 이상(${redLane.map((p) => p.name).join(', ')}) 고정되어 있습니다.`,
      };
    }
    if (totalLane.length > 2) {
      return {
        ok: false,
        reason: `[${lane.label}] 라인 고정(Fix) 인원이 ${totalLane.length}명입니다. 양 팀 합쳐 최대 2명까지만 가능합니다.`,
      };
    }
  }

  if (balanceMode === 'PAIR_MATCH') {
    const byId = Object.fromEntries(activePlayers.map((p) => [p.id, p]));
    for (const pair of activePairs) {
      const a = byId[pair.a];
      const b = byId[pair.b];
      if (!a || !b) continue;
      if (a.fixTeam !== 'NONE' && b.fixTeam !== 'NONE' && a.fixTeam === b.fixTeam) {
        const teamName = a.fixTeam === 'BLUE' ? '블루팀' : '레드팀';
        return {
          ok: false,
          reason: `맞밸 페어 [${a.name} ↔ ${b.name}] 두 명이 모두 ${teamName}으로 Fix되어 있어 서로 다른 팀으로 나눌 수 없습니다.`,
        };
      }
    }
  }

  return { ok: true };
}

function getRolePenalty(player, laneId, useRoles) {
  if (!useRoles) return 0;
  if (!player.roles || player.roles.length === 0) return 30;
  if (player.roles.includes(laneId)) return 0;
  return 900;
}

function countRoleMatches(team, useRoles) {
  return team.reduce((cnt, p, idx) => {
    if (!useRoles || !p.roles || p.roles.length === 0 || p.roles.includes(LANES[idx].id)) return cnt + 1;
    return cnt;
  }, 0);
}

function computeMatchMetrics(blue, red, activePairs = getActivePairs()) {
  const blueTotal = blue.reduce((s, p, idx) => s + getPlayerEffectiveMmr(p, LANES[idx].id), 0);
  const redTotal = red.reduce((s, p, idx) => s + getPlayerEffectiveMmr(p, LANES[idx].id), 0);
  const teamDiff = Math.abs(blueTotal - redTotal);

  const laneDiffs = LANES.map((lane, idx) =>
    Math.abs(getPlayerEffectiveMmr(blue[idx], lane.id) - getPlayerEffectiveMmr(red[idx], lane.id))
  );
  const laneAvgDiff = Math.round(laneDiffs.reduce((s, d) => s + d, 0) / 5);
  const laneMaxDiff = Math.max(...laneDiffs);

  const composite = teamDiff + laneAvgDiff * 1.4 + laneMaxDiff * 0.5;
  let grade = 'C';
  if (composite <= 100) grade = 'S';
  else if (composite <= 240) grade = 'A';
  else if (composite <= 450) grade = 'B';

  // Pair stats
  const blueIds = new Set(blue.map((p) => p.id));
  const redIds = new Set(red.map((p) => p.id));
  let pairsSplit = 0;
  let pairsSameLane = 0;
  const lanePaired = LANES.map((_, idx) => arePaired(blue[idx].id, red[idx].id, activePairs));

  for (const pair of activePairs) {
    const aInB = blueIds.has(pair.a);
    const bInB = blueIds.has(pair.b);
    const aInR = redIds.has(pair.a);
    const bInR = redIds.has(pair.b);
    if ((aInB && bInR) || (aInR && bInB)) {
      pairsSplit++;
    }
  }
  pairsSameLane = lanePaired.filter(Boolean).length;

  return {
    blueTotal,
    redTotal,
    blueAvg: Math.round(blueTotal / 5),
    redAvg: Math.round(redTotal / 5),
    teamDiff,
    laneDiffs,
    laneAvgDiff,
    laneMaxDiff,
    grade,
    totalPairs: activePairs.length,
    pairsSplit,
    pairsSameLane,
    lanePaired,
    blueRoleFit: countRoleMatches(blue, true),
    redRoleFit: countRoleMatches(red, true),
  };
}

// Generate all valid 5-player subsets for Blue (out of 10)
function generateValidSplits(players, requiredSplitPairs = []) {
  const splits = [];
  const chosen = [];

  function dfs(startIdx) {
    if (chosen.length === 5) {
      const inBlue = new Set(chosen);
      const blue = [];
      const red = [];
      const blueIdSet = new Set();
      for (let i = 0; i < 10; i++) {
        if (inBlue.has(i)) {
          blue.push(players[i]);
          blueIdSet.add(players[i].id);
        } else {
          red.push(players[i]);
        }
      }

      // Check team Fix
      for (const p of blue) if (p.fixTeam === 'RED') return;
      for (const p of red) if (p.fixTeam === 'BLUE') return;

      // Check required split pairs (each pair must have 1 in blue, 1 in red)
      for (const pair of requiredSplitPairs) {
        if (blueIdSet.has(pair.a) === blueIdSet.has(pair.b)) return;
      }

      // Check per-team lane Fix conflict
      const bLaneSeen = new Set();
      for (const p of blue) {
        if (p.fixLane !== 'NONE') {
          if (bLaneSeen.has(p.fixLane)) return;
          bLaneSeen.add(p.fixLane);
        }
      }
      const rLaneSeen = new Set();
      for (const p of red) {
        if (p.fixLane !== 'NONE') {
          if (rLaneSeen.has(p.fixLane)) return;
          rLaneSeen.add(p.fixLane);
        }
      }

      splits.push({ blue, red });
      return;
    }

    const needed = 5 - chosen.length;
    for (let i = startIdx; i <= 10 - needed; i++) {
      if (players[i].fixTeam === 'RED') continue;
      chosen.push(i);
      dfs(i + 1);
      chosen.pop();
    }
  }

  dfs(0);
  return splits;
}

// Generate valid lane permutations of 5 players respecting fixLane
function generateLanePerms(teamPlayers) {
  const perms = [];
  const used = [false, false, false, false, false];
  const cur = new Array(5);

  function backtrack(laneIdx) {
    if (laneIdx === 5) {
      perms.push([...cur]);
      return;
    }
    const laneId = LANES[laneIdx].id;

    let forcedIdx = -1;
    for (let i = 0; i < 5; i++) {
      if (!used[i] && teamPlayers[i].fixLane === laneId) {
        forcedIdx = i;
        break;
      }
    }

    if (forcedIdx !== -1) {
      used[forcedIdx] = true;
      cur[laneIdx] = teamPlayers[forcedIdx];
      backtrack(laneIdx + 1);
      used[forcedIdx] = false;
      return;
    }

    for (let i = 0; i < 5; i++) {
      if (used[i]) continue;
      if (teamPlayers[i].fixLane !== 'NONE') continue;
      used[i] = true;
      cur[laneIdx] = teamPlayers[i];
      backtrack(laneIdx + 1);
      used[i] = false;
    }
  }

  backtrack(0);
  return perms;
}

const POPCOUNT_5 = Array.from({ length: 32 }, (_, m) => {
  let c = 0;
  for (let i = 0; i < 5; i++) if (m & (1 << i)) c++;
  return c;
});

function solvePairMatch(activePlayers, activePairs, settings, lastSignature) {
  const { useRoles, pairSameLane, preventRepeat } = settings;
  const splits = generateValidSplits(activePlayers, activePairs);
  if (splits.length === 0) return null;

  const partnerMap = new Map();
  for (const pair of activePairs) {
    partnerMap.set(pair.a, pair.b);
    partnerMap.set(pair.b, pair.a);
  }

  const candidates = [];

  for (const sp of splits) {
    const bPerms = shuffled(generateLanePerms(sp.blue));
    const rPermsCheck = generateLanePerms(sp.red);
    if (bPerms.length === 0 || rPermsCheck.length === 0) continue;

    const redIndexById = new Map(sp.red.map((p, idx) => [p.id, idx]));
    const redRolePen = sp.red.map((p) => LANES.map((l) => getRolePenalty(p, l.id, useRoles)));
    const rOrder = shuffled([0, 1, 2, 3, 4]);

    let bestSplitCost = Infinity;
    let bestB = null;
    let bestR = null;

    for (const bp of bPerms) {
      let blueRoleSum = 0;
      const expectedRedPartnerIdx = new Array(5).fill(-1);

      for (let laneIdx = 0; laneIdx < 5; laneIdx++) {
        const bPlayer = bp[laneIdx];
        blueRoleSum += getRolePenalty(bPlayer, LANES[laneIdx].id, useRoles);
        const partnerId = partnerMap.get(bPlayer.id);
        if (partnerId && redIndexById.has(partnerId)) {
          expectedRedPartnerIdx[laneIdx] = redIndexById.get(partnerId);
        }
      }

      const dp = new Float64Array(32).fill(Infinity);
      const choice = new Int8Array(32).fill(-1);
      dp[0] = 0;

      for (let mask = 0; mask < 31; mask++) {
        const base = dp[mask];
        if (base === Infinity) continue;
        const laneIdx = POPCOUNT_5[mask];
        const laneId = LANES[laneIdx].id;
        const wantedRedIdx = expectedRedPartnerIdx[laneIdx];

        for (const rIdx of rOrder) {
          if (mask & (1 << rIdx)) continue;
          const rPlayer = sp.red[rIdx];
          if (rPlayer.fixLane !== 'NONE' && rPlayer.fixLane !== laneId) continue;

          // Strong preference to face paired opponent in the same lane when enabled
          const pairMismatchPen = pairSameLane && wantedRedIdx !== -1 && rIdx !== wantedRedIdx ? 3000 : 0;
          const stepCost = redRolePen[rIdx][laneIdx] + pairMismatchPen;
          const nextMask = mask | (1 << rIdx);

          if (base + stepCost < dp[nextMask]) {
            dp[nextMask] = base + stepCost;
            choice[nextMask] = rIdx;
          }
        }
      }

      if (dp[31] === Infinity) continue;

      const splitCost = blueRoleSum + dp[31];
      if (splitCost < bestSplitCost) {
        bestSplitCost = splitCost;
        bestB = bp;

        const reconstructedR = new Array(5);
        let curMask = 31;
        for (let laneIdx = 4; laneIdx >= 0; laneIdx--) {
          const pickedR = choice[curMask];
          reconstructedR[laneIdx] = sp.red[pickedR];
          curMask ^= 1 << pickedR;
        }
        bestR = reconstructedR;
      }
    }

    if (bestB && bestR) {
      candidates.push({ blue: bestB, red: bestR, cost: bestSplitCost });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.cost - b.cost);
  const minCost = candidates[0].cost;
  let pool = candidates.filter((c) => c.cost === minCost);

  if (preventRepeat && lastSignature && pool.length > 1) {
    const filtered = pool.filter((c) => getMatchSignature(c.blue, c.red) !== lastSignature);
    if (filtered.length > 0) pool = filtered;
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)];
  return {
    blue: chosen.blue,
    red: chosen.red,
    mode: 'PAIR_MATCH',
    metrics: computeMatchMetrics(chosen.blue, chosen.red, activePairs),
  };
}

function solveMatchedBalance(activePlayers, activePairs, settings, lastSignature) {
  const { balanceMode, useRoles, preventRepeat, randomness } = settings;

  if (balanceMode === 'PAIR_MATCH') {
    return solvePairMatch(activePlayers, activePairs, settings, lastSignature);
  }

  const splits = generateValidSplits(activePlayers, []);
  if (splits.length === 0) return null;

  if (balanceMode === 'RANDOM') {
    const shuffledSplits = shuffled(splits);
    for (const sp of shuffledSplits) {
      const bPerms = generateLanePerms(sp.blue);
      const rPerms = generateLanePerms(sp.red);
      if (bPerms.length === 0 || rPerms.length === 0) continue;

      let blue = bPerms[Math.floor(Math.random() * bPerms.length)];
      let red = rPerms[Math.floor(Math.random() * rPerms.length)];

      if (useRoles) {
        const pickRoleFriendly = (perms) => {
          const scored = perms.map((perm) => ({
            perm,
            pen: perm.reduce((s, p, idx) => s + getRolePenalty(p, LANES[idx].id, true), 0) + Math.random() * 40,
          }));
          scored.sort((a, b) => a.pen - b.pen);
          return scored[0].perm;
        };
        blue = pickRoleFriendly(bPerms);
        red = pickRoleFriendly(rPerms);
      }

      const sig = getMatchSignature(blue, red);
      if (preventRepeat && sig === lastSignature && shuffledSplits.length > 1) continue;
      return { blue, red, mode: 'RANDOM', metrics: computeMatchMetrics(blue, red, activePairs) };
    }
    const fallback = shuffledSplits[0];
    const blue = generateLanePerms(fallback.blue)[0];
    const red = generateLanePerms(fallback.red)[0];
    return { blue, red, mode: 'RANDOM', metrics: computeMatchMetrics(blue, red, activePairs) };
  }

  // TOTAL_ONLY or LANE_MATCH
  const candidates = [];

  for (const sp of splits) {
    const baseBlueSum = sp.blue.reduce((s, p) => s + getPlayerEffectiveMmr(p), 0);
    const baseRedSum = sp.red.reduce((s, p) => s + getPlayerEffectiveMmr(p), 0);
    const baseTeamDiff = Math.abs(baseBlueSum - baseRedSum);

    const bPerms = generateLanePerms(sp.blue);
    const rPerms = generateLanePerms(sp.red);
    if (bPerms.length === 0 || rPerms.length === 0) continue;

    if (balanceMode === 'TOTAL_ONLY') {
      const scoreSolo = (perm) =>
        perm.reduce((s, p, idx) => s + getRolePenalty(p, LANES[idx].id, useRoles), 0) + Math.random() * 10;

      let bestB = bPerms[0];
      let bestBScore = Infinity;
      for (const bp of bPerms) {
        const sc = scoreSolo(bp);
        if (sc < bestBScore) {
          bestBScore = sc;
          bestB = bp;
        }
      }

      let bestR = rPerms[0];
      let bestRScore = Infinity;
      for (const rp of rPerms) {
        const sc = scoreSolo(rp);
        if (sc < bestRScore) {
          bestRScore = sc;
          bestR = rp;
        }
      }

      const bSum = bestB.reduce((s, p, idx) => s + getPlayerEffectiveMmr(p, LANES[idx].id), 0);
      const rSum = bestR.reduce((s, p, idx) => s + getPlayerEffectiveMmr(p, LANES[idx].id), 0);
      const totalCost = Math.abs(bSum - rSum) * 2.2 + bestBScore + bestRScore;
      candidates.push({ blue: bestB, red: bestR, cost: totalCost });
    } else {
      let bestSplitCost = Infinity;
      let bestB = null;
      let bestR = null;

      const redRolePen = sp.red.map((p) => LANES.map((l) => getRolePenalty(p, l.id, useRoles)));
      const redLaneMmr = sp.red.map((p) => LANES.map((l) => getPlayerEffectiveMmr(p, l.id)));

      for (const bp of bPerms) {
        let blueRoleSum = 0;
        let blueLaneTotal = 0;
        for (let laneIdx = 0; laneIdx < 5; laneIdx++) {
          const laneId = LANES[laneIdx].id;
          blueRoleSum += getRolePenalty(bp[laneIdx], laneId, useRoles);
          blueLaneTotal += getPlayerEffectiveMmr(bp[laneIdx], laneId);
        }

        const dp = new Float64Array(32).fill(Infinity);
        const choice = new Int8Array(32).fill(-1);
        dp[0] = 0;

        for (let mask = 0; mask < 31; mask++) {
          const base = dp[mask];
          if (base === Infinity) continue;
          const laneIdx = POPCOUNT_5[mask];
          const laneId = LANES[laneIdx].id;
          const bMmr = getPlayerEffectiveMmr(bp[laneIdx], laneId);

          for (let rIdx = 0; rIdx < 5; rIdx++) {
            if (mask & (1 << rIdx)) continue;
            const rPlayer = sp.red[rIdx];
            if (rPlayer.fixLane !== 'NONE' && rPlayer.fixLane !== laneId) continue;

            const diff = bMmr - redLaneMmr[rIdx][laneIdx];
            const laneMatchCost = (diff * diff) / 320 + Math.abs(diff) * 0.65;
            const stepCost = laneMatchCost + redRolePen[rIdx][laneIdx];
            const nextMask = mask | (1 << rIdx);

            if (base + stepCost < dp[nextMask]) {
              dp[nextMask] = base + stepCost;
              choice[nextMask] = rIdx;
            }
          }
        }

        if (dp[31] === Infinity) continue;

        const reconstructedR = new Array(5);
        let curMask = 31;
        let redLaneTotal = 0;
        for (let laneIdx = 4; laneIdx >= 0; laneIdx--) {
          const pickedR = choice[curMask];
          reconstructedR[laneIdx] = sp.red[pickedR];
          redLaneTotal += redLaneMmr[pickedR][laneIdx];
          curMask ^= 1 << pickedR;
        }
        const laneTeamDiff = state.settings.useLaneTiers ? Math.abs(blueLaneTotal - redLaneTotal) : baseTeamDiff;
        const splitCost = laneTeamDiff * 1.35 + blueRoleSum + dp[31];
        if (splitCost < bestSplitCost) {
          bestSplitCost = splitCost;
          bestB = bp;
          bestR = reconstructedR;
        }
      }

      if (bestB && bestR) {
        candidates.push({ blue: bestB, red: bestR, cost: bestSplitCost });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.cost - b.cost);

  const bestCost = candidates[0].cost;
  const tolerance = randomness === 0 ? 15 : 40 + randomness * 6.5;

  let pool = candidates.filter((c) => c.cost <= bestCost + tolerance);
  if (pool.length === 0) pool = [candidates[0]];

  const maxPool = Math.max(1, Math.min(pool.length, 1 + Math.floor(randomness / 6)));
  pool = pool.slice(0, maxPool);

  if (preventRepeat && lastSignature && pool.length > 1) {
    const filtered = pool.filter((c) => getMatchSignature(c.blue, c.red) !== lastSignature);
    if (filtered.length > 0) pool = filtered;
  }

  const chosen = pool[Math.floor(Math.random() * pool.length)];
  return {
    blue: chosen.blue,
    red: chosen.red,
    mode: balanceMode,
    metrics: computeMatchMetrics(chosen.blue, chosen.red, activePairs),
  };
}

function runRoll({ rerollUnfixedOnly = false } = {}) {
  const activePlayers = getActivePlayers();
  const activePairs = getActivePairs();
  const validation = validateConstraints(activePlayers, activePairs, state.settings.balanceMode);

  if (!validation.ok) {
    showToast(validation.reason, 'error');
    return;
  }

  const prevSig = state.lastSignature;
  const result = solveMatchedBalance(activePlayers, activePairs, state.settings, prevSig);

  if (!result) {
    showToast('현재 Fix(고정) 및 맞밸 조건을 모두 만족하는 조합을 찾을 수 없습니다.', 'error');
    return;
  }

  state.currentMatch = result;
  state.selectedSlot = null;
  state.lastSignature = getMatchSignature(result.blue, result.red);

  state.history.unshift({
    blue: result.blue.map((p) => p.id),
    red: result.red.map((p) => p.id),
    mode: result.mode,
    grade: result.metrics.grade,
    teamDiff: result.metrics.teamDiff,
    pairsSplit: result.metrics.pairsSplit,
    totalPairs: result.metrics.totalPairs,
  });
  if (state.history.length > 6) state.history.pop();
  state.historyIdx = 0;

  renderArena();

  if (rerollUnfixedOnly) {
    showToast('고정된 자리를 제외하고 다시 추첨했습니다.', 'success');
  } else if (result.mode === 'PAIR_MATCH') {
    const msg =
      result.metrics.totalPairs > 0
        ? `팀 추첨 완료! (맞밸 ${result.metrics.pairsSplit}/${result.metrics.totalPairs}쌍 매칭)`
        : '팀 추첨 완료! (지정된 맞밸 페어 없음 · 무작위 배치)';
    showToast(msg, 'success');
  } else if (result.mode === 'RANDOM') {
    showToast('완전 랜덤 팀 추첨 완료!', 'success');
  } else {
    showToast(`팀 추첨 완료! (밸런스 등급 ${result.metrics.grade})`, 'success');
  }
}

// =========================================================
// Rendering
// =========================================================
function renderAll() {
  renderSettings();
  renderPlayerList();
  renderPairPanel();
  renderArena();
  renderRosterBadge();
  renderRightTabs();
  renderFearless();
  renderRecords();
}

function renderRosterBadge() {
  els.rosterCountBadge.textContent = state.roster.length;
}

function renderSettings() {
  const mode = state.settings.balanceMode;
  els.appShell.classList.toggle('mode-no-tier', isNoTierMode(mode));

  els.balanceModeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  els.chkUseRoles.checked = state.settings.useRoles;
  if (els.chkUseLaneTiers) els.chkUseLaneTiers.checked = Boolean(state.settings.useLaneTiers);
  els.chkPairSameLane.checked = state.settings.pairSameLane;
  els.chkPreventRepeat.checked = state.settings.preventRepeat;
  els.sliderRandomness.value = state.settings.randomness;

  els.pairCard.classList.toggle('hidden', mode !== 'PAIR_MATCH');
  els.pairSameLaneWrap.classList.toggle('hidden', mode !== 'PAIR_MATCH');
  if (els.laneTiersWrap) els.laneTiersWrap.classList.toggle('hidden', isNoTierMode(mode));
  els.randomnessRow.classList.toggle('hidden', mode === 'PAIR_MATCH' || mode === 'RANDOM');

  const r = state.settings.randomness;
  let label = '적정 밸런스';
  if (r === 0) label = '최적 칼밸런스 (고정)';
  else if (r <= 25) label = '정밀 밸런스';
  else if (r <= 55) label = '적정 밸런스';
  else label = '넓은 랜덤';

  els.randomnessLabel.textContent = label;
  renderSyncStatusUI();
}

function getPairColorMap(pairsList = state.pairs) {
  const map = new Map();
  pairsList.forEach((pair, idx) => {
    const colorIdx = idx % 5;
    map.set(pair.a, { pair, colorIdx, partnerId: pair.b });
    map.set(pair.b, { pair, colorIdx, partnerId: pair.a });
  });
  return map;
}

function renderPairPanel() {
  const activePlayers = getActivePlayers();
  const activePairs = getActivePairs();
  const byId = Object.fromEntries(state.players.map((p) => [p.id, p]));

  els.pairCountBadge.textContent = `${activePairs.length} / 5쌍`;

  const optionsHtml = activePlayers
    .map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`)
    .join('');

  if (activePlayers.length < 2) {
    els.pairSelectA.innerHTML = `<option value="">참가자 2명 이상 필요</option>`;
    els.pairSelectB.innerHTML = `<option value="">참가자 2명 이상 필요</option>`;
    els.btnAddPair.disabled = true;
  } else {
    const prevA = els.pairSelectA.value;
    const prevB = els.pairSelectB.value;
    els.pairSelectA.innerHTML = optionsHtml;
    els.pairSelectB.innerHTML = optionsHtml;
    els.pairSelectA.value = activePlayers.some((p) => p.id === prevA) ? prevA : activePlayers[0].id;
    els.pairSelectB.value =
      activePlayers.some((p) => p.id === prevB) && prevB !== els.pairSelectA.value
        ? prevB
        : activePlayers[1].id;
    els.btnAddPair.disabled = false;
  }

  if (state.pairs.length === 0) {
    els.pairList.innerHTML = `<div class="pair-empty-hint">위 명단에서 <strong>맞밸</strong> 버튼을 누르거나 위 드롭다운에서 두 명을 묶으면 <strong>같은 색상</strong>으로 표시되며 무조건 상대 팀으로 나뉩니다.</div>`;
    return;
  }

  els.pairList.innerHTML = state.pairs
    .map((pair, idx) => {
      const pA = byId[pair.a];
      const pB = byId[pair.b];
      if (!pA || !pB) return '';
      const colorIdx = idx % 5;
      const inactiveNote = pA.active === false || pB.active === false ? ' (불참 포함)' : '';
      return `
        <div class="pair-chip pair-color-${colorIdx}">
          <span class="pair-color-swatch"></span>
          <span>${escapeHtml(pA.name)}</span>
          <span class="pair-chip-vs">VS</span>
          <span>${escapeHtml(pB.name)}${inactiveNote}</span>
          <button type="button" class="pair-chip-del" data-pair-id="${pair.id}" title="맞밸 해제">✕</button>
        </div>
      `;
    })
    .join('');
}

function renderPlayerList() {
  const activeCount = getActivePlayers().length;
  const totalCount = state.players.length;
  els.playerCountPill.textContent =
    totalCount > activeCount ? `참가 ${activeCount} / 10명 (총 ${totalCount})` : `${activeCount} / 10명`;

  els.playerCountPill.className = 'status-pill ' + (activeCount === 10 ? 'ok' : activeCount > 10 ? 'over' : 'warn');

  const fixCount = getActivePlayers().filter((p) => p.fixTeam !== 'NONE' || p.fixLane !== 'NONE').length;
  els.fixSummaryBadge.textContent = `Fix ${fixCount}명`;

  if (state.pairingSourceId) {
    const srcPlayer = state.players.find((p) => p.id === state.pairingSourceId);
    if (srcPlayer) {
      els.pairingBanner.classList.remove('hidden');
      els.pairingBannerText.innerHTML = `<strong>${escapeHtml(srcPlayer.name)}</strong> 의 맞밸 상대를 명단에서 클릭하세요`;
    } else {
      state.pairingSourceId = null;
      els.pairingBanner.classList.add('hidden');
    }
  } else {
    els.pairingBanner.classList.add('hidden');
  }

  if (state.players.length === 0) {
    els.playerListEmpty.classList.remove('hidden');
    els.playerList.innerHTML = '';
    return;
  }

  els.playerListEmpty.classList.add('hidden');
  const byId = Object.fromEntries(state.players.map((p) => [p.id, p]));
  const pairColorMap = getPairColorMap();

  els.playerList.innerHTML = state.players
    .map((p, idx) => {
      const isFixed = p.fixTeam !== 'NONE' || p.fixLane !== 'NONE';
      const isBench = p.active === false;
      const pairInfo = pairColorMap.get(p.id) || null;
      const partner = pairInfo ? byId[pairInfo.partnerId] : null;
      const isPairingSource = state.pairingSourceId === p.id;
      const isPairingTarget = Boolean(state.pairingSourceId && state.pairingSourceId !== p.id);

      const tierOptions = TIERS.map(
        (t) => `<option value="${t.id}" ${p.tier === t.id ? 'selected' : ''}>${t.label}</option>`
      ).join('');

      const roleBtns = LANES.map((l) => {
        const active = Array.isArray(p.roles) && p.roles.includes(l.id);
        return `<button type="button" class="mini-role-btn ${active ? 'active' : ''}" data-action="toggle-role" data-id="${p.id}" data-role="${l.id}">${l.short}</button>`;
      }).join('');

      const teamFixClass = p.fixTeam === 'BLUE' ? 'active-blue' : p.fixTeam === 'RED' ? 'active-red' : '';
      const laneFixClass = p.fixLane !== 'NONE' ? 'active-lane' : '';

      let pairBtnLabel = '맞밸';
      let pairBtnClass = '';
      let pairBtnTitle = '맞밸 상대 지정하기';
      if (isPairingSource) {
        pairBtnLabel = '선택 중';
        pairBtnClass = 'picking';
        pairBtnTitle = '클릭하면 선택 취소';
      } else if (partner && pairInfo) {
        pairBtnLabel = `<span class="pair-color-swatch"></span>맞밸`;
        pairBtnClass = `paired pair-color-${pairInfo.colorIdx}`;
        pairBtnTitle = `${partner.name}님과 같은 색 맞밸 중 (클릭하면 해제)`;
      }

      const pairItemClass = pairInfo ? `is-paired pair-color-${pairInfo.colorIdx}` : '';
      const nickHint = getPlayerNickHint(p.name);
      const nickPillHtml = nickHint
        ? `<span class="roster-nick-pill" title="롤 닉네임: ${escapeHtml(getRosterMemberByName(p.name)?.riotId || nickHint)}">${escapeHtml(nickHint)}</span>`
        : '';

      return `
        <div class="player-item ${isFixed ? 'is-fixed' : ''} ${pairItemClass} ${isBench ? 'is-bench' : ''} ${isPairingSource ? 'is-pairing-source' : ''} ${isPairingTarget ? 'is-pairing-target' : ''}" data-id="${p.id}">
          <div class="player-top-row">
            <input type="checkbox" title="이번 게임 참가 여부" data-action="toggle-active" data-id="${p.id}" ${!isBench ? 'checked' : ''} />
            <span class="player-index">${idx + 1}</span>
            <input type="text" class="player-name-input" data-action="edit-name" data-id="${p.id}" value="${escapeHtml(p.name)}" maxlength="20" />
            ${nickPillHtml}
            <select class="player-tier-select tier-only" data-action="edit-tier" data-id="${p.id}">${tierOptions}</select>
            <button type="button" class="pair-btn ${pairBtnClass}" data-action="pair-toggle" data-id="${p.id}" title="${pairBtnTitle}">${pairBtnLabel}</button>
            <button type="button" class="btn-icon danger" data-action="remove" data-id="${p.id}" title="삭제">✕</button>
          </div>
          <div class="player-bottom-row">
            <div class="mini-roles" title="선호 포지션 (전체 해제 시 ALL)">
              ${roleBtns}
            </div>
            <div class="fix-controls">
              <select class="fix-select ${teamFixClass}" data-action="fix-team" data-id="${p.id}" title="팀 고정 (Fix)">
                <option value="NONE" ${p.fixTeam === 'NONE' ? 'selected' : ''}>팀 자유</option>
                <option value="BLUE" ${p.fixTeam === 'BLUE' ? 'selected' : ''}>블루 Fix</option>
                <option value="RED" ${p.fixTeam === 'RED' ? 'selected' : ''}>레드 Fix</option>
              </select>
              <select class="fix-select ${laneFixClass}" data-action="fix-lane" data-id="${p.id}" title="라인 고정 (Fix)">
                <option value="NONE" ${p.fixLane === 'NONE' ? 'selected' : ''}>라인 자유</option>
                ${LANES.map((l) => `<option value="${l.id}" ${p.fixLane === l.id ? 'selected' : ''}>${l.label} Fix</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderArena() {
  const match = state.currentMatch;
  const hasMatch = Boolean(match);

  els.btnRerollUnfixed.disabled = !hasMatch;
  els.btnSwapSides.disabled = !hasMatch;
  els.btnCopyResult.disabled = !hasMatch;
  if (els.btnDiscordMatch) els.btnDiscordMatch.disabled = !hasMatch;
  els.btnRollText.textContent = hasMatch ? '다시 추첨' : '팀 추첨하기';

  if (!hasMatch) {
    els.matchSummary.classList.add('hidden');
    els.matchBoard.classList.add('hidden');
    els.arenaFooter.classList.add('hidden');
    els.matchBoardEmpty.classList.remove('hidden');
    renderQuickArenaRecordBox();
    return;
  }

  els.matchBoardEmpty.classList.add('hidden');
  els.matchSummary.classList.remove('hidden');
  els.matchBoard.classList.remove('hidden');
  els.arenaFooter.classList.remove('hidden');
  renderQuickArenaRecordBox();

  const { blue, red, metrics } = match;
  const activeMode = match.mode || state.settings.balanceMode;
  const hideTier = isNoTierMode(activeMode);

  // Summary banner
  if (hideTier) {
    const blueFixCnt = blue.filter((p) => p.fixTeam !== 'NONE' || p.fixLane !== 'NONE').length;
    const redFixCnt = red.filter((p) => p.fixTeam !== 'NONE' || p.fixLane !== 'NONE').length;

    els.blueTotalMmr.textContent = '5명';
    els.blueAvgMmr.textContent = `주포 ${metrics.blueRoleFit}/5${blueFixCnt ? ` · Fix ${blueFixCnt}` : ''}`;
    els.redTotalMmr.textContent = '5명';
    els.redAvgMmr.textContent = `주포 ${metrics.redRoleFit}/5${redFixCnt ? ` · Fix ${redFixCnt}` : ''}`;

    if (activeMode === 'RANDOM') {
      els.balanceGradeBadge.textContent = '완전 랜덤';
      els.balanceGradeBadge.className = 'grade-badge grade-a';
      els.diffMetrics.innerHTML = `<div>무작위 5v5 매칭</div>`;
    } else if (metrics.totalPairs === 0) {
      els.balanceGradeBadge.textContent = '자유 랜덤';
      els.balanceGradeBadge.className = 'grade-badge grade-a';
      els.diffMetrics.innerHTML = `<div>지정된 맞밸 페어 없음</div>`;
    } else {
      const allSplit = metrics.pairsSplit === metrics.totalPairs;
      els.balanceGradeBadge.textContent = `맞밸 ${metrics.pairsSplit}/${metrics.totalPairs}쌍`;
      els.balanceGradeBadge.className = `grade-badge ${allSplit ? 'grade-s' : 'grade-b'}`;
      els.diffMetrics.innerHTML = `<div>같은 라인 맞대결 <strong>${metrics.pairsSameLane}/${metrics.totalPairs}쌍</strong></div>`;
    }
  } else {
    els.blueTotalMmr.textContent = metrics.blueTotal.toLocaleString();
    els.blueAvgMmr.textContent = `평균 ${metrics.blueAvg}`;
    els.redTotalMmr.textContent = metrics.redTotal.toLocaleString();
    els.redAvgMmr.textContent = `평균 ${metrics.redAvg}`;

    els.balanceGradeBadge.textContent = `밸런스 ${metrics.grade}`;
    els.balanceGradeBadge.className = `grade-badge grade-${metrics.grade.toLowerCase()}`;
    els.diffMetrics.innerHTML = `
      <div>총합차 <strong>${metrics.teamDiff}</strong></div>
      <div>라인차 평균 <strong>${metrics.laneAvgDiff}</strong> · 최대 <strong>${metrics.laneMaxDiff}</strong></div>
    `;
  }

  const pairColorMap = getPairColorMap();

  // Board rows
  const renderCard = (player, teamKey, laneIdx) => {
    const lane = LANES[laneIdx];
    const cleanName = resolveCanonicalPlayerName(player.name);
    const profLaneTier = state.settings.useLaneTiers
      ? state.tierProfiles[cleanName]?.laneTiers?.[lane.id] ||
        player.laneTiers?.[lane.id] ||
        getRosterMemberByName(cleanName)?.laneTiers?.[lane.id]
      : null;
    const effectiveTierId = profLaneTier && TIER_MAP[profLaneTier] ? profLaneTier : player.tier;
    const tierObj = TIER_MAP[effectiveTierId] || TIER_MAP['UNRANKED'];
    const effectiveMmr = getPlayerEffectiveMmr(player, lane.id);
    const isLaneDiffMmr = state.settings.useLaneTiers && effectiveMmr !== player.mmr;
    const isFixedExact =
      player.fixTeam === (teamKey === 'blue' ? 'BLUE' : 'RED') && player.fixLane === lane.id;
    const isFixedPartial = !isFixedExact && (player.fixTeam !== 'NONE' || player.fixLane !== 'NONE');

    const isSelected =
      state.selectedSlot && state.selectedSlot.team === teamKey && state.selectedSlot.laneIdx === laneIdx;

    let roleTag = `<span class="role-fit all">ALL</span>`;
    if (player.roles && player.roles.length > 0) {
      if (player.roles.includes(lane.id)) {
        roleTag = `<span class="role-fit main">주포지션</span>`;
      } else {
        roleTag = `<span class="role-fit off">오프 (${player.roles.map((r) => LANE_MAP[r].short).join('/')})</span>`;
      }
    }

    const prefStr = player.roles && player.roles.length > 0
      ? `선호: ${player.roles.map((r) => LANE_MAP[r].short).join('/')}`
      : '선호: ALL';
    const nickHint = getPlayerNickHint(cleanName);
    const riotFull = getRosterMemberByName(cleanName)?.riotId || '';
    const pairInfo = pairColorMap.get(player.id) || null;
    const pairSlotCls = pairInfo ? `is-paired-slot pair-color-${pairInfo.colorIdx}` : '';

    return `
      <div class="slot-card ${teamKey} ${pairSlotCls} ${isSelected ? 'selected' : ''} ${isFixedExact || isFixedPartial ? 'fixed' : ''}"
           data-team="${teamKey}" data-lane-idx="${laneIdx}">
        <div class="slot-top">
          <div class="slot-name-wrap">
            ${hideTier ? '' : `<span class="tier-tag ${tierObj.badgeClass || ''}">${tierObj.short}</span>`}
            <span class="slot-name" title="${escapeHtml(riotFull ? `${cleanName} (${riotFull})` : player.name)}">${escapeHtml(cleanName)}${nickHint ? `<span class="rec-lol-nick">(${escapeHtml(nickHint)})</span>` : ''}</span>
          </div>
          <button type="button"
                  class="pin-btn ${isFixedExact ? 'pinned' : ''}"
                  data-action="pin-slot"
                  data-team="${teamKey}"
                  data-lane-idx="${laneIdx}"
                  title="이 자리(팀+라인)에 고정(Fix) / 해제">
            ${isFixedExact ? '고정됨' : isFixedPartial ? '부분Fix' : '고정'}
          </button>
        </div>
        <div class="slot-bottom">
          ${
            hideTier
              ? `<span class="slot-pref">${prefStr}</span>`
              : `<span class="slot-mmr">${effectiveMmr} pts${isLaneDiffMmr ? ' · 라인' : ''}</span>`
          }
          ${roleTag}
        </div>
      </div>
    `;
  };

  const rowsHtml = LANES.map((lane, idx) => {
    const isPaired = metrics.lanePaired[idx];
    const bPair = pairColorMap.get(blue[idx]?.id);
    const pairColorCls = bPair ? `pair-color-${bPair.colorIdx}` : '';
    let centerSubHtml = '';
    if (hideTier) {
      centerSubHtml = isPaired ? `<span class="lane-pair-badge ${pairColorCls}"><span class="pair-color-swatch"></span>맞밸</span>` : '';
    } else {
      const diff = metrics.laneDiffs[idx];
      const diffClass = diff <= 80 ? 'even' : diff <= 200 ? 'mid' : 'gap';
      centerSubHtml = `<span class="lane-diff-pill ${diffClass}">차이 ${diff}</span>`;
    }

    return `
      <div class="lane-row">
        ${renderCard(blue[idx], 'blue', idx)}
        <div class="lane-center">
          <div class="lane-badge">${lane.label}</div>
          ${centerSubHtml}
        </div>
        ${renderCard(red[idx], 'red', idx)}
      </div>
    `;
  }).join('');

  els.matchBoard.innerHTML = `
    <div class="board-columns-header">
      <div class="col-blue">BLUE TEAM</div>
      <div class="col-center">VS</div>
      <div class="col-red">RED TEAM</div>
    </div>
    ${rowsHtml}
  `;

  if (state.selectedSlot) {
    const targetTeamLabel = state.selectedSlot.team === 'blue' ? '블루' : '레드';
    const targetLaneLabel = LANES[state.selectedSlot.laneIdx].label;
    const targetName = match[state.selectedSlot.team][state.selectedSlot.laneIdx].name;
    els.swapHint.innerHTML = `<strong>[${targetTeamLabel} ${targetLaneLabel}] ${escapeHtml(targetName)}</strong> 선택됨 — 바꿀 다른 선수 카드를 클릭하세요. (같은 카드를 누르면 취소)`;
  } else {
    els.swapHint.innerHTML = `카드를 클릭한 뒤 다른 카드를 클릭하면 <strong>수동 자리 교체</strong>, 고정 버튼을 누르면 <strong>그 자리 고정(Fix)</strong>됩니다.`;
  }

  if (state.history.length > 1) {
    els.historyBar.innerHTML =
      `<span style="font-size:12px;color:var(--text-muted);">최근 추첨:</span>` +
      state.history
        .map((h, i) => {
          const tag = isNoTierMode(h.mode)
            ? h.mode === 'RANDOM'
              ? '랜덤'
              : `맞밸 ${h.pairsSplit}/${h.totalPairs}`
            : `${h.grade} · 차${h.teamDiff}`;
          return `<button type="button" class="history-chip ${i === state.historyIdx ? 'active' : ''}" data-history-idx="${i}">#${state.history.length - i} (${tag})</button>`;
        })
        .join('');
  } else {
    els.historyBar.innerHTML = '';
  }
}

function initRosterFormOptions() {
  if (els.rosterInputTier && els.rosterInputTier.options.length === 0) {
    els.rosterInputTier.innerHTML = TIERS.map(
      (t) => `<option value="${t.id}" ${t.id === 'TIER_2' ? 'selected' : ''}>${t.label}</option>`
    ).join('');
  }
  if (els.rosterInputMmr && !els.rosterInputMmr.value) {
    els.rosterInputMmr.value = TIER_MAP[els.rosterInputTier?.value || 'TIER_2']?.mmr || 1300;
  }
  if (els.rosterInputSig && els.rosterInputSig.options.length <= 1) {
    els.rosterInputSig.innerHTML =
      `<option value="">시그니처 없음</option>` +
      CHAMPIONS.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  }
}

function renderRosterModal() {
  initRosterFormOptions();
  if (state.roster.length === 0) {
    els.rosterList.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">저장된 멤버가 없습니다. 위 폼에서 추가하거나 <strong>+ 멤버 풀 저장</strong>을 눌러보세요.</div>`;
    return;
  }

  const currentKeys = new Set(
    state.players.map((p) => normalizeNameKey(resolveCanonicalPlayerName(p.name)))
  );
  els.rosterList.innerHTML = state.roster
    .map((m) => {
      const inLobby = currentKeys.has(normalizeNameKey(m.name));
      const tierObj = TIER_MAP[m.tier] || TIER_MAP['UNRANKED'];
      const roleStr = m.roles?.length ? m.roles.map((r) => LANE_MAP[r].short).join('/') : 'ALL';
      const metaStr = `${tierObj.label} · ${m.mmr}점 · ${roleStr}`;
      const riotBadge = m.riotId
        ? `<span class="roster-nick-pill">${escapeHtml(m.riotId)}</span>`
        : '';
      const pubgBadge = m.pubgName
        ? `<span class="roster-nick-pill pubg-pill" title="Steam 배틀그라운드 닉네임">PUBG ${escapeHtml(m.pubgName)}</span>`
        : '';
      const sigRule = m.signatureChampId
        ? { champId: m.signatureChampId, exempt: m.fearlessExempt !== false }
        : getPlayerSignatureRule(m.name);
      const sigChamp = sigRule ? CHAMPION_MAP[sigRule.champId] : null;
      const sigHtml = sigChamp
        ? `<div class="roster-sig-row">
             <img src="${getChampionIconUrl(sigChamp.id)}" alt="${escapeHtml(sigChamp.name)}" loading="lazy" />
             <span>${escapeHtml(sigChamp.name)}</span>
             ${sigRule.exempt ? `<span class="sig-exempt-tag">피어리스 면제</span>` : ''}
           </div>`
        : '';

      return `
        <div class="roster-card ${inLobby ? 'in-lobby' : ''}">
          <div class="roster-info">
            <div class="roster-name">${escapeHtml(m.name)} ${riotBadge} ${pubgBadge}</div>
            <div class="roster-meta">${metaStr}</div>
            ${sigHtml}
          </div>
          <div class="roster-card-actions">
            <button type="button" class="btn btn-xs btn-ghost" data-roster-action="edit" data-id="${m.id}" title="위 폼에 불러와 수정">수정</button>
            <button type="button" class="btn btn-xs ${inLobby ? 'btn-secondary' : 'btn-primary'}" data-roster-action="toggle" data-id="${m.id}">
              ${inLobby ? '빼기' : '+ 넣기'}
            </button>
            <button type="button" class="btn-icon danger" data-roster-action="delete" data-id="${m.id}" title="멤버 풀에서 삭제">✕</button>
          </div>
        </div>
      `;
    })
    .join('');
}

// =========================================================
// Hard Fearless System
// =========================================================
function getFearlessExemptSet() {
  const base = Array.isArray(state.fearless.exemptChamps)
    ? state.fearless.exemptChamps
    : DEFAULT_FEARLESS_EXEMPT_CHAMPS;
  const set = new Set(base);
  for (const m of state.roster) {
    if (m.signatureChampId && CHAMPION_MAP[m.signatureChampId] && m.fearlessExempt !== false) {
      set.add(m.signatureChampId);
    }
  }
  return set;
}

function getPriorExcludedMap(gameIdx = state.fearless.currentGameIdx) {
  const excluded = new Map(); // champId -> { gameNum, team }
  const exemptSet = getFearlessExemptSet();
  for (let i = 0; i < gameIdx; i++) {
    const g = state.fearless.games[i];
    if (!g) continue;
    for (const cid of g.blue) {
      if (cid && !exemptSet.has(cid) && !excluded.has(cid)) excluded.set(cid, { gameNum: i + 1, team: 'BLUE' });
    }
    for (const cid of g.red) {
      if (cid && !exemptSet.has(cid) && !excluded.has(cid)) excluded.set(cid, { gameNum: i + 1, team: 'RED' });
    }
  }
  return excluded;
}

function getCurrentGamePickedMap(gameIdx = state.fearless.currentGameIdx) {
  const picked = new Map(); // champId -> { team, laneIdx }
  const g = state.fearless.games[gameIdx];
  if (!g) return picked;
  for (let i = 0; i < 5; i++) {
    if (g.blue[i]) picked.set(g.blue[i], { team: 'blue', laneIdx: i });
    if (g.red[i]) picked.set(g.red[i], { team: 'red', laneIdx: i });
  }
  return picked;
}

function findNextEmptyFearlessSlot(game, startTeam, startLaneIdx) {
  const order = [];
  for (let i = 0; i < 5; i++) order.push({ team: 'blue', laneIdx: i });
  for (let i = 0; i < 5; i++) order.push({ team: 'red', laneIdx: i });
  const startIdx = order.findIndex((s) => s.team === startTeam && s.laneIdx === startLaneIdx);
  for (let offset = 1; offset <= order.length; offset++) {
    const cand = order[(startIdx + offset) % order.length];
    if (!game[cand.team][cand.laneIdx]) return cand;
  }
  return { team: startTeam, laneIdx: startLaneIdx };
}

function setFearlessTotalGames(count) {
  const total = Math.max(1, Math.min(15, parseInt(count, 10) || 5));
  const oldGames = state.fearless.games;
  const nextGames = Array.from({ length: total }, (_, idx) => oldGames[idx] || createEmptyFearlessGame());
  state.fearless.totalGames = total;
  state.fearless.games = nextGames;
  if (state.fearless.currentGameIdx >= total) {
    state.fearless.currentGameIdx = total - 1;
  }
  saveState();
  renderRightTabs();
  renderFearless();
}

function syncArenaNamesToCurrentFearlessGame({ switchTab = false, silent = false } = {}) {
  if (!state.currentMatch) {
    if (!silent) showToast('먼저 5v5 팀 대진표를 추첨해주세요.', 'error');
    return;
  }
  const game = state.fearless.games[state.fearless.currentGameIdx];
  game.blueNames = state.currentMatch.blue.map((p) => p.name);
  game.redNames = state.currentMatch.red.map((p) => p.name);

  // 시그니처/원챔 룰: 멤버 풀 시그니처 또는 오승민 룰 자동 배치
  const priorExcluded = getPriorExcludedMap(state.fearless.currentGameIdx);
  const autoPlacedNames = [];

  const applySignatureForSide = (namesArr, champsArr) => {
    namesArr.forEach((n, idx) => {
      if (!n || champsArr[idx]) return;
      const rule = getPlayerSignatureRule(n);
      if (!rule || !CHAMPION_MAP[rule.champId]) return;
      if (priorExcluded.has(rule.champId)) return;
      // Avoid duplicate pick within the same game unless already handled
      const alreadyUsed = game.blue.includes(rule.champId) || game.red.includes(rule.champId);
      if (alreadyUsed) return;
      champsArr[idx] = rule.champId;
      autoPlacedNames.push(`${n.trim()}→${CHAMPION_MAP[rule.champId].name}`);
    });
  };

  applySignatureForSide(game.blueNames, game.blue);
  applySignatureForSide(game.redNames, game.red);

  if (switchTab) state.fearless.activeTab = 'fearless';
  saveState();
  renderRightTabs();
  renderFearless();
  if (!silent) {
    showToast(
      autoPlacedNames.length > 0
        ? `${state.fearless.currentGameIdx + 1}게임 이름 연동 완료 (${autoPlacedNames.join(', ')} 자동 배치)`
        : `${state.fearless.currentGameIdx + 1}게임에 현재 대진표 이름을 연동했습니다.`,
      'success'
    );
  }
}

function syncPlayersWithRecordTiers({ silent = false } = {}) {
  if (state.records.length === 0 && Object.keys(state.tierProfiles).length === 0) {
    if (!silent) showToast('반영할 내전 전적이나 수동 보정 티어가 아직 없습니다.', 'error');
    return 0;
  }

  const summary = buildAnalyticsSummary();
  let updatedCount = 0;

  const applyProfileOrSummary = (target) => {
    const cleanName = resolveCanonicalPlayerName(target.name);
    const recPlayer = summary.playerByName.get(cleanName);
    const prof = state.tierProfiles[cleanName] || state.tierProfiles[target.name.trim()];
    if (!recPlayer && !prof) return false;

    if (recPlayer) {
      target.tier = recPlayer.inhouseTier.id;
      target.mmr = recPlayer.powerRating;
      target.laneTiers = { ...(recPlayer.laneTiers || {}), ...(prof?.laneTiers || {}) };
    } else if (prof) {
      if (prof.manualRating && Number.isFinite(Number(prof.manualRating))) {
        target.mmr = Math.round(Number(prof.manualRating));
        target.tier = getInhouseTierByRating(target.mmr, 1).id;
      } else if (prof.manualTier && TIER_MAP[prof.manualTier]) {
        target.tier = prof.manualTier;
        target.mmr = TIER_MAP[prof.manualTier].mmr;
      }
      if (prof.laneTiers) {
        target.laneTiers = { ...(target.laneTiers || {}), ...prof.laneTiers };
      }
    }
    return true;
  };

  state.players.forEach((p) => {
    if (applyProfileOrSummary(p)) updatedCount++;
  });

  state.roster.forEach((m) => {
    applyProfileOrSummary(m);
  });

  if (updatedCount === 0) {
    if (!silent) showToast('현재 참가자 명단과 이름이 일치하는 전적/보정 기록이 없습니다.', 'info');
    return 0;
  }

  if (state.currentMatch) {
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
  }
  saveState();
  renderAll();
  if (!silent) {
    showToast(`전적·수동 보정 기반으로 ${updatedCount}명의 티어와 라인별 점수를 반영했습니다!`, 'success');
  }
  return updatedCount;
}

function renderRightTabs() {
  const isRecordsView = state.mainView === 'records';
  if (els.mainViewTabs) {
    els.mainViewTabs.querySelectorAll('.main-view-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mainView === state.mainView);
    });
  }
  if (els.workspaceTeam) {
    els.workspaceTeam.classList.toggle('hidden', isRecordsView);
  }
  if (els.workspaceRecords) {
    els.workspaceRecords.classList.toggle('hidden', !isRecordsView);
  }
  if (els.teamHeaderActions) {
    els.teamHeaderActions.classList.toggle('hidden', isRecordsView);
  }

  const isNormalPage = document.body?.dataset?.lolMode === 'normal';
  const activeTab = !isNormalPage && state.fearless.activeTab === 'fearless' ? 'fearless' : 'arena';
  if (els.rightTabs) {
    els.rightTabs.querySelectorAll('.right-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
  }
  if (els.tabArena) els.tabArena.classList.toggle('hidden', activeTab !== 'arena');
  if (els.tabFearless) els.tabFearless.classList.toggle('hidden', activeTab !== 'fearless');

  const priorExcluded = getPriorExcludedMap(state.fearless.currentGameIdx);
  if (els.fearlessTabBadge) {
    els.fearlessTabBadge.textContent = `${state.fearless.currentGameIdx + 1}/${state.fearless.totalGames}게임 · 제외 ${priorExcluded.size}`;
  }
  if (els.recordsTabBadge) els.recordsTabBadge.textContent = `${state.records.length}경기`;
}

function renderFearless() {
  if (!els.tabFearless) return;
  const f = state.fearless;
  const gameIdx = f.currentGameIdx;
  const game = f.games[gameIdx];
  const priorExcluded = getPriorExcludedMap(gameIdx);
  const currentPicked = getCurrentGamePickedMap(gameIdx);
  const exemptSet = getFearlessExemptSet();

  // Sync top controls
  els.fearlessBoGroup.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', parseInt(btn.dataset.games, 10) === f.totalGames);
  });
  els.fearlessCustomCount.value = f.totalGames;
  els.chkFearlessHideBanned.checked = f.hideBanned;
  els.btnFearlessSearchClear.classList.toggle('hidden', !f.search);

  els.fearlessTagFilters.querySelectorAll('.role-chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.tag === f.tagFilter);
  });

  // Game tabs
  els.fearlessGameTabs.innerHTML = f.games
    .map((g, idx) => {
      const filledCount = g.blue.filter(Boolean).length + g.red.filter(Boolean).length;
      const isComplete = filledCount === 10;
      return `
        <button type="button"
                class="fearless-game-tab ${idx === gameIdx ? 'active' : ''} ${isComplete ? 'completed' : ''}"
                data-game-idx="${idx}">
          <span>${idx + 1}게임</span>
          <span class="fearless-game-count">${filledCount}/10</span>
        </button>
      `;
    })
    .join('');

  const availableCount = Math.max(0, CHAMPIONS.length - priorExcluded.size);
  els.fearlessExcludedPill.textContent = `이전 픽 제외 ${priorExcluded.size}개`;
  els.fearlessAvailablePill.textContent = `사용 가능 ${availableCount} / ${CHAMPIONS.length}`;
  if (els.fearlessExemptPill) {
    const exemptNames = [...exemptSet]
      .map((cid) => CHAMPION_MAP[cid]?.name)
      .filter(Boolean);
    els.fearlessExemptPill.textContent =
      exemptNames.length > 0
        ? `면제 ${exemptNames.length}개: ${exemptNames.join(', ')} (클릭 설정)`
        : '면제 챔피언 없음 (클릭 설정)';
    els.fearlessExemptPill.classList.remove('hidden');
  }

  if (els.fearlessExemptEditor) {
    els.fearlessExemptEditor.classList.toggle('hidden', !f.exemptEditorOpen);
    if (f.exemptEditorOpen) {
      if (els.fearlessExemptChips) {
        els.fearlessExemptChips.innerHTML = exemptSet.size
          ? [...exemptSet]
              .map((cid) => {
                const c = CHAMPION_MAP[cid];
                if (!c) return '';
                return `
                  <span class="exempt-editor-chip">
                    <img src="${getChampionIconUrl(c.id)}" alt="${escapeHtml(c.name)}" />
                    <span>${escapeHtml(c.name)}</span>
                    <button type="button" data-remove-exempt="${c.id}" title="면제 해제">✕</button>
                  </span>
                `;
              })
              .join('')
          : `<span style="font-size:12px;color:var(--text-muted);">면제된 챔피언이 없습니다. 아래에서 추가할 수 있습니다.</span>`;
      }
      if (els.fearlessExemptSelect) {
        const availableToAdd = CHAMPIONS.filter((c) => !exemptSet.has(c.id));
        els.fearlessExemptSelect.innerHTML = availableToAdd
          .map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${c.id})</option>`)
          .join('');
      }
    }
  }

  els.fearlessDraftTitle.textContent = `${gameIdx + 1}게임 / ${f.totalGames}게임 픽 기록`;
  els.btnFearlessNextGame.disabled = gameIdx >= f.totalGames - 1;
  els.btnFearlessNextGame.textContent =
    gameIdx >= f.totalGames - 1 ? '마지막 게임' : `${gameIdx + 2}게임으로 →`;

  // Render Blue & Red 5 slots
  const renderTeamCol = (teamKey) => {
    const isBlue = teamKey === 'blue';
    const names = isBlue ? game.blueNames : game.redNames;
    const slotsHtml = LANES.map((lane, laneIdx) => {
      const champId = game[teamKey][laneIdx];
      const champ = champId ? CHAMPION_MAP[champId] : null;
      const playerName = names?.[laneIdx];
      const isSelected = f.selectedSlot.team === teamKey && f.selectedSlot.laneIdx === laneIdx;
      const isConflict = Boolean(champId && priorExcluded.has(champId));
      const slotLabel = playerName ? `${lane.label} · ${escapeHtml(playerName)}` : `${lane.label}`;

      return `
        <div class="fearless-slot ${isSelected ? 'active' : ''} ${champ ? 'filled' : ''} ${isConflict ? 'conflict' : ''}"
             data-fearless-team="${teamKey}" data-fearless-lane="${laneIdx}">
          <div class="fearless-slot-left">
            ${
              champ
                ? `<img class="fearless-slot-avatar" src="${getChampionIconUrl(champ.id)}" alt="${escapeHtml(champ.name)}" loading="lazy" />`
                : `<div class="fearless-slot-avatar-empty">${lane.short}</div>`
            }
            <div class="fearless-slot-meta">
              <span class="fearless-slot-lane">${slotLabel}</span>
              <span class="fearless-slot-champ ${champ ? '' : 'empty'}">
                ${champ ? escapeHtml(champ.name) : '챔피언 선택 대기...'}
                ${isConflict ? ' (이전 게임 중복)' : ''}
              </span>
            </div>
          </div>
          ${
            champ
              ? `<button type="button" class="fearless-slot-clear" data-clear-slot="1" data-fearless-team="${teamKey}" data-fearless-lane="${laneIdx}" title="픽 비우기">✕</button>`
              : ''
          }
        </div>
      `;
    }).join('');

    return `
      <div class="fearless-team-col ${teamKey}">
        <div class="fearless-team-title">${isBlue ? 'BLUE TEAM' : 'RED TEAM'}</div>
        ${slotsHtml}
      </div>
    `;
  };

  els.fearlessSlotsGrid.innerHTML = renderTeamCol('blue') + renderTeamCol('red');

  // Render prior excluded champions list
  els.fearlessExcludedCount.textContent = priorExcluded.size;
  if (gameIdx === 0) {
    els.fearlessExcludedNote.textContent = '1게임에서는 제외된 챔피언이 없습니다.';
    els.fearlessExcludedList.innerHTML = '';
  } else if (priorExcluded.size === 0) {
    els.fearlessExcludedNote.textContent = `1~${gameIdx}게임에 아직 기록된 픽이 없습니다.`;
    els.fearlessExcludedList.innerHTML = '';
  } else {
    els.fearlessExcludedNote.textContent = `1~${gameIdx}게임에서 등장해 ${gameIdx + 1}게임에서 픽이 불가능한 챔피언입니다.`;
    const entries = [...priorExcluded.entries()];
    els.fearlessExcludedList.innerHTML = entries
      .map(([cid, info]) => {
        const c = CHAMPION_MAP[cid];
        if (!c) return '';
        return `
          <span class="excluded-chip" title="${info.gameNum}게임 (${info.team}) 픽">
            <img src="${getChampionIconUrl(c.id)}" alt="${escapeHtml(c.name)}" loading="lazy" />
            <span>${escapeHtml(c.name)}</span>
            <span class="excluded-chip-game">${info.gameNum}G</span>
          </span>
        `;
      })
      .join('');
  }

  // Filter champion grid
  const rawQuery = f.search.trim().toLowerCase();
  const isChoseongQuery = rawQuery.length > 0 && /^[ㄱ-ㅎ]+$/.test(rawQuery);

  const filtered = CHAMPIONS.filter((c) => {
    if (f.tagFilter !== 'ALL' && !(c.tags || []).includes(f.tagFilter)) return false;
    if (f.hideBanned && priorExcluded.has(c.id)) return false;
    if (!rawQuery) return true;
    if (isChoseongQuery) {
      return extractChoseong(c.name).includes(rawQuery);
    }
    return c.name.toLowerCase().includes(rawQuery) || c.id.toLowerCase().includes(rawQuery);
  });

  if (filtered.length === 0) {
    els.fearlessChampGrid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">조건에 맞는 챔피언이 없습니다.</div>`;
    return;
  }

  els.fearlessChampGrid.innerHTML = filtered
    .map((c) => {
      const priorInfo = priorExcluded.get(c.id);
      const curInfo = currentPicked.get(c.id);
      const isExempt = exemptSet.has(c.id);
      const isBannedPrior = Boolean(priorInfo);
      const isPickedCur = Boolean(curInfo);

      let badgeHtml = '';
      if (isBannedPrior) {
        badgeHtml = `<span class="champ-tile-badge">${priorInfo.gameNum}G제외</span>`;
      } else if (isPickedCur) {
        const laneShort = LANES[curInfo.laneIdx].short;
        badgeHtml = `<span class="champ-tile-badge">${curInfo.team === 'blue' ? 'B' : 'R'}·${laneShort}</span>`;
      } else if (isExempt) {
        badgeHtml = `<span class="champ-tile-badge">면제</span>`;
      }

      return `
        <button type="button"
                class="champ-tile ${isBannedPrior ? 'banned-prior' : ''} ${isPickedCur ? 'picked-current' : ''} ${isExempt ? 'exempt-champ' : ''}"
                data-champ-id="${c.id}"
                ${isBannedPrior ? 'disabled' : ''}
                title="${escapeHtml(c.name)}${isExempt ? ' (하드 피어리스 면제 - 오승민 룰: 매 게임 픽 가능)' : isBannedPrior ? ` (${priorInfo.gameNum}게임 픽으로 제외됨)` : ''}">
          ${badgeHtml}
          <img src="${getChampionIconUrl(c.id)}" alt="${escapeHtml(c.name)}" loading="lazy" />
          <span class="champ-tile-name">${escapeHtml(c.name)}</span>
        </button>
      `;
    })
    .join('');
}

// =========================================================
// Event Listeners
// =========================================================
function bindEvents() {
  // Add player form
  els.addForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const added = addPlayer({
      name: els.inputName.value,
      tier: els.inputTier.value,
      mmr: els.inputMmr.value,
      roles: getSelectedInputRoles(),
    });
    if (!added) return;

    els.inputName.value = '';
    els.inputName.focus();
    resetInputRolesToAll();
    saveState();
    renderPlayerList();
    renderPairPanel();
  });

  els.btnCancelPairing.addEventListener('click', () => {
    state.pairingSourceId = null;
    renderPlayerList();
  });

  // Player list delegation
  els.playerList.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');

    // If currently in pairing mode and user clicked anywhere on another player card (except inputs/selects/remove)
    if (state.pairingSourceId && (!target || target.dataset.action === 'pair-toggle')) {
      const card = e.target.closest('.player-item');
      if (card) {
        const clickedId = card.dataset.id;
        if (clickedId === state.pairingSourceId) {
          state.pairingSourceId = null;
          renderPlayerList();
          return;
        }
        createPair(state.pairingSourceId, clickedId);
        state.pairingSourceId = null;
        saveState();
        renderPlayerList();
        renderPairPanel();
        return;
      }
    }

    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const player = state.players.find((p) => p.id === id);
    if (!player) return;

    if (action === 'remove') {
      state.players = state.players.filter((p) => p.id !== id);
      state.pairs = state.pairs.filter((pr) => pr.a !== id && pr.b !== id);
      if (state.pairingSourceId === id) state.pairingSourceId = null;

      if (state.currentMatch) {
        const stillInMatch = new Set(getActivePlayers().map((p) => p.id));
        const matchIds = [...state.currentMatch.blue, ...state.currentMatch.red].map((p) => p.id);
        if (matchIds.some((mid) => !stillInMatch.has(mid))) {
          state.currentMatch = null;
        }
      }
      saveState();
      renderAll();
    } else if (action === 'toggle-role') {
      const role = target.dataset.role;
      if (player.roles.includes(role)) {
        player.roles = player.roles.filter((r) => r !== role);
      } else {
        player.roles.push(role);
      }
      saveState();
      renderPlayerList();
    } else if (action === 'pair-toggle') {
      if (state.pairingSourceId) return; // handled above
      const existingPartner = getPartnerId(id);
      if (existingPartner) {
        removePairByPlayer(id);
        saveState();
        renderPlayerList();
        renderPairPanel();
        showToast(`${player.name}님의 맞밸 페어를 해제했습니다.`);
      } else {
        state.pairingSourceId = id;
        renderPlayerList();
      }
    }
  });

  els.playerList.addEventListener('change', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const player = state.players.find((p) => p.id === id);
    if (!player) return;

    if (action === 'toggle-active') {
      player.active = target.checked;
      saveState();
      renderPlayerList();
      renderPairPanel();
    } else if (action === 'edit-name') {
      const val = target.value.trim();
      if (val) player.name = val;
      saveState();
      renderPlayerList();
      renderPairPanel();
      renderArena();
    } else if (action === 'edit-tier') {
      player.tier = target.value;
      const t = TIER_MAP[player.tier];
      if (t && player.tier !== 'UNRANKED') {
        player.mmr = t.mmr;
      }
      saveState();
      renderPlayerList();
      if (state.currentMatch) {
        state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
        renderArena();
      }
    } else if (action === 'edit-mmr') {
      const num = parseInt(target.value, 10);
      if (Number.isFinite(num) && num >= 0) {
        player.mmr = num;
        saveState();
        if (state.currentMatch) {
          state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
          renderArena();
        }
      }
    } else if (action === 'fix-team') {
      player.fixTeam = target.value;
      saveState();
      renderPlayerList();
      renderArena();
    } else if (action === 'fix-lane') {
      player.fixLane = target.value;
      saveState();
      renderPlayerList();
      renderArena();
    }
  });

  // Pair builder controls
  els.btnAddPair.addEventListener('click', () => {
    const idA = els.pairSelectA.value;
    const idB = els.pairSelectB.value;
    if (createPair(idA, idB)) {
      saveState();
      renderPlayerList();
      renderPairPanel();
    }
  });

  els.btnClearPairs.addEventListener('click', () => {
    if (state.pairs.length === 0) return;
    state.pairs = [];
    state.pairingSourceId = null;
    saveState();
    renderPlayerList();
    renderPairPanel();
    if (state.currentMatch) {
      state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
      renderArena();
    }
    showToast('모든 맞밸 페어를 해제했습니다.');
  });

  els.pairList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-pair-id]');
    if (!delBtn) return;
    const pid = delBtn.dataset.pairId;
    state.pairs = state.pairs.filter((pr) => pr.id !== pid);
    saveState();
    renderPlayerList();
    renderPairPanel();
    if (state.currentMatch) {
      state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
      renderArena();
    }
  });

  // Settings
  els.balanceModeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.settings.balanceMode = btn.dataset.mode;
    saveState();
    renderSettings();
    renderArena();
  });

  if (els.btnSyncRecordTiers) {
    els.btnSyncRecordTiers.addEventListener('click', () => {
      if (isNoTierMode()) {
        state.settings.balanceMode = 'LANE_MATCH';
      }
      syncPlayersWithRecordTiers();
    });
  }

  els.chkUseRoles.addEventListener('change', () => {
    state.settings.useRoles = els.chkUseRoles.checked;
    saveState();
  });

  if (els.chkUseLaneTiers) {
    els.chkUseLaneTiers.addEventListener('change', () => {
      state.settings.useLaneTiers = els.chkUseLaneTiers.checked;
      if (state.currentMatch) {
        state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
      }
      saveState();
      renderArena();
      showToast(
        state.settings.useLaneTiers
          ? '라인별 티어 분리(예: TOP 1티어 / SUP 3티어)를 활성화했습니다.'
          : '라인별 티어 분리를 끄고 기본 티어로 계산합니다.'
      );
    });
  }

  if (els.btnShareMatchLink) {
    els.btnShareMatchLink.addEventListener('click', copyShareSnapshotLink);
  }

  if (els.btnDiscordMatch) {
    els.btnDiscordMatch.addEventListener('click', async () => {
      const payload = buildArenaDiscordPayload();
      if (!payload) return;
      await sendDiscordWebhook(payload);
    });
  }

  if (els.btnDiscordFearless) {
    els.btnDiscordFearless.addEventListener('click', async () => {
      const payload = buildFearlessDiscordPayload();
      if (!payload) return;
      await sendDiscordWebhook(payload);
    });
  }

  els.chkPairSameLane.addEventListener('change', () => {
    state.settings.pairSameLane = els.chkPairSameLane.checked;
    saveState();
  });

  els.chkPreventRepeat.addEventListener('change', () => {
    state.settings.preventRepeat = els.chkPreventRepeat.checked;
    saveState();
  });

  els.sliderRandomness.addEventListener('input', () => {
    state.settings.randomness = parseInt(els.sliderRandomness.value, 10);
    saveState();
    renderSettings();
  });

  // Roll & Arena buttons
  els.btnRoll.addEventListener('click', () => runRoll({ rerollUnfixedOnly: false }));
  els.btnRerollUnfixed.addEventListener('click', () => runRoll({ rerollUnfixedOnly: true }));

  els.btnSwapSides.addEventListener('click', () => {
    if (!state.currentMatch) return;
    const { blue, red } = state.currentMatch;
    state.currentMatch.blue = red;
    state.currentMatch.red = blue;
    state.players.forEach((p) => {
      if (p.fixTeam === 'BLUE') p.fixTeam = 'RED';
      else if (p.fixTeam === 'RED') p.fixTeam = 'BLUE';
    });
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
    state.selectedSlot = null;
    saveState();
    renderPlayerList();
    renderArena();
    showToast('블루팀과 레드팀 진영을 스왑했습니다.');
  });

  els.btnClearFixes.addEventListener('click', () => {
    state.players.forEach((p) => {
      p.fixTeam = 'NONE';
      p.fixLane = 'NONE';
    });
    saveState();
    renderPlayerList();
    renderArena();
    showToast('모든 Fix(고정) 설정을 해제했습니다.');
  });

  els.btnCopyResult.addEventListener('click', async () => {
    if (!state.currentMatch) return;
    const { blue, red, metrics } = state.currentMatch;
    const mode = state.currentMatch.mode || state.settings.balanceMode;
    const hideTier = isNoTierMode(mode);

    let lines;
    if (hideTier) {
      const header =
        mode === 'PAIR_MATCH'
          ? `[LoL 5v5 내전 대진표] (직접 맞밸 ${metrics.pairsSplit}/${metrics.totalPairs}쌍)`
          : `[LoL 5v5 내전 대진표] (완전 랜덤)`;
      lines = [
        header,
        `BLUE vs RED`,
        '',
        ...LANES.map((lane, i) => {
          const b = blue[i];
          const r = red[i];
          const pairMark = metrics.lanePaired[i] ? ' [맞밸]' : '';
          return `${lane.label} | ${b.name} vs ${r.name}${pairMark}`;
        }),
      ];
    } else {
      lines = [
        `[LoL 5v5 내전 대진표] (밸런스 ${metrics.grade} · 총합차 ${metrics.teamDiff})`,
        `BLUE (${metrics.blueTotal} / 평균 ${metrics.blueAvg}) vs RED (${metrics.redTotal} / 평균 ${metrics.redAvg})`,
        '',
        ...LANES.map((lane, i) => {
          const b = blue[i];
          const r = red[i];
          const bTier = (TIER_MAP[b.tier] || TIER_MAP['UNRANKED']).short;
          const rTier = (TIER_MAP[r.tier] || TIER_MAP['UNRANKED']).short;
          return `${lane.label} | ${b.name}(${bTier}/${b.mmr}) vs ${r.name}(${rTier}/${r.mmr}) [차이 ${metrics.laneDiffs[i]}]`;
        }),
      ];
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('대진표가 클립보드에 복사되었습니다!', 'success');
    } catch (_) {
      showToast('클립보드 복사에 실패했습니다.', 'error');
    }
  });

  // Match board interactions: Pin Fix & Manual Swap
  els.matchBoard.addEventListener('click', (e) => {
    if (!state.currentMatch) return;

    const pinBtn = e.target.closest('[data-action="pin-slot"]');
    if (pinBtn) {
      e.stopPropagation();
      const teamKey = pinBtn.dataset.team;
      const laneIdx = parseInt(pinBtn.dataset.laneIdx, 10);
      const player = state.currentMatch[teamKey][laneIdx];
      const targetFixTeam = teamKey === 'blue' ? 'BLUE' : 'RED';
      const targetFixLane = LANES[laneIdx].id;

      if (player.fixTeam === targetFixTeam && player.fixLane === targetFixLane) {
        player.fixTeam = 'NONE';
        player.fixLane = 'NONE';
        showToast(`${player.name} 고정(Fix)을 해제했습니다.`);
      } else {
        player.fixTeam = targetFixTeam;
        player.fixLane = targetFixLane;
        showToast(`${player.name} → ${teamKey === 'blue' ? '블루' : '레드'} ${LANES[laneIdx].label} 고정(Fix)!`, 'success');
      }
      saveState();
      renderPlayerList();
      renderArena();
      return;
    }

    const card = e.target.closest('.slot-card');
    if (!card) return;
    const teamKey = card.dataset.team;
    const laneIdx = parseInt(card.dataset.laneIdx, 10);

    if (!state.selectedSlot) {
      state.selectedSlot = { team: teamKey, laneIdx };
      renderArena();
      return;
    }

    if (state.selectedSlot.team === teamKey && state.selectedSlot.laneIdx === laneIdx) {
      state.selectedSlot = null;
      renderArena();
      return;
    }

    const first = state.selectedSlot;
    const p1 = state.currentMatch[first.team][first.laneIdx];
    const p2 = state.currentMatch[teamKey][laneIdx];

    state.currentMatch[first.team][first.laneIdx] = p2;
    state.currentMatch[teamKey][laneIdx] = p1;
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
    state.selectedSlot = null;

    renderArena();
    showToast(`${p1.name} ↔ ${p2.name} 자리를 교체했습니다.`);
  });

  // History restore
  els.historyBar.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-history-idx]');
    if (!chip) return;
    const idx = parseInt(chip.dataset.historyIdx, 10);
    const entry = state.history[idx];
    if (!entry) return;

    const byId = Object.fromEntries(state.players.map((p) => [p.id, p]));
    const blue = entry.blue.map((id) => byId[id]).filter(Boolean);
    const red = entry.red.map((id) => byId[id]).filter(Boolean);
    if (blue.length !== 5 || red.length !== 5) {
      showToast('삭제된 참가자가 있어 이전 기록을 복원할 수 없습니다.', 'error');
      return;
    }
    state.historyIdx = idx;
    state.currentMatch = {
      blue,
      red,
      mode: entry.mode || state.settings.balanceMode,
      metrics: computeMatchMetrics(blue, red),
    };
    state.selectedSlot = null;
    renderArena();
  });

  // Modals open/close
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close).classList.add('hidden');
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  els.btnOpenBulk.addEventListener('click', () => {
    document.getElementById('modal-bulk').classList.remove('hidden');
    els.bulkTextarea.focus();
  });

  els.btnApplyBulk.addEventListener('click', () => {
    const lines = els.bulkTextarea.value.split('\n');
    const ops = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Check for "A vs B" / "A <-> B" / "A ↔ B" direct pair syntax
      const pairMatch = trimmed.split(/\s+(?:vs|VS|Vs|<->|↔)\s+|\s*↔\s*/);
      if (pairMatch.length === 2) {
        const left = parseBulkLine(pairMatch[0]);
        const right = parseBulkLine(pairMatch[1]);
        if (left && right) {
          ops.push({ type: 'pair', left, right });
          continue;
        }
      }

      const single = parseBulkLine(trimmed);
      if (single) ops.push({ type: 'single', player: single });
    }

    if (ops.length === 0) {
      showToast('인식된 참가자가 없습니다. 형식을 확인해주세요.', 'error');
      return;
    }

    if (els.chkBulkReplace.checked) {
      state.players = [];
      state.pairs = [];
      state.currentMatch = null;
      state.pairingSourceId = null;
    }

    let addedCount = 0;
    let pairedCount = 0;
    for (const op of ops) {
      if (op.type === 'pair') {
        const pA = addPlayer(op.left);
        const pB = addPlayer(op.right);
        if (pA && pB) {
          addedCount += 2;
          if (createPair(pA.id, pB.id, { silent: true })) pairedCount++;
        }
      } else {
        if (addPlayer(op.player)) addedCount++;
      }
    }

    saveState();
    renderAll();
    document.getElementById('modal-bulk').classList.add('hidden');
    els.bulkTextarea.value = '';
    showToast(
      pairedCount > 0
        ? `${addedCount}명 추가 및 맞밸 ${pairedCount}쌍 자동 묶기 완료!`
        : `${addedCount}명의 참가자를 추가했습니다.`,
      'success'
    );
  });

  // Roster Modal
  let editingRosterId = null;

  if (els.rosterInputTier && els.rosterInputMmr) {
    els.rosterInputTier.addEventListener('change', () => {
      const t = TIER_MAP[els.rosterInputTier.value];
      if (t) els.rosterInputMmr.value = t.mmr;
    });
  }

  if (els.rosterAddForm) {
    els.rosterAddForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const cleanName = (els.rosterInputName?.value || '').trim();
      if (!cleanName) {
        showToast('이름 또는 소환사명을 입력해주세요.', 'error');
        return;
      }
      const riotIdVal = (els.rosterInputRiot?.value || '').trim();
      const pubgNameVal = (els.rosterInputPubg?.value || '').trim();
      const tierId = els.rosterInputTier?.value || 'TIER_2';
      const tierObj = TIER_MAP[tierId] || TIER_MAP['TIER_2'];
      const parsedMmr = parseInt(els.rosterInputMmr?.value, 10);
      const finalMmr = Number.isFinite(parsedMmr) && parsedMmr >= 0 ? parsedMmr : tierObj.mmr;
      const sigId = els.rosterInputSig?.value || '';
      const exempt = Boolean(els.rosterInputExempt?.checked);

      let target =
        (editingRosterId && state.roster.find((r) => r.id === editingRosterId)) ||
        getRosterMemberByName(cleanName);

      if (target) {
        const preservedAliases = Array.isArray(target.aliases) ? [...target.aliases] : [];
        const prevName = target.name.trim();
        if (prevName && normalizeNameKey(prevName) !== normalizeNameKey(cleanName)) {
          preservedAliases.push(prevName);
        }
        const prevGameName = String(target.riotId || '').split('#')[0].trim();
        const nextGameName = riotIdVal.split('#')[0].trim();
        if (prevGameName && normalizeNameKey(prevGameName) !== normalizeNameKey(nextGameName)) {
          preservedAliases.push(prevGameName);
        }
        const prevPubg = String(target.pubgName || '').trim();
        if (prevPubg && normalizeNameKey(prevPubg) !== normalizeNameKey(pubgNameVal)) {
          preservedAliases.push(prevPubg);
        }
        target.name = cleanName;
        target.realName = cleanName;
        target.riotId = riotIdVal;
        if (pubgNameVal) {
          if (normalizeNameKey(prevPubg) !== normalizeNameKey(pubgNameVal)) {
            target.pubgUserId = '';
          }
          target.pubgName = pubgNameVal;
        } else {
          delete target.pubgName;
          delete target.pubgUserId;
        }
        target.aliases = parseAliasesList(preservedAliases);
        target.tier = tierObj.id;
        target.mmr = finalMmr;
        target.signatureChampId = sigId;
        target.fearlessExempt = exempt;
        showToast(`${cleanName} 멤버 정보를 업데이트했습니다.`, 'success');
      } else {
        state.roster.push({
          id: uid('r_'),
          name: cleanName,
          realName: cleanName,
          riotId: riotIdVal,
          ...(pubgNameVal ? { pubgName: pubgNameVal } : {}),
          aliases: [],
          tier: tierObj.id,
          mmr: finalMmr,
          roles: [],
          laneTiers: {},
          signatureChampId: sigId,
          fearlessExempt: exempt,
        });
        showToast(`${cleanName} 멤버를 멤버 풀에 추가했습니다.`, 'success');
      }

      // Sync active lobby player if present (including previous nickname/alias)
      const cleanKey = normalizeNameKey(cleanName);
      const targetKeys = new Set(target ? getRosterIdentityKeys(target) : [cleanKey]);
      state.players.forEach((p) => {
        if (targetKeys.has(normalizeNameKey(p.name))) {
          p.name = cleanName;
          p.tier = tierObj.id;
          p.mmr = finalMmr;
        }
      });

      editingRosterId = null;
      if (els.rosterInputName) els.rosterInputName.value = '';
      if (els.rosterInputRiot) els.rosterInputRiot.value = '';
      if (els.rosterInputPubg) els.rosterInputPubg.value = '';
      if (els.rosterInputMmr) els.rosterInputMmr.value = TIER_MAP[els.rosterInputTier?.value || 'TIER_2']?.mmr || 1300;
      if (els.rosterInputSig) els.rosterInputSig.value = '';
      if (els.rosterInputExempt) els.rosterInputExempt.checked = true;
      saveState();
      renderAll();
      renderRosterModal();
    });
  }

  els.btnSaveToRoster.addEventListener('click', () => {
    if (state.players.length === 0) {
      showToast('저장할 참가자가 없습니다.', 'error');
      return;
    }
    let added = 0;
    let updated = 0;
    state.players.forEach((p) => {
      const existing = getRosterMemberByName(p.name);
      if (existing) {
        existing.tier = p.tier;
        existing.mmr = p.mmr;
        existing.roles = [...p.roles];
        if (p.laneTiers) existing.laneTiers = { ...p.laneTiers };
        updated++;
      } else {
        state.roster.push({
          id: uid('r_'),
          name: p.name.trim(),
          realName: p.name.trim(),
          riotId: '',
          aliases: [],
          tier: p.tier,
          mmr: p.mmr,
          roles: [...p.roles],
          laneTiers: p.laneTiers ? { ...p.laneTiers } : {},
          signatureChampId: '',
          fearlessExempt: true,
        });
        added++;
      }
    });
    saveState();
    renderRosterBadge();
    showToast(`멤버 풀 저장 완료! (신규 ${added}명, 업데이트 ${updated}명)`, 'success');
  });

  els.btnOpenRoster.addEventListener('click', () => {
    editingRosterId = null;
    renderRosterModal();
    document.getElementById('modal-roster').classList.remove('hidden');
  });

  els.rosterList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-roster-action]');
    if (!btn) return;
    const action = btn.dataset.rosterAction;
    const id = btn.dataset.id;
    const member = state.roster.find((r) => r.id === id);
    if (!member) return;

    if (action === 'edit') {
      editingRosterId = member.id;
      if (els.rosterInputName) els.rosterInputName.value = member.name;
      if (els.rosterInputRiot) els.rosterInputRiot.value = member.riotId || '';
      if (els.rosterInputPubg) els.rosterInputPubg.value = member.pubgName || '';
      if (els.rosterInputTier) els.rosterInputTier.value = member.tier || 'TIER_2';
      if (els.rosterInputMmr) els.rosterInputMmr.value = Number.isFinite(Number(member.mmr)) ? member.mmr : (TIER_MAP[member.tier]?.mmr || 1300);
      if (els.rosterInputSig) els.rosterInputSig.value = member.signatureChampId || '';
      if (els.rosterInputExempt) els.rosterInputExempt.checked = member.fearlessExempt !== false;
      els.rosterInputName?.focus();
      return;
    }

    if (action === 'delete') {
      state.roster = state.roster.filter((r) => r.id !== id);
      if (editingRosterId === id) editingRosterId = null;
      saveState();
      renderAll();
      renderRosterModal();
    } else if (action === 'toggle') {
      const memberKeys = new Set(getRosterIdentityKeys(member));
      const existingIdx = state.players.findIndex((p) => memberKeys.has(normalizeNameKey(p.name)));
      if (existingIdx !== -1) {
        const removed = state.players[existingIdx];
        state.players.splice(existingIdx, 1);
        state.pairs = state.pairs.filter((pr) => pr.a !== removed.id && pr.b !== removed.id);
      } else {
        addPlayer({
          name: member.name,
          tier: member.tier,
          mmr: member.mmr,
          roles: [...(member.roles || [])],
          laneTiers: member.laneTiers ? { ...member.laneTiers } : {},
        });
      }
      saveState();
      renderAll();
      renderRosterModal();
    }
  });

  els.btnRosterClear.addEventListener('click', () => {
    editingRosterId = null;
    state.roster = [];
    saveState();
    renderAll();
    renderRosterModal();
    showToast('멤버 풀을 비웠습니다.');
  });

  // Cloud Sync, Share Link & Discord Webhook Modal
  if (els.btnOpenSync) {
    els.btnOpenSync.addEventListener('click', () => {
      renderSyncModal();
      document.getElementById('modal-sync').classList.remove('hidden');
    });
  }

  if (els.syncProviderGroup) {
    els.syncProviderGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-provider]');
      if (!btn) return;
      state.cloud.provider = btn.dataset.provider;
      if (state.cloud.provider === 'none') {
        state.cloud.status = 'local';
        if (cloudPullTimer) {
          clearInterval(cloudPullTimer);
          cloudPullTimer = null;
        }
      }
      saveState({ skipCloud: true });
      renderSyncModal();
    });
  }

  if (els.btnSyncConnect) {
    els.btnSyncConnect.addEventListener('click', async () => {
      state.cloud.url = (els.syncInputUrl?.value || '').trim().replace(/\/+$/, '');
      state.cloud.key = (els.syncInputKey?.value || '').trim();
      state.cloud.roomId = (els.syncInputRoom?.value || 'main').trim() || 'main';
      if (state.cloud.provider === 'none') {
        showToast('먼저 Firebase RTDB 또는 Supabase를 선택해주세요.', 'error');
        return;
      }
      if (!state.cloud.url) {
        showToast('Database / Project URL을 입력해주세요.', 'error');
        return;
      }
      if (state.cloud.provider === 'supabase' && !state.cloud.key) {
        showToast('Supabase Anon Public Key를 입력해주세요.', 'error');
        return;
      }
      saveState({ skipCloud: true });
      const ok = await pullFromCloud({ silent: false, pushIfEmpty: true });
      if (ok) startCloudAutoSync();
      renderSyncModal();
    });
  }

  if (els.btnSyncPull) {
    els.btnSyncPull.addEventListener('click', async () => {
      await pullFromCloud({ silent: false, pushIfEmpty: false });
      renderSyncModal();
    });
  }

  if (els.btnSyncPush) {
    els.btnSyncPush.addEventListener('click', async () => {
      state.cloud.url = (els.syncInputUrl?.value || state.cloud.url || '').trim().replace(/\/+$/, '');
      state.cloud.key = (els.syncInputKey?.value || state.cloud.key || '').trim();
      state.cloud.roomId = (els.syncInputRoom?.value || state.cloud.roomId || 'main').trim() || 'main';
      const ok = await pushToCloud({ silent: false });
      if (ok) renderSyncModal();
    });
  }

  if (els.btnCopyShareSnapshot) {
    els.btnCopyShareSnapshot.addEventListener('click', copyShareSnapshotLink);
  }

  if (els.btnCopyDbInvite) {
    els.btnCopyDbInvite.addEventListener('click', copyDbInviteLink);
  }

  if (els.btnSaveDiscord) {
    els.btnSaveDiscord.addEventListener('click', () => {
      const hook = (els.inputDiscordWebhook?.value || '').trim();
      if (hook && !/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//i.test(hook)) {
        showToast('올바른 Discord 웹훅 URL 형식이 아닙니다.', 'error');
        return;
      }
      state.cloud.discordWebhook = hook;
      saveState({ skipCloud: true });
      renderSyncModal();
      showToast(hook ? 'Discord 웹훅 URL을 저장했습니다.' : 'Discord 웹훅 연결을 해제했습니다.', 'success');
    });
  }

  if (els.btnTestDiscord) {
    els.btnTestDiscord.addEventListener('click', async () => {
      const hook = (els.inputDiscordWebhook?.value || state.cloud.discordWebhook || '').trim();
      if (hook) state.cloud.discordWebhook = hook;
      await sendDiscordWebhook({
        embeds: [
          {
            title: '내전 팀 밸런서 Discord 웹훅 연결 완료',
            description: '이제 5v5 대진표, 하드 피어리스 제외 목록, 경기 MVP 결과를 바로 전송할 수 있습니다.',
            color: 2447295,
          },
        ],
      });
      renderSyncModal();
    });
  }

  // Top-level Window Switcher (Team Balancer vs Match Records)
  if (els.mainViewTabs) {
    els.mainViewTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-main-view]');
      if (!btn) return;
      state.mainView = btn.dataset.mainView === 'records' ? 'records' : 'team';
      saveState();
      renderRightTabs();
      if (state.mainView === 'records') {
        renderRecords();
      }
    });
  }

  if (els.btnBackToTeam) {
    els.btnBackToTeam.addEventListener('click', () => {
      state.mainView = 'team';
      saveState();
      renderRightTabs();
    });
  }

  // Right Panel Tabs & Hard Fearless Events
  if (els.rightTabs) {
    els.rightTabs.addEventListener('click', (e) => {
      const tabBtn = e.target.closest('[data-tab]');
      if (!tabBtn) return;
      state.fearless.activeTab = tabBtn.dataset.tab === 'fearless' ? 'fearless' : 'arena';
      saveState();
      renderRightTabs();
    });
  }

  if (els.btnSendToFearless) {
    els.btnSendToFearless.addEventListener('click', () => {
      syncArenaNamesToCurrentFearlessGame({ switchTab: true });
    });
  }

  if (els.btnFearlessSyncNames) {
    els.btnFearlessSyncNames.addEventListener('click', () => {
      syncArenaNamesToCurrentFearlessGame({ switchTab: false });
    });
  }

  if (els.fearlessBoGroup) {
    els.fearlessBoGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-games]');
      if (!btn) return;
      setFearlessTotalGames(btn.dataset.games);
      showToast(`하드 피어리스 총 게임 수를 ${state.fearless.totalGames}게임으로 설정했습니다.`);
    });
  }

  if (els.fearlessCustomCount) {
    els.fearlessCustomCount.addEventListener('change', () => {
      setFearlessTotalGames(els.fearlessCustomCount.value);
    });
  }

  if (els.fearlessExemptPill) {
    els.fearlessExemptPill.addEventListener('click', () => {
      state.fearless.exemptEditorOpen = !state.fearless.exemptEditorOpen;
      renderFearless();
    });
  }
  if (els.btnFearlessExemptClose) {
    els.btnFearlessExemptClose.addEventListener('click', () => {
      state.fearless.exemptEditorOpen = false;
      renderFearless();
    });
  }
  if (els.fearlessExemptChips) {
    els.fearlessExemptChips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-exempt]');
      if (!btn) return;
      const cid = btn.dataset.removeExempt;
      state.fearless.exemptChamps = (state.fearless.exemptChamps || []).filter((id) => id !== cid);
      saveState();
      renderRightTabs();
      renderFearless();
    });
  }
  if (els.btnFearlessExemptAdd) {
    els.btnFearlessExemptAdd.addEventListener('click', () => {
      const cid = els.fearlessExemptSelect?.value;
      if (!cid || !CHAMPION_MAP[cid]) return;
      if (!Array.isArray(state.fearless.exemptChamps)) {
        state.fearless.exemptChamps = [...DEFAULT_FEARLESS_EXEMPT_CHAMPS];
      }
      if (!state.fearless.exemptChamps.includes(cid)) {
        state.fearless.exemptChamps.push(cid);
        saveState();
        renderRightTabs();
        renderFearless();
        showToast(`${CHAMPION_MAP[cid].name}을(를) 피어리스 면제 챔피언으로 추가했습니다.`, 'success');
      }
    });
  }
  if (els.btnFearlessExemptReset) {
    els.btnFearlessExemptReset.addEventListener('click', () => {
      state.fearless.exemptChamps = [...DEFAULT_FEARLESS_EXEMPT_CHAMPS];
      saveState();
      renderRightTabs();
      renderFearless();
      showToast('피어리스 면제 챔피언을 기본값(노틸러스)으로 되돌렸습니다.');
    });
  }

  if (els.fearlessGameTabs) {
    els.fearlessGameTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-game-idx]');
      if (!tab) return;
      state.fearless.currentGameIdx = parseInt(tab.dataset.gameIdx, 10) || 0;
      state.fearless.selectedSlot = { team: 'blue', laneIdx: 0 };
      saveState();
      renderRightTabs();
      renderFearless();
    });
  }

  if (els.btnFearlessClearGame) {
    els.btnFearlessClearGame.addEventListener('click', () => {
      const g = state.fearless.games[state.fearless.currentGameIdx];
      g.blue = [null, null, null, null, null];
      g.red = [null, null, null, null, null];
      state.fearless.selectedSlot = { team: 'blue', laneIdx: 0 };
      saveState();
      renderRightTabs();
      renderFearless();
      showToast(`${state.fearless.currentGameIdx + 1}게임 픽을 모두 비웠습니다.`);
    });
  }

  if (els.btnFearlessNextGame) {
    els.btnFearlessNextGame.addEventListener('click', () => {
      if (state.fearless.currentGameIdx < state.fearless.totalGames - 1) {
        state.fearless.currentGameIdx++;
        state.fearless.selectedSlot = { team: 'blue', laneIdx: 0 };
        saveState();
        renderRightTabs();
        renderFearless();
      }
    });
  }

  if (els.btnFearlessCopy) {
    els.btnFearlessCopy.addEventListener('click', async () => {
      const gameIdx = state.fearless.currentGameIdx;
      const priorExcluded = getPriorExcludedMap(gameIdx);
      const lines = [
        `[하드 피어리스 ${gameIdx + 1}/${state.fearless.totalGames}게임 기준]`,
      ];

      if (priorExcluded.size === 0) {
        lines.push('픽 제외 챔피언: 없음');
      } else {
        const grouped = new Map();
        for (const [cid, info] of priorExcluded.entries()) {
          const c = CHAMPION_MAP[cid];
          if (!c) continue;
          if (!grouped.has(info.gameNum)) grouped.set(info.gameNum, []);
          grouped.get(info.gameNum).push(c.name);
        }
        lines.push(`픽 제외 챔피언 (${priorExcluded.size}명):`);
        for (const [gNum, names] of grouped.entries()) {
          lines.push(`- ${gNum}게임: ${names.join(', ')}`);
        }
      }

      const cur = state.fearless.games[gameIdx];
      const bPicks = cur.blue.map((cid, i) => `${LANES[i].short}:${cid ? CHAMPION_MAP[cid]?.name : '-'}`).join(' / ');
      const rPicks = cur.red.map((cid, i) => `${LANES[i].short}:${cid ? CHAMPION_MAP[cid]?.name : '-'}`).join(' / ');
      lines.push('', `BLUE: ${bPicks}`, `RED: ${rPicks}`);

      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        showToast('피어리스 제외 챔피언 목록이 복사되었습니다!', 'success');
      } catch (_) {
        showToast('클립보드 복사에 실패했습니다.', 'error');
      }
    });
  }

  if (els.fearlessSlotsGrid) {
    els.fearlessSlotsGrid.addEventListener('click', (e) => {
      const clearBtn = e.target.closest('[data-clear-slot]');
      if (clearBtn) {
        e.stopPropagation();
        const team = clearBtn.dataset.fearlessTeam;
        const laneIdx = parseInt(clearBtn.dataset.fearlessLane, 10);
        state.fearless.games[state.fearless.currentGameIdx][team][laneIdx] = null;
        state.fearless.selectedSlot = { team, laneIdx };
        saveState();
        renderRightTabs();
        renderFearless();
        return;
      }

      const slot = e.target.closest('[data-fearless-team]');
      if (!slot) return;
      const team = slot.dataset.fearlessTeam;
      const laneIdx = parseInt(slot.dataset.fearlessLane, 10);
      state.fearless.selectedSlot = { team, laneIdx };
      renderFearless();
    });
  }

  if (els.fearlessSearch) {
    els.fearlessSearch.addEventListener('input', () => {
      state.fearless.search = els.fearlessSearch.value;
      renderFearless();
    });
  }

  if (els.btnFearlessSearchClear) {
    els.btnFearlessSearchClear.addEventListener('click', () => {
      state.fearless.search = '';
      if (els.fearlessSearch) {
        els.fearlessSearch.value = '';
        els.fearlessSearch.focus();
      }
      renderFearless();
    });
  }

  if (els.fearlessTagFilters) {
    els.fearlessTagFilters.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-tag]');
      if (!chip) return;
      state.fearless.tagFilter = chip.dataset.tag;
      saveState();
      renderFearless();
    });
  }

  if (els.chkFearlessHideBanned) {
    els.chkFearlessHideBanned.addEventListener('change', () => {
      state.fearless.hideBanned = els.chkFearlessHideBanned.checked;
      saveState();
      renderFearless();
    });
  }

  if (els.fearlessChampGrid) {
    els.fearlessChampGrid.addEventListener('click', (e) => {
      const tile = e.target.closest('[data-champ-id]');
      if (!tile || tile.disabled) return;
      const champId = tile.dataset.champId;
      const champ = CHAMPION_MAP[champId];
      if (!champ) return;

      const f = state.fearless;
      const gameIdx = f.currentGameIdx;
      const game = f.games[gameIdx];
      const priorExcluded = getPriorExcludedMap(gameIdx);

      if (priorExcluded.has(champId)) {
        const info = priorExcluded.get(champId);
        showToast(`${champ.name}은(는) ${info.gameNum}게임에 이미 픽되어 제외되었습니다.`, 'error');
        return;
      }

      // Prevent duplicate pick within the same game (move from previous slot if re-picked)
      for (let i = 0; i < 5; i++) {
        if (game.blue[i] === champId) game.blue[i] = null;
        if (game.red[i] === champId) game.red[i] = null;
      }

      const { team, laneIdx } = f.selectedSlot;
      game[team][laneIdx] = champId;

      // Auto-advance to next empty slot
      f.selectedSlot = findNextEmptyFearlessSlot(game, team, laneIdx);

      // Clear search input after quick pick for fast drafting
      if (f.search) {
        f.search = '';
        if (els.fearlessSearch) els.fearlessSearch.value = '';
      }

      saveState();
      renderRightTabs();
      renderFearless();
    });
  }

  bindRecordsEvents();
}

// =========================================================
// Match Records & Game Analytics Engine
// =========================================================
function formatKdaRatio(kills, deaths, assists) {
  if (deaths === 0) return kills + assists > 0 ? 'Perfect' : '0.00';
  return ((kills + assists) / deaths).toFixed(2);
}

function getNumericKdaRatio(kills, deaths, assists) {
  if (deaths === 0) return (kills + assists) * 1.5 + 1;
  return (kills + assists) / deaths;
}

function analyzeSingleMatch(rec) {
  const durationMinFloat = rec.durationSec
    ? Math.max(1, rec.durationSec / 60)
    : rec.durationMin
    ? Math.max(1, rec.durationMin)
    : null;

  const sumTeamStats = (side) => {
    let kills = 0;
    let deaths = 0;
    let assists = 0;
    let damage = 0;
    let gold = 0;
    let cs = 0;
    let vision = 0;
    let controlWards = 0;
    let wardsPlaced = 0;
    let wardsKilled = 0;
    let dmgTaken = 0;
    let ccTime = 0;
    let hasKda = false;
    let hasDamage = false;
    let hasGold = false;
    let hasVision = false;
    for (const p of side) {
      if (p.kills !== null || p.deaths !== null || p.assists !== null) hasKda = true;
      if (p.damage !== null) hasDamage = true;
      if (p.gold !== null) hasGold = true;
      if (p.vision !== null) hasVision = true;
      kills += p.kills || 0;
      deaths += p.deaths || 0;
      assists += p.assists || 0;
      damage += p.damage || 0;
      gold += p.gold || 0;
      cs += p.cs || 0;
      vision += p.vision || 0;
      controlWards += p.controlWards || 0;
      wardsPlaced += p.wardsPlaced || 0;
      wardsKilled += p.wardsKilled || 0;
      dmgTaken += p.dmgTaken || 0;
      ccTime += p.ccTime || 0;
    }
    return {
      kills,
      deaths,
      assists,
      damage,
      gold,
      cs,
      vision,
      controlWards,
      wardsPlaced,
      wardsKilled,
      dmgTaken,
      ccTime,
      hasKda,
      hasDamage,
      hasGold,
      hasVision,
    };
  };

  const blueStats = sumTeamStats(rec.blue);
  const redStats = sumTeamStats(rec.red);

  // Per-player enriched metrics + OP.GG/LOL.PS-style match score (0~10) + lane opponent diff
  const scorePlayer = (p, teamTotals, isWinner) => {
    if (!p.name) return -1;
    const hasStats = p.kills !== null || p.deaths !== null || p.assists !== null || p.damage !== null;
    if (!hasStats) return -1;
    const k = p.kills || 0;
    const d = p.deaths || 0;
    const a = p.assists || 0;
    const dmg = p.damage || 0;
    const kp = teamTotals.kills > 0 ? ((k + a) / teamTotals.kills) * 100 : 0;
    const dmgShare = teamTotals.damage > 0 ? (dmg / teamTotals.damage) * 100 : 0;
    const goldShare = teamTotals.gold > 0 && p.gold !== null ? (p.gold / teamTotals.gold) * 100 : 0;
    const visionBonus = p.vision !== null ? Math.min(8, p.vision * 0.14) + (p.controlWards || 0) * 0.45 : 0;
    const ccBonus = p.ccTime !== null ? Math.min(5, p.ccTime * 0.1) : 0;
    const fbBonus = p.firstBloodKill ? 2.5 : p.firstBloodAssist ? 1.2 : 0;
    const kdaScore = Math.min(12, getNumericKdaRatio(k, d, a)) * 5.2;
    const kpScore = kp * 0.42;
    const dmgScore = dmgShare * 0.85;
    const goldEffBonus = goldShare > 0 && dmgShare > 0 ? Math.max(-3, Math.min(6, (dmgShare - goldShare) * 0.45)) : 0;
    return (
      kdaScore +
      kpScore +
      dmgScore +
      visionBonus +
      ccBonus +
      fbBonus +
      goldEffBonus +
      (k * 1.1 + a * 0.65 - d * 1.05) +
      (isWinner ? 5 : 0)
    );
  };

  let mvp = null;
  let ace = null;
  let topDmg = null;
  let topGold = null;
  let topVision = null;
  let topCc = null;
  let firstBloodPlayer = null;
  let bestWinScore = -1;
  let bestLoseScore = -1;
  let bestDmgVal = -1;
  let bestGoldVal = -1;
  let bestVisionVal = -1;
  let bestCcVal = -1;

  const playerMetrics = { blue: [], red: [] };

  for (const teamKey of ['blue', 'red']) {
    const oppKey = teamKey === 'blue' ? 'red' : 'blue';
    const isBlue = teamKey === 'blue';
    const isWinner = (isBlue && rec.winner === 'BLUE') || (!isBlue && rec.winner === 'RED');
    const totals = isBlue ? blueStats : redStats;

    rec[teamKey].forEach((p, laneIdx) => {
      const opp = rec[oppKey]?.[laneIdx] || null;
      const k = p.kills || 0;
      const d = p.deaths || 0;
      const a = p.assists || 0;
      const kp = totals.kills > 0 && (p.kills !== null || p.assists !== null) ? Math.round(((k + a) / totals.kills) * 100) : null;
      const dmgShare = totals.damage > 0 && p.damage !== null ? Number(((p.damage / totals.damage) * 100).toFixed(1)) : null;
      const goldShare = totals.gold > 0 && p.gold !== null ? Number(((p.gold / totals.gold) * 100).toFixed(1)) : null;
      const dpm = durationMinFloat && p.damage !== null ? Math.round(p.damage / durationMinFloat) : null;
      const gpm = durationMinFloat && p.gold !== null ? Math.round(p.gold / durationMinFloat) : null;
      const cspm = durationMinFloat && p.cs !== null ? Number((p.cs / durationMinFloat).toFixed(1)) : null;
      const dmgPerGold = p.gold && p.gold > 0 && p.damage !== null ? Number((p.damage / p.gold).toFixed(2)) : null;
      const goldDiff = p.gold !== null && opp?.gold !== null && opp?.gold !== undefined ? p.gold - opp.gold : null;
      const dmgDiff = p.damage !== null && opp?.damage !== null && opp?.damage !== undefined ? p.damage - opp.damage : null;
      const csDiff = p.cs !== null && opp?.cs !== null && opp?.cs !== undefined ? p.cs - opp.cs : null;

      const rawScore = scorePlayer(p, totals, isWinner);
      // Map raw score onto realistic OP.GG-style 1.5 ~ 10.0 rating (10.0 only for extreme carry games)
      const opScore = rawScore >= 0 ? Number(Math.max(1.5, Math.min(10, 1.4 + rawScore / 14.5)).toFixed(1)) : null;

      const badges = [];
      if (p.firstBloodKill) {
        badges.push({ label: '퍼블', cls: 'fb' });
        firstBloodPlayer = { team: teamKey, laneIdx, name: p.name, type: 'kill' };
      } else if (p.firstBloodAssist) {
        badges.push({ label: '퍼블 어시', cls: 'fb' });
        if (!firstBloodPlayer) firstBloodPlayer = { team: teamKey, laneIdx, name: p.name, type: 'assist' };
      }
      if ((p.pentaKills || 0) > 0) badges.push({ label: '펜타킬', cls: 'multi' });
      else if ((p.quadraKills || 0) > 0) badges.push({ label: '쿼드라킬', cls: 'multi' });
      else if ((p.tripleKills || 0) > 0) badges.push({ label: '트리플킬', cls: 'multi' });
      else if ((p.doubleKills || 0) > 0) badges.push({ label: '더블킬', cls: 'multi' });

      playerMetrics[teamKey][laneIdx] = {
        kp,
        dmgShare,
        goldShare,
        dpm,
        gpm,
        cspm,
        dmgPerGold,
        goldDiff,
        dmgDiff,
        csDiff,
        rawScore,
        opScore,
        badges,
      };

      if (!p.name) return;
      if (p.damage !== null && p.damage > bestDmgVal) {
        bestDmgVal = p.damage;
        topDmg = { team: teamKey, laneIdx, name: p.name, damage: p.damage };
      }
      if (p.gold !== null && p.gold > bestGoldVal) {
        bestGoldVal = p.gold;
        topGold = { team: teamKey, laneIdx, name: p.name, gold: p.gold };
      }
      if (p.vision !== null && p.vision > bestVisionVal) {
        bestVisionVal = p.vision;
        topVision = { team: teamKey, laneIdx, name: p.name, vision: p.vision, controlWards: p.controlWards || 0 };
      }
      if (p.ccTime !== null && p.ccTime > bestCcVal) {
        bestCcVal = p.ccTime;
        topCc = { team: teamKey, laneIdx, name: p.name, ccTime: p.ccTime };
      }
      if (rawScore < 0) return;
      if (isWinner && rawScore > bestWinScore) {
        bestWinScore = rawScore;
        mvp = { team: teamKey, laneIdx, name: p.name, score: rawScore, opScore };
      } else if (!isWinner && rawScore > bestLoseScore) {
        bestLoseScore = rawScore;
        ace = { team: teamKey, laneIdx, name: p.name, score: rawScore, opScore };
      }
    });
  }

  // Assign rank (1~10) & highlight tags (딜1위, 시야킹, 방패 등)
  const rankedList = [];
  for (const teamKey of ['blue', 'red']) {
    playerMetrics[teamKey].forEach((m, laneIdx) => {
      if (m.rawScore >= 0) rankedList.push({ team: teamKey, laneIdx, rawScore: m.rawScore });
    });
  }
  rankedList.sort((a, b) => b.rawScore - a.rawScore);
  rankedList.forEach((item, rIdx) => {
    playerMetrics[item.team][item.laneIdx].rank = rIdx + 1;
  });

  if (topDmg) playerMetrics[topDmg.team][topDmg.laneIdx].badges.push({ label: '딜1위', cls: 'dmg' });
  if (topVision && topVision.vision > 0) playerMetrics[topVision.team][topVision.laneIdx].badges.push({ label: '시야왕', cls: 'vis' });
  if (topGold && topGold.gold > 0) playerMetrics[topGold.team][topGold.laneIdx].badges.push({ label: '골드왕', cls: 'gold' });

  return {
    durationMinFloat,
    blueStats,
    redStats,
    playerMetrics,
    mvp,
    ace,
    topDmg,
    topGold,
    topVision,
    topCc,
    firstBloodPlayer,
  };
}

function buildAnalyticsSummary() {
  const playerMap = new Map();
  const champMap = new Map();
  const allyMap = new Map();   // "A||B" (sorted) -> { a, b, games, wins }
  const vsMap = new Map();     // "A||B" (sorted) -> { a, b, games, aWins, bWins, sameLaneGames, aSameLaneWins }

  const ensurePlayer = (name) => {
    if (!playerMap.has(name)) {
      playerMap.set(name, {
        name,
        games: 0,
        wins: 0,
        losses: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kdaGames: 0,
        damage: 0,
        dmgGames: 0,
        gold: 0,
        goldGames: 0,
        cs: 0,
        csGames: 0,
        vision: 0,
        visionGames: 0,
        controlWards: 0,
        controlWardGames: 0,
        ccTime: 0,
        ccGames: 0,
        opScoreSum: 0,
        opScoreGames: 0,
        kpSum: 0,
        kpGames: 0,
        dmgShareSum: 0,
        dmgShareGames: 0,
        mvpCount: 0,
        aceCount: 0,
        blueGames: 0,
        blueWins: 0,
        redGames: 0,
        redWins: 0,
        lanes: LANES.map((l) => ({ laneId: l.id, games: 0, wins: 0 })),
        champions: new Map(),
        results: [], // chronological boolean wins
      });
    }
    return playerMap.get(name);
  };

  const ensureChamp = (champId) => {
    if (!champMap.has(champId)) {
      champMap.set(champId, {
        champId,
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kdaGames: 0,
        damage: 0,
        dmgGames: 0,
      });
    }
    return champMap.get(champId);
  };

  // Sort oldest -> newest for streak computation
  const sortedChrono = [...state.records].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.createdAt || 0) - (b.createdAt || 0);
  });

  let blueTotalWins = 0;
  let durationSum = 0;
  let durationCount = 0;

  for (const rec of sortedChrono) {
    const analysis = analyzeSingleMatch(rec);
    if (rec.winner === 'BLUE') blueTotalWins++;
    if (rec.durationMin) {
      durationSum += rec.durationMin;
      durationCount++;
    }

    const processSide = (sideKey, isWinner, teamTotals) => {
      const teamArr = rec[sideKey];
      teamArr.forEach((entry, laneIdx) => {
        const name = resolveCanonicalPlayerName(entry.name);
        if (!name) return;
        const ps = ensurePlayer(name);
        ps.games++;
        if (isWinner) ps.wins++;
        else ps.losses++;
        ps.results.push(isWinner);

        if (sideKey === 'blue') {
          ps.blueGames++;
          if (isWinner) ps.blueWins++;
        } else {
          ps.redGames++;
          if (isWinner) ps.redWins++;
        }

        ps.lanes[laneIdx].games++;
        if (isWinner) ps.lanes[laneIdx].wins++;

        const hasKda = entry.kills !== null || entry.deaths !== null || entry.assists !== null;
        if (hasKda) {
          const k = entry.kills || 0;
          const d = entry.deaths || 0;
          const a = entry.assists || 0;
          ps.kills += k;
          ps.deaths += d;
          ps.assists += a;
          ps.kdaGames++;
          if (teamTotals.kills > 0) {
            ps.kpSum += ((k + a) / teamTotals.kills) * 100;
            ps.kpGames++;
          }
        }
        if (entry.damage !== null) {
          ps.damage += entry.damage;
          ps.dmgGames++;
          if (teamTotals.damage > 0) {
            ps.dmgShareSum += (entry.damage / teamTotals.damage) * 100;
            ps.dmgShareGames++;
          }
        }
        if (entry.gold !== null) {
          ps.gold += entry.gold;
          ps.goldGames++;
        }
        if (entry.cs !== null) {
          ps.cs += entry.cs;
          ps.csGames++;
        }
        if (entry.vision !== null) {
          ps.vision += entry.vision;
          ps.visionGames++;
        }
        if (entry.controlWards !== null) {
          ps.controlWards += entry.controlWards;
          ps.controlWardGames++;
        }
        if (entry.ccTime !== null) {
          ps.ccTime += entry.ccTime;
          ps.ccGames++;
        }
        const pm = analysis.playerMetrics?.[sideKey]?.[laneIdx];
        if (pm?.opScore !== null && pm?.opScore !== undefined) {
          ps.opScoreSum += pm.opScore;
          ps.opScoreGames++;
        }

        if (analysis.mvp && analysis.mvp.team === sideKey && analysis.mvp.laneIdx === laneIdx) {
          ps.mvpCount++;
        }
        if (analysis.ace && analysis.ace.team === sideKey && analysis.ace.laneIdx === laneIdx) {
          ps.aceCount++;
        }

        if (entry.champId && CHAMPION_MAP[entry.champId]) {
          // Player's champion stats
          if (!ps.champions.has(entry.champId)) {
            ps.champions.set(entry.champId, { champId: entry.champId, games: 0, wins: 0, kills: 0, deaths: 0, assists: 0, kdaGames: 0 });
          }
          const pc = ps.champions.get(entry.champId);
          pc.games++;
          if (isWinner) pc.wins++;
          if (hasKda) {
            pc.kills += entry.kills || 0;
            pc.deaths += entry.deaths || 0;
            pc.assists += entry.assists || 0;
            pc.kdaGames++;
          }

          // Global champion stats
          const gc = ensureChamp(entry.champId);
          gc.games++;
          if (isWinner) gc.wins++;
          if (hasKda) {
            gc.kills += entry.kills || 0;
            gc.deaths += entry.deaths || 0;
            gc.assists += entry.assists || 0;
            gc.kdaGames++;
          }
          if (entry.damage !== null) {
            gc.damage += entry.damage;
            gc.dmgGames++;
          }
        }
      });

      // Ally duo chemistry within same team
      for (let i = 0; i < 5; i++) {
        const n1 = resolveCanonicalPlayerName(teamArr[i].name);
        if (!n1) continue;
        for (let j = i + 1; j < 5; j++) {
          const n2 = resolveCanonicalPlayerName(teamArr[j].name);
          if (!n2 || n1 === n2) continue;
          const [a, b] = n1 < n2 ? [n1, n2] : [n2, n1];
          const key = `${a}||${b}`;
          if (!allyMap.has(key)) allyMap.set(key, { a, b, games: 0, wins: 0 });
          const recDuo = allyMap.get(key);
          recDuo.games++;
          if (isWinner) recDuo.wins++;
        }
      }
    };

    processSide('blue', rec.winner === 'BLUE', analysis.blueStats);
    processSide('red', rec.winner === 'RED', analysis.redStats);

    // Opponent head-to-head matchups
    for (let bi = 0; bi < 5; bi++) {
      const bName = resolveCanonicalPlayerName(rec.blue[bi].name);
      if (!bName) continue;
      for (let ri = 0; ri < 5; ri++) {
        const rName = resolveCanonicalPlayerName(rec.red[ri].name);
        if (!rName || bName === rName) continue;
        const [a, b] = bName < rName ? [bName, rName] : [rName, bName];
        const key = `${a}||${b}`;
        if (!vsMap.has(key)) {
          vsMap.set(key, { a, b, games: 0, aWins: 0, bWins: 0, sameLaneGames: 0, aSameLaneWins: 0 });
        }
        const m = vsMap.get(key);
        m.games++;
        const aWon = (a === bName && rec.winner === 'BLUE') || (a === rName && rec.winner === 'RED');
        if (aWon) m.aWins++;
        else m.bWins++;
        if (bi === ri) {
          m.sameLaneGames++;
          if (aWon) m.aSameLaneWins++;
        }
      }
    }
  }

  // Finalize derived player stats (winRate, recent 10 form, lane tiers, manual override, rating)
  const players = [...playerMap.values()].map((p) => {
    const winRate = p.games > 0 ? (p.wins / p.games) * 100 : 0;
    const kdaNumeric = p.kdaGames > 0 ? getNumericKdaRatio(p.kills, p.deaths, p.assists) : 0;
    const kdaText = p.kdaGames > 0 ? formatKdaRatio(p.kills, p.deaths, p.assists) : '-';
    const avgDmg = p.dmgGames > 0 ? Math.round(p.damage / p.dmgGames) : null;
    const avgGold = p.goldGames > 0 ? Math.round(p.gold / p.goldGames) : null;
    const avgCs = p.csGames > 0 ? Math.round(p.cs / p.csGames) : null;
    const avgVision = p.visionGames > 0 ? Number((p.vision / p.visionGames).toFixed(1)) : null;
    const avgControlWards = p.controlWardGames > 0 ? Number((p.controlWards / p.controlWardGames).toFixed(1)) : null;
    const avgCc = p.ccGames > 0 ? Math.round(p.ccTime / p.ccGames) : null;
    const avgOpScore = p.opScoreGames > 0 ? Number((p.opScoreSum / p.opScoreGames).toFixed(1)) : null;
    const avgKp = p.kpGames > 0 ? Math.round(p.kpSum / p.kpGames) : null;
    const avgDmgShare = p.dmgShareGames > 0 ? (p.dmgShareSum / p.dmgShareGames).toFixed(1) : null;

    // Current streak from latest results
    let streak = 0;
    if (p.results.length > 0) {
      const lastWin = p.results[p.results.length - 1];
      for (let i = p.results.length - 1; i >= 0 && p.results[i] === lastWin; i--) {
        streak += lastWin ? 1 : -1;
      }
    }

    // Recent 10 games form
    const recentSlice = p.results.slice(-10);
    const recentGames = recentSlice.length;
    const recentWins = recentSlice.filter(Boolean).length;
    const recentWinRate = recentGames > 0 ? (recentWins / recentGames) * 100 : 0;

    // Base rating: cumulative wins/losses + recent 10 form weight + OP Score weight + MVP bonus
    const cumulativeDelta = (p.wins - p.losses) * 20;
    const recentFormBonus =
      recentGames >= 2 ? ((recentWinRate - 50) / 50) * Math.min(recentGames, 10) * 9 : 0;
    const opBonus = avgOpScore !== null ? (avgOpScore - 5.5) * 22 : 0;
    const autoRating = Math.round(
      Math.max(700, Math.min(1800, 1200 + cumulativeDelta + recentFormBonus + opBonus + p.mvpCount * 6))
    );
    const autoTier = getInhouseTierByRating(autoRating, p.games);

    // Per-lane automatic ratings & 1~4 tiers
    const laneRatings = {};
    const laneTiers = {};
    p.lanes.forEach((l) => {
      if (l.games > 0) {
        const lDiff = l.wins - (l.games - l.wins);
        const lRating = Math.round(Math.max(750, Math.min(1750, 1200 + lDiff * 32 + (avgOpScore ? (avgOpScore - 5.5) * 14 : 0))));
        laneRatings[l.laneId] = lRating;
        laneTiers[l.laneId] = getInhouseTierByRating(lRating, l.games).id;
      }
    });

    // Apply manual tier profile overrides if present
    const prof = state.tierProfiles[p.name];
    let powerRating = autoRating;
    let inhouseTier = autoTier;
    let isManualTier = false;
    if (prof) {
      if (prof.manualRating !== null && prof.manualRating !== undefined && prof.manualRating !== '' && Number.isFinite(Number(prof.manualRating))) {
        powerRating = Math.round(Number(prof.manualRating));
        inhouseTier = getInhouseTierByRating(powerRating, Math.max(1, p.games));
        isManualTier = true;
      } else if (prof.manualTier && TIER_MAP[prof.manualTier] && prof.manualTier !== 'UNRANKED') {
        inhouseTier = TIER_MAP[prof.manualTier];
        powerRating = inhouseTier.mmr;
        isManualTier = true;
      }
      if (prof.laneTiers) {
        Object.entries(prof.laneTiers).forEach(([lId, tId]) => {
          if (tId && TIER_MAP[tId] && tId !== 'UNRANKED') {
            laneTiers[lId] = tId;
            laneRatings[lId] = TIER_MAP[tId].mmr;
          }
        });
      }
    }

    let formGrade = 'B';
    if (p.games >= 2) {
      if (recentWinRate >= 65) formGrade = 'S';
      else if (recentWinRate >= 52) formGrade = 'A';
      else if (recentWinRate >= 40) formGrade = 'B';
      else formGrade = 'C';
    }

    return {
      ...p,
      winRate,
      recentGames,
      recentWins,
      recentWinRate,
      kdaNumeric,
      kdaText,
      avgDmg,
      avgGold,
      avgCs,
      avgVision,
      avgControlWards,
      avgCc,
      avgOpScore,
      avgKp,
      avgDmgShare,
      streak,
      autoRating,
      autoTier,
      powerRating,
      inhouseTier,
      laneRatings,
      laneTiers,
      isManualTier,
      formGrade,
    };
  });

  const champions = [...champMap.values()].map((c) => ({
    ...c,
    winRate: c.games > 0 ? (c.wins / c.games) * 100 : 0,
    kdaText: c.kdaGames > 0 ? formatKdaRatio(c.kills, c.deaths, c.assists) : '-',
    kdaNumeric: c.kdaGames > 0 ? getNumericKdaRatio(c.kills, c.deaths, c.assists) : 0,
    avgDmg: c.dmgGames > 0 ? Math.round(c.damage / c.dmgGames) : null,
  }));

  return {
    totalMatches: sortedChrono.length,
    blueWins: blueTotalWins,
    redWins: sortedChrono.length - blueTotalWins,
    avgDuration: durationCount > 0 ? Math.round(durationSum / durationCount) : null,
    players,
    playerByName: new Map(players.map((p) => [p.name, p])),
    champions,
    allies: [...allyMap.values()],
    versus: [...vsMap.values()],
  };
}

function mapRoflPositionToLaneIdx(pos) {
  const p = String(pos || '').toUpperCase();
  if (p === 'TOP') return 0;
  if (p === 'JUNGLE' || p === 'JGL') return 1;
  if (p === 'MIDDLE' || p === 'MID') return 2;
  if (p === 'BOTTOM' || p === 'BOT' || p === 'ADC') return 3;
  if (p === 'UTILITY' || p === 'SUPPORT' || p === 'SUP') return 4;
  return -1;
}

function resolveChampionId(skinName) {
  if (!skinName) return '';
  if (CHAMPION_MAP[skinName]) return skinName;
  const lower = String(skinName).trim().toLowerCase();
  const found = CHAMPIONS.find((c) => c.id.toLowerCase() === lower || c.name.toLowerCase() === lower);
  return found ? found.id : '';
}

async function parseRoflFile(file) {
  const size = file.size;
  if (size < 300) throw new Error('유효한 .rofl 파일이 아닙니다 (파일 크기 부족).');

  const headBuf = await file.slice(0, 6).arrayBuffer();
  const headBytes = new Uint8Array(headBuf);
  const magic = String.fromCharCode(...headBytes.slice(0, 4));
  if (magic !== 'RIOT') {
    throw new Error('롤 리플레이(.rofl) 시그니처(RIOT)가 확인되지 않습니다.');
  }

  let metadata = null;
  const versionByte = headBytes[4];

  // 1) Legacy ROFL (pre-14.9): header offsets 268 (metadataOffset) & 272 (metadataLength)
  if (versionByte === 0 && size >= 288) {
    const headerBuf = await file.slice(0, 288).arrayBuffer();
    const view = new DataView(headerBuf);
    const metaOffset = view.getUint32(268, true);
    const metaLen = view.getUint32(272, true);
    if (metaOffset >= 262 && metaLen > 10 && metaOffset + metaLen <= size) {
      const metaText = new TextDecoder('utf-8').decode(await file.slice(metaOffset, metaOffset + metaLen).arrayBuffer());
      metadata = JSON.parse(metaText);
    }
  }

  // 2) Modern ROFL2 (14.11+ / 16.x): last 4 bytes = uint32 LE length of JSON footer
  if (!metadata && size > 16) {
    const tailLenBuf = await file.slice(size - 4, size).arrayBuffer();
    const metaLen = new DataView(tailLenBuf).getUint32(0, true);
    if (metaLen > 32 && metaLen < Math.min(size - 4, 8 * 1024 * 1024)) {
      try {
        const metaText = new TextDecoder('utf-8').decode(
          await file.slice(size - 4 - metaLen, size - 4).arrayBuffer()
        );
        const parsed = JSON.parse(metaText);
        if (parsed && (parsed.statsJson || parsed.gameLength !== undefined)) {
          metadata = parsed;
        }
      } catch (_) {
        // Fallback to tail scan below
      }
    }
  }

  // 3) Fallback tail scan in last 4 MiB for {"gameLength" or "statsJson"
  if (!metadata) {
    const scanStart = Math.max(0, size - 4 * 1024 * 1024);
    const tailText = new TextDecoder('utf-8', { fatal: false }).decode(
      await file.slice(scanStart, size).arrayBuffer()
    );
    const idx = Math.max(tailText.lastIndexOf('{"gameLength"'), tailText.lastIndexOf('{"lastGameChunkId"'));
    if (idx !== -1) {
      const endIdx = tailText.lastIndexOf('}');
      if (endIdx > idx) {
        metadata = JSON.parse(tailText.slice(idx, endIdx + 1));
      }
    }
  }

  if (!metadata || !metadata.statsJson) {
    throw new Error('리플레이 파일에서 경기 결과 메타데이터(statsJson)를 찾을 수 없습니다.');
  }

  const statsList = typeof metadata.statsJson === 'string' ? JSON.parse(metadata.statsJson) : metadata.statsJson;
  if (!Array.isArray(statsList) || statsList.length === 0) {
    throw new Error('리플레이 경기 참가자 통계가 비어 있습니다.');
  }

  const assignTeamRows = (teamCode, fallbackNames) => {
    const teamPlayers = statsList.filter((p) => String(p.TEAM) === teamCode);
    const slots = [null, null, null, null, null];
    const unassigned = [];

    for (const p of teamPlayers) {
      const laneIdx = mapRoflPositionToLaneIdx(p.TEAM_POSITION || p.INDIVIDUAL_POSITION);
      if (laneIdx >= 0 && laneIdx < 5 && !slots[laneIdx]) {
        slots[laneIdx] = p;
      } else {
        unassigned.push(p);
      }
    }
    for (let i = 0; i < 5; i++) {
      if (!slots[i] && unassigned.length > 0) {
        slots[i] = unassigned.shift();
      }
    }

    return LANES.map((_, idx) => {
      const p = slots[idx];
      if (!p) {
        return {
          name: fallbackNames[idx] || '',
          champId: '',
          kills: null,
          deaths: null,
          assists: null,
          damage: null,
          cs: null,
          gold: null,
          vision: null,
          hasReplayName: false,
        };
      }
      const rawName = String(p.RIOT_ID_GAME_NAME || p.NAME || p.SUMMONER_NAME || '').trim();
      const canonicalReplayName = rawName ? resolveCanonicalPlayerName(rawName) : '';
      const csTotal =
        (Number(p.MINIONS_KILLED) || 0) + (Number(p.NEUTRAL_MINIONS_KILLED) || 0);
      const ccRaw = p.TIME_CCING_OTHERS ?? p.TOTAL_TIME_CROWD_CONTROL_DEALT;
      const ctrlWardsRaw = p.VISION_WARDS_BOUGHT_IN_GAME ?? p.WARD_PLACED_DETECTOR;
      const items = [0, 1, 2, 3, 4, 5, 6].map((slot) => Number(p[`ITEM${slot}`]) || 0);
      return {
        name: canonicalReplayName || fallbackNames[idx] || '',
        champId: resolveChampionId(p.SKIN),
        level: Number(p.LEVEL) || null,
        kills: Number(p.CHAMPIONS_KILLED) || 0,
        deaths: Number(p.NUM_DEATHS) || 0,
        assists: Number(p.ASSISTS) || 0,
        damage: Number(p.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS) || 0,
        physDmg: Number(p.PHYSICAL_DAMAGE_DEALT_TO_CHAMPIONS) || 0,
        magicDmg: Number(p.MAGIC_DAMAGE_DEALT_TO_CHAMPIONS) || 0,
        trueDmg: Number(p.TRUE_DAMAGE_DEALT_TO_CHAMPIONS) || 0,
        dmgTaken: Number(p.TOTAL_DAMAGE_TAKEN) || 0,
        dmgMitigated: Number(p.TOTAL_DAMAGE_SELF_MITIGATED) || 0,
        healAlly: Number(p.TOTAL_HEAL_ON_TEAMMATES) || 0,
        shieldAlly: Number(p.TOTAL_DAMAGE_SHIELDED_ON_TEAMMATES) || 0,
        cs: csTotal,
        gold: Number(p.GOLD_EARNED) || 0,
        goldSpent: Number(p.GOLD_SPENT) || 0,
        vision: Number(p.VISION_SCORE) || 0,
        wardsPlaced: Number(p.WARD_PLACED) || 0,
        wardsKilled: Number(p.WARD_KILLED) || 0,
        controlWards: ctrlWardsRaw !== undefined ? Number(ctrlWardsRaw) || 0 : 0,
        ccTime: ccRaw !== undefined ? Math.round(Number(ccRaw) || 0) : 0,
        turretDmg: Number(p.TOTAL_DAMAGE_DEALT_TO_TURRETS) || 0,
        objDmg: Number(p.TOTAL_DAMAGE_DEALT_TO_OBJECTIVES) || 0,
        deadSec: Number(p.TOTAL_TIME_SPENT_DEAD) || 0,
        firstBloodKill: Boolean(Number(p.FIRST_BLOOD_KILL)),
        firstBloodAssist: Boolean(Number(p.FIRST_BLOOD_ASSIST)),
        firstTowerKill: Boolean(Number(p.FIRST_TOWER_KILL)),
        doubleKills: Number(p.DOUBLE_KILLS) || 0,
        tripleKills: Number(p.TRIPLE_KILLS) || 0,
        quadraKills: Number(p.QUADRA_KILLS) || 0,
        pentaKills: Number(p.PENTA_KILLS) || 0,
        items,
        hasReplayName: Boolean(rawName),
        rawWin: String(p.WIN || ''),
      };
    });
  };

  const matchBlueNames = state.currentMatch ? state.currentMatch.blue.map((p) => p.name) : [];
  const matchRedNames = state.currentMatch ? state.currentMatch.red.map((p) => p.name) : [];

  const blue = assignTeamRows('100', matchBlueNames);
  const red = assignTeamRows('200', matchRedNames);

  const blueRawWin = statsList.some((p) => String(p.TEAM) === '100' && String(p.WIN) === 'Win');
  const redRawWin = statsList.some((p) => String(p.TEAM) === '200' && String(p.WIN) === 'Win');
  const winner = redRawWin && !blueRawWin ? 'RED' : 'BLUE';

  const sumObj = (teamCode) => {
    const tp = statsList.filter((p) => String(p.TEAM) === teamCode);
    return {
      dragons: tp.reduce((s, p) => s + (Number(p.DRAGON_KILLS) || 0), 0),
      barons: tp.reduce((s, p) => s + (Number(p.BARON_KILLS) || 0), 0),
      heralds: tp.reduce((s, p) => s + (Number(p.RIFT_HERALD_KILLS) || 0), 0),
      turrets: tp.reduce((s, p) => s + (Number(p.TURRETS_KILLED) || 0), 0),
      inhibitors: tp.reduce((s, p) => s + (Number(p.BARRACKS_KILLED) || 0), 0),
    };
  };

  const dateStr = file.lastModified
    ? new Date(file.lastModified).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const durationSec = metadata.gameLength ? Math.max(1, Math.round(Number(metadata.gameLength) / 1000)) : null;
  const durationMin = durationSec ? Math.max(1, Math.round(durationSec / 60)) : null;
  const cleanFileName = file.name.replace(/\.rofl$/i, '');
  const hasAnyReplayName = [...blue, ...red].some((p) => p.hasReplayName);

  return {
    id: uid('rofl_'),
    fileName: file.name,
    gameVersion: metadata.gameVersion || '',
    date: dateStr,
    label: cleanFileName ? `리플레이 (${cleanFileName})` : `내전 #${state.records.length + 1}`,
    durationSec,
    durationMin,
    winner,
    source: 'rofl',
    hasAnyReplayName,
    matchedFromArena: Boolean(state.currentMatch && !hasAnyReplayName),
    objectives: {
      blue: sumObj('100'),
      red: sumObj('200'),
    },
    blue,
    red,
  };
}

function renderQuickArenaRecordBox() {
  const match = state.currentMatch;
  if (!match) {
    els.quickArenaRecordBox.innerHTML = `
      <div class="quick-arena-header">
        <div>
          <h4>대진표 1클릭 기록</h4>
          <p class="quick-arena-sub">5v5 대진표가 완성되면 여기서 승리 팀만 눌러 1초 만에 기록할 수 있습니다.</p>
        </div>
      </div>
      <div class="quick-arena-empty">
        현재 완성된 5v5 대진표가 없습니다. 왼쪽에서 10명 팀 추첨을 먼저 진행하거나, 왼쪽 박스에 <code>.rofl</code> 파일을 드롭하세요.
      </div>
    `;
    return;
  }

  const blueNames = match.blue.map((p) => escapeHtml(p.name)).join(' · ');
  const redNames = match.red.map((p) => escapeHtml(p.name)).join(' · ');
  els.quickArenaRecordBox.innerHTML = `
    <div class="quick-arena-header">
      <div>
        <h4>현재 5v5 대진표 1클릭 기록</h4>
        <p class="quick-arena-sub">추첨된 10명 기준으로 승리 팀 버튼만 누르면 즉시 전적에 저장됩니다.</p>
      </div>
      <button type="button" id="btn-quick-arena-detail" class="btn btn-ghost btn-xs">세부 스탯 입력 →</button>
    </div>
    <div class="quick-arena-teams">
      <div class="quick-team-line blue"><strong>BLUE:</strong> ${blueNames}</div>
      <div class="quick-team-line red"><strong>RED:</strong> ${redNames}</div>
    </div>
    <div class="quick-arena-actions">
      <button type="button" id="btn-quick-win-blue" class="winner-btn blue">BLUE 승리 저장</button>
      <button type="button" id="btn-quick-win-red" class="winner-btn red">RED 승리 저장</button>
    </div>
  `;
}

function renderRoflPreview() {
  const list = state.recordsUI.roflPending;
  if (!list || list.length === 0) {
    els.roflPreviewWrap.classList.add('hidden');
    els.roflPreviewWrap.innerHTML = '';
    return;
  }

  els.roflPreviewWrap.classList.remove('hidden');
  const cardsHtml = list
    .map((item, idx) => {
      const renderSide = (teamKey) => {
        const rowsHtml = item[teamKey]
          .map((p, laneIdx) => {
            const lane = LANES[laneIdx];
            const champ = p.champId ? CHAMPION_MAP[p.champId] : null;
            const kdaStr = `${p.kills ?? 0}/${p.deaths ?? 0}/${p.assists ?? 0}`;
            const dmgK = p.damage !== null ? `${(p.damage / 1000).toFixed(1)}k` : '-';
            return `
              <div class="rofl-player-row">
                <span class="rofl-lane-tag">${lane.short}</span>
                ${champ ? `<img src="${getChampionIconUrl(champ.id)}" alt="${escapeHtml(champ.name)}" title="${escapeHtml(champ.name)}" />` : `<div class="rofl-empty-icon">-</div>`}
                <input
                  type="text"
                  list="rf-player-datalist"
                  value="${escapeHtml(p.name)}"
                  placeholder="${champ ? escapeHtml(champ.name) + ' 플레이어' : '소환사명'}"
                  data-rofl-idx="${idx}"
                  data-rofl-team="${teamKey}"
                  data-rofl-lane="${laneIdx}"
                  data-rofl-field="name"
                />
                <span class="rofl-stat-chip">${kdaStr}</span>
                <span class="rofl-stat-chip">${dmgK}</span>
                <span class="rofl-stat-chip">CS ${p.cs ?? 0}</span>
              </div>
            `;
          })
          .join('');

        const isWin = (teamKey === 'blue' && item.winner === 'BLUE') || (teamKey === 'red' && item.winner === 'RED');
        return `
          <div class="rofl-team-box ${teamKey}">
            <div class="rofl-team-head">
              <span>${teamKey === 'blue' ? 'BLUE' : 'RED'} ${isWin ? 'WIN' : ''}</span>
              <span>드래곤 ${item.objectives?.[teamKey]?.dragons ?? 0} · 포탑 ${item.objectives?.[teamKey]?.turrets ?? 0}</span>
            </div>
            ${rowsHtml}
          </div>
        `;
      };

      const nameNote = !item.hasAnyReplayName
        ? item.matchedFromArena
          ? '현재 5v5 대진표 이름이 자동 연결되었습니다 (진영이 반대면 "블루↔레드 이름 맞바꾸기" 클릭)'
          : '최신 .rofl 보안상 닉네임이 비어 있습니다. 소환사명을 선택/입력하거나 대진표를 불러오세요.'
        : '리플레이에서 소환사명과 전체 스탯을 자동으로 추출했습니다.';

      return `
        <div class="rofl-card" data-rofl-card="${idx}">
          <div class="rofl-card-head">
            <div class="rofl-card-title">
              <span class="winner-pill ${item.winner === 'BLUE' ? 'blue' : 'red'}">${item.winner === 'BLUE' ? 'BLUE 승리' : 'RED 승리'}</span>
              <input type="text" class="rofl-label-input" value="${escapeHtml(item.label)}" data-rofl-idx="${idx}" data-rofl-meta="label" />
              <span class="rofl-card-meta">${escapeHtml(item.date)}${item.durationMin ? ` · ${item.durationMin}분` : ''}${item.gameVersion ? ` · v${escapeHtml(item.gameVersion.split('.').slice(0, 2).join('.'))}` : ''}</span>
            </div>
            <div class="rofl-card-actions">
              <button type="button" class="btn btn-secondary btn-xs" data-rofl-action="swap-names" data-rofl-idx="${idx}" title="블루팀과 레드팀 소환사명만 서로 바꾸기">⇄ 블루↔레드 이름 스왑</button>
              <button type="button" class="btn btn-secondary btn-xs" data-rofl-action="fill-arena" data-rofl-idx="${idx}" title="현재 5v5 대진표 이름으로 채우기">대진표 이름 적용</button>
              <button type="button" class="btn btn-ghost btn-xs" data-rofl-action="fill-champs" data-rofl-idx="${idx}" title="비어 있는 칸을 챔피언 이름으로 채워 빠르게 저장">챔피언명 임시채움</button>
              <button type="button" class="btn btn-ghost btn-xs" data-rofl-action="discard" data-rofl-idx="${idx}">닫기 ✕</button>
              <button type="button" class="btn btn-gold btn-sm" data-rofl-action="save" data-rofl-idx="${idx}">전적 저장</button>
            </div>
          </div>
          <div class="rofl-match-notice ${!item.hasAnyReplayName && !item.matchedFromArena ? 'warn' : ''}">${nameNote}</div>
          <div class="rofl-teams-grid">
            ${renderSide('blue')}
            ${renderSide('red')}
          </div>
        </div>
      `;
    })
    .join('');

  els.roflPreviewWrap.innerHTML = cardsHtml;
}

function getAllKnownPlayerNames() {
  const names = new Set();
  state.roster.forEach((r) => r.name && names.add(r.name.trim()));
  state.players.forEach((p) => {
    const c = resolveCanonicalPlayerName(p.name);
    if (c) names.add(c);
  });
  state.records.forEach((rec) => {
    rec.blue.forEach((p) => {
      const c = resolveCanonicalPlayerName(p.name);
      if (c) names.add(c);
    });
    rec.red.forEach((p) => {
      const c = resolveCanonicalPlayerName(p.name);
      if (c) names.add(c);
    });
  });
  return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
}

function openRecordFormWithArena({ switchTab = true } = {}) {
  if (!state.currentMatch) {
    showToast('먼저 5v5 팀 대진표를 추첨해주세요.', 'error');
    return;
  }
  const d = createEmptyRecordDraft();
  d.label = `내전 #${state.records.length + 1}`;
  d.blue = state.currentMatch.blue.map((p) => ({
    name: p.name,
    champId: '',
    kills: '',
    deaths: '',
    assists: '',
    damage: '',
  }));
  d.red = state.currentMatch.red.map((p) => ({
    name: p.name,
    champId: '',
    kills: '',
    deaths: '',
    assists: '',
    damage: '',
  }));
  state.recordsUI.draft = d;
  state.recordsUI.formOpen = true;
  if (switchTab) state.mainView = 'records';
  saveState();
  renderRightTabs();
  renderRecords();
  showToast('현재 5v5 대진표 선수를 전적 입력 폼에 불러왔습니다.', 'success');
}

function openRecordFormWithFearless({ switchTab = true } = {}) {
  const gameIdx = state.fearless.currentGameIdx;
  const game = state.fearless.games[gameIdx];
  const d = createEmptyRecordDraft();
  d.label = `피어리스 ${gameIdx + 1}게임`;

  const matchBlue = state.currentMatch?.blue || [];
  const matchRed = state.currentMatch?.red || [];

  d.blue = LANES.map((_, i) => ({
    name: game.blueNames?.[i] || matchBlue[i]?.name || '',
    champId: game.blue[i] || '',
    kills: '',
    deaths: '',
    assists: '',
    damage: '',
  }));
  d.red = LANES.map((_, i) => ({
    name: game.redNames?.[i] || matchRed[i]?.name || '',
    champId: game.red[i] || '',
    kills: '',
    deaths: '',
    assists: '',
    damage: '',
  }));

  state.recordsUI.draft = d;
  state.recordsUI.formOpen = true;
  if (switchTab) state.mainView = 'records';
  saveState();
  renderRightTabs();
  renderRecords();
  showToast(`피어리스 ${gameIdx + 1}게임 픽/이름을 전적 입력 폼에 불러왔습니다.`, 'success');
}

function renderRecordForm() {
  const ui = state.recordsUI;
  els.recordFormCard.classList.toggle('hidden', !ui.formOpen);
  els.btnToggleRecordForm.textContent = ui.formOpen ? '직접 입력 닫기' : '직접 입력';
  if (!ui.formOpen) return;

  const d = ui.draft;
  els.recordFormTitle.textContent = d.editingId ? '내전 전적 수정하기' : '새 내전 경기 기록';
  els.btnRfSave.textContent = d.editingId ? '수정 내용 저장' : '전적 저장하기';
  els.rfDate.value = d.date;
  els.rfLabel.value = d.label;
  els.rfDuration.value = d.durationMin;

  els.rfWinnerGroup.querySelectorAll('.winner-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.winner === d.winner);
  });

  // Player name autocomplete
  const knownNames = getAllKnownPlayerNames();
  els.rfPlayerDatalist.innerHTML = knownNames.map((n) => `<option value="${escapeHtml(n)}"></option>`).join('');

  const champOptionsHtml = (selectedId) => {
    const base = `<option value="">챔피언 선택</option>`;
    return (
      base +
      CHAMPIONS.map(
        (c) => `<option value="${c.id}" ${selectedId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
      ).join('')
    );
  };

  const renderSide = (teamKey) => {
    const rows = d[teamKey];
    const kSum = rows.reduce((s, r) => s + (parseInt(r.kills, 10) || 0), 0);
    const dSum = rows.reduce((s, r) => s + (parseInt(r.deaths, 10) || 0), 0);
    const aSum = rows.reduce((s, r) => s + (parseInt(r.assists, 10) || 0), 0);
    const dmgSum = rows.reduce((s, r) => s + (parseInt(r.damage, 10) || 0), 0);
    const isWin = (teamKey === 'blue' && d.winner === 'BLUE') || (teamKey === 'red' && d.winner === 'RED');

    const rowsHtml = rows
      .map((row, idx) => {
        const lane = LANES[idx];
        return `
          <div class="rf-player-row" data-rf-team="${teamKey}" data-rf-lane="${idx}">
            <span class="rf-lane-tag">${lane.icon}${lane.short}</span>
            <input type="text" list="rf-player-datalist" data-rf-field="name" placeholder="소환사명" maxlength="20" value="${escapeHtml(row.name)}" />
            <select data-rf-field="champId">${champOptionsHtml(row.champId)}</select>
            <input type="number" class="rf-kda-input" data-rf-field="kills" min="0" max="99" placeholder="K" value="${escapeHtml(row.kills)}" />
            <input type="number" class="rf-kda-input" data-rf-field="deaths" min="0" max="99" placeholder="D" value="${escapeHtml(row.deaths)}" />
            <input type="number" class="rf-kda-input" data-rf-field="assists" min="0" max="99" placeholder="A" value="${escapeHtml(row.assists)}" />
            <input type="number" class="rf-dmg-input" data-rf-field="damage" min="0" max="999999" step="100" placeholder="딜량" value="${escapeHtml(row.damage)}" />
          </div>
        `;
      })
      .join('');

    return `
      <div class="rf-team-col ${teamKey}">
        <div class="rf-team-header">
          <span>${teamKey === 'blue' ? 'BLUE TEAM' : 'RED TEAM'} ${isWin ? '승리' : ''}</span>
          <span class="rf-team-totals">${kSum}/${dSum}/${aSum}${dmgSum > 0 ? ` · 딜 ${dmgSum.toLocaleString()}` : ''}</span>
        </div>
        <div class="rf-col-labels">
          <span>라인</span><span>닉네임</span><span>챔피언(선택)</span><span>K</span><span>D</span><span>A</span><span>딜량</span>
        </div>
        ${rowsHtml}
      </div>
    `;
  };

  els.rfTeamsGrid.innerHTML = renderSide('blue') + renderSide('red');
  updateRecordFormLivePreview();
}

function updateRecordFormLivePreview() {
  const d = state.recordsUI.draft;
  const filledBlue = d.blue.filter((r) => r.name.trim()).length;
  const filledRed = d.red.filter((r) => r.name.trim()).length;
  els.rfLivePreview.innerHTML = `입력된 인원: <strong>블루 ${filledBlue}/5명 · 레드 ${filledRed}/5명</strong> (닉네임이 있는 선수만 통계에 반영)`;
}

function renderRecords() {
  const summary = buildAnalyticsSummary();
  const ui = state.recordsUI;

  els.recordsHistoryCount.textContent = state.records.length;
  els.recordsTabBadge.textContent = `${state.records.length}경기`;

  // KPI strip
  if (summary.totalMatches === 0) {
    els.recordsKpiStrip.innerHTML = `
      <div class="kpi-card highlight">
        <span class="kpi-label">기록된 내전</span>
        <span class="kpi-value">0경기</span>
        <span class="kpi-sub">.rofl 리플레이 파일 드롭 또는 1클릭 기록</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">진영 승률</span>
        <span class="kpi-value">-</span>
        <span class="kpi-sub">블루 vs 레드 통계</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">등록된 선수</span>
        <span class="kpi-value">0명</span>
        <span class="kpi-sub">개인 승률 · KDA · MVP 분석</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">최다 승리 / MVP</span>
        <span class="kpi-value">-</span>
        <span class="kpi-sub">전적 누적 시 자동 집계</span>
      </div>
    `;
  } else {
    const blueRate = Math.round((summary.blueWins / summary.totalMatches) * 100);
    const redRate = 100 - blueRate;
    const qualified = summary.players.filter((p) => p.games >= 2);
    const topPool = qualified.length > 0 ? qualified : summary.players;
    const topWin = [...topPool].sort((a, b) => b.winRate - a.winRate || b.wins - a.wins)[0];
    const topMvp = [...summary.players].sort((a, b) => b.mvpCount - a.mvpCount || b.wins - a.wins)[0];
    const mostActive = [...summary.players].sort((a, b) => b.games - a.games || b.wins - a.wins)[0];

    els.recordsKpiStrip.innerHTML = `
      <div class="kpi-card highlight">
        <span class="kpi-label">총 내전 경기</span>
        <span class="kpi-value">${summary.totalMatches}경기</span>
        <span class="kpi-sub">${summary.avgDuration ? `평균 게임 시간 ${summary.avgDuration}분` : `참여 선수 ${summary.players.length}명`}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">진영 승률 (블루 : 레드)</span>
        <span class="kpi-value">${blueRate}% : ${redRate}%</span>
        <span class="kpi-sub">블루 ${summary.blueWins}승 · 레드 ${summary.redWins}승</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">최고 승률 (${qualified.length > 0 ? '2판+' : '전체'})</span>
        <span class="kpi-value">${topWin ? escapeHtml(topWin.name) : '-'}</span>
        <span class="kpi-sub">${topWin ? `${topWin.winRate.toFixed(1)}% (${topWin.wins}승 ${topWin.losses}패)` : '-'}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${topMvp && topMvp.mvpCount > 0 ? '최다 MVP' : '최다 출석'}</span>
        <span class="kpi-value">${topMvp && topMvp.mvpCount > 0 ? escapeHtml(topMvp.name) : mostActive ? escapeHtml(mostActive.name) : '-'}</span>
        <span class="kpi-sub">${topMvp && topMvp.mvpCount > 0 ? `MVP ${topMvp.mvpCount}회 · ${topMvp.games}판` : mostActive ? `${mostActive.games}판 (${mostActive.wins}승)` : '-'}</span>
      </div>
    `;
  }

  // Datalist for player autocomplete (used in ROFL preview & manual form)
  const names = getAllKnownPlayerNames();
  els.rfPlayerDatalist.innerHTML = names.map((n) => `<option value="${escapeHtml(n)}"></option>`).join('');

  renderQuickArenaRecordBox();
  renderRoflPreview();
  renderRecordForm();

  // Subtabs visibility
  els.recordsSubtabs.querySelectorAll('.records-subtab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.subtab === ui.subtab);
  });
  els.recordsViewOverview.classList.toggle('hidden', ui.subtab !== 'overview');
  els.recordsViewMatchups.classList.toggle('hidden', ui.subtab !== 'matchups');
  els.recordsViewChampions.classList.toggle('hidden', ui.subtab !== 'champions');
  els.recordsViewHistory.classList.toggle('hidden', ui.subtab !== 'history');

  if (ui.subtab === 'overview') renderRecordsOverview(summary);
  else if (ui.subtab === 'matchups') renderRecordsMatchups(summary);
  else if (ui.subtab === 'champions') renderRecordsChampions(summary);
  else if (ui.subtab === 'history') renderRecordsHistory();
}

function renderRecordsOverview(summary) {
  const ui = state.recordsUI;
  if (summary.totalMatches === 0) {
    els.recordsViewOverview.innerHTML = `
      <div class="records-section-card empty-state">
        <p>아직 저장된 내전 전적이 없습니다.</p>
        <p class="empty-hint">상단에 롤 리플레이(<code>.rofl</code>) 파일을 끌어다 놓거나, 5v5 팀 추첨 후 <strong>1클릭 기록</strong>으로 손쉽게 전적을 쌓아보세요.</p>
      </div>
    `;
    return;
  }

  const query = ui.searchPlayer.trim().toLowerCase();
  const minGames = ui.minGamesFilter;
  let rows = summary.players.filter((p) => {
    if (p.games < minGames) return false;
    if (query) {
      const m = getRosterMemberByName(p.name);
      const hay = [p.name, m?.riotId || '', ...(Array.isArray(m?.aliases) ? m.aliases : [])]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const dir = ui.sortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const k = ui.sortKey;
    if (k === 'name') return a.name.localeCompare(b.name, 'ko') * dir;
    if (k === 'winRate') return (a.winRate - b.winRate || a.wins - b.wins) * dir;
    if (k === 'kda') return (a.kdaNumeric - b.kdaNumeric || a.games - b.games) * dir;
    if (k === 'avgDmg') return ((a.avgDmg || 0) - (b.avgDmg || 0)) * dir;
    if (k === 'avgOpScore') return ((a.avgOpScore || 0) - (b.avgOpScore || 0)) * dir;
    if (k === 'mvpCount') return (a.mvpCount - b.mvpCount || a.winRate - b.winRate) * dir;
    if (k === 'powerRating') return (a.powerRating - b.powerRating) * dir;
    return (a.games - b.games || a.winRate - b.winRate) * dir;
  });

  const sortArrow = (key) => (ui.sortKey === key ? (ui.sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  const tableRows = rows.length
    ? rows
        .map((p) => {
          const barClass = p.winRate >= 55 ? '' : p.winRate >= 45 ? 'mid' : 'low';
          const favLane = [...p.lanes].sort((a, b) => b.games - a.games)[0];
          const favLaneStr = favLane && favLane.games > 0 ? `${LANE_MAP[favLane.laneId].short} (${favLane.games})` : '-';
          const streakHtml =
            p.streak >= 2
              ? `<span class="streak-badge win">${p.streak}연승</span>`
              : p.streak <= -2
                ? `<span class="streak-badge lose">${Math.abs(p.streak)}연패</span>`
                : '-';
          const recentClass = p.recentGames >= 2 ? (p.recentWinRate >= 60 ? 'hot' : p.recentWinRate <= 40 ? 'cold' : '') : '';
          const recentHtml =
            p.recentGames > 0
              ? `<span class="recent-form-chip ${recentClass}" title="최근 ${p.recentGames}경기 ${p.recentWins}승">${p.recentWins}/${p.recentGames} (${Math.round(p.recentWinRate)}%)</span>`
              : '-';
          const isSelected = ui.selectedPlayer === p.name;
          const nickHint = getPlayerNickHint(p.name);
          const rosterMember = getRosterMemberByName(p.name);
          const nickTitle = rosterMember?.riotId
            ? `${p.name} (${rosterMember.riotId})`
            : '클릭해서 개인 상세 분석 · 티어 수동 보정';

          return `
            <tr class="${isSelected ? 'selected-row' : ''}">
              <td>
                <button type="button" class="player-name-btn" data-select-player="${escapeHtml(p.name)}" title="${escapeHtml(nickTitle)}">
                  ${escapeHtml(p.name)}${nickHint ? `<span class="rec-lol-nick">${escapeHtml(nickHint)}</span>` : ''}
                </button>
              </td>
              <td class="num">${p.games}</td>
              <td class="num">${p.wins}승 ${p.losses}패</td>
              <td class="num">
                <div class="winrate-bar-wrap">
                  <div class="winrate-bar"><div class="winrate-bar-fill ${barClass}" style="width:${Math.round(p.winRate)}%"></div></div>
                  <strong>${p.winRate.toFixed(1)}%</strong>
                </div>
              </td>
              <td class="num">${recentHtml}</td>
              <td class="num">${p.kdaText}</td>
              <td class="num">${p.avgOpScore !== null ? `<span class="op-score-num ${p.avgOpScore >= 8 ? 'high' : p.avgOpScore >= 6 ? 'mid' : 'low'}">${p.avgOpScore.toFixed(1)}</span>` : '-'}</td>
              <td class="num">${p.avgDmg !== null ? p.avgDmg.toLocaleString() : '-'}</td>
              <td class="num">${p.mvpCount > 0 ? `${p.mvpCount}` : '-'}</td>
              <td>${favLaneStr}</td>
              <td>${streakHtml}</td>
              <td class="num">
                <span class="tier-tag ${p.inhouseTier.badgeClass}" title="자동 ${p.autoRating} / 최종 ${p.powerRating}">${p.inhouseTier.short}</span>
                ${p.isManualTier ? `<span class="manual-tier-badge" title="방장 수동 보정 적용됨">보정</span>` : `<span class="tier-mini-chip">${p.powerRating}</span>`}
              </td>
            </tr>
          `;
        })
        .join('')
    : `<tr><td colspan="12" style="text-align:center;color:var(--text-muted);padding:18px;">조건에 맞는 선수가 없습니다.</td></tr>`;

  // Player Detail Drill-down
  let detailHtml = '';
  const selected = ui.selectedPlayer ? summary.playerByName.get(ui.selectedPlayer) : null;
  if (selected) {
    const prof = state.tierProfiles[selected.name] || {};
    const laneLines = selected.lanes
      .filter((l) => l.games > 0)
      .sort((a, b) => b.games - a.games)
      .map((l) => {
        const wr = Math.round((l.wins / l.games) * 100);
        const ltId = selected.laneTiers?.[l.laneId];
        const ltObj = ltId ? TIER_MAP[ltId] : null;
        return `<div class="detail-row"><span>${LANE_MAP[l.laneId].label} ${ltObj ? `<span class="tier-tag ${ltObj.badgeClass}">${ltObj.short}</span>` : ''}</span><strong>${l.games}판 ${l.wins}승 (${wr}%)</strong></div>`;
      })
      .join('') || '<div class="kpi-sub">기록 없음</div>';

    const topChamps = [...selected.champions.values()]
      .sort((a, b) => b.games - a.games || b.wins - a.wins)
      .slice(0, 5)
      .map((c) => {
        const champName = CHAMPION_MAP[c.champId]?.name || c.champId;
        const wr = Math.round((c.wins / c.games) * 100);
        const kda = c.kdaGames > 0 ? formatKdaRatio(c.kills, c.deaths, c.assists) : '-';
        return `<div class="detail-row"><span>${escapeHtml(champName)} (${c.games}판)</span><strong>${wr}% · KDA ${kda}</strong></div>`;
      })
      .join('') || '<div class="kpi-sub">챔피언 미입력</div>';

    const bestAlly = summary.allies
      .filter((x) => (x.a === selected.name || x.b === selected.name) && x.games >= 2)
      .map((x) => ({
        partner: x.a === selected.name ? x.b : x.a,
        games: x.games,
        wins: x.wins,
        wr: (x.wins / x.games) * 100,
      }))
      .sort((a, b) => b.wr - a.wr || b.games - a.games)
      .slice(0, 4)
      .map((x) => `<div class="detail-row"><span>${escapeHtml(x.partner)}</span><strong>${x.wins}/${x.games}승 (${Math.round(x.wr)}%)</strong></div>`)
      .join('') || '<div class="kpi-sub">2판 이상 같이한 듀오 없음</div>';

    const rivalLines = summary.versus
      .filter((x) => (x.a === selected.name || x.b === selected.name) && x.games >= 2)
      .map((x) => {
        const isA = x.a === selected.name;
        const opp = isA ? x.b : x.a;
        const myWins = isA ? x.aWins : x.bWins;
        return { opp, games: x.games, myWins, wr: (myWins / x.games) * 100 };
      })
      .sort((a, b) => b.games - a.games || b.wr - a.wr)
      .slice(0, 4)
      .map((x) => `<div class="detail-row"><span>vs ${escapeHtml(x.opp)}</span><strong>${x.myWins}승 ${x.games - x.myWins}패 (${Math.round(x.wr)}%)</strong></div>`)
      .join('') || '<div class="kpi-sub">2판 이상 맞대결 상대 없음</div>';

    const tierOpts = (curVal, autoLabel = '자동 계산') =>
      `<option value="">${autoLabel}</option>` +
      TIERS.filter((t) => t.id !== 'UNRANKED')
        .map((t) => `<option value="${t.id}" ${curVal === t.id ? 'selected' : ''}>${t.label}</option>`)
        .join('');

    const laneOverrideFields = LANES.map((l) => {
      const curLaneTier = prof.laneTiers?.[l.id] || '';
      const autoLaneTier = selected.laneTiers?.[l.id];
      const autoShort = autoLaneTier && TIER_MAP[autoLaneTier] ? `자동(${TIER_MAP[autoLaneTier].short})` : '자동';
      return `
        <label style="display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--text-secondary);">
          <span>${l.short}</span>
          <select data-prof-lane="${l.id}" style="height:28px;font-size:11.5px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);padding:0 6px;">
            ${tierOpts(curLaneTier, autoShort)}
          </select>
        </label>
      `;
    }).join('');

    const selectedNickHint = getPlayerNickHint(selected.name);
    const selectedMember = getRosterMemberByName(selected.name);
    const selectedNickBadge = selectedNickHint
      ? `<span class="roster-nick-pill" title="${escapeHtml(selectedMember?.riotId || selectedNickHint)}">${escapeHtml(selectedMember?.riotId || selectedNickHint)}</span>`
      : '';

    detailHtml = `
      <div class="records-section-card">
        <div class="records-section-head">
          <h4>
            ${escapeHtml(selected.name)} ${selectedNickBadge} 상세 분석
            <span class="tier-tag ${selected.inhouseTier.badgeClass}" style="margin-left:4px;">${selected.inhouseTier.label}</span>
            ${selected.isManualTier ? `<span class="manual-tier-badge">수동 보정</span>` : ''}
            <span style="font-size:12px;color:var(--text-secondary);font-weight:500;">(${selected.games}판 ${selected.wins}승 ${selected.losses}패 · 레이팅 ${selected.powerRating} / 자동 ${selected.autoRating})</span>
          </h4>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-close-player-detail">닫기 ✕</button>
        </div>
        <div class="player-detail-grid">
          <div class="detail-subcard">
            <h5>기본 지표 &amp; 최근 폼</h5>
            <div class="detail-list">
              <div class="detail-row"><span>최근 ${selected.recentGames}경기 폼</span><strong>${selected.recentWins}승 ${selected.recentGames - selected.recentWins}패 (${Math.round(selected.recentWinRate)}%)</strong></div>
              <div class="detail-row"><span>평균 KDA</span><strong>${selected.kdaText}</strong></div>
              <div class="detail-row"><span>평균 OP 점수</span><strong>${selected.avgOpScore !== null ? `${selected.avgOpScore.toFixed(1)} / 10` : '-'}</strong></div>
              <div class="detail-row"><span>평균 킬관여(KP)</span><strong>${selected.avgKp !== null ? `${selected.avgKp}%` : '-'}</strong></div>
              <div class="detail-row"><span>평균 골드 / CS</span><strong>${selected.avgGold !== null ? `${selected.avgGold.toLocaleString()}G` : '-'} / ${selected.avgCs !== null ? `${selected.avgCs}` : '-'}</strong></div>
              <div class="detail-row"><span>블루팀 / 레드팀</span><strong>${selected.blueGames ? Math.round((selected.blueWins / selected.blueGames) * 100) : 0}% / ${selected.redGames ? Math.round((selected.redWins / selected.redGames) * 100) : 0}%</strong></div>
            </div>
          </div>
          <div class="detail-subcard">
            <h5>포지션별 성적 · 티어</h5>
            <div class="detail-list">${laneLines}</div>
          </div>
          <div class="detail-subcard">
            <h5>모스트 챔피언</h5>
            <div class="detail-list">${topChamps}</div>
          </div>
          <div class="detail-subcard">
            <h5>아군 시너지 &amp; 상대 전적</h5>
            <div class="detail-list">
              ${bestAlly}
              <hr style="border:none;border-top:1px solid var(--border);margin:2px 0;" />
              ${rivalLines}
            </div>
          </div>
        </div>

        <form id="player-profile-form" data-prof-name="${escapeHtml(selected.name)}" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:12.5px;">내전 티어 수동 보정 &amp; 라인별 티어 분리</strong>
            <span style="font-size:11.5px;color:var(--text-muted);">수동 설정 시 자동 계산(최근 10경기 폼+OP점수) 대신 우선 반영됩니다.</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;align-items:end;">
            <label style="display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--text-secondary);">
              <span>기본 수동 티어</span>
              <select id="prof-manual-tier" style="height:30px;font-size:12px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);padding:0 8px;">
                ${tierOpts(prof.manualTier || '', `자동 (${selected.autoTier.short})`)}
              </select>
            </label>
            <label style="display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--text-secondary);">
              <span>세부 레이팅 (선택)</span>
              <input type="number" id="prof-manual-rating" min="700" max="1800" step="10" placeholder="자동 ${selected.autoRating}" value="${prof.manualRating || ''}" style="height:30px;font-size:12px;border-radius:6px;border:1px solid var(--border);background:var(--bg-elevated);color:var(--text-primary);padding:0 8px;" />
            </label>
            ${laneOverrideFields}
          </div>
          <div style="display:flex;justify-content:flex-end;gap:6px;">
            <button type="button" class="btn btn-ghost btn-xs" id="btn-reset-player-profile">자동 계산으로 초기화</button>
            <button type="submit" class="btn btn-primary btn-xs">보정 저장 &amp; 팀에 반영</button>
          </div>
        </form>
      </div>
    `;
  }

  els.recordsViewOverview.innerHTML = `
    ${detailHtml}
    <div class="records-section-card">
      <div class="records-section-head">
        <div>
          <h4>선수별 내전 종합 랭킹 <span style="font-size:11.5px;color:var(--text-secondary);font-weight:500;">(이름 클릭 시 상세 · 티어 보정)</span></h4>
          <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">내전 티어: 누적 승패 + 최근 10경기 폼 + 평균 OP점수 기반 (1티어 1320+ · 2티어 1220+ · 3티어 1120+ · 4티어 ~1119)</div>
        </div>
        <div class="records-filter-row">
          <button type="button" class="btn btn-xs btn-secondary" id="btn-records-sync-tiers" title="전적·수동 보정 티어를 팀 짜기 명단에 반영">팀 짜기에 티어 반영</button>
          <input type="text" id="rec-player-search" placeholder="선수 검색..." value="${escapeHtml(ui.searchPlayer)}" />
          <select id="rec-min-games" title="최소 판수 필터">
            <option value="1" ${ui.minGamesFilter === 1 ? 'selected' : ''}>전체 (1판+)</option>
            <option value="2" ${ui.minGamesFilter === 2 ? 'selected' : ''}>2판 이상</option>
            <option value="3" ${ui.minGamesFilter === 3 ? 'selected' : ''}>3판 이상</option>
            <option value="5" ${ui.minGamesFilter === 5 ? 'selected' : ''}>5판 이상</option>
          </select>
        </div>
      </div>
      <div class="analytics-table-wrap">
        <table class="analytics-table" id="rec-player-table">
          <thead>
            <tr>
              <th data-sort="name">선수${sortArrow('name')}</th>
              <th class="num" data-sort="games">판수${sortArrow('games')}</th>
              <th class="num">전적</th>
              <th class="num" data-sort="winRate">승률${sortArrow('winRate')}</th>
              <th class="num">최근10폼</th>
              <th class="num" data-sort="kda">KDA${sortArrow('kda')}</th>
              <th class="num" data-sort="avgOpScore">평균 OP${sortArrow('avgOpScore')}</th>
              <th class="num" data-sort="avgDmg">평균 딜량${sortArrow('avgDmg')}</th>
              <th class="num" data-sort="mvpCount">MVP${sortArrow('mvpCount')}</th>
              <th>주 라인</th>
              <th>연승/연패</th>
              <th class="num" data-sort="powerRating" title="누적 승패 + 최근 10경기 폼 + OP점수 + 수동 보정">내전 티어${sortArrow('powerRating')}</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRecordsMatchups(summary) {
  if (summary.totalMatches === 0) {
    els.recordsViewMatchups.innerHTML = `<div class="records-section-card empty-state">전적이 쌓이면 맞밸 상대 전적과 아군 듀오 시너지를 분석해줍니다.</div>`;
    return;
  }

  const topAllies = [...summary.allies]
    .filter((x) => x.games >= 2)
    .sort((a, b) => b.wins / b.games - a.wins / a.games || b.games - a.games)
    .slice(0, 12);

  const worstAllies = [...summary.allies]
    .filter((x) => x.games >= 2 && x.wins / x.games < 0.5)
    .sort((a, b) => a.wins / a.games - b.wins / b.games || b.games - a.games)
    .slice(0, 8);

  const topSameLane = [...summary.versus]
    .filter((x) => x.sameLaneGames >= 1)
    .sort((a, b) => b.sameLaneGames - a.sameLaneGames || b.games - a.games)
    .slice(0, 14);

  const topOverallVs = [...summary.versus]
    .filter((x) => x.games >= 2)
    .sort((a, b) => b.games - a.games)
    .slice(0, 12);

  const laneWinCards = LANES.map((lane, idx) => {
    const best = summary.players
      .filter((p) => p.lanes[idx].games >= 2)
      .map((p) => ({ name: p.name, games: p.lanes[idx].games, wins: p.lanes[idx].wins, wr: (p.lanes[idx].wins / p.lanes[idx].games) * 100 }))
      .sort((a, b) => b.wr - a.wr || b.games - a.games)[0];
    return `
      <div class="detail-subcard">
        <h5>${lane.label} 최고 승률 (2판+)</h5>
        ${best ? `<strong>${escapeHtml(best.name)}</strong><div class="kpi-sub">${best.wins}승 ${best.games - best.wins}패 (${Math.round(best.wr)}%)</div>` : `<div class="kpi-sub">데이터 부족</div>`}
      </div>
    `;
  }).join('');

  els.recordsViewMatchups.innerHTML = `
    <div class="records-section-card">
      <div class="records-section-head">
        <h4>라인별 에이스 (2판 이상 기준)</h4>
      </div>
      <div class="player-detail-grid">${laneWinCards}</div>
    </div>

    <div class="insights-grid">
      <div class="records-section-card">
        <div class="records-section-head">
          <h4>같은 팀 꿀조합 (2판 이상)</h4>
        </div>
        ${
          topAllies.length
            ? `<div class="detail-list">
                ${topAllies
                  .map((d) => {
                    const wr = Math.round((d.wins / d.games) * 100);
                    return `<div class="detail-row"><span><strong>${escapeHtml(d.a)}</strong> + <strong>${escapeHtml(d.b)}</strong></span><span>${d.games}판 ${d.wins}승 (${wr}%)</span></div>`;
                  })
                  .join('')}
              </div>`
            : `<div class="kpi-sub">같은 팀으로 2판 이상 플레이한 조합이 아직 없습니다.</div>`
        }
        ${
          worstAllies.length
            ? `<hr style="border:none;border-top:1px solid var(--border);margin:10px 0;" />
               <div style="font-size:12px;font-weight:700;color:var(--danger);margin-bottom:6px;">반전 조합 (승률 50% 미만)</div>
               <div class="detail-list">
                 ${worstAllies
                   .map((d) => `<div class="detail-row"><span>${escapeHtml(d.a)} + ${escapeHtml(d.b)}</span><span>${d.games}판 ${d.wins}승 (${Math.round((d.wins / d.games) * 100)}%)</span></div>`)
                   .join('')}
               </div>`
            : ''
        }
      </div>

      <div class="records-section-card">
        <div class="records-section-head">
          <h4>맞라인 &amp; 상대 라이벌 전적</h4>
        </div>
        ${
          topSameLane.length
            ? `<div style="font-size:12px;font-weight:700;color:var(--gold-bright);margin-bottom:6px;">같은 라인 직접 맞대결</div>
               <div class="detail-list">
                 ${topSameLane
                   .map((m) => `<div class="detail-row"><span><strong>${escapeHtml(m.a)}</strong> vs <strong>${escapeHtml(m.b)}</strong></span><span>${m.aSameLaneWins}승 : ${m.sameLaneGames - m.aSameLaneWins}승 (${m.sameLaneGames}판)</span></div>`)
                   .join('')}
               </div>`
            : `<div class="kpi-sub">맞라인 기록이 없습니다.</div>`
        }
        ${
          topOverallVs.length
            ? `<hr style="border:none;border-top:1px solid var(--border);margin:10px 0;" />
               <div style="font-size:12px;font-weight:700;color:var(--text-secondary);margin-bottom:6px;">전체 상대 전적 (2판 이상)</div>
               <div class="detail-list">
                 ${topOverallVs
                   .map((m) => `<div class="detail-row"><span>${escapeHtml(m.a)} vs ${escapeHtml(m.b)}</span><span>${m.aWins}승 : ${m.bWins}승 (${m.games}판)</span></div>`)
                   .join('')}
               </div>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderRecordsChampions(summary) {
  if (summary.champions.length === 0) {
    els.recordsViewChampions.innerHTML = `<div class="records-section-card empty-state">전적 입력 시 챔피언을 선택하면 픽률, 승률, 평균 KDA, 평균 딜량 통계를 확인할 수 있습니다.</div>`;
    return;
  }

  const sorted = [...summary.champions].sort((a, b) => b.games - a.games || b.winRate - a.winRate);
  const rowsHtml = sorted
    .map((c) => {
      const champ = CHAMPION_MAP[c.champId];
      const name = champ ? champ.name : c.champId;
      const pickRate = summary.totalMatches > 0 ? ((c.games / summary.totalMatches) * 100).toFixed(1) : '0.0';
      const barClass = c.winRate >= 55 ? '' : c.winRate >= 45 ? 'mid' : 'low';
      return `
        <tr>
          <td>
            <div class="champ-stat-cell">
              <img src="${getChampionIconUrl(c.champId)}" alt="${escapeHtml(name)}" loading="lazy" />
              <strong>${escapeHtml(name)}</strong>
            </div>
          </td>
          <td class="num">${c.games}회 (${pickRate}%)</td>
          <td class="num">${c.wins}승 ${c.games - c.wins}패</td>
          <td class="num">
            <div class="winrate-bar-wrap">
              <div class="winrate-bar"><div class="winrate-bar-fill ${barClass}" style="width:${Math.round(c.winRate)}%"></div></div>
              <strong>${c.winRate.toFixed(1)}%</strong>
            </div>
          </td>
          <td class="num">${c.kdaText}</td>
          <td class="num">${c.avgDmg !== null ? c.avgDmg.toLocaleString() : '-'}</td>
        </tr>
      `;
    })
    .join('');

  els.recordsViewChampions.innerHTML = `
    <div class="records-section-card">
      <div class="records-section-head">
        <h4>내전 챔피언 통계 (총 ${sorted.length}종 등장)</h4>
      </div>
      <div class="analytics-table-wrap">
        <table class="analytics-table">
          <thead>
            <tr>
              <th>챔피언</th>
              <th class="num">등장 (픽률)</th>
              <th class="num">승패</th>
              <th class="num">승률</th>
              <th class="num">평균 KDA</th>
              <th class="num">평균 딜량</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRecordsHistory() {
  const query = state.recordsUI.historySearch.trim().toLowerCase();
  const sorted = [...state.records].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const filtered = query
    ? sorted.filter((rec) => {
        if ((rec.label || '').toLowerCase().includes(query) || rec.date.includes(query)) return true;
        return [...rec.blue, ...rec.red].some((p) => {
          const dispName = resolveCanonicalPlayerName(p.name);
          const m = getRosterMemberByName(dispName || p.name);
          const hay = [
            p.name || '',
            dispName || '',
            m?.riotId || '',
            ...(Array.isArray(m?.aliases) ? m.aliases : []),
            p.champId ? CHAMPION_MAP[p.champId]?.name || '' : '',
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(query);
        });
      })
    : sorted;

  const searchBarHtml = `
    <div class="records-section-card" style="padding:10px 12px;">
      <div class="records-section-head" style="margin-bottom:0;">
        <h4>기록된 내전 경기 (${filtered.length} / ${state.records.length}경기)</h4>
        <div class="records-filter-row">
          <input type="text" id="rec-history-search" placeholder="선수, 챔피언, 메모 검색..." value="${escapeHtml(state.recordsUI.historySearch)}" />
        </div>
      </div>
    </div>
  `;

  if (filtered.length === 0) {
    els.recordsViewHistory.innerHTML =
      searchBarHtml +
      `<div class="records-section-card empty-state">${state.records.length === 0 ? '아직 저장된 경기가 없습니다.' : '검색 조건에 맞는 경기가 없습니다.'}</div>`;
    return;
  }

  const cardsHtml = filtered
    .map((rec) => {
      const analysis = analyzeSingleMatch(rec);
      const renderSideBox = (teamKey, isWin, totals) => {
        const lines = rec[teamKey]
          .map((p, idx) => {
            const lane = LANES[idx];
            const champ = p.champId ? CHAMPION_MAP[p.champId] : null;
            const dispName = resolveCanonicalPlayerName(p.name);
            const hasKda = p.kills !== null || p.deaths !== null || p.assists !== null;
            const kdaStr = hasKda ? `${p.kills || 0}/${p.deaths || 0}/${p.assists || 0}` : '-';
            const dmgStr = p.damage !== null ? `${p.damage.toLocaleString()}` : '';
            const isMvp = analysis.mvp && analysis.mvp.team === teamKey && analysis.mvp.laneIdx === idx;
            const isAce = analysis.ace && analysis.ace.team === teamKey && analysis.ace.laneIdx === idx;
            const badge = isMvp ? `<span class="mvp-tag">MVP</span>` : isAce ? `<span class="mvp-tag" style="color:var(--blue-team);border-color:var(--blue-team-border);background:var(--blue-team-bg);">ACE</span>` : '';
            return `
              <div class="history-player-line">
                <span style="color:var(--text-muted);font-size:11px;">${lane.short}</span>
                ${champ ? `<img src="${getChampionIconUrl(champ.id)}" alt="${escapeHtml(champ.name)}" title="${escapeHtml(champ.name)}" loading="lazy" />` : `<div class="history-player-empty-icon">-</div>`}
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${dispName ? escapeHtml(dispName) : '<span style="color:var(--text-muted)">미입력</span>'}${badge}</span>
                <span style="color:var(--text-secondary);font-size:11.5px;">${kdaStr}</span>
                <span style="color:var(--text-muted);font-size:11px;min-width:44px;text-align:right;">${dmgStr}</span>
              </div>
            `;
          })
          .join('');

        return `
          <div class="history-team-box ${teamKey} ${isWin ? 'winner' : ''}">
            <div class="history-team-title">
              <span>${teamKey === 'blue' ? 'BLUE' : 'RED'} ${isWin ? 'WIN' : ''}</span>
              <span>${totals.hasKda ? `${totals.kills}/${totals.deaths}/${totals.assists}` : ''}${totals.hasDamage ? ` · ${totals.damage.toLocaleString()}딜` : ''}</span>
            </div>
            ${lines}
          </div>
        `;
      };

      const mvpName = analysis.mvp ? resolveCanonicalPlayerName(analysis.mvp.name) : '';
      const aceName = analysis.ace ? resolveCanonicalPlayerName(analysis.ace.name) : '';
      const dmgKingName = analysis.topDmg ? resolveCanonicalPlayerName(analysis.topDmg.name) : '';
      const mvpSummary = analysis.mvp ? `MVP: <strong>${escapeHtml(mvpName)}</strong>` : '';
      const aceSummary = analysis.ace ? `패배팀 ACE: <strong>${escapeHtml(aceName)}</strong>` : '';
      const dmgKing = analysis.topDmg ? `최다 딜: <strong>${escapeHtml(dmgKingName)}</strong> (${analysis.topDmg.damage.toLocaleString()})` : '';
      const analysisItems = [mvpSummary, aceSummary, dmgKing].filter(Boolean).join(' · ');
      const sourceBadge =
        rec.source === 'rofl'
          ? `<span class="rofl-source-badge">리플레이</span>`
          : rec.source === 'quick'
          ? `<span class="rofl-source-badge">1클릭</span>`
          : '';

      const hasDetailedStats =
        analysis.blueStats.hasGold ||
        analysis.redStats.hasGold ||
        analysis.blueStats.hasVision ||
        analysis.redStats.hasVision ||
        rec.blue.some((p) => p.items?.some((x) => x > 0) || p.cs !== null || p.dmgTaken !== null) ||
        rec.red.some((p) => p.items?.some((x) => x > 0) || p.cs !== null || p.dmgTaken !== null);
      const isExpanded = Boolean(state.recordsUI.expandedMatchIds[rec.id]);
      const activeMatchTab = state.recordsUI.matchTabById[rec.id] || 'overview';

      const durationLabel = rec.durationSec
        ? `${Math.floor(rec.durationSec / 60)}:${String(rec.durationSec % 60).padStart(2, '0')}`
        : rec.durationMin
        ? `${rec.durationMin}분`
        : '';

      const renderTeamObjSummary = (obj) => {
        if (!obj) return '';
        const parts = [];
        if (obj.dragons) parts.push(`용 ${obj.dragons}`);
        if (obj.barons) parts.push(`바론 ${obj.barons}`);
        if (obj.heralds) parts.push(`전령 ${obj.heralds}`);
        if (obj.turrets) parts.push(`포탑 ${obj.turrets}`);
        return parts.length ? `<span class="history-obj-strip">${parts.join(' · ')}</span>` : '';
      };

      const renderDetailedAnalysis = () => {
        if (!isExpanded) return '';

        const maxDmg = Math.max(1, ...rec.blue.map((p) => p.damage || 0), ...rec.red.map((p) => p.damage || 0));
        const maxTaken = Math.max(1, ...rec.blue.map((p) => p.dmgTaken || 0), ...rec.red.map((p) => p.dmgTaken || 0));
        const maxGold = Math.max(1, ...rec.blue.map((p) => p.gold || 0), ...rec.red.map((p) => p.gold || 0));
        const maxVision = Math.max(1, ...rec.blue.map((p) => p.vision || 0), ...rec.red.map((p) => p.vision || 0));

        const renderTeamTable = (teamKey) => {
          const isWin = (teamKey === 'blue' && rec.winner === 'BLUE') || (teamKey === 'red' && rec.winner === 'RED');
          const totals = teamKey === 'blue' ? analysis.blueStats : analysis.redStats;
          const obj = rec.objectives?.[teamKey];

          const rows = rec[teamKey]
            .map((p, idx) => {
              const lane = LANES[idx];
              const champ = p.champId ? CHAMPION_MAP[p.champId] : null;
              const pm = analysis.playerMetrics?.[teamKey]?.[idx] || {};
              const isMvp = analysis.mvp && analysis.mvp.team === teamKey && analysis.mvp.laneIdx === idx;
              const isAce = analysis.ace && analysis.ace.team === teamKey && analysis.ace.laneIdx === idx;
              const kdaText = p.kills !== null || p.deaths !== null || p.assists !== null ? `${p.kills || 0}/${p.deaths || 0}/${p.assists || 0}` : '-';
              const kdaRatio = p.kills !== null || p.deaths !== null || p.assists !== null ? formatKdaRatio(p.kills || 0, p.deaths || 0, p.assists || 0) : '';
              const opBadgeCls = pm.opScore >= 8 ? 'high' : pm.opScore >= 6 ? 'mid' : 'low';
              const opTag = isMvp
                ? `<span class="op-rank-badge mvp">MVP</span>`
                : isAce
                ? `<span class="op-rank-badge ace">ACE</span>`
                : pm.rank
                ? `<span class="op-rank-badge">${pm.rank}위</span>`
                : '';

              const itemSlots = (p.items || [0, 0, 0, 0, 0, 0, 0])
                .map((itemId, sIdx) =>
                  itemId > 0
                    ? `<img class="match-item-icon ${sIdx === 6 ? 'trinket' : ''}" src="${getItemIconUrl(itemId)}" alt="" loading="lazy" />`
                    : `<span class="match-item-empty ${sIdx === 6 ? 'trinket' : ''}"></span>`
                )
                .join('');

              const badgeChips = (pm.badges || [])
                .slice(0, 2)
                .map((b) => `<span class="match-mini-badge ${b.cls}">${escapeHtml(b.label)}</span>`)
                .join('');

              let metricCols = '';
              if (activeMatchTab === 'overview') {
                const dmgPct = Math.round(((p.damage || 0) / maxDmg) * 100);
                metricCols = `
                  <td class="num">
                    <div class="op-score-cell">
                      ${pm.opScore !== null ? `<span class="op-score-num ${opBadgeCls}">${pm.opScore.toFixed(1)}</span>` : '<span style="color:var(--text-muted)">-</span>'}
                      ${opTag}
                    </div>
                  </td>
                  <td class="num">
                    <div><strong>${kdaText}</strong></div>
                    <div class="sub-stat">${kdaRatio ? `${kdaRatio}:1` : ''}${pm.kp !== null ? ` · 킬관여 ${pm.kp}%` : ''}</div>
                  </td>
                  <td>
                    <div class="dmg-bar-cell">
                      <div class="dmg-bar-top">
                        <span>${p.damage !== null ? p.damage.toLocaleString() : '-'}</span>
                        <span class="sub-stat">${pm.dmgShare !== null ? `${pm.dmgShare}%` : ''}</span>
                      </div>
                      <div class="stat-bar-track"><div class="stat-bar-fill dmg" style="width:${dmgPct}%"></div></div>
                    </div>
                  </td>
                  <td class="num">
                    <div>${p.cs !== null ? `${p.cs}` : '-'}</div>
                    <div class="sub-stat">${pm.cspm !== null ? `분당 ${pm.cspm}` : ''}</div>
                  </td>
                  <td class="num">
                    <div>${p.vision !== null ? `${p.vision}` : '-'}</div>
                    <div class="sub-stat">${p.controlWards !== null ? `제어 ${p.controlWards}` : ''}</div>
                  </td>
                  <td><div class="match-items-row">${itemSlots}</div></td>
                `;
              } else if (activeMatchTab === 'damage') {
                const dmgPct = Math.round(((p.damage || 0) / maxDmg) * 100);
                const takenPct = Math.round(((p.dmgTaken || 0) / maxTaken) * 100);
                const totalDmgSafe = Math.max(1, p.damage || 0);
                const physPct = p.physDmg !== null ? Math.round((p.physDmg / totalDmgSafe) * 100) : 0;
                const magicPct = p.magicDmg !== null ? Math.round((p.magicDmg / totalDmgSafe) * 100) : 0;
                const truePct = Math.max(0, 100 - physPct - magicPct);
                metricCols = `
                  <td>
                    <div class="dmg-bar-cell">
                      <div class="dmg-bar-top">
                        <strong>${p.damage !== null ? p.damage.toLocaleString() : '-'}</strong>
                        <span class="sub-stat">${pm.dpm !== null ? `DPM ${pm.dpm}` : ''}</span>
                      </div>
                      <div class="stat-bar-track"><div class="stat-bar-fill dmg" style="width:${dmgPct}%"></div></div>
                      ${p.physDmg !== null ? `<div class="dmg-type-bar" title="물리 ${physPct}% · 마법 ${magicPct}% · 고정 ${truePct}%"><span class="phys" style="width:${physPct}%"></span><span class="magic" style="width:${magicPct}%"></span><span class="true" style="width:${truePct}%"></span></div>` : ''}
                    </div>
                  </td>
                  <td>
                    <div class="dmg-bar-cell">
                      <div class="dmg-bar-top">
                        <span>${p.dmgTaken !== null ? p.dmgTaken.toLocaleString() : '-'}</span>
                        <span class="sub-stat">${p.dmgMitigated !== null ? `경감 ${p.dmgMitigated.toLocaleString()}` : ''}</span>
                      </div>
                      <div class="stat-bar-track"><div class="stat-bar-fill taken" style="width:${takenPct}%"></div></div>
                    </div>
                  </td>
                  <td class="num">
                    <div>${p.dmgPerGold || pm.dmgPerGold ? `${pm.dmgPerGold}배` : '-'}</div>
                    <div class="sub-stat">${pm.dmgDiff !== null ? `맞라인 ${pm.dmgDiff >= 0 ? '+' : ''}${pm.dmgDiff.toLocaleString()}` : ''}</div>
                  </td>
                  <td class="num">
                    <div>${p.ccTime !== null ? `${p.ccTime}초` : '-'}</div>
                    <div class="sub-stat">${p.turretDmg !== null ? `포탑 ${p.turretDmg.toLocaleString()}` : ''}</div>
                  </td>
                `;
              } else if (activeMatchTab === 'vision') {
                const visPct = Math.round(((p.vision || 0) / maxVision) * 100);
                metricCols = `
                  <td>
                    <div class="dmg-bar-cell">
                      <div class="dmg-bar-top">
                        <strong>${p.vision !== null ? `${p.vision}점` : '-'}</strong>
                        <span class="sub-stat">${pm.kp !== null ? `킬관여 ${pm.kp}%` : ''}</span>
                      </div>
                      <div class="stat-bar-track"><div class="stat-bar-fill vis" style="width:${visPct}%"></div></div>
                    </div>
                  </td>
                  <td class="num">${p.wardsPlaced !== null ? p.wardsPlaced : '-'}</td>
                  <td class="num">${p.wardsKilled !== null ? p.wardsKilled : '-'}</td>
                  <td class="num">${p.controlWards !== null ? p.controlWards : '-'}</td>
                  <td class="num">${p.healAlly !== null || p.shieldAlly !== null ? `${((p.healAlly || 0) + (p.shieldAlly || 0)).toLocaleString()}` : '-'}</td>
                `;
              } else {
                // gold & laning
                const goldPct = Math.round(((p.gold || 0) / maxGold) * 100);
                const diffClass = pm.goldDiff === null ? '' : pm.goldDiff >= 0 ? 'pos' : 'neg';
                metricCols = `
                  <td>
                    <div class="dmg-bar-cell">
                      <div class="dmg-bar-top">
                        <strong>${p.gold !== null ? p.gold.toLocaleString() : '-'}</strong>
                        <span class="sub-stat">${pm.gpm !== null ? `GPM ${pm.gpm}` : ''}</span>
                      </div>
                      <div class="stat-bar-track"><div class="stat-bar-fill gold" style="width:${goldPct}%"></div></div>
                    </div>
                  </td>
                  <td class="num ${diffClass}">${pm.goldDiff !== null ? `${pm.goldDiff >= 0 ? '+' : ''}${pm.goldDiff.toLocaleString()}` : '-'}</td>
                  <td class="num">
                    <div>${p.cs !== null ? p.cs : '-'}</div>
                    <div class="sub-stat">${pm.csDiff !== null ? `(${pm.csDiff >= 0 ? '+' : ''}${pm.csDiff})` : ''}</div>
                  </td>
                  <td class="num">${pm.goldShare !== null ? `${pm.goldShare}%` : '-'}</td>
                  <td class="num">${p.deadSec !== null ? `${p.deadSec}초` : '-'}</td>
                `;
              }

              const dispName = resolveCanonicalPlayerName(p.name);
              const nickHint = getPlayerNickHint(dispName);
              return `
                <tr>
                  <td>
                    <div class="match-player-cell">
                      <span class="lane-mini-tag">${lane.short}</span>
                      ${champ ? `<img class="match-champ-avatar" src="${getChampionIconUrl(champ.id)}" alt="${escapeHtml(champ.name)}" loading="lazy" />` : `<span class="history-player-empty-icon">-</span>`}
                      <div class="match-player-meta">
                        <div class="match-player-name-row">
                          <strong>${dispName ? escapeHtml(dispName) : '미입력'}</strong>${nickHint ? `<span class="rec-lol-nick">${escapeHtml(nickHint)}</span>` : ''}
                          ${p.level ? `<span class="lv-tag">Lv.${p.level}</span>` : ''}
                          ${badgeChips}
                        </div>
                        <div class="sub-stat">${champ ? escapeHtml(champ.name) : '챔피언 미지정'}</div>
                      </div>
                    </div>
                  </td>
                  ${metricCols}
                </tr>
              `;
            })
            .join('');

          const colHeaders =
            activeMatchTab === 'overview'
              ? `<th>소환사</th><th class="num">OP점수</th><th class="num">KDA</th><th>피해량</th><th class="num">CS</th><th class="num">시야</th><th>아이템</th>`
              : activeMatchTab === 'damage'
              ? `<th>소환사</th><th>챔피언 피해량 (물리/마법/고정)</th><th>받은 피해 / 경감</th><th class="num">골드당 딜</th><th class="num">CC / 포탑딜</th>`
              : activeMatchTab === 'vision'
              ? `<th>소환사</th><th>시야 점수</th><th class="num">와드 설치</th><th class="num">와드 제거</th><th class="num">제어와드</th><th class="num">아군 힐/보호막</th>`
              : `<th>소환사</th><th>획득 골드 (GPM)</th><th class="num">맞라인 골드차</th><th class="num">CS (차이)</th><th class="num">골드 비중</th><th class="num">사망 시간</th>`;

          return `
            <div class="match-detail-team ${teamKey}">
              <div class="match-detail-team-head">
                <span>${teamKey === 'blue' ? '블루팀' : '레드팀'} · <strong>${isWin ? '승리' : '패배'}</strong></span>
                <div class="match-detail-team-totals">
                  ${totals.hasKda ? `<span>KDA ${totals.kills}/${totals.deaths}/${totals.assists}</span>` : ''}
                  ${totals.hasGold ? `<span>골드 ${totals.gold.toLocaleString()}</span>` : ''}
                  ${renderTeamObjSummary(obj)}
                </div>
              </div>
              <div class="match-detail-table-wrap">
                <table class="match-detail-table">
                  <thead><tr>${colHeaders}</tr></thead>
                  <tbody>${rows}</tbody>
                </table>
              </div>
            </div>
          `;
        };

        return `
          <div class="match-detail-panel">
            <div class="match-detail-tabs">
              <button type="button" class="match-detail-tab ${activeMatchTab === 'overview' ? 'active' : ''}" data-match-tab="overview" data-rec-id="${rec.id}">종합</button>
              <button type="button" class="match-detail-tab ${activeMatchTab === 'damage' ? 'active' : ''}" data-match-tab="damage" data-rec-id="${rec.id}">딜량 · 전투</button>
              <button type="button" class="match-detail-tab ${activeMatchTab === 'vision' ? 'active' : ''}" data-match-tab="vision" data-rec-id="${rec.id}">시야 · 서포팅</button>
              <button type="button" class="match-detail-tab ${activeMatchTab === 'gold' ? 'active' : ''}" data-match-tab="gold" data-rec-id="${rec.id}">골드 · 라인전</button>
            </div>
            ${renderTeamTable('blue')}
            ${renderTeamTable('red')}
          </div>
        `;
      };

      return `
        <div class="history-match-card ${isExpanded ? 'expanded' : ''}">
          <div class="history-match-head">
            <div class="history-match-meta">
              <span class="winner-pill ${rec.winner === 'BLUE' ? 'blue' : 'red'}">${rec.winner === 'BLUE' ? 'BLUE 승리' : 'RED 승리'}</span>
              ${sourceBadge}
              <strong>${escapeHtml(rec.label || '내전 경기')}</strong>
              <span style="color:var(--text-muted);">${escapeHtml(rec.date)}${durationLabel ? ` · ${durationLabel}` : ''}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-xs" data-rec-action="toggle-detail" data-rec-id="${rec.id}">
                ${isExpanded ? '상세 접기' : hasDetailedStats ? '상세 분석 (OP.GG)' : '상세 보기'}
              </button>
              <button type="button" class="btn btn-secondary btn-xs" data-rec-action="discord" data-rec-id="${rec.id}" title="이 경기 결과/MVP를 Discord로 전송">디코 전송</button>
              <button type="button" class="btn btn-secondary btn-xs" data-rec-action="edit" data-rec-id="${rec.id}">수정</button>
              <button type="button" class="btn btn-danger-ghost btn-xs" data-rec-action="delete" data-rec-id="${rec.id}">삭제</button>
            </div>
          </div>
          <div class="history-match-teams">
            ${renderSideBox('blue', rec.winner === 'BLUE', analysis.blueStats)}
            ${renderSideBox('red', rec.winner === 'RED', analysis.redStats)}
          </div>
          ${analysisItems ? `<div class="match-analysis-banner"><span>${analysisItems}</span></div>` : ''}
          ${renderDetailedAnalysis()}
        </div>
      `;
    })
    .join('');

  els.recordsViewHistory.innerHTML = `${searchBarHtml}<div class="history-match-list">${cardsHtml}</div>`;
}

async function handleRoflFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f && f.name.toLowerCase().endsWith('.rofl'));
  if (files.length === 0) {
    showToast('롤 리플레이(.rofl) 파일을 선택해주세요.', 'error');
    return;
  }

  let parsedCount = 0;
  for (const file of files) {
    try {
      const parsed = await parseRoflFile(file);
      state.recordsUI.roflPending.push(parsed);
      parsedCount++;
    } catch (err) {
      showToast(`${file.name}: ${err.message || '파싱 실패'}`, 'error');
    }
  }

  if (parsedCount > 0) {
    renderRecords();
    showToast(`${parsedCount}개 리플레이(.rofl)를 불러왔습니다! 닉네임을 확인하고 저장하세요.`, 'success');
  }
}

function quickSaveCurrentArenaMatch(winnerSide) {
  if (!state.currentMatch) {
    showToast('먼저 5v5 팀 대진표를 추첨해주세요.', 'error');
    return;
  }

  const fGame = state.fearless.games[state.fearless.currentGameIdx];
  const mapSide = (players, fChamps, fNames) =>
    players.map((p, idx) => {
      const matchedChamp =
        fGame && fNames?.[idx] === p.name && fChamps?.[idx] ? fChamps[idx] : '';
      return {
        name: p.name,
        champId: matchedChamp,
        kills: null,
        deaths: null,
        assists: null,
        damage: null,
      };
    });

  const rec = normalizeRecordEntry({
    id: uid('rec_'),
    date: new Date().toISOString().slice(0, 10),
    label: `내전 #${state.records.length + 1}`,
    durationMin: null,
    winner: winnerSide === 'RED' ? 'RED' : 'BLUE',
    source: 'quick',
    blue: mapSide(state.currentMatch.blue, fGame?.blue, fGame?.blueNames),
    red: mapSide(state.currentMatch.red, fGame?.red, fGame?.redNames),
  });

  if (!rec) return;
  state.records.push(rec);
  saveState();
  renderRightTabs();
  renderRecords();
  showToast(`${winnerSide === 'BLUE' ? 'BLUE' : 'RED'} 승리 전적을 1클릭 저장했습니다!`, 'success');
}

function bindRecordsEvents() {
  // .rofl drag & drop + file browse
  els.btnRoflBrowse.addEventListener('click', (e) => {
    e.stopPropagation();
    els.inputRoflFiles.value = '';
    els.inputRoflFiles.click();
  });

  els.roflDropzone.addEventListener('click', () => {
    els.inputRoflFiles.value = '';
    els.inputRoflFiles.click();
  });

  els.roflDropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      els.inputRoflFiles.value = '';
      els.inputRoflFiles.click();
    }
  });

  els.inputRoflFiles.addEventListener('change', () => {
    if (els.inputRoflFiles.files?.length) {
      handleRoflFiles(els.inputRoflFiles.files);
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    els.roflDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      els.roflDropzone.classList.add('dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evt) => {
    els.roflDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      els.roflDropzone.classList.remove('dragover');
    });
  });

  els.roflDropzone.addEventListener('drop', (e) => {
    const files = e.dataTransfer?.files;
    if (files?.length) handleRoflFiles(files);
  });

  // Quick 1-click Arena record box
  els.quickArenaRecordBox.addEventListener('click', (e) => {
    if (e.target.closest('#btn-quick-win-blue')) {
      quickSaveCurrentArenaMatch('BLUE');
      return;
    }
    if (e.target.closest('#btn-quick-win-red')) {
      quickSaveCurrentArenaMatch('RED');
      return;
    }
    if (e.target.closest('#btn-quick-arena-detail')) {
      openRecordFormWithArena({ switchTab: false });
    }
  });

  // ROFL preview interactions
  els.roflPreviewWrap.addEventListener('input', (e) => {
    const idx = parseInt(e.target.dataset.roflIdx, 10);
    if (!Number.isFinite(idx) || !state.recordsUI.roflPending[idx]) return;
    const item = state.recordsUI.roflPending[idx];

    if (e.target.dataset.roflMeta === 'label') {
      item.label = e.target.value;
      return;
    }

    const teamKey = e.target.dataset.roflTeam;
    const laneIdx = parseInt(e.target.dataset.roflLane, 10);
    const field = e.target.dataset.roflField;
    if (teamKey && Number.isFinite(laneIdx) && field && item[teamKey]?.[laneIdx]) {
      item[teamKey][laneIdx][field] = e.target.value;
    }
  });

  els.roflPreviewWrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rofl-action]');
    if (!btn) return;
    const idx = parseInt(btn.dataset.roflIdx, 10);
    const item = state.recordsUI.roflPending[idx];
    if (!item) return;

    const action = btn.dataset.roflAction;
    if (action === 'discard') {
      state.recordsUI.roflPending.splice(idx, 1);
      renderRecords();
      return;
    }

    if (action === 'swap-names') {
      const blueNames = item.blue.map((p) => p.name);
      const redNames = item.red.map((p) => p.name);
      item.blue.forEach((p, i) => {
        p.name = redNames[i] || '';
      });
      item.red.forEach((p, i) => {
        p.name = blueNames[i] || '';
      });
      renderRoflPreview();
      showToast('블루팀과 레드팀 소환사명을 맞바꿨습니다.');
      return;
    }

    if (action === 'fill-arena') {
      if (!state.currentMatch) {
        showToast('현재 완성된 5v5 대진표가 없습니다.', 'error');
        return;
      }
      state.currentMatch.blue.forEach((p, i) => {
        if (item.blue[i]) item.blue[i].name = p.name;
      });
      state.currentMatch.red.forEach((p, i) => {
        if (item.red[i]) item.red[i].name = p.name;
      });
      renderRoflPreview();
      showToast('현재 5v5 대진표 소환사명을 적용했습니다.', 'success');
      return;
    }

    if (action === 'fill-champs') {
      ['blue', 'red'].forEach((t) => {
        item[t].forEach((p, i) => {
          if (!p.name.trim()) {
            const c = p.champId ? CHAMPION_MAP[p.champId] : null;
            p.name = c ? c.name : `${t === 'blue' ? '블루' : '레드'}${LANES[i].short}`;
          }
        });
      });
      renderRoflPreview();
      showToast('빈 칸을 챔피언 이름으로 채웠습니다.');
      return;
    }

    if (action === 'save') {
      const norm = normalizeRecordEntry({
        id: uid('rec_'),
        date: item.date,
        label: item.label,
        durationSec: item.durationSec,
        durationMin: item.durationMin,
        winner: item.winner,
        source: 'rofl',
        objectives: item.objectives,
        blue: item.blue,
        red: item.red,
      });
      if (!norm) {
        showToast('최소 1명 이상의 소환사명을 입력하거나 "챔피언명 임시채움"을 눌러주세요.', 'error');
        return;
      }
      state.records.push(norm);
      state.recordsUI.roflPending.splice(idx, 1);
      state.recordsUI.expandedMatchIds[norm.id] = true;
      state.recordsUI.subtab = 'history';
      saveState();
      renderRightTabs();
      renderRecords();
      showToast('리플레이(.rofl) 전적이 저장 및 분석되었습니다!', 'success');
    }
  });

  els.btnSendToRecords.addEventListener('click', () => {
    openRecordFormWithArena({ switchTab: true });
  });

  if (els.btnFearlessToRecords) {
    els.btnFearlessToRecords.addEventListener('click', () => {
      openRecordFormWithFearless({ switchTab: true });
    });
  }

  els.btnToggleRecordForm.addEventListener('click', () => {
    state.recordsUI.formOpen = !state.recordsUI.formOpen;
    renderRecords();
  });

  els.btnRfClose.addEventListener('click', () => {
    state.recordsUI.formOpen = false;
    renderRecords();
  });

  els.btnRfFromArena.addEventListener('click', () => {
    openRecordFormWithArena({ switchTab: false });
  });

  if (els.btnRfFromFearless) {
    els.btnRfFromFearless.addEventListener('click', () => {
      openRecordFormWithFearless({ switchTab: false });
    });
  }

  els.btnRfSwapTeams.addEventListener('click', () => {
    const d = state.recordsUI.draft;
    const tmp = d.blue;
    d.blue = d.red;
    d.red = tmp;
    d.winner = d.winner === 'BLUE' ? 'RED' : 'BLUE';
    renderRecordForm();
  });

  els.btnRfReset.addEventListener('click', () => {
    state.recordsUI.draft = createEmptyRecordDraft();
    renderRecordForm();
  });

  els.rfDate.addEventListener('change', () => {
    state.recordsUI.draft.date = els.rfDate.value;
  });
  els.rfLabel.addEventListener('input', () => {
    state.recordsUI.draft.label = els.rfLabel.value;
  });
  els.rfDuration.addEventListener('input', () => {
    state.recordsUI.draft.durationMin = els.rfDuration.value;
  });

  els.rfWinnerGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-winner]');
    if (!btn) return;
    state.recordsUI.draft.winner = btn.dataset.winner;
    renderRecordForm();
  });

  els.rfTeamsGrid.addEventListener('input', (e) => {
    const row = e.target.closest('[data-rf-team]');
    if (!row) return;
    const team = row.dataset.rfTeam;
    const laneIdx = parseInt(row.dataset.rfLane, 10);
    const field = e.target.dataset.rfField;
    if (!field) return;
    state.recordsUI.draft[team][laneIdx][field] = e.target.value;
    if (field === 'name') updateRecordFormLivePreview();
  });

  els.rfTeamsGrid.addEventListener('change', (e) => {
    const row = e.target.closest('[data-rf-team]');
    if (!row) return;
    const team = row.dataset.rfTeam;
    const laneIdx = parseInt(row.dataset.rfLane, 10);
    const field = e.target.dataset.rfField;
    if (!field) return;
    state.recordsUI.draft[team][laneIdx][field] = e.target.value;
    if (field !== 'name' && field !== 'champId') {
      renderRecordForm();
    }
  });

  els.btnRfSave.addEventListener('click', () => {
    const d = state.recordsUI.draft;
    const normalized = normalizeRecordEntry({
      id: d.editingId || uid('rec_'),
      date: d.date,
      label: d.label,
      durationMin: d.durationMin,
      winner: d.winner,
      blue: d.blue,
      red: d.red,
    });

    if (!normalized) {
      showToast('최소 한 명 이상의 소환사명을 입력해주세요.', 'error');
      return;
    }

    if (d.editingId) {
      const idx = state.records.findIndex((r) => r.id === d.editingId);
      if (idx !== -1) {
        normalized.createdAt = state.records[idx].createdAt;
        state.records[idx] = normalized;
      } else {
        state.records.push(normalized);
      }
      showToast('경기 전적을 수정했습니다.', 'success');
    } else {
      state.records.push(normalized);
      showToast('새 내전 전적이 저장되었습니다!', 'success');
    }

    state.recordsUI.draft = createEmptyRecordDraft();
    state.recordsUI.formOpen = false;
    saveState();
    renderRightTabs();
    renderRecords();
  });

  els.recordsSubtabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-subtab]');
    if (!btn) return;
    state.recordsUI.subtab = btn.dataset.subtab;
    renderRecords();
  });

  // Overview table interactions (sort, filter, player drill-down)
  els.recordsViewOverview.addEventListener('click', (e) => {
    const sortTh = e.target.closest('[data-sort]');
    if (sortTh) {
      const key = sortTh.dataset.sort;
      if (state.recordsUI.sortKey === key) {
        state.recordsUI.sortDir = state.recordsUI.sortDir === 'desc' ? 'asc' : 'desc';
      } else {
        state.recordsUI.sortKey = key;
        state.recordsUI.sortDir = key === 'name' ? 'asc' : 'desc';
      }
      renderRecordsOverview(buildAnalyticsSummary());
      return;
    }

    const playerBtn = e.target.closest('[data-select-player]');
    if (playerBtn) {
      const name = playerBtn.dataset.selectPlayer;
      state.recordsUI.selectedPlayer = state.recordsUI.selectedPlayer === name ? null : name;
      renderRecordsOverview(buildAnalyticsSummary());
      return;
    }

    if (e.target.closest('#btn-close-player-detail')) {
      state.recordsUI.selectedPlayer = null;
      renderRecordsOverview(buildAnalyticsSummary());
      return;
    }

    if (e.target.closest('#btn-records-sync-tiers')) {
      if (isNoTierMode()) {
        state.settings.balanceMode = 'LANE_MATCH';
      }
      syncPlayersWithRecordTiers();
      return;
    }

    if (e.target.closest('#btn-reset-player-profile')) {
      const form = document.getElementById('player-profile-form');
      const name = form?.dataset.profName;
      if (name && state.tierProfiles[name]) {
        delete state.tierProfiles[name];
        saveState();
        syncPlayersWithRecordTiers({ silent: true });
        renderRecordsOverview(buildAnalyticsSummary());
        showToast(`${name}의 수동 보정을 초기화하고 자동 계산으로 되돌렸습니다.`);
      }
    }
  });

  els.recordsViewOverview.addEventListener('submit', (e) => {
    const form = e.target.closest('#player-profile-form');
    if (!form) return;
    e.preventDefault();
    const name = form.dataset.profName;
    if (!name) return;

    const manualTier = document.getElementById('prof-manual-tier')?.value || '';
    const manualRatingRaw = document.getElementById('prof-manual-rating')?.value || '';
    const manualRating = manualRatingRaw !== '' && Number.isFinite(Number(manualRatingRaw)) ? Number(manualRatingRaw) : null;
    const laneTiers = {};
    form.querySelectorAll('[data-prof-lane]').forEach((sel) => {
      if (sel.value) laneTiers[sel.dataset.profLane] = sel.value;
    });

    if (!manualTier && manualRating === null && Object.keys(laneTiers).length === 0) {
      delete state.tierProfiles[name];
    } else {
      state.tierProfiles[name] = {
        manualTier,
        manualRating,
        laneTiers,
      };
    }

    saveState();
    syncPlayersWithRecordTiers({ silent: true });
    renderRecordsOverview(buildAnalyticsSummary());
    showToast(`${name}의 티어 수동 보정 및 라인별 티어를 저장했습니다!`, 'success');
  });

  els.recordsViewOverview.addEventListener('input', (e) => {
    if (e.target.id === 'rec-player-search') {
      state.recordsUI.searchPlayer = e.target.value;
      const pos = e.target.selectionStart;
      renderRecordsOverview(buildAnalyticsSummary());
      const nextInput = document.getElementById('rec-player-search');
      if (nextInput) {
        nextInput.focus();
        if (pos !== null) nextInput.setSelectionRange(pos, pos);
      }
    }
  });

  els.recordsViewOverview.addEventListener('change', (e) => {
    if (e.target.id === 'rec-min-games') {
      state.recordsUI.minGamesFilter = parseInt(e.target.value, 10) || 1;
      renderRecordsOverview(buildAnalyticsSummary());
    }
  });

  // History view interactions (search, edit, delete)
  els.recordsViewHistory.addEventListener('input', (e) => {
    if (e.target.id === 'rec-history-search') {
      state.recordsUI.historySearch = e.target.value;
      const pos = e.target.selectionStart;
      renderRecordsHistory();
      const nextInput = document.getElementById('rec-history-search');
      if (nextInput) {
        nextInput.focus();
        if (pos !== null) nextInput.setSelectionRange(pos, pos);
      }
    }
  });

  els.recordsViewHistory.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-match-tab]');
    if (tabBtn) {
      const recId = tabBtn.dataset.recId;
      if (recId) {
        state.recordsUI.matchTabById[recId] = tabBtn.dataset.matchTab;
        renderRecordsHistory();
      }
      return;
    }

    const btn = e.target.closest('[data-rec-action]');
    if (!btn) return;
    const action = btn.dataset.recAction;
    const id = btn.dataset.recId;
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;

    if (action === 'toggle-detail') {
      state.recordsUI.expandedMatchIds[id] = !state.recordsUI.expandedMatchIds[id];
      renderRecordsHistory();
      return;
    }

    if (action === 'discord') {
      const payload = buildMatchRecordDiscordPayload(rec);
      sendDiscordWebhook(payload);
      return;
    }

    if (action === 'delete') {
      state.records = state.records.filter((r) => r.id !== id);
      saveState();
      renderRightTabs();
      renderRecords();
      showToast('경기 기록을 삭제했습니다.');
    } else if (action === 'edit') {
      const toDraftSide = (side) =>
        side.map((p) => ({
          name: p.name || '',
          champId: p.champId || '',
          kills: p.kills !== null ? String(p.kills) : '',
          deaths: p.deaths !== null ? String(p.deaths) : '',
          assists: p.assists !== null ? String(p.assists) : '',
          damage: p.damage !== null ? String(p.damage) : '',
        }));

      state.recordsUI.draft = {
        editingId: rec.id,
        date: rec.date,
        label: rec.label || '',
        durationMin: rec.durationMin !== null ? String(rec.durationMin) : '',
        winner: rec.winner,
        blue: toDraftSide(rec.blue),
        red: toDraftSide(rec.red),
      };
      state.recordsUI.formOpen = true;
      renderRecords();
      els.recordFormCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  // Export / Import / Clear
  els.btnRecordsExport.addEventListener('click', () => {
    if (state.records.length === 0) {
      showToast('내보낼 전적 데이터가 없습니다.', 'error');
      return;
    }
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      records: state.records,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lol-custom-records-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${state.records.length}경기 전적을 JSON 파일로 내보냈습니다.`, 'success');
  });

  els.btnRecordsImport.addEventListener('click', () => {
    els.inputRecordsImport.value = '';
    els.inputRecordsImport.click();
  });

  els.inputRecordsImport.addEventListener('change', async () => {
    const file = els.inputRecordsImport.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawArr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : null;
      if (!rawArr) {
        showToast('올바른 전적 백업 파일 형식이 아닙니다.', 'error');
        return;
      }
      const existingIds = new Set(state.records.map((r) => r.id));
      let imported = 0;
      for (const item of rawArr) {
        const norm = normalizeRecordEntry(item);
        if (norm && !existingIds.has(norm.id)) {
          state.records.push(norm);
          existingIds.add(norm.id);
          imported++;
        }
      }
      saveState();
      renderRightTabs();
      renderRecords();
      showToast(`${imported}경기를 불러왔습니다!`, 'success');
    } catch (_) {
      showToast('파일을 읽는 중 오류가 발생했습니다.', 'error');
    }
  });
}

// =========================================================
// Cloud DB Sync (Firebase RTDB / Supabase), Share Links & Discord Webhook
// =========================================================

function renderSyncStatusUI() {
  if (!els.syncStatusDot || !els.syncStatusLabel) return;
  const c = state.cloud;
  els.syncStatusDot.className = 'sync-dot';
  if (c.provider === 'none' || !c.url) {
    els.syncStatusDot.classList.add('offline');
    els.syncStatusLabel.textContent = 'DB';
    return;
  }
  const provName = c.provider === 'firebase' ? 'FB' : 'SB';
  if (c.status === 'syncing') {
    els.syncStatusDot.classList.add('syncing');
    els.syncStatusLabel.textContent = `${provName} 동기화`;
  } else if (c.status === 'error') {
    els.syncStatusDot.classList.add('error');
    els.syncStatusLabel.textContent = `${provName} 오류`;
  } else if (c.status === 'connected') {
    els.syncStatusDot.classList.add('online');
    els.syncStatusLabel.textContent = `${provName} 연결`;
  } else {
    els.syncStatusDot.classList.add('offline');
    els.syncStatusLabel.textContent = `${provName} 대기`;
  }
}

function renderSyncModal() {
  const c = state.cloud;
  if (els.syncProviderGroup) {
    els.syncProviderGroup.querySelectorAll('[data-provider]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.provider === c.provider);
    });
  }
  const isNone = c.provider === 'none';
  if (els.syncFieldsWrap) els.syncFieldsWrap.classList.toggle('hidden', isNone);
  if (els.syncKeyWrap) els.syncKeyWrap.classList.toggle('hidden', c.provider !== 'supabase');
  if (els.syncUrlLabel) {
    els.syncUrlLabel.textContent = c.provider === 'firebase' ? 'Firebase RTDB URL' : 'Supabase Project URL';
  }
  if (els.syncInputUrl) {
    els.syncInputUrl.placeholder =
      c.provider === 'firebase' ? 'https://my-app-default-rtdb.firebaseio.com' : 'https://xxxx.supabase.co';
    els.syncInputUrl.value = c.url || '';
  }
  if (els.syncInputKey) els.syncInputKey.value = c.key || '';
  if (els.syncInputRoom) els.syncInputRoom.value = c.roomId || 'main';

  if (els.syncSetupGuide) {
    if (c.provider === 'firebase') {
      els.syncSetupGuide.innerHTML =
        '<strong>Firebase RTDB 무료 설정 (1분):</strong> Firebase 콘솔 → Realtime Database 만들기(테스트 모드 또는 공개 규칙) → <code>https://...firebaseio.com</code> 주소 붙여넣기 후 연결.';
    } else if (c.provider === 'supabase') {
      els.syncSetupGuide.innerHTML =
        '<strong>Supabase 무료 설정:</strong> SQL Editor에서 <code>create table if not exists lol_rooms (id text primary key, payload jsonb, updated_at bigint);</code> 실행 및 RLS 허용 정책 추가 후 Project URL과 Anon Key 입력.';
    } else {
      els.syncSetupGuide.innerHTML =
        'Firebase 또는 Supabase를 선택하면 모든 친구가 같은 전적·티어 랭킹·하드 피어리스를 실시간으로 공유합니다.';
    }
  }

  if (els.syncModalStatePill) {
    if (isNone) els.syncModalStatePill.textContent = '미연결';
    else if (c.status === 'connected') {
      const t = c.lastSyncAt ? new Date(c.lastSyncAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
      els.syncModalStatePill.textContent = `연결됨${t ? ` (${t})` : ''}`;
    } else if (c.status === 'error') {
      els.syncModalStatePill.textContent = '연결 오류';
    } else {
      els.syncModalStatePill.textContent = '설정 대기';
    }
  }

  if (els.inputDiscordWebhook) els.inputDiscordWebhook.value = c.discordWebhook || '';
  if (els.discordStatusPill) {
    els.discordStatusPill.textContent = c.discordWebhook ? '웹훅 연결됨' : '미설정';
  }
  renderSyncStatusUI();
}

function buildCloudPayload() {
  return {
    version: 2,
    updatedAt: state.cloud.updatedAt || Date.now(),
    players: state.players,
    pairs: state.pairs,
    roster: state.roster,
    tierProfiles: state.tierProfiles,
    settings: state.settings,
    fearless: state.fearless,
    records: state.records,
    currentMatch: state.currentMatch,
  };
}

function applyCloudPayload(data) {
  if (!data || typeof data !== 'object') return false;
  if (Array.isArray(data.players)) state.players = data.players.map(migratePlayerTierObj);
  if (Array.isArray(data.pairs)) state.pairs = data.pairs;
  if (Array.isArray(data.roster)) state.roster = data.roster.map(migratePlayerTierObj);
  if (data.tierProfiles && typeof data.tierProfiles === 'object') state.tierProfiles = data.tierProfiles;
  if (data.settings && typeof data.settings === 'object') state.settings = { ...state.settings, ...data.settings };
  if (data.fearless && typeof data.fearless === 'object') {
    state.fearless = normalizeFearlessState(data.fearless, { keepView: true });
  }
  if (Array.isArray(data.records)) state.records = data.records.map(normalizeRecordEntry).filter(Boolean);
  if (data.currentMatch && Array.isArray(data.currentMatch.blue) && Array.isArray(data.currentMatch.red)) {
    state.currentMatch = {
      ...data.currentMatch,
      blue: data.currentMatch.blue.map(migratePlayerTierObj),
      red: data.currentMatch.red.map(migratePlayerTierObj),
    };
    state.currentMatch.metrics = computeMatchMetrics(state.currentMatch.blue, state.currentMatch.red);
  }
  if (Number.isFinite(Number(data.updatedAt))) {
    state.cloud.updatedAt = Number(data.updatedAt);
  }
  saveState({ skipCloud: true });
  renderAll();
  return true;
}

function isCloudConfigured() {
  const c = state.cloud;
  if (!c || c.provider === 'none' || !c.url) return false;
  if (c.provider === 'supabase' && !c.key) return false;
  return true;
}

function sanitizeRoomKey(roomId) {
  return String(roomId || 'main').trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'main';
}

async function pushToCloud({ silent = true } = {}) {
  if (!isCloudConfigured()) return false;
  const c = state.cloud;
  const room = sanitizeRoomKey(c.roomId);
  c.status = 'syncing';
  renderSyncStatusUI();

  try {
    c.updatedAt = Date.now();
    const payload = buildCloudPayload();
    if (c.provider === 'firebase') {
      const endpoint = `${c.url.replace(/\/+$/, '')}/lol_rooms/${encodeURIComponent(room)}.json`;
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } else if (c.provider === 'supabase') {
      const endpoint = `${c.url.replace(/\/+$/, '')}/rest/v1/lol_rooms?on_conflict=id`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: c.key,
          Authorization: `Bearer ${c.key}`,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({ id: room, payload, updated_at: c.updatedAt }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    }
    c.status = 'connected';
    c.lastSyncAt = Date.now();
    saveState({ skipCloud: true });
    renderSyncStatusUI();
    if (!silent) showToast('공유 DB에 현재 상태를 업로드했습니다!', 'success');
    return true;
  } catch (err) {
    c.status = 'error';
    renderSyncStatusUI();
    if (!silent) showToast(`DB 업로드 실패: ${err.message || '설정/권한을 확인하세요.'}`, 'error');
    return false;
  }
}

async function pullFromCloud({ silent = true, pushIfEmpty = false } = {}) {
  if (!isCloudConfigured()) return false;
  const c = state.cloud;
  const room = sanitizeRoomKey(c.roomId);
  c.status = 'syncing';
  renderSyncStatusUI();

  try {
    let remote = null;
    if (c.provider === 'firebase') {
      const endpoint = `${c.url.replace(/\/+$/, '')}/lol_rooms/${encodeURIComponent(room)}.json`;
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      remote = await res.json();
    } else if (c.provider === 'supabase') {
      const endpoint = `${c.url.replace(/\/+$/, '')}/rest/v1/lol_rooms?id=eq.${encodeURIComponent(room)}&select=payload,updated_at`;
      const res = await fetch(endpoint, {
        headers: {
          apikey: c.key,
          Authorization: `Bearer ${c.key}`,
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      remote = Array.isArray(rows) && rows[0] ? rows[0].payload : null;
    }

    if (!remote) {
      if (pushIfEmpty) {
        await pushToCloud({ silent: true });
      } else {
        c.status = 'connected';
        c.lastSyncAt = Date.now();
        renderSyncStatusUI();
      }
      if (!silent) showToast('공유 DB에 연결되었습니다 (초기 방 생성 완료).', 'success');
      return true;
    }

    const remoteTs = Number(remote.updatedAt) || 0;
    const localTs = Number(c.updatedAt) || 0;
    if (!silent || remoteTs > localTs || (localTs === 0 && remoteTs > 0)) {
      applyCloudPayload(remote);
      if (!silent) showToast('공유 DB에서 최신 데이터를 불러왔습니다!', 'success');
    }

    c.status = 'connected';
    c.lastSyncAt = Date.now();
    saveState({ skipCloud: true });
    renderSyncStatusUI();
    return true;
  } catch (err) {
    c.status = 'error';
    renderSyncStatusUI();
    if (!silent) showToast(`DB 연결 실패: ${err.message || 'URL/규칙을 확인하세요.'}`, 'error');
    return false;
  }
}

function scheduleCloudPush() {
  if (!isCloudConfigured()) return;
  state.cloud.updatedAt = Date.now();
  if (cloudPushTimer) clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(() => {
    pushToCloud({ silent: true });
  }, 1200);
}

function startCloudAutoSync() {
  if (cloudPullTimer) clearInterval(cloudPullTimer);
  if (!isCloudConfigured()) return;
  cloudPullTimer = setInterval(() => {
    pullFromCloud({ silent: true, pushIfEmpty: false });
  }, 20000);
}

function encodeShareBase64(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeShareBase64(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function copyShareSnapshotLink() {
  const snap = {
    v: 1,
    currentMatch: state.currentMatch
      ? {
          blue: state.currentMatch.blue.map((p) => ({
            id: p.id,
            name: p.name,
            tier: p.tier,
            mmr: p.mmr,
            laneTiers: p.laneTiers || {},
            roles: p.roles || [],
            fixTeam: p.fixTeam || 'NONE',
            fixLane: p.fixLane || 'NONE',
          })),
          red: state.currentMatch.red.map((p) => ({
            id: p.id,
            name: p.name,
            tier: p.tier,
            mmr: p.mmr,
            laneTiers: p.laneTiers || {},
            roles: p.roles || [],
            fixTeam: p.fixTeam || 'NONE',
            fixLane: p.fixLane || 'NONE',
          })),
        }
      : null,
    fearless: state.fearless,
    settings: state.settings,
  };
  try {
    const encoded = encodeShareBase64(snap);
    const url = `${window.location.origin}${window.location.pathname}#share=${encoded}`;
    await navigator.clipboard.writeText(url);
    showToast('현재 대진표 + 피어리스 공유 링크를 복사했습니다!', 'success');
  } catch (_) {
    showToast('스냅샷 링크 생성 또는 복사에 실패했습니다.', 'error');
  }
}

async function copyDbInviteLink() {
  const c = state.cloud;
  if (!isCloudConfigured()) {
    showToast('먼저 Firebase 또는 Supabase DB를 연결해주세요.', 'error');
    return;
  }
  const invite = {
    provider: c.provider,
    url: c.url,
    key: c.key || '',
    roomId: c.roomId || 'main',
  };
  try {
    const encoded = encodeShareBase64(invite);
    const link = `${window.location.origin}${window.location.pathname}#db=${encoded}`;
    await navigator.clipboard.writeText(link);
    showToast('공유 DB 방 초대 링크를 복사했습니다! 친구에게 공유하세요.', 'success');
  } catch (_) {
    showToast('초대 링크 복사에 실패했습니다.', 'error');
  }
}

function checkIncomingShareParams() {
  try {
    const hash = window.location.hash || '';
    if (hash.startsWith('#db=')) {
      const cfg = decodeShareBase64(hash.slice(4));
      if (cfg && cfg.provider && cfg.url) {
        state.cloud.provider = cfg.provider;
        state.cloud.url = cfg.url;
        state.cloud.key = cfg.key || '';
        state.cloud.roomId = cfg.roomId || 'main';
        saveState({ skipCloud: true });
        history.replaceState(null, '', window.location.pathname + window.location.search);
        pullFromCloud({ silent: false, pushIfEmpty: false }).then((ok) => {
          if (ok) startCloudAutoSync();
        });
        return;
      }
    }
    if (hash.startsWith('#share=')) {
      const snap = decodeShareBase64(hash.slice(7));
      if (snap && snap.v === 1) {
        if (snap.settings) state.settings = { ...state.settings, ...snap.settings };
        if (snap.fearless) state.fearless = normalizeFearlessState(snap.fearless, { keepView: true });
        if (snap.currentMatch && Array.isArray(snap.currentMatch.blue) && Array.isArray(snap.currentMatch.red)) {
          const all = [...snap.currentMatch.blue, ...snap.currentMatch.red].map((p) => ({
            ...migratePlayerTierObj(p),
            active: true,
          }));
          if (all.length === 10) {
            state.players = all;
            state.currentMatch = {
              blue: all.slice(0, 5),
              red: all.slice(5, 10),
              metrics: computeMatchMetrics(all.slice(0, 5), all.slice(5, 10)),
            };
          }
        }
        saveState({ skipCloud: true });
        renderAll();
        history.replaceState(null, '', window.location.pathname + window.location.search);
        showToast('공유된 대진표·피어리스 스냅샷을 불러왔습니다!', 'success');
      }
    }
  } catch (_) {
    // Ignore malformed hash
  }
}

async function sendDiscordWebhook(payload) {
  const hook = (state.cloud.discordWebhook || '').trim();
  if (!hook) {
    showToast('먼저 상단 "동기화 · 웹훅" 버튼에서 Discord 웹훅 URL을 설정해주세요.', 'error');
    if (els.btnOpenSync) {
      renderSyncModal();
      document.getElementById('modal-sync')?.classList.remove('hidden');
    }
    return false;
  }
  try {
    const res = await fetch(hook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    showToast('Discord 채널로 전송했습니다!', 'success');
    return true;
  } catch (err) {
    showToast(`Discord 전송 실패: ${err.message || '웹훅 URL을 확인하세요.'}`, 'error');
    return false;
  }
}

function buildArenaDiscordPayload() {
  if (!state.currentMatch) {
    showToast('먼저 5v5 팀을 추첨해주세요.', 'error');
    return null;
  }
  const { blue, red, metrics } = state.currentMatch;
  const hideTier = isNoTierMode();
  const fmtPlayer = (p, idx) => {
    const lane = LANES[idx];
    const tId = state.settings.useLaneTiers
      ? state.tierProfiles[p.name?.trim()]?.laneTiers?.[lane.id] || p.laneTiers?.[lane.id] || p.tier
      : p.tier;
    const tShort = TIER_MAP[tId]?.short || '';
    const mmr = getPlayerEffectiveMmr(p, lane.id);
    return hideTier ? `\`${lane.short}\` **${p.name}**` : `\`${lane.short}\` **${p.name}** (${tShort} · ${mmr})`;
  };

  const blueLines = blue.map(fmtPlayer).join('\n');
  const redLines = red.map(fmtPlayer).join('\n');
  const desc = hideTier
    ? `모드: ${state.settings.balanceMode === 'RANDOM' ? '완전 랜덤' : `직접 맞밸 (${metrics.pairsSplit}/${metrics.totalPairs})`}`
    : `밸런스 등급 **${metrics.grade}** · 총합 차이 **${metrics.teamDiff}** (블루 ${metrics.blueTotal} vs 레드 ${metrics.redTotal})`;

  return {
    embeds: [
      {
        title: '롤 5v5 내전 대진표',
        description: desc,
        color: 2447295,
        fields: [
          { name: 'BLUE TEAM', value: blueLines, inline: true },
          { name: 'RED TEAM', value: redLines, inline: true },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

function buildFearlessDiscordPayload() {
  const gameIdx = state.fearless.currentGameIdx;
  const priorExcluded = getPriorExcludedMap(gameIdx);
  const exemptNames = [...getFearlessExemptSet()]
    .map((cid) => CHAMPION_MAP[cid]?.name)
    .filter(Boolean);

  let excludedText = '없음';
  if (priorExcluded.size > 0) {
    const grouped = new Map();
    for (const [cid, info] of priorExcluded.entries()) {
      const c = CHAMPION_MAP[cid];
      if (!c) continue;
      if (!grouped.has(info.gameNum)) grouped.set(info.gameNum, []);
      grouped.get(info.gameNum).push(c.name);
    }
    excludedText = [...grouped.entries()].map(([g, list]) => `**${g}G**: ${list.join(', ')}`).join('\n');
  }

  const cur = state.fearless.games[gameIdx];
  const bluePicks = cur.blue.map((cid, i) => `\`${LANES[i].short}\` ${cid ? CHAMPION_MAP[cid]?.name : '-'}`).join(' / ');
  const redPicks = cur.red.map((cid, i) => `\`${LANES[i].short}\` ${cid ? CHAMPION_MAP[cid]?.name : '-'}`).join(' / ');

  return {
    embeds: [
      {
        title: `하드 피어리스 현황 (${gameIdx + 1}/${state.fearless.totalGames}게임)`,
        description: exemptNames.length ? `**피어리스 면제**: ${exemptNames.join(', ')}` : '면제 챔피언 없음',
        color: 15548997,
        fields: [
          { name: `제외 챔피언 (${priorExcluded.size}개)`, value: excludedText },
          { name: 'BLUE', value: bluePicks, inline: false },
          { name: 'RED', value: redPicks, inline: false },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

function buildMatchRecordDiscordPayload(rec) {
  const analysis = analyzeSingleMatch(rec);
  const winLabel = rec.winner === 'BLUE' ? 'BLUE 승리' : 'RED 승리';
  const fmtSide = (sideKey) =>
    rec[sideKey]
      .map((p, idx) => {
        const lane = LANES[idx].short;
        const cName = p.champId && CHAMPION_MAP[p.champId] ? CHAMPION_MAP[p.champId].name : '-';
        const kda = p.kills !== null ? ` (${p.kills}/${p.deaths ?? 0}/${p.assists ?? 0})` : '';
        const disp = p.name ? resolveCanonicalPlayerName(p.name) : '미입력';
        return `\`${lane}\` **${disp}** · ${cName}${kda}`;
      })
      .join('\n');

  const highlights = [];
  if (analysis.mvp) highlights.push(`**MVP**: ${resolveCanonicalPlayerName(analysis.mvp.name)} (OP ${analysis.mvp.opScore?.toFixed(1) || '-'})`);
  if (analysis.ace) highlights.push(`**패배팀 ACE**: ${resolveCanonicalPlayerName(analysis.ace.name)} (OP ${analysis.ace.opScore?.toFixed(1) || '-'})`);
  if (analysis.topDmg?.damage) highlights.push(`**최다 딜량**: ${resolveCanonicalPlayerName(analysis.topDmg.name)} (${analysis.topDmg.damage.toLocaleString()})`);

  return {
    embeds: [
      {
        title: `${rec.label || '내전 경기'} — ${winLabel}`,
        description: `${rec.date}${rec.durationMin ? ` · ${rec.durationMin}분` : ''}${highlights.length ? `\n${highlights.join(' | ')}` : ''}`,
        color: rec.winner === 'BLUE' ? 2447295 : 14563390,
        fields: [
          { name: 'BLUE', value: fmtSide('blue'), inline: true },
          { name: 'RED', value: fmtSide('red'), inline: true },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

// =========================================================
// Bootstrap
// =========================================================
loadState();
initTierSelect();
initInputRoleChips();
initRosterFormOptions();
bindEvents();
renderAll();
checkIncomingShareParams();
if (isCloudConfigured()) {
  pullFromCloud({ silent: true, pushIfEmpty: false }).then((ok) => {
    if (ok) startCloudAutoSync();
  });
}
