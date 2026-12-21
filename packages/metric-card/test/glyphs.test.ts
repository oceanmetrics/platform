// src/glyphs.ts is generated from the published brand kit (the site checkout beside platform; skipped without it):
// never a hand-typed path, never stale
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { GLYPHS, SITE_DIR, SPRITE_FILE, glyphSource, symbolPath } from '../scripts/glyphs.mjs'
import { GLYPH } from '../src/glyphs.js'

const have = fs.existsSync(path.join(SITE_DIR, SPRITE_FILE))

describe('the glyphs', () => {
  it('the card has every status and trend glyph the catalog\'s cards name', () => {
    expect(Object.keys(GLYPH).sort()).toEqual(['st-above', 'st-below', 'st-none', 'st-within', 'tr-down', 'tr-flat', 'tr-up'])
  })
  it('the status glyphs differ in shape', () => {
    expect(new Set(['st-above', 'st-within', 'st-below', 'st-none'].map((k) => GLYPH[k as keyof typeof GLYPH])).size).toBe(4)
  })
})

describe.skipIf(!have)(`the glyphs are the brand kit's (${SITE_DIR})`, () => {
  it('src/glyphs.ts is what scripts/glyphs.mjs writes today (run `npm run glyphs -w packages/metric-card` when not)', () => {
    expect(fs.readFileSync(new URL('../src/glyphs.ts', import.meta.url), 'utf8')).toBe(glyphSource())
  })
  it('each glyph is the published symbol, byte for byte', () => {
    const sprite = fs.readFileSync(path.join(SITE_DIR, SPRITE_FILE), 'utf8')
    for (const id of GLYPHS) expect(GLYPH[id as keyof typeof GLYPH]).toBe(symbolPath(sprite, id))
  })
})
