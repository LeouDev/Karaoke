// Vercel Node function: GET /api/search?q=...  (needs env YOUTUBE_API_KEY)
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

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const q = String((req.query && req.query.q) || '').trim();
  if (q.length < 2 || q.length > 80) return res.status(400).json({ error: 'q must be 2-80 characters' });
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return res.status(503).json({ error: 'YOUTUBE_API_KEY not set' });

  const params = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true',
    maxResults: '15', safeSearch: 'none', q: q + ' karaoke', key
  });
  let r, body;
  try {
    r = await fetch('https://www.googleapis.com/youtube/v3/search?' + params);
    body = await r.json();
  } catch (e) {
    return res.status(502).json({ error: 'YouTube request failed' });
  }
  if (!r.ok) {
    const msg = (body && body.error && body.error.message) || 'YouTube error ' + r.status;
    return res.status(502).json({ error: msg });
  }
  const results = (body.items || [])
    .filter((it) => it.id && it.id.videoId)
    .map((it) => ({
      videoId: it.id.videoId,
      title: decode(it.snippet.title),
      channel: decode(it.snippet.channelTitle),
      thumb: 'https://i.ytimg.com/vi/' + it.id.videoId + '/mqdefault.jpg'
    }));
  res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
  return res.status(200).json(results);
}
