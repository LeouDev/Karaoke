# Karaoke — visual design (v2). Owned by the lead; binding for the redesign.

One brand, two moods: the **phone** is a black and white Apple Music style app; the **TV** is a warm,
dark stage. The tokens below are the TV's; the phone keeps its own in `web/phone.css`.

## Shared tokens

| Token | Value |
|---|---|
| Font | `'Inter Tight', 'Helvetica Neue', Arial, sans-serif` — load `fonts.css` (weights 400–800 vendored in `web/fonts/`, no Google Fonts) |
| Accent | white `#FFFFFF` with ink `#0B0B0C` text on it; second headline line silver `#A1A1A6`; soft tint `rgba(255,255,255,0.12)` |
| Ink | `#0B0B0C` |
| Pill radius | `999px` |
| Card radius | phone `24px`, TV `36px` |
| Headline style | weight 700–800, letter-spacing `-0.04em`, line-height `0.95` |
| Label style | weight 600, small, muted grey for category labels (like "Premium" in the reference) |
| Easing | `cubic-bezier(0.22, 1, 0.36, 1)` (out-expo-ish) for entrances; `cubic-bezier(0.34, 1.56, 0.64, 1)` (spring overshoot) for pops |
| Durations | taps 120 ms, entrances 420 ms, stagger 50 ms per item, screen changes 320 ms |
| Reduced motion | `@media (prefers-reduced-motion: reduce)` → no movement, only short opacity fades |

Animate only `transform` and `opacity`. No `backdrop-filter` on the TV, no animated `filter`, no animated
box-shadow (the TV GPU is weak; the phone must stay smooth on old Androids).

## Phone (Apple Music style, black and white glass)

- Black, white and greys only; light or dark follows the phone. The TV is black, white and greys too. Song artwork keeps its colours.
- System font (SF on iPhone), Inter Tight as fallback. Large 34px titles, hairline rows, 52px square artwork.
- Glass (`.glass` in `phone.css`): blurred backdrop, bright rim, soft shadow. Used on the search field, segment
  control, mini player, tab bar and round search button; solid when the phone asks for reduced transparency.
- Floating dock: mini player (now singing, opens the queue), tab pill (Home, Queue, Me), separate search button.
- Search: suggestions while typing come from Apple's public song search (free); YouTube is only called when a
  suggestion or the Search key is tapped, so typing does not spend the YouTube quota.

## TV (reference 2: warm dark stage, glass cards, fanned card stack, floating pill bar)

- Background: near-black `#0E0C0B` with a large **static** warm glow at the top — a radial gradient from
  `#C2410C`/`#9A3412` (rust) through `#3A1A10` to transparent — like stage light on a curtain. Subtle vertical
  curtain-pleat stripes (very low-contrast repeating linear-gradient) are welcome. Painted once, never animated.
- "Glass" cards = `rgba(255,255,255,0.08)` fill + 1px `rgba(255,255,255,0.14)` border + 36px radius. Fake the
  frosted look with a **pre-blurred image**: a small (e.g. 32px) copy of the YouTube thumbnail stretched behind
  the card (`https://i.ytimg.com/vi/<id>/default.jpg`, CSS `filter: blur()` is allowed only if static — never animated).
- Text: white; secondary `rgba(255,255,255,0.6)`; section headings 34px semibold with a "See all"-style muted
  label on the right.
- **Status pills**: white pill with a white dot "● NOW SINGING" (like "● LIVE"); time pill with a clock icon
  showing the song's elapsed time.
- **Idle screen** (empty queue): left half = huge headline "Scan\nto sing." (~150px, 800 weight) + room code in a
  glass pill + phone URL small; right half = the QR code in a white rounded card, gently floating (slow 6 s
  translateY ±8px loop).
- **Singers row** (top, like the avatar row): circular avatars = coloured circles with initials for each singer in
  the queue (in order), name under each, a green dot for whoever is singing now. Max ~8, then "+N".
- **Up next screen** (between songs): the **fanned card stack** — the next song's card big and centred
  (thumbnail, singer, title, "● UP NEXT" white pill, 6 s countdown as a thin white bar), the following 2 songs'
  cards peeking behind it, rotated ±6° and offset, smaller and dimmer. When the countdown ends the front card
  scales up and fades into the video. When a song is skipped the stack shifts left: the front card slides out,
  the next one rotates into front (transform only).
- **While playing**: the video is full screen; overlays are glass cards — bottom-left "● NOW SINGING <singer>"
  + title; top-right small QR + room code; a **floating pill bar** at the bottom centre (like the reference's tab
  bar) with round glass buttons ⏮ ⏯ ⏭ ☰ and a white active pill showing the current state — it appears on any key
  press and fades out after 6 s; it also reflects the remote action that was pressed (brief spring pop).
- **Queue overlay** (Up/Down): a right-side glass panel listing the queue with thumbnails, singer avatars and
  numbers; slides in from the right (translateX) with the out-expo curve.
