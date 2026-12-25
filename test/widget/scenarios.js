// One entry per widget behaviour; each gets a fresh instance of the importer module.
import { calls, logs, lcu, lcuFail, lcuDelay, store, reset, emit } from './stub.js';

const realFetch = window.fetch.bind(window);
const fixture = async (name) => (await realFetch(`/test/fixtures/autoRune/${name}`)).json();
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const PERKSTYLES = await fixture('perkstyles.json');
const ITEMS = await fixture('items.json');
const VERSIONS = await fixture('ugg_versions.json');

const OPGG = 'https://lol-api-champion.op.gg/api/global/champions';
const UGG = 'https://stats2.u.gg/lol/1.5';
const VERSIONS_URL = 'https://static.bigbrain.gg/assets/lol/riot_patch_update/prod/ugg/ugg-api-versions.json';
const ARAMGG = (id) => `https://data.dtodo.cn/api/v1/en/champions/${id}.json`;
const ARAMGG_BODY = await fixture('aramgg_4.json');
const ARAMGG_CONFIG = 'https://data.dtodo.cn/api/v1/en/config.json';
const SETS_URL = '/lol-item-sets/v1/item-sets/1/sets';
const ROUTES = {
    [`${OPGG}/ranked/103/MID`]: { body: await fixture('opgg_ranked_103_MID.json') },
    [`${OPGG}/urf/22/NONE`]: { body: await fixture('opgg_urf_22.json') },
    [`${OPGG}/urf/4/NONE`]: { body: await fixture('opgg_urf_4.json') },
    [`${OPGG}/arena/145`]: { body: await fixture('opgg_arena_145.json') },
    [`${OPGG}/arena/4`]: { body: await fixture('opgg_arena_4.json') },
    [`${UGG}/overview/16_24/normal_aram/103/1.5.0.json`]: { body: await fixture('ugg_aram_103.json') },
    [VERSIONS_URL]: { body: VERSIONS },
    [ARAMGG_CONFIG]: { body: { dataVersion: '16.24.5' } },
    [ARAMGG(4)]: { body: ARAMGG_BODY },
    [`${OPGG}/aram/4/NONE`]: { body: await fixture('opgg_aram_4.json') }
};

// Network: only the routes of the running scenario answer; every request is recorded.
let requests = [];
let routes = {};
window.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), headers: { ...options.headers } });
    const route = routes[url];
    if (!route) return new Response('{}', { status: 404 });
    if (route.delay) await sleep(route.delay);
    if (route.fail) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(route.body), { status: route.status || 200 });
};

let gameId = 0;
function session({ champ, position = '', extra = {} }) {
    return {
        gameId,
        localPlayerCellId: 0,
        myTeam: [{ cellId: 0, championId: champ, assignedPosition: position }],
        actions: [],
        ...extra
    };
}

function setGame({ mode = 'CLASSIC', queueId = 420, ...rest }) {
    gameId++;
    lcu['/lol-gameflow/v1/session'] = { gameData: { queue: { id: queueId, gameMode: mode } } };
    lcu['/lol-champ-select/v1/session'] = session(rest);
}

let instance = 0;
let current = null;
async function start({ settings = {}, overrides = {}, delays = {}, ...game }) {
    reset();
    Object.assign(lcuDelay, delays);
    requests = [];
    routes = { ...ROUTES, ...overrides };
    Object.assign(store, settings);
    Object.assign(lcu, {
        '/lol-game-data/assets/v1/perkstyles.json': PERKSTYLES,
        '/lol-game-data/assets/v1/perks.json': [],
        '/lol-game-data/assets/v1/items.json': ITEMS,
        '/lol-gameflow/v1/gameflow-phase': 'ChampSelect',
        '/lol-perks/v1/pages': [],
        '/lol-summoner/v1/current-summoner': { summonerId: 1, accountId: 2 },
        [SETS_URL]: { accountId: 2, itemSets: [{ uid: 'mine', title: 'My set' }] }
    });
    setGame(game);
    current = await import(`/modules/autoRuneImporter.js?n=${++instance}`);
    current.load();
    await sleep(500);
    return current;
}

