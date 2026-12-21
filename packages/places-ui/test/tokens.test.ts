// the theme file (tokens.ts): the fallback chain, the contrast in both themes, and no colour outside it
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAP_COLORS, TOKENS, tokenDecl } from '../src/index.js'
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
  it('a role falls back: the picker\'s own property, the host\'s semantic tokens in order, the brand pair', () => {
    expect(tokenDecl('bg')).toBe('--_bg: var(--om-place-picker-bg, var(--bg-card, var(--surface-raised, var(--bg-surface, light-dark(#ffffff, #103a45)))));')
    expect(tokenDecl('onAction')).toBe('--_onAction: var(--om-place-picker-on-action, light-dark(#ffffff, #ffffff));')
  })
  it('words read at 4.5:1 or more on the picker, on a control and on the phone sheet, in both themes', () => {
    for (const [i, name] of sides)
      for (const bg of ['bg', 'control', 'overlay', 'tint'] as Role[])
        for (const r of ['text', 'strong', 'muted', 'brand'] as Role[]) expect(contrast(TOKENS[r][i], TOKENS[bg][i]), `${r} on ${bg}, ${name}`).toBeGreaterThanOrEqual(4.5)
  })
  it('a pressed box\'s tick reads at 4.5:1 on it, in both themes', () => {
    for (const [i, name] of sides) expect(contrast(TOKENS.onAction[i], TOKENS.action[i]), name).toBeGreaterThanOrEqual(4.5)
  })
  it('the focus ring and a chosen row\'s mark reach 3:1 against the picker, in both themes (WCAG 1.4.11)', () => {
    for (const [i, name] of sides) for (const r of ['focus', 'brand'] as Role[]) expect(contrast(TOKENS[r][i], TOKENS.bg[i]), `${r}, ${name}`).toBeGreaterThanOrEqual(3)
  })
  it('the map\'s hover outline reaches 3:1 against the picker\'s own background of the scheme', () => {
    expect(contrast(MAP_COLORS.light.hover, TOKENS.bg[1])).toBeGreaterThanOrEqual(3)
    expect(contrast(MAP_COLORS.dark.hover, TOKENS.bg[2])).toBeGreaterThanOrEqual(3)
  })
  it('no colour value in the package source outside the theme file', () => {
    const hex = /#[0-9a-f]{3,8}\b/i
    for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.ts') && f !== 'tokens.ts'))
      expect(hex.test(fs.readFileSync(path.join(SRC, f), 'utf8').replace(/&#\d+;/g, '')), f).toBe(false)
  })
})
