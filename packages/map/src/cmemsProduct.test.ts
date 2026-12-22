import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addCmemsProduct, cmemsLayerOf, cmemsProductOf } from './cmemsChoices.js'
import {
  buildCmemsProduct, cmemsProductChoices, mapLayers, PRODUCT_ID, productInfo, productProblem, productRole, productStacUrl, productVariables, readCmemsProduct,
} from './cmemsProduct.js'

// a product read at run time, over a capabilities excerpt written by hand for these rules (fixtures/cmems-runtime/: the shape
// of Copernicus Marine's own, measured 2026-12-22: a monthly list of instants, a daily `start/end/P1D` range,
// `admp_sample_period`, the elevations; an older version, an interim twin, a climatology, a static field, an hourly layer)
const P = 'SYNTH_MULTIYEAR_PHY_999_001'
const MY = 'cmems_mod_syn_phy_my_4.2km_P1M-m'
const DAY = 'cmems_mod_syn_phy_my_4.2km_P1D-m'
const SYNTH_CAPS = readFileSync(new URL(`../fixtures/cmems-runtime/${P}.xml`, import.meta.url), 'utf8')
const SYNTH_STAC = JSON.parse(readFileSync(new URL('../fixtures/cmems-runtime/product.stac.json', import.meta.url), 'utf8'))

describe('the layers of a product a slot can draw', () => {
  it('monthly and daily datasets, the latest version of each; never a climatology, a static field or an hourly one', () => {
    expect(mapLayers(SYNTH_CAPS).map(l => `${l.dataset}/${l.variable}`)).toEqual([
      `${MY}_202311/thetao`, 'cmems_mod_syn_phy_myint_4.2km_P1M-m_202311/thetao', `${DAY}_202311/thetao`, `${DAY}_202311/bottomT`,
    ])
  })
  it('one variable a dataset and variable: monthly first, an interim dataset folded into its multi-year twin, the depths in metres down', () => {
    const vs = productVariables(P, SYNTH_CAPS)
    expect(vs.map(v => [v.dataset, v.variable, v.grain, v.level])).toEqual([
      [MY, 'thetao', 'month', 'surface'], [DAY, 'thetao', 'day', 'surface'], [DAY, 'bottomT', 'day', 'floor'],
    ])
    expect(vs[0]).toEqual({
      product: P, dataset: MY, variable: 'thetao', name: 'Temperature', standardName: 'sea_water_potential_temperature', units: 'degrees_C',
      level: 'surface', grain: 'month', depths: [1.0182366371154785, 10.536567687988281, 107.37889862060547],
    })
    expect(vs[2].depths).toEqual([])
  })
  it('an interim dataset with no multi-year twin is offered on its own', () => {
    const x = SYNTH_CAPS.split(`${MY}_`).join('cmems_mod_syn_phy_other_4.2km_P1M-m_')
    expect(productVariables(P, x).map(v => v.dataset)).toEqual(['cmems_mod_syn_phy_other_4.2km_P1M-m', 'cmems_mod_syn_phy_myint_4.2km_P1M-m', DAY, DAY])
  })
})

describe('the product metadata', () => {
  it('title, DOI, licence and producer from the STAC; the page and the role from the id', () => {
    expect(productInfo(P, SYNTH_STAC)).toEqual({
      id: P, title: 'Synthetic Physics Reanalysis', doi: '10.0000/synth-001', role: 'my', page: `https://data.marine.copernicus.eu/product/${P}`,
      licence: { title: 'Copernicus Marine Service Commitments and Licence', href: 'https://marine.copernicus.eu/user-corner/service-commitments-and-licence' },
      producer: 'Synthetic Ocean Centre',
    })
  })
  it('no STAC (or an unreadable one): the id is the title, no DOI, licence or producer; a licence link that is not https is not kept', () => {
    expect(productInfo(P, null)).toMatchObject({ title: P, doi: '', licence: null, producer: null })
    expect(productInfo(P, { title: 7, links: [{ rel: 'license', href: 'javascript:alert(1)' }] })).toMatchObject({ title: P, licence: null })
  })
  it('multi-year for a reanalysis, a hindcast or a reprocessed record; else not', () => {
    expect(['GLOBAL_MULTIYEAR_PHY_001_030', 'OCEANCOLOUR_GLO_BGC_L4_MY_009_104', 'SST_GLO_SST_L4_REP_OBSERVATIONS_010_011', 'SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001'].map(productRole))
      .toEqual(['my', 'my', 'my', 'anfc'])
  })
  it('a product id is Copernicus Marine\'s form', () => {
    expect(['GLOBAL_MULTIYEAR_PHY_001_030', 'INSITU_GLO_PHYBGCWAV_DISCRETE_MYNRT_013_030', 'global_multiyear_phy_001_030', 'GLOBAL_PHY', 'cmems_mod_glo_phy_my_0.083deg_P1M-m'].map(s => PRODUCT_ID.test(s)))
      .toEqual([true, true, false, false, false])
  })
})