function eq(actual, expected, label) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

const $$ = (selector) => [...document.querySelectorAll(selector)];
const names = (selector) => $$(`${selector} .srw-build-name`).map(el => el.textContent.trim());

export const results = [];
async function scenario(name, run) {
    try {
        await run();
        results.push({ name });
    } catch (e) {
        results.push({ name, error: e.message });
    } finally {
        current?.unload();
        current = null;
    }
}

await scenario('ranked-cards', async () => {
    await start({ champ: 103, position: 'middle' });
    eq($$('.srw-build-card').length, 4, 'rune cards');
});

const ARENA = { mode: 'CHERRY', queueId: 1750, champ: 145 };
const URF = { mode: 'URF', queueId: 900, champ: 22 };
const MAYHEM = { mode: 'KIWI', queueId: 2400, champ: 103 };
const RUNE_CARD = '.srw-build-card:not(.srw-item-card)';
const tabs = () => $$('.srw-source-pill').map(el => el.dataset.src);
const notices = () => $$('.srw-notice').map(el => el.textContent.trim()).join(' | ');
const check = (ok, label) => { if (!ok) throw new Error(label); };

async function arenaCards(extra) {
    await start({ ...ARENA, extra });
    eq(names('.srw-item-card'), ['On-hit', 'Crit'], 'item cards');
    eq($$('.srw-item-card')[0]?.querySelectorAll('.srw-item-icon').length, 3, 'core icons');
    eq($$('.srw-keystone-icon').length, 0, 'keystone icons');
    eq($$('.srw-role-select').length, 0, 'role select');
    eq(tabs(), ['opgg'], 'source tabs');
}
await scenario('arena-cards', () => arenaCards({}));
await scenario('arena-perk-flags', () => arenaCards({ allowPerks: false }));

await scenario('urf-sections', async () => {
    await start(URF);
    eq($$(RUNE_CARD).length, 4, 'rune cards');
    eq($$('.srw-item-card').length, 3, 'item cards');
    eq($$('.srw-section-title').length, 2, 'section titles');
    eq(notices(), 'Data from patch 16.04, older than the live patch 16.24', 'notice');
    eq(requests.filter(r => r.url.startsWith(OPGG)).length, 1, 'OP.GG requests');
});

await scenario('urf-no-data', async () => {
    await start({ ...URF, overrides: { [`${OPGG}/urf/22/NONE`]: { body: { meta: { version: '16.04' }, data: { runes: [], core_items: [] } } } } });
    eq($$('.srw-build-card').length, 0, 'cards');
    check(document.querySelector('.srw-body')?.textContent.includes('OP.GG has no item data for this champion.'), 'no-data text missing');
    eq(requests.filter(r => r.url.includes('/ranked/')).length, 0, 'ranked requests');
});

await scenario('mayhem-no-key', async () => {
    await start(MAYHEM);
    eq(names('.srw-item-card'), ['AP'], 'item cards');
    eq(tabs(), ['ugg'], 'source tabs');
    eq(notices(), 'Normal ARAM data, not Mayhem. | Data from patch 16.24', 'notices');
});

await scenario('hidden-modes', async () => {
    for (const [mode, queueId] of [['KIWI_JADE', 2450], ['ONEFORALL', 1020], ['NEXUSBLITZ', 1300]]) {
        await start({ mode, queueId, champ: 103 });
        eq($$('#snooze-rune-widget').length, 0, `${mode} widget`);
        eq(requests.length, 0, `${mode} requests`);
        current.unload();
    }
});

await scenario('patch-unknown', async () => {
    await start({ ...URF, overrides: { [VERSIONS_URL]: { fail: true } } });
    eq(notices(), 'Data from patch 16.04', 'notice');
    eq($$('.srw-item-card').length, 3, 'item cards');
});

