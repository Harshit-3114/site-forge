# Color audit (better-colors)

Method: WCAG 2 ratios computed from the declared hex tokens with a
script (sRGB linearization, relative luminance), for the pair each text
element actually renders on, in both builder themes and the landing.
Glass pairs measured against alpha-composited surfaces over the canvas
token. APCA values and browser-rendered glass (backdrop-filter over
scrolling content and ambient washes) were **Not verified** in this
pass — no browser measurement was run, by instruction.

## Measured results (all pairs)

45 declared pairs measured, 0 failures after fixes. Headline values:

| Pair | Ratio | Need |
|---|---|---|
| White on `--accent-solid` `#e30613` (primary buttons, both themes) | 4.88:1 | 4.5:1 |
| White on `--accent-deep` `#b9050f` | 6.79:1 | 4.5:1 |
| White on hover stops `#d90412` / `#9c050c` | 5.28:1 / 8.60:1 | 4.5:1 |
| `--accent` `#c9050f` on white / paper / canvas | 5.98 / 5.34 / 5.47:1 | 4.5:1 (3:1 UI) |
| `--muted` on canvas/panel/white | 7.15–7.81:1 | 4.5:1 |
| `--faint` (fixed, see below) on raised | 5.23:1 | 4.5:1 |
| Dark `--accent` `#ff6b60` on canvas/panel | 6.80 / 5.94:1 | 4.5:1 |
| Status good/warn/bad on white and dark panel | 5.54–8.39:1 | 4.5:1 |
| Muted/faint on glass composites (light & dark) | 4.88–7.84:1 | 4.5:1 |

## Findings and fixes

| Severity | Location | Before | After | Why |
|---|---|---|---|---|
| HIGH | `styles.css` `--faint` on `--raised` | `#716e66` on `#eeeee9` = 4.37:1 (fail) | `#65625a` on `#eeeee9` = 5.23:1 | Small label text failed AA on raised surfaces. Fixed by lightness only, hue held. |
| MEDIUM | `index.html` sidebar AI button + Export | Two filled red primaries in one view | AI button is accent-outline (`.ai-cta`); Export stays the one filled primary | One filled action per view; peers stay neutral. |
| MEDIUM | `landing.html` header CTA + hero CTA | Two filled primaries in the first viewport | Header CTA demoted to ghost; hero keeps the fill | Same rule on the landing. |
| MEDIUM | `styles.css`, `landing.html` `--brand` | Duplicate of `--accent-solid` under a second name | Token removed; brand mark uses `--accent-solid` | One word per concept (`accent`, never `brand`/`primary` interchangeably). |
| MEDIUM | `styles.css` `@media (prefers-contrast: more)` | Light overrides only; dark theme kept default-strength lines | Dark appearance gets its own strengthened values | Each appearance needs its own increased-contrast values. |
| MEDIUM | `--bad` hue vs accent hue | Both 357° (HSL proxy): error red is the brand red | Kept hue; distinct treatment added — `Error:` prefix on gate errors, text labels on audit stamps | A status hue within 15° of accent needs a distinct treatment; meaning is never carried by color alone here. |
| LOW | Component gradient literals (`#ff8a80`, `#d90412`, `#9c050c`, `#ffffff`) | Hex literals in components where tokens exist | Role tokens `--accent-shine`, `--accent-hover-hi`, `--accent-hover-lo`, `--accent-ink` | Literals bypass the theming seam; dark theme could not repoint them. |
| LOW | `landing.html` diagram SVG fills | Presentation attributes duplicate token hex values | Left as-is, values match tokens today | SVG `fill=""` attributes cannot consume `var()`; documented, revisit if token values change. |

Verdict after fixes: **Approve** — no HIGH remains among inspected pairs.
Not verified: APCA Lc scores; rendered contrast of text over live
`backdrop-filter` glass above scrolling content (composites computed
against the canvas token instead); the diagram SVG pairs at 12px
sub-labels (`#54524c` on `#f4f2ed`/`#ffffff` — computed 6.90:1 muted on
raised and 7.81:1 on white by the same token values).
