import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    aramggUrl,
    classifyCore,
    isRealItem,
    itemPlaystyles,
    parseAramggItemBuilds,
    parseOpggAramItemBuilds,
    parseOpggItemBuilds,
    parseUggItemBuild
} from '../modules/autoRune/itemBuilds.js';
import { opggModeUrl } from '../modules/autoRune/sources.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/autoRune/${name}`, import.meta.url), 'utf8'));

const itemsById = new Map(fixture('items.json').map(i => [i.id, i]));
const brief = (f) => parseOpggItemBuilds(fixture(f), { itemsById }).map(b => [b.playstyle, b.games, b.winRate, b.items.core]);

test('URF Ashe: one card per playstyle, most played first', () => {
    assert.deepEqual(brief('opgg_urf_22.json'), [
        ['crit', 13698, 57.9, [3032, 3085, 3031]],
        ['onhit', 8482, 53, [6672, 3085, 3153]],
        ['ap', 2788, 48.8, [3118, 4646, 4645]]
    ]);
    const [crit, , ap] = parseOpggItemBuilds(fixture('opgg_urf_22.json'), { itemsById });
    assert.deepEqual(crit.items.late, [3046, 3036, 2512, 3033, 6676]);
    assert.deepEqual(ap.items.late, [6655, 3089, 6653, 2503, 4628, 3115]);
    assert.deepEqual(crit.items.starter, [1055, 2003]);
    assert.deepEqual(crit.items.boots, [3006, 3020, 3009]);
});

test('Arena Kai\'Sa: crit stays a separate card, no starter items', () => {
    assert.deepEqual(brief('opgg_arena_145.json'), [
        ['onhit', 1739, 57.4, [226672, 223124, 223302]], ['crit', 130, 64.6, [226676, 223031, 223036]]
    ]);
    assert.deepEqual(parseOpggItemBuilds(fixture('opgg_arena_145.json'), { itemsById })[0].items.starter, []);
});

test('one playstyle: three different cores; reorders and unfinished cores are skipped', () => {
    assert.deepEqual(brief('opgg_urf_4.json').map(b => b.slice(0, 2)), [['ap', 11231], ['ap', 9717], ['ap', 8343]]);
    assert.deepEqual(brief('opgg_urf_222.json').map(b => b[1]), [24658, 9714, 6563]);   // 15229 is a reorder
    assert.deepEqual(brief('opgg_arena_4.json').map(b => b[1]), [336, 288, 162]);       // 223, 168 are reorders
    assert.deepEqual(brief('opgg_arena_222.json').map(b => b[1]), [1215, 426, 373]);    // 409 has a placeholder
});

test('classification and ties', () => {
    assert.equal(classifyCore(itemsById, [3153, 6673, 3031]), 'crit');   // Yasuo, "AD" under the spec's rule
    assert.equal(classifyCore(itemsById, [6672, 3085, 3031]), 'crit');   // crit 2, on-hit 2
    assert.equal(classifyCore(itemsById, [3078, 3071, 6333]), 'ad');     // Trinity Force counts as on-hit
    assert.equal(classifyCore(itemsById, [220004, 220007]), '');
    assert.equal(isRealItem(itemsById, 220007), false);
    assert.equal(isRealItem(itemsById, 999999), false);
});

test('U.GG normal ARAM overview: one card', () => {
    const [b, ...rest] = parseUggItemBuild(fixture('ugg_aram_103.json'), { itemsById });
    assert.equal(rest.length, 0);
    assert.deepEqual([b.source, b.playstyle, b.games, b.winRate], ['ugg', 'ap', 358, 56.4]);
    assert.deepEqual(b.items, { starter: [2031, 3802], core: [6655, 4645, 3020], boots: [], late: [3089, 3102] });
});

test('missing data gives no builds', () => {
    for (const bad of [null, {}, { data: {} }, { data: { core_items: [] } }]) assert.deepEqual(parseOpggItemBuilds(bad, { itemsById }), []);
    assert.deepEqual(parseUggItemBuild({}, { itemsById }), []);
});

test('OP.GG mode URLs: URF has a position segment, Arena does not', () => {
    assert.equal(opggModeUrl('urf', 22), 'https://lol-api-champion.op.gg/api/global/champions/urf/22/NONE');
    assert.equal(opggModeUrl('arena', 145), 'https://lol-api-champion.op.gg/api/global/champions/arena/145');
});

