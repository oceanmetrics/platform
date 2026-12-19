// moved from oceanmetrics/indicators src/report/spec.test.ts ("expanding the rules") with the rules, plus the URL keys
// and the row selection the alerts Worker filters change files by
import { describe, expect, it } from 'vitest'
import {
  canonicalColl, canonicalPlaceId, canonicalRule, canonicalRules, DEFAULT_RULES, expandIndicators, expandPlaces, matchesRules, matchIndicators,
  matchPlaces, rulesFromParams, rulesParams, sameRules, SANCTUARIES_COLL, SANCTUARIES_RULE, selectRows, seriesLeads,
} from './report.js'
import type { Rules } from './report.js'

const IND = [
  { id: 'erddap:sst:mean', series: 'sst', lead: true, category: { onms: 'water-quality', names: 'physical-chemical', eov: 'sea-surface-temperature' } },
  { id: 'erddap:oisst:mean', series: 'sst', lead: false, category: { onms: 'water-quality', names: 'physical-chemical', eov: 'sea-surface-temperature' } },
  { id: 'erddap:npp:mean', series: 'npp', lead: true, category: { onms: 'living-resources', names: 'biological', eov: 'phytoplankton' } },
  { id: 'obis:species', series: 'obis-all', lead: true, category: { onms: 'living-resources', names: 'biological' } },
  { id: 'obis:records', series: 'obis-all', lead: false, category: { onms: 'living-resources', names: 'biological' } },
  { id: 'sdg:x', series: 'sdg', lead: false, category: { onms: 'response' } },
]
const ids = (xs: { id: string }[]) => xs.map((x) => x.id)
const PLACES = [
  { id: 'NMS:CINMS', coll: 'places' }, { id: 'NMS:FKNMS', coll: 'places' }, { id: 'NMS:TBNMS', coll: 'places' },
  { id: 'MRGID:8456', coll: 'mr_eez' }, { id: 'MRGID:8371', coll: 'mr_eez' },
]
const kv = (s: string) => new Map(s.split('&').filter(Boolean).map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)] as [string, string] }))

