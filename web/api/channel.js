// Vercel Node function: GET /api/channel?c=<channel id>&page=<token>  (needs env YOUTUBE_API_KEY)
// One page (50) of a karaoke channel's uploads, for tools/catalog.mjs. Costs 1 of 10,000 daily units, not a search.
const CHANNELS = `UCutZyApGOjqhOS-pp7yAj4Q UCWLqO9ztz16a_Ko4YB9PnFQ UCU8_75EyN-sf6EECum_CMmw UCrk8mp-ugqtAbjif6JARjlw
UCaPwSXblS8F0owlKHGc6huw UCNbFgUCJj2Ls6LVzBbL8fqA UCwU0jKwBA9pDysMi2uewNMw UCi-2SWwS0zvyO8tzp3JAC8w
UCg0i5aSL_2rhf4iztlLmLUQ UCBW8X07cld5Np-B2zk4WppQ UCRoAoGqqLuOIWztkcxUiYoA UCMjBYWn-mfaO9WlvWRgzu6w
UCJ4_xcVtAkRhZ3eAEmI_r-Q UCW7ZQKgUfvnXAq1oaOxKh0Q UCNOXS08aboL5HDxV4fIbzXA UCwXOPyNfdUIhsM4NykfhPFw
UCyh5g11KbG_YdbRw1ktAJqA UCRrNOLvQ1LztDKbXtxvDAEQ UCzv4mCu3YS_9WjAWSt9Xg9Q UCRHsU8WhdK_bLGBuMm6GG_w
UCOYEcQ1mF40wZ9obLALikHA UCFpMd3YGUdDA4OS_qdkY_lQ UCJw1qyMF4m3ZIBWdhogkcsw UCWjQEABY-Xm29DZaAk0y4qQ
UCRJNF8SDnlWsF8M_rxxqCNA UCgTrJ_j4rlHyBUlAnU1cHYg UCtM4Cj057o53GfHPOOtZ4fw UCcKG2TEINM17te8usbQ2xrw
UC5WwgVTB22IRJQVMyYJKyjw UCXhWi9UhMtUAaXHeX_TJSdg UCvtLVf1qXFe_hmxlaB4Gh8Q UCZGdpnD3apDKf3tJLI1Q-vw
UCE_BlnIME5ng8pzRpvjpt2g UCsf8B_sqqgoaWrskHTV_qXQ UCNvF5HUXsH185FwSX16eG6g UCMxBj36ZD7XM9AAAbNMX6_Q
UCroMk5b4XILdeP7ZCGFicpw UCwTRjvjVge51X-ILJ4i22ew UCYi9TC1HC_U2kaRAK6I4FSQ`.split(/\s+/);

export default async function handler(req, res) {
  const { c, page = '' } = req.query || {};
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!c) return res.status(200).json(CHANNELS);
  if (!CHANNELS.includes(c) || !/^[\w-]{0,200}$/.test(page)) return res.status(400).json({ error: 'Bad channel or page' });
  const params = new URLSearchParams({
    part: 'snippet', maxResults: '50', playlistId: 'UU' + c.slice(2), pageToken: page,
    fields: 'nextPageToken,items/snippet(title,channelTitle,resourceId/videoId)', key: process.env.YOUTUBE_API_KEY || ''
  });
  try {
    const r = await fetch('https://www.googleapis.com/youtube/v3/playlistItems?' + params);
    const body = await r.json();
    if (!r.ok) return res.status(502).json({ error: (body.error && body.error.message) || 'YouTube error ' + r.status });
    res.setHeader('Cache-Control', 'public, s-maxage=86400');
    return res.status(200).json({
      next: body.nextPageToken || '',
      channel: body.items && body.items[0] ? body.items[0].snippet.channelTitle : '',
      songs: (body.items || []).map((it) => [it.snippet.resourceId.videoId, it.snippet.title])
    });
  } catch (e) {
    return res.status(502).json({ error: 'YouTube request failed' });
  }
}
