// Widget tests in headless Edge: node test/widget/run.mjs
import { createServer } from 'node:http';
import { readFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json' };
const EDGE = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].find(existsSync);
if (!EDGE) {
    console.error('Microsoft Edge not found');
    process.exit(1);
}

const server = createServer(async (req, res) => {
    const file = resolve(root, `.${new URL(req.url, 'http://x').pathname}`);
    try {
        if (!file.startsWith(resolve(root) + sep)) throw new Error('outside the repository');
        const body = await readFile(file);
        res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream');
        res.end(body);
    } catch {
        res.statusCode = 404;
        res.end();
    }
});

server.listen(0, '127.0.0.1', () => {
    const profile = mkdtempSync(join(tmpdir(), 'hx-'));
    const edge = spawn(EDGE, [
        '--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`,
        // Nothing but the local server may be reached: no favicons, no real build sources.
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--virtual-time-budget=60000', '--dump-dom',
        `http://127.0.0.1:${server.address().port}/test/widget/page.html`
    ]);
    let dom = '';
    edge.stdout.on('data', (chunk) => { dom += chunk; });
    edge.on('close', async () => {
        server.close();
        await rm(profile, { recursive: true, force: true }).catch(() => {});

        const match = dom.match(/<pre id="out">([^<]*)<\/pre>/);
        if (!match) {
            console.error(`No output from the test page:\n${dom.slice(0, 500)}`);
            process.exit(1);
        }
        const text = match[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        const results = JSON.parse(text);
        for (const r of results) console.log(r.error ? `FAIL ${r.name}: ${r.error}` : `ok   ${r.name}`);
        const failed = results.filter(r => r.error).length;
        console.log(`${results.length - failed} pass, ${failed} fail`);
        process.exit(failed || !results.length ? 1 : 0);
    });
});
