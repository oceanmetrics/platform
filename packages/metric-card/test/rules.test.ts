// the card's rules (rules.ts): one card per place and metric from the catalog's own card rules, the absences, the words
// around the card, the sparkline (lifted from the Dashboards viewer's spark.ts with its tests)
import { describe, expect, it } from 'vitest'
import { cardsFor, placeViewHref } from '@oceanmetrics/catalog/cards'
import { STATUS_WORDS } from '@oceanmetrics/status'
import { absenceOf, metricCardOf, parseSpark, placeIn, placeName, placeOf, schemeOf, sparkGeometry, sparkWords, throughWords, valueWords } from '../src/rules.js'
import { CATALOG, IDS, MANIFEST, cov } from './fixtures.js'

describe('schemeOf and placeOf', () => {
  it('the element\'s theme, else the page\'s, else auto', () => {
    expect([schemeOf('dark', 'light'), schemeOf(null, 'light'), schemeOf('sepia', null)]).toEqual(['dark', 'light', 'auto'])
  })
  it('a place id trimmed, and an old sanctuary id read as its new one', () => {
    expect([placeOf(' ONMS:FKNMS '), placeOf('NMS:FKNMS'), placeOf('MRGID:8456'), placeOf(null)]).toEqual(['ONMS:FKNMS', 'ONMS:FKNMS', 'MRGID:8456', ''])
  })
})

describe('placeIn', () => {
  const old = { manifest: MANIFEST, rows: [cov('NMS:A', IDS.SST)] }
  it('the new id when the catalog has it; an old one in a catalog keyed the old way; the new one when neither has rows', () => {
    expect(placeIn(CATALOG, 'NMS:FKNMS')).toBe('ONMS:FKNMS')
    expect(placeIn(old, 'NMS:A')).toBe('NMS:A')
    expect(placeIn(CATALOG, 'NMS:NOWHERE')).toBe('ONMS:NOWHERE')
    expect(placeIn(CATALOG, ' MRGID:1 ')).toBe('MRGID:1')
  })
})

describe('metricCardOf', () => {
  it('is the catalog\'s own card of the metric at the place (cardsFor), never words of its own', () => {
    const got = metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.SST)!
    const theirs = cardsFor(CATALOG.rows, MANIFEST, { placeId: 'ONMS:FKNMS' }).find((c) => c.id === IDS.SST)
    expect(got.card).toEqual(theirs)
    expect([got.card.value, got.card.unit, got.card.period, got.card.caption]).toEqual(['28.5', '°C', '2025', 'Above its own record · trend up'])
    expect(got.card.statusWord).toBe(STATUS_WORDS.above)
  })
  it('the row shown is the status grain\'s (catalog\'s pickRow): its sparkline and the place\'s name', () => {
    const got = metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.SST)!
    expect([got.row.time_grain, got.row.place_name]).toEqual(['year', 'Fixture Keys'])
  })
  it('the link back opens the place in Dashboards on this metric; another app with `appUrl`', () => {
    expect(metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.CHL)!.card.href).toBe(placeViewHref('ONMS:FKNMS', 'noaa_sanctuaries', IDS.CHL))
    expect(metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.CHL, { appUrl: 'https://example.org/dash/' })!.card.href).toBe('https://example.org/dash/#view=place&place=ONMS:FKNMS&coll=noaa_sanctuaries&ind=cmems:fx_chl:CHL:mean')
  })
  it('the citation names the place in its Values clause', () => {
    expect(metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.SST)!.card.citation).toContain(`${IDS.SST}, place ONMS:FKNMS, CC BY 4.0`)
  })
  it('a metric without a status rule shows no status, whatever the row holds', () => {
    const c = metricCardOf(CATALOG, 'ONMS:FKNMS', IDS.OBIS)!.card
    expect([c.status, c.glyph, c.caption]).toEqual([null, 'st-none', 'No status rule: shown as a value'])
  })
  it('null for a metric the manifest does not list, or a place without its value', () => {
    expect(metricCardOf(CATALOG, 'ONMS:FKNMS', 'nope:x')).toBeNull()
    expect(metricCardOf(CATALOG, 'ONMS:CINMS', IDS.SST)).toBeNull()
    expect(metricCardOf(CATALOG, 'ONMS:ELSEWHERE', IDS.SST)).toBeNull()
  })
})

describe('absenceOf', () => {
  it('no place or metric named', () => {
    expect(absenceOf(CATALOG, '', IDS.SST).kind).toBe('noplace')
    expect(absenceOf(CATALOG, 'ONMS:FKNMS', '').kind).toBe('noplace')
  })
  it('a metric the catalog does not list says so, with the manifest version, and links to the place', () => {
    expect(absenceOf(CATALOG, 'ONMS:FKNMS', 'nope:x')).toEqual({
      kind: 'nometric', text: 'The metrics catalog (manifest 2026.12.21) has no metric nope:x.',
      href: 'https://oceanmetrics.io/dashboards/#view=place&place=ONMS:FKNMS', linkText: 'This place in Dashboards',
    })
  })
  it('a place nobody computed: the catalog\'s own "not computed yet", with its links', () => {
    const a = absenceOf(CATALOG, 'ONMS:ELSEWHERE', IDS.SST)
    expect(a.kind).toBe('notcomputed')
    expect(a.text).toMatch(/^Not computed yet\. Nobody has computed metrics for this place/)
    expect([a.linkText, a.more?.[0].linkText]).toEqual(['ERDDAP Places', 'Dashboards'])
  })
  it('a place with metrics but no value of this one', () => {
    expect(absenceOf(CATALOG, 'ONMS:CINMS', IDS.SST)).toEqual({
      kind: 'nodata', text: 'Sea surface temperature: no value for this place in the metrics catalog.',
      href: 'https://oceanmetrics.io/dashboards/#view=place&place=ONMS:CINMS', linkText: 'Its other metrics in Dashboards',
    })
  })
})

