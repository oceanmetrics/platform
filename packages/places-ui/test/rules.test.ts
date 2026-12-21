// the picker's rules (rules.ts): one test per rule, small synthetic fixtures. the table, selection, chooser and hit-word
// tests came from the Atlas (tests/placePicker/*.test.ts, tests/places/hitWords.test.ts at 4d0ac057) with their rules.
import { describe, expect, it } from 'vitest'
import { groupHits } from '@oceanmetrics/places'
import {
  DEFAULT_KINDS, DEFAULT_MAX, DRAWN_LABEL, MIN_ROW_SPAN, NO_AUTHORITY_LABEL, PICK_PAGE_SIZE, THEMES, areaWords, authorityGroups, authorityLabel, bulkWords,
  canChoose, capWords, chooserOrder, chosenWords, collectionOf, cssColor, entryWords, filterChooser, filterPickRows, fold, foldHits, foundWords,
  hitWords, idsAttr, kindOf, matchWords, notFitWords, offeredCollections, offersHit, overFetch, pageHolding, pageOf, pageWords, parseIds, parseKinds,
  parseMax, parseSlugs, pickRowsOf, placeTypeWords, preferFor, rowBounds, schemeOf, setMany, sortPickRows, stepIn, themeGroups, themeOf,
  searchTotal, toggleId, unionBounds,
  WHOLE_PREFIX, byCollection, canonicalEntry, chooseWhole, drawnSet, expandWhole, selectionWords, splitWords, wholeEntry, wholeSlug, wholeWords,
  withFallback,
} from '../src/rules.js'
import type { PickRow, PickerCollection, PickerGroup } from '../src/rules.js'
import { layer, row } from './fixtures.js'

const prow = (id: string, name: string, over: Partial<PickRow> = {}): PickRow => ({ id, name, areaKm2: null, bbox: null, ...over })
const ROWS = [
  prow('ONMS:FKNMS', 'Florida Keys National Marine Sanctuary'),
  prow('ONMS:CINMS', 'Channel Islands National Marine Sanctuary'),
  prow('ONMS:NMSAS', 'American Samoa National Marine Sanctuary'),
  prow('ONMS:PMNM', 'Papahānaumokuākea National Marine Sanctuary'),
]
const coll = (slug: string, label: string, over: Partial<PickerCollection> = {}): PickerCollection => ({ ...collectionOf(layer(slug, { title: label })), ...over })

describe('the look', () => {
  it('schemeOf: the theme attribute, else the page\'s data-theme, else the OS', () => {
    expect(schemeOf('dark', 'light')).toBe('dark')
    expect(schemeOf(null, 'light')).toBe('light')
    expect(schemeOf('nonsense', null)).toBe('auto')
  })
  it('cssColor: a hex or rgb()/hsl() colour of numbers is written; an expression or a stray `;` is not', () => {
    expect(cssColor('#a85f00')).toBe('#a85f00')
    expect(cssColor(' rgba(10, 20, 30, 0.5) ')).toBe('rgba(10, 20, 30, 0.5)')
    expect(cssColor('red;position:fixed')).toBeNull()
    expect(cssColor(['get', 'colour'])).toBeNull()
    expect(cssColor(undefined)).toBeNull()
  })
})

