import { useCallback, useState } from 'react'
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from './ui'
import { Button, colors, Label, Pager, row, buttonBox } from './Controls'
import Download from './Download'
import Card from './Card'
import { Icon, Logo, type IconName } from './icons'
import { anchored, bounds, screen, type Frame, type AtlasModel } from './model'
import { Picker } from './Picker'
import { layoutFor } from './layout'
import { useAtlas } from './useAtlas'

type Panel = 'help' | 'places' | 'grid' | null
const sub = { fontSize: 13, color: colors.muted }
function Tip({ icon, title, copy }: { icon: IconName; title: string; copy: string }) {
  return (
    <View style={{ ...row, alignItems: 'flex-start', gap: 15, paddingVertical: 11 }}>
      <Icon name={icon} color={colors.teal} size={21} />
      <View style={{ flex: 1, gap: 5 }}>
        <Label style={{ fontWeight: '600', fontSize: 16 }}>{title}</Label>
        <Label lines={12} style={{ color: '#b5c1cf', fontWeight: '400', fontSize: 15, lineHeight: 22 }}>
          {copy}
        </Label>
      </View>
    </View>
  )
}
function Help({ model }: { model: AtlasModel }) {
  return (
    <>
      <Tip
        icon="cross"
        title="Inspect the same spot on every map"
        copy={`Hover with a mouse or slide one finger across a map. Each number describes the ${model.areaName} under the marker. On desktop, click to pin the marker and click again to release it. On touchscreens, lift your finger to keep the last location.`}
      />
      <Tip
        icon="move"
        title={'Explore ' + model.title}
        copy="Drag with a mouse or move two fingers to pan. Scroll or pinch to zoom. Choose a place from the location menu or reset to the starting view."
      />
      <Tip
        icon="expand"
        title="Change the grid"
        copy="Use Datasets to choose up to 16 maps. Expand a map for a larger view and metric definition. Switch layouts or page through the maps without losing your selection."
      />
      <Download />
      {Platform.OS === 'web' && (
        <Tip
          icon="grid"
          title="Keyboard"
          copy="Tab to a map and use the arrow keys to move. Shift moves faster. Enter pins or releases the marker. Use + and − to zoom, or 0 to reset."
        />
      )}
      <View style={{ height: 1, marginVertical: 10, backgroundColor: colors.line }} />
      <Tip icon="info" title="About the estimates" copy={model.attribution} />
      <Label lines={16} style={{ ...sub, fontSize: 14, lineHeight: 21, paddingBottom: 8 }}>
        Each color scale has its own limits. Values beyond the labels use the end colors. Gray areas and N/A indicate
        unavailable estimates. {model.limitations}
      </Label>
    </>
  )
}
type Props = { model: AtlasModel; onChange?: (ids: string[]) => void; onBack?: () => void }
function Workspace({ w, h, model, onChange, onBack }: Frame & Props) {
  const { findTract, project, locationText, metrics, places } = model
  const [selected, setSelected] = useState(model.selection)
  const [pickerOpen, setPickerOpen] = useState(false)
  const compact = w < 768,
    landscape = h < 500,
    narrow = w < 390
  const maxGrid = w >= 1000 && h >= 580 ? 4 : w >= 310 && h >= 306 ? 2 : 1
  const [layout, setLayout] = useState(0)
  const [focus, setFocus] = useState<number | null>(null)
  const [first, setFirst] = useState(0)
  const [panel, setPanel] = useState<Panel>(null)
  const max = Math.min(maxGrid, layout || maxGrid)
  const { cols, rows, start, count, page, pages, capacity } = layoutFor(selected.length, max, first, focus, h > w)
  const single = count === 1
  const gap = compact ? 8 : 12,
    pad = compact ? 10 : 20
  const headH = compact && !landscape ? 108 : landscape ? 54 : 74
  const footH = compact ? 56 : pages > 1 ? 54 : 48
  const extra = single && !landscape ? (compact ? 94 : 64) : 0
  const frame = {
    w: (w - pad * 2 - gap * (cols - 1)) / cols,
    h: Math.max(70, (h - headH - footH - extra - gap * (rows - 1)) / rows),
  }
  const { control, scene, spot, cam, point, pinned } = useAtlas(frame, model)
  const tract = findTract(point)
  const expand = useCallback(
    (index: number) => {
      const i = selected.indexOf(index)
      setFirst(i)
      if (single) {
        setFocus(null)
        if (layout === 1) setLayout(0)
      } else setFocus(i)
    },
    [layout, single, selected],
  )
  function apply(indices: number[]) {
    setSelected(indices)
    setFocus(null)
    setFirst(0)
    setLayout(0)
    setPickerOpen(false)
    onChange?.(indices.map((i) => metrics[i].id))
  }
  function setPage(p: number) {
    if (focus !== null) setFocus(p)
    setFirst(p * capacity)
  }
  const pointOutside = spot.x < 0 || spot.x > frame.w || spot.y < 0 || spot.y > frame.h
  const current = metrics[selected[start]]
  const pager = <Pager pages={pages} page={page} onPage={setPage} mobile={compact} />
  const zoom = (factor: number) => {
    const c = control.camera(),
      p = control.point()
    control.move(anchored(p, screen(p, c, frame), c.zoom * factor, frame))
  }
  const jump = (lon: number, lat: number) => {
    const p = project(lon, lat)
    control.move(bounds({ ...p, zoom: Math.max(cam.zoom, 1.4) }, frame))
    control.inspect(p, 'touch')
    setPanel(null)
  }
  const location = (
    <Button
      label="Go to a place"
      testID="location"
      size={42}
      action={() => setPanel('places')}
      style={{ gap: compact ? 6 : 9, paddingHorizontal: compact ? 2 : 7, flexShrink: 1 }}
    >
      <Icon name={pinned ? 'pin' : 'cross'} size={compact ? 17 : 19} color={colors.teal} />
      <Label style={{ fontWeight: '600', fontSize: compact ? 13 : 15 }}>
        {model.areaLabel} {tract?.name ?? '—'}
      </Label>
      {w >= 1230 && tract?.county !== model.title && <Label style={{ ...sub, fontSize: 14 }}>{tract?.county}</Label>}
      <Icon name="down" size={15} color={colors.muted} />
    </Button>
  )
  const zoomControl = (
    <View style={{ ...row, gap: compact ? 5 : 9 }}>
      <View style={buttonBox}>
        <Button
          icon="minus"
          size={compact ? 36 : 37}
          disabled={cam.zoom <= 0.65}
          label="Zoom out"
          action={() => zoom(0.8)}
        />
        <Label style={{ fontSize: 13, fontVariant: ['tabular-nums'], textAlign: 'center', minWidth: 44 }}>
          {Math.round((cam.zoom * 100) / (model.startZoom ?? 1))}%
        </Label>
        <Button
          icon="plus"
          size={compact ? 36 : 37}
          disabled={cam.zoom >= 8}
          label="Zoom in"
          action={() => zoom(1.25)}
        />
      </View>
      <Button icon="reset" size={39} style={buttonBox} label="Reset view" action={control.reset} />
    </View>
  )
  const layoutButton = (
    <Button
      icon="grid"
      label="Change grid"
      iconSize={17}
      style={{ ...buttonBox, gap: 7, paddingHorizontal: compact ? 9 : 11 }}
      size={39}
      action={() => setPanel('grid')}
    >
      {w > 940 && (
        <Label style={{ fontSize: 14, fontWeight: '600' }}>
          {cols} × {rows}
        </Label>
      )}
      {!compact && <Icon name="down" size={14} color={colors.muted} />}
    </Button>
  )
  const hint = (icon: IconName, copy: string) => (
    <View style={{ ...row, gap: 7 }}>
      <Icon name={icon} color={colors.muted} size={16} />
      <Label style={sub}>{copy}</Label>
    </View>
  )
  const actions = (
    <View style={{ ...row, gap: compact ? 4 : 10 }}>
      <Button
        label="Choose datasets"
        testID="datasets"
        icon="sliders"
        color={colors.teal}
        iconSize={17}
        style={{
          ...buttonBox,
          backgroundColor: '#12302f',
          borderColor: '#225652',
          paddingHorizontal: compact ? 9 : 13,
          gap: 7,
        }}
        size={39}
        action={() => setPickerOpen(true)}
      >
        {w >= 380 && (
          <Label style={{ fontSize: compact ? 13 : 14, fontWeight: '600', color: colors.teal }}>Datasets</Label>
        )}
        <Label style={{ fontSize: 13, fontWeight: '700', color: colors.teal }}>{selected.length}</Label>
      </Button>
      {maxGrid > 1 && layoutButton}
      {(!compact || landscape) && zoomControl}
      <Button
        icon="help"
        iconSize={21}
        label="How to use and data sources"
        action={() => setPanel('help')}
        size={39}
        color="#c6cfdb"
      />
    </View>
  )
  const headerTitle = (
    <View style={{ ...row, gap: compact ? 8 : 12 }}>
      {onBack && !compact ? (
        <Button icon="left" label="Back to projects" action={onBack} style={buttonBox} />
      ) : (
        (!compact || w >= 430) && <Logo size={compact ? 25 : 32} />
      )}
      <Label style={{ fontSize: compact ? 17 : 22, letterSpacing: -0.8, fontWeight: '700' }}>{model.title}</Label>
    </View>
  )
  const showLocation = compact ? !landscape : w >= 930
  return (
    <View style={{ flex: 1, backgroundColor: colors.base, paddingHorizontal: pad }} testID="atlas">
      <View style={{ height: headH, justifyContent: 'center' }}>
        <View style={{ ...row, justifyContent: 'space-between', height: compact && !landscape ? 54 : headH }}>
          <View style={{ ...row, gap: w >= 950 ? 18 : 10, flexShrink: 1 }}>
            {!landscape || w > 610 ? headerTitle : w >= 440 ? <Logo size={28} /> : null}
            {!compact && showLocation && (
              <>
                <View style={{ width: 1, height: 26, backgroundColor: colors.line }} />
                {location}
              </>
            )}
          </View>
          {actions}
        </View>
        {compact && !landscape && (
          <View style={{ ...row, justifyContent: 'space-between', height: 52, paddingBottom: 10 }}>
            {location}
            {zoomControl}
          </View>
        )}
      </View>
      <View style={{ gap }}>
        {Array.from({ length: rows }, (_, r) => (
          <View key={r} style={{ ...row, gap }}>
            {selected.slice(start + r * cols, start + Math.min(count, (r + 1) * cols)).map((index) => (
              <Card
                key={index}
                {...{ cam, scene, spot, control, tract, pinned, index, expand }}
                focus={single}
                hideExpand={maxGrid === 1 || selected.length === 1 || (single && capacity > 1)}
              />
            ))}
            {(r + 1) * cols > count && (
              <Button
                icon="plus"
                color={colors.teal}
                label="Add dataset"
                size={frame.h}
                style={{
                  flex: 1,
                  gap: 6,
                  backgroundColor: colors.button,
                  borderColor: '#39495a',
                  borderWidth: 1,
                  borderStyle: 'dashed',
                }}
                action={() => setPickerOpen(true)}
              >
                <Label style={{ fontSize: 13, color: colors.teal }}>Add dataset</Label>
              </Button>
            )}
          </View>
        ))}
      </View>
      {extra > 0 && (
        <View style={{ height: extra, justifyContent: 'center', gap: 4, paddingTop: 6 }}>
          <Label lines={3} style={{ fontSize: compact ? 14 : 16, lineHeight: 20 }}>
            {current.detail}
          </Label>
          <Label style={sub}>
            {current.table} · {model.period}
          </Label>
        </View>
      )}
      <View style={{ ...row, height: footH, justifyContent: 'space-between' }}>
        {pinned ? (
          <Button
            icon={pointOutside ? 'cross' : 'pin'}
            color={colors.teal}
            style={{ gap: 6 }}
            label={pointOutside ? 'Recenter selection' : 'Unpin selection'}
            action={() => (pointOutside ? control.move({ ...point, zoom: cam.zoom }) : control.release())}
          >
            <Label style={{ color: colors.teal, fontSize: 13 }}>{pointOutside ? 'Recenter' : 'Unpin selection'}</Label>
          </Button>
        ) : !showLocation ? (
          location
        ) : compact ? (
          hint('touch', narrow ? 'Slide to inspect' : 'Slide to inspect · Pinch to zoom')
        ) : (
          <View style={{ ...row, gap: 22 }}>
            {hint('mouse', 'Hover to inspect')}
            {hint('pin', 'Click to pin')}
            {(w >= 960 || pages === 1) && hint('move', 'Drag to pan')}
            {w > 1200 && hint('plus', 'Scroll to zoom')}
          </View>
        )}
        {pages > 1 && pager}
        {!compact && showLocation && (
          <View style={{ ...row, gap: 18 }}>
            {w >= 1350 && pages === 1 && (
              <Label style={{ ...sub, fontVariant: ['tabular-nums'] }}>{locationText(point)}</Label>
            )}
            <Button
              label="About the data"
              size={36}
              action={() => setPanel('help')}
              style={{ gap: 7, paddingHorizontal: 2 }}
            >
              <Label style={sub}>
                {w > 990 ? model.source + '  ·  ' : ''}
                {model.period}
              </Label>
              <Icon name="info" color={colors.muted} size={15} />
            </Button>
          </View>
        )}
      </View>
      {pickerOpen && (
        <Picker
          {...{ model, selected, tract, apply }}
          small={compact || landscape}
          close={() => setPickerOpen(false)}
        />
      )}
      {panel !== null && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setPanel(null)}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <Pressable
              accessibilityLabel="Dismiss"
              style={[StyleSheet.absoluteFill, { backgroundColor: '#03070dc9' }]}
              onPress={() => setPanel(null)}
            />
            <View
              style={{
                width: '100%',
                maxWidth: panel === 'grid' ? 370 : 480,
                maxHeight: '90%',
                backgroundColor: '#141b25',
                borderRadius: 16,
                borderColor: '#323d4a',
                borderWidth: 1,
                padding: 18,
              }}
            >
              <View style={{ ...row, justifyContent: 'space-between', marginBottom: 10 }}>
                <Label style={{ fontSize: 21, fontWeight: '700', letterSpacing: -0.6 }}>
                  {panel === 'places' ? 'Go to a place' : panel === 'grid' ? 'Map layout' : 'Using linked maps'}
                </Label>
                <Button icon="close" label="Close" style={buttonBox} action={() => setPanel(null)} />
              </View>
              <ScrollView contentContainerStyle={{ gap: 5, paddingRight: 4 }}>
                {panel === 'help' ? (
                  <Help model={model} />
                ) : panel === 'places' ? (
                  <>
                    <Label style={{ ...sub, marginBottom: 8 }}>
                      {tract?.county ?? model.title} · {locationText(point)}
                    </Label>
                    {places.map(([name, x, y]) => (
                      <Button
                        key={name}
                        label={name}
                        action={() => jump(x, y)}
                        style={{ height: 44, gap: 12, justifyContent: 'flex-start', paddingHorizontal: 8 }}
                      >
                        <Icon name="marker" size={18} color={colors.teal} />
                        <Label style={{ fontSize: 16 }}>{name}</Label>
                      </Button>
                    ))}
                  </>
                ) : (
                  [4, 2, 1]
                    .filter((g) => g <= maxGrid)
                    .map((g) => (
                      <Button
                        key={g}
                        label={g + ' by ' + g}
                        action={() => {
                          setFirst(start)
                          setFocus(null)
                          setLayout(g === maxGrid ? 0 : g)
                          setPanel(null)
                        }}
                        style={{
                          height: 56,
                          justifyContent: 'space-between',
                          paddingHorizontal: 12,
                          backgroundColor: g === (focus !== null ? 1 : max) ? '#1a3337' : '#1c2430',
                        }}
                      >
                        <Label style={{ fontSize: 16, fontWeight: '600' }}>
                          {g} × {g}
                        </Label>
                        <Label
                          style={{ fontSize: 15, color: g === (focus !== null ? 1 : max) ? colors.teal : '#c5ccd6' }}
                        >
                          {g === 1 ? 'Single map' : 'Up to ' + g * g + ' maps'}
                        </Label>
                        <Icon name="check" color={g === (focus !== null ? 1 : max) ? colors.teal : 'transparent'} />
                      </Button>
                    ))
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  )
}

export default function Atlas(props: Props) {
  const [size, setSize] = useState<Frame>({ w: 0, h: 0 })
  return (
    <View
      style={{ flex: 1, height: '100%', width: '100%', backgroundColor: colors.base, overflow: 'hidden' }}
      onLayout={({ nativeEvent: { layout } }) => setSize({ w: layout.width, h: layout.height })}
    >
      {size.w > 0 && size.h > 0 && <Workspace {...props} {...size} />}
    </View>
  )
}
