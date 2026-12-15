import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    parseOpgg,
    parseUgg,
    parseRiotRecommended,
    orderPerks,
    isValidPage,
    uggPatches,
    opggMainPosition,
    uggMainPosition,
    normalizePosition,
    opggBuildUrl,
    uggBuildUrl
} from '../modules/autoRune/sources.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/autoRune/${name}`, import.meta.url), 'utf8'));
const styles = fixture('perkstyles.json');

// Independent of orderPerks: checks a 9-id page slot by slot against perkstyles.
function assertLegalPage(build) {
    const primary = styles.styles.find(s => s.id === build.primaryStyleId);
    const sub = styles.styles.find(s => s.id === build.subStyleId);
    assert.ok(primary && sub && primary.id !== sub.id, 'two distinct styles');
    const ids = build.selectedPerkIds;
    assert.equal(ids.length, 9);
    const runeSlots = primary.slots.filter(s => s.type !== 'kStatMod');
    runeSlots.forEach((slot, i) => assert.ok(slot.perks.includes(ids[i]), `primary slot ${i} holds ${ids[i]}`));
    assert.equal(runeSlots[0].type, 'kKeyStone');
    const subSlots = sub.slots.filter(s => s.type === 'kMixedRegularSplashable');
    const subSlotIdx = [ids[4], ids[5]].map(id => subSlots.findIndex(s => s.perks.includes(id)));
    assert.ok(subSlotIdx.every(i => i >= 0), 'secondary perks belong to the sub style');
    assert.ok(subSlotIdx[0] < subSlotIdx[1], 'secondary perks in different slots, slot order');
    const shardSlots = primary.slots.filter(s => s.type === 'kStatMod');
    [6, 7, 8].forEach((pos, i) => assert.ok(shardSlots[i].perks.includes(ids[pos]), `shard ${i} legal`));
}

const RANKED = [
    ['103', 'MIDDLE', 'MID'],
    ['64', 'JUNGLE', 'JUNGLE'],
    ['412', 'UTILITY', 'SUPPORT'],
    ['222', 'BOTTOM', 'ADC'],
    ['86', 'TOP', 'TOP']
];

for (const [champ, position, opggPos] of RANKED) {
    test(`OP.GG ${champ} ${position}: legal pages with real stats`, () => {
        const builds = parseOpgg(fixture(`opgg_ranked_${champ}_${opggPos}.json`), { styles, position });
        assert.ok(builds.length >= 2, `got ${builds.length} builds`);
        for (const b of builds) {
            assertLegalPage(b);
            assert.equal(b.position, position);
            assert.equal(b.spells.length, 2);
            assert.ok(b.winRate > 30 && b.winRate < 70, `win rate ${b.winRate}`);
            assert.ok(b.games > 0);
            assert.ok(b.items.core.length > 0 && b.items.starter.length > 0);
        }
        assert.equal(new Set(builds.map(b => b.selectedPerkIds.join())).size, builds.length, 'no duplicate pages');
    });

    test(`U.GG ${champ} ${position}: legal page with real stats`, () => {
        const builds = parseUgg(fixture(`ugg_ranked_${champ}.json`), { styles, position });
        assert.equal(builds.length, 1);
        assertLegalPage(builds[0]);
        assert.equal(builds[0].spells.length, 2);
        assert.ok(builds[0].winRate > 30 && builds[0].winRate < 70, `win rate ${builds[0].winRate}`);
        assert.ok(builds[0].games > 100, `games ${builds[0].games}`);
        assert.ok(builds[0].items.core.length > 0);
    });

    test(`U.GG ${champ}: main position is ${position}`, () => {
        assert.equal(uggMainPosition(fixture(`ugg_ranked_${champ}.json`)), position);
    });
}

test('jungle data carries Smite from the source itself', () => {
    const [opgg] = parseOpgg(fixture('opgg_ranked_64_JUNGLE.json'), { styles, position: 'JUNGLE' });
    const [ugg] = parseUgg(fixture('ugg_ranked_64.json'), { styles, position: 'JUNGLE' });
    assert.ok(opgg.spells.includes(11));
    assert.ok(ugg.spells.includes(11));
});