describe('the collections on offer', () => {
  it('kindOf: polygons, lines and points, Multi* included; Mixed and unknown are areas', () => {
    expect(['MultiPolygon', 'Polygon', 'MultiLineString', 'Point', 'Mixed', null].map(kindOf)).toEqual(['polygon', 'polygon', 'line', 'point', 'polygon', 'polygon'])
  })
  it('parseKinds: the kinds named, once each; nothing known is the default (areas)', () => {
    expect(parseKinds('line point line')).toEqual(['line', 'point'])
    expect(parseKinds('polygon,LINE')).toEqual(['polygon', 'line'])
    expect(parseKinds('blobs')).toEqual([...DEFAULT_KINDS])
    expect(parseKinds(null)).toEqual(['polygon'])
  })
  it('themeOf: the place type\'s theme; an unknown or missing type is "other"', () => {
    expect(themeOf('protected_area')).toBe('protection')
    expect(themeOf('lease')).toBe('energy')
    expect(themeOf('eez')).toBe('boundaries')
    expect(themeOf('statistical_area')).toBe('regions')
    expect(themeOf('volcano')).toBe('other')
    expect(themeOf(null)).toBe('other')
  })
  it('regression: every place type of the gazetteer manifest of 2026-12-21 has a theme other than "other"', () => {
    const types = ['lease', 'planning_area', 'restricted_area', 'transect', 'station', 'disposal_site', 'high_seas_area', 'statistical_area', 'habitat',
      'undersea_feature', 'mpa', 'archipelagic_waters', 'contiguous_zone', 'ecs', 'eez', 'marine_region', 'ocean_sea', 'high_seas', 'internal_waters',
      'territorial_sea', 'world_heritage', 'military_area', 'aoa', 'managed_area', 'protected_area', 'navigation_measure', 'maritime_limit',
      'jurisdiction', 'infrastructure']
    expect(types.filter((t) => themeOf(t) === 'other')).toEqual([])
  })
  it('placeTypeWords: underscores as spaces', () => {
    expect(placeTypeWords('protected_area')).toBe('protected area')
    expect(placeTypeWords(null)).toBeNull()
  })
  it('collectionOf: a manifest row as the picker lists it, its colours from its own paint, its status in its label', () => {
    const c = collectionOf(layer('boem_wind', { title: 'Wind planning areas', status_label: 'rescinded 2025-07-30', n: 3325, place_type: 'planning_area', authority: 'BOEM',
      source_link: { href: 'https://boem.example/', title: 'BOEM' } }))
    expect(c).toEqual({
      slug: 'boem_wind', label: 'Wind planning areas (rescinded 2025-07-30)', n: 3325, kind: 'polygon', layerKind: 'vector', placeType: 'planning_area',
      theme: 'energy', note: 'planning area', authority: 'BOEM', sourceLink: { href: 'https://boem.example/', title: 'BOEM' },
      pmtiles: 'https://fx.test/boem_wind/places.pmtiles', sourceLayer: 'boem_wind', paint: { line: '#a85f00', fill: '#e08a1e' }, attribution: null,
    })
  })
  it('collectionOf: the credit for a map source is the manifest\'s attribution_html, else its plain attribution', () => {
    expect(collectionOf(layer('a', { attribution: 'BOEM.', attribution_html: '<a href="https://boem.example/">BOEM</a>.' })).attribution).toBe('<a href="https://boem.example/">BOEM</a>.')
    expect(collectionOf(layer('a', { attribution: 'BOEM.', attribution_html: '' })).attribution).toBe('BOEM.')
  })
  it('collectionOf: a host\'s own row (a fallback) with only what it knows', () => {
    const c = collectionOf({ slug: 'noaa_sanctuaries', title: 'Sanctuaries', geom_type: 'MultiPolygon', pmtiles: 'https://fx.test/s.pmtiles' })
    expect([c.label, c.n, c.kind, c.layerKind, c.pmtiles, c.sourceLayer, c.paint, c.attribution]).toEqual(['Sanctuaries', null, 'polygon', 'vector', 'https://fx.test/s.pmtiles', 'noaa_sanctuaries', null, null])
  })
  it('withFallback: the manifest as it is when it lists the fallback (an old slug read as new), else the fallback after it; alone when the manifest is not read', () => {
    const fb = { slug: 'noaa_sanctuaries', title: 'Built-in sanctuaries' }
    const m = [layer('mpa_inventory'), layer('places')]
    expect(withFallback(m, fb)!.map((l) => l.slug)).toEqual(['mpa_inventory', 'places'])
    expect(withFallback([layer('mpa_inventory')], fb)!.map((l) => l.slug)).toEqual(['mpa_inventory', 'noaa_sanctuaries'])
    expect(withFallback(null, fb)).toEqual([fb])
    expect(withFallback(null, null)).toBeNull()
  })
  it('drawnSet: slugs and ids as given and canonical, from a list or an attribute with commas', () => {
    expect([...drawnSet('places, NMS:FKNMS ,,BOEM:OCS-P 0562')]).toEqual(['places', 'noaa_sanctuaries', 'NMS:FKNMS', 'ONMS:FKNMS', 'BOEM:OCS-P 0562'])
    expect([...drawnSet(['mr_eez'])]).toEqual(['mr_eez'])
    expect(drawnSet(null).size).toBe(0)
    expect(DRAWN_LABEL).toBe('drawn')
  })
  it('collectionOf: a raster reference layer has no tiles of ours; a layer with no paint has no colours', () => {
    const c = collectionOf(layer('mr_eez', { kind: 'raster', pmtiles: null, source_layer: null, paint: {} }))
    expect([c.layerKind, c.pmtiles, c.sourceLayer, c.paint]).toEqual(['raster', null, null, null])
  })
  it('parseSlugs: commas or spaces, each once, the legacy slug read as the canonical one', () => {
    expect(parseSlugs('mpa_inventory, places noaa_sanctuaries')).toEqual(['mpa_inventory', 'noaa_sanctuaries'])
    expect(parseSlugs(null)).toEqual([])
  })
  it('offeredCollections: listed, of the kinds asked, the legacy sanctuaries never beside the canonical ones', () => {
    const layers = [layer('places'), layer('noaa_sanctuaries'), layer('lines', { geom_type: 'MultiLineString' }), layer('hidden', { access: 'unlisted' })]
    expect(offeredCollections(layers).map((c) => c.slug)).toEqual(['noaa_sanctuaries'])
    expect(offeredCollections(layers, { kinds: ['polygon', 'line'] }).map((c) => c.slug)).toEqual(['noaa_sanctuaries', 'lines'])
    // before the change the legacy collection is the sanctuaries
    expect(offeredCollections([layer('places')]).map((c) => c.slug)).toEqual(['places'])
  })
  it('offeredCollections: `only` restricts, an old slug naming the canonical collection', () => {
    const layers = [layer('noaa_sanctuaries'), layer('mpa_inventory')]
    expect(offeredCollections(layers, { only: ['places'] }).map((c) => c.slug)).toEqual(['noaa_sanctuaries'])
  })
})

