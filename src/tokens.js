// Design tokens.
//
// This is the codified version of the DESIGN.md-first process used on
// every client build: palette, type pair, spacing and radius are
// decided once, as tokens, and every generated page consumes the
// tokens. A generated site never hard-codes a hex value or a font
// size outside the token layer.
//
// Fonts are system stacks on purpose: zero external requests, no FOIT,
// and a Content-Security-Policy that can say `font-src 'self'`.

export const PALETTES = {
  industrial: {
    label: 'Industrial Green & Gold',
    mode: 'dark',
    bg: '#0e1512',
    surface: '#16221b',
    surface2: '#1d2c23',
    ink: '#f2f5f0',
    muted: '#9db3a4',
    accent: '#d4a72c',
    accentInk: '#191204',
    accent2: '#3f7d5a',
    line: 'rgba(242, 245, 240, 0.14)',
    display: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
    body: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  editorial: {
    label: 'Warm Editorial',
    mode: 'light',
    bg: '#f7f3ec',
    surface: '#fffdf8',
    surface2: '#efe7d8',
    ink: '#221d18',
    muted: '#6f6455',
    accent: '#b2492b',
    accentInk: '#fff7f2',
    accent2: '#7a6a4f',
    line: 'rgba(34, 29, 24, 0.14)',
    display: 'Georgia, "Times New Roman", serif',
    body: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  ocean: {
    label: 'Deep Ocean',
    mode: 'dark',
    bg: '#08131d',
    surface: '#0e1e2e',
    surface2: '#14304a',
    ink: '#eef5fb',
    muted: '#93a9bd',
    accent: '#38b6a5',
    accentInk: '#04241f',
    accent2: '#3d7bc4',
    line: 'rgba(238, 245, 251, 0.14)',
    display: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    body: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  mono: {
    label: 'Mono Minimal',
    mode: 'light',
    bg: '#fcfcfc',
    surface: '#ffffff',
    surface2: '#f0f0ef',
    ink: '#121212',
    muted: '#656565',
    accent: '#121212',
    accentInk: '#ffffff',
    accent2: '#8a8a8a',
    line: 'rgba(18, 18, 18, 0.14)',
    display: '"SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
    body: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
};

/** Spacing, radius and container tokens shared by every palette. */
export const LAYOUT = {
  container: '1120px',
  radius: '14px',
  radiusSm: '8px',
  sectionPad: 'clamp(3.5rem, 8vw, 6rem)',
};

/** Render the :root custom properties for a palette. */
export function rootTokens(palette) {
  return `:root {
  --bg: ${palette.bg};
  --surface: ${palette.surface};
  --surface-2: ${palette.surface2};
  --ink: ${palette.ink};
  --muted: ${palette.muted};
  --accent: ${palette.accent};
  --accent-ink: ${palette.accentInk};
  --accent-2: ${palette.accent2};
  --line: ${palette.line};
  --font-display: ${palette.display};
  --font-body: ${palette.body};
  --container: ${LAYOUT.container};
  --radius: ${LAYOUT.radius};
  --radius-sm: ${LAYOUT.radiusSm};
  --section-pad: ${LAYOUT.sectionPad};
  color-scheme: ${palette.mode};
}`;
}
