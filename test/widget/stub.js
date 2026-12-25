// Stands in for core/utils.js. The test page maps /core/utils.js here.
export const t = (key, vars = {}) => key.replace(/{{(\w+)}}/g, (_, name) => vars[name] ?? '');

export const calls = [];     // LCU writes: [method, uri, body]
export const logs = [];      // Debug and Toast messages: [level, ...text]
export const lcu = {};       // LCU GET responses by uri
export const lcuFail = new Set();   // uris whose writes reject
export const lcuDelay = {};         // write delay in ms by uri
export const store = {};
const observers = new Map();

export function reset() {
    calls.length = 0;
    logs.length = 0;
    lcuFail.clear();
    observers.clear();
    for (const bag of [lcu, lcuDelay, store]) for (const key of Object.keys(bag)) delete bag[key];
}

export const emit = (uri, data) => observers.get(uri)?.({ data });

const log = (level) => (...args) => logs.push([level, ...args.map(a => String(a?.stack || a))]);
const write = (method) => async (uri, body) => {
    calls.push([method, uri, body]);
    if (lcuDelay[uri]) await new Promise(resolve => setTimeout(resolve, lcuDelay[uri]));
    if (lcuFail.has(uri)) throw new Error(`500 ${uri}`);
    return null;
};

export default {
    Store: { get: (_, key) => store[key], set: (_, key, value) => { store[key] = JSON.parse(JSON.stringify(value)); } },
    Debug: { log: log('log'), warn: log('warn'), error: log('error') },
    Toast: { success: log('toast'), error: log('toastError'), warning: log('toastWarn'), info: log('toastInfo') },
    GameData: { Assets: { getChampionName: (id) => `Champ${id}` } },
    LCU: {
        observe(uri, callback) {
            observers.set(uri, callback);
            return () => observers.delete(uri);
        },
        async get(uri) {
            if (!(uri in lcu)) throw new Error(`404 ${uri}`);
            return structuredClone(lcu[uri]);
        },
        put: write('PUT'),
        post: write('POST'),
        patch: write('PATCH')
    }
};
