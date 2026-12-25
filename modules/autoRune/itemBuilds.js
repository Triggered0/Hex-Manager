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
// aramgg: items under this share of the champion's most played item do not count.
const ARAMGG_MIN_SHARE = 0.01;
const ARAMGG_CARDS = 4;
const ARAMGG_CORE_SIZE = 6;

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

// aramgg counts single items, not cores: a card lists a playstyle's most played
// items, each with its own numbers.
export function parseAramggItemBuilds(json, { itemsById }) {
    if (!Array.isArray(json?.data?.items)) return [];
    const rows = json.data.items
        .filter(row => isRealItem(itemsById, row.id) && row.stats?.games > 0)
        .sort((a, b) => b.stats.games - a.stats.games);
    const floor = (rows[0]?.stats.games || 0) * ARAMGG_MIN_SHARE;
    const boots = rows.filter(row => row.isBoots).slice(0, BOOTS_SIZE).map(row => row.id);
    const counted = rows.filter(row => !row.isBoots && row.stats.games >= floor);

    return PLAYSTYLES
        .map(playstyle => ({ playstyle, rows: counted.filter(row => itemPlaystyles(itemsById.get(row.id)).includes(playstyle)) }))
        .filter(card => card.rows.length >= CORE_SIZE)
        .sort((a, b) => b.rows[0].stats.games - a.rows[0].stats.games)
        .slice(0, ARAMGG_CARDS)
        .map((card, variant) => {
            const listed = card.rows.slice(0, ARAMGG_CORE_SIZE + LATE_SIZE);
            const ids = listed.map(row => row.id);
            return {
                kind: 'items',
                source: 'aramgg',
                variant,
                playstyle: card.playstyle,
                winRate: null,
                pickRate: null,
                games: null,
                items: { starter: [], core: ids.slice(0, ARAMGG_CORE_SIZE), boots, late: ids.slice(ARAMGG_CORE_SIZE) },
                itemStats: Object.fromEntries(listed.map(row => [row.id, { winRate: percent(row.stats.winRate, 1), games: row.stats.games }]))
            };
        });
}