describe('the read, the choices and the failures', () => {
  it('buildCmemsProduct puts the two together; a product with no layer a slot can draw is said in a sentence', () => {
    const r = buildCmemsProduct(P, SYNTH_CAPS, SYNTH_STAC)
    expect([r.product.title, r.variables.length]).toEqual(['Synthetic Physics Reanalysis', 3])
    expect(() => buildCmemsProduct('INSITU_GLO_PHYBGCWAV_DISCRETE_MYNRT_013_030', '<Capabilities><Contents></Contents></Capabilities>', null))
      .toThrow("INSITU_GLO_PHYBGCWAV_DISCRETE_MYNRT_013_030 has no monthly or daily map layer on Copernicus Marine's map service (wmts.marine.copernicus.eu)")
  })
  it('the choices name each layer with its unit, under the product, its dataset and its time step', () => {
    expect(cmemsProductChoices(buildCmemsProduct(P, SYNTH_CAPS, SYNTH_STAC))).toEqual([
      { value: `cmems:${MY}:thetao`, label: 'Temperature (°C)', group: `Synthetic Physics Reanalysis: ${MY}, monthly` },
      { value: `cmems:${DAY}:thetao`, label: 'Temperature (°C)', group: `Synthetic Physics Reanalysis: ${DAY}, daily` },
      { value: `cmems:${DAY}:bottomT`, label: 'Sea floor potential temperature (°C)', group: `Synthetic Physics Reanalysis: ${DAY}, daily` },
    ])
  })
  it('a product Copernicus Marine does not know, and a server that does not answer, in words', () => {
    expect(productProblem(new Error('GetCapabilities error: Product NOT_A_PRODUCT_001_001 not found (HTTP 500)'), 'NOT_A_PRODUCT_001_001')).toBe('Copernicus Marine has no product NOT_A_PRODUCT_001_001')
    expect(productProblem(new TypeError('Failed to fetch'), P)).toBe('wmts.marine.copernicus.eu did not answer')
  })
  it('readCmemsProduct asks the capabilities and the STAC, and reads a product whose STAC does not answer by its id', async () => {
    const asked: string[] = []
    const fake = (stac: boolean) => (async (u: string) => {
      asked.push(u)
      if (u.includes('GetCapabilities')) return new Response(SYNTH_CAPS)
      if (u === productStacUrl(P)) return stac ? new Response(JSON.stringify(SYNTH_STAC)) : new Response('', { status: 404 })
      return new Response('', { status: 404 })
    }) as unknown as typeof fetch
    const r = await readCmemsProduct(P, { fetch: fake(true) })
    expect(asked.sort()).toEqual([`https://stac.marine.copernicus.eu/metadata/${P}/product.stac.json`, `https://wmts.marine.copernicus.eu/teroWmts/${P}?service=WMTS&request=GetCapabilities`])
    expect(r.product.doi).toBe('10.0000/synth-001')
    expect((await readCmemsProduct(P, { fetch: fake(false) })).product.title).toBe(P)
  })
  it('refuses an id that is not a product id, and says a product the service does not know', async () => {
    await expect(readCmemsProduct('cmems_mod_glo_phy_my_0.083deg_P1M-m')).rejects.toThrow('is not a Copernicus Marine product id')
    const missing = (async () => new Response('<ExceptionReport><Exception>GetCapabilities error: Product NOPE_PRODUCT_001_002 not found</Exception></ExceptionReport>', { status: 500 })) as unknown as typeof fetch
    await expect(readCmemsProduct('NOPE_PRODUCT_001_002', { fetch: missing })).rejects.toThrow('Copernicus Marine has no product NOPE_PRODUCT_001_002')
  })
})

describe('a product kept for the page', () => {
  it('its keys resolve as the catalog\'s do, and its datasets name it', () => {
    expect(cmemsLayerOf({ id: DAY, variable: 'bottomT' })).toBeNull()
    expect(cmemsProductOf(`${DAY}_202311`)).toBeNull()
    addCmemsProduct(buildCmemsProduct(P, SYNTH_CAPS, SYNTH_STAC))
    expect(cmemsLayerOf({ id: DAY, variable: 'bottomT' })).toMatchObject({ product: { id: P }, variable: { grain: 'day', level: 'floor' } })
    expect([cmemsProductOf(`${DAY}_202311`), cmemsProductOf(MY), cmemsProductOf('cmems_mod_glo_phy_my_0.083deg_P1M-m'), cmemsProductOf('cmems_unknown')])
      .toEqual([P, P, 'GLOBAL_MULTIYEAR_PHY_001_030', null])
  })
})