describe('the chooser\'s groups', () => {
  const cs = [
    coll('wind', 'Wind leases', { theme: 'energy' }),
    coll('sanct', 'Sanctuaries', { theme: 'protection' }),
    coll('mpa', 'MPA Inventory', { theme: 'protection' }),
    coll('misc', 'Misc', { theme: 'other' }),
  ]
  it('themeGroups: themes in order, empty ones left out, by title inside each', () => {
    expect(THEMES[0]).toBe('protection')
    expect(themeGroups(cs).map((g) => [g.label, g.collections.map((c) => c.slug)])).toEqual([
      ['Protection', ['mpa', 'sanct']], ['Energy', ['wind']], ['Other', ['misc']],
    ])
  })
  it('themeGroups: no known place type at all is one group with no heading, by title; none is no group', () => {
    expect(themeGroups([coll('b', 'B', { theme: 'other' }), coll('a', 'A', { theme: 'other' })])).toEqual([{ label: '', collections: [coll('a', 'A', { theme: 'other' }), coll('b', 'B', { theme: 'other' })] }])
    expect(themeGroups([])).toEqual([])
  })
  const src = (title: string) => ({ href: 'https://x/', title })
  it('authorityLabel: the source title more than half the collections share, else the code', () => {
    expect(authorityLabel('BOEM', [{ sourceLink: src('BOEM') }, { sourceLink: src('BOEM') }, { sourceLink: src('Other') }])).toBe('BOEM')
    expect(authorityLabel('NMFS', [{ sourceLink: src('A') }, { sourceLink: src('B') }])).toBe('NMFS')
    expect(authorityLabel('X', [{ sourceLink: null }])).toBe('X')
  })
  it('authorityGroups: by heading, the collections without an authority last under "Other"; none at all is the themes', () => {
    const out = authorityGroups([
      coll('w', 'Wind', { authority: 'BOEM', sourceLink: src('Bureau of Ocean Energy Management (BOEM)') }),
      coll('e', 'EEZ', { authority: 'MRGID', sourceLink: src('Marine Regions (VLIZ)') }),
      coll('n', 'Nameless', { authority: null }),
      coll('o', 'OCS', { authority: 'BOEM', sourceLink: src('Bureau of Ocean Energy Management (BOEM)') }),
    ])
    expect(out.map((g) => [g.label, g.collections.map((c) => c.slug)])).toEqual([
      ['Bureau of Ocean Energy Management (BOEM)', ['o', 'w']], ['Marine Regions (VLIZ)', ['e']], [NO_AUTHORITY_LABEL, ['n']],
    ])
    expect(authorityGroups(cs)).toEqual(themeGroups(cs))
  })
})

