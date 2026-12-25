/**
 * @name Hex-AutoRuneImporter
 * @version 3.0.0
 * @author Triggered0
 * @description Imports rune pages, summoner spells and item sets in champ select from real OP.GG and U.GG statistics or Riot's recommended pages, through a draggable build selector widget.
 * @link https://github.com/Triggered0/Hex-Manager
 */
import Utils, { t } from '../core/utils.js';
import {
    OPGG_CHAMPION_LIST_URL,
    UGG_VERSIONS_URL,
    normalizePosition,
    opggBuildUrl,
    opggMainPosition,
    opggModeUrl,
    parseOpgg,
    parseRiotRecommended,
    parseUgg,
    parseUggBuilds,
    uggBuildUrl,
    uggBuildsUrl,
    uggMainPosition,
    uggPatches
} from './autoRune/sources.js';
import { ARAMGG_CONFIG_URL, aramggUrl, parseAramggItemBuilds, parseOpggAramItemBuilds, parseOpggItemBuilds, parseUggItemBuild } from './autoRune/itemBuilds.js';
import { isItemMode, isOlderPatch, modeHasRunes, modeMapId, modeSources, resolveMode } from './autoRune/modes.js';

const MODULE_KEY = 'autoRuneImporter';

// State & QoL Settings
let isEnabled = true;
let autoApplyOnLock = false;
let importSpells = true;
let importItemSets = true;
let flashKeyPreference = 'D'; // 'D' | 'F' | 'keep'
let defaultSource = 'opgg';
let enabledSources = ['opgg', 'ugg', 'riot'];
let showWidget = true;

// QoL Options
let widgetScale = 1.0; // 0.85 | 1.0 | 1.15
let widgetOpacity = 0.96; // 0.60 - 1.0
let autoCollapseOnApply = false;
let playApplySound = true;
let junglerSmiteHandling = true;
// The user's own aramgg key; unlocks Mayhem item statistics. Never logged or rendered.
let aramggKey = '';
let aramModeHandling = true;
let savedPosition = null; // { h: 'left'|'right', v: 'top'|'bottom', x, y }: px gaps to those two window edges

let sessionUnsub = null;
let gameflowUnsub = null;
let currentChampionId = 0;
let currentPosition = '';
let currentQueueId = 0;
let currentGameMode = '';
// The resolved mode of the latest game that had one (see modes.js).
let currentMode = null;
let queueInfoPromise = Promise.resolve();
let activeSource = 'opgg';
let currentBuilds = [];
let currentNotices = [];
// Runes and item-only builds are applied independently, so URF can have one of each.
let appliedIds = {};
// Champion the current game was auto-applied for; ARAM rerolls and swaps change it after lock.
let autoAppliedChampionId = 0;
let lastGameId = null;
let widgetElement = null;
let isWidgetCollapsed = false;
let currentPhase = null;