await scenario('source-reset', async () => {
    await start({ ...ARENA, settings: { source: 'ugg' } });
    eq(tabs(), ['opgg'], 'arena tabs');
    setGame({ champ: 103, position: 'middle' });
    emit('/lol-champ-select/v1/session', lcu['/lol-champ-select/v1/session']);
    await sleep(500);
    eq(document.querySelector('.srw-source-pill.active')?.dataset.src, 'ugg', 'active tab');
});

const click = async (selector, index = 0) => {
    const card = $$(selector)[index];
    check(card, `no card ${selector} #${index}`);
    card.click();
    await sleep(300);
};
const sent = (method) => calls.filter(c => c[0] === method);
const itemSetWrites = () => calls.filter(c => c[0] === 'PUT' && c[1] === SETS_URL);
const managed = (write) => write[2].itemSets.filter(s => s.uid.startsWith('hex-autorune-item'));
const ownSet = (write) => managed(write)[0];
const toasts = (level) => logs.filter(l => l[0] === level).map(l => l[1]);
const block = (set, type) => set.blocks.find(b => b.type === type)?.items.map(i => i.id);

await scenario('arena-apply', async () => {
    await start(ARENA);
    await click('.srw-item-card', 1);   // Crit
    eq(itemSetWrites().length, 1, 'item set writes');
    const set = ownSet(itemSetWrites()[0]);
    eq(set.title, 'Hex: Champ145 Crit (OP.GG)', 'title');
    eq(set.associatedMaps, [30], 'maps');
    eq(set.associatedChampions, [145], 'champions');
    eq(block(set, 'Core Build'), ['226676', '223031', '223036'], 'core ids');
    eq(set.blocks.map(b => b.type), ['Core Build', 'Boots', 'Situational & Late Game'], 'blocks');
    eq(itemSetWrites()[0][2].itemSets.map(s => s.uid), ['mine', 'hex-autorune-item-0', 'hex-autorune-item-1'], 'sets');
    eq(managed(itemSetWrites()[0]).map(s => [s.title, s.sortorder]), [['Hex: Champ145 Crit (OP.GG)', 0], ['Hex: Champ145 On-hit (OP.GG)', 1]], 'titles');
    eq(toasts('toast'), ['Added item sets: Crit, On-hit (OP.GG)'], 'toast');
    eq(sent('POST').length + sent('PATCH').length, 0, 'rune or spell writes');
    eq(names('.srw-item-card.applied'), ['On-hit', 'Crit'], 'applied cards');
});

await scenario('urf-apply-both', async () => {
    await start(URF);
    await click(RUNE_CARD);
    await click('.srw-item-card');
    eq(sent('POST').map(c => c[1]), ['/lol-perks/v1/pages'], 'rune page writes');
    eq(sent('PATCH').length, 1, 'spell writes');
    eq(itemSetWrites().length, 1, 'item set writes');
    eq(ownSet(itemSetWrites()[0]).associatedMaps, [11], 'maps');
    eq($$('.srw-build-card.applied').length, 4, 'applied cards');   // one rune page, three item sets
});

await scenario('auto-apply-urf', async () => {
    await start({ ...URF, settings: { autoApplyOnLock: true } });
    emit('/lol-champ-select/v1/session', lcu['/lol-champ-select/v1/session']);
    await sleep(300);
    eq(sent('POST').length, 1, 'rune page writes');
    eq(itemSetWrites().length, 1, 'item set writes');
    eq(managed(itemSetWrites()[0]).map(s => s.title), ['Hex: Champ22 Crit (OP.GG)', 'Hex: Champ22 On-hit (OP.GG)', 'Hex: Champ22 AP (OP.GG)'], 'titles');
    eq($$('.srw-build-card.applied').length, 4, 'applied cards');
});

await scenario('item-sets-off', async () => {
    await start({ ...ARENA, settings: { autoApplyOnLock: true, importItemSets: false } });
    eq(itemSetWrites().length, 0, 'auto-apply writes');
    await click('.srw-item-card');
    eq(itemSetWrites().length, 1, 'click writes');
});

