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

    return coreCards(data.core_items.map(entry => ({
        ids: idList(entry),
        play: entry.play,
        winRate: percent(entry.win, entry.play),
        pickRate: typeof entry.pick_rate === 'number' ? Math.round(entry.pick_rate * 1000) / 10 : null,
        games: Number(entry.play) || null
    })).sort((a, b) => b.play - a.play), {
        itemsById,
        source: 'opgg',
        boots: (data.boots || []).map(entry => real(entry)[0]),
        starter: real(data.starter_items?.[0]),
        lateIds: (data.last_items || []).flatMap(real)
    });
}

// One card per playstyle from whole cores, most played first. cores:
// { ids, winRate, pickRate, games }; lateIds is what the late block is picked from.
function coreCards(cores, { itemsById, source, boots, starter, lateIds }) {
    // Keyed by the sorted items, so the most played order of a core stands for all of them.
    const unique = new Map();
    for (const core of cores) {
        const ids = core.ids.filter(id => isRealItem(itemsById, id));
        if (ids.length < CORE_SIZE) continue;
        const key = ids.slice().sort((a, b) => a - b).join(',');
        if (unique.has(key)) continue;
        const playstyle = classifyCore(itemsById, ids);
        if (playstyle) unique.set(key, { ...core, ids, playstyle });
    }

    const all = [...unique.values()];
    const perStyle = all.filter((core, i) => all.findIndex(c => c.playstyle === core.playstyle) === i);
    const picked = perStyle.length === 1 ? all.slice(0, SINGLE_STYLE_CARDS) : perStyle;

    return picked.map(({ ids, playstyle, winRate, pickRate, games }, variant) => {
        const late = [...new Set(lateIds)].filter(id => {
            const item = itemsById.get(id);
            return !ids.includes(id) && !item.categories.includes('Boots') && itemPlaystyles(item).includes(playstyle);
        }).slice(0, LATE_SIZE);
        return {
            kind: 'items',
            source,
            variant,
            playstyle,
            winRate,
            pickRate,
            games,
            items: { starter, core: ids, boots: boots.filter(Boolean).slice(0, BOOTS_SIZE), late }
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

export function tencentUrl(champId) {
    return `https://mlol.qt.qq.com/go/battle_info/odp_proxy/fuwen_hero_rank?championid=${champId}`;
}

// Chinese servers' Mayhem data behind 101.qq.com. Every field is a string: JSON, or
// "ids$pickRate$winRate" rows joined by "#". Rates in the JSON fields are out of 10000.
// A champion without data has an empty string instead of the object.
export function parseTencentItemBuilds(json, { itemsById }) {
    const text = Object.values(json?.data?._fieldValues || {})[0];
    if (!text) return { builds: [], date: null };
    const data = JSON.parse(text);
    const rows = (field) => Object.values(JSON.parse(data[field] || '{}'));
    const byPick = (a, b) => b.showrate - a.showrate;
    const listed = (field) => String(data[field] || '').split('#').filter(Boolean)
        .map(row => row.split('$'))
        .sort((a, b) => b[1] - a[1])
        .map(([ids]) => ids.split(',').map(Number).filter(id => isRealItem(itemsById, id)));

    const cores = rows('itemcore_json').sort(byPick).map(row => ({
        ids: String(row.itemcore).split('&').map(Number),
        winRate: percent(row.winrate, 10000),
        pickRate: percent(row.showrate, 10000),
        games: null
    }));
    const builds = coreCards(cores, {
        itemsById,
        source: 'tencent',
        boots: listed('itemshoes').map(ids => ids[0]),
        starter: listed('itemout')[0] || [],
        lateIds: rows('itemone_json').sort(byPick).map(row => Number(row.itemone)).filter(id => isRealItem(itemsById, id))
    });
    // dtstatdate is YYYYMMDD; the payload names no patch.
    const date = /^(\d{4})(\d{2})(\d{2})$/.exec(data.dtstatdate || '');
    return { builds, date: date ? date.slice(1).join('-') : null };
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