describe('expanding the rules', () => {
  it('a series lead is the marked one, else its first member', () => {
    expect([...seriesLeads(IND)].map(([s, i]) => `${s}=${i.id}`)).toEqual(['sst=erddap:sst:mean', 'npp=erddap:npp:mean', 'obis-all=obis:species', 'sdg=sdg:x'])
  })
  it('* is every series lead; cat: is the leads tagged with the term in any vocabulary', () => {
    expect(ids(matchIndicators('*', IND))).toEqual(['erddap:sst:mean', 'erddap:npp:mean', 'obis:species', 'sdg:x'])
    expect(ids(matchIndicators('cat:living-resources', IND))).toEqual(['erddap:npp:mean', 'obis:species'])
    expect(ids(matchIndicators('cat:sea-surface-temperature', IND))).toEqual(['erddap:sst:mean'])
  })
  it('an indicator without tags is never picked by cat:', () => {
    expect(matchIndicators('cat:biological', [{ id: 'x:y', series: 'x', lead: true }])).toEqual([])
  })
  it('all is every indicator, leads or not; an exclude still takes from it', () => {
    expect(ids(matchIndicators('all', IND))).toEqual(ids(IND))
    expect(ids(expandIndicators({ include: ['all'], exclude: ['series:obis-all:*', 'sdg:x'] }, IND))).toEqual(['erddap:sst:mean', 'erddap:oisst:mean', 'erddap:npp:mean'])
  })
  it('series: is its lead, series:…:* every member, an id itself, an unknown rule nothing', () => {
    expect(ids(matchIndicators('series:sst', IND))).toEqual(['erddap:sst:mean'])
    expect(ids(matchIndicators('series:sst:*', IND))).toEqual(['erddap:sst:mean', 'erddap:oisst:mean'])
    expect(ids(matchIndicators('erddap:oisst:mean', IND))).toEqual(['erddap:oisst:mean'])
    expect(matchIndicators('cat:nope', IND)).toEqual([])
  })
  it('include then exclude, in manifest order; an exclude may be a rule', () => {
    expect(ids(expandIndicators({ include: ['cat:living-resources', 'erddap:oisst:mean'], exclude: ['obis:species'] }, IND)))
      .toEqual(['erddap:oisst:mean', 'erddap:npp:mean'])
    expect(ids(expandIndicators({ include: ['*'], exclude: ['series:obis-all:*'] }, IND))).toEqual(['erddap:sst:mean', 'erddap:npp:mean', 'sdg:x'])
  })
  it('places: *, coll:, an id; then the excludes', () => {
    expect(ids(expandPlaces({ include: ['coll:places'], exclude: ['NMS:TBNMS'] }, PLACES))).toEqual(['NMS:CINMS', 'NMS:FKNMS'])
    expect(ids(expandPlaces({ include: ['NMS:CINMS', 'MRGID:8371'], exclude: [] }, PLACES))).toEqual(['NMS:CINMS', 'MRGID:8371'])
    expect(expandPlaces({ include: ['*'], exclude: ['coll:mr_eez'] }, PLACES)).toHaveLength(3)
  })
  it('coll:<slug> matches a place by its group (home collection) or by a values collection that holds it', () => {
    const pl = [
      { id: 'NERRS:WEL', coll: 'noaa_nerrs', valuesColls: ['noaa_nerrs'] },
      { id: 'MRGID:8439', coll: 'mr_eez', valuesColls: ['mr_eez', 'computed'] },
      { id: 'MPAI:A', coll: 'mpa_inventory', valuesColls: ['computed'] },
      { id: 'MPAI:B', coll: 'mpa_inventory' },
    ]
    expect(ids(matchPlaces('coll:mpa_inventory', pl))).toEqual(['MPAI:A', 'MPAI:B'])    // by group
    expect(ids(matchPlaces('coll:computed', pl))).toEqual(['MRGID:8439', 'MPAI:A'])     // no place has the group: by values collection
    expect(ids(matchPlaces('coll:mr_eez', pl))).toEqual(['MRGID:8439'])
    expect(ids(matchPlaces('coll:nope', pl))).toEqual([])
    expect(ids(matchPlaces('MPAI:B', pl))).toEqual(['MPAI:B'])
  })
  it('0.7.0: coll:places is the sanctuaries by their group, no longer whatever the values collection places holds', () => {
    // the fixture of the rule above as it stood until 0.6.0, when `places` was only a values collection here
    const pl = [
      { id: 'NERRS:WEL', coll: 'noaa_nerrs', valuesColls: ['noaa_nerrs'] },
      { id: 'MRGID:8439', coll: 'mr_eez', valuesColls: ['mr_eez', 'places'] },
      { id: 'NMS:A', coll: 'noaa_sanctuaries', valuesColls: ['places'] },
      { id: 'NMS:B', coll: 'noaa_sanctuaries' },
    ]
    expect(ids(matchPlaces('coll:noaa_sanctuaries', pl))).toEqual(['NMS:A', 'NMS:B'])
    expect(ids(matchPlaces('coll:places', pl))).toEqual(['NMS:A', 'NMS:B'])              // was ['MRGID:8439', 'NMS:A']
    expect(ids(matchPlaces('NMS:B', pl))).toEqual(['NMS:B'])
  })
  it('coll:<slug> is strict when a place has the slug as its group: a place only read from that values collection is not in it', () => {
    const pl = [
      { id: 'NMS:A', coll: 'places', valuesColls: ['places'] },
      { id: 'MRGID:8439', coll: 'mr_eez', valuesColls: ['mr_eez', 'places'] },
    ]
    expect(ids(matchPlaces('coll:places', pl))).toEqual(['NMS:A'])
    expect(ids(expandPlaces(DEFAULT_RULES.places, pl))).toEqual(['NMS:A'])              // the new default against the old group
  })
  it('set:<id> is the places of the groups of the place set; an unknown set selects nothing', () => {
    const sets = [{ id: 'political', groups: ['mr_eez', 'fao_high_seas'] }]
    const pl = [{ id: 'MRGID:1', coll: 'mr_eez' }, { id: 'FAO:HS1', coll: 'fao_high_seas' }, { id: 'NMS:A', coll: 'places' }]
    expect(ids(matchPlaces('set:political', pl, sets))).toEqual(['MRGID:1', 'FAO:HS1'])
    expect(ids(expandPlaces({ include: ['set:political'], exclude: ['MRGID:1'] }, pl, sets))).toEqual(['FAO:HS1'])
    expect(matchPlaces('set:political', pl)).toEqual([])
    expect(matchPlaces('set:nope', pl, sets)).toEqual([])
  })
})