await scenario('apply-fails', async () => {
    await start(ARENA);
    lcuFail.add(SETS_URL);
    await click('.srw-item-card');
    eq(toasts('toastError'), ['Could not add the item set.'], 'error toast');
    eq(toasts('toast'), [], 'success toasts');
    eq($$('.srw-build-card.applied').length, 0, 'applied cards');
});

await scenario('stale-champion', async () => {
    await start({ ...ARENA, settings: { autoApplyOnLock: true }, overrides: { [`${OPGG}/arena/145`]: { ...ROUTES[`${OPGG}/arena/145`], delay: 1500 } } });
    emit('/lol-champ-select/v1/session', session({ champ: 4 }));
    await sleep(2000);
    eq(names('.srw-item-card'), ['AP', 'AP', 'AP'], 'cards');
    eq(itemSetWrites().map(w => ownSet(w).associatedChampions), [[4]], 'item sets written');
});

await scenario('ranked-unchanged', async () => {
    await start({ champ: 103, position: 'middle' });
    await click('.srw-build-card');
    eq(sent('POST').map(c => c[1]), ['/lol-perks/v1/pages'], 'rune page writes');
    eq(sent('PATCH').length, 1, 'spell writes');
    const set = ownSet(itemSetWrites()[0]);
    eq(set.title, 'Hex: Champ103 (OP.GG)', 'title');
    eq(set.associatedMaps, [11], 'maps');
    eq(set.blocks.map(b => b.type), ['Starting Items', 'Core Build', 'Situational & Late Game', 'Consumables & Elixirs'], 'blocks');
});

// A PUT replaces every item set, so none may follow a read that did not return them.
for (const [name, sets] of [['sets-read-fails', undefined], ['sets-read-empty', {}]]) {
    await scenario(name, async () => {
        await start(ARENA);
        if (sets) lcu[SETS_URL] = sets;
        else delete lcu[SETS_URL];
        await click('.srw-item-card');
        eq(itemSetWrites().length, 0, 'item set writes');
        eq(toasts('toastError'), ['Could not add the item set.'], 'error toast');
        eq($$('.srw-build-card.applied').length, 0, 'applied cards');
    });
}

await scenario('ranked-sets-read-fails', async () => {
    await start({ champ: 103, position: 'middle' });
    delete lcu[SETS_URL];
    await click('.srw-build-card');
    eq(itemSetWrites().length, 0, 'item set writes');
    eq(toasts('toastWarn'), ['Applied Keystone + Sorcery runes, but not: item set'], 'warning toast');
});

await scenario('reroll-during-auto-apply', async () => {
    await start({ ...URF, settings: { autoApplyOnLock: true }, delays: { '/lol-champ-select/v1/session/my-selection': 1500 } });
    emit('/lol-champ-select/v1/session', session({ champ: 4 }));
    await sleep(4000);
    eq(itemSetWrites().map(w => ownSet(w).associatedChampions), [[4]], 'item sets written');
});

function renderSettings(m) {
    let registered;
    window.HexManager = { registerModule: (module) => { registered = module; } };
    m.init();
    delete window.HexManager;
    const row = document.createElement('div');
    document.body.appendChild(row);
    registered.settings.find(s => s.type === 'custom').render(row);
    return row;
}

await scenario('key-setting', async () => {
    const row = renderSettings(await start(ARENA));
    const input = row.querySelector('#srw-aramgg-key');
    check(input, 'no key input');
    eq([input.type, input.autocomplete], ['password', 'off'], 'input attributes');
    input.value = '  test-key ';
    input.dispatchEvent(new Event('change'));
    await sleep(300);
    eq(store.aramggKey, 'test-key', 'stored key');
    eq(input.value, '', 'input value');
    check(!row.outerHTML.includes('test-key'), 'key in the settings DOM');
    check(!JSON.stringify(logs).includes('test-key'), 'key in a log or toast');
    eq(toasts('toast'), ['aramgg key saved.'], 'toast');
    row.querySelector('#srw-aramgg-remove').click();
    await sleep(300);
    eq(store.aramggKey, '', 'removed key');
    row.remove();
});