test('aramgg: one card per playstyle from single items, each with its own numbers', () => {
    const builds = parseAramggItemBuilds(fixture('aramgg_4.json'), { itemsById });
    assert.deepEqual(builds.map(b => [b.source, b.playstyle, b.games, b.winRate, b.items.core]), [
        ['aramgg', 'ap', null, null, [6655, 4645, 3089, 3100, 4646, 3135]],
        ['aramgg', 'onhit', null, null, [3087, 3115, 3153]]   // only 2 crit items: no crit card
    ]);
    const [ap, onhit] = builds;
    assert.deepEqual(ap.items.late, [2503, 6653, 3157, 3040, 3137, 4628]);
    assert.deepEqual(ap.items.boots, [3020, 3008, 3009]);
    assert.deepEqual(ap.items.starter, []);
    assert.deepEqual(onhit.items.late, []);
    assert.deepEqual(ap.itemStats[6655], { winRate: 57.6, games: 188801 });
    assert.deepEqual(onhit.itemStats[3087], { winRate: 47.8, games: 8705 });
    assert.ok(ap.items.core.every(id => itemPlaystyles(itemsById.get(id)).includes('ap')));
});

test('aramgg: items under 1% of the most played one do not count', () => {
    const json = fixture('aramgg_4.json');
    json.data.items.find(i => i.id === 3153).stats.games = 1800;   // 1% of 188801 is 1888
    assert.deepEqual(parseAramggItemBuilds(json, { itemsById }).map(b => b.playstyle), ['ap']);
});

test('aramgg: at most four cards, the most played playstyles first', () => {
    const categories = ['CriticalStrike', 'Damage', 'SpellDamage', 'Health', null];
    const items = [];
    const byId = new Map();
    categories.forEach((category, style) => {
        for (let i = 0; i < 3; i++) {
            const id = style * 10 + i + 1;
            byId.set(id, { id, categories: category ? [category] : ['OnHit', 'AttackSpeed'] });
            items.push({ id, isBoots: false, stats: { games: 1000 - id, winRate: 0.5, pickRate: 0.1 } });
        }
    });
    assert.deepEqual(parseAramggItemBuilds({ data: { items } }, { itemsById: byId }).map(b => b.playstyle), ['crit', 'ad', 'ap', 'tank']);
});

test('aramgg: missing data gives no builds; URL', () => {
    for (const bad of [null, {}, { data: {} }, { data: { items: [] } }]) assert.deepEqual(parseAramggItemBuilds(bad, { itemsById }), []);
    assert.equal(aramggUrl(4), 'https://data.dtodo.cn/api/v1/en/champions/4.json');
});

test('OP.GG ARAM fill: only the playstyles asked for, from single item counts', () => {
    const [crit, ...rest] = parseOpggAramItemBuilds(fixture('opgg_aram_4.json'), { itemsById, skip: ['ap', 'onhit'] });
    assert.equal(rest.length, 0);
    assert.deepEqual([crit.source, crit.playstyle, crit.aram], ['opgg', 'crit', true]);
    assert.deepEqual(crit.items.core, [3094, 3031, 3085, 3032, 3036]);
    assert.deepEqual(crit.items.boots, [3020, 3006, 3009]);
    assert.deepEqual(crit.itemStats[3094], { winRate: 48.8, games: 2431 });
    assert.deepEqual(crit.itemStats[3031], { winRate: 48.9, games: 94 });
    const [given] = parseOpggAramItemBuilds(fixture('opgg_aram_4.json'), { itemsById, skip: ['ap', 'onhit'], boots: [3008] });
    assert.deepEqual(given.items.boots, [3008]);
});

test('OP.GG ARAM fill: the 1% floor and missing data', () => {
    const json = fixture('opgg_aram_4.json');
    json.data.last_items.find(e => e.ids[0] === 3036).play = 31;   // 1% of 3175 is 31.75
    const [crit] = parseOpggAramItemBuilds(json, { itemsById, skip: ['ap', 'onhit'] });
    assert.deepEqual(crit.items.core, [3094, 3031, 3085, 3032]);
    for (const bad of [null, {}, { data: {} }, { data: { last_items: [] } }]) assert.deepEqual(parseOpggAramItemBuilds(bad, { itemsById }), []);
});