describe('the rules in a URL', () => {
  it('the default rules write no keys, and no keys read back the default', () => {
    expect(DEFAULT_RULES).toEqual({ places: { include: ['coll:noaa_sanctuaries'], exclude: [] }, indicators: { include: ['*'], exclude: [] } })
    expect(SANCTUARIES_RULE).toBe('coll:noaa_sanctuaries')
    expect(rulesParams(DEFAULT_RULES)).toEqual([])
    expect(rulesFromParams(new Map())).toEqual(DEFAULT_RULES)
  })
  it('writes pi px ii ix, only what differs, and round-trips', () => {
    const r: Rules = { places: { include: ['coll:mr_eez'], exclude: ['ONMS:TBNMS'] }, indicators: { include: ['cat:water-quality', 'series:obis-all:*'], exclude: ['obis:simpson'] } }
    expect(rulesParams(r)).toEqual([['pi', 'coll:mr_eez'], ['px', 'ONMS:TBNMS'], ['ii', 'cat:water-quality,series:obis-all:*'], ['ix', 'obis:simpson']])
    expect(rulesFromParams(new Map(rulesParams(r)))).toEqual(r)
    expect(rulesFromParams(kv('pi=ONMS:CINMS, ONMS:FKNMS,&ix='))).toEqual({ places: { include: ['ONMS:CINMS', 'ONMS:FKNMS'], exclude: [] }, indicators: DEFAULT_RULES.indicators })
  })
  it('a reader never shares the default arrays with the rules it returns', () => {
    const r = rulesFromParams(new Map())
    r.places.include.push('x')
    expect(DEFAULT_RULES.places.include).toEqual(['coll:noaa_sanctuaries'])
  })
  it('an old link that spells out the old default (pi=coll:places) reads as the default and writes no keys', () => {
    expect(rulesFromParams(kv('pi=coll:places'))).toEqual(DEFAULT_RULES)
    expect(rulesParams(rulesFromParams(kv('pi=coll:places')))).toEqual([])
    // rules that were never parsed (a stored spec, a preset) and still say coll:places are the default too
    expect(rulesParams({ places: { include: ['coll:places'], exclude: [] }, indicators: { include: ['*'], exclude: [] } })).toEqual([])
    // and a caller's own default in the old spelling is the same default
    expect(rulesParams(DEFAULT_RULES, { places: { include: ['coll:places'], exclude: [] }, indicators: { include: ['*'], exclude: [] } })).toEqual([])
  })
  it('old ids and slugs in pi and px are read, and written, in their canonical form; ii and ix are never rewritten', () => {
    expect(rulesFromParams(kv('pi=NMS:CINMS, NMS:FKNMS,&px=NMS:TBNMS&ii=series:sst&ix=NMS:x')))
      .toEqual({ places: { include: ['ONMS:CINMS', 'ONMS:FKNMS'], exclude: ['ONMS:TBNMS'] }, indicators: { include: ['series:sst'], exclude: ['NMS:x'] } })
    expect(rulesFromParams(kv('pi=coll:places,coll:mr_eez&px=set:political'))).toEqual({ places: { include: ['coll:noaa_sanctuaries', 'coll:mr_eez'], exclude: ['set:political'] }, indicators: DEFAULT_RULES.indicators })
    const old: Rules = { places: { include: ['coll:places', 'MRGID:8371'], exclude: ['NMS:TBNMS'] }, indicators: { include: ['*'], exclude: [] } }
    expect(rulesParams(old)).toEqual([['pi', 'coll:noaa_sanctuaries,MRGID:8371'], ['px', 'ONMS:TBNMS']])
    expect(old.places).toEqual({ include: ['coll:places', 'MRGID:8371'], exclude: ['NMS:TBNMS'] })                    // the input is not modified
  })
})