const KEYED = { settings: { aramggKey: 'test-key' } };
const activeTab = () => document.querySelector('.srw-source-pill.active')?.dataset.src;
const keyed = () => requests.filter(r => 'Authorization' in r.headers);
const noKeyShown = () => check(!`${document.body.innerHTML}${JSON.stringify(logs)}`.includes('test-key'), 'key in the DOM or a log');

await scenario('mayhem-key', async () => {
    await start({ ...MAYHEM, champ: 4, settings: { aramggKey: 'test-key', source: 'ugg' } });
    eq(tabs(), ['aramgg', 'ugg'], 'source tabs');
    eq(activeTab(), 'aramgg', 'active tab');
    eq(names('.srw-item-card'), ['AP', 'On-hit', 'Crit ARAM'], 'cards');
    eq(keyed().map(r => [r.url, r.headers.Authorization]), [[ARAMGG(4), 'Bearer test-key']], 'requests carrying the key');
    const card = $$('.srw-item-card')[0];
    eq(card.querySelectorAll('.srw-item-icon').length, 6, 'items');
    eq(card.querySelector('.srw-item-icon').title, `Luden's Echo (${(188801).toLocaleString()} games)`, 'item title');
    eq(card.querySelector('.srw-item-stat .srw-wr-badge')?.textContent, '57.6%', 'item win rate');
    eq(card.querySelectorAll('.srw-build-meta .srw-wr-badge').length, 0, 'combined win rate');
    eq(notices(), 'Playstyles marked ARAM use normal ARAM data. | Data from patch 16.24', 'notices');
    noKeyShown();
    await click('.srw-item-card');
    const set = ownSet(itemSetWrites()[0]);
    eq([set.title, set.associatedMaps], ['Hex: Champ4 AP (aramgg)', [12]], 'item set');
});

for (const [name, route, message] of [
    ['mayhem-401', { status: 401, body: {} }, 'aramgg rejected the API key. Showing normal ARAM data.'],
    ['mayhem-429', { status: 429, body: {} }, "aramgg's daily credits or request limit are used up. Showing normal ARAM data."],
    ['mayhem-network', { fail: true }, 'Could not reach aramgg. Showing normal ARAM data.']
]) {
    await scenario(name, async () => {
        await start({ ...MAYHEM, ...KEYED, overrides: { [ARAMGG(103)]: route } });
        eq(notices(), `${message} | Normal ARAM data, not Mayhem. | Data from patch 16.24`, 'notices');
        eq(names('.srw-item-card'), ['AP'], 'fallback card');
        eq(activeTab(), 'aramgg', 'active tab');
        noKeyShown();
    });
}

const changeChampion = async (champ) => {
    emit('/lol-champ-select/v1/session', session({ champ }));
    await sleep(400);
};
const requestsFor = (url) => requests.filter(r => r.url === url).length;

await scenario('mayhem-credits', async () => {
    await start({ ...MAYHEM, ...KEYED, champ: 4, overrides: { [ARAMGG(103)]: { body: ARAMGG_BODY } } });
    await changeChampion(103);
    await changeChampion(4);
    eq(requestsFor(ARAMGG(4)), 1, 'requests for champion 4');
});

await scenario('mayhem-fallback-not-cached', async () => {
    await start({ ...MAYHEM, ...KEYED, overrides: { [ARAMGG(103)]: { status: 429, body: {} } } });
    await changeChampion(4);
    await changeChampion(103);
    eq(requestsFor(ARAMGG(103)), 2, 'requests for champion 103');
});

