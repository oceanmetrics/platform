import { describe, expect, it } from 'vitest'
import {
  LEGACY_SANCTUARIES_COLL, LEGACY_SANCTUARIES_PREFIX, SANCTUARIES_COLL, SANCTUARIES_PREFIX,
  canonicalColl, canonicalPlaceId, earlierPlaceIds, sameColl, samePlaceId,
} from '../src/alias'

// the 18 codes of the legacy collection `places` (NMS:<CODE>) and of `noaa_sanctuaries` (ONMS:<CODE>): the same list
const CODES = ['CBNMS', 'CHNMS', 'CINMS', 'FGBNMS', 'FKNMS', 'GFNMS', 'GRNMS', 'HIHWNMS', 'LONMS', 'MBNMS', 'MBPR', 'MNMS', 'NMSAS', 'OCNMS',
  'PMNM', 'SBNMS', 'TBNMS', 'WSCNMS']

describe('the one sanctuary collection', () => {
  it('is noaa_sanctuaries with ONMS: ids; the legacy one is places with NMS: ids', () => {
    expect([SANCTUARIES_COLL, SANCTUARIES_PREFIX, LEGACY_SANCTUARIES_COLL, LEGACY_SANCTUARIES_PREFIX]).toEqual(['noaa_sanctuaries', 'ONMS:', 'places', 'NMS:'])
  })
})

describe('canonicalPlaceId', () => {
  it('NMS:<CODE> becomes ONMS:<CODE>, for each of the 18 codes', () => {
    expect(canonicalPlaceId('NMS:FKNMS')).toBe('ONMS:FKNMS')
    expect(CODES.map((c) => canonicalPlaceId(`NMS:${c}`))).toEqual(CODES.map((c) => `ONMS:${c}`))
  })
  it('only the prefix is rewritten: a code that holds NMS, or a colon, keeps the rest', () => {
    expect(canonicalPlaceId('NMS:NMSAS')).toBe('ONMS:NMSAS')
    expect(canonicalPlaceId('NMS:A:B')).toBe('ONMS:A:B')
  })
  it('a canonical id is unchanged, so the function is idempotent', () => {
    expect(canonicalPlaceId('ONMS:FKNMS')).toBe('ONMS:FKNMS')
    expect(canonicalPlaceId(canonicalPlaceId('NMS:FKNMS'))).toBe('ONMS:FKNMS')
  })
  it('every other id is unchanged: another authority, the long ONMS id, NMS inside an id, another case', () => {
    for (const id of ['MRGID:8371', 'ONMS:florida-keys-national-marine-sanctuary', 'NERRS:WEL', 'BOEM:OCS-P 0562', 'XNMS:FKNMS', 'MPA:NMS:FKNMS', 'nms:FKNMS',
      'NMS', 'NMSFKNMS', ''])
      expect(canonicalPlaceId(id), id).toBe(id)
  })
})

describe('canonicalColl', () => {
  it('places becomes noaa_sanctuaries; a canonical slug is unchanged', () => {
    expect(canonicalColl('places')).toBe('noaa_sanctuaries')
    expect(canonicalColl('noaa_sanctuaries')).toBe('noaa_sanctuaries')
  })
  it('every other slug is unchanged: another collection, a slug that only holds the word, another case', () => {
    for (const s of ['mr_eez', 'noaa_nerrs', 'fao_high_seas', 'places_old', 'my_places', 'Places', '']) expect(canonicalColl(s), s).toBe(s)
  })
})

describe('samePlaceId and sameColl', () => {
  it('an old and a new name are one; two different places or collections are not', () => {
    expect(samePlaceId('NMS:CINMS', 'ONMS:CINMS')).toBe(true)
    expect(samePlaceId('ONMS:CINMS', 'ONMS:CINMS')).toBe(true)
    expect(samePlaceId('NMS:CINMS', 'ONMS:FKNMS')).toBe(false)
    expect(samePlaceId('MRGID:1', 'MRGID:1')).toBe(true)
    expect(sameColl('places', 'noaa_sanctuaries')).toBe(true)
    expect(sameColl('places', 'mr_eez')).toBe(false)
  })
})

describe('the ids a place had before (places 0.9.0)', () => {
  it('a sanctuary had its legacy id; the inverse of canonicalPlaceId', () => {
    expect(earlierPlaceIds('ONMS:FKNMS')).toEqual(['NMS:FKNMS'])
    for (const c of CODES) expect(earlierPlaceIds(`ONMS:${c}`).map(canonicalPlaceId)).toEqual([`ONMS:${c}`])
  })
  it('a legacy id and any other id had none', () => {
    expect(earlierPlaceIds('NMS:FKNMS')).toEqual([])
    expect(earlierPlaceIds('MRGID:8371')).toEqual([])
    expect(earlierPlaceIds('onms:fknms')).toEqual([])
  })
})
