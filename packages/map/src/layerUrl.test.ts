import { describe, expect, it } from 'vitest'
import { LAYER_URL_HINT, parseLayerUrl } from './layerUrl.js'

const erddap = (base: string, datasetId: string) => ({ ok: true, source: { kind: 'erddap', base, datasetId } })
const cmems = (product: string | null, dataset: string | null = null, variable: string | null = null) => ({ ok: true, source: { kind: 'cmems', product, dataset, variable } })
const why = (s: string) => { const r = parseLayerUrl(s); return r.ok ? null : r.why }
const CW = 'https://coastwatch.pfeg.noaa.gov/erddap'

describe('an ERDDAP address', () => {
  it('a griddap page, with any extension or none, names the server and the dataset', () => {
    for (const u of [`${CW}/griddap/jplMURSST41.html`, `${CW}/griddap/jplMURSST41.graph?analysed_sst[(last)]`, `${CW}/griddap/jplMURSST41`, `${CW}/griddap/jplMURSST41.nc`, `  ${CW}/griddap/jplMURSST41.das  `])
      expect(parseLayerUrl(u), u).toEqual(erddap(CW, 'jplMURSST41'))
  })
  it('the info page (html or json), a wms request, the files and the ISO metadata name it too', () => {
    expect(parseLayerUrl(`${CW}/info/NOAA_DHW/index.html`)).toEqual(erddap(CW, 'NOAA_DHW'))
    expect(parseLayerUrl(`${CW}/info/NOAA_DHW/index.json`)).toEqual(erddap(CW, 'NOAA_DHW'))
    expect(parseLayerUrl(`${CW}/wms/NOAA_DHW/request?service=WMS&request=GetCapabilities`)).toEqual(erddap(CW, 'NOAA_DHW'))
    expect(parseLayerUrl(`${CW}/files/NOAA_DHW/`)).toEqual(erddap(CW, 'NOAA_DHW'))
    expect(parseLayerUrl(`${CW}/metadata/iso19115/xml/NOAA_DHW_iso19115.xml`)).toEqual(erddap(CW, 'NOAA_DHW'))
  })
  it('a server under another path, or at the root, keeps its own base', () => {
    expect(parseLayerUrl('https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km.html')).toEqual(erddap('https://pae-paha.pacioos.hawaii.edu/erddap', 'dhw_5km'))
    expect(parseLayerUrl('https://data.example.org/thredds/erddap/griddap/sst_x.html')).toEqual(erddap('https://data.example.org/thredds/erddap', 'sst_x'))
    expect(parseLayerUrl('https://grids.example.org/griddap/sst_x.html')).toEqual(erddap('https://grids.example.org', 'sst_x'))
    expect(parseLayerUrl('http://localhost:8080/erddap/griddap/test_grid.html')).toEqual(erddap('http://localhost:8080/erddap', 'test_grid'))
  })
  it('a tabledap dataset is refused: a table of points, not a grid', () => {
    expect(why(`${CW}/tabledap/cwwcNDBCMet.html`)).toBe('cwwcNDBCMet is a tabledap dataset, a table of points: only griddap datasets (grids) draw as a map layer.')
  })
  it('the server with no dataset is refused, with what to paste instead', () => {
    const s = "This names an ERDDAP server but no dataset: open the dataset on it and paste that page's address."
    for (const u of [`${CW}/index.html`, `${CW}/griddap/index.html`, `${CW}/search/index.html?searchFor=sst`, `${CW}/info/index.html`, `${CW}/wms/documentation.html`, `${CW}/`])
      expect(why(u), u).toBe(s)
  })
})