describe('the words around the card', () => {
  it('valueWords: the value and its unit', () => {
    expect([valueWords({ value: '28.5', unit: '°C' }), valueWords({ value: 'No Stress 82%', unit: '' })]).toEqual(['28.5 °C', 'No Stress 82%'])
  })
  it('throughWords: "Data through" the catalog\'s period; "All years" for the whole record', () => {
    expect([throughWords({ grain: 'year', period: '2025' }), throughWords({ grain: 'month', period: '2025-07' }), throughWords({ grain: 'all', period: 'all years' }), throughWords({ grain: 'year', period: '' })])
      .toEqual(['Data through 2025', 'Data through 2025-07', 'All years', ''])
  })
  it('placeName: the row\'s name, else the id', () => {
    expect([placeName({ place_id: 'A:1', place_name: 'Alpha' }), placeName({ place_id: 'A:1' })]).toEqual(['Alpha', 'A:1'])
  })
  it('sparkWords: how many periods with a value and their span, in the status package\'s words', () => {
    expect(sparkWords(parseSpark('{"t0":"2022-01-01","g":"year","v":[27.1,null,27.9,28.46]}'), 'year')).toBe('Sparkline of 3 years with a value, 2022–2025.')
    expect(sparkWords([['2025-07-01', 1]], 'month')).toBe('Sparkline of 1 month with a value, 2025-07.')
    expect(sparkWords([], 'year')).toBe('')
  })
})

describe('parseSpark', () => {
  it('reads the coverage column: consecutive periods from t0 at the grain, null for a gap', () => {
    expect(parseSpark('{"t0":"2019-01-01","g":"year","v":[1.5,null,2]}')).toEqual([['2019-01-01', 1.5], ['2020-01-01', null], ['2021-01-01', 2]])
    expect(parseSpark('{"t0":"2020-11-01","g":"month","v":[1,2,3]}')).toEqual([['2020-11-01', 1], ['2020-12-01', 2], ['2021-01-01', 3]])
  })
  it('still reads the older [[period start, value], ...] form', () => {
    expect(parseSpark('[["2020-01-01",1.5],["2021-01-01",null]]')).toEqual([['2020-01-01', 1.5], ['2021-01-01', null]])
  })
  it('an object without a known grain or values is []', () => {
    expect(parseSpark('{"t0":"2020-01-01","g":"week","v":[1]}')).toEqual([])
    expect(parseSpark('{"t0":"2020-01-01","g":"year"}')).toEqual([])
  })
  it('gives [] for empty, malformed or foreign JSON, and drops malformed pairs', () => {
    expect(parseSpark('')).toEqual([])
    expect(parseSpark(null)).toEqual([])
    expect(parseSpark('{"a":1}')).toEqual([])
    expect(parseSpark('[not json')).toEqual([])
    expect(parseSpark('[["2020-01-01","x"],[1,2],["2021-01-01",3]]')).toEqual([['2021-01-01', 3]])
  })
})

describe('sparkGeometry', () => {
  it('an empty series has no geometry', () => {
    expect(sparkGeometry([])).toEqual({ d: '', last: null, n: 0 })
  })
  it('a single point is a dot in the middle with no line', () => {
    expect(sparkGeometry([['2020-01-01', 5]], 96, 24, 3)).toEqual({ d: '', last: { x: 48, y: 12 }, n: 1 })
  })
  it('two points run corner to corner inside the padding, high values up', () => {
    const g = sparkGeometry([['2020-01-01', 0], ['2021-01-01', 10]], 100, 20, 2)
    expect(g.d).toBe('M2 18L98 2')
    expect(g.last).toEqual({ x: 98, y: 2 })
  })
  it('a flat series runs along the middle', () => {
    expect(sparkGeometry([['2020-01-01', 7], ['2021-01-01', 7]], 100, 20, 2).d).toBe('M2 10L98 10')
  })
  it('a null breaks the line instead of bridging it', () => {
    const g = sparkGeometry([['2020-01-01', 0], ['2021-01-01', null], ['2022-01-01', 10], ['2023-01-01', 0]], 100, 20, 2)
    expect(g.d.startsWith('M2 18M')).toBe(true)
    expect(g.d.match(/M/g)?.length).toBe(2)
    expect(g.n).toBe(3)
  })
  it('periods are placed by date, so a gap in the record shows as a gap', () => {
    const g = sparkGeometry([['2000-01-01', 0], ['2001-01-01', 5], ['2020-01-01', 10]], 100, 20, 0)
    const xs = [...g.d.matchAll(/[ML]([\d.]+) /g)].map((m) => Number(m[1]))
    expect(xs[1]).toBeLessThan(10)
    expect(xs[2]).toBe(100)
  })
  it('the card\'s box by default: 120 x 32 with 3 px inside', () => {
    expect(sparkGeometry([['2020-01-01', 0], ['2021-01-01', 1]]).d).toBe('M3 29L117 3')
  })
})
