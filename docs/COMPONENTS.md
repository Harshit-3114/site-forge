# Component sources — React Bits & 21st.dev

SiteForge is zero-dependency vanilla HTML/CSS/JS (static GitHub Pages,
no build step, no bundler). React components from either library
cannot be dropped in unchanged, so each entry below is either:

- **Ported** — the pattern reimplemented in vanilla CSS/JS (no source
  code copied; effects rebuilt from their documented behaviour), or
- **Catalogued** — researched and recorded here for a future port;
  not yet in the app.

## Liquid glass system (applied)

One token set in `styles.css` / `landing.html` `:root`:
`--glass-bg` (135° white gradient), `--glass-bg-soft`, `--glass-filter`
in `styles.css` (`blur(18px) saturate(1.7)` in the builder), `--glass-border`,
`--glass-shadow` (inset top highlight + soft tinted drop). Applied to:
topbar, sidebar, dialogs (+ blurred backdrop), assistant bubbles, chat
examples, starter chips, segmented tracks, stock cards, file tree, device
frame rim, inputs (inset variant), landing floating header, hero mock,
feature cards, security cards, diagram, CTA panel. Builder and landing
canvases carry soft ambient colour washes so the glass has something to
refract.

## React Bits (reactbits.dev) — 12 sourced

| Component | Source | Status |
|---|---|---|
| GlassSurface | https://reactbits.dev/components/glass-surface | Ported — glass token system above |
| GlassIcons | https://reactbits.dev/components/glass-icons | Ported — glass icon chips (`.btn-arrow`), glass buttons |
| SpecularButton | https://reactbits.dev/components/specular-button | Ported — primary buttons, specular gradient + edge light |
| SpotlightCard | https://reactbits.dev/components/spotlight-card | Ported — `[data-spotlight]` cursor light (builder + landing) |
| TiltedCard | https://reactbits.dev/components/tilted-card | Ported — hero mock pointer tilt, landing only |
| ClickSpark | https://reactbits.dev/animations/click-spark | Ported — pointer-down spark bursts on primaries |
| Magnet | https://reactbits.dev/animations/magnet | Ported — landing primary CTAs lean to cursor |
| PillNav | https://reactbits.dev/components/pill-nav | Ported (lite) — floating glass pill nav + hover magnification |
| Masonry | https://reactbits.dev/components/masonry | Ported — stock results as CSS columns |
| BorderGlow | https://reactbits.dev/components/border-glow | Ported — travelling conic beam on the hero mock border |
| ScrollReveal | https://reactbits.dev (category) | Ported — `.rise` fade-in observer (pre-existing) |
| ShinyText (text animations) | https://reactbits.dev/text-animations | Ported — shine sweep on headline accent words |
| Carousel | https://reactbits.dev/components/carousel | Catalogued — stock rail candidate |
| BlobCursor | https://reactbits.dev/animations/blob-cursor | Catalogued — custom cursor, conflicts with tool precision |
| Stack | https://reactbits.dev/components/stack | Catalogued — draggable card pile for templates |
| StaggeredMenu | https://reactbits.dev/components/staggered-menu | Catalogued — mobile nav candidate |
| Stepper | https://reactbits.dev/components/stepper | Catalogued — onboarding flow candidate |
| Folder | https://reactbits.dev/components/folder | Catalogued — export/project affordance candidate |
| GradualBlur | https://reactbits.dev/animations/gradual-blur | Catalogued — scroll-edge blur for panes |

## 21st.dev — 12 sourced

| Component | Source | Status |
|---|---|---|
| Spotlight Card (@jahed / EaseMize) | https://21st.dev/@jahed/components/spotlight-card | Ported — same `[data-spotlight]` system |
| Card Spotlight (@manuarora700) | https://21st.dev/@manuarora700/components/card-spotlight | Ported — radial reveal on cards |
| Liquid Glass Button (@designali-in) | https://21st.dev/@designali-in/components/liquid-glass-button | Ported — glass buttons + liquid primary |
| Liquid Metal Button (@johuniq) | https://21st.dev/@johuniq/components/liquid-metal-button | Ported (lite) — metallic specular gradient on primaries |
| Border Beam (@appica-dev) | https://21st.dev/@appica-dev/components/border-beam | Ported — conic beam travelling the mock border |
| Border Beam Button (@larsen66) | https://21st.dev/@larsen66/components/border-beam-button | Catalogued — beam reserved to the mock; button variant next |
| Glow Button (@unlumen, @waleedkibhen) | https://21st.dev/@unlumen/components/glow | Ported — pulsing glow shadow on landing primaries |
| Shiny Button (@designali-in) | https://21st.dev/@designali-in/components/shiny-button | Ported — shine sweep language shared with ShinyText |
| Glass Button (@jahed) | https://21st.dev/@jahed/components/glass-button | Ported — `.btn` glass treatment |
| Glassmorphism Folder Cards (@kedhareswer) | https://21st.dev/@kedhareswer/components/glass-folder-cards | Ported (lite) — glass example/feature cards |
| Tubelight Navbar (@ayushmxxn) | https://21st.dev/@ayushmxxn/components/tubelight-navbar | Ported (lite) — nav hover glow + magnification |
| Container Scroll Animation (@manuarora700) | https://21st.dev/@manuarora700/components/container-scroll-animation | Ported (lite) — mock parallax drift on scroll |
| Animated Beam (@dillionverma) | https://21st.dev/@dillionverma/components/animated-beam | Ported (lite) — marching-ants dash flow on diagram arrows |
| Tracing Beam (@manuarora700) | https://21st.dev/@manuarora700/components/tracing-beam | Catalogued — scroll progress beam for How-it-works |
| Liquid Glass Spotlight Navigation (@automateflows) | https://21st.dev/@automateflows/components/liquid-glass-spotlight-navigation | Catalogued — spotlight tracking inside the glass nav |
| Spotlight Button (@waleedkibhen) | https://21st.dev/@waleedkibhen/components/spotlight-button | Catalogued — nav-variant spotlight |

