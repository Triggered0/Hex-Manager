import test from 'node:test';
import assert from 'node:assert/strict';
import { isItemMode, isOlderPatch, modeHasRunes, modeMapId, modeSources, resolveMode } from '../modules/autoRune/modes.js';

test('modes resolve by exact name, then by queue', () => {
    const cases = [['CLASSIC', 420, 'ranked'], ['PRACTICETOOL', 3140, 'ranked'], ['SWIFTPLAY', 480, 'ranked'], ['ARAM', 450, 'aram'],
        ['URF', 1900, 'urf'], ['ARURF', 900, 'urf'], ['CHERRY', 1750, 'arena'], ['KIWI', 2400, 'mayhem'], ['KIWI', 3270, 'mayhem'],
        ['KIWI_JADE', 2450, null], ['ONEFORALL', 1020, null], ['ULTBOOK', 1400, null], ['NEXUSBLITZ', 1300, null], ['STRAWBERRY', 1810, null],
        ['TFT', 1100, null], ['SOMETHING_NEW', 9999, null],
        ['', 1750, 'arena'], ['', 2400, 'mayhem'], ['', 2450, null], ['', 1090, null], ['', 0, 'ranked']];
    for (const [mode, queue, want] of cases) assert.equal(resolveMode(mode, queue), want, `${mode}/${queue}`);
});

test('sources per mode', () => {
    const all = ['opgg', 'ugg', 'riot'];
    assert.deepEqual(modeSources('ranked', { enabledSources: ['ugg'] }), ['ugg']);
    assert.deepEqual(modeSources('urf', { enabledSources: ['ugg'] }), ['opgg'], 'a disabled source is still the only one');
    assert.deepEqual(modeSources('arena', { enabledSources: all }), ['opgg']);
    assert.deepEqual(modeSources('mayhem', { enabledSources: all, hasAramggKey: true }), ['aramgg', 'ugg']);
    assert.deepEqual(modeSources('mayhem', { enabledSources: all, hasAramggKey: false }), ['ugg']);
});

test('maps, runes and patches', () => {
    assert.deepEqual(['ranked', 'aram', 'urf', 'arena', 'mayhem'].map(modeMapId), [11, 12, 11, 30, 12]);
    assert.deepEqual(['urf', 'arena', 'mayhem'].map(modeHasRunes), [true, false, false]);
    assert.deepEqual(['ranked', 'aram', 'urf', 'arena', 'mayhem'].map(isItemMode), [false, false, true, true, true]);
    assert.equal(isOlderPatch('16.04', '16_24'), true);
    assert.equal(isOlderPatch('16.24', '16_24'), false);
    assert.equal(isOlderPatch('16.24', '17_1'), true);
    assert.equal(isOlderPatch('16.04', null), false);
});
