// the link of the data layer under a map (map 0.7.0, `@oceanmetrics/map/layers`; moved from the places site's
// web/src/lib/grammar.ts and map/cmems.ts, rules unchanged): what each key of the link takes. the layer (`layer=`), where a
// layer added from a URL is read (`src=`), its period (`t=`), its palette (`pal=`) and its depth (`lvl=`). an app writes them
// into its own query or hash; these are the values both apps read. no imports.

const PERIOD = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/

/** a period as `t=` takes it (a year, a month or a day), else null */
export const parsePeriod = (v: string | null | undefined): string | null => (v && PERIOD.test(v.trim()) ? v.trim() : null)

/** a slot key as `layer=` takes it: `<kind>:<id>[:<variable>]` with a known kind (`erddap:` is read as `grid:`; `cmems:` is Copernicus Marine's tiles), else null */
export function parseLayerParam(v: string | null | undefined): string | null {
  const m = /^(grid|cog|h3|cmems|erddap):([\w.-]+)(?::([\w.-]+))?$/.exec((v ?? '').trim())
  return m ? `${m[1] === 'erddap' ? 'grid' : m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ''}` : null
}

// ---- where a layer added from a URL is read (`src=`) ----

export const SRC_PARAM = 'src'

/** a source as `src=` takes it: an http(s) address (an ERDDAP server) or a product id (Copernicus Marine), else null */
export function parseSrc(v: string | null | undefined): string | null {
  const s = (v ?? '').trim()
  return s.length <= 300 && (/^https?:\/\/[^\s"'<>]+$/.test(s) || /^[A-Z][A-Z0-9_]{5,80}$/.test(s)) ? s.replace(/\/+$/, '') : null
}

// ---- the palette (`pal=`) ----

/** the link key of the palette chosen on the layer's scale (<om-ramp>; the ramp ids of `ramps.ts`) */
export const PAL_PARAM = 'pal'

/** a palette id as the link carries it (`haline`, `balance_r`), else null: the layer's own */
export function parsePal(v: string | null | undefined): string | null {
  const s = (v ?? '').trim().toLowerCase()
  return /^[a-z]{2,20}(_r)?$/.test(s) ? s : null
}

// ---- the depth (`lvl=`) ----

/**
 * the link key of the level drawn, metres down: `lvl`, as the Dashboards Map names it (its `depth=` already means another
 * thing, so the apps say `lvl=` for the level of a layer)
 */
export const LEVEL_PARAM = 'lvl'

/** `lvl=`: metres down from the surface, 0 to 11,000; anything else (or none) is null, the top level */
export function parseDepth(v: string | null | undefined): number | null {
  const s = (v ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const d = Number(s)
  return d <= 11_000 ? d : null
}
