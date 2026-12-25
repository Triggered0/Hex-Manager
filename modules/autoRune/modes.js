/**
 * Which game mode champ select is for, and what Auto Rune can offer in it. Pure.
 * mode: 'ranked' | 'aram' | 'urf' | 'arena' | 'mayhem' | null (nothing to offer).
 */

// Exact names: a mode this table does not know gets no suggestion, so it never
// falls back to ranked builds.
const MODE_BY_NAME = {
    CLASSIC: 'ranked',
    PRACTICETOOL: 'ranked',
    SWIFTPLAY: 'ranked',
    ARAM: 'aram',
    URF: 'urf',
    ARURF: 'urf',
    SNOWURF: 'urf',
    CHERRY: 'arena',
    KIWI: 'mayhem'
};

// Used only when the client gave no mode name.
const MODE_BY_QUEUE = {
    1700: 'arena', 1710: 'arena', 1750: 'arena',
    2400: 'mayhem', 3270: 'mayhem',
    900: 'urf', 1900: 'urf',
    450: 'aram'
};

const UNSUPPORTED_QUEUE_IDS = [
    2450, 3280,                     // Mayhem variants without data
    1090, 1100, 1110, 1130, 1160,   // TFT
    1810, 1820, 1830, 1840, 1850,   // Swarm
    2000, 2010, 2020                // Tutorial
];

const MAP_ID = { ranked: 11, aram: 12, urf: 11, arena: 30, mayhem: 12 };

export function resolveMode(gameMode, queueId) {
    if (gameMode) return MODE_BY_NAME[gameMode] || null;
    if (MODE_BY_QUEUE[queueId]) return MODE_BY_QUEUE[queueId];
    return UNSUPPORTED_QUEUE_IDS.includes(queueId) ? null : 'ranked';
}

// The user's source toggles cover ranked and ARAM; a fun mode shows what has its data.
export function modeSources(mode, { enabledSources = [], hasAramggKey = false } = {}) {
    if (mode === 'urf' || mode === 'arena') return ['opgg'];
    if (mode === 'mayhem') return hasAramggKey ? ['aramgg', 'ugg'] : ['ugg'];
    return enabledSources.slice();
}

export function modeMapId(mode) {
    return MAP_ID[mode] || 11;
}

export function modeHasRunes(mode) {
    return mode === 'ranked' || mode === 'aram' || mode === 'urf';
}

export function isItemMode(mode) {
    return mode === 'urf' || mode === 'arena' || mode === 'mayhem';
}

// Accepts '16.04' and '16_24'; unknown patches are never called older.
export function isOlderPatch(dataPatch, livePatch) {
    if (!dataPatch || !livePatch) return false;
    const [a1, a2] = String(dataPatch).split(/[._]/).map(Number);
    const [b1, b2] = String(livePatch).split(/[._]/).map(Number);
    return a1 < b1 || (a1 === b1 && a2 < b2);
}