describe('the chooser\'s search, keys and words', () => {
  const GROUPS: PickerGroup[] = [
    { label: 'Energy', collections: [coll('boem_wind_leases', 'BOEM offshore wind leases', { note: 'lease' }), coll('boem_ocs_planning', 'OCS planning areas', { note: 'planning area' })] },
    { label: 'Boundaries', collections: [coll('mr_eez', 'Exclusive Economic Zones', { note: 'eez' })] },
  ]
  it('fold: lower case, accents dropped', () => {
    expect(fold('Papahānaumokuākea')).toBe('papahanaumokuakea')
    expect(fold('ÉCRINS')).toBe('ecrins')
  })
  it('filterChooser: an empty box keeps everything, in order', () => {
    expect(chooserOrder(filterChooser(GROUPS, '  '))).toEqual(['boem_wind_leases', 'boem_ocs_planning', 'mr_eez'])
  })
  it('filterChooser: the title (accents ignored), the heading, the slug and the note match; every word must; empty groups go', () => {
    expect(chooserOrder(filterChooser(GROUPS, 'ÉCONOMIC'))).toEqual(['mr_eez'])
    expect(chooserOrder(filterChooser(GROUPS, 'energy'))).toHaveLength(2)
    expect(chooserOrder(filterChooser(GROUPS, 'mr_eez'))).toEqual(['mr_eez'])
    expect(chooserOrder(filterChooser(GROUPS, 'planning area'))).toEqual(['boem_ocs_planning'])
    expect(filterChooser(GROUPS, 'boem wind').map((g) => g.label)).toEqual(['Energy'])
    expect(filterChooser(GROUPS, 'nothing here')).toEqual([])
  })
  it('stepIn: the arrows move one and stop at the ends, Home and End jump, a lost entry moves to the first, other keys nothing', () => {
    const order = ['a', 'b', 'c']
    expect(stepIn(order, 'a', 'ArrowDown')).toBe('b')
    expect(stepIn(order, 'c', 'ArrowDown')).toBe('c')
    expect(stepIn(order, 'b', 'ArrowUp')).toBe('a')
    expect(stepIn(order, 'a', 'ArrowUp')).toBe('a')
    expect(stepIn(order, 'b', 'Home')).toBe('a')
    expect(stepIn(order, 'a', 'End')).toBe('c')
    expect(stepIn(order, 'gone', 'ArrowDown')).toBe('a')
    expect(stepIn(order, 'a', 'Enter')).toBeNull()
    expect(stepIn([], 'a', 'ArrowDown')).toBeNull()
  })
  it('entryWords: the number of places and the kind of place', () => {
    expect(entryWords({ n: 18, note: 'protected area' })).toBe('18 places · protected area')
    expect(entryWords({ n: 1, note: null })).toBe('1 place')
    expect(entryWords({ n: 13061, note: null })).toBe('13,061 places')
    expect(entryWords({ n: null, note: 'eez' })).toBe('eez')
  })
  it('matchWords: how many collections match', () => {
    expect(matchWords(41, 41)).toBe('41 collections')
    expect(matchWords(1, 1)).toBe('1 collection')
    expect(matchWords(3, 41)).toBe('3 of 41 collections match')
    expect(matchWords(0, 41)).toBe('No collection matches the search.')
  })
})

