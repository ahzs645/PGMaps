import { Box, Camera, Check, Layers, Lock, LockOpen, Map, Plus, RefreshCw, Sun, Trash2 } from 'lucide-react'
import {
  LayerSwitchGroup,
  LayerListProvider,
  LayersHideAllButton,
  setLayersShown,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { layerNames, type Group, type Layer } from './model'
import { nextId } from './items'
import { Section, Hint, NameField } from './Fields'
import type { Diagram } from './useDiagram'

export function Views({ d }: { d: Diagram }) {
  const { views } = d.p
  function save(index?: number) {
    const pose = d.viewer.current?.getPose()
    if (!pose) return
    let n = views.length + 1
    while (views.some((v) => v.name === 'View ' + n)) n++
    d.patch({
      views:
        index == null
          ? [...views, { name: 'View ' + n, pose }]
          : views.map((v, i) => (i === index ? { ...v, pose } : v)),
    })
  }
  return (
    <>
      <Section title="Camera">
        <div className="sd-pair">
          {(
            [
              ['fit', 'Fit site'],
              ['top', 'Plan'],
              ['front', 'Elevation'],
              ['iso', 'Isometric'],
              ['projection', 'Projection'],
            ] as const
          ).map(([key, name]) => (
            <Button
              key={key}
              size="sm"
              variant="outline"
              disabled={d.flat && key !== 'fit' && key !== 'top'}
              onClick={() => d.viewer.current?.action(key)}
            >
              {name}
            </Button>
          ))}
          <Button
            size="sm"
            disabled={d.flat}
            variant={d.orbit ? 'secondary' : 'outline'}
            onClick={() => d.spin(!d.orbit)}
          >
            {d.orbit ? 'Stop orbit' : 'Orbit'}
          </Button>
        </div>
      </Section>
      <Section title="Saved views">
        <Button size="sm" onClick={() => save()} disabled={views.length >= 50}>
          <Camera /> Save current view
        </Button>
        <Hint>Save a camera angle and zoom for this site. Switch between views without changing the study time.</Hint>
        {views.map((view, i) => (
          <div className="sd-row" key={i}>
            <Button
              size="icon-sm"
              variant="outline"
              title={'Go to ' + view.name}
              aria-label={'Go to ' + view.name}
              onClick={() => {
                d.spin(false)
                d.viewer.current?.setPose(view.pose)
              }}
            >
              <Camera />
            </Button>
            <NameField
              name={view.name}
              label="View name"
              others={views.map((v) => v.name)}
              change={(name) => d.patch({ views: views.map((v, j) => (j === i ? { ...v, name } : v)) })}
            />
            <Button size="icon-sm" variant="ghost" title="Update view" aria-label="Update view" onClick={() => save(i)}>
              <RefreshCw />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              title="Delete view"
              aria-label="Delete view"
              onClick={() => d.patch({ views: views.filter((_, j) => i !== j) })}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </Section>
    </>
  )
}
export function LayerManager({ d }: { d: Diagram }) {
  const { p, group: g } = d
  const layers = (keys: Layer[]): MapLayerSwitch[] =>
    keys.map((key) => ({
      key,
      name: layerNames[key],
      description: layerNames[key],
      visible: p.style.show[key],
      alone: key === 'contours' && p.site.source === 'world',
      onVisibleChange: (visible) =>
        d.change(
          (old) => ({ ...old, style: { ...old.style, show: { ...old.style.show, [key]: visible } } }),
          'visibility',
        ),
    }))
  function update(id: string, values: Partial<Group>) {
    d.change((old) => ({ ...old, groups: old.groups.map((g) => (g.id === id ? { ...g, ...values } : g)) }), 'layers')
  }
  const groups: MapLayerSwitch[] = p.groups.map((g) => ({
    key: g.id,
    name: g.name,
    description: g.locked ? 'Locked layer' : 'Object layer',
    visible: g.visible,
    status: String(p.items.filter((i) => i.group === g.id).length),
    onVisibleChange: (visible) => update(g.id, { visible }),
  }))
  const context = layers([
    'buildings',
    'trees',
    'roads',
    'water',
    'parks',
    'landUse',
    'contours',
    ...(p.site.source === 'city' ? (['zones', 'flood', 'lights', 'mains'] as Layer[]) : []),
  ])
  const analysis = layers(['sun', 'wind', 'compass', 'rings', 'labels', 'grid', 'axes', 'hours', 'dome', 'objects'])
  const all = [...groups, ...context, ...analysis]
  function add() {
    let n = p.groups.length + 1
    while (p.groups.some((g) => g.name === 'Layer ' + n)) n++
    const group = { id: nextId(), name: 'Layer ' + n, visible: true, locked: false }
    d.patch({ groups: [...p.groups, group] })
    d.chooseGroup(group.id)
  }
  function remove() {
    const groups = p.groups.filter((v) => v.id !== g.id)
    if (!groups.length) return
    d.patch({ groups, items: p.items.map((i) => (i.group === g.id ? { ...i, group: groups[0].id } : i)) })
    d.chooseGroup(groups[0].id)
  }
  return (
    <>
      <Section
        title="Active object layer"
        after={
          <Button size="xs" variant="outline" onClick={add} disabled={p.groups.length >= 50}>
            <Plus /> New layer
          </Button>
        }
      >
        <StyledSelect aria-label="Active layer" value={g.id} onValueChange={d.chooseGroup}>
          {p.groups.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </StyledSelect>
        <div className="sd-row">
          <NameField
            label="Layer name"
            name={g.name}
            others={p.groups.map((v) => v.name)}
            change={(name) => update(g.id, { name })}
          />
          <Button
            size="icon-sm"
            variant="outline"
            aria-pressed={g.locked}
            aria-label={g.locked ? 'Unlock layer' : 'Lock layer'}
            title={g.locked ? 'Unlock layer' : 'Lock layer'}
            onClick={() => update(g.id, { locked: !g.locked })}
          >
            {g.locked ? <Lock /> : <LockOpen />}
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Delete layer"
            title="Delete layer"
            disabled={p.groups.length === 1 || g.locked}
            onClick={remove}
          >
            <Trash2 />
          </Button>
        </div>
        <Hint>New items go on the active layer. Removing a layer moves its contents to the first remaining layer.</Hint>
        <div className="sd-buttons">
          <Button
            size="xs"
            variant="outline"
            disabled={g.locked || !g.visible || !p.items.some((i) => i.group === g.id)}
            onClick={() => d.selectGroup(g.id)}
          >
            Select layer
          </Button>
          <Button size="xs" variant="outline" disabled={p.groups.length < 2} onClick={() => d.showGroups(g.id)}>
            Isolate layer
          </Button>
          <Button size="xs" variant="outline" onClick={() => d.showGroups()}>
            Show all objects
          </Button>
        </div>
        <Button size="sm" variant="outline" onClick={() => d.panelAt('objects')}>
          <Check /> Edit objects
        </Button>
      </Section>
      <Section
        title="Layers"
        after={
          <LayersHideAllButton
            shown={all.some((l) => l.visible)}
            onToggle={(visible) => setLayersShown(all, visible)}
            showTitle="Show diagram layers"
            hideTitle="Hide diagram layers"
          />
        }
      >
        <LayerListProvider value={all}>
          <ul className="rounded-md border p-1" aria-label="Diagram layers">
            <LayerSwitchGroup name="Object layers" icon={<Layers size={16} />} layers={groups} />
            <LayerSwitchGroup name="Site context" icon={<Map size={16} />} layers={context} />
            <LayerSwitchGroup name="Analysis & labels" icon={<Sun size={16} />} layers={analysis} />
          </ul>
        </LayerListProvider>
      </Section>
      <Section title="Select an object">
        {p.items.length === 0 && <Hint>Add a shape, symbol or drawing in Objects.</Hint>}
        {p.items.map((i) => (
          <Button
            key={i.id}
            size="sm"
            variant="outline"
            disabled={!p.groups.some((g) => g.id === i.group && g.visible && !g.locked)}
            onClick={() => d.pick({ kind: 'items', ids: [i.id] })}
          >
            <Box />
            <span className="truncate">{i.name}</span>
          </Button>
        ))}
      </Section>
    </>
  )
}