## Round 2 (10+ more from each)

### React Bits round 2

| Component | Source | Status |
|---|---|---|
| CircularText | https://reactbits.dev/text-animations/circular-text | Ported — rotating audit badge, landing hero |
| DecryptedText | https://reactbits.dev/text-animations/decrypted-text | Ported — section numbers scramble then resolve |
| BlurText | https://reactbits.dev/text-animations/blur-text | Ported — landing headings resolve word by word |
| Dock | https://reactbits.dev/components/dock | Ported — landing nav neighbour magnification (CSS) |
| ElasticSlider | https://reactbits.dev/components/elastic-slider | Ported (lite) — spring pop on segmented active state |
| Aurora | https://reactbits.dev/backgrounds/aurora | Ported — drifting aurora layer behind hero glass |
| GlowCursor | https://reactbits.dev/animations/glow-cursor | Removed — read as a pink stain over functional UI in the declutter sweep |
| CountUp | https://reactbits.dev/text-animations/count-up | Catalogued — audit score count-up candidate |
| CurvedLoop | https://reactbits.dev/text-animations/curved-loop | Catalogued — curved text path for gate panel |
| DepthText | https://reactbits.dev/text-animations/depth-text | Catalogued — needs variable font |
| GlitchText (text animations) | https://reactbits.dev/text-animations | Ported (lite) — RGB jitter on gate errors |
| PixelCard | https://reactbits.dev/components (pixel card family) | Ported (lite) — pixel dot reveal on stock cards |
| Antigravity | https://reactbits.dev/backgrounds/antigravity | Catalogued — cursor particle field, perf cost |
| DriftWall | https://reactbits.dev/components/drift-wall | Catalogued — gallery wall candidate |
| FlexCarousel | https://reactbits.dev/components/flex-carousel | Catalogued — liquid-glass edge carousel for stock |

### 21st.dev round 2 (Aceternity family via @manuarora700 et al.)

| Component | Source | Status |
|---|---|---|
| Sparkles | https://21st.dev/@manuarora700/components/sparkles | Ported — twinkling dots in the hero |
| Meteors | https://21st.dev/@manuarora700/components/meteors | Ported — falling beam streaks in the hero |
| Lamp | https://21st.dev/@manuarora700/components/lamp | Ported (lite) — warm lamp glow over the CTA panel |
| Canvas Reveal Effect | https://21st.dev/@manuarora700/components/canvas-reveal-effect | Ported (lite) — dot-grid reveal masked to cursor on security cards |
| Hover Border Gradient | https://21st.dev/@manuarora700/components/hover-border-gradient | Ported — rotating conic gradient border on the CTA |
| Aurora Background | https://21st.dev/@manuarora700/components/aurora-background | Ported — shared implementation with React Bits Aurora |
| Glowing Effect | https://21st.dev/@manuarora700/components/glowing-effect | Ported — spotlight edge glow on cards |
| Moving Border | https://21st.dev/@manuarora700/components/moving-border | Ported — travelling border beam on the hero mock |
| Text Generate Effect (Aceternity) | https://ui.aceternity.com/components/text-generate-effect | Ported — hero subcopy resolves word by word |
| Apple Spotlight / Command Palette | https://21st.dev/@samitkapoor/components/apple-spotlight | Ported — ⌘K command palette in the builder |
| Sonner Toasts (shadcn via 21st) | https://21st.dev/community/components | Ported — toast feedback for theme/export/copy |
| Animated Tooltip (Aceternity) | https://ui.aceternity.com/components/animated-tooltip | Ported (lite) — CSS tooltips on topbar actions |
| Wobble Card | https://ui.aceternity.com/components/wobble-card | Ported — stock-card pointer tilt (3D card family) |
| Squiggly Text / Underline | https://21st.dev/@manuarora700/components/squiggly-text | Catalogued — hand-drawn underline for highlights |
| Card Stack | https://21st.dev/@manuarora700/components/card-stack | Catalogued — auto-stacking template cards |
| Layout Grid | https://21st.dev/@manuarora700/components/layout-grid | Catalogued — expanding gallery grid for stock |
| Lens | https://21st.dev/@manuarora700/components/lens | Catalogued — magnifier for preview inspection |

## Notes

- All ports respect `prefers-reduced-motion` (effects gate off in JS and
  CSS) and the existing CSP (no inline event handlers, no external assets).
- Backdrop blur is progressive enhancement: unsupported browsers get the
  translucent gradient over the ambient canvas, still legible.
