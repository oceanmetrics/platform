// the rules of the colour scale (rampScale.ts): one number format, the ticks, the words, the palettes of the menu
import { describe, expect, it } from 'vitest'
import { flipRamp, GENERAL_RAMPS, isReversed, rampGradient, rampKindOf, rampLabel, rampMenu, rampNumber, rampSuits, rampTickCount, rampTicks, rampTicksFit, rampWords } from './rampScale.js'
import { RAMPS } from './ramps.js'

describe('rampNumber: the value at a tick', () => {
  it('0 decimals from 100, 1 from 10, else 2 (the rule the places pages and the Dashboards legend each had)', () => {
    expect([120.4, 30.4, 9.71, 0.3, 1.567, -2.5, 0].map(rampNumber)).toEqual(['120', '30.4', '9.71', '0.30', '1.57', '-2.50', '0.00'])
  })
  it('two significant digits under 0.01, so iron in mmol m-3 is not 0.00', () => {
    expect([0.0000123, 0.00456, -0.0012].map(rampNumber)).toEqual(['0.000012', '0.0046', '-0.0012'])
  })
  it('never "-0"', () => {
    expect([-0.001 * 0, -0.004 + 0.004, -0.0].map(rampNumber)).toEqual(['0.00', '0.00', '0.00'])
    expect(rampNumber(-0.0001)).toBe('-0.00010')
  })
})

describe('rampTicks: the ends, or the ends and the middle', () => {
  it('the units with the high end only', () => {
    expect(rampTicks(9.71, 30.4, '°C')).toEqual([{ at: 0, label: '9.71' }, { at: 1, label: '30.4 °C' }])
    expect(rampTicks(0, 100, null, 3)).toEqual([{ at: 0, label: '0.00' }, { at: 0.5, label: '50.0' }, { at: 1, label: '100' }])
  })
  it('a host\'s own format (the Atlas\'s scores)', () => {
    expect(rampTicks(0, 100, 'score', 2, (v) => v.toFixed(0)).map((t) => t.label)).toEqual(['0', '100 score'])
  })
  it('five ticks: the ends, the quarters and the middle (map 0.10.3)', () => {
    expect(rampTicks(14.5, 33.6, '°C', 5)).toEqual([
      { at: 0, label: '14.5' }, { at: 0.25, label: '19.3' }, { at: 0.5, label: '24.1' }, { at: 0.75, label: '28.8' }, { at: 1, label: '33.6 °C' },
    ])
  })
  it('a log bar puts its middle ticks at the geometric steps, the ends as given', () => {
    expect(rampTicks(1, 10000, 'records', 5, rampNumber, true).map((t) => t.label)).toEqual(['1.00', '10.0', '100', '1000', '10000 records'])
    expect(rampTicks(1, 100, null, 3, rampNumber, true).map((t) => t.label)).toEqual(['1.00', '10.0', '100'])
  })
  it('a log bar with a value at or under 0 is drawn on a linear scale', () => {
    expect(rampTicks(0, 100, null, 3, rampNumber, true).map((t) => t.label)).toEqual(['0.00', '50.0', '100'])
  })
})

describe('rampTickCount and rampTicksFit: how many ticks a bar shows by itself', () => {
  it('three on a phone (the ends and the middle), five on a larger screen', () => {
    expect([rampTickCount(true), rampTickCount(false)]).toEqual([3, 5])
  })
  it('labels fit when each stands 6 px or more from the next', () => {
    expect(rampTicksFit([{ left: 0, right: 40 }, { left: 46, right: 80 }])).toBe(true)
    expect(rampTicksFit([{ left: 0, right: 40 }, { left: 45, right: 80 }])).toBe(false)
    expect(rampTicksFit([{ left: 0, right: 40 }])).toBe(true)
  })
})

