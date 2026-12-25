/**
 * Item-only builds for the fun modes, one per playstyle. Pure like sources.js.
 *
 * ItemBuild: {
 *   kind: 'items', source, variant, playstyle ('crit'|'ad'|'onhit'|'ap'|'tank'),
 *   winRate, pickRate (percent numbers | null), games (number | null),
 *   items ({ starter, core, boots, late } of item id arrays)
 * }
 * itemsById: Map of id -> { id, name, categories, iconPath } from the client's items.json.
 */
import { idList, percent, uggRoleSlice, uggSpellsAndItems } from './sources.js';

// Ties between playstyles resolve in this order.
const PLAYSTYLES = ['crit', 'ad', 'onhit', 'ap', 'tank'];
const CORE_SIZE = 3;
const SINGLE_STYLE_CARDS = 3;
const LATE_SIZE = 6;
const BOOTS_SIZE = 3;
// Single item counts: items under this share of the champion's most played one do not count.
const MIN_ITEM_SHARE = 0.01;
const MAX_SINGLE_ITEM_CARDS = 4;
const SINGLE_ITEM_CORE_SIZE = 6;

// "Prismatic Item", "Legendary Mage Item" and the like stand for a random reward, not an item.
export function isRealItem(itemsById, id) {
    return itemsById.has(id) && !(id >= 220001 && id <= 220011);
}

// Most crit and on-hit items also carry Damage, and most fighter items Health,
// so AD and tank only count for items that are nothing more specific.
export function itemPlaystyles(item) {
    const has = (category) => Boolean(item?.categories?.includes(category));
    const styles = [];
    if (has('CriticalStrike')) styles.push('crit');
    if (has('OnHit') && has('AttackSpeed')) styles.push('onhit');
    if (has('SpellDamage')) styles.push('ap');
    if (styles.length) return styles;
    if (has('Damage')) return ['ad'];
    return has('Health') || has('Armor') ? ['tank'] : [];
}

export function classifyCore(itemsById, ids) {
    const counts = new Map();
    for (const id of ids) {
        if (!isRealItem(itemsById, id)) continue;
        for (const style of itemPlaystyles(itemsById.get(id))) counts.set(style, (counts.get(style) || 0) + 1);
    }
    let best = '';
    for (const style of PLAYSTYLES) {
        if ((counts.get(style) || 0) > (counts.get(best) || 0)) best = style;
    }
    return best;
}

export function parseOpggItemBuilds(json, { itemsById }) {
    const data = json?.data;
    if (!Array.isArray(data?.core_items)) return [];
    const real = (entry) => idList(entry).filter(id => isRealItem(itemsById, id));

    // Keyed by the sorted items, so the most played order of a core stands for all of them.
    const cores = new Map();
    for (const entry of data.core_items.slice().sort((a, b) => b.play - a.play)) {
        const ids = real(entry);
        if (ids.length < CORE_SIZE) continue;
        const key = ids.slice().sort((a, b) => a - b).join(',');
        if (cores.has(key)) continue;
        const playstyle = classifyCore(itemsById, ids);
        if (playstyle) cores.set(key, { entry, ids, playstyle });
    }

    const all = [...cores.values()];
    const perStyle = all.filter((core, i) => all.findIndex(c => c.playstyle === core.playstyle) === i);
    const picked = perStyle.length === 1 ? all.slice(0, SINGLE_STYLE_CARDS) : perStyle;

    const boots = (data.boots || []).map(entry => real(entry)[0]).filter(Boolean).slice(0, BOOTS_SIZE);
    const starter = real(data.starter_items?.[0]);
    const lastIds = (data.last_items || []).flatMap(real);

    return picked.map(({ entry, ids, playstyle }, variant) => {
        const late = [...new Set(lastIds)].filter(id => {
            const item = itemsById.get(id);
            return !ids.includes(id) && !item.categories.includes('Boots') && itemPlaystyles(item).includes(playstyle);
        }).slice(0, LATE_SIZE);
        return {
            kind: 'items',
            source: 'opgg',
            variant,
            playstyle,
            winRate: percent(entry.win, entry.play),
            pickRate: typeof entry.pick_rate === 'number' ? Math.round(entry.pick_rate * 1000) / 10 : null,
            games: Number(entry.play) || null,
            items: { starter, core: ids, boots, late }
        };
    });
}

