// Runs before every `wrangler deploy` and `wrangler dev` (see "build" in wrangler.jsonc).
// Next lets requests for the same page share one load. On Workers that load dies with the request that
// started it, and the page then answers 500 for everyone until the isolate is recycled. Here each request
// loads the page itself. Drop this once the adapter ships the fix:
// https://github.com/opennextjs/opennextjs-cloudflare/issues/1550
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../.open-next/server-functions/default/handler.mjs', import.meta.url);
const id = '[\\w$]+';
const share = new RegExp(`(let (${id})=)this\\.pending\\.get\\(${id}\\)(;if\\(\\2\\)return \\2;)`, 'g');
const done = new RegExp(`let (${id})=void 0;if\\(\\1\\)return \\1;`);

const code = readFileSync(file, 'utf8');
let n = 0;
const out = code.replace(share, (_, a, _name, b) => { n++; return `${a}void 0${b}`; });
if (/this\.pending\.get\(/.test(out) || (!n && !done.test(code))) {
  console.error('patch-worker: the shared page load looks different in this version of Next. Check issue 1550 before deploying.');
  process.exit(1);
}
if (n) writeFileSync(file, out);
console.log(`patch-worker: ${n ? `${n} shared page loads turned off` : 'already done'}`);
