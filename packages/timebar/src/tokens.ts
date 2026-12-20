// the time bar's theme file: the only place in this package with colour values. each role is the bar's own property
// (`--om-timebar-<role>`, set on om-timebar by a host that wants another look), then the host's semantic tokens of the same
// role in order (the places page's app.css, the indicators themes, the site's tokens), then the Ocean Metrics brand v1
// value as a light-dark() pair, so a page with no tokens at all still reads right in both themes. light-dark() follows the
// bar's color-scheme, which the element sets from `theme`, <html data-theme> or the OS (as @oceanmetrics/nav does).

/** role → [the host's semantic tokens, tried in order; light value; dark value] */
export const TOKENS = {
  bg:       [['--bg-card', '--bg-surface'],     '#ffffff', '#103a45'],
  border:   [['--border'],                      '#d6ebef', '#234853'],
  edge:     [['--border-strong'],               '#c2e0e7', '#2c5764'],   // a control's outline
  text:     [['--text-body'],                   '#3c5b64', '#b7d0d6'],
  strong:   [['--text', '--text-strong'],       '#123a45', '#e6f4f7'],   // the date, the readouts
  muted:    [['--text-muted'],                  '#5c7880', '#8aa7ae'],   // captions, ticks (the brand's dark #83a0a7 reads 4.4:1 on the card: lifted to 4.8)
  brand:    [['--brand-text', '--link'],        '#0c7288', '#86d6e5'],   // a secondary button's words
  line:     [['--link'],                        '#0c7288', '#86d6e5'],   // the place mean, its band
  action:   [[],                                '#0c7288', '#0c7288'],   // a pressed button (Play, Latest, the window): teal, white words in both themes
  onAction: [[],                                '#ffffff', '#ffffff'],
  tint:     [['--bg-tint'],                     '#e6f5f8', '#12414d'],   // hover
  control:  [['--control-bg', '--bg-card'],     '#ffffff', '#12414d'],   // the Step select
  overlay:  [['--overlay-bg', '--bg-card'],     '#ffffff', '#164755'],   // the controls over the map stand off it
  sun:      [['--sun'],                         '#f5b528', '#f5b528'],   // the cursor's dot, the window's band, the slider: fixed in both themes
  focus:    [['--focus', '--focus-ring'],       '#1aa0bd', '#43b9d2'],
} as const satisfies Record<string, readonly [readonly string[], string, string]>

export type Role = keyof typeof TOKENS

/** the declaration of one role: `--_bg: var(--om-timebar-bg, var(--bg-card, var(--bg-surface, light-dark(#ffffff, #103a45))))` */
export function tokenDecl(role: Role): string {
  const [hosts, light, dark] = TOKENS[role]
  const tail = (hosts as readonly string[]).reduceRight((inner, t) => `var(${t}, ${inner})`, `light-dark(${light}, ${dark})`)
  return `--_${role}: var(--om-timebar-${role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}, ${tail});`
}

/** every role's declaration, for a :host rule */
export const TOKEN_CSS = (Object.keys(TOKENS) as Role[]).map(tokenDecl).join('')

/** the shadow of the controls over the map */
export const OVERLAY_SHADOW = 'var(--overlay-shadow, 0 0 0 1px var(--_edge), 0 2px 8px #0821293d)'
