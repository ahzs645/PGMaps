import { Children, Fragment, cloneElement, isValidElement, type Key, type ReactElement, type ReactNode } from 'react'

export type FormItem = { kind: 'item'; key: Key; node: ReactElement } | { kind: 'rows'; key: Key; rows: ReactNode[] }

/**
 * Android's grouped list is a Compose `LazyColumn`, which makes one list item of each native view it
 * holds. A section, or an app component that renders sections (the screens' convention, held by
 * `test/formSections.test.ts`), is passed through, so each section it draws becomes its own item.
 * Consecutive rows are gathered into one section, as SwiftUI's `Form` does with loose rows.
 *
 * `@expo/ui`'s own `FieldGroup` gathers every child that is not literally a `FieldGroup.Section`, so
 * a component that returns sections became a single row and drew as an empty card.
 *
 * `isRow` says whether an element type is a single row (a platform control or `BareRow`); text is
 * always a row. Anything else is a section or renders sections.
 */
export function groupFormChildren(children: ReactNode, isRow: (type: unknown) => boolean): FormItem[] {
  const items: FormItem[] = []
  let rows: ReactNode[] = []
  let rowsKey: Key = ''
  const flush = () => {
    if (rows.length) items.push({ kind: 'rows', key: 'rows' + rowsKey, rows })
    rows = []
  }
  const walk = (nodes: ReactNode, prefix: string) => {
    Children.toArray(nodes).forEach((child, index) => {
      const key = prefix + (isValidElement(child) && child.key != null ? child.key : '#' + index)
      if (isValidElement(child) && child.type === Fragment) {
        walk((child.props as { children?: ReactNode }).children, key + '/')
        return
      }
      if (isValidElement(child) && !isRow(child.type)) {
        flush()
        items.push({ kind: 'item', key, node: cloneElement(child, { key }) })
        return
      }
      if (!rows.length) rowsKey = key
      rows.push(isValidElement(child) ? cloneElement(child, { key }) : child)
    })
  }
  walk(children, '')
  flush()
  return items
}
