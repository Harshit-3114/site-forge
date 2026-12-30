# Icon system

Zero-dependency inline SVG (no icon font, no external package — the
app ships as static files). Every icon is drawn on the same grid with
the same stroke so they read as one family.

## Foundations

- **Grid:** 24x24 viewBox for every icon. Keyline-safe drawing area:
  keep strokes inside 2..22 on both axes.
- **Stroke:** 2px, round caps and joins, `currentColor` (inherits the
  control's text color, so icons follow themes automatically).
- **Style:** stroke only. The one exception is the brand star
  (filled logo mark, not an icon).
- **Sizes in use:** 12px (inside buttons), 14px (delete), 15-16px
  (brand mark). New icons: pick from 12 / 16 / 20 / 24 rendered size;
  the viewBox stays 24 regardless.

## Inventory

| Icon | Category | Where | Size | Notes |
|---|---|---|---|---|
| arrow-up-right | action | Export button, landing hero CTA (`↗` replaced) | 12px | Inside `.btn-arrow` chip; chip carries the hit area |
| close (x) | action | Project delete (`.p-delete`, was text `×`) | 14px | Icon-only button: `aria-label` required and present; 44px min-height target |
| brand star | brand | Logo marks (gate, sidebar, landing) | 15-16px | Filled path, `currentColor` on the red square. Logo, not an icon; exempt from the stroke rule |
| disclosure + / – | navigation | Sidebar `details` summaries (CSS `content`) | text | Typographic disclosure marks, not icons; keep as CSS content |
| check ✓ | status | Landing hero points | text | Typographic list marker, paired with text; keep as text |
| grip dots | interaction | Pane splitters (CSS radial-gradient) | decorative | Handle affordance, not an icon; splitter itself is the labelled control |

Removed in this audit: text-glyph `↗` and `×` icons (font-dependent
rendering, inconsistent weights across systems).

## Rules

1. Decorative icons: `aria-hidden="true"`, always.
2. Icon-only buttons: visible text label is preferred; if icon-only,
   `aria-label` is mandatory and the hit target is at least 44px.
3. Critical actions pair icon + text (Export carries both).
4. Never mix stroke widths: 2 is the system stroke. Filled variants
   only for the brand mark.
5. Contrast: icons inherit text color tokens, which are audited in
   `docs/COLORS.md`.

## Naming and contribution

Name new icons by category and use: `icon-[category]-[name]`
(categories: action, navigation, content, communication, status,
file, device). To add one:

1. Draw on the 24 grid, stroke 2, round caps, simple geometric paths
   (arrows, x, plus, check, chevrons). No copied icon-font paths.
2. Inline it at the use site with `aria-hidden` (or pair with a label).
3. Add a row to the inventory table above in the same commit.
4. Audit quarterly: delete inventory rows with no live usage.
