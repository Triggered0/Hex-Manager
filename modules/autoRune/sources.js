/**
 * Build sources for the Auto Rune module: URL builders and parsers that turn
 * OP.GG, U.GG and LCU recommended-page payloads into one raw build shape.
 * Kept free of Utils/DOM so Node can run it against saved fixtures.
 *
 * Raw build: {
 *   source, variant, position, primaryStyleId, subStyleId,
 *   selectedPerkIds (9 ids, slot order), spells ([a, b] | null),
 *   winRate, pickRate (percent numbers | null), games (number | null),
 *   items ({ starter, core, boots, late } of item id arrays | null)
 * }
 */

// Positions are the LCU names (assignedPosition) plus ARAM.
export const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];

const OPGG_POSITION = { TOP: 'TOP', JUNGLE: 'JUNGLE', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUPPORT' };
const OPGG_POSITION_REVERSE = Object.fromEntries(Object.entries(OPGG_POSITION).map(([k, v]) => [v, k]));

// U.GG overview keys, checked against champion fixtures (64 jungle, 412 support, 222 adc, 86 top, 103 mid).
const UGG_ROLE = { JUNGLE: '1', UTILITY: '2', BOTTOM: '3', TOP: '4', MIDDLE: '5' };
const UGG_ROLE_REVERSE = Object.fromEntries(Object.entries(UGG_ROLE).map(([k, v]) => [v, k]));
const UGG_ARAM_ROLE = '6';
const UGG_REGION_WORLD = '12';
const UGG_RANK_EMERALD_PLUS = '17';
const UGG_RANK_OVERALL = '8';

export const OPGG_CHAMPION_LIST_URL = 'https://lol-api-champion.op.gg/api/global/champions/ranked';
export const UGG_VERSIONS_URL = 'https://static.bigbrain.gg/assets/lol/riot_patch_update/prod/ugg/ugg-api-versions.json';

export function normalizePosition(position) {
    const p = String(position || '').toUpperCase();
    if (p === 'MID') return 'MIDDLE';
    if (p === 'ADC' || p === 'BOT') return 'BOTTOM';
    if (p === 'SUPPORT' || p === 'SUP') return 'UTILITY';
    if (p === 'JGL') return 'JUNGLE';
    if (POSITIONS.includes(p) || p === 'ARAM') return p;
    return '';
}

export function opggBuildUrl(champId, position) {
    if (position === 'ARAM') return `https://lol-api-champion.op.gg/api/global/champions/aram/${champId}/NONE`;
    return `https://lol-api-champion.op.gg/api/global/champions/ranked/${champId}/${OPGG_POSITION[position]}`;
}

// mode: 'urf' | 'arena'. Arena has no positions, so its URL has no position segment.
export function opggModeUrl(mode, champId) {
    const base = `https://lol-api-champion.op.gg/api/global/champions/${mode}/${champId}`;
    return mode === 'arena' ? base : `${base}/NONE`;
}

function uggUrl(kind, patch, champId, position) {
    const queue = position === 'ARAM' ? 'normal_aram' : 'ranked_solo_5x5';
    return `https://stats2.u.gg/lol/1.5/${kind}/${patch}/${queue}/${champId}/1.5.0.json`;
}

export function uggBuildUrl(patch, champId, position) {
    return uggUrl('overview', patch, champId, position);
}

// ~3 MB (~435 KB gzip) per champion: every rune page U.GG saw, grouped by keystone.
export function uggBuildsUrl(patch, champId, position) {
    return uggUrl('builds', patch, champId, position);
}

// Newest patch keys first, e.g. ['16_24', '16_23', ...].
export function uggPatches(versionsJson) {
    if (!versionsJson || typeof versionsJson !== 'object') return [];
    return Object.keys(versionsJson)
        .filter(k => /^\d+_\d+$/.test(k) && versionsJson[k]?.overview)
        .sort((a, b) => {
            const [a1, a2] = a.split('_').map(Number);
            const [b1, b2] = b.split('_').map(Number);
            return b1 - a1 || b2 - a2;
        });
}

// Champion's most played position from the OP.GG champion list, as an LCU name.
export function opggMainPosition(listJson, champId) {
    const champ = listJson?.data?.find?.(c => Number(c.id) === Number(champId));
    const positions = Array.isArray(champ?.positions) ? champ.positions.slice() : [];
    positions.sort((a, b) => (b?.stats?.role_rate || 0) - (a?.stats?.role_rate || 0));
    return OPGG_POSITION_REVERSE[positions[0]?.name] || '';
}

// Champion's most played position in a U.GG overview payload.
export function uggMainPosition(json) {
    const byRole = json?.[UGG_REGION_WORLD]?.[UGG_RANK_EMERALD_PLUS];
    if (!byRole) return '';
    let best = '';
    let bestGames = 0;
    for (const [role, entry] of Object.entries(byRole)) {
        const games = Number(entry?.[0]?.[0]?.[0]) || 0;
        if (games > bestGames && UGG_ROLE_REVERSE[role]) {
            best = UGG_ROLE_REVERSE[role];
            bestGames = games;
        }
    }
    return best;
}

function styleById(styles, id) {
    return styles?.styles?.find?.(s => s.id === Number(id)) || null;
}

/**
 * Orders perks into the 9-id layout the LCU expects: keystone, primary slots
 * 1-3, two secondary perks by slot, then three shards. Returns null when the
 * ids do not form a legal page for these styles.
 */
export function orderPerks(styles, primaryStyleId, subStyleId, perkIds, shardIds) {
    const primary = styleById(styles, primaryStyleId);
    const sub = styleById(styles, subStyleId);
    if (!primary || !sub || primary.id === sub.id) return null;

    const ids = (perkIds || []).map(Number);
    const pool = new Set(ids);
    const ordered = [];

    const primarySlots = primary.slots.filter(s => s.type !== 'kStatMod');
    for (const slot of primarySlots) {
        const hit = slot.perks.find(p => pool.has(p));
        if (hit === undefined) return null;
        ordered.push(hit);
        pool.delete(hit);
    }

    const subSlots = sub.slots.filter(s => s.type === 'kMixedRegularSplashable');
    const secondary = [];
    for (const slot of subSlots) {
        const hits = slot.perks.filter(p => pool.has(p));
        if (hits.length > 1) return null;
        if (hits.length === 1) {
            secondary.push(hits[0]);
            pool.delete(hits[0]);
        }
    }
    if (secondary.length !== 2 || pool.size !== 0) return null;
    ordered.push(...secondary);

    const shardSlots = primary.slots.filter(s => s.type === 'kStatMod');
    const shards = (shardIds || []).map(Number);
    if (shardSlots.length !== 3 || shards.length !== 3) return null;
    for (let i = 0; i < 3; i++) {
        if (!shardSlots[i].perks.includes(shards[i])) return null;
    }
    ordered.push(...shards);
    return ordered;
}

export function isValidPage(styles, page) {
    const ids = page?.selectedPerkIds;
    if (!Array.isArray(ids) || ids.length !== 9) return false;
    const reordered = orderPerks(styles, page.primaryStyleId, page.subStyleId, ids.slice(0, 6), ids.slice(6));
    return Array.isArray(reordered) && reordered.every((id, i) => id === ids[i]);
}

export function percent(numerator, denominator) {
    if (!denominator) return null;
    return Math.round((numerator / denominator) * 1000) / 10;
}

export function idList(entry) {
    return Array.isArray(entry?.ids) ? entry.ids.map(Number).filter(id => id > 0) : [];
}

/**
 * OP.GG champion payload -> up to `limit` raw builds (one per rune variant).
 * Spells and items are the most picked options for the champion/position.
 */
export function parseOpgg(json, { styles, position, limit = 4 } = {}) {
    const data = json?.data;
    if (!data || !Array.isArray(data.runes)) return [];

    const spells = idList(data.summoner_spells?.[0]);
    const lateIds = [];
    const coreIds = idList(data.core_items?.[0]);
    for (const entry of data.last_items || []) {
        for (const id of idList(entry)) {
            if (!coreIds.includes(id) && !lateIds.includes(id)) lateIds.push(id);
        }
        if (lateIds.length >= 6) break;
    }
    const items = {
        starter: idList(data.starter_items?.[0]),
        core: coreIds,
        boots: idList(data.boots?.[0]),
        late: lateIds
    };

    const builds = [];
    const seen = new Set();
    for (const rune of data.runes) {
        const perks = orderPerks(
            styles,
            rune.primary_page_id,
            rune.secondary_page_id,
            [...(rune.primary_rune_ids || []), ...(rune.secondary_rune_ids || [])],
            rune.stat_mod_ids
        );
        if (!perks) continue;
        const key = perks.join(',');
        if (seen.has(key)) continue;
        seen.add(key);

        builds.push({
            source: 'opgg',
            variant: builds.length,
            position,
            primaryStyleId: Number(rune.primary_page_id),
            subStyleId: Number(rune.secondary_page_id),
            selectedPerkIds: perks,
            spells: spells.length === 2 ? spells : null,
            winRate: percent(rune.win, rune.play),
            pickRate: typeof rune.pick_rate === 'number' ? Math.round(rune.pick_rate * 1000) / 10 : null,
            games: Number(rune.play) || null,
            items
        });
        if (builds.length >= limit) break;
    }
    return builds;
}

// Overview and builds payloads share the [region][rank][role] layout.
export function uggRoleSlice(json, position) {
    const isAram = position === 'ARAM';
    const rank = isAram ? UGG_RANK_OVERALL : UGG_RANK_EMERALD_PLUS;
    const role = isAram ? UGG_ARAM_ROLE : UGG_ROLE[position];
    return role ? json?.[UGG_REGION_WORLD]?.[rank]?.[role] : null;
}

// Spells and items from an overview entry: per champion and role, shared by every page.
export function uggSpellsAndItems(entry) {
    const [, spellBlock, starterBlock, coreBlock, , lateBlock] = entry;
    const spells = Array.isArray(spellBlock?.[2]) ? spellBlock[2].map(Number) : [];
    const coreIds = Array.isArray(coreBlock?.[2]) ? coreBlock[2].map(Number) : [];
    const lateIds = [];
    for (const slotOptions of Array.isArray(lateBlock) ? lateBlock : []) {
        const best = Array.isArray(slotOptions) ? slotOptions[0] : null;
        const id = Number(best?.[0]);
        if (id > 0 && !coreIds.includes(id) && !lateIds.includes(id)) lateIds.push(id);
    }
    return {
        spells: spells.length === 2 ? spells : null,
        items: {
            starter: Array.isArray(starterBlock?.[2]) ? starterBlock[2].map(Number) : [],
            core: coreIds,
            boots: [],
            late: lateIds
        }
    };
}

/**
 * U.GG overview payload -> one raw build (U.GG's recommended page) for the
 * position, world region; Emerald+ for ranked, all ranks for ARAM.
 */
export function parseUgg(json, { styles, position } = {}) {
    const entry = uggRoleSlice(json, position)?.[0];
    if (!Array.isArray(entry)) return [];

    const [runeBlock, , , , , , overall, , shardBlock] = entry;
    if (!Array.isArray(runeBlock) || !Array.isArray(shardBlock)) return [];

    const [runeGames, runeWins, primaryStyleId, subStyleId, perkIds] = runeBlock;
    const perks = orderPerks(styles, primaryStyleId, subStyleId, perkIds, shardBlock[2]);
    if (!perks) return [];

    // overall = [wins, games] for the champion in this role; runeBlock = [games, wins, ...].
    const totalGames = Number(overall?.[1]) || 0;
    return [{
        source: 'ugg',
        variant: 0,
        position,
        primaryStyleId: Number(primaryStyleId),
        subStyleId: Number(subStyleId),
        selectedPerkIds: perks,
        winRate: percent(runeWins, runeGames),
        pickRate: totalGames ? percent(runeGames, totalGames) : null,
        games: Number(runeGames) || null,
        ...uggSpellsAndItems(entry)
    }];
}

// Keystones under this share of the role's games are dropped; the top one always stays.
const UGG_MIN_PICK_RATE = 1;

/**
 * U.GG builds + overview payloads -> one raw build for each of the `limit`
 * most played keystones (keystone and secondary style): its most played legal
 * page with that page's own games and wins. The builds payload carries no shards,
 * so shards, spells and items come from the overview. Returns [] when either
 * payload lacks the role, so the caller can fall back to parseUgg.
 */
export function parseUggBuilds(buildsJson, overviewJson, { styles, position, limit = 4 } = {}) {
    const keystones = uggRoleSlice(buildsJson, position)?.[0];
    const entry = uggRoleSlice(overviewJson, position)?.[0];
    const shards = Array.isArray(entry) ? entry[8]?.[2] : null;
    if (!Array.isArray(keystones) || !Array.isArray(shards)) return [];

    // Keystone row: [keystone, subStyle, wins, games, primaryStyle, pages];
    // page: [primaryStyle, subStyle, perks[6], wins, games]. Neither level is sorted.
    const totalGames = keystones.reduce((sum, k) => sum + (Number(k?.[3]) || 0), 0);
    const shared = uggSpellsAndItems(entry);
    const byGames = (a, b) => (Number(b?.[3]) || 0) - (Number(a?.[3]) || 0);
    const pageByGames = (a, b) => (Number(b?.[4]) || 0) - (Number(a?.[4]) || 0);

    const builds = [];
    const seen = new Set();
    for (const keystone of keystones.slice().sort(byGames)) {
        if (!Array.isArray(keystone?.[5])) continue;
        for (const page of keystone[5].slice().sort(pageByGames)) {
            const [primaryStyleId, subStyleId, perkIds, wins, games] = page;
            const perks = orderPerks(styles, primaryStyleId, subStyleId, perkIds, shards);
            if (!perks) continue;
            const pickRate = percent(games, totalGames);
            if (builds.length && pickRate < UGG_MIN_PICK_RATE) break;
            const key = perks.join(',');
            if (!seen.has(key)) {
                seen.add(key);
                builds.push({
                    source: 'ugg',
                    position,
                    primaryStyleId: Number(primaryStyleId),
                    subStyleId: Number(subStyleId),
                    selectedPerkIds: perks,
                    winRate: percent(wins, games),
                    pickRate,
                    games: Number(games) || null,
                    ...shared
                });
            }
            break;
        }
        if (builds.length >= limit) break;
    }
    // A keystone's best page can trail the next keystone's: list by the games shown.
    builds.sort((a, b) => b.games - a.games);
    builds.forEach((b, i) => { b.variant = i; });
    return builds;
}

/**
 * LCU /lol-perks/v1/recommended-pages/... payload -> raw builds. Accepts both
 * the recommended-page shape (perks[], primaryPerkStyleId) and the regular
 * page shape (selectedPerkIds, primaryStyleId).
 */
export function parseRiotRecommended(pages, { styles, position } = {}) {
    if (!Array.isArray(pages)) return [];
    const builds = [];
    for (const page of pages) {
        const primaryStyleId = Number(page.primaryPerkStyleId || page.primaryStyleId);
        const subStyleId = Number(page.secondaryPerkStyleId || page.subStyleId);
        const ids = Array.isArray(page.perks)
            ? page.perks.map(p => Number(p?.id ?? p))
            : (page.selectedPerkIds || []).map(Number);
        if (ids.length !== 9) continue;
        const perks = orderPerks(styles, primaryStyleId, subStyleId, ids.slice(0, 6), ids.slice(6));
        if (!perks) continue;
        const spells = Array.isArray(page.summonerSpellIds) ? page.summonerSpellIds.map(Number) : [];
        builds.push({
            source: 'riot',
            variant: builds.length,
            position: normalizePosition(page.position) || position,
            primaryStyleId,
            subStyleId,
            selectedPerkIds: perks,
            spells: spells.length === 2 ? spells : null,
            winRate: null,
            pickRate: null,
            games: null,
            items: null
        });
    }
    return builds;
}
