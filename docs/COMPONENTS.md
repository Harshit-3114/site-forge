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

## Notes

- All ports respect `prefers-reduced-motion` (effects gate off in JS and
  CSS) and the existing CSP (no inline event handlers, no external assets).
- Backdrop blur is progressive enhancement: unsupported browsers get the
  translucent gradient over the ambient canvas, still legible.