describe('the canonical form of a rule', () => {
  it('coll:places is coll:noaa_sanctuaries and a bare NMS: id an ONMS: id', () => {
    expect(canonicalRule('coll:places')).toBe('coll:noaa_sanctuaries')
    expect(canonicalRule('NMS:FKNMS')).toBe('ONMS:FKNMS')
  })
  it('every other rule is unchanged: canonical ones, other collections and ids, sets, * and the indicator rules', () => {
    for (const r of ['coll:noaa_sanctuaries', 'ONMS:FKNMS', 'coll:mr_eez', 'coll:places_old', 'MRGID:8371', 'ONMS:florida-keys-national-marine-sanctuary',
      'set:places', 'set:political', '*', 'all', 'cat:places', 'cat:water-quality', 'series:sst', 'series:obis-all:*', 'erddap:sst:mean', 'places', ''])
      expect(canonicalRule(r), r).toBe(r)
  })
  it('the alias itself is @oceanmetrics/places/alias, re-exported here', () => {
    expect([canonicalPlaceId('NMS:FKNMS'), canonicalPlaceId('MRGID:1'), canonicalColl('places'), canonicalColl('mr_eez'), SANCTUARIES_COLL])
      .toEqual(['ONMS:FKNMS', 'MRGID:1', 'noaa_sanctuaries', 'mr_eez', 'noaa_sanctuaries'])
  })
  it('canonicalRules rewrites the place rules alone, into a new object; sameRules compares two selections in that form', () => {
    const old: Rules = { places: { include: ['coll:places', 'NMS:CINMS'], exclude: ['NMS:TBNMS'] }, indicators: { include: ['series:sst'], exclude: ['obis:n'] } }
    const now: Rules = { places: { include: ['coll:noaa_sanctuaries', 'ONMS:CINMS'], exclude: ['ONMS:TBNMS'] }, indicators: { include: ['series:sst'], exclude: ['obis:n'] } }
    expect(canonicalRules(old)).toEqual(now)
    expect(old.places.include).toEqual(['coll:places', 'NMS:CINMS'])
    expect(canonicalRules(now)).toEqual(now)
    expect(sameRules(old, now)).toBe(true)
    expect(sameRules(old, { ...now, places: { include: ['coll:noaa_sanctuaries'], exclude: ['ONMS:TBNMS'] } })).toBe(false)
    expect(sameRules(old, { ...now, indicators: { include: ['*'], exclude: ['obis:n'] } })).toBe(false)
  })
})

// the 18 sanctuaries, as the legacy collection `places` named them and as `noaa_sanctuaries` names them
const CODES = ['CBNMS', 'CHNMS', 'CINMS', 'FGBNMS', 'FKNMS', 'GFNMS', 'GRNMS', 'HIHWNMS', 'LONMS', 'MBNMS', 'MBPR', 'MNMS', 'NMSAS', 'OCNMS',
  'PMNM', 'SBNMS', 'TBNMS', 'WSCNMS']
const EEZ = [{ id: 'MRGID:8456', coll: 'mr_eez' }, { id: 'MRGID:8371', coll: 'mr_eez' }]
const OLD = [...CODES.map((c) => ({ id: `NMS:${c}`, coll: 'places' })), ...EEZ]
const NEW = [...CODES.map((c) => ({ id: `ONMS:${c}`, coll: 'noaa_sanctuaries' })), ...EEZ]
const codes = (xs: { id: string }[]) => xs.map((x) => x.id.replace(/^O?NMS:/, ''))

