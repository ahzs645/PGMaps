import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FORECAST_FIELDS, WIND_LEVELS, type ForecastRun } from '../forecast/types'
import { FieldControls } from './FieldControls'
import { DEFAULT_FIELD_SETTINGS, type FieldSettings } from './scales'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

let view: ReactTestRenderer
beforeEach(() => {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

function render(settings: Partial<FieldSettings>, overrides: Partial<ForecastRun> = {}) {
  const run: ForecastRun = {
    model: 'replay',
    grid: { west: -130, east: -128, north: 52, south: 50, width: 3, height: 3 },
    times: [0],
    stepHours: 3,
    attribution: '',
    sourceUrl: '',
    availableFields: [...FORECAST_FIELDS],
    availableLevels: [...WIND_LEVELS],
    frame: vi.fn(),
    ...overrides,
  }
  const props = {
    settings: { ...DEFAULT_FIELD_SETTINGS, ...settings },
    run,
    level: 'surface' as const,
    accumulationHours: 1,
    onLevelChange: vi.fn(),
    onAccumulationChange: vi.fn(),
    onChange: vi.fn(),
  }
  act(() => {
    view = create(<FieldControls {...props} />)
  })
  return props
}

it('preserves independent wind and pressure layers while hiding the scalar field', () => {
  const { settings, onChange } = render({ wind: 'barbs', interval: 8 })
  const hide = view.root.findAllByType('button').find((node) => node.props.title === 'Hide coloured field')!
  act(() => {
    hide.props.onClick()
  })
  expect(onChange).toHaveBeenCalledWith({ ...settings, scalar: 'none' })
  expect(view.root.findAllByProps({ 'aria-label': 'Flow speed' })).toHaveLength(0)
})

it('offers the ERA5 baseline only on the compatible Pacific replay', () => {
  const props = render({ scalar: 'pressureAnomaly' })
  const button = view.root.findByProps({ title: 'Pressure anomaly' })
  expect(button.props.disabled).toBe(false)
  act(() => button.props.onClick())
  expect(props.onChange).toHaveBeenCalledWith({ ...props.settings, scalar: 'pressureAnomaly' })
  expect(JSON.stringify(view.toJSON())).toContain('Isobars show absolute forecast pressure.')
  act(() => {
    view.update(<FieldControls {...props} run={null} model="gem_seamless" />)
  })
  expect(view.root.findAllByProps({ title: 'Pressure anomaly' })).toHaveLength(0)
})

it('uses a Pacific-only IVT control, independent of the wind level and rain interval', () => {
  const props = render({ scalar: 'ivt' })
  const button = view.root.findByProps({ title: 'Vapour transport (IVT)' })
  expect(button.props.disabled).toBe(false)
  act(() => button.props.onClick())
  expect(props.onChange).toHaveBeenCalledWith({ ...props.settings, scalar: 'ivt' })
  expect(props.onAccumulationChange).not.toHaveBeenCalled()
  expect(JSON.stringify(view.toJSON())).toContain('Integrated water vapour transport')
  const outlines = view.root.findByProps({ label: 'Atmospheric river candidates' })
  expect(outlines.props.active).toBe(true)
  expect(JSON.stringify(view.toJSON())).toContain('Dashed outlines')
  act(() => outlines.props.onClick())
  expect(props.onChange).toHaveBeenLastCalledWith({ ...props.settings, rivers: false })
  expect(view.root.findAllByType('select')).toHaveLength(1)
  act(() => {
    view.update(<FieldControls {...props} run={null} model="gem_seamless" />)
  })
  expect(view.root.findAllByProps({ title: 'Vapour transport (IVT)' })).toHaveLength(0)
  expect(view.root.findAllByProps({ label: 'Atmospheric river candidates' })).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).not.toContain('Integrated water vapour transport')
})

it('disables fields and pressure levels that the selected model cannot supply', () => {
  const { onLevelChange } = render({}, { availableFields: ['temperature', 'wind'], availableLevels: ['surface', 850] })
  const gust = view.root.findAllByType('button').find((node) => node.props.title === 'Gusts unavailable for this model')
  expect(gust?.props.disabled).toBe(true)
  const select = view.root.findByType('select')
  const levels = select
    .findAllByType('option')
    .filter((node) => !node.props.disabled)
    .map((node) => node.props.value)
  expect(levels).toEqual(['surface', 850])
  act(() => {
    select.props.onChange({ target: { value: '850' } })
  })
  expect(onLevelChange).toHaveBeenCalledWith(850)
})

it('offers only complete native accumulation steps and rounds a one-hour selection to the replay step', () => {
  const { onAccumulationChange } = render({ scalar: 'precipitation', wind: 'off' })
  const select = view.root.findByType('select')
  expect(select.props.value).toBe(3)
  expect(select.findAllByType('option').map((node) => node.props.value)).toEqual([3, 6, 12, 24, 48, 72])
  act(() => {
    select.props.onChange({ target: { value: '24' } })
  })
  expect(onAccumulationChange).toHaveBeenCalledWith(24)
})

it('allows all native GFS heights when only the selected level has been downloaded', () => {
  const { onLevelChange } = render(
    {},
    {
      model: 'gfs_native',
      availableFields: ['wind', 'pressure'],
      availableLevels: ['surface'],
    },
  )
  const select = view.root.findByType('select')
  const choices = select.findAllByType('option').filter((option) => !option.props.disabled)
  expect(choices.map((option) => option.props.value)).toEqual(WIND_LEVELS)
  act(() => {
    select.props.onChange({ target: { value: '250' } })
  })
  expect(onLevelChange).toHaveBeenCalledWith(250)
})

it('explains the separate showers field for Open-Meteo rain only', () => {
  const props = render({ scalar: 'rain' }, { model: 'gem_seamless' })
  expect(JSON.stringify(view.toJSON())).toContain('Rain layer excludes showers')
  act(() => {
    view.update(<FieldControls {...props} run={{ ...props.run, model: 'replay' }} />)
  })
  expect(JSON.stringify(view.toJSON())).not.toContain('Rain layer excludes showers')
  expect(JSON.stringify(view.toJSON())).toContain('Rain and snow are estimates')
})

it('keeps HRDPS replay humidity selectable aloft with wind off while temperature stays at 2 m', () => {
  const props = render(
    { scalar: 'humidity', wind: 'off' },
    {
      model: 'hrdps_replay',
      availableFields: ['humidity', 'wind', 'temperature', 'pressure'],
      availableLevels: ['surface', 850, 700, 500, 300],
    },
  )
  const levels = () =>
    view.root
      .findByType('select')
      .findAllByType('option')
      .filter((item) => !item.props.disabled)
  expect(levels().map((item) => item.props.value)).toEqual(props.run.availableLevels)
  expect(levels()[0].children).toEqual(['Surface · 2 m'])
  expect(JSON.stringify(view.toJSON())).toContain('Temperature stays at 2 m')
  expect(JSON.stringify(view.toJSON())).not.toContain('2.5 MB')
  act(() => {
    view.update(<FieldControls {...props} run={null} model="hrdps_replay" level={500} />)
  })
  expect(levels().map((item) => item.props.value)).toEqual(props.run.availableLevels)
  act(() => {
    view.update(<FieldControls {...props} settings={{ ...props.settings, scalar: 'temperature' }} level={500} />)
  })
  expect(view.root.findAllByType('select')).toHaveLength(0)
})

it.each(['temperature', 'humidity'] as const)(
  'offers native %s before download and keeps its level selectable with wind off',
  (scalar) => {
    const props = render(
      { scalar, wind: 'off' },
      { model: 'gfs_native', availableFields: ['wind', 'pressure'], availableLevels: ['surface'] },
    )
    const buttons = view.root.findAllByType('button')
    for (const title of ['Temperature', 'Relative humidity']) {
      expect(buttons.find((node) => node.props.title === title)?.props.disabled).toBe(false)
    }
    expect(buttons.find((node) => node.props.title === 'Gusts unavailable for this model')?.props.disabled).toBe(true)
    const select = view.root.findByType('select')
    expect(select.findAllByType('option')[0].children).toEqual(['Surface · 2 m'])
    expect(JSON.stringify(view.toJSON())).not.toContain('Choose a field available')
    act(() => {
      view.update(<FieldControls {...props} run={null} model="gfs_native" level={500} />)
    })
    expect(view.root.findByType('select').props.value).toBe(500)
    expect(JSON.stringify(view.toJSON())).toContain('2.5 MB')
    expect(
      view.root.findAllByType('button').find((node) => node.props.title === 'Rain unavailable for this model')?.props
        .disabled,
    ).toBe(true)
  },
)
