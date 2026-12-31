import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it } from 'vitest'
import { PlanSaleBlock } from './PlanSaleBlock'

const square = (west: number, width: number) => [
  [west, 54],
  [west + width, 54],
  [west + width, 54 + width],
  [west, 54 + width],
  [west, 54],
]

it('stages all parts and holes in router state only, and refuses to shrink a large boundary', async () => {
  const geometry: GeoJSON.MultiPolygon = {
    type: 'MultiPolygon',
    coordinates: [
      [
        square(-123, 0.01),
        [
          [-122.999, 54.001],
          [-122.999, 54.002],
          [-122.998, 54.001],
          [-122.999, 54.001],
        ],
      ],
      [square(-122, 0.01)],
    ],
  }
  const large: GeoJSON.Polygon = { type: 'Polygon', coordinates: [Array(40_000).fill([-123, 54])] }
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <>
          <PlanSaleBlock licence="TA0012" block="P1" geometry={geometry} />
          <PlanSaleBlock licence="TA0012" block="P2" geometry={large} />
        </>
      ),
    },
    { path: '/dev/forestry/block-planning', element: <div /> },
  ])
  let view!: ReactTestRenderer
  await act(async () => {
    view = create(<RouterProvider router={router} />)
  })
  try {
    const buttons = view.root.findAllByType('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].props['aria-label']).toContain('P1')
    await act(async () => buttons[0].props.onClick())
    expect(router.state.location.pathname).toBe('/dev/forestry/block-planning')
    expect(router.state.location.search).toBe('')
    expect(router.state.location.state).toEqual({
      candidateBlock: {
        name: 'TA0012 · Block P1',
        geometry,
        source: 'DataBC · BCTS sales schedule · TA0012 · Block P1',
        sale: 'TA0012',
      },
    })
  } finally {
    await act(async () => view.unmount())
    router.dispose()
  }
})