test('ARAM payloads parse for both sources', () => {
    const opgg = parseOpgg(fixture('opgg_aram_103_NONE.json'), { styles, position: 'ARAM' });
    const ugg = parseUgg(fixture('ugg_aram_103.json'), { styles, position: 'ARAM' });
    assert.ok(opgg.length >= 1 && ugg.length === 1);
    [...opgg, ...ugg].forEach(assertLegalPage);
});

test('U.GG unordered perks are put in slot order', () => {
    // U.GG lists Ahri's page as [8112, 8106, 8139, 8140, 8226, 8237]: 8106 is Domination slot 3.
    const ordered = orderPerks(styles, 8100, 8200, [8112, 8106, 8139, 8140, 8226, 8237], ['5005', '5008', '5001']);
    assert.deepEqual(ordered, [8112, 8139, 8140, 8106, 8226, 8237, 5005, 5008, 5001]);
});

test('illegal pages are rejected', () => {
    assert.equal(orderPerks(styles, 8100, 8100, [8112, 8139, 8140, 8106, 8226, 8237], [5005, 5008, 5001]), null, 'same style twice');
    assert.equal(orderPerks(styles, 8100, 8200, [8112, 8139, 8140, 8106, 8226, 8275], [5005, 5008, 5001]), null, 'two secondaries from one slot');
    assert.equal(orderPerks(styles, 8100, 8200, [8112, 8139, 8140, 8106, 8226, 8237], [5001, 5008, 5005]), null, 'shards in wrong slots');
    assert.equal(orderPerks(styles, 8100, 8200, [8112, 8139, 8140, 8226, 8237], [5005, 5008, 5001]), null, 'missing primary perk');
    assert.equal(isValidPage(styles, { primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [8112, 8106, 8139, 8140, 8226, 8237, 5005, 5008, 5001] }), false, 'unordered page');
});

test('Riot recommended pages parse in both LCU shapes', () => {
    const perks = [8112, 8139, 8140, 8106, 8226, 8237, 5005, 5008, 5001];
    const builds = parseRiotRecommended([
        { primaryPerkStyleId: 8100, secondaryPerkStyleId: 8200, perks: perks.map(id => ({ id })), summonerSpellIds: [4, 14], position: 'MIDDLE' },
        { primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: perks },
        { primaryStyleId: 8100, subStyleId: 8200, selectedPerkIds: [1, 2, 3] }
    ], { styles, position: 'MIDDLE' });
    assert.equal(builds.length, 2);
    builds.forEach(assertLegalPage);
    assert.deepEqual(builds[0].spells, [4, 14]);
    assert.equal(builds[1].spells, null);
});

test('positions, patches and URLs', () => {
    assert.equal(normalizePosition('mid'), 'MIDDLE');
    assert.equal(normalizePosition('SUPPORT'), 'UTILITY');
    assert.equal(normalizePosition(''), '');
    assert.equal(normalizePosition('ARAM'), 'ARAM');
    assert.deepEqual(uggPatches(fixture('ugg_versions.json')), ['16_24', '16_23', '13_22']);
    assert.equal(opggMainPosition(fixture('opgg_list.json'), 22), 'BOTTOM');
    assert.equal(opggMainPosition(fixture('opgg_list.json'), 103), 'MIDDLE');
    assert.equal(opggMainPosition(fixture('opgg_list.json'), 999), '');
    assert.equal(opggBuildUrl(103, 'UTILITY'), 'https://lol-api-champion.op.gg/api/global/champions/ranked/103/SUPPORT');
    assert.equal(opggBuildUrl(103, 'ARAM'), 'https://lol-api-champion.op.gg/api/global/champions/aram/103/NONE');
    assert.equal(uggBuildUrl('16_24', 103, 'ARAM'), 'https://stats2.u.gg/lol/1.5/overview/16_24/normal_aram/103/1.5.0.json');
});
