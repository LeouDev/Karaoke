# Karaoke — visual design (v2). Owned by the lead; binding for the redesign.

One brand, two moods: the **phone** is a bright, clean, Swiss-style app; the **TV** is a warm,
dark stage. Both share the font, the orange, the pill shapes and the motion language.

## Shared tokens

| Token | Value |
|---|---|
| Font | `'Inter Tight', 'Helvetica Neue', Arial, sans-serif` — load `fonts.css` (weights 400–800 vendored in `web/fonts/`, no Google Fonts) |
| Accent (orange) | `#FF6A00`; pressed `#E85F00`; soft tint `rgba(255,106,0,0.12)` |
| Ink | `#0B0B0C` |
| Pill radius | `999px` |
| Card radius | phone `24px`, TV `36px` |
| Headline style | weight 700–800, letter-spacing `-0.04em`, line-height `0.95` |
| Label style | weight 600, small, orange for category labels (like "Premium" in the reference) |
| Easing | `cubic-bezier(0.22, 1, 0.36, 1)` (out-expo-ish) for entrances; `cubic-bezier(0.34, 1.56, 0.64, 1)` (spring overshoot) for pops |
| Durations | taps 120 ms, entrances 420 ms, stagger 50 ms per item, screen changes 320 ms |
| Reduced motion | `@media (prefers-reduced-motion: reduce)` → no movement, only short opacity fades |

Animate only `transform` and `opacity`. No `backdrop-filter`, no animated `filter`, no animated
box-shadow (the TV GPU is weak; the phone must stay smooth on old Androids).

## Phone (reference 1: light, black + orange, big grotesk headline)

- Background `#FFFFFF`; light cards `#F4F4F5`; dark cards `#0B0B0C` with white text and orange numbers;
  muted text `#8A8A8F`; hairline `#ECECEE`.
- **Home** = big 3-line greeting headline "Good evening,\nLeo" (time-of-day greeting, singer's name; ~56px),
  round avatar (orange circle with the singer's initial) top-right.
  Below: "Now singing" **black card** (thumbnail, singer, title, thin orange progress-style bar);
  a big **orange CTA card** "Find a song" + subtitle "Room ABC123 · N in line" with a black circular → button
  (opens search); a row of two stat tiles: light tile "N songs in queue", black tile "★ N your songs" in orange.
- **Search** = large title "Find a song", rounded search field, results as light cards like the
  "My Trips" list: small orange label (channel), bold title, thumbnail on the left, black pill "Add" on the right
  → becomes orange "Queued ✓" with a spring pop.
- **Queue** = large title "Up next", subtitle "N songs", pill filter chips `All` / `Mine` (active chip black with
  white text, inactive light grey), list cards numbered; the playing one is a black card with an orange "NOW" pill;
  your own songs get a small orange "You" label and a Remove action.
- **Bottom bar** = white floating bar with hairline/soft shadow, items: Home, Queue, centre black circular **+**
  (goes to Search and focuses the field), Me (change name). Active item is an orange pill/tint, like the
  reference's "Profile" tab.
- Motion: screen content slides up 16px + fades in with a 50 ms stagger; buttons scale to 0.96 on press;
  added-song toast slides up from the bottom bar with the spring curve; queue rows animate in/out
  (fade + 8px slide) when the live queue changes; the active tab pill slides between tabs (transform).

## TV (reference 2: warm dark stage, glass cards, fanned card stack, floating pill bar)

- Background: near-black `#0E0C0B` with a large **static** warm glow at the top — a radial gradient from
  `#C2410C`/`#9A3412` (rust) through `#3A1A10` to transparent — like stage light on a curtain. Subtle vertical
  curtain-pleat stripes (very low-contrast repeating linear-gradient) are welcome. Painted once, never animated.
- "Glass" cards = `rgba(255,255,255,0.08)` fill + 1px `rgba(255,255,255,0.14)` border + 36px radius. Fake the
  frosted look with a **pre-blurred image**: a small (e.g. 32px) copy of the YouTube thumbnail stretched behind
  the card (`https://i.ytimg.com/vi/<id>/default.jpg`, CSS `filter: blur()` is allowed only if static — never animated).
- Text: white; secondary `rgba(255,255,255,0.6)`; section headings 34px semibold with a "See all"-style muted
  label on the right.
- **Status pills**: orange pill with a white dot "● NOW SINGING" (like "● LIVE"); time pill with a clock icon
  showing the song's elapsed time.
- **Idle screen** (empty queue): left half = huge headline "Scan\nto sing." (~150px, 800 weight) + room code in a
  glass pill + phone URL small; right half = the QR code in a white rounded card, gently floating (slow 6 s
  translateY ±8px loop).
- **Singers row** (top, like the avatar row): circular avatars = coloured circles with initials for each singer in
  the queue (in order), name under each, a green dot for whoever is singing now. Max ~8, then "+N".
- **Up next screen** (between songs): the **fanned card stack** — the next song's card big and centred
  (thumbnail, singer, title, "● UP NEXT" orange pill, 6 s countdown as a thin orange bar), the following 2 songs'
  cards peeking behind it, rotated ±6° and offset, smaller and dimmer. When the countdown ends the front card
  scales up and fades into the video. When a song is skipped the stack shifts left: the front card slides out,
  the next one rotates into front (transform only).
- **While playing**: the video is full screen; overlays are glass cards — bottom-left "● NOW SINGING <singer>"
  + title; top-right small QR + room code; a **floating pill bar** at the bottom centre (like the reference's tab
  bar) with round glass buttons ⏮ ⏯ ⏭ ☰ and a white active pill showing the current state — it appears on any key
  press and fades out after 6 s; it also reflects the remote action that was pressed (brief spring pop).
- **Queue overlay** (Up/Down): a right-side glass panel listing the queue with thumbnails, singer avatars and
  numbers; slides in from the right (translateX) with the out-expo curve.