describe('the table', () => {
  it('sortPickRows: by name, case and accents ignored, the input untouched; a nameless place by its id, equal names by id', () => {
    expect(sortPickRows(ROWS).map((r) => r.id)).toEqual(['ONMS:NMSAS', 'ONMS:CINMS', 'ONMS:FKNMS', 'ONMS:PMNM'])
    expect(ROWS[0].id).toBe('ONMS:FKNMS')
    expect(sortPickRows([prow('B:2', 'Same'), prow('z:9', ''), prow('A:1', 'Same'), prow('a:0', '')]).map((r) => r.id)).toEqual(['a:0', 'A:1', 'B:2', 'z:9'])
  })
  it('pickRowsOf: one collection\'s rows of the kinds asked, once per id, sorted, legacy rows read as canonical', () => {
    const rows = [
      row('B:2', 'Bravo', 'c1', { area_km2: 5, bbox: [1, 1, 2, 2] }), row('A:1', 'Alpha', 'c1'), row('A:1', 'Alpha twice', 'c1'),
      row('P:1', 'A point', 'c1', { geom_type: 'Point' }), row('Z:1', 'Elsewhere', 'c2'), row('N:1', 'No type', 'c1', { geom_type: null }),
    ]
    expect(pickRowsOf(rows, 'c1')).toEqual([prow('A:1', 'Alpha', { areaKm2: 100, bbox: [-81, 24, -80, 25] }), prow('B:2', 'Bravo', { areaKm2: 5, bbox: [1, 1, 2, 2] }), prow('N:1', 'No type', { areaKm2: 100, bbox: [-81, 24, -80, 25] })])
    expect(pickRowsOf(rows, 'c1', ['point']).map((r) => r.id)).toEqual(['P:1', 'N:1'])
    expect(pickRowsOf([row('NMS:FKNMS', 'Florida Keys', 'places')], 'noaa_sanctuaries').map((r) => r.id)).toEqual(['ONMS:FKNMS'])
  })
  it('filterPickRows: every word in the name or id, accents ignored; "Chosen only" keeps those ids', () => {
    expect(filterPickRows(ROWS, 'keys florida').map((r) => r.id)).toEqual(['ONMS:FKNMS'])
    expect(filterPickRows(ROWS, 'islands onms:ci').map((r) => r.id)).toEqual(['ONMS:CINMS'])
    expect(filterPickRows(ROWS, 'papahanaumokuakea').map((r) => r.id)).toEqual(['ONMS:PMNM'])
    expect(filterPickRows(ROWS, '', new Set(['ONMS:FKNMS', 'ONMS:NMSAS'])).map((r) => r.id)).toEqual(['ONMS:FKNMS', 'ONMS:NMSAS'])
    expect(filterPickRows(ROWS, 'channel', new Set(['ONMS:FKNMS']))).toEqual([])
  })
  it('pageOf: 100 a page, the last holds the rest, a page out of range is clamped, an empty list is one empty page', () => {
    const many = Array.from({ length: 13_061 }, (_, i) => i)
    expect(PICK_PAGE_SIZE).toBe(100)
    expect(pageOf(many, 0)).toMatchObject({ page: 0, pages: 131, from: 1, to: 100, total: 13_061 })
    expect(pageOf(many, 130).rows).toHaveLength(61)
    expect(pageOf(many, 999).page).toBe(130)
    expect(pageOf(many, Number.NaN).page).toBe(0)
    expect(pageOf([], 4)).toEqual({ rows: [], page: 0, pages: 1, from: 0, to: 0, total: 0 })
  })
  it('pageHolding: the page of a row, -1 when the list does not hold it', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ id: `P:${i}` }))
    expect([pageHolding(rows, 'P:99'), pageHolding(rows, 'P:100'), pageHolding(rows, 'P:250')]).toEqual([0, 1, -1])
  })
  it('pageWords: the range of a paged list, the count of a short one, when nothing matches', () => {
    expect(pageWords(pageOf(Array.from({ length: 13_061 }), 1))).toBe('101 to 200 of 13,061')
    expect(pageWords(pageOf(Array.from({ length: 18 }), 0))).toBe('18 places')
    expect(pageWords(pageOf([1], 0))).toBe('1 place')
    expect(pageWords(pageOf([], 0))).toBe('No places match')
  })
  it('bulkWords: of every place without a filter, of the rows shown with one', () => {
    expect(bulkWords(18, 18)).toEqual({ all: 'Choose all', none: 'Choose none' })
    expect(bulkWords(1_204, 13_061)).toEqual({ all: 'Choose the 1,204 shown', none: 'Drop the 1,204 shown' })
  })
  it('areaWords: whole above 100, a tenth below, "< 0.1 km²" for a speck, "" without', () => {
    expect([11_764.4, 57.23, 0.004, 0.05, 0, null, -1].map(areaWords)).toEqual(['11,764 km²', '57.2 km²', '< 0.1 km²', '0.1 km²', '0 km²', '', ''])
  })
  it('unionBounds: the box of every bbox; null without one', () => {
    expect(unionBounds([{ bbox: [-121, 33, -119, 35] }, { bbox: [-83, 24, -80, 26] }, { bbox: null }])).toEqual([[-121, 24], [-80, 35]])
    expect(unionBounds([])).toBeNull()
  })
  it('unionBounds: places either side of the antimeridian framed together, east beyond 180; the plain frame when narrower', () => {
    expect(unionBounds([{ bbox: [177, 20, 199, 30] }, { bbox: [-160, 19, -155, 22] }])).toEqual([[177, 19], [205, 30]])
    expect(unionBounds([{ bbox: [-10, 40, -5, 45] }, { bbox: [5, 41, 10, 46] }])).toEqual([[-10, 40], [10, 46]])
  })
  it('unionBounds: a box round the globe is the whole world; regression: one place west of Greenwich stays in the plain frame', () => {
    expect(unionBounds([{ bbox: [-180, -89, 180, 89] }, { bbox: [10, 0, 20, 5] }])).toEqual([[-180, -85], [180, 85]])
    expect(unionBounds([{ bbox: [-80.001, 25, -80, 25.001] }])).toEqual([[-80.001, 25], [-80, 25.001]])
  })
  it('rowBounds: the row\'s own box, a point-sized place framed with its surroundings', () => {
    expect(rowBounds({ bbox: [-83, 24, -80, 26] })).toEqual([[-83, 24], [-80, 26]])
    const b = rowBounds({ bbox: [-80.001, 25, -80, 25.001] })!
    expect(b[1][0] - b[0][0]).toBeCloseTo(MIN_ROW_SPAN, 10)
    expect(rowBounds({ bbox: null })).toBeNull()
  })
})