describe('old and new names select the same places (the one sanctuary collection)', () => {
  const OLD_DEFAULT = { include: ['coll:places'], exclude: [] }
  it('an old rule against a catalog with only the new ids: coll:places and NMS:<CODE>', () => {
    expect(ids(matchPlaces('coll:places', NEW))).toEqual(CODES.map((c) => `ONMS:${c}`))
    expect(ids(matchPlaces('NMS:CINMS', NEW))).toEqual(['ONMS:CINMS'])
    expect(ids(expandPlaces({ include: ['coll:places'], exclude: ['NMS:TBNMS', 'NMS:PMNM'] }, NEW))).toEqual(CODES.filter((c) => c !== 'TBNMS' && c !== 'PMNM').map((c) => `ONMS:${c}`))
  })
  it('a new rule against a catalog that still holds only the old ids: the default, coll:noaa_sanctuaries and ONMS:<CODE>', () => {
    expect(ids(expandPlaces(DEFAULT_RULES.places, OLD))).toEqual(CODES.map((c) => `NMS:${c}`))
    expect(ids(matchPlaces('coll:noaa_sanctuaries', OLD))).toEqual(CODES.map((c) => `NMS:${c}`))
    expect(ids(matchPlaces('ONMS:CINMS', OLD))).toEqual(['NMS:CINMS'])
    expect(ids(expandPlaces({ include: ['coll:noaa_sanctuaries'], exclude: ['ONMS:TBNMS'] }, OLD))).not.toContain('NMS:TBNMS')
  })
  it('the same 18 places from every pairing of the old or new default with an old or new catalog', () => {
    for (const rules of [OLD_DEFAULT, DEFAULT_RULES.places]) for (const places of [OLD, NEW]) {
      const got = expandPlaces(rules, places)
      expect(codes(got), `${rules.include[0]} on ${places[0].coll}`).toEqual(CODES)
      expect(got.every((p) => places.includes(p))).toBe(true)                               // the catalog's own places, nothing rewritten
    }
  })
  it('a spec written with the old rules selects exactly what the same spec with the new rules selects', () => {
    const old = { include: ['coll:places', 'MRGID:8371'], exclude: ['NMS:FKNMS', 'NMS:MBPR'] }
    const now = { include: ['coll:noaa_sanctuaries', 'MRGID:8371'], exclude: ['ONMS:FKNMS', 'ONMS:MBPR'] }
    for (const places of [OLD, NEW]) expect(expandPlaces(old, places)).toEqual(expandPlaces(now, places))
    expect(expandPlaces(old, NEW)).toHaveLength(17)
  })
  it('an id that is not an alias matches itself alone: MRGID and the long ONMS id of the collection’s first version', () => {
    const pl = [...NEW, { id: 'ONMS:florida-keys-national-marine-sanctuary', coll: 'noaa_sanctuaries_v1' }]
    expect(ids(matchPlaces('MRGID:8371', pl))).toEqual(['MRGID:8371'])
    expect(ids(matchPlaces('ONMS:florida-keys-national-marine-sanctuary', pl))).toEqual(['ONMS:florida-keys-national-marine-sanctuary'])
    expect(ids(matchPlaces('NMS:florida-keys-national-marine-sanctuary', pl))).toEqual(['ONMS:florida-keys-national-marine-sanctuary'])   // the prefix alone
    expect(matchPlaces('NMS:NOPE', pl)).toEqual([])
  })
  it('where an old and a new copy of a place are both listed, both are selected', () => {
    const both = [{ id: 'NMS:CINMS', coll: 'places' }, { id: 'ONMS:CINMS', coll: 'noaa_sanctuaries' }, { id: 'MRGID:1', coll: 'mr_eez' }]
    for (const rule of ['coll:places', 'coll:noaa_sanctuaries', 'NMS:CINMS', 'ONMS:CINMS']) expect(ids(matchPlaces(rule, both)), rule).toEqual(['NMS:CINMS', 'ONMS:CINMS'])
  })
  it('a place set that names the old group holds the new places, and one that names the new group the old places', () => {
    const oldSet = [{ id: 'us', groups: ['places', 'mr_eez'] }]
    const newSet = [{ id: 'us', groups: ['noaa_sanctuaries', 'mr_eez'] }]
    for (const sets of [oldSet, newSet]) for (const places of [OLD, NEW]) expect(matchPlaces('set:us', places, sets)).toHaveLength(20)
  })
  it('the values-collection fallback reads old and new slugs alike', () => {
    const pl = [{ id: 'MPAI:FK', coll: 'mpa_inventory', valuesColls: ['places'] }, { id: 'MPAI:CI', coll: 'mpa_inventory', valuesColls: ['noaa_sanctuaries'] }, { id: 'MRGID:1', coll: 'mr_eez', valuesColls: ['mr_eez'] }]
    expect(ids(matchPlaces('coll:places', pl))).toEqual(['MPAI:FK', 'MPAI:CI'])
    expect(ids(matchPlaces('coll:noaa_sanctuaries', pl))).toEqual(['MPAI:FK', 'MPAI:CI'])
  })
})

