# Karaoke TV — shared contract (owned by the lead engineer; do not change without asking)

Home karaoke for a Samsung Tizen TV (UA55CU8000, 1920x1080, Chromium M94 or M120 web engine —
write code that runs on Chrome 94: no top-level await in classic scripts, no `structuredClone`,
no CSS `:has()`, no nesting, no container queries).

## How it fits together

```
phone  ── https://<site>/?room=ABC123 ─┐
                                        ├── Supabase (table `queue`, Realtime) 
TV page ── https://<site>/tv.html ─────┘
Tizen app (packaged .wgt) = a full-screen <iframe> of https://<site>/tv.html
Search  ── https://<site>/api/search?q=... (Vercel function, holds YOUTUBE_API_KEY)
Playback── YouTube IFrame Player API inside tv.html (https origin, so YouTube accepts it)
```

The TV page is hosted, not packaged, because YouTube refuses embeds (error 153) from pages
without a proper https origin/Referer.

## Folder layout (one Vercel project = `web/`)

| Path | Owner |
|---|---|
| `web/shared.js`, `web/config.js`, `web/api/search.js`, `supabase/schema.sql` | Backend agent |
| `web/index.html`, `web/phone.css`, `web/phone.js` | Phone agent |
| `web/tv.html`, `web/tv.css`, `web/tv.js`, `web/vendor/qrcode.js`, `tizen/*` | TV agent |

Never edit files you don't own. Plain HTML/CSS/JS, no build step, no framework, no npm
dependencies in `web/` (Vercel serves it as static files + `api/*.js` Node functions).

## Script loading (both pages, in this order)

```html
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>
<script src="config.js"></script>   <!-- window.KQ_CONFIG = { supabaseUrl, supabaseAnonKey } -->
<script src="shared.js"></script>   <!-- defines window.KQ -->
```

## `window.KQ` API (implemented in web/shared.js)

All async functions return Promises and reject with an Error on failure.

| Member | Meaning |
|---|---|
| `KQ.mode` | `'supabase'` when config has url+key, else `'mock'` |
| `KQ.createRoom()` → `code` | New 6-char room code, uppercase A–Z/2–9 without look-alikes (no 0,O,1,I,L) |
| `KQ.roomExists(code)` → `bool` | |
| `KQ.search(q)` → `[{videoId,title,channel,thumb}]` | Max 15 results. Supabase mode calls `/api/search`; mock mode returns fake results that contain the query text |
| `KQ.addSong(code, {videoId,title,channel,thumb,singer})` → `row` | Appends to the queue |
| `KQ.getQueue(code)` → `row[]` | Rows with status `queued` or `playing`, oldest first |
| `KQ.subscribe(code, onChange)` → `unsubscribe()` | `onChange()` (no args) whenever that room's queue changes; callers re-fetch with getQueue |
| `KQ.link(code, onMessage, onReady)` → `send(data)` | live messages between the TV and phones in a room, never stored. Phone sends `{wantPhotos:true}`; TV answers `{photo, i, of}` (JPEG data URLs, under 256 KB each) |
| `KQ.setStatus(id, status)` | status ∈ `queued` `playing` `done` `skipped` `removed` |
| `KQ.phoneUrl(code)` → string | `location.origin + '/?room=' + code` |

Row shape: `{ id, room, video_id, title, channel, thumb, singer, status, created_at }`.

Mock mode = localStorage key `kq-mock` + `BroadcastChannel('kq')`, so the phone page and TV page
open in two tabs of the same browser talk to each other with no backend. Every page must work in
mock mode — that is how the lead tests before keys exist.

## Behaviour rules

- TV: on load, reuse room code from localStorage `kq-room` if `roomExists`, else `createRoom`.
- TV plays the oldest `queued` row: setStatus `playing`, play it; on end → `done`; on skip → `skipped`;
  on YouTube error (101/150/153/100) → `skipped` and show a short notice.
- Only one row per room may be `playing`; on startup a leftover `playing` row is resumed.
- Singer name: required on phone, 1–30 chars, remembered in phone localStorage `kq-singer`.
- Titles from YouTube come HTML-escaped; `/api/search` decodes entities. Pages must insert text with
  `textContent`, never `innerHTML` with data.
