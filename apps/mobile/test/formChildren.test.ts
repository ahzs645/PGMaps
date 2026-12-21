import { createElement, Fragment, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { groupFormChildren } from '../src/components/native/formChildren'

// Stand-ins for the element types: a platform row, a section, and an app component that renders sections.
const ListItem = (_: { children?: ReactNode }) => null
const Section = (_: { children?: ReactNode }) => null
const Catalogue = () => null
const isRow = (type: unknown) => type === ListItem

const shape = (children: ReactNode) =>
  groupFormChildren(children, isRow).map((item) =>
    item.kind === 'rows'
      ? 'rows:' + item.rows.map((row) => ((row as ReactElement).type as { name: string }).name ?? String(row)).join('+')
      : (item.node.type as { name: string }).name,
  )

describe('Android form grouping', () => {
  it('passes a component that renders sections through instead of drawing it as one row', () => {
    const children = [
      createElement(Section, { key: 'current' }),
      createElement(Catalogue, { key: 'catalogue' }),
      null,
      false,
    ]
    expect(shape(children)).toEqual(['Section', 'Catalogue'])
  })

  it('gathers consecutive rows into one section and flattens fragments', () => {
    const children = [
      createElement(ListItem, { key: 'a' }),
      createElement(Fragment, { key: 'f' }, createElement(ListItem), createElement(Section)),
      createElement(ListItem, { key: 'b' }),
      createElement(ListItem, { key: 'c' }),
    ]
    expect(shape(children)).toEqual(['rows:ListItem+ListItem', 'Section', 'rows:ListItem+ListItem'])
  })

  it('gives every item a stable key of its own', () => {
    const children = [
      createElement(Fragment, { key: 'one' }, createElement(Section), createElement(Section)),
      createElement(Fragment, { key: 'two' }, createElement(Section), createElement(Section)),
    ]
    const keys = groupFormChildren(children, isRow).map((item) => item.key)
    expect(new Set(keys).size).toBe(4)
    expect(groupFormChildren(children, isRow).map((item) => item.key)).toEqual(keys)
  })
})