describe('selecting rows (a watch over a change file)', () => {
  const rows = [
    { place_id: 'NMS:CINMS', coll: 'places', place_coll: 'places', indicator: 'erddap:sst:mean' },
    { place_id: 'NMS:CINMS', coll: 'places', place_coll: 'places', indicator: 'obis:records' },
    { place_id: 'NMS:FKNMS', coll: 'places', place_coll: 'places', indicator: 'obis:species' },
    { place_id: 'MRGID:8456', coll: 'mr_eez', place_coll: 'mr_eez', indicator: 'erddap:npp:mean' },
    { place_id: 'NMS:CINMS', coll: 'places', place_coll: 'places', indicator: 'unknown:x' },
  ]
  const ctx = { indicators: IND, sets: [{ id: 'political', groups: ['mr_eez'] }] }
  const pick = (r: Rules) => selectRows(r, rows, ctx).map((x) => `${x.place_id} ${x.indicator}`)
  it('a place watch: the leads of that place, an indicator outside the manifest never', () => {
    expect(pick({ places: { include: ['NMS:CINMS'], exclude: [] }, indicators: { include: ['*'], exclude: [] } })).toEqual(['NMS:CINMS erddap:sst:mean'])
    expect(pick({ places: { include: ['NMS:CINMS'], exclude: [] }, indicators: { include: ['all'], exclude: [] } })).toEqual(['NMS:CINMS erddap:sst:mean', 'NMS:CINMS obis:records'])
  })
  it('coll:places with a series:…:* rule and an ix exclusion', () => {
    expect(pick({ places: { include: ['coll:places'], exclude: [] }, indicators: { include: ['series:obis-all:*'], exclude: ['obis:species'] } }))
      .toEqual(['NMS:CINMS obis:records'])
  })
  it('a set: rule and a px exclusion', () => {
    expect(pick({ places: { include: ['set:political'], exclude: [] }, indicators: { include: ['all'], exclude: [] } })).toEqual(['MRGID:8456 erddap:npp:mean'])
    expect(pick({ places: { include: ['*'], exclude: ['coll:places'] }, indicators: { include: ['all'], exclude: [] } })).toEqual(['MRGID:8456 erddap:npp:mean'])
  })
  it('a row without place_coll is grouped by its values coll', () => {
    expect(matchesRules(DEFAULT_RULES, { place_id: 'NMS:A', coll: 'places', indicator: 'erddap:sst:mean' }, ctx)).toBe(true)
    expect(matchesRules(DEFAULT_RULES, { place_id: 'MRGID:1', coll: 'mr_eez', indicator: 'erddap:sst:mean' }, ctx)).toBe(false)
  })
})