describe('the selection', () => {
  it('parseMax: a whole number of at least 1, else 50', () => {
    expect(DEFAULT_MAX).toBe(50)
    expect([parseMax('20'), parseMax('0'), parseMax('2.5'), parseMax(null), parseMax('x')]).toEqual([20, 50, 50, 50, 50])
  })
  it('parseIds: comma-separated (an id may hold a space), trimmed, canonical, once each, in order', () => {
    expect(parseIds(' NMS:FKNMS , BOEM:OCS-P 0562,ONMS:FKNMS,,MRGID:8371')).toEqual(['ONMS:FKNMS', 'BOEM:OCS-P 0562', 'MRGID:8371'])
    expect(parseIds(null)).toEqual([])
    expect(parseIds('coll:places, coll:mr_eez,NMS:CINMS')).toEqual(['coll:noaa_sanctuaries', 'coll:mr_eez', 'ONMS:CINMS'])
  })
  it('idsAttr: the ids as the attribute writes them', () => {
    expect(idsAttr(['ONMS:FKNMS', 'BOEM:OCS-P 0562'])).toBe('ONMS:FKNMS,BOEM:OCS-P 0562')
  })
  it('toggleId: adds or drops, the input untouched', () => {
    const before = new Set(['A'])
    expect([...toggleId(before, 'B')]).toEqual(['A', 'B'])
    expect([...toggleId(before, 'A')]).toEqual([])
    expect([...before]).toEqual(['A'])
  })
  it('canChoose: a chosen place can always be dropped; another needs room under the cap', () => {
    const sel = new Set(['A', 'B'])
    expect([canChoose(sel, 'A', 2), canChoose(sel, 'C', 2), canChoose(sel, 'C', 3), canChoose(sel, 'C')]).toEqual([true, false, true, true])
  })
  it('setMany: chooses or drops each; with a cap, in order until full, the rest counted', () => {
    expect([...setMany(new Set(['A']), ['B', 'C'], true).next]).toEqual(['A', 'B', 'C'])
    expect([...setMany(new Set(['A', 'B', 'C']), ['A', 'C', 'Z'], false).next]).toEqual(['B'])
    expect(setMany(new Set(['A']), ['B', 'C', 'D'], true, 3)).toEqual({ next: new Set(['A', 'B', 'C']), notFit: 1 })
    // a place already chosen does not use room twice, nor count as left out
    expect(setMany(new Set(['A', 'B']), ['A', 'B', 'C'], true, 3)).toEqual({ next: new Set(['A', 'B', 'C']), notFit: 0 })
  })
  it('chosenWords: of a collection, or the count alone', () => {
    expect([chosenWords(3, 18), chosenWords(0, 18), chosenWords(18, 18), chosenWords(1, 1)]).toEqual(['3 of 18 places chosen', 'No place chosen of 18', 'All 18 places chosen', 'The 1 place chosen'])
    expect([chosenWords(0, null), chosenWords(1, null), chosenWords(2, null)]).toEqual(['No place chosen', '1 place chosen', '2 places chosen'])
  })
  it('capWords and notFitWords: the full list, and what Choose all left out', () => {
    expect(capWords(50)).toBe('The list holds at most 50 places.')
    expect(capWords(1)).toBe('The list holds at most 1 place.')
    expect(notFitWords(3, 50)).toBe('3 did not fit: the list holds at most 50 places.')
  })
})

