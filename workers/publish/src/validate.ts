// validation with the vendored stac-sdm schemas (spec/, compiled at build time into src/generated/) plus the few
// structural rules of an Item the hosted door relies on. the verdict of a schema is ajv's, with the spec repo's own
// options, so it is the verdict of the spec's conformance manifest (test/conformance.test.ts asserts every one) ----
import { SCHEMAS } from './generated/spec.js'
import validators from './generated/validators.mjs'
import type { AjvError } from './generated/validators.mjs'
import type { ItemRef } from './paths.js'

/** one problem: where (a JSON Pointer into the document, '' for the root) and what */
export interface Finding { pointer: string; message: string; keyword: string }

const escape = (key: string) => String(key).replace(/~/g, '~0').replace(/\//g, '~1')
export const parentPointer = (pointer: string) => pointer.slice(0, Math.max(0, pointer.lastIndexOf('/')))

/** where an ajv error points: the key itself for a missing or an unknown key, else the instance (the spec's rule) */
export function errorPointer(e: AjvError): string {
  if (e.keyword === 'required') return `${e.instancePath}/${escape(String(e.params.missingProperty))}`
  if (e.keyword === 'additionalProperties') return `${e.instancePath}/${escape(String(e.params.additionalProperty))}`
  return e.instancePath
}

/** whether a list of findings holds one at `pointer`; a rule that forbids keys together (`not`) is reported on the object that holds them */
export const located = (findings: Finding[], pointer: string) =>
  findings.some((f) => f.pointer === pointer || (f.keyword === 'not' && f.pointer === parentPointer(pointer)))

/** what is wrong, in words a client can show as they are: an enum or const error names the values the schema allows
 * (ajv's own text stops at "one of the allowed values") */
export function errorMessage(e: AjvError): string {
  const params = e.params
  if (e.keyword === 'enum' && Array.isArray(params.allowedValues)) return `must be one of: ${params.allowedValues.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(', ')}`
  if (e.keyword === 'const' && 'allowedValue' in params) return `must be ${JSON.stringify(params.allowedValue)}`
  return e.message ?? e.keyword
}

const finding = (e: AjvError): Finding => ({ pointer: errorPointer(e), message: errorMessage(e), keyword: e.keyword })

function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>()
  return findings.filter((f) => { const k = `${f.pointer}\u0000${f.keyword}\u0000${f.message}`; if (seen.has(k)) return false; seen.add(k); return true })
}

/** the keys of the vendored schemas (the conformance manifest's): `sdm-1.1.0`, `sdm-1.0.0`, `diagnostics-1.1.0` */
export const schemaKeys = () => Object.keys(SCHEMAS)

/** identifier url -> schema key, for the extension schemas (what may appear in `stac_extensions`) */
export const IDENTIFIERS: Record<string, string> = Object.fromEntries(
  Object.entries(SCHEMAS).filter(([k]) => k.startsWith('sdm-')).map(([k, s]) => [s.id, k]))

/** the newest diagnostics schema vendored, or null */
export const DIAGNOSTICS_KEY: string | null = Object.keys(SCHEMAS).filter((k) => k.startsWith('diagnostics-')).sort().at(-1) ?? null

export interface Verdict {
  /** the schema's verdict (for a diagnostics bundle: the schema and the equal-length reader checks) */
  valid: boolean
  /** the schema alone */
  schemaValid: boolean
  /** every error of the whole schema, as the spec's checker sees them */
  all: Finding[]
  /** what the API reports: the errors of the branch the document belongs to (Item or Collection), without duplicates */
  findings: Finding[]
}

/** validate a document against one vendored schema */
export function validateWith(key: string, doc: unknown): Verdict {
  const entry = SCHEMAS[key]
  if (!entry) throw new Error(`unknown schema ${key}`)
  const full = validators[entry.fn]
  const schemaValid = full(doc)
  let all = schemaValid ? [] : (full.errors ?? []).map(finding)
  let findings = all
  if (!schemaValid && entry.branches.length) {
    // the branch whose `type` matches the document says what is wrong with it; the other only says it is not that type
    const perBranch = entry.branches.map((b) => { const v = validators[b]; return v(doc) ? [] : (v.errors ?? []).map(finding) })
    const mine = perBranch.filter((errs) => errs.length && !errs.some((f) => f.pointer === '/type' && f.keyword === 'const'))
    if (mine.length === 1) findings = mine[0]
  }
  if (schemaValid && key.startsWith('diagnostics-')) {
    all = lengthErrors(doc)
    findings = all
  }
  return { valid: all.length === 0, schemaValid, all, findings: dedupe(findings) }
}

// the reader checks of a diagnostics bundle the schema cannot express: arrays of one curve have equal length
// (ported from the spec repo's scripts/check-diagnostics.js) ----

const PAIRED: Record<string, string[]> = {
  response_curve: ['x', 'y', 'lower', 'upper', 'density'],
  roc: ['fpr', 'tpr', 'thresholds'],
  precision_recall: ['recall', 'precision', 'thresholds'],
  calibration: ['predicted', 'observed', 'n'],
}

