// the theme file (tokens.ts): the fallback chain, the contrast in both themes, and no colour outside it
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOKENS, tokenDecl } from '../src/index.js'
import type { Role } from '../src/index.js'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')

// WCAG 2 relative luminance and contrast ratio of two #rrggbb colours
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const sides = [[1, 'light'], [2, 'dark']] as const

describe('tokens', () => {
  it('a role falls back: the card\'s own property, the host\'s semantic tokens in order, the brand pair', () => {
    expect(tokenDecl('bg')).toBe('--_bg: var(--om-metric-card-bg, var(--bg-card, var(--surface-raised, var(--bg-surface, light-dark(#ffffff, #103a45)))));')
    expect(tokenDecl('brand')).toBe('--_brand: var(--om-metric-card-brand, var(--brand-text, var(--link, light-dark(#0c7288, #86d6e5))));')
  })
  it('every word on the card reads at 4.5:1 or more, in both themes (the citation and the date too)', () => {
    for (const [i, name] of sides) for (const r of ['text', 'strong', 'muted', 'brand'] as Role[]) expect(contrast(TOKENS[r][i], TOKENS.bg[i]), `${r}, ${name}`).toBeGreaterThanOrEqual(4.5)
  })
  it('the glyphs, the sparkline and the focus ring reach 3:1 against the card, in both themes (WCAG 1.4.11)', () => {
    for (const [i, name] of sides) for (const r of ['strong', 'brand', 'focus'] as Role[]) expect(contrast(TOKENS[r][i], TOKENS.bg[i]), `${r}, ${name}`).toBeGreaterThanOrEqual(3)
  })
  it('no colour value in the package source outside the theme file', () => {
    for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.ts') && f !== 'tokens.ts'))
      expect(/#[0-9a-f]{3,8}\b/i.test(fs.readFileSync(path.join(SRC, f), 'utf8').replace(/&#\$\{[^}]*\};|&#\d+;/g, '')), f).toBe(false)
  })
  it('a status never gets a colour of its own: the glyphs take the text colour (statistical, never better or worse)', () => {
    const style = fs.readFileSync(path.join(SRC, 'style.ts'), 'utf8')
    expect(style).toMatch(/\.status\{[^}]*color:var\(--_strong\)/)
    expect(style).toMatch(/\.status svg\{[^}]*fill:currentColor/)
    expect(style).not.toMatch(/st-(above|within|below)/)
  })
})