describe('whole collections', () => {
  it('wholeEntry, wholeSlug, canonicalEntry: `coll:<slug>` (the catalog\'s rule form), an old slug read as new; a place id is no whole entry', () => {
    expect(WHOLE_PREFIX).toBe('coll:')
    expect(wholeEntry('places')).toBe('coll:noaa_sanctuaries')
    expect([wholeSlug('coll:mr_eez'), wholeSlug('coll:places'), wholeSlug('ONMS:FKNMS'), wholeSlug('coll:')]).toEqual(['mr_eez', 'noaa_sanctuaries', null, null])
    expect([canonicalEntry('coll:places'), canonicalEntry('NMS:FKNMS')]).toEqual(['coll:noaa_sanctuaries', 'ONMS:FKNMS'])
  })
  it('byCollection: a whole collection is `all`; places under their collection, \'\' when it is not known; in order', () => {
    const of: Record<string, string> = { 'ONMS:FKNMS': 'noaa_sanctuaries', 'MRGID:1': 'mr_eez' }
    expect(byCollection(['ONMS:FKNMS', 'coll:mr_eez', 'MRGID:1', 'X:1'], (id) => of[id] ?? null)).toEqual({
      noaa_sanctuaries: { all: false, ids: ['ONMS:FKNMS'] }, mr_eez: { all: true, ids: ['MRGID:1'] }, '': { all: false, ids: ['X:1'] },
    })
  })
  it('chooseWhole: the collection\'s places chosen one by one give way to its one entry at the end; the others stay', () => {
    expect(chooseWhole(['A:1', 'E:1', 'E:2'], 'eez', ['E:1', 'E:2', 'E:3'])).toEqual({ next: ['A:1', 'coll:eez'], notFit: 0 })
    expect(chooseWhole(['coll:eez'], 'eez', ['E:1'])).toEqual({ next: ['coll:eez'], notFit: 0 })
  })
  it('chooseWhole: one entry counts one against the cap; when it does not fit nothing changes and the places not chosen are counted', () => {
    expect(chooseWhole(['A:1', 'E:1'], 'eez', ['E:1', 'E:2', 'E:3'], 2)).toEqual({ next: ['A:1', 'coll:eez'], notFit: 0 })
    expect(chooseWhole(['A:1', 'A:2'], 'eez', ['E:1', 'E:2', 'E:3'], 2)).toEqual({ next: ['A:1', 'A:2'], notFit: 3 })
  })
  it('expandWhole: the entry gives way to its places but those dropped, in order; past the cap nothing changes', () => {
    expect(expandWhole(['A:1', 'coll:eez'], 'eez', ['E:1', 'E:2', 'E:3'], new Set(['E:2']))).toEqual({ next: ['A:1', 'E:1', 'E:3'], notFit: 0 })
    expect(expandWhole(['A:1', 'coll:eez'], 'eez', ['E:1', 'E:2', 'E:3'], new Set(['E:2']), 2)).toEqual({ next: ['A:1', 'coll:eez'], notFit: 1 })
  })
  it('wholeWords, selectionWords, splitWords', () => {
    expect([wholeWords('EEZ', 285), wholeWords('EEZ', null)]).toEqual(['All 285 of EEZ', 'All of EEZ'])
    expect([selectionWords(2, 0), selectionWords(0, 1), selectionWords(1, 2)]).toEqual(['2 places chosen', '1 whole collection chosen', '2 whole collections and 1 place chosen'])
    expect(splitWords(50)).toBe('The whole collection stays chosen: its places one by one would pass the 50 the list holds.')
  })
})