await scenario('key-added-between-mayhem-games', async () => {
    // renderSettings runs init(), which reloads the settings, so it comes before the Mayhem games.
    const row = renderSettings(await start({ champ: 103, position: 'middle', overrides: { [ARAMGG(103)]: { body: ARAMGG_BODY } } }));
    const phase = async (value) => { emit('/lol-gameflow/v1/gameflow-phase', value); await sleep(400); };
    const mayhemGame = async () => { setGame(MAYHEM); await phase('ChampSelect'); };

    await mayhemGame();
    eq(activeTab(), 'ugg', 'tab without a key');
    await phase('Lobby');
    const input = row.querySelector('#srw-aramgg-key');
    input.value = 'test-key';
    input.dispatchEvent(new Event('change'));
    await mayhemGame();
    eq(activeTab(), 'aramgg', 'tab with the key');
    eq(keyed().length, 1, 'aramgg requests');
    row.remove();
});

await scenario('repeated-names', async () => {
    await start({ ...ARENA, champ: 4 });
    await click('.srw-item-card', 2);
    eq(managed(itemSetWrites()[0]).map(s => s.title), ['Hex: Champ4 AP 3 (OP.GG)', 'Hex: Champ4 AP (OP.GG)', 'Hex: Champ4 AP 2 (OP.GG)'], 'titles');
});

await scenario('replace-previous-champion', async () => {
    await start(ARENA);
    lcu[SETS_URL] = { accountId: 2, itemSets: ['mine', 'hex-autorune-item-0', 'hex-autorune-item-1', 'hex-autorune-item-2', 'hex-autorune-itemset']
        .map(uid => ({ uid, title: uid })) };
    await click('.srw-item-card');
    eq(itemSetWrites()[0][2].itemSets.map(s => s.uid), ['mine', 'hex-autorune-item-0', 'hex-autorune-item-1'], 'sets');
});

await scenario('mayhem-aram-fill', async () => {
    await start({ ...MAYHEM, ...KEYED, champ: 4 });
    await click('.srw-item-card', 2);
    eq(managed(itemSetWrites()[0]).map(s => s.title),
        ['Hex: Champ4 Crit ARAM (OP.GG)', 'Hex: Champ4 AP (aramgg)', 'Hex: Champ4 On-hit (aramgg)'], 'titles');
    eq(block(ownSet(itemSetWrites()[0]), 'Core Build'), ['3094', '3031', '3085', '3032', '3036'], 'crit core');
    eq(block(ownSet(itemSetWrites()[0]), 'Boots'), ['3020', '3008', '3009'], 'the Mayhem boots');
});

await scenario('mayhem-fill-fails', async () => {
    await start({ ...MAYHEM, ...KEYED, champ: 4, overrides: { [`${OPGG}/aram/4/NONE`]: { fail: true } } });
    eq(names('.srw-item-card'), ['AP', 'On-hit'], 'cards');
    eq(notices(), 'Data from patch 16.24', 'notices');
});

const ARENA_URL = `${OPGG}/arena/145`;
const cached = () => Object.values(store.buildCache || {});
// A client restart: a new module instance over the same store.
async function restart(game, change = () => {}) {
    const saved = JSON.parse(JSON.stringify(store));
    change(saved.buildCache || {});
    current.unload();
    await start({ ...game, settings: saved });
}
const each = (change) => (cache) => Object.values(cache).forEach(change);
const hours = (count) => count * 60 * 60 * 1000;

await scenario('cache-survives-restart', async () => {
    await start(ARENA);
    eq(cached().length, 1, 'stored entries');
    // Translated text is made on load, so a language change applies to stored builds too.
    check(!/"(name|sourceLabel)"/.test(JSON.stringify(cached())), 'names in the build cache');
    await restart(ARENA);
    eq(requestsFor(ARENA_URL), 0, 'requests after the restart');
    eq(names('.srw-item-card'), ['On-hit', 'Crit'], 'cards');
    eq(notices(), 'Data from patch 16.24', 'notice');
});

for (const [name, change] of [
    ['cache-new-patch', e => { e.stamp = '16_23'; }],
    ['cache-expired', e => { e.savedAt -= hours(25); }],
    ['cache-old-format', e => { e.v = 0; }]
]) {
    await scenario(name, async () => {
        await start(ARENA);
        await restart(ARENA, each(change));
        eq(requestsFor(ARENA_URL), 1, 'requests');
    });
}

