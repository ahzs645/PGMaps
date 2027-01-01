import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { expect, it } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { SelectField } from '@/components/ui/form-field'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { readStatsLink } from '../campusStatsLink'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import RoomUses from './RoomUses'

provideWindowTimers()

it('keeps route settings and building selection through an empty comparison and a map jump', async () => {
  const spread = spreadOf(stats.field('exit', 'nosteps'))
  function Page() {
    const { search } = useLocation()
    return (
      <>
        <RoomUses
          stats={stats}
          target="exit"
          profile="nosteps"
          spread={spread}
          classes={distanceClasses(spread.p90, false)}
        />
        <output>{search}</output>
      </>
    )
  }

  let app!: ReactTestRenderer
  await act(async () => {
    app = create(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    )
  })
  const filter = (building: string) => act(async () => app.root.findByType(SelectField).props.onValueChange(building))
  try {
    await filter('11')
    expect(app.root.findAllByType(FigureMenu)).toHaveLength(0)
    await filter('04')
    const report = app.root.findByType(FigureMenu).props.build()
    expect(report.options.title).toContain('Building 04 · Avoids stairs')
    expect(report.options.description).toContain('Avoids stairs. Building 04.')
    expect(report.series.map(({ name }: { name: string }) => name)).toEqual(['Washroom', 'Way out'])
    const labs = app.root.findAllByType('button').find((button) => button.props['aria-label']?.startsWith('Labs,'))!
    await act(async () => labs.props.onClick())
    const link = readStatsLink(new URLSearchParams(app.root.findByType('output').children.join('')))
    expect(link).toMatchObject({ profile: 'nosteps', nearest: 'exit' })
    const room = stats.rooms.find((r) => r.key === link.from?.key && r.storey === link.from.storey)
    expect(room?.building).toBe('04')
    expect(room?.name).toMatch(/\blab\b/i)
  } finally {
    await act(async () => app.unmount())
  }
})