describe('the search', () => {
  const offered = new Set(['noaa_sanctuaries', 'mpa_inventory'])
  it('preferFor: the sanctuary collection first, then the collections on offer', () => {
    expect(preferFor(['mpa_inventory', 'noaa_sanctuaries'])).toEqual(['noaa_sanctuaries', 'mpa_inventory'])
  })
  it('overFetch: more rows than hits, for the copies that fold away', () => {
    expect(overFetch(8)).toBe(104)
  })
  it('foldHits: one hit per place, its offered copy shown, the others in `also`, the legacy twin left out', () => {
    const g = 'noaa_sanctuaries/ONMS:FKNMS'
    const rows = [
      row('MPAI:FK1', 'Florida Keys', 'mpa_inventory', { group_id: g }),
      row('NMS:FKNMS', 'Florida Keys National Marine Sanctuary', 'places', { group_id: g, place_type: 'sanctuary' }),
      row('ONMS:FKNMS', 'Florida Keys National Marine Sanctuary', 'noaa_sanctuaries', { group_id: g, place_type: 'sanctuary', area_km2: 11764 }),
      row('HAPC:1', 'Florida Keys HAPC', 'noaa_hapc', { group_id: g }),
    ]
    const grouped = groupHits(rows, (p) => { const i = preferFor([...offered]).indexOf(p.collection); return i < 0 ? 9 : i })
    const out = foldHits(grouped, { limit: 8, offered })
    expect(out).toEqual([{
      id: 'ONMS:FKNMS', name: 'Florida Keys National Marine Sanctuary', collection: 'noaa_sanctuaries', placeType: 'sanctuary', authority: 'ONMS',
      areaKm2: 11764, bbox: [-81, 24, -80, 25], also: [{ id: 'MPAI:FK1', collection: 'mpa_inventory' }, { id: 'HAPC:1', collection: 'noaa_hapc' }],
    }])
  })
  it('foldHits: a legacy row is read as its canonical row, and the same id is offered once', () => {
    const out = foldHits([row('NMS:CINMS', 'Channel Islands', 'places'), row('ONMS:CINMS', 'Channel Islands', 'noaa_sanctuaries')], { limit: 8, offered })
    expect(out.map((h) => [h.id, h.collection])).toEqual([['ONMS:CINMS', 'noaa_sanctuaries']])
  })
  it('foldHits: a hit whose copy is not offered, or not of the kinds asked, is left out; at most `limit`', () => {
    const rows = [row('X:1', 'Elsewhere', 'noaa_hapc'), row('P:1', 'A point', 'mpa_inventory', { geom_type: 'Point' }), row('A:1', 'One', 'mpa_inventory'), row('A:2', 'Two', 'mpa_inventory')]
    expect(foldHits(rows, { limit: 8, offered }).map((h) => h.id)).toEqual(['A:1', 'A:2'])
    expect(foldHits(rows, { limit: 8, offered, kinds: ['point'] }).map((h) => h.id)).toEqual(['P:1'])
    expect(foldHits(rows, { limit: 1, offered }).map((h) => h.id)).toEqual(['A:1'])
  })
  const hit = {
    collection: 'noaa_sanctuaries', placeType: 'sanctuary', areaKm2: 11764.4,
    also: [{ id: 'MPAINV:NMS4', collection: 'mpa_inventory' }, { id: 'PSGID:NMS4', collection: 'protectedseas' }, { id: 'NMFS:HAPC:20', collection: 'nmfs_efh_hapc' }, { id: 'NMFS:HAPC:181', collection: 'nmfs_efh_hapc' }],
  }
  const titles: Record<string, string> = { noaa_sanctuaries: 'NOAA National Marine Sanctuaries', mpa_inventory: 'MPA Inventory' }
  it('hitWords: the kind, the area, then the collection by its title, never its slug', () => {
    expect(hitWords(hit, (s) => titles[s]).meta).toBe('sanctuary · 11,764 km² · NOAA National Marine Sanctuaries')
  })
  it('hitWords: the other collections counted once each (two NMFS copies are one), titled, the slug with spaces until the manifest is read', () => {
    const w = hitWords(hit, (s) => titles[s])
    expect(w.also).toBe('Also in 3 other collections')
    expect(w.alsoTitles).toEqual(['MPA Inventory', 'protectedseas', 'nmfs efh hapc'])
    expect(hitWords({ ...hit, also: [hit.also[0]] }, (s) => titles[s]).also).toBe('Also in 1 other collection')
    expect(hitWords({ ...hit, also: [] }, (s) => titles[s]).also).toBeNull()
  })
  it('foundWords: places and collections found, or none', () => {
    expect([foundWords(4, 2), foundWords(1, 0), foundWords(0, 1), foundWords(0, 0)]).toEqual(['4 places · 2 collections', '1 place', '1 collection', 'No place or collection matches.'])
  })
  it('foundWords: "N of total" when the total is more than the places shown; a total no larger, or none, says the count alone', () => {
    expect([foundWords(8, 1, 250), foundWords(8, 0, 1340), foundWords(3, 0, 3), foundWords(1, 0, 1), foundWords(4, 2, null)])
      .toEqual(['8 of 250 places · 1 collection', '8 of 1,340 places', '3 places', '1 place', '4 places · 2 collections'])
    expect(foundWords(0, 0, 5)).toBe('No place or collection matches.')
  })
  it('searchTotal: the client\'s total when the hits fill the limit; fewer shown than the limit are all of them; no total from a client that does not count', () => {
    expect([searchTotal(8, 8, 250), searchTotal(3, 8, 4), searchTotal(8, 8, 7), searchTotal(8, 8, null), searchTotal(8, 8, undefined)]).toEqual([250, 3, 8, null, null])
  })
  it('offersHit: the copy shown is in an offered collection (the legacy sanctuary copy read as canonical) and of a kind asked; no geometry type passes', () => {
    const offered = new Set(['noaa_sanctuaries', 'boem_wind_leases'])
    expect([
      offersHit(row('ONMS:A', 'A', 'noaa_sanctuaries'), offered),
      offersHit(row('NMS:A', 'A', 'places'), offered),
      offersHit(row('X:1', 'X', 'mpa_inventory'), offered),
      offersHit(row('L:1', 'L', 'boem_wind_leases', { geom_type: 'LineString' }), offered),
      offersHit(row('L:1', 'L', 'boem_wind_leases', { geom_type: 'LineString' }), offered, ['line']),
      offersHit(row('N:1', 'N', 'boem_wind_leases', { geom_type: null }), offered),
    ]).toEqual([true, true, false, false, true, true])
  })
})