describe('rampWords and rampGradient', () => {
  it('what a screen reader hears, with a title when there is one', () => {
    expect(rampWords(9.71, 30.4, '°C')).toBe('Colour scale from 9.71 to 30.4 °C')
    expect(rampWords(0.3, 1.57, '°C', 'Sea surface temperature anomaly')).toBe('Sea surface temperature anomaly, colour scale from 0.30 to 1.57 °C')
  })
  it('a gradient low to high, one colour as itself', () => {
    expect(rampGradient(['#000', '#fff'])).toBe('linear-gradient(to right, #000, #fff)')
    expect(rampGradient(['#123456'])).toBe('#123456')
  })
})

describe('the palettes of the menu', () => {
  it('names a palette and its reverse', () => {
    expect([rampLabel('thermal'), rampLabel('balance_r'), rampLabel('gebco')]).toEqual(['thermal', 'balance, reversed', 'GEBCO'])
  })
  it('lists every palette but the class one, by kind, the kind drawn first', () => {
    const seq = rampMenu('thermal')
    expect(seq.map((g) => g.kind)).toEqual(['sequential', 'diverging', 'cyclic'])
    const n = Object.keys(RAMPS).length - 1
    expect(seq.flatMap((g) => g.options).length).toBe(n)
    expect(seq.flatMap((g) => g.options.map((o) => o.id))).not.toContain('spectral')
    expect(rampMenu('balance').map((g) => g.kind)).toEqual(['diverging', 'sequential', 'cyclic'])
    expect(seq[0].options.find((o) => o.id === 'haline')).toMatchObject({ label: 'haline' })
    expect(seq[0].options[0].css).toMatch(/^linear-gradient\(to right, #/)
  })
  it('reversed lists each one reversed, a cyclic palette as it is', () => {
    const r = rampMenu('thermal', true)
    expect(r[0].options.every((o) => o.id.endsWith('_r'))).toBe(true)
    expect(r.find((g) => g.kind === 'cyclic')!.options.map((o) => o.id)).toEqual(['phase'])
  })
  it('the kind of an id, a flip and its test', () => {
    expect([rampKindOf('curl_r'), rampKindOf('algae'), rampKindOf(null)]).toEqual(['diverging', 'sequential', 'sequential'])
    expect([flipRamp('thermal'), flipRamp('thermal_r'), flipRamp('phase')]).toEqual(['thermal_r', 'thermal', 'phase'])
    expect([isReversed('deep_r'), isReversed('deep')]).toEqual([true, false])
  })
})

describe('a server\'s palettes only', () => {
  it('keeps those listed, and lists no kind left empty', () => {
    const m = rampMenu('algae', false, ['thermal', 'algae', 'balance'])
    expect(m.map((g) => [g.kind, g.options.map((o) => o.id)])).toEqual([['sequential', ['thermal', 'algae']], ['diverging', ['balance']]])
  })
})

describe('the palettes that suit a layer (the short list)', () => {
  it('its own, then the general ones of its kind', () => {
    expect(rampSuits('thermal')).toEqual(['thermal', 'viridis', 'cividis', 'plasma', 'magma', 'inferno', 'gray'])
    expect(rampSuits('balance_r')).toEqual(['balance', 'curl', 'delta', 'diff', 'tarn'])
    expect(rampSuits('viridis')).toEqual(GENERAL_RAMPS.sequential)
    expect(rampSuits('phase')).toEqual(['phase'])
  })
  it('the menu lists only those, its own first, reversed with the switch, and a server\'s only', () => {
    expect(rampMenu('algae', false, null, 'algae').map((g) => [g.kind, g.options.map((o) => o.id)])).toEqual([['sequential', ['algae', 'viridis', 'cividis', 'plasma', 'magma', 'inferno', 'gray']]])
    expect(rampMenu('curl', true, null, 'balance')[0].options.map((o) => o.id)).toEqual(['balance_r', 'curl_r', 'delta_r', 'diff_r', 'tarn_r'])
    expect(rampMenu('dense', false, ['dense', 'viridis', 'oxy'], 'dense')[0].options.map((o) => o.id)).toEqual(['dense', 'viridis'])
    expect(rampMenu('oxy', false, ['viridis'], 'oxy')[0].options.map((o) => o.id)).toEqual(['viridis'])
    expect(rampMenu('oxy', false, ['balance'], 'oxy')).toEqual([])
  })
})
