// node tools/search.test.mjs
import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../web', import.meta.url)));
process.env.YOUTUBE_API_KEY = 'test';
const { default: handler, findSongs } = await import('../web/api/search.js');
const top = (q) => (findSongs(q)[0] || { title: '' }).title;
assert.match(top('Vienna Billy Joel'), /vienna/i);
assert.match(top('dont stop believin'), /don.?t stop believin/i);
assert.match(top('My Way (Remastered) Frank Sinatra'), /my way/i);
assert.equal(findSongs('zzqx nothing here').length, 0);

let calls = [];
const run = async (q, replies) => {
  calls = [];
  globalThis.fetch = async (u) => {
    const path = new URL(u).pathname.split('/').pop(); calls.push(path);
    const [status, body] = replies[path](new URL(u).searchParams);
    return { ok: status === 200, status, json: async () => body };
  };
  const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'GET', query: { q }, headers: {} }, res);
  return res;
};
const quota = () => [429, { error: { message: 'Quota exceeded' } }];
const good = (p) => [200, { items: p.get('id').split(',').map((id) => ({ id, status: { embeddable: true }, contentDetails: {} })) }];
const blocked = (p) => [200, { items: p.get('id').split(',').map((id) => ({ id, status: { embeddable: true }, contentDetails: { regionRestriction: { blocked: ['PH'] } } })) }];
let r = await run('my way', { videos: good });
assert.equal(r.code, 200); assert.equal(r.body.length, 15); assert.deepEqual(calls, ['videos']); // no search spent
r = await run('my way', { videos: quota });
assert.equal(r.body.length, 15);
r = await run('my way', { videos: blocked, search: quota });
assert.equal(r.code, 429);
r = await run('zzqx nothing', { search: () => [200, { items: [{ id: { videoId: 'x' }, snippet: { title: 'A &amp; B', channelTitle: 'c' } }] }] });
assert.equal(r.body[0].title, 'A & B');
console.log('ok');
