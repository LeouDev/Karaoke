// Vercel Node function: GET /api/search?q=...  (needs env YOUTUBE_API_KEY)
// Looks in our own song list first (tools/catalog.mjs); YouTube search allows only ~100 calls a day.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const NAMED = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" };

function decode(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch (_) { return m; }
    }
    const v = NAMED[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const norm = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f'’‘`]/g, '').normalize('NFC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const FILLER = /^(karaoke|videoke|version|feat|ft|with|lyrics|by|the|a|and)$/;

let songs; // [videoId, title, channel, ' normalised title '], loaded once per server instance
function load() {
  if (!songs) {
    // Vercel compiles this file to CommonJS, where __dirname is this folder; the local test runs it as a module.
    const dir = typeof __dirname === 'string' ? __dirname : join(process.cwd(), 'api');
    const list = JSON.parse(readFileSync(join(dir, '_catalog.json'), 'utf8'));
    songs = []; // only after the read worked, so a failure is retried instead of leaving an empty list
    for (const [channel, items] of list) {
      for (const [id, title] of items) songs.push([id, title, channel, ' ' + norm(title) + ' ']);
    }
  }
  return songs;
}

export function findSongs(q) {
  // "Cinema (feat. Gary Go) [Remix]" → "Cinema", unless the brackets are all there is.
  const full = norm(q.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')) || norm(q);
  const all = full.split(' ');
  const words = all.filter((w) => !FILLER.test(w));
  const need = (words.length ? words : all).map((w) => ' ' + w + ' ');
  const hits = [];
  for (const s of load()) {
    if (!need.every((w) => s[3].includes(w))) continue;
    // Best first: the typed words in order, at the start of the title, then the shortest title.
    const at = s[3].indexOf(' ' + full + ' ');
    hits.push([(at === 0 ? 0 : at > 0 ? 40 : 80) + s[3].length, s]);
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, 50).map(([, s]) => song(s[0], s[1], s[2]));
}

const song = (videoId, title, channel) =>
  ({ videoId, title, channel, thumb: 'https://i.ytimg.com/vi/' + videoId + '/mqdefault.jpg' });

async function youtube(path, params, key) {
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({ ...params, key }));
  const body = await r.json();
  if (!r.ok) {
    const err = new Error((body && body.error && body.error.message) || 'YouTube error ' + r.status);
    err.quota = r.status === 429 || /quota/i.test(err.message);
    throw err;
  }
  return body.items || [];
}

// Drops videos that were deleted, blocked in this country or can't play on the TV. 1 unit, not a search.
async function playable(list, country, key) {
  if (!list.length) return list;
  try {
    const items = await youtube('videos', { part: 'status,contentDetails', id: list.map((s) => s.videoId).join(',') }, key);
    const ok = new Set(items.filter((v) => {
      const lim = (v.contentDetails && v.contentDetails.regionRestriction) || {};
      return v.status.embeddable && v.status.privacyStatus !== 'private' &&
        !(lim.blocked && lim.blocked.includes(country)) && !(lim.allowed && !lim.allowed.includes(country));
    }).map((v) => v.id));
    return list.filter((s) => ok.has(s.videoId));
  } catch (e) {
    return list; // the TV skips a video that won't play
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const q = String((req.query && req.query.q) || '').trim();
  if (q.length < 2 || q.length > 80) return res.status(400).json({ error: 'q must be 2-80 characters' });
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return res.status(503).json({ error: 'YOUTUBE_API_KEY not set' });

  // shortcut: results are cached for everyone, so the first searcher's country decides; vary by country if guests abroad see blocked songs
  const country = String((req.headers && req.headers['x-vercel-ip-country']) || 'PH');
  let results = (await playable(findSongs(q), country, key)).slice(0, 15);
  let maxAge = 604800;
  if (results.length < 3) {
    try {
      const items = await youtube('search', {
        part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true',
        maxResults: '15', safeSearch: 'none', q: q + ' karaoke'
      }, key);
      const had = new Set(results.map((s) => s.videoId));
      results = results.concat(items
        .filter((it) => it.id && it.id.videoId && !had.has(it.id.videoId))
        .map((it) => song(it.id.videoId, decode(it.snippet.title), decode(it.snippet.channelTitle)))).slice(0, 15);
    } catch (e) {
      if (!results.length) {
        return e.quota
          ? res.status(429).json({ error: 'We don’t have that one, and today’s wider YouTube search is used up. Check the spelling, try just the title, or pick another song.' })
          : res.status(502).json({ error: 'YouTube request failed' });
      }
      maxAge = 600; // retry YouTube soon
    }
  }
  res.setHeader('Cache-Control', 'public, s-maxage=' + maxAge + ', stale-while-revalidate=' + Math.min(maxAge, 86400));
  return res.status(200).json(results);
}
