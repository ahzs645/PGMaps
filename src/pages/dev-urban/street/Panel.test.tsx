import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it } from 'vitest'
import { SelectField } from '@/components/ui/form-field'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { useStreetHistory, type StreetEditor } from './history'
import { StreetPanel } from './Panel'
import { zones, type ZoneKind } from './profile'

provideWindowTimers()

let editor: StreetEditor
let app: ReactTestRenderer
function Street() {
  const current = useStreetHistory()
  // The test reads the editor only after each act has settled.
  // eslint-disable-next-line react-hooks/globals
  editor = current
  return <StreetPanel editor={current} />
}
const dropdown = (label: string) => app.root.findAllByType(SelectField).find((item) => item.props.label === label)!
const choices = (label: string) => optionsFromChildren(dropdown(label).props.children)
const pick = (label: string, value: string) => act(() => dropdown(label).props.onChange({ target: { value } }))

afterEach(() => act(() => app.unmount()))

it('offers every zone type, changes the selected zone and inserts the chosen one after it', () => {
  act(() => {
    app = create(<Street />)
  })
  const kinds = Object.keys(zones) as ZoneKind[]
  for (const label of ['Zone type', 'Insert after selection']) {
    expect(choices(label).map(({ value }) => value)).toEqual(kinds)
    expect(choices(label).map(({ label }) => label)).toEqual(kinds.map((kind) => zones[kind].label))
  }
  const other = kinds.find(
    (kind) => kind !== editor.profile.bands[0].kind && !choices('Zone type').find((o) => o.value === kind)?.disabled,
  )!
  pick('Zone type', other)
  expect(editor.profile.bands[0].kind).toBe(other)

  const count = editor.profile.bands.length
  const added = kinds.find((kind) => kind !== 'walk' && kind !== other)!
  pick('Insert after selection', added)
  const add = app.root.findAllByType('button').find((button) => button.children.includes('Add zone'))!
  act(() => add.props.onClick())
  expect(editor.profile.bands).toHaveLength(count + 1)
  expect(editor.profile.bands[1].kind).toBe(added)
})
