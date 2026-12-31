import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { usePagination } from './usePagination'

it('reveals a tapped map entry, preserves manual paging, and resets when filtering or clearing a filter', () => {
  const entries = Array.from({ length: 31 }, (_, i) => i)
  function Results({ filter = '', focus = -1 }: { filter?: string; focus?: number }) {
    const { page, setPage } = usePagination(entries, 10, filter, focus)
    return <button onClick={() => setPage(page + 1)}>{page}</button>
  }
  let app!: ReactTestRenderer
  act(() => {
    app = create(<Results />)
  })
  const button = () => app.root.findByType('button')
  try {
    act(() => app.update(<Results focus={24} />))
    expect(button().children).toEqual(['2'])
    act(() => button().props.onClick())
    expect(button().children).toEqual(['3'])
    act(() => app.update(<Results />))
    expect(button().children).toEqual(['3'])
    act(() => app.update(<Results focus={24} />))
    expect(button().children).toEqual(['2'])
    act(() => app.update(<Results filter="search" />))
    expect(button().children).toEqual(['0'])
    act(() => app.update(<Results />))
    expect(button().children).toEqual(['0'])
  } finally {
    act(() => app.unmount())
  }
})