// In-memory runtime cache for the entire client session
const buildsCache = new Map();
// The same results across client restarts, unprocessed, in the module's store.
const BUILD_CACHE = 'buildCache';
const BUILD_CACHE_VERSION = 1;
const BUILD_CACHE_MAX = 150;
const BUILD_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// Style definitions & Metadata
const PERK_STYLES = {
    8000: { id: 8000, name: 'Precision', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7201_Precision.png', color: '#c8aa6e' },
    8100: { id: 8100, name: 'Domination', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7200_Domination.png', color: '#d92323' },
    8200: { id: 8200, name: 'Sorcery', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7202_Sorcery.png', color: '#6c80ff' },
    8300: { id: 8300, name: 'Inspiration', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7203_Whimsy.png', color: '#49b5c6' },
    8400: { id: 8400, name: 'Resolve', iconPath: '/lol-game-data/assets/v1/perk-images/Styles/7204_Resolve.png', color: '#a1d354' }
};

function getKeystoneInfo(perkId, fallbackStyleId) {
    const perk = perksById.get(Number(perkId));
    return {
        id: Number(perkId) || 0,
        name: perk?.name || 'Keystone',
        icon: perk?.iconPath || getStyleInfo(fallbackStyleId).iconPath || ''
    };
}

const SUMMONER_SPELLS = {
    1: { id: 1, name: 'Cleanse', icon: '/lol-game-data/assets/v1/summoner-spells/1.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerBoost.png' },
    3: { id: 3, name: 'Exhaust', icon: '/lol-game-data/assets/v1/summoner-spells/3.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerExhaust.png' },
    4: { id: 4, name: 'Flash', icon: '/lol-game-data/assets/v1/summoner-spells/4.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerFlash.png' },
    6: { id: 6, name: 'Ghost', icon: '/lol-game-data/assets/v1/summoner-spells/6.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerHaste.png' },
    7: { id: 7, name: 'Heal', icon: '/lol-game-data/assets/v1/summoner-spells/7.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerHeal.png' },
    11: { id: 11, name: 'Smite', icon: '/lol-game-data/assets/v1/summoner-spells/11.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerSmite.png' },
    12: { id: 12, name: 'Teleport', icon: '/lol-game-data/assets/v1/summoner-spells/12.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerTeleport.png' },
    14: { id: 14, name: 'Ignite', icon: '/lol-game-data/assets/v1/summoner-spells/14.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerDot.png' },
    21: { id: 21, name: 'Barrier', icon: '/lol-game-data/assets/v1/summoner-spells/21.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerBarrier.png' },
    32: { id: 32, name: 'Mark', icon: '/lol-game-data/assets/v1/summoner-spells/32.png', cdn: 'https://ddragon.leagueoflegends.com/cdn/14.18.1/img/spell/SummonerSnowball.png' }
};

export const ALL_SOURCES = [
    {
        id: 'opgg',
        name: 'OP.GG',
        domain: 'op.gg',
        desc: 'OP.GG Emerald+ statistics (global)'
    },
    {
        id: 'ugg',
        name: 'U.GG',
        domain: 'u.gg',
        desc: 'U.GG Emerald+ statistics (world)'
    },
    {
        id: 'riot',
        name: 'Riot',
        domain: 'leagueoflegends.com',
        desc: 'Riot recommended pages (client)',
        customHtml: `<svg role="img" viewBox="0 0 24 24" width="14" height="14" fill="#c8aa6e" style="flex-shrink:0;"><title>League of Legends</title><path d="m1.912 0 1.212 2.474v19.053L1.912 24h14.73l1.337-4.682H8.33V0ZM12 1.516c-.913 0-1.798.112-2.648.312v1.74a9.738 9.738 0 0 1 2.648-.368c5.267 0 9.536 4.184 9.536 9.348a9.203 9.203 0 0 1-2.3 6.086l-.273.954-.602 2.112c2.952-1.993 4.89-5.335 4.89-9.122C23.25 6.468 18.213 1.516 12 1.516Zm0 2.673c-.924 0-1.814.148-2.648.414v13.713h8.817a8.246 8.246 0 0 0 2.36-5.768c0-4.617-3.818-8.359-8.529-8.359zM2.104 7.312A10.858 10.858 0 0 0 .75 12.576c0 1.906.492 3.7 1.355 5.266z"/></svg>`
    }
];

// Mayhem only, and only with the user's key, so it stays out of ALL_SOURCES and the source settings.
const ARAMGG_KEY_PAGE = 'data.dtodo.cn/developer.html';
const ARAMGG_SOURCE = { id: 'aramgg', name: 'aramgg', domain: 'data.dtodo.cn', desc: 'aramgg Mayhem item statistics' };

function getSource(id) {
    return id === ARAMGG_SOURCE.id ? ARAMGG_SOURCE : ALL_SOURCES.find(s => s.id === id);
}

// Source tabs for the current mode; the active one is always among them.
function visibleSourceIds() {
    return modeSources(currentMode || 'ranked', { enabledSources, hasAramggKey: Boolean(aramggKey) });
}

function ensureActiveSource() {
    const ids = visibleSourceIds();
    if (!ids.includes(activeSource)) activeSource = ids[0] || 'riot';
}

function getSourceLogoHtml(src) {
    if (src.customHtml) return src.customHtml;
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${src.domain}&sz=64`;
    return `<img class="srw-source-logo" src="${faviconUrl}" alt="${src.name}" style="width:14px;height:14px;border-radius:3px;object-fit:contain;flex-shrink:0;">`;
}

function loadSettings() {
    isEnabled = Utils.Store.get(MODULE_KEY, 'enabled') ?? true;
    autoApplyOnLock = Utils.Store.get(MODULE_KEY, 'autoApplyOnLock') ?? false;
    importSpells = Utils.Store.get(MODULE_KEY, 'importSpells') ?? true;
    importItemSets = Utils.Store.get(MODULE_KEY, 'importItemSets') ?? true;
    flashKeyPreference = Utils.Store.get(MODULE_KEY, 'flashKey') || 'D';
    defaultSource = Utils.Store.get(MODULE_KEY, 'source') || 'opgg';
    // Stored ids may name sources that no longer exist (blitz, lolalytics, ...).
    const knownIds = ALL_SOURCES.map(src => src.id);
    if (!knownIds.includes(defaultSource)) defaultSource = 'opgg';
    const storedSources = Utils.Store.get(MODULE_KEY, 'enabledSources');
    enabledSources = Array.isArray(storedSources) ? storedSources.filter(id => knownIds.includes(id)) : [];
    if (enabledSources.length === 0) enabledSources = knownIds.slice();
    activeSource = enabledSources.includes(defaultSource) ? defaultSource : enabledSources[0];
    showWidget = Utils.Store.get(MODULE_KEY, 'showWidget') ?? true;
    isWidgetCollapsed = Utils.Store.get(MODULE_KEY, 'widgetCollapsed') ?? false;

    // QoL settings
    widgetScale = Number(Utils.Store.get(MODULE_KEY, 'widgetScale')) || 1.0;
    widgetOpacity = Number(Utils.Store.get(MODULE_KEY, 'widgetOpacity')) || 0.96;
    autoCollapseOnApply = Utils.Store.get(MODULE_KEY, 'autoCollapseOnApply') ?? false;
    playApplySound = Utils.Store.get(MODULE_KEY, 'playApplySound') ?? true;
    junglerSmiteHandling = Utils.Store.get(MODULE_KEY, 'junglerSmiteHandling') ?? true;
    aramModeHandling = Utils.Store.get(MODULE_KEY, 'aramModeHandling') ?? true;
    savedPosition = Utils.Store.get(MODULE_KEY, 'savedPosition') || null;
    aramggKey = Utils.Store.get(MODULE_KEY, 'aramggKey') || '';
}

function getStyleInfo(styleId) {
    return PERK_STYLES[styleId] || { id: styleId, name: 'Runes', iconPath: '', color: '#c8aa6e' };
}

function getSpellData(spellId) {
    if (!spellId) return { icon: '', cdn: '' };
    return SUMMONER_SPELLS[spellId] || {
        id: spellId,
        icon: `/lol-game-data/assets/v1/summoner-spells/${spellId}.png`,
        cdn: `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/summoner-spells/${spellId}.png`
    };
}

function playHextechChime() {
    if (!playApplySound) return;
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.08);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.16);

        gain.gain.setValueAtTime(0.01, now);
        gain.gain.linearRampToValueAtTime(0.18, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.36);
        setTimeout(() => ctx.close(), 500);
    } catch (e) {}
}

// ---------------------------------------------------------
// Build Data (OP.GG, U.GG, Riot recommended pages)
// ---------------------------------------------------------

const FETCH_TIMEOUT_MS = 6000;
let perkStylesData = null;
let perksById = new Map();
let itemsById = new Map();
let uggPatchList = null;
let opggChampionList = null;

async function fetchJson(url, headers) {
    const resp = await fetch(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        // A request carrying the user's key must not follow a redirect to another host.
        ...(headers && { headers, redirect: 'error' })
    });
    if (!resp.ok) throw Object.assign(new Error(`HTTP ${resp.status} for ${url}`), { status: resp.status });
    return resp.json();
}

// The client's own perk tree: used to order and validate every page before it is shown or applied.
async function ensurePerkData() {
    if (perkStylesData) return perkStylesData;
    const [styles, perks] = await Promise.all([
        Utils.LCU.get('/lol-game-data/assets/v1/perkstyles.json'),
        Utils.LCU.get('/lol-game-data/assets/v1/perks.json').catch(() => [])
    ]);
    if (!Array.isArray(styles?.styles)) throw new Error('perkstyles.json has no styles');
    perksById = new Map((Array.isArray(perks) ? perks : []).map(p => [p.id, p]));
    perkStylesData = styles;
    return styles;
}

async function ensureItemData() {
    if (itemsById.size) return itemsById;
    const items = await Utils.LCU.get('/lol-game-data/assets/v1/items.json');
    if (!Array.isArray(items)) throw new Error('items.json is not a list');
    itemsById = new Map(items.map(i => [i.id, i]));
    return itemsById;
}

async function ensureUggPatches() {
    if (!uggPatchList?.length) uggPatchList = uggPatches(await fetchJson(UGG_VERSIONS_URL));
    return uggPatchList;
}

async function fetchOpggBuilds(champId, position) {
    const styles = await ensurePerkData();
    let pos = position;
    if (!pos) {
        if (!opggChampionList) opggChampionList = await fetchJson(OPGG_CHAMPION_LIST_URL).catch(() => null);
        pos = opggMainPosition(opggChampionList, champId) || 'MIDDLE';
    }
    return parseOpgg(await fetchJson(opggBuildUrl(champId, pos)), { styles, position: pos });
}

async function fetchUggBuilds(champId, position) {
    const styles = await ensurePerkData();
    // A patch released hours ago may not have the champion yet: fall back one patch.
    for (const patch of (await ensureUggPatches()).slice(0, 2)) {
        const json = await fetchJson(uggBuildUrl(patch, champId, position)).catch(() => null);
        if (!json) continue;
        const pos = position || uggMainPosition(json);
        // The builds payload has every page but no shards; on failure keep the overview's single page.
        const buildsJson = await fetchJson(uggBuildsUrl(patch, champId, position)).catch(() => null);
        const many = parseUggBuilds(buildsJson, json, { styles, position: pos });
        if (many.length) return many;
        const builds = parseUgg(json, { styles, position: pos });
        if (builds.length) return builds;
    }
    return [];
}

async function fetchRiotBuilds(champId, position) {
    const styles = await ensurePerkData();
    const mapId = position === 'ARAM' ? 12 : 11;
    const lcuPosition = position && position !== 'ARAM' ? position : 'NONE';
    const pages = await Utils.LCU.get(`/lol-perks/v1/recommended-pages/champion/${champId}/position/${lcuPosition}/map/${mapId}`);
    return parseRiotRecommended(pages, { styles, position });
}

const SOURCE_FETCHERS = { opgg: fetchOpggBuilds, ugg: fetchUggBuilds, riot: fetchRiotBuilds };

function fallbackSpells(position) {
    if (position === 'ARAM') return [4, 32];
    if (position === 'JUNGLE') return [4, 11];
    if (position === 'TOP') return [4, 12];
    if (position === 'BOTTOM') return [4, 7];
    return [4, 14];
}

function resolveSpells(raw) {
    const spells = raw.spells ? raw.spells.slice() : fallbackSpells(raw.position);
    if (junglerSmiteHandling && raw.position === 'JUNGLE' && !spells.includes(11)) {
        spells[spells[0] === 4 ? 1 : 0] = 11;
    }
    return spells;
}

function decorateBuild(raw, champId) {
    const primary = getStyleInfo(raw.primaryStyleId);
    const sub = getStyleInfo(raw.subStyleId);
    const keystoneId = raw.selectedPerkIds[0];
    const ks = getKeystoneInfo(keystoneId, raw.primaryStyleId);
    const [spell1, spell2] = resolveSpells(raw);
    const src = getSource(raw.source);

    return {
        ...raw,
        kind: 'runes',
        championId: champId,
        mapId: raw.position === 'ARAM' ? 12 : 11,
        id: `${raw.source}-${champId}-${raw.position || 'ANY'}-${raw.variant}`,
        sourceLabel: src?.name || raw.source,
        name: `${ks.name} + ${sub.name}`,
        keystoneId,
        keystoneName: ks.name,
        keystoneIcon: ks.icon,
        primaryStyleIcon: primary.iconPath,
        subStyleIcon: sub.iconPath,
        primaryStyleName: primary.name,
        subStyleName: sub.name,
        primaryColor: primary.color,
        summonerSpell1: spell1,
        summonerSpell2: spell2,
        winRate: typeof raw.winRate === 'number' ? raw.winRate.toFixed(1) : null,
        pickRate: typeof raw.pickRate === 'number' ? raw.pickRate.toFixed(1) : null,
        gamesCount: raw.games
    };
}

const PLAYSTYLE_LABELS = { crit: 'Crit', onhit: 'On-hit', ap: 'AP', ad: 'AD', tank: 'Tank' };

function decorateItemBuild(raw, champId, mode) {
    return {
        ...raw,
        id: `${raw.source}-${champId}-item-${raw.variant}`,
        championId: champId,
        mapId: modeMapId(mode),
        sourceLabel: getSource(raw.source)?.name || raw.source,
        // "ARAM" marks a playstyle filled in from normal ARAM data.
        name: raw.aram ? `${t(PLAYSTYLE_LABELS[raw.playstyle])} ARAM` : t(PLAYSTYLE_LABELS[raw.playstyle])
    };
}

// The patch the data is from, marked when the live game is newer.
async function patchNotice(patch) {
    const patches = await ensureUggPatches().catch(() => []);
    const live = patches[0]?.replace('_', '.');
    return isOlderPatch(patch, live)
        ? t('Data from patch {{patch}}, older than the live patch {{live}}', { patch, live })
        : t('Data from patch {{patch}}', { patch });
}

// URF and Arena: one OP.GG payload holds the runes (URF only) and the item cores.
async function loadOpggModeBuilds(mode, champId) {
    const [items, styles, json] = await Promise.all([
        ensureItemData(),
        modeHasRunes(mode) ? ensurePerkData() : null,
        fetchJson(opggModeUrl(mode, champId))
    ]);
    const runes = styles ? parseOpgg(json, { styles, position: '' }).map(b => ({ ...b, items: null })) : [];
    return {
        raws: [...runes, ...parseOpggItemBuilds(json, { itemsById: items })],
        patch: json?.meta?.version || null,
        notices: []
    };
}

// Mayhem: U.GG has no Mayhem item data, so this is its normal ARAM file, labelled as such.
async function loadUggMayhemBuilds(champId) {
    const items = await ensureItemData();
    for (const key of (await ensureUggPatches()).slice(0, 2)) {
        const json = await fetchJson(uggBuildUrl(key, champId, 'ARAM')).catch(() => null);
        const raws = parseUggItemBuild(json, { itemsById: items });
        if (!raws.length) continue;
        return { raws, patch: key.replace('_', '.'), notices: ['Normal ARAM data, not Mayhem.'] };
    }
    return { raws: [], patch: null, notices: [] };
}

const ARAMGG_ERRORS = {
    401: 'aramgg rejected the API key. Showing normal ARAM data.',
    429: "aramgg's daily credits or request limit are used up. Showing normal ARAM data."
};

const MAX_MAYHEM_CARDS = 4;

// Mayhem with the user's key. A failed request shows the labelled ARAM card instead, uncached.
async function loadAramggBuilds(champId) {
    const items = await ensureItemData();
    let json;
    try {
        json = await fetchJson(aramggUrl(champId), { Authorization: `Bearer ${aramggKey}` });
    } catch (e) {
        // The status only: a fetch error text can quote the request headers.
        Utils.Debug.warn(`[AutoRune] aramgg request failed (${e.status || 'network'})`);
        const fallback = await loadUggMayhemBuilds(champId);
        const message = ARAMGG_ERRORS[e.status] || 'Could not reach aramgg. Showing normal ARAM data.';
        return { ...fallback, notices: [message, ...fallback.notices], keep: false };
    }
    const mayhem = parseAramggItemBuilds(json, { itemsById: items });
    let persist = true;
    const fill = await fetchJson(opggBuildUrl(champId, 'ARAM'))
        .then(aram => parseOpggAramItemBuilds(aram, {
            itemsById: items,
            skip: mayhem.map(b => b.playstyle),
            boots: mayhem[0]?.items.boots
        }))
        .catch((e) => {
            Utils.Debug.warn('[AutoRune] ARAM fill-in failed:', e);
            persist = false;
            return [];
        });
    const added = fill.slice(0, MAX_MAYHEM_CARDS - mayhem.length);
    // An answer costs credits, so it is kept even when it holds no playstyle.
    return {
        raws: [...mayhem, ...added],
        patch: json?.meta?.gamePatch || null,
        notices: added.length ? ['Playstyles marked ARAM use normal ARAM data.'] : [],
        keep: true,
        persist
    };
}

async function fetchBuilds(mode, champId, position, source) {
    if (mode === 'urf' || mode === 'arena') return loadOpggModeBuilds(mode, champId);
    if (mode === 'mayhem') return source === 'aramgg' ? loadAramggBuilds(champId) : loadUggMayhemBuilds(champId);
    const fetcher = SOURCE_FETCHERS[source];
    return { raws: fetcher ? await fetcher(champId, position) : [], patch: null, notices: [] };
}

// Names, icons and notices are made on every load, so stored builds follow the client language.
async function presentBuilds({ raws, patch, notices }, mode, champId) {
    if (raws.some(raw => raw.kind === 'items')) await ensureItemData();
    if (raws.some(raw => raw.kind !== 'items')) await ensurePerkData();
    const builds = raws.map(raw => raw.kind === 'items' ? decorateItemBuild(raw, champId, mode) : decorateBuild(raw, champId));
    const shown = notices.map(key => t(key));
    if (patch) shown.push(await patchNotice(patch));
    return { builds, patch, notices: shown };
}

// What stored builds were made from: aramgg's data version, or the live patch. null when unreadable.
async function dataStamp(source) {
    try {
        if (source === 'aramgg') return (await fetchJson(ARAMGG_CONFIG_URL))?.dataVersion || null;
        return (await ensureUggPatches())[0] || null;
    } catch (e) {
        Utils.Debug.warn('[AutoRune] Data version check failed:', e);
        return null;
    }
}

function readStored(key, source, stamp) {
    const entry = Utils.Store.get(MODULE_KEY, BUILD_CACHE)?.[key];
    if (entry?.v !== BUILD_CACHE_VERSION) return null;
    if (stamp && entry.stamp !== stamp) return null;
    // Win rates move within a patch; aramgg says itself when its data changes.
    if (source !== 'aramgg' && Date.now() - entry.savedAt > BUILD_CACHE_TTL_MS) return null;
    return entry.result;
}

function writeStored(key, stamp, { raws, patch, notices }) {
    const cache = {
        ...Utils.Store.get(MODULE_KEY, BUILD_CACHE),
        [key]: { v: BUILD_CACHE_VERSION, stamp, savedAt: Date.now(), result: { raws, patch, notices } }
    };
    const oldestFirst = Object.keys(cache).sort((a, b) => cache[a].savedAt - cache[b].savedAt);
    oldestFirst.slice(0, Math.max(0, oldestFirst.length - BUILD_CACHE_MAX)).forEach(k => delete cache[k]);
    Utils.Store.set(MODULE_KEY, BUILD_CACHE, cache);
}

function buildsCacheKey(mode, champId, position, source) {
    return `${mode}_${champId}_${position || 'ANY'}_${source}`;
}

// Throws on network/LCU errors so the widget can tell "failed" apart from "no data".
async function loadBuilds(mode, champId, position, source) {
    const key = buildsCacheKey(mode, champId, position, source);
    if (buildsCache.has(key)) return buildsCache.get(key);

    // Riot's pages come from the client itself, so storing them saves nothing.
    const storable = source !== 'riot';
    const stamp = storable ? await dataStamp(source) : null;
    const stored = storable ? readStored(key, source, stamp) : null;
    const fetched = stored || await fetchBuilds(mode, champId, position, source);
    const keep = Boolean(stored) || (fetched.keep ?? fetched.raws.length > 0);
    if (!stored && stamp && keep && (fetched.persist ?? true)) writeStored(key, stamp, fetched);

    const result = await presentBuilds(fetched, mode, champId);
    if (keep) buildsCache.set(key, result);
    return result;
}

// Loads builds for the current champion/position/source and renders them. Returns null when a
// newer request superseded this one, so callers never act on builds for a stale champion.
let buildsRequestSeq = 0;
async function refreshBuilds() {
    const seq = ++buildsRequestSeq;
    ensureActiveSource();
    const champId = currentChampionId;
    const position = currentPosition;
    const source = activeSource;
    const mode = currentMode || 'ranked';

    if (!champId) {
        currentBuilds = [];
        renderWidget(0, position, []);
        return [];
    }
    if (!buildsCache.has(buildsCacheKey(mode, champId, position, source))) {
        renderWidget(champId, position, null);
    }

    let result = { builds: [], notices: [] };
    let failed = false;
    try {
        result = await loadBuilds(mode, champId, position, source);
    } catch (e) {
        failed = true;
        Utils.Debug.error(`[AutoRune] ${source} builds failed for champion ${champId} (${position || 'any role'}):`, e);
    }
    if (seq !== buildsRequestSeq) return null;

    currentBuilds = result.builds;
    currentNotices = result.notices;
    renderWidget(champId, position, currentBuilds, failed);
    return currentBuilds;
}

// ---------------------------------------------------------
// Applying Runes, Summoner Spells and Item Sets
// ---------------------------------------------------------

const PAGE_PREFIX = 'Hex: ';
// Earlier versions of this module named their pages and item sets "Snooze: ...".
const LEGACY_PAGE_PREFIX = 'Snooze: ';
// Every item set this module manages has a uid with this prefix.
const ITEM_SET_PREFIX = 'hex-autorune-item';
const LEGACY_ITEM_SET_UID = 'snooze-auto-itemset';

function isManagedPage(page) {
    return Boolean(page?.isEditable && typeof page.name === 'string'
        && (page.name.startsWith(PAGE_PREFIX) || page.name.startsWith(LEGACY_PAGE_PREFIX)));
}

/**
 * Writes the build into this module's own page: updates it when it exists, otherwise creates
 * one. Only when the page limit blocks creation does it overwrite the current editable page,
 * which then becomes the managed page. Never deletes pages.
 */
async function applyRunePage(build) {
    const payload = {
        name: `${PAGE_PREFIX}${build.keystoneName}`,
        primaryStyleId: build.primaryStyleId,
        subStyleId: build.subStyleId,
        selectedPerkIds: build.selectedPerkIds,
        current: true
    };

    const pages = await Utils.LCU.get('/lol-perks/v1/pages');
    const managed = Array.isArray(pages) ? pages.find(isManagedPage) : null;
    if (managed) {
        await Utils.LCU.put(`/lol-perks/v1/pages/${managed.id}`, { ...payload, id: managed.id });
        await Utils.LCU.put('/lol-perks/v1/currentpage', managed.id).catch(() => {});
        return true;
    }

    try {
        await Utils.LCU.post('/lol-perks/v1/pages', payload);
        return true;
    } catch (createError) {
        const current = await Utils.LCU.get('/lol-perks/v1/currentpage').catch(() => null);
        if (!current?.isEditable || !current.id) throw createError;
        Utils.Debug.warn(`[AutoRune] Could not create a page (${createError.message}); overwriting current page ${current.id}.`);
        await Utils.LCU.put(`/lol-perks/v1/pages/${current.id}`, { ...payload, id: current.id });
        return true;
    }
}

async function applySummonerSpells(spell1Id, spell2Id) {
    let s1 = Number(spell1Id);
    let s2 = Number(spell2Id);
    if (flashKeyPreference === 'D' && s2 === 4) [s1, s2] = [s2, s1];
    else if (flashKeyPreference === 'F' && s1 === 4) [s1, s2] = [s2, s1];

    await Utils.LCU.patch('/lol-champ-select/v1/session/my-selection', { spell1Id: s1, spell2Id: s2 });
}

function getItemBlocksForBuild(build) {
    const items = build?.items;
    if (!items) return [];
    const isItemBuild = build.kind === 'items';

    const toEntries = (ids) => {
        const counts = new Map();
        for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
        return [...counts].map(([id, count]) => ({ id: String(id), count }));
    };

    // Item-only builds list three boot options, so those get their own block. Arena sells no consumables.
    return [
        { type: t('Starting Items'), items: toEntries(items.starter) },
        { type: t('Core Build'), items: toEntries(isItemBuild ? items.core : [...items.core, ...items.boots]) },
        { type: t('Boots'), items: toEntries(isItemBuild ? items.boots : []) },
        { type: t('Situational & Late Game'), items: toEntries(items.late) },
        { type: t('Consumables & Elixirs'), items: toEntries(build.mapId === 30 ? [] : [2003, 2055, 2138, 2139, 2140]) }
    ].filter(block => block.items.length > 0 && block.type);
}

// One set per build, builds[0] first in the shop. Replaces every set this module wrote before.
async function applyItemSets(builds) {
    const champId = builds[0].championId;
    const entries = builds.map(build => ({ build, blocks: getItemBlocksForBuild(build) })).filter(e => e.blocks.length);
    if (!champId || entries.length === 0) return false;

    const summoner = await Utils.LCU.get('/lol-summoner/v1/current-summoner');
    if (!summoner?.summonerId) return false;
    const url = `/lol-item-sets/v1/item-sets/${summoner.summonerId}/sets`;
    // The PUT replaces every set the user has, so a read that did not return them must stop here.
    const current = await Utils.LCU.get(url);
    if (!Array.isArray(current?.itemSets)) throw new Error('item sets could not be read');
    const sets = current.itemSets.filter(s =>
        !s.uid?.startsWith(ITEM_SET_PREFIX) && s.uid !== LEGACY_ITEM_SET_UID && !s.title?.startsWith(LEGACY_PAGE_PREFIX));

    const champName = Utils.GameData?.Assets?.getChampionName?.(champId) || `Champion ${champId}`;
    entries.forEach(({ build, blocks }, index) => {
        const playstyle = build.setName ? ` ${build.setName}` : '';
        sets.push({
            title: `${PAGE_PREFIX}${champName}${playstyle} (${build.sourceLabel})`,
            associatedChampions: [Number(champId)],
            associatedMaps: [build.mapId],
            blocks,
            preferredItemSlots: [],
            sortorder: index,
            startedFrom: 'blank',
            type: 'custom',
            uid: `${ITEM_SET_PREFIX}-${index}`
        });
    });

    await Utils.LCU.put(url, {
        accountId: current.accountId ?? summoner.accountId,
        itemSets: sets,
        timestamp: Date.now()
    });
    return true;
}

const TOAST_OPTIONS = { duration: 4000, closable: true, position: 'bottom-right' };

function markApplied(build, ids = [build.id]) {
    appliedIds[build.kind] = ids;
    updateWidgetActiveState();
    playHextechChime();

    if (autoCollapseOnApply && widgetElement) {
        setTimeout(() => {
            setCollapsed(true);
        }, 1200);
    }
}

// Every playstyle of the champion goes to the shop, the chosen one first. Repeated names get a number.
function itemSetBuilds(build) {
    const cards = currentBuilds.filter(b => b.kind === 'items' && b.championId === build.championId);
    const all = cards.some(b => b.id === build.id) ? cards : [build];
    const seen = {};
    const named = all.map((b) => {
        seen[b.name] = (seen[b.name] || 0) + 1;
        return { ...b, setName: seen[b.name] > 1 ? `${b.name} ${seen[b.name]}` : b.name };
    });
    return [...named.filter(b => b.id === build.id), ...named.filter(b => b.id !== build.id)];
}

// Item-only builds leave rune pages and summoner spells alone.
async function applyItemBuild(build, silent) {
    const builds = itemSetBuilds(build);
    const added = await applyItemSets(builds).catch((e) => {
        Utils.Debug.error('[AutoRune] Failed to apply item sets:', e);
        return false;
    });
    if (!added) {
        if (!silent) Utils.Toast.error(t('Could not add the item set.'), TOAST_OPTIONS);
        return false;
    }
    markApplied(build, builds.map(b => b.id));
    if (!silent) {
        const vars = { name: builds.map(b => b.setName).join(', '), source: build.sourceLabel };
        const message = builds.length > 1
            ? t('Added item sets: {{name}} ({{source}})', vars)
            : t('Added item set: {{name}} ({{source}})', vars);
        Utils.Toast.success(message, TOAST_OPTIONS);
    }
    return true;
}

// The top card of each kind. Item-only builds obey the item set setting here; a click does not.
async function autoApply(builds) {
    const runes = builds.find(b => b.kind === 'runes');
    const items = importItemSets && builds.find(b => b.kind === 'items');
    if (runes) await applyBuild(runes);
    // A reroll during the rune apply must not let the old champion's set replace the new one.
    if (items && items.championId === currentChampionId) await applyBuild(items);
}

export async function applyBuild(build, silent = false) {
    if (!build) return false;
    if (build.kind === 'items') return applyItemBuild(build, silent);

    try {
        await applyRunePage(build);
    } catch (e) {
        Utils.Debug.error('[AutoRune] Failed to apply rune page:', e);
        if (!silent) Utils.Toast.error(t('Could not apply the rune page.'), TOAST_OPTIONS);
        return false;
    }

    const failed = [];
    if (importSpells && build.summonerSpell1 && build.summonerSpell2) {
        await applySummonerSpells(build.summonerSpell1, build.summonerSpell2).catch((e) => {
            Utils.Debug.error('[AutoRune] Failed to apply summoner spells:', e);
            failed.push(t('summoner spells'));
        });
    }
    if (importItemSets && build.items) {
        await applyItemSets([build]).catch((e) => {
            Utils.Debug.error('[AutoRune] Failed to apply item set:', e);
            failed.push(t('item set'));
        });
    }

    markApplied(build);

    if (!silent) {
        if (failed.length) {
            Utils.Toast.warning(t('Applied {{name}} runes, but not: {{failed}}', { name: build.name, failed: failed.join(', ') }), TOAST_OPTIONS);
        } else {
            Utils.Toast.success(t('Applied {{name}} from {{source}}', { name: build.name, source: build.sourceLabel }), TOAST_OPTIONS);
        }
    }
    return true;
}

// ---------------------------------------------------------
// Champ Select Widget UI
// ---------------------------------------------------------

function createWidgetStyles() {
    const styleId = 'snooze-rune-importer-styles';
    if (document.getElementById(styleId)) return;

    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
    #snooze-rune-widget {
        position: fixed;
        bottom: 75px;
        right: 25px;
        z-index: 99999;
        width: 420px;
        background: radial-gradient(circle at 50% 0%, rgba(10, 200, 185, 0.14), transparent 45%), linear-gradient(180deg, rgba(1, 10, 19, var(--srw-opacity, 0.96)), rgba(1, 10, 19, var(--srw-opacity, 0.90)));
        border: 1px solid rgba(200, 170, 110, 0.45);
        border-radius: 12px;
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.8), inset 0 1px 0 rgba(255, 255, 255, 0.08);
        backdrop-filter: blur(20px) saturate(140%);
        font-family: "Spiegel", var(--font-body), "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
        -webkit-font-smoothing: antialiased;
        text-rendering: optimizeLegibility;
        color: #a09b8c;
        overflow: hidden;
        transition: width 0.2s ease, transform 0.2s ease;
        pointer-events: auto;
        user-select: none;
    }
    #snooze-rune-widget.collapsed {
        width: 250px;
    }
    #snooze-rune-widget.collapsed .srw-body,
    #snooze-rune-widget.collapsed .srw-footer {
        display: none;
    }
    .srw-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: rgba(0, 0, 0, 0.35);
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        cursor: move;
    }
    .srw-header-left {
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
    }
    .srw-champ-icon {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        border: 1.5px solid #c8aa6e;
        object-fit: cover;
        background: #111;
        box-shadow: 0 0 8px rgba(200, 170, 110, 0.3);
    }
    .srw-champ-title {
        font-size: 14px;
        font-weight: 800;
        color: #f0e6d2;
        line-height: 1.2;
    }
    .srw-role-select {
        display: inline-block;
        font-size: 10px;
        font-weight: 800;
        color: #0ac8b9;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        background: rgba(10, 200, 185, 0.10);
        border: 1px solid rgba(10, 200, 185, 0.35);
        border-radius: 4px;
        padding: 1px 4px;
        outline: none;
        cursor: pointer;
        transition: all 0.15s ease;
        margin-top: 2px;
    }
    .srw-role-select:hover, .srw-role-select:focus {
        background: rgba(10, 200, 185, 0.22);
        border-color: #0ac8b9;
        color: #f0e6d2;
    }
    .srw-role-select option {
        background: #010a13;
        color: #f0e6d2;
        font-size: 11px;
        font-weight: 700;
    }
    .srw-header-controls {
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .srw-btn-icon {
        background: none;
        border: none;
        color: #a09b8c;
        font-size: 14px;
        cursor: pointer;
        padding: 4px;
        line-height: 1;
        transition: color 0.15s;
    }
    .srw-btn-icon:hover {
        color: #f0e6d2;
    }
    .srw-body {
        padding: 12px;
        max-height: 360px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .srw-body::-webkit-scrollbar {
        width: 5px;
        height: 5px;
    }
    .srw-body::-webkit-scrollbar-thumb {
        background: rgba(200, 170, 110, 0.3);
        border-radius: 3px;
    }
    .srw-source-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 4px;
    }
    .srw-source-pills {
        display: flex;
        gap: 5px;
        background: rgba(0, 0, 0, 0.45);
        padding: 4px;
        border-radius: 8px;
        border: 1px solid rgba(255, 255, 255, 0.05);
        overflow-x: auto;
        scrollbar-width: thin;
    }
    .srw-source-pill {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        font-size: 11.5px;
        font-weight: 500;
        color: #8a9aaa;
        background: transparent;
        border: 1px solid transparent;
        border-radius: 5px;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.15s ease;
        flex-shrink: 0;
        letter-spacing: 0.2px;
    }
    .srw-source-pill span {
        font-weight: 500;
    }
    .srw-source-logo {
        width: 14px;
        height: 14px;
        border-radius: 3px;
        object-fit: contain;
        flex-shrink: 0;
    }
    .srw-source-pill svg {
        flex-shrink: 0;
    }
    .srw-source-pill:hover {
        color: #f0e6d2;
        background: rgba(255, 255, 255, 0.04);
    }
    .srw-source-pill.active {
        background: linear-gradient(135deg, rgba(200, 170, 110, 0.35), rgba(10, 200, 185, 0.20));
        border: 1px solid rgba(200, 170, 110, 0.5);
        color: #f0e6d2;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
    }
    .srw-source-pill.active span {
        font-weight: 600;
        color: #f0e6d2;
    }
    .srw-build-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        background: rgba(255, 255, 255, 0.02);
        border: 1px solid rgba(200, 170, 110, 0.18);
        border-radius: 8px;
        transition: all 0.2s ease;
        cursor: pointer;
        position: relative;
    }
    .srw-build-card:hover {
        background: rgba(200, 170, 110, 0.08);
        border-color: rgba(200, 170, 110, 0.5);
        transform: translateY(-1px);
    }
    .srw-build-card.applied {
        border-color: #0ac8b9;
        background: rgba(10, 200, 185, 0.10);
        box-shadow: 0 0 12px rgba(10, 200, 185, 0.2);
    }
    .srw-build-icons {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
    }
    .srw-item-icon {
        width: 30px;
        height: 30px;
        border-radius: 5px;
        border: 1px solid rgba(200, 170, 110, 0.45);
        background: #010a13;
        object-fit: cover;
    }
    .srw-item-row {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 5px;
    }
    .srw-item-stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        font-size: 10px;
    }
    .srw-notice {
        font-size: 11px;
        line-height: 1.4;
        color: #8a9aaa;
    }
    .srw-section-title {
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: #c8aa6e;
        margin-top: 2px;
    }
    .srw-keystone-icon {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        background: #010a13;
        border: 1.5px solid rgba(200, 170, 110, 0.45);
        object-fit: cover;
    }
    .srw-substyle-icon {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        opacity: 0.9;
    }
    .srw-build-info {
        flex: 1;
        min-width: 0;
    }
    .srw-build-name {
        font-size: 13px;
        font-weight: 800;
        color: #f0e6d2;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .srw-build-meta {
        font-size: 11px;
        color: #8a9aaa;
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 3px;
    }
    .srw-tag-badge {
        font-size: 9px;
        font-weight: 800;
        text-transform: uppercase;
        padding: 1px 5px;
        border-radius: 3px;
        background: rgba(200, 170, 110, 0.18);
        color: #c8aa6e;
    }
    .srw-wr-badge {
        color: #0ac8b9;
        font-weight: 800;
    }
    .srw-build-actions {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        flex-shrink: 0;
    }
    .srw-spells-preview {
        display: flex;
        gap: 4px;
    }
    .srw-spell-mini {
        width: 22px;
        height: 22px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        object-fit: cover;
        background: #111;
    }
    .srw-apply-btn {
        background: linear-gradient(180deg, rgba(200, 170, 110, 0.25), rgba(200, 170, 110, 0.1));
        border: 1px solid rgba(200, 170, 110, 0.45);
        color: #f0e6d2;
        padding: 4px 12px;
        border-radius: 4px;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        transition: all 0.15s ease;
        letter-spacing: 0.3px;
    }
    .srw-apply-btn:hover {
        background: #c8aa6e;
        color: #010a13;
    }
    .srw-build-card.applied .srw-apply-btn {
        background: #0ac8b9;
        border-color: #0ac8b9;
        color: #010a13;
    }
    .srw-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 14px;
        border-top: 1px solid rgba(255, 255, 255, 0.05);
        background: rgba(0, 0, 0, 0.25);
        font-size: 11px;
    }
    .srw-auto-apply-label {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        color: #8a9aaa;
    }
    .srw-auto-apply-label input {
        accent-color: #0ac8b9;
        cursor: pointer;
    }
    `;
    document.head.appendChild(s);
}

function isApplied(id) {
    return Object.values(appliedIds).some(ids => ids.includes(id));
}

function updateWidgetActiveState() {
    if (!widgetElement) return;
    const cards = widgetElement.querySelectorAll('.srw-build-card');
    cards.forEach(card => {
        const id = card.getAttribute('data-build-id');
        const btn = card.querySelector('.srw-apply-btn');
        if (isApplied(id)) {
            card.classList.add('applied');
            if (btn) btn.textContent = t('✓ Active');
        } else {
            card.classList.remove('applied');
            if (btn) btn.textContent = t('Apply');
        }
    });
}

function applyWidgetAppearance(el) {
    if (!el) return;
    el.style.transform = `scale(${widgetScale})`;
    el.style.setProperty('--srw-opacity', widgetOpacity);

    // Positions stored before edges were tracked are { x, y } from the top left.
    const { h = 'left', v = 'top', x, y } = savedPosition || { h: 'right', v: 'bottom', x: 25, y: 75 };
    // Expanding can need more height than the gap leaves; the stored gap stays, so collapsing returns to it.
    const maxY = window.innerHeight - el.offsetHeight * widgetScale - 10;
    el.style.transformOrigin = `${v} ${h}`;
    Object.assign(el.style, { left: 'auto', right: 'auto', top: 'auto', bottom: 'auto' });
    el.style[h] = `${x}px`;
    el.style[v] = `${Math.max(10, Math.min(y, maxY))}px`;
}

// Anchors to the nearest edges, so the widget stays in its corner when its size changes.
function savePosition(el) {
    const rect = el.getBoundingClientRect();
    const h = rect.left + rect.right > window.innerWidth ? 'right' : 'left';
    const v = rect.top + rect.bottom > window.innerHeight ? 'bottom' : 'top';
    savedPosition = {
        h,
        v,
        x: Math.round(h === 'right' ? window.innerWidth - rect.right : rect.left),
        y: Math.round(v === 'bottom' ? window.innerHeight - rect.bottom : rect.top)
    };
    Utils.Store.set(MODULE_KEY, 'savedPosition', savedPosition);
    applyWidgetAppearance(el);
}

function setCollapsed(collapsed) {
    isWidgetCollapsed = collapsed;
    Utils.Store.set(MODULE_KEY, 'widgetCollapsed', collapsed);
    if (!widgetElement) return;
    if (savedPosition && !savedPosition.h) savePosition(widgetElement);
    widgetElement.classList.toggle('collapsed', collapsed);
    applyWidgetAppearance(widgetElement);
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function buildStatsHtml(b) {
    const games = b.kind === 'items' ? b.games : b.gamesCount;
    const winRate = typeof b.winRate === 'number' ? b.winRate.toFixed(1) : b.winRate;
    return `${games ? `<span class="srw-tag-badge">${escapeHtml(t('{{count}} games', { count: games.toLocaleString() }))}</span>` : ''}
        ${winRate ? `<span class="srw-wr-badge">${winRate}% WR</span>` : ''}`;
}

function runeCardHtml(b) {
    const applied = isApplied(b.id);
    const spell1 = getSpellData(b.summonerSpell1);
    const spell2 = getSpellData(b.summonerSpell2);

    return `
    <div class="srw-build-card ${applied ? 'applied' : ''}" data-build-id="${escapeHtml(b.id)}">
        <div class="srw-build-icons">
            <img class="srw-keystone-icon" src="${escapeHtml(b.keystoneIcon || b.primaryStyleIcon)}" title="${escapeHtml(b.keystoneName)}">
            ${b.subStyleIcon ? `<img class="srw-substyle-icon" src="${escapeHtml(b.subStyleIcon)}" title="${escapeHtml(b.subStyleName)}">` : ''}
        </div>
        <div class="srw-build-info">
            <div class="srw-build-name">${escapeHtml(b.name)}</div>
            <div class="srw-build-meta">
                ${buildStatsHtml(b)}
                ${b.pickRate ? `<span>${b.pickRate}% Pick</span>` : ''}
            </div>
        </div>
        <div class="srw-build-actions">
            <div class="srw-spells-preview">
                ${spell1.icon ? `<img class="srw-spell-mini" src="${spell1.icon}" onerror="this.src='${spell1.cdn}'" title="${spell1.name || 'Spell 1'}">` : ''}
                ${spell2.icon ? `<img class="srw-spell-mini" src="${spell2.icon}" onerror="this.src='${spell2.cdn}'" title="${spell2.name || 'Spell 2'}">` : ''}
            </div>
            <button class="srw-apply-btn">${applied ? t('✓ Active') : t('Apply')}</button>
        </div>
    </div>`;
}

function itemCardHtml(b) {
    const applied = isApplied(b.id);
    const icons = b.items.core.map((id) => {
        const item = itemsById.get(id);
        const stat = b.itemStats?.[id];
        const title = stat ? `${item?.name} (${t('{{count}} games', { count: stat.games.toLocaleString() })})` : item?.name;
        const img = `<img class="srw-item-icon" src="${escapeHtml(item?.iconPath)}" title="${escapeHtml(title)}">`;
        return stat ? `<span class="srw-item-stat">${img}<span class="srw-wr-badge">${stat.winRate?.toFixed(1)}%</span></span>` : img;
    }).join('');

    // Per-item numbers need a row under the name; a core has one set of numbers for the card.
    const name = `<div class="srw-build-name">${escapeHtml(b.name)}</div>`;
    const body = b.itemStats
        ? `<div class="srw-build-info">${name}<div class="srw-item-row">${icons}</div></div>`
        : `<div class="srw-build-icons">${icons}</div>
        <div class="srw-build-info">${name}<div class="srw-build-meta">${buildStatsHtml(b)}</div></div>`;

    return `
    <div class="srw-build-card srw-item-card ${applied ? 'applied' : ''}" data-build-id="${escapeHtml(b.id)}">
        ${body}
        <div class="srw-build-actions">
            <button class="srw-apply-btn">${applied ? t('✓ Active') : t('Apply')}</button>
        </div>
    </div>`;
}

function noticesHtml() {
    return currentNotices.map(n => `<div class="srw-notice">${escapeHtml(n)}</div>`).join('');
}

// Runes first, then items; titles only when both are listed.
function buildListHtml(builds) {
    const runes = builds.filter(b => b.kind !== 'items').map(runeCardHtml);
    const items = builds.filter(b => b.kind === 'items').map(itemCardHtml);
    const title = (text) => (runes.length && items.length ? `<div class="srw-section-title">${escapeHtml(text)}</div>` : '');
    return [
        noticesHtml(),
        title(t('Runes')), ...runes,
        title(t('Items (counted separately from runes)')), ...items
    ].join('');
}

// builds: null while loading, [] when the source has nothing (failed=true when the request errored).
function renderWidget(champId, position, builds, failed = false) {
    if (currentPhase && currentPhase !== 'ChampSelect') {
        removeWidget();
        return;
    }

    if (!showWidget || !isEnabled) {
        removeWidget();
        return;
    }

    createWidgetStyles();

    const hasChamp = Boolean(champId && champId > 0);
    const champName = hasChamp 
        ? (Utils.GameData?.Assets?.getChampionName?.(champId) || `Champion ${champId}`) 
        : t('Select a Champion');
    const champIcon = hasChamp 
        ? `/lol-game-data/assets/v1/champion-icons/${champId}.png` 
        : '/lol-game-data/assets/v1/profile-icons/29.png';

    if (!widgetElement) {
        widgetElement = document.createElement('div');
        widgetElement.id = 'snooze-rune-widget';
        if (isWidgetCollapsed) widgetElement.classList.add('collapsed');
        document.body.appendChild(widgetElement);
        setupDraggable(widgetElement);
    }
    ensureActiveSource();
    const activeSourceInfo = getSource(activeSource);

    const isAutoOn = Utils.Store.get(MODULE_KEY, 'autoApplyOnLock') ?? autoApplyOnLock;

    const visibleSources = visibleSourceIds().map(getSource).filter(Boolean);

    const sourcePillsHtml = visibleSources.map(src => {
        const isActive = src.id === activeSource;
        const logoHtml = getSourceLogoHtml(src);
        return `
            <button class="srw-source-pill ${isActive ? 'active' : ''}" data-src="${src.id}" title="${escapeHtml(t(src.desc))}">
                ${logoHtml}
                <span>${src.name}</span>
            </button>`;
    }).join('');

    let buildsHtml = '';
    if (!hasChamp) {
        buildsHtml = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 16px;text-align:center;gap:10px;color:#8a9aaa;">
            <svg role="img" viewBox="0 0 24 24" width="28" height="28" fill="#c8aa6e" style="opacity:0.85;"><title>League of Legends</title><path d="m1.912 0 1.212 2.474v19.053L1.912 24h14.73l1.337-4.682H8.33V0ZM12 1.516c-.913 0-1.798.112-2.648.312v1.74a9.738 9.738 0 0 1 2.648-.368c5.267 0 9.536 4.184 9.536 9.348a9.203 9.203 0 0 1-2.3 6.086l-.273.954-.602 2.112c2.952-1.993 4.89-5.335 4.89-9.122C23.25 6.468 18.213 1.516 12 1.516Zm0 2.673c-.924 0-1.814.148-2.648.414v13.713h8.817a8.246 8.246 0 0 0 2.36-5.768c0-4.617-3.818-8.359-8.529-8.359zM2.104 7.312A10.858 10.858 0 0 0 .75 12.576c0 1.906.492 3.7 1.355 5.266z"/></svg>
            <div style="font-size:13.5px;font-weight:700;color:#f0e6d2;">${t('No Champion Selected')}</div>
            <div style="font-size:11.5px;line-height:1.45;color:#8a9aaa;max-width:280px;">${t('Hover or lock in a champion to view and apply meta runes.')}</div>
        </div>`;
    } else if (!builds) {
        buildsHtml = `<div style="text-align:center;padding:24px;color:#8a9aaa;font-size:12px;">${t('Loading builds...')}</div>`;
    } else if (builds.length === 0) {
        const source = activeSourceInfo?.name || activeSource;
        let message = t('{{source}} has no build for this champion and role.', { source });
        if (isItemMode(currentMode)) message = t('{{source}} has no item data for this champion.', { source });
        if (failed) message = t('Could not reach {{source}}. Try another source.', { source });
        buildsHtml = `${noticesHtml()}<div style="text-align:center;padding:24px;color:#8a9aaa;font-size:12px;">${escapeHtml(message)}</div>`;
    } else {
        buildsHtml = buildListHtml(builds);
    }

    const currentPosNorm = (position || '').toUpperCase();
    const roleOptions = [
        { val: '', label: t('ALL ROLES') },
        { val: 'TOP', label: t('TOP') },
        { val: 'JUNGLE', label: t('JUNGLE') },
        { val: 'MIDDLE', label: t('MIDDLE') },
        { val: 'BOTTOM', label: t('BOTTOM') },
        { val: 'UTILITY', label: t('SUPPORT') },
        { val: 'ARAM', label: t('ARAM') }
    ];

    const roleSelectHtml = isItemMode(currentMode) ? '' : `
        <select class="srw-role-select" title="${t('Change Role')}">
            ${roleOptions.map(r => {
                const isSel = (r.val === currentPosNorm) || (!r.val && (!currentPosNorm || currentPosNorm === 'ALL'));
                return `<option value="${r.val}" ${isSel ? 'selected' : ''}>${r.label}</option>`;
            }).join('')}
        </select>
    `;

    widgetElement.innerHTML = `
        <div class="srw-header">
            <div class="srw-header-left">
                <img class="srw-champ-icon" src="${champIcon}" onerror="this.style.opacity='0.4'">
                <div>
                    <div class="srw-champ-title">${escapeHtml(champName)}</div>
                    ${roleSelectHtml}
                </div>
            </div>
            <div class="srw-header-controls">
                <button class="srw-btn-icon srw-collapse-btn" title="${t('Minimize')}">─</button>
            </div>
        </div>
        <div class="srw-body">
            <div class="srw-source-bar">
                <div class="srw-source-pills">
                    ${sourcePillsHtml}
                </div>
            </div>
            ${buildsHtml}
        </div>
        <div class="srw-footer">
            <label class="srw-auto-apply-label">
                <input type="checkbox" class="srw-auto-cb" ${isAutoOn ? 'checked' : ''}>
                <span>${t('Auto-apply on lock')}</span>
            </label>
        </div>
    `;
    applyWidgetAppearance(widgetElement);

    // Controls
    const collapseBtn = widgetElement.querySelector('.srw-collapse-btn');
    const headerLeft = widgetElement.querySelector('.srw-header-left');
    const roleSelect = widgetElement.querySelector('.srw-role-select');

    roleSelect?.addEventListener('change', (e) => {
        e.stopPropagation();
        currentPosition = e.target.value;
        refreshBuilds();
    });
    roleSelect?.addEventListener('click', (e) => e.stopPropagation());
    roleSelect?.addEventListener('mousedown', (e) => e.stopPropagation());

    const toggleCollapse = (e) => {
        e.stopPropagation();
        setCollapsed(!isWidgetCollapsed);
    };

    collapseBtn?.addEventListener('click', toggleCollapse);
    headerLeft?.addEventListener('click', (e) => {
        if (e.target.closest('.srw-role-select')) return;
        if (isWidgetCollapsed) toggleCollapse(e);
    });

    const autoCb = widgetElement.querySelector('.srw-auto-cb');
    autoCb?.addEventListener('change', (e) => {
        Utils.Store.set(MODULE_KEY, 'autoApplyOnLock', e.target.checked);
        autoApplyOnLock = e.target.checked;
    });

    const pills = widgetElement.querySelectorAll('.srw-source-pill');
    pills.forEach(pill => {
        pill.addEventListener('click', (e) => {
            e.stopPropagation();
            activeSource = pill.getAttribute('data-src');
            refreshBuilds();
        });
    });

    const cards = widgetElement.querySelectorAll('.srw-build-card');
    cards.forEach(card => {
        const id = card.getAttribute('data-build-id');
        const targetBuild = (builds || []).find(b => b.id === id);
        if (targetBuild) {
            card.addEventListener('click', () => {
                applyBuild(targetBuild, false);
            });
        }
    });
}

function removeWidget() {
    if (widgetElement) {
        widgetElement.remove();
        widgetElement = null;
    }
    const nodes = document.querySelectorAll('#snooze-rune-widget');
    nodes.forEach(el => el.remove());
}

function setupDraggable(el) {
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initialX = 0;
    let initialY = 0;

    // The header is re-created on every render, so listen on the widget root.
    el.addEventListener('mousedown', (e) => {
        if (!e.target.closest('.srw-header')) return;
        if (e.target.closest('.srw-header-controls') || e.target.closest('.srw-role-select')) return;
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = el.getBoundingClientRect();
        initialX = rect.left;
        initialY = rect.top;

        const onMouseMove = (moveEvent) => {
            if (!isDragging) return;
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            savedPosition = {
                h: 'left',
                v: 'top',
                x: Math.max(10, Math.min(window.innerWidth - rect.width - 10, initialX + dx)),
                y: Math.max(10, Math.min(window.innerHeight - rect.height - 10, initialY + dy))
            };
            applyWidgetAppearance(el);
        };

        const onMouseUp = () => {
            if (isDragging) {
                isDragging = false;
                savePosition(el);
            }
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    });
}

// ---------------------------------------------------------
// Champ Select Session Watcher
// ---------------------------------------------------------

// The champ-select session has no queue info; the gameflow session does.
async function refreshQueueInfo() {
    const gameflow = await Utils.LCU.get('/lol-gameflow/v1/session').catch(() => null);
    const queue = gameflow?.gameData?.queue;
    currentQueueId = Number(queue?.id) || 0;
    currentGameMode = String(queue?.gameMode || gameflow?.map?.gameMode || '').toUpperCase();
}

async function onChampSelectSession(session) {
    if (currentPhase && currentPhase !== 'ChampSelect') {
        removeWidget();
        return;
    }

    if (!isEnabled || !session || !session.gameId) {
        removeWidget();
        return;
    }

    const isNewGame = session.gameId !== lastGameId;
    if (isNewGame) {
        lastGameId = session.gameId;
        autoAppliedChampionId = 0;
        appliedIds = {};
        currentChampionId = 0;
        queueInfoPromise = refreshQueueInfo();
    }
    await queueInfoPromise;

    const mode = resolveMode(currentGameMode, Number(currentQueueId || session.queueId || 0));
    const perksDisabled = session.hasCustomPerks === false || session.allowPerks === false || session.perksEnabled === false;
    if (!mode || (modeHasRunes(mode) && perksDisabled)) {
        removeWidget();
        return;
    }
    if (mode !== currentMode) {
        // A tab that only the previous mode forced must not stick.
        currentMode = mode;
        activeSource = isItemMode(mode) ? visibleSourceIds()[0] : defaultSource;
        ensureActiveSource();
    }

    const localCellId = session.localPlayerCellId;
    let myCell = session.myTeam?.find(m => m.cellId === localCellId) 
              || session.theirTeam?.find(m => m.cellId === localCellId);
    
    // In Practice Tool / Custom single-player lobbies
    if (!myCell && Array.isArray(session.myTeam) && session.myTeam.length > 0) {
        myCell = session.myTeam[0];
    }
    if (!myCell) {
        if (currentPhase === 'ChampSelect' && !widgetElement) {
            renderWidget(0, '', []);
        } else if (currentPhase !== 'ChampSelect') {
            removeWidget();
        }
        return;
    }

    let sessionPosition = normalizePosition(myCell.assignedPosition);
    if (aramModeHandling && currentGameMode === 'ARAM') sessionPosition = 'ARAM';
    if (isItemMode(mode)) sessionPosition = '';

    let champId = 0;
    const allActions = session.actions ? (Array.isArray(session.actions) ? session.actions.flat(3) : []) : [];

    // 1. Prioritize active in-progress pick/vote action (tracks real-time grid clicks / hover in Practice Tool, Custom, Blind, Draft)
    const activePickAction = allActions.find(a => 
        (a.actorCellId === localCellId || a.actorCellId === myCell.cellId) && 
        (a.type === 'pick' || a.type === 'vote') && 
        !a.completed && 
        a.championId > 0
    );
    if (activePickAction) {
        champId = activePickAction.championId;
    }

    // 2. Locked / picked champion from cell
    if (!champId && myCell.championId > 0) {
        champId = myCell.championId;
    }

    // 3. Completed pick action
    if (!champId) {
        const completedAction = allActions.find(a => 
            (a.actorCellId === localCellId || a.actorCellId === myCell.cellId) && 
            a.type === 'pick' && 
            a.completed && 
            a.championId > 0
        );
        if (completedAction) {
            champId = completedAction.championId;
        }
    }

    // 4. Fallback to pick intent or any action for user
    if (!champId) {
        champId = myCell.championPickIntent || 0;
    }
    if (!champId) {
        const anyAction = allActions.find(a => 
            (a.actorCellId === localCellId || a.actorCellId === myCell.cellId) && 
            a.championId > 0
        );
        if (anyAction) {
            champId = anyAction.championId;
        }
    }

    const isLocked = myCell.championId > 0 || allActions.some(a => 
        (a.actorCellId === localCellId || a.actorCellId === myCell.cellId) && 
        a.type === 'pick' && 
        a.completed && 
        a.championId > 0
    );

    if (isNewGame || champId !== currentChampionId) {
        // A role picked in the widget only lasts for the champion it was picked for.
        currentChampionId = champId;
        currentPosition = sessionPosition;
        appliedIds = {};
        currentBuilds = [];
        const builds = await refreshBuilds();
        if (builds?.length && isLocked && autoApplyOnLock && autoAppliedChampionId !== champId && champId === currentChampionId) {
            autoAppliedChampionId = champId;
            autoApply(builds);
        }
    } else {
        if (!widgetElement) renderWidget(champId, currentPosition, currentBuilds);
        if (isLocked && autoApplyOnLock && autoAppliedChampionId !== champId && currentBuilds.length > 0) {
            autoAppliedChampionId = champId;
            autoApply(currentBuilds);
        }
    }
}

// ---------------------------------------------------------
// Settings & Lifecycle
// ---------------------------------------------------------

const KEY_MASK = '••••••••';

function saveAramggKey(key) {
    aramggKey = key;
    Utils.Store.set(MODULE_KEY, 'aramggKey', key);
    // Mayhem results depend on the key.
    for (const cacheKey of [...buildsCache.keys()]) {
        if (cacheKey.startsWith('mayhem_')) buildsCache.delete(cacheKey);
    }
    // The mode outlives a game, so the next Mayhem champ select would keep the old tab.
    if (currentMode === 'mayhem') {
        activeSource = visibleSourceIds()[0];
        if (widgetElement) refreshBuilds();
    }
}

function renderExtraSettings(container) {
    const visibleSources = ALL_SOURCES.filter(s => enabledSources.includes(s.id));
    const sourceOptionsHtml = (visibleSources.length > 0 ? visibleSources : ALL_SOURCES).map(src => {
        return `<option value="${src.id}" ${defaultSource === src.id ? 'selected' : ''}>${src.name} (${escapeHtml(t(src.desc))})</option>`;
    }).join('');

    const sourceTogglesHtml = ALL_SOURCES.map(src => {
        const isChecked = enabledSources.includes(src.id);
        const logoHtml = getSourceLogoHtml(src);
        return `
            <label style="display:flex;align-items:center;gap:8px;padding:6px 10px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:6px;cursor:pointer;user-select:none;transition:border-color 0.15s;">
                <input type="checkbox" class="srw-source-checkbox" data-source-id="${src.id}" ${isChecked ? 'checked' : ''} style="accent-color:#0ac8b9;cursor:pointer;">
                ${logoHtml}
                <span style="font-size:12px;font-weight:700;color:#f0e6d2;">${src.name}</span>
            </label>
        `;
    }).join('');

    container.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:14px;width:100%;">
            <!-- Row 1: Flash Key & Default Source -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                    <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('Flash Key Slot')}</div>
                    <div style="font-size:11px;color:#8a9aaa;margin-bottom:8px;">${t('Choose preferred slot for Flash spell.')}</div>
                    <select id="srw-flash-key-select" style="background:#111;color:#f0e6d2;border:1px solid #3e2e13;padding:6px 10px;border-radius:4px;width:100%;outline:none;">
                        <option value="D" ${flashKeyPreference === 'D' ? 'selected' : ''}>${t('D Key')}</option>
                        <option value="F" ${flashKeyPreference === 'F' ? 'selected' : ''}>${t('F Key')}</option>
                        <option value="keep" ${flashKeyPreference === 'keep' ? 'selected' : ''}>${t('Keep Default')}</option>
                    </select>
                </div>
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                    <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('Default Build Source')}</div>
                    <div style="font-size:11px;color:#8a9aaa;margin-bottom:8px;">${t('Primary data provider for runes & spells.')}</div>
                    <select id="srw-source-select" style="background:#111;color:#f0e6d2;border:1px solid #3e2e13;padding:6px 10px;border-radius:4px;width:100%;outline:none;">
                        ${sourceOptionsHtml}
                    </select>
                </div>
            </div>

            <!-- Row 2: Widget Scale & Opacity & Position Reset -->
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                    <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('Widget Scale')}</div>
                    <div style="font-size:11px;color:#8a9aaa;margin-bottom:8px;">${t('Adjust size for your screen resolution.')}</div>
                    <select id="srw-scale-select" style="background:#111;color:#f0e6d2;border:1px solid #3e2e13;padding:6px 10px;border-radius:4px;width:100%;outline:none;">
                        <option value="0.85" ${widgetScale === 0.85 ? 'selected' : ''}>${t('Compact (85%)')}</option>
                        <option value="1.0" ${widgetScale === 1.0 ? 'selected' : ''}>${t('Standard (100%)')}</option>
                        <option value="1.15" ${widgetScale === 1.15 ? 'selected' : ''}>${t('Large (115%)')}</option>
                    </select>
                </div>

                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                    <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('Widget Opacity')}</div>
                    <div style="font-size:11px;color:#8a9aaa;margin-bottom:8px;">${t('Panel transparency level.')}</div>
                    <input type="range" id="srw-opacity-slider" min="0.60" max="1.0" step="0.05" value="${widgetOpacity}" style="width:100%;accent-color:#0ac8b9;cursor:pointer;">
                </div>

                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;">
                    <div>
                        <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('Widget Position')}</div>
                        <div style="font-size:11px;color:#8a9aaa;">${t('Restore default bottom-right position.')}</div>
                    </div>
                    <button id="srw-reset-pos-btn" style="background:rgba(200,170,110,0.15);border:1px solid rgba(200,170,110,0.3);color:#f0e6d2;padding:6px 10px;border-radius:4px;font-size:12px;font-weight:700;cursor:pointer;width:100%;">${t('Reset Position')}</button>
                </div>
            </div>

            <!-- Row 3: Auto-Collapse on Apply & Audio Chime -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:2px;">${t('Auto-Collapse on Apply')}</div>
                        <div style="font-size:11px;color:#8a9aaa;">${t('Automatically collapse the widget to a mini badge after applying runes.')}</div>
                    </div>
                    <input type="checkbox" id="srw-auto-collapse-cb" ${autoCollapseOnApply ? 'checked' : ''} style="accent-color:#0ac8b9;width:18px;height:18px;cursor:pointer;">
                </div>

                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:2px;">${t('Audio Notification')}</div>
                        <div style="font-size:11px;color:#8a9aaa;">${t('Play subtle chime when runes & spells are imported.')}</div>
                    </div>
                    <input type="checkbox" id="srw-sound-cb" ${playApplySound ? 'checked' : ''} style="accent-color:#0ac8b9;width:18px;height:18px;cursor:pointer;">
                </div>
            </div>

            <!-- Row 4: aramgg key -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                <div style="font-size:13px;font-weight:700;color:#c8aa6e;margin-bottom:4px;">${t('aramgg API Key')}</div>
                <div style="font-size:11px;color:#8a9aaa;margin-bottom:8px;">${t('Unlocks Mayhem item statistics. Sign in with GitHub at data.dtodo.cn/developer.html for a free key (200 credits a day, 2 per champion).')
                    .replace(ARAMGG_KEY_PAGE, `<a class="srw-key-link" href="https://${ARAMGG_KEY_PAGE}" style="color:#c8aa6e;text-decoration:underline;cursor:pointer;">${ARAMGG_KEY_PAGE}</a>`)}</div>
                <div style="display:flex;gap:8px;">
                    <input type="password" id="srw-aramgg-key" autocomplete="off" placeholder="${aramggKey ? KEY_MASK : escapeHtml(t('Paste your key'))}" style="flex:1;background:#111;color:#f0e6d2;border:1px solid #3e2e13;padding:6px 10px;border-radius:4px;outline:none;">
                    <button id="srw-aramgg-remove" style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:#8a9aaa;padding:6px 10px;border-radius:4px;font-size:12px;cursor:pointer;">${t('Remove Key')}</button>
                </div>
            </div>

            <!-- Row 5: Source Customizer -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(200,170,110,0.15);border-radius:8px;padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <div>
                        <div style="font-size:13px;font-weight:700;color:#c8aa6e;">${t('Enabled Meta Sources')}</div>
                        <div style="font-size:11px;color:#8a9aaa;">${t('Choose which source tabs to display in the champ select widget.')}</div>
                    </div>
                    <div style="display:flex;gap:6px;">
                        <button id="srw-select-all-btn" style="background:rgba(200,170,110,0.15);border:1px solid rgba(200,170,110,0.3);color:#f0e6d2;padding:2px 8px;border-radius:4px;font-size:10px;cursor:pointer;">${t('Select All')}</button>
                        <button id="srw-deselect-all-btn" style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:#8a9aaa;padding:2px 8px;border-radius:4px;font-size:10px;cursor:pointer;">${t('Clear')}</button>
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(130px, 1fr));gap:8px;">
                    ${sourceTogglesHtml}
                </div>
            </div>
        </div>
    `;

    // The client opens window.open targets in the default browser; a plain link would navigate the client.
    container.querySelector('.srw-key-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        window.open(e.currentTarget.href, '_blank');
    });
    const keyInput = container.querySelector('#srw-aramgg-key');
    keyInput?.addEventListener('change', () => {
        const key = keyInput.value.trim();
        keyInput.value = '';
        if (!key) return;
        saveAramggKey(key);
        keyInput.placeholder = KEY_MASK;
        Utils.Toast.success(t('aramgg key saved.'));
    });
    container.querySelector('#srw-aramgg-remove')?.addEventListener('click', (e) => {
        e.preventDefault();
        saveAramggKey('');
        keyInput.value = '';
        keyInput.placeholder = t('Paste your key');
    });

    const collapseCb = container.querySelector('#srw-auto-collapse-cb');
    collapseCb?.addEventListener('change', (e) => {
        autoCollapseOnApply = e.target.checked;
        Utils.Store.set(MODULE_KEY, 'autoCollapseOnApply', e.target.checked);
    });

    const soundCb = container.querySelector('#srw-sound-cb');
    soundCb?.addEventListener('change', (e) => {
        playApplySound = e.target.checked;
        Utils.Store.set(MODULE_KEY, 'playApplySound', e.target.checked);
    });

    const flashSel = container.querySelector('#srw-flash-key-select');
    flashSel?.addEventListener('change', (e) => {
        flashKeyPreference = e.target.value;
        Utils.Store.set(MODULE_KEY, 'flashKey', e.target.value);
    });

    const srcSel = container.querySelector('#srw-source-select');
    srcSel?.addEventListener('change', (e) => {
        defaultSource = e.target.value;
        activeSource = e.target.value;
        Utils.Store.set(MODULE_KEY, 'source', e.target.value);
    });

    const scaleSel = container.querySelector('#srw-scale-select');
    scaleSel?.addEventListener('change', (e) => {
        widgetScale = Number(e.target.value);
        Utils.Store.set(MODULE_KEY, 'widgetScale', widgetScale);
        applyWidgetAppearance(widgetElement);
    });

    const opacitySlider = container.querySelector('#srw-opacity-slider');
    opacitySlider?.addEventListener('input', (e) => {
        widgetOpacity = Number(e.target.value);
        Utils.Store.set(MODULE_KEY, 'widgetOpacity', widgetOpacity);
        applyWidgetAppearance(widgetElement);
    });

    const resetPosBtn = container.querySelector('#srw-reset-pos-btn');
    resetPosBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        savedPosition = null;
        Utils.Store.set(MODULE_KEY, 'savedPosition', null);
        applyWidgetAppearance(widgetElement);
        Utils.Toast.info(t('Widget position reset!'));
    });

    const cbs = container.querySelectorAll('.srw-source-checkbox');
    const updateEnabledSources = () => {
        const selected = [];
        cbs.forEach(cb => {
            if (cb.checked) selected.push(cb.getAttribute('data-source-id'));
        });
        enabledSources = selected.length > 0 ? selected : [ALL_SOURCES[0].id];
        Utils.Store.set(MODULE_KEY, 'enabledSources', enabledSources);
        if (!enabledSources.includes(activeSource)) {
            activeSource = enabledSources[0];
            if (widgetElement) refreshBuilds();
        } else if (widgetElement) {
            renderWidget(currentChampionId, currentPosition, currentBuilds);
        }
    };

    cbs.forEach(cb => {
        cb.addEventListener('change', updateEnabledSources);
    });

    const selectAllBtn = container.querySelector('#srw-select-all-btn');
    selectAllBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        cbs.forEach(cb => cb.checked = true);
        updateEnabledSources();
    });

    const deselectAllBtn = container.querySelector('#srw-deselect-all-btn');
    deselectAllBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        cbs.forEach((cb, idx) => cb.checked = idx === 0);
        updateEnabledSources();
    });
}

