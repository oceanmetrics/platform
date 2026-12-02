// every verdict of the vendored conformance manifest (spec/conformance/manifest.json), in the Workers runtime, with the
// validators the Worker itself uses (compiled at build time; workerd would refuse ajv compiling here)
import { describe, expect, it } from 'vitest'
import { SCHEMAS } from '../src/generated/spec'
import { IDENTIFIERS, located, validateWith } from '../src/validate'
import { DOCS, MANIFEST, ON_DISK } from './generated/fixtures.mjs'

describe('the vendored spec', () => {
  it('holds the 1.0.0 schema at least, and every schema the manifest names', () => {
    expect(Object.keys(SCHEMAS)).toContain('sdm-1.0.0')
    expect(Object.keys(SCHEMAS).sort()).toEqual(Object.keys(MANIFEST.schemas).sort())
    for (const [key, s] of Object.entries(MANIFEST.schemas)) expect(SCHEMAS[key].id, key).toBe(s.id)
  })

  it('accepts exactly the identifiers of the vendored extension schemas', () => {
    expect(IDENTIFIERS['https://marinesensitivity.github.io/stac-sdm/v1.0.0/schema.json']).toBe('sdm-1.0.0')
    const sdm = Object.entries(MANIFEST.schemas).filter(([k]) => k.startsWith('sdm-'))
    expect(Object.keys(IDENTIFIERS).sort()).toEqual(sdm.map(([, s]) => s.id).sort())
  })

  it('the manifest and the fixture folders list the same files', () => {
    expect(MANIFEST.fixtures.map((f) => f.path).sort()).toEqual(ON_DISK)
  })
})

describe('conformance: every verdict of the manifest', () => {
  for (const f of MANIFEST.fixtures) {
    it(`${f.path}: ${f.valid ? 'valid' : `invalid at "${f.error_pointer}"`} (${f.rule})`, () => {
      const v = validateWith(f.schema, DOCS[f.path])
      expect(v.valid, JSON.stringify(v.all)).toBe(f.valid)
      if ('schema_valid' in f) expect(v.schemaValid).toBe(f.schema_valid)
      if (f.valid) {
        expect(v.findings).toEqual([])
        return
      }
      expect(typeof f.error_pointer).toBe('string')
      // the spec's own rule on the whole schema's errors, and the same on what the API reports (the document's branch only)
      expect(located(v.all, f.error_pointer!), `all: ${JSON.stringify(v.all.map((x) => x.pointer))}`).toBe(true)
      expect(located(v.findings, f.error_pointer!), `reported: ${JSON.stringify(v.findings)}`).toBe(true)
    })
  }

  it('the manifest is not empty when the spec has a conformance folder', () => {
    expect(MANIFEST.fixtures.length).toBeGreaterThan(0)
  })
})