function unequal(obj: unknown, keys: string[], where: string): Finding[] {
  if (obj === null || typeof obj !== 'object') return []
  const o = obj as Record<string, unknown>
  const first = o[keys[0]]
  if (!Array.isArray(first)) return []
  return keys.slice(1)
    .filter((k) => Array.isArray(o[k]) && (o[k] as unknown[]).length !== first.length)
    .map((k) => ({ pointer: `${where}/${k}`, keyword: 'length', message: `length ${(o[k] as unknown[]).length}, expected ${first.length} (as ${keys[0]})` }))
}

export function lengthErrors(bundle: unknown): Finding[] {
  if (bundle === null || typeof bundle !== 'object') return []
  const b = bundle as Record<string, unknown>
  const out: Finding[] = []
  const curves = Array.isArray(b.response_curves) ? b.response_curves : []
  curves.forEach((c, i) => out.push(...unequal(c, PAIRED.response_curve, `/response_curves/${i}`)))
  const ev = (b.evaluation ?? {}) as Record<string, unknown>
  for (const k of ['roc', 'precision_recall', 'calibration']) out.push(...unequal(ev[k], PAIRED[k], `/evaluation/${k}`))
  return out
}

/** a diagnostics bundle (the JSON an asset with `sdm:diagnostic: "bundle"` points at) */
export function validateDiagnostics(doc: unknown): Verdict {
  if (!DIAGNOSTICS_KEY) return { valid: true, schemaValid: true, all: [], findings: [] }
  return validateWith(DIAGNOSTICS_KEY, doc)
}

// the Item as the hosted door needs it ----

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const isNumbers = (v: unknown, n: number[]) => Array.isArray(v) && n.includes(v.length) && v.every((x) => typeof x === 'number' && Number.isFinite(x))
const RFC3339 = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/
const f = (pointer: string, message: string, keyword = 'publish'): Finding => ({ pointer, message, keyword })

/**
 * every problem of an uploaded Item for the path it was sent to: the STAC structure the catalog relies on (the full
 * STAC core schema is the client's to run), id = path, and the stac-sdm schema of each identifier it names.
 */
export function checkItem(item: unknown, ref: ItemRef): Finding[] {
  if (!isObject(item)) return [f('', 'the item part must be a JSON object')]
  const out: Finding[] = []
  if (item.type !== 'Feature') out.push(f('/type', 'must be "Feature"', 'const'))
  if (typeof item.stac_version !== 'string' || !/^1\.[01]\.\d+$/.test(item.stac_version)) out.push(f('/stac_version', 'must be a STAC 1.0 or 1.1 version, e.g. "1.1.0"'))
  if (item.id !== ref.item) out.push(f('/id', `must equal the item of the path (${ref.item})`))
  if (item.collection !== undefined && item.collection !== ref.collection) out.push(f('/collection', `must equal the collection of the path (${ref.collection}) or be absent`))
  if (item.geometry === undefined || (item.geometry !== null && !isObject(item.geometry))) out.push(f('/geometry', 'must be a GeoJSON geometry or null'))
  if (item.bbox !== undefined ? !isNumbers(item.bbox, [4, 6]) : isObject(item.geometry)) out.push(f('/bbox', 'must have 4 or 6 numbers (required when the item has a geometry)'))
  if (item.links !== undefined && !(Array.isArray(item.links) && item.links.every((l) => isObject(l) && typeof l.rel === 'string' && typeof l.href === 'string')))
    out.push(f('/links', 'must be an array of links, each with rel and href'))
  const props = item.properties
  if (!isObject(props)) out.push(f('/properties', 'must be an object'))
  else {
    const dt = props.datetime
    const ok = (v: unknown) => typeof v === 'string' && RFC3339.test(v)
    if (dt === undefined || (dt !== null && !ok(dt))) out.push(f('/properties/datetime', 'must be an RFC 3339 date-time, or null with start_datetime and end_datetime'))
    if (dt === null && !(ok(props.start_datetime) && ok(props.end_datetime))) out.push(f('/properties/start_datetime', 'start_datetime and end_datetime are required when datetime is null'))
  }
  const assets = item.assets
  if (!isObject(assets) || !Object.keys(assets).length) out.push(f('/assets', 'must hold at least one asset'))
  else for (const [k, a] of Object.entries(assets)) {
    if (!isObject(a) || typeof a.href !== 'string' || !a.href) out.push(f(`/assets/${escape(k)}/href`, 'every asset needs an href'))
  }
  const ext = Array.isArray(item.stac_extensions) ? item.stac_extensions.filter((e): e is string => typeof e === 'string') : []
  const known = [...new Set(ext.filter((e) => e in IDENTIFIERS))]
  if (!known.length) out.push(f('/stac_extensions', `must name a stac-sdm identifier: ${Object.keys(IDENTIFIERS).join(' or ')}`, 'contains'))
  for (const id of known) out.push(...validateWith(IDENTIFIERS[id], item).findings)
  return dedupeFindings(out)
}

export const dedupeFindings = dedupe

/** a finding as one line, the pointer first: what `errors[]` of a 422 holds */
export const findingLine = (x: Finding) => `${x.pointer || '(root)'}: ${x.message}`
