// the picker's theme file: the only place in this package with colour values. each role is the picker's own property
// (`--om-place-picker-<role>`, set on om-place-picker by a host that wants another look), then the host's semantic tokens
// of the same role in order (the Atlas's, the places page's app.css, the Dashboards themes, the site's tokens), then the
// Ocean Metrics brand v1 value as a light-dark() pair, so a page with no tokens at all still reads right in both themes.
// light-dark() follows the picker's color-scheme, which the element sets from `theme`, <html data-theme> or the OS (as
// @oceanmetrics/nav and @oceanmetrics/timebar do). the values are timebar's but for `muted`, and the contrast is tested the same way, here also on
// the hovered row (`tint`), the search box (`control`) and the phone sheet (`overlay`).

/** role → [the host's semantic tokens, tried in order; light value; dark value] */
export const TOKENS = {
  bg:       [['--bg-card', '--surface-raised', '--bg-surface'], '#ffffff', '#103a45'],
  border:   [['--border', '--divider'],                  '#d6ebef', '#234853'],
  edge:     [['--border-strong', '--border-control'],    '#c2e0e7', '#2c5764'],   // a control's outline
  text:     [['--text-body', '--text-primary'],          '#3c5b64', '#b7d0d6'],
  strong:   [['--text', '--text-strong'],                '#123a45', '#e6f4f7'],   // names, headings
  muted:    [['--text-muted', '--text-secondary'],       '#56727a', '#98b4ba'],   // counts, ids, captions (timebar's pair lifted: they read 4.2 and 4.0 on a hovered row and the phone sheet)
  brand:    [['--brand-text', '--link'],                 '#0c7288', '#86d6e5'],   // a secondary button's words, a chosen mark
  action:   [[],                                         '#0c7288', '#0c7288'],   // a pressed button: teal, white words in both themes
  onAction: [[],                                         '#ffffff', '#ffffff'],
  tint:     [['--bg-tint', '--fill-control'],            '#e6f5f8', '#12414d'],   // hover, the row under the pointer
  control:  [['--control-bg', '--surface-sunken'],       '#ffffff', '#12414d'],   // the search box and the filter
  overlay:  [['--overlay-bg', '--surface-raised'],       '#ffffff', '#164755'],   // the full-height sheet on a phone
  focus:    [['--focus', '--focus-ring'],                '#1aa0bd', '#43b9d2'],
} as const satisfies Record<string, readonly [readonly string[], string, string]>

export type Role = keyof typeof TOKENS

/** the declaration of one role: `--_bg: var(--om-place-picker-bg, var(--bg-card, ... light-dark(#ffffff, #103a45)))` */
export function tokenDecl(role: Role): string {
  const [hosts, light, dark] = TOKENS[role]
  const tail = (hosts as readonly string[]).reduceRight((inner, t) => `var(${t}, ${inner})`, `light-dark(${light}, ${dark})`)
  return `--_${role}: var(--om-place-picker-${role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}, ${tail});`
}

/** every role's declaration, for a :host rule */
export const TOKEN_CSS = (Object.keys(TOKENS) as Role[]).map(tokenDecl).join('')

/** the shadow of the full-height sheet */
export const OVERLAY_SHADOW = 'var(--overlay-shadow, 0 0 0 1px var(--_edge), 0 2px 8px #0821293d)'

/**
 * the colours of the map binding (`@oceanmetrics/places-ui/map`), by scheme: MapLibre takes colour values, not custom
 * properties, so these are values. `line` and `fill` are a collection's colours when its published paint names none;
 * `chosen` is the brand's sun in both themes, `hover` the strong text colour of the scheme.
 */
export const MAP_COLORS = {
  light: { line: '#0c7288', fill: '#0c7288', chosen: '#f5b528', hover: '#123a45' },
  dark:  { line: '#86d6e5', fill: '#86d6e5', chosen: '#f5b528', hover: '#e6f4f7' },
} as const