// U.GG has one item set per champion, so this is one card at most.
export function parseUggItemBuild(overviewJson, { itemsById }) {
    const entry = uggRoleSlice(overviewJson, 'ARAM')?.[0];
    if (!Array.isArray(entry)) return [];

    const { items } = uggSpellsAndItems(entry);
    const real = (ids) => ids.filter(id => isRealItem(itemsById, id));
    const core = real(items.core);
    const playstyle = classifyCore(itemsById, core);
    if (core.length < CORE_SIZE || !playstyle) return [];

    const starter = real(items.starter);
    // Core block: [games, wins, ids]; overall block: [wins, games].
    const [games, wins] = entry[3];
    return [{
        kind: 'items',
        source: 'ugg',
        variant: 0,
        playstyle,
        winRate: percent(wins, games),
        pickRate: percent(games, Number(entry[6]?.[1]) || 0),
        games: Number(games) || null,
        items: { starter, core, boots: [], late: real(items.late).filter(id => !starter.includes(id)) }
    }];
}

export function aramggUrl(champId) {
    return `https://data.dtodo.cn/api/v1/en/champions/${champId}.json`;
}

// Cards from single item counts, not cores: each lists a playstyle's most played
// items with their own numbers. rows: { id, isBoots, games, winRate (0-1) }.
function singleItemBuilds(rows, { itemsById, source, boots, skip = [] }) {
    const real = rows
        .filter(row => isRealItem(itemsById, row.id) && row.games > 0)
        .sort((a, b) => b.games - a.games);
    const counted = real.filter(row => !row.isBoots);
    const floor = (counted[0]?.games || 0) * MIN_ITEM_SHARE;
    const shownBoots = boots ?? real.filter(row => row.isBoots).slice(0, BOOTS_SIZE).map(row => row.id);

    return PLAYSTYLES
        .filter(playstyle => !skip.includes(playstyle))
        .map(playstyle => ({
            playstyle,
            rows: counted.filter(row => row.games >= floor && itemPlaystyles(itemsById.get(row.id)).includes(playstyle))
        }))
        .filter(card => card.rows.length >= CORE_SIZE)
        .sort((a, b) => b.rows[0].games - a.rows[0].games)
        .slice(0, MAX_SINGLE_ITEM_CARDS)
        .map((card, variant) => {
            const listed = card.rows.slice(0, SINGLE_ITEM_CORE_SIZE + LATE_SIZE);
            const ids = listed.map(row => row.id);
            return {
                kind: 'items',
                source,
                variant,
                playstyle: card.playstyle,
                winRate: null,
                pickRate: null,
                games: null,
                items: { starter: [], core: ids.slice(0, SINGLE_ITEM_CORE_SIZE), boots: shownBoots, late: ids.slice(SINGLE_ITEM_CORE_SIZE) },
                itemStats: Object.fromEntries(listed.map(row => [row.id, { winRate: percent(row.winRate, 1), games: row.games }]))
            };
        });
}

// Free and keyless; its dataVersion says when stored aramgg answers are out of date.
export const ARAMGG_CONFIG_URL = 'https://data.dtodo.cn/api/v1/en/config.json';

export function parseAramggItemBuilds(json, { itemsById }) {
    if (!Array.isArray(json?.data?.items)) return [];
    const rows = json.data.items.map(i => ({ id: i.id, isBoots: i.isBoots, games: i.stats?.games, winRate: i.stats?.winRate }));
    return singleItemBuilds(rows, { itemsById, source: 'aramgg' });
}

// Normal ARAM item counts, for the playstyles Mayhem data is too thin for.
export function parseOpggAramItemBuilds(json, { itemsById, skip, boots }) {
    const data = json?.data;
    if (!Array.isArray(data?.last_items)) return [];
    const rows = data.last_items.map((entry) => {
        const id = idList(entry)[0];
        return { id, isBoots: Boolean(itemsById.get(id)?.categories?.includes('Boots')), games: entry.play, winRate: entry.win / entry.play };
    });
    const ownBoots = (data.boots || []).map(entry => idList(entry)[0]).filter(id => isRealItem(itemsById, id)).slice(0, BOOTS_SIZE);
    return singleItemBuilds(rows, { itemsById, source: 'opgg', skip, boots: boots ?? ownBoots })
        .map(build => ({ ...build, aram: true }));
}
