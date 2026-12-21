// the card's theme file: the only place in this package with colour values. each role is the card's own property
// (`--om-metric-card-<role>`, set on om-metric-card by a site that wants another look), then the host's semantic tokens of
// the same role in order (the Ocean Metrics apps' and the site's), then the Ocean Metrics brand v1 value as a light-dark()
// pair, so a page with no tokens at all still reads right in both themes. light-dark() follows the card's color-scheme,
// which the element sets from `theme`, <html data-theme> or the OS (as @oceanmetrics/nav, timebar and places-ui do).
// the values are places-ui's; the contrast is tested the same way. the status glyphs take the text colour: a status is
// statistical, never better or worse, so it never gets a colour of its own.

/** role → [the host's semantic tokens, tried in order; light value; dark value] */
export const TOKENS = {
  bg:     [['--bg-card', '--surface-raised', '--bg-surface'], '#ffffff', '#103a45'],
  border: [['--border', '--divider'],                         '#d6ebef', '#234853'],
  text:   [['--text-body', '--text-primary'],                 '#3c5b64', '#b7d0d6'],
  strong: [['--text', '--text-strong'],                       '#123a45', '#e6f4f7'],   // the value, the title, the glyphs
  muted:  [['--text-muted', '--text-secondary'],              '#56727a', '#98b4ba'],   // the place, the date, the citation
  brand:  [['--brand-text', '--link'],                        '#0c7288', '#86d6e5'],   // the link back, the sparkline
  focus:  [['--focus', '--focus-ring'],                       '#1aa0bd', '#43b9d2'],
} as const satisfies Record<string, readonly [readonly string[], string, string]>

export type Role = keyof typeof TOKENS

/** `--_<role>: var(--om-metric-card-<role>, var(<host token>, ... light-dark(<light>, <dark>)))` */
export function tokenDecl(role: Role): string {
  const [hosts, light, dark] = TOKENS[role]
  const tail = (hosts as readonly string[]).reduceRight((inner, t) => `var(${t}, ${inner})`, `light-dark(${light}, ${dark})`)
  return `--_${role}: var(--om-metric-card-${role}, ${tail});`
}

/** every role's declaration, for the card's :host */
export const TOKEN_CSS = (Object.keys(TOKENS) as Role[]).map(tokenDecl).join('')
