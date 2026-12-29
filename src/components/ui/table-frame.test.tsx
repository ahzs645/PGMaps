import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DataTable, TableFrame, dataTableCsv, type DataTableColumn } from './table-frame'

interface Row {
  id: string
  depth: number | null
  note: string
}

const rows: Row[] = [
  { id: 'A', depth: 1272.5, note: 'casing' },
  { id: 'B', depth: null, note: '' },
]

const columns: DataTableColumn<Row>[] = [
  { key: 'id', label: 'Well', value: (row) => row.id },
  { key: 'depth', label: 'Depth', unit: 'm', align: 'right', value: (row) => row.depth },
  { key: 'note', label: 'Note', value: (row) => row.note },
  { key: 'open', label: 'Open', render: () => <button type="button">Open</button>, csv: false },
]

describe('TableFrame', () => {
  it('scrolls with a sticky header, a named focusable region and a counted footer', () => {
    const html = renderToStaticMarkup(
      <TableFrame label="Casings" maxHeight="max-h-80" count={12} total={40} csv={{ fileName: 'x', content: () => '' }}>
        <table />
      </TableFrame>,
    )
    expect(html).toContain('role="region"')
    expect(html).toContain('aria-label="Casings"')
    expect(html).toContain('tabindex="0"')
    expect(html).toContain('[&amp;_thead]:sticky')
    expect(html).toContain('max-h-80')
    expect(html).toContain('12 of 40 rows')
    expect(html).toContain('aria-label="Download Casings as CSV"')
  })

  it('is only the box when there is no footer, and can leave the border and sticky header off', () => {
    const html = renderToStaticMarkup(
      <TableFrame bordered={false} stickyHeader={false}>
        <table />
      </TableFrame>,
    )
    expect(html.startsWith('<div data-table-frame=""')).toBe(true)
    expect(html).not.toContain('rounded-md border')
    expect(html).not.toContain('sticky')
    expect(html).not.toContain('role="region"')
  })

  it('passes a vertical wheel to the page unless the box scrolls vertically itself', () => {
    const growing = renderToStaticMarkup(
      <TableFrame>
        <table />
      </TableFrame>,
    )
    expect(growing).toContain('overscroll-x-none')
    expect(growing).not.toContain('overscroll-y-none')
    const capped = renderToStaticMarkup(
      <TableFrame maxHeight="max-h-80">
        <table />
      </TableFrame>,
    )
    expect(capped).toContain('overscroll-y-none')
  })

  it('shows the empty state instead of an empty box', () => {
    const html = renderToStaticMarkup(
      <TableFrame count={0} empty="No casings.">
        <table />
      </TableFrame>,
    )
    expect(html).toContain('No casings.')
    expect(html).not.toContain('<table')
  })

  it('counts one row in the singular and uses the given noun', () => {
    const html = renderToStaticMarkup(
      <TableFrame count={1} noun={['sample', 'samples']}>
        <table />
      </TableFrame>,
    )
    expect(html).toContain('1 sample<')
  })
})

describe('DataTable', () => {
  it('renders headers with units, aligned cells, dashes for blanks and selection', () => {
    const html = renderToStaticMarkup(
      <DataTable
        label="Wells"
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        isSelected={(row) => row.id === 'B'}
      />,
    )
    expect(html).toContain('>Depth</span><span class="block text-3xs font-normal text-muted-foreground">m</span>')
    expect(html).toContain('<td class="text-right">1,272.5</td>')
    expect(html).toContain('<tr aria-selected="true"><td class="text-left">B</td><td class="text-right">—</td>')
    expect(html).toContain('<button type="button">Open</button>')
    expect(html).toContain('2 rows')
  })

  it('offers Word alongside CSV, on its own with defaults, or leaves it out when disabled', () => {
    const props = { rows, columns, label: 'Wells', rowKey: (row: Row) => row.id }
    const html = renderToStaticMarkup(<DataTable {...props} csvFileName="wells" />)
    expect(html).toContain('Download Wells as CSV')
    expect(html).toContain('Export Wells to Word')
    expect(renderToStaticMarkup(<DataTable {...props} csvFileName="wells" word={false} />)).not.toContain('to Word')
    expect(renderToStaticMarkup(<DataTable {...props} word={{ blankColumns: ['Notes'] }} />)).toContain(
      'Export Wells to Word',
    )
  })

  it('makes the first column a row header when asked', () => {
    const html = renderToStaticMarkup(<DataTable rows={rows} columns={columns} rowKey={(row) => row.id} rowHeaders />)
    expect(html).toContain('<th scope="row" class="text-left">A</th>')
  })

  it('builds its CSV from the columns, with units in the heading and without render-only columns', () => {
    expect(dataTableCsv(rows, columns).trim().split(/\r?\n/)).toEqual([
      '"Well","Depth (m)","Note"',
      '"A","1272.5","casing"',
      '"B","",""',
    ])
  })
})