await scenario('cache-version-check-fails', async () => {
    await start(ARENA);
    const saved = JSON.parse(JSON.stringify(store));
    current.unload();
    await start({ ...ARENA, settings: saved, overrides: { [VERSIONS_URL]: { fail: true } } });
    eq(requestsFor(ARENA_URL), 0, 'requests');
    eq($$('.srw-item-card').length, 2, 'cards');
});

await scenario('cache-aramgg', async () => {
    const game = { ...MAYHEM, champ: 4 };
    await start({ ...game, ...KEYED });
    check(!JSON.stringify(store.buildCache).includes('test-key'), 'key in the build cache');
    await restart(game, each(e => { e.savedAt -= hours(48); }));
    eq(requestsFor(ARAMGG(4)), 0, 'requests with the same data version');
    eq(names('.srw-item-card'), ['AP', 'On-hit', 'Crit ARAM'], 'cards');
    await restart(game, each(e => { e.stamp = '16.24.4'; }));
    eq(requestsFor(ARAMGG(4)), 1, 'requests after a new data version');
});

await scenario('cache-skips-failures', async () => {
    await start({ ...MAYHEM, ...KEYED, champ: 4, overrides: { [`${OPGG}/aram/4/NONE`]: { fail: true } } });
    eq(cached().length, 0, 'entries after a failed fill');
    await start({ ...MAYHEM, ...KEYED, overrides: { [ARAMGG(103)]: { status: 429, body: {} } } });
    eq(cached().length, 0, 'entries after a failed request');
});

await scenario('cache-limit', async () => {
    const old = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`old_${i}`, { v: 1, stamp: 'x', savedAt: i + 1, result: {} }]));
    await start({ ...ARENA, settings: { buildCache: old } });
    const keys = Object.keys(store.buildCache);
    eq(keys.length, 150, 'entries');
    check(!keys.includes('old_0') && keys.includes('old_1'), 'the oldest entry is dropped');
});

await scenario('key-page-link', async () => {
    const row = renderSettings(await start(ARENA));
    const link = row.querySelector('a.srw-key-link');
    check(link, 'no link');
    const opened = [];
    const keep = window.open;
    window.open = (...args) => { opened.push(args); return null; };
    try {
        // false: the client page itself must not navigate.
        eq(link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), false, 'default prevented');
    } finally {
        window.open = keep;
        row.remove();
    }
    eq(opened, [['https://data.dtodo.cn/developer.html', '_blank']], 'opened');
});

await scenario('riot-source-gone', async () => {
    await start({ champ: 103, position: 'middle', settings: { source: 'riot', enabledSources: ['riot'] } });
    eq($$('.srw-source-pill').map(el => el.dataset.src), ['opgg', 'ugg'], 'tabs');
    eq(activeTab(), 'opgg', 'tab');
});

await scenario('no-champion-icon', async () => {
    await start({ champ: 0, position: 'middle' });
    // The client's own "no champion" icon; profile icons are .jpg, so a .png path there is a broken image.
    eq($$('.srw-champ-icon').map(el => el.getAttribute('src')), ['/lol-game-data/assets/v1/champion-icons/-1.png'], 'icon');
});

await scenario('aramgg-version-once', async () => {
    const game = { ...MAYHEM, champ: 103 };
    await start({ ...game, ...KEYED, overrides: { [ARAMGG(103)]: { body: ARAMGG_BODY }, [ARAMGG(4)]: { body: ARAMGG_BODY } } });
    setGame({ ...game, champ: 4 });
    emit('/lol-champ-select/v1/session', lcu['/lol-champ-select/v1/session']);
    await sleep(600);
    eq([requestsFor(ARAMGG(103)), requestsFor(ARAMGG(4))], [1, 1], 'champion requests');
    eq(requestsFor(ARAMGG_CONFIG), 1, 'version checks');
});
