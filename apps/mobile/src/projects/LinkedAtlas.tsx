import { Button, FieldGroup, Host, RNHostView, ListItem, Row, Spacer, Text } from '@expo/ui'
import { Form } from '../components/native/Form'
import { useState } from 'react'
import { Alert, Share, ScrollView, Text as Caption, View, useWindowDimensions } from 'react-native'
import { type AtlasModel, format, screen, withDatasets } from '@pgmaps/atlas/model'
import { useAtlas } from '../../../../standalone/atlas/src/useAtlas'
import { layoutFor } from '../../../../standalone/atlas/src/layout'
import { MapArt, Shade } from '../../../../standalone/atlas/src/Art.native'
import { legendProps } from '../../../../standalone/atlas/src/drawing'
import Input from '../../../../standalone/atlas/src/Input.native'
import { useTheme } from '../components/theme'
import { buttonLabel } from '../components/native/buttonLabel'
import { ChapterStep } from '../components/native/ChapterStep'
import { ContentButton } from '../components/native/ContentButton'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'

import { SITE, webPath } from '@/lib/mapApps/links'
import { AtlasTable } from './AtlasTable'

function Datasets({
  model,
  initial,
  done,
}: {
  model: AtlasModel
  initial: number[]
  done: (selection?: number[]) => void
}) {
  const theme = useTheme()
  const [draft, set] = useState(initial)
  return (
    <View style={{ flex: 1 }}>
      <Host matchContents={{ vertical: true }} seedColor={theme.tint}>
        <Row style={{ paddingHorizontal: 12 }}>
          <Button variant="text" label="Cancel" onPress={() => done()} />
          <Spacer flexible />
          <Button
            variant="text"
            label={'Apply (' + draft.length + ')'}
            disabled={!draft.length}
            onPress={() => done(draft)}
          />
        </Row>
      </Host>
      <Host style={{ flex: 1 }} seedColor={theme.tint}>
        <Form>
          <FieldGroup.Section title="Select up to 16 datasets">
            {model.metrics.map((m, i) => {
              const checked = draft.includes(i)
              return (
                <ListItem
                  key={m.id}
                  trailing={checked ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                  supportingText={<Text>{m.detail}</Text>}
                  onPress={
                    !checked && draft.length >= 16
                      ? undefined
                      : () => set((prev) => (prev.includes(i) ? prev.filter((n) => n !== i) : [...prev, i]))
                  }
                >
                  {m.title}
                </ListItem>
              )
            })}
          </FieldGroup.Section>
        </Form>
      </Host>
    </View>
  )
}

const gap = 6
const caption = { numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: 1.35 }
export function LinkedAtlas({
  model,
  slug,
  onChange,
}: {
  model: AtlasModel
  slug?: string
  onChange: (ids: string[]) => void
}) {
  const theme = useTheme()
  const [selected, select] = useState(model.selection)
  const [table, showTable] = useState(false)
  const [picking, pick] = useState(false)
  const [first, setFirst] = useState(0)
  const [focus, expand] = useState<number | null>(null)
  const [{ w, h }, measure] = useState({ w: 350, h: 460 })
  const { cols, rows, start, count, page, pages, capacity } = layoutFor(selected.length, 2, first, focus, h > w)
  const narrow = h / rows < 155
  const captionHeight = narrow ? 44 : 64
  const frame = {
    w: Math.floor((w - gap * (cols - 1)) / cols),
    h: Math.max(1, Math.floor((h - gap * (rows - 1)) / rows) - captionHeight),
  }
  const { cam, scene, point, control, spot, zoom } = useAtlas(frame, model)
  const tract = model.findTract(point)
  const { x, y } = screen(scene.cam, cam, frame)
  const go = (offset: number) => {
    const next = start + offset * capacity
    setFirst(next)
    if (focus !== null) expand(next)
  }
  const metric = focus === null ? null : model.metrics[selected[focus]]
  const { fontScale } = useWindowDimensions()
  function share() {
    if (!slug) return
    const selection = withDatasets(
      new URLSearchParams(),
      selected.map((i) => model.metrics[i].id),
      [],
    ).toString()
    const url = SITE + webPath({ id: 'projects', project: slug, selection })
    void Share.share({ message: url }).catch(() => Alert.alert('Could not share this comparison'))
  }
  if (table)
    return (
      <AtlasTable
        model={model}
        selected={selected}
        done={(p) => {
          if (p) {
            control.move({ ...p, zoom: Math.max(control.camera().zoom, model.startZoom ?? 1) })
            control.inspect(p, 'touch')
            control.inspect(p, 'pin')
          }
          showTable(false)
        }}
      />
    )
  if (picking)
    return (
      <Datasets
        initial={selected}
        model={model}
        done={(next) => {
          if (next?.length) {
            select(next)
            onChange(next.map((i) => model.metrics[i].id))
            expand(null)
            setFirst(0)
          }
          pick(false)
        }}
      />
    )
  return (
    <View style={{ flex: 1, paddingHorizontal: 10 }}>
      <Host matchContents={{ vertical: true }} seedColor={theme.tint}>
        <Row spacing={6} style={{ paddingVertical: 4 }}>
          <Button label="Datasets" variant="outlined" onPress={() => pick(true)} />
          <Button label="Table" variant="outlined" onPress={() => showTable(true)} />
          {slug ? <Button label="Share" variant="text" onPress={share} /> : null}
          <Spacer flexible />
          <Button
            label="−"
            modifiers={[buttonLabel('Zoom out')]}
            variant="outlined"
            disabled={!zoom.canZoomOut}
            onPress={zoom.out}
          />
          <Button
            label="+"
            modifiers={[buttonLabel('Zoom in')]}
            variant="outlined"
            disabled={!zoom.canZoomIn}
            onPress={zoom.in}
          />
        </Row>
      </Host>
      <Caption {...caption} style={{ color: theme.secondaryLabel, textAlign: 'center', marginBottom: 6 }}>
        {(tract ? model.areaLabel + ' ' + tract.name : 'Slide on a map to compare areas') + ' · ' + zoom.label}
      </Caption>
      <View
        onLayout={({ nativeEvent: { layout: l } }) => measure({ w: l.width, h: l.height })}
        style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap, overflow: 'hidden' }}
      >
        {selected.slice(start, start + count).map((index, i) => {
          const m = model.metrics[index]
          const value = format(m, tract?.values[index] ?? null)
          const legend = legendProps(m, focus !== null, true)
          return (
            <View
              key={m.id}
              style={{ width: frame.w, backgroundColor: theme.tableHeader, borderRadius: 10, overflow: 'hidden' }}
            >
              <Host style={{ height: captionHeight }} seedColor={theme.tint}>
                <ContentButton
                  label={(metric ? 'Collapse ' : 'Expand ') + m.title + ', ' + value + ', ' + legend.description}
                  onPress={() => {
                    setFirst(start + i)
                    expand(metric ? null : start + i)
                  }}
                >
                  <RNHostView>
                    <View
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      style={{ height: captionHeight, width: frame.w, paddingHorizontal: 8, justifyContent: 'center' }}
                    >
                      <Caption {...caption} style={{ fontSize: 14, color: theme.tint, fontWeight: '600' }}>
                        {(metric ? '↙ ' : '↗ ') + m.title}
                      </Caption>
                      <Caption
                        {...caption}
                        style={{ fontSize: narrow ? 13 : 17, color: theme.label, fontWeight: '600' }}
                      >
                        {value}
                      </Caption>
                      {!narrow ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Caption {...caption} style={{ fontSize: 10, color: theme.secondaryLabel }}>
                            {legend.minLabel}
                          </Caption>
                          {/* Android's SVG keeps its first width when a card grows: draw it again at each width. */}
                          <View key={frame.w} style={{ flex: 1, height: 5 }}>
                            <Shade colors={legend.colors} />
                          </View>
                          <Caption {...caption} style={{ fontSize: 10, color: theme.secondaryLabel }}>
                            {legend.maxLabel}
                          </Caption>
                        </View>
                      ) : null}
                    </View>
                  </RNHostView>
                </ContentButton>
              </Host>
              <View style={{ width: frame.w, height: frame.h, overflow: 'hidden' }}>
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: scene.width,
                    height: scene.height,
                    left: 0,
                    top: 0,
                    transform: [
                      { translateX: x - scene.width / 2 },
                      { translateY: y - scene.height / 2 },
                      { scale: cam.zoom / scene.cam.zoom },
                    ],
                  }}
                >
                  <MapArt scene={scene} index={index} />
                </View>
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: spot.x - 7,
                    top: spot.y - 7,
                    width: 14,
                    height: 14,
                    borderRadius: 7,
                    borderWidth: 2,
                    borderColor: theme.card,
                    backgroundColor: theme.tint,
                  }}
                />
                <Input control={control} label={m.title} />
              </View>
            </View>
          )
        })}
      </View>
      {metric ? (
        <ScrollView key={metric.id} style={{ maxHeight: Math.min(115, Math.max(60, 80 * fontScale)) }}>
          <Caption selectable style={{ color: theme.label, fontWeight: '600' }}>
            {metric.title}
          </Caption>
          <Caption selectable style={{ color: theme.secondaryLabel }}>
            {[metric.detail, metric.table, model.attribution, model.limitations].filter(Boolean).join('\n')}
          </Caption>
        </ScrollView>
      ) : null}
      {pages > 1 ? (
        <Host matchContents={{ vertical: true }} seedColor={theme.tint}>
          <Row alignment="center">
            <ChapterStep direction="previous" subject="page" disabled={page === 0} onPress={() => go(-1)} />
            <Spacer flexible />
            <Text>{page + 1 + ' / ' + pages}</Text>
            <Spacer flexible />
            <ChapterStep direction="next" subject="page" disabled={page + 1 === pages} onPress={() => go(1)} />
          </Row>
        </Host>
      ) : null}
    </View>
  )
}