describe('selecting rows: a watch stored before the one sanctuary collection, rows written after it', () => {
  // the same three changes, as a change file named them before (NMS:, places) and as it names them after (ONMS:, noaa_sanctuaries)
  const oldRows = [
    { place_id: 'NMS:CINMS', coll: 'places', place_coll: 'places', indicator: 'erddap:sst:mean' },
    { place_id: 'NMS:FKNMS', coll: 'places', place_coll: 'places', indicator: 'erddap:sst:mean' },
    { place_id: 'MRGID:8456', coll: 'mr_eez', place_coll: 'mr_eez', indicator: 'erddap:sst:mean' },
  ]
  const newRows = [
    { place_id: 'ONMS:CINMS', coll: 'noaa_sanctuaries', place_coll: 'noaa_sanctuaries', indicator: 'erddap:sst:mean' },
    { place_id: 'ONMS:FKNMS', coll: 'noaa_sanctuaries', place_coll: 'noaa_sanctuaries', indicator: 'erddap:sst:mean' },
    { place_id: 'MRGID:8456', coll: 'mr_eez', place_coll: 'mr_eez', indicator: 'erddap:sst:mean' },
  ]
  const ctx = { indicators: IND, sets: [{ id: 'sanct', groups: ['places'] }] }
  const watch = (...include: string[]): Rules => ({ places: { include, exclude: [] }, indicators: { include: ['*'], exclude: [] } })
  const picked = (r: Rules, rows: typeof oldRows) => selectRows(r, rows, ctx).map((x) => `${x.place_id} ${x.coll}`)

  it('an old rule against new rows: coll:places, NMS:CINMS, a set of the old group', () => {
    expect(picked(watch('coll:places'), newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries', 'ONMS:FKNMS noaa_sanctuaries'])
    expect(picked(watch('NMS:CINMS'), newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries'])
    expect(picked(watch('set:sanct'), newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries', 'ONMS:FKNMS noaa_sanctuaries'])
    expect(picked({ ...watch('coll:places'), places: { include: ['coll:places'], exclude: ['NMS:FKNMS'] } }, newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries'])
  })
  it('a new rule against new rows: the default, coll:noaa_sanctuaries, ONMS:CINMS', () => {
    expect(picked(DEFAULT_RULES, newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries', 'ONMS:FKNMS noaa_sanctuaries'])
    expect(picked(watch('coll:noaa_sanctuaries'), newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries', 'ONMS:FKNMS noaa_sanctuaries'])
    expect(picked(watch('ONMS:CINMS'), newRows)).toEqual(['ONMS:CINMS noaa_sanctuaries'])
  })
  it('an old rule against old rows: as before', () => {
    expect(picked(watch('coll:places'), oldRows)).toEqual(['NMS:CINMS places', 'NMS:FKNMS places'])
    expect(picked(watch('NMS:CINMS'), oldRows)).toEqual(['NMS:CINMS places'])
  })
  it('a new rule against old rows (the rollout window): the default, coll:noaa_sanctuaries, ONMS:CINMS', () => {
    expect(picked(DEFAULT_RULES, oldRows)).toEqual(['NMS:CINMS places', 'NMS:FKNMS places'])
    expect(picked(watch('coll:noaa_sanctuaries'), oldRows)).toEqual(['NMS:CINMS places', 'NMS:FKNMS places'])
    expect(picked(watch('ONMS:CINMS'), oldRows)).toEqual(['NMS:CINMS places'])
  })
  it('the rows come back as they are: the values file of a cell is the one its own coll names, never a canonical slug', () => {
    const got = selectRows(watch('coll:noaa_sanctuaries'), oldRows, ctx)
    expect(got).toEqual([oldRows[0], oldRows[1]])
    expect(got[0]).toBe(oldRows[0])
    expect(got.map((r) => r.coll)).toEqual(['places', 'places'])
  })
  it('a window of change files that spans the change: the old rows and the new rows of a watch, whichever way it is written', () => {
    const rows = [...oldRows, ...newRows]
    for (const r of [watch('NMS:CINMS'), watch('ONMS:CINMS')]) expect(picked(r, rows)).toEqual(['NMS:CINMS places', 'ONMS:CINMS noaa_sanctuaries'])
    for (const r of [watch('coll:places'), DEFAULT_RULES])
      expect(picked(r, rows)).toEqual(['NMS:CINMS places', 'NMS:FKNMS places', 'ONMS:CINMS noaa_sanctuaries', 'ONMS:FKNMS noaa_sanctuaries'])
  })
  it('a row without place_coll in the new values collection is the default’s too', () => {
    expect(matchesRules(DEFAULT_RULES, { place_id: 'ONMS:A', coll: 'noaa_sanctuaries', indicator: 'erddap:sst:mean' }, ctx)).toBe(true)
    expect(matchesRules(watch('coll:places'), { place_id: 'ONMS:A', coll: 'noaa_sanctuaries', indicator: 'erddap:sst:mean' }, ctx)).toBe(true)
  })
})
