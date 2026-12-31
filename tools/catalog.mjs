// Rebuilds web/api/_catalog.json from the live /api/channel. Run about monthly: node tools/catalog.mjs [site]
import { writeFileSync } from 'node:fs';
const api = (process.argv[2] || 'https://karaoke-omega-liard.vercel.app') + '/api/channel';
const get = async (url, tries = 3) => {
  try {
    const r = await fetch(url), body = await r.json();
    if (!r.ok) throw new Error(body.error || r.status);
    return body;
  } catch (e) {
    if (tries > 1) return get(url, tries - 1);
    throw e;
  }
};
const out = await Promise.all((await get(api)).map(async (c) => {
  let page = '', name = '', songs = [];
  do {
    const d = await get(`${api}?c=${c}&page=${page}`);
    name = name || d.channel; page = d.next; songs.push(...d.songs);
  } while (page);
  console.log(name, songs.length);
  return [name.trim(), songs.filter(([, t]) => t && !/^(Private|Deleted) video$/.test(t))];
}));
// One line per channel keeps the file small; any failed page stops the script before this write.
writeFileSync(new URL('../web/api/_catalog.json', import.meta.url), '[\n' + out.map((c) => JSON.stringify(c)).join(',\n') + '\n]\n');
console.log('total', out.reduce((n, c) => n + c[1].length, 0));