describe('a Copernicus Marine address or id', () => {
  const P = 'GLOBAL_MULTIYEAR_PHY_001_030'
  it('the product page (any tab), a bare product id', () => {
    expect(parseLayerUrl(`https://data.marine.copernicus.eu/product/${P}/description`)).toEqual(cmems(P))
    expect(parseLayerUrl(`https://data.marine.copernicus.eu/product/${P}`)).toEqual(cmems(P))
    expect(parseLayerUrl(P)).toEqual(cmems(P))
    expect(parseLayerUrl('SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001')).toEqual(cmems('SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001'))
  })
  it('a download page names the dataset too, without its version', () => {
    expect(parseLayerUrl(`https://data.marine.copernicus.eu/product/${P}/download?dataset=cmems_mod_glo_phy_my_0.083deg_P1D-m_202311`))
      .toEqual(cmems(P, 'cmems_mod_glo_phy_my_0.083deg_P1D-m'))
  })
  it('the WMTS: a product\'s capabilities, or any request with LAYER=<product>/<dataset>/<variable>', () => {
    expect(parseLayerUrl(`https://wmts.marine.copernicus.eu/teroWmts/${P}?request=GetCapabilities&service=WMTS&version=1.0.0`)).toEqual(cmems(P))
    expect(parseLayerUrl(`https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetTile&LAYER=${P}%2Fcmems_mod_glo_phy_my_0.083deg_P1M-m_202311%2Fthetao&TILEMATRIX=3`))
      .toEqual(cmems(P, 'cmems_mod_glo_phy_my_0.083deg_P1M-m', 'thetao'))
  })
  it('the STAC: a product, or one of its datasets', () => {
    expect(parseLayerUrl(`https://stac.marine.copernicus.eu/metadata/${P}/product.stac.json`)).toEqual(cmems(P))
    expect(parseLayerUrl(`https://stac.marine.copernicus.eu/metadata/${P}/cmems_mod_glo_phy_my_0.083deg_P1M-m_202311/dataset.stac.json`))
      .toEqual(cmems(P, 'cmems_mod_glo_phy_my_0.083deg_P1M-m'))
  })
  it('a bare dataset id names no product here', () => {
    expect(parseLayerUrl('cmems_mod_glo_phy_my_0.083deg_P1M-m_202311')).toEqual(cmems(null, 'cmems_mod_glo_phy_my_0.083deg_P1M-m'))
  })
  it('a Copernicus Marine address that names no product is refused, with what to paste instead', () => {
    expect(why('https://data.marine.copernicus.eu/viewer/expert?view=viewer&crs=epsg%3A4326')).toBe("This Copernicus Marine address names no product: paste the product's page (data.marine.copernicus.eu/product/<PRODUCT_ID>) or its id.")
    expect(why('https://marine.copernicus.eu/')).toMatch(/^This Copernicus Marine address names no product/)
  })
})

describe('what is refused, and why', () => {
  it('nothing, or not an address', () => {
    expect(why('')).toBe(`Paste the address of ${LAYER_URL_HINT}.`)
    expect(why('   ')).toBe(`Paste the address of ${LAYER_URL_HINT}.`)
    expect(why('sea surface temperature')).toBe(`"sea surface temperature" is not a web address: paste the address of ${LAYER_URL_HINT}.`)
  })
  it('http (but from this computer), another scheme, a user name or password', () => {
    expect(why(`http://coastwatch.pfeg.noaa.gov/erddap/griddap/jplMURSST41.html`)).toBe('Only https addresses are read (http only from this computer): try https://coastwatch.pfeg.noaa.gov/erddap/griddap/jplMURSST41.html.')
    expect(why('ftp://example.org/erddap/griddap/x.html')).toBe('Only https addresses are read, not ftp.')
    expect(why('javascript:alert(1)')).toBe('Only https addresses are read, not javascript.')
    expect(why('data:text/html,<b>x</b>')).toBe('Only https addresses are read, not data.')
    expect(why('https://me:secret@coastwatch.pfeg.noaa.gov/erddap/griddap/jplMURSST41.html')).toBe('An address with a user name or password is not read: the layers drawn here are public.')
  })
  it('an address of neither', () => {
    expect(why('https://example.org/some/page.html')).toBe(`example.org is not an address of ${LAYER_URL_HINT}.`)
    expect(why('https://example.org/info/x/index.html')).toBe(`example.org is not an address of ${LAYER_URL_HINT}.`)
  })
})