export function init(context) {
    loadSettings();

    if (window.HexManager && window.HexManager.registerModule) {
        window.HexManager.registerModule({
            id: MODULE_KEY,
            name: t('Auto Rune & Spells'),
            description: t('Imports rune pages, summoner spells and item sets from real OP.GG and U.GG statistics or Riot recommended pages, with a champ-select build selector widget.'),
            settings: [
                {
                    type: 'toggle',
                    id: 'sm:autoRuneImporterEnabled',
                    label: t('Enable Auto Rune & Spells Importer'),
                    value: isEnabled,
                    onChange: (v) => {
                        isEnabled = v;
                        Utils.Store.set(MODULE_KEY, 'enabled', v);
                        if (!v) removeWidget();
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneAutoApply',
                    label: t('Auto-Apply Best Build on Champion Lock'),
                    value: autoApplyOnLock,
                    onChange: (v) => {
                        autoApplyOnLock = v;
                        Utils.Store.set(MODULE_KEY, 'autoApplyOnLock', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneImportSpells',
                    label: t('Import Recommended Summoner Spells'),
                    value: importSpells,
                    onChange: (v) => {
                        importSpells = v;
                        Utils.Store.set(MODULE_KEY, 'importSpells', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneImportItemSets',
                    label: t('Import Recommended Item Sets'),
                    value: importItemSets,
                    onChange: (v) => {
                        importItemSets = v;
                        Utils.Store.set(MODULE_KEY, 'importItemSets', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneShowWidget',
                    label: t('Show Champ Select Build Selector Widget'),
                    value: showWidget,
                    onChange: (v) => {
                        showWidget = v;
                        Utils.Store.set(MODULE_KEY, 'showWidget', v);
                        if (!v) removeWidget();
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneAutoCollapse',
                    label: t('Auto-Collapse Widget After Applying Runes'),
                    value: autoCollapseOnApply,
                    onChange: (v) => {
                        autoCollapseOnApply = v;
                        Utils.Store.set(MODULE_KEY, 'autoCollapseOnApply', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRunePlaySound',
                    label: t('Play Hextech Audio Chime on Apply'),
                    value: playApplySound,
                    onChange: (v) => {
                        playApplySound = v;
                        Utils.Store.set(MODULE_KEY, 'playApplySound', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneJunglerSmite',
                    label: t('Smart Jungler Smite & Flash Handling'),
                    value: junglerSmiteHandling,
                    onChange: (v) => {
                        junglerSmiteHandling = v;
                        Utils.Store.set(MODULE_KEY, 'junglerSmiteHandling', v);
                    }
                },
                {
                    type: 'toggle',
                    id: 'sm:autoRuneAramMode',
                    label: t('Use ARAM Builds in ARAM'),
                    value: aramModeHandling,
                    onChange: (v) => {
                        aramModeHandling = v;
                        Utils.Store.set(MODULE_KEY, 'aramModeHandling', v);
                    }
                },
                {
                    type: 'custom',
                    render: (row) => renderExtraSettings(row)
                }
            ]
        });
    }

    installChampSelectEmberHook();
}

let _champSelectHookCleanup = null;

function installChampSelectEmberHook() {
    if (!Utils.Hooks?.Ember?.registerRule) return;
    _champSelectHookCleanup = Utils.Hooks.Ember.registerRule({
        name: 'autoRune-champ-select-hook',
        matcher: 'champion-select',
        hookMethods: [
            {
                name: 'didInsertElement',
                callback(Ember, original, ...args) {
                    original(...args);
                    Utils.Debug.log('[AutoRune]', 'Ember champion-select mounted - fetching session.');
                    Utils.LCU.get('/lol-champ-select/v1/session')
                        .then(onChampSelectSession)
                        .catch(() => {});

                    if (this.addObserver) {
                        this._smRuneSessionHandler = () => {
                            const sess = this.get && this.get('session');
                            if (sess) onChampSelectSession(sess);
                        };
                        this.addObserver('session.timer.phase', this, '_smRuneSessionHandler');
                        this.addObserver('session.localPlayerCellId', this, '_smRuneSessionHandler');
                    }
                }
            },
            {
                name: 'willDestroyElement',
                callback(Ember, original, ...args) {
                    if (this.removeObserver && this._smRuneSessionHandler) {
                        this.removeObserver('session.timer.phase', this, '_smRuneSessionHandler');
                        this.removeObserver('session.localPlayerCellId', this, '_smRuneSessionHandler');
                    }
                    original(...args);
                    removeWidget();
                    currentChampionId = 0;
                }
            }
        ]
    });
}

export function load() {
    loadSettings();

    if (Utils.LCU?.observe) {
        if (sessionUnsub) sessionUnsub();
        sessionUnsub = Utils.LCU.observe('/lol-champ-select/v1/session', (e) => {
            const data = (typeof e === 'object' && e !== null && 'data' in e) ? e.data : e;
            onChampSelectSession(data);
        });

        if (gameflowUnsub) gameflowUnsub();
        gameflowUnsub = Utils.LCU.observe('/lol-gameflow/v1/gameflow-phase', (e) => {
            const phase = (typeof e === 'object' && e !== null && 'data' in e) ? e.data : e;
            currentPhase = phase;
            if (phase !== 'ChampSelect') {
                removeWidget();
                currentChampionId = 0;
            } else {
                Utils.LCU.get('/lol-champ-select/v1/session').then(onChampSelectSession).catch(() => {});
            }
        });

        // Initial phase query
        Utils.LCU.get('/lol-gameflow/v1/gameflow-phase').then(phase => {
            currentPhase = (typeof phase === 'string') ? phase : phase?.data;
            if (currentPhase === 'ChampSelect') {
                Utils.LCU.get('/lol-champ-select/v1/session').then(onChampSelectSession).catch(() => {});
            } else {
                removeWidget();
            }
        }).catch(() => {});
    }
}

export function unload() {
    if (sessionUnsub) sessionUnsub();
    sessionUnsub = null;
    if (gameflowUnsub) gameflowUnsub();
    gameflowUnsub = null;
    _champSelectHookCleanup?.();
    _champSelectHookCleanup = null;
    currentPhase = null;
    removeWidget();
    currentChampionId = 0;
    buildsCache.clear();
}
