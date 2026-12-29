import { ShareFigure } from './ShareFigure'
import { seriesFigure } from '@/lib/mapApps/seriesFigure'
import { FieldGroup, RNHostView, Slider, Text } from '@expo/ui'
import { useState, type ReactElement } from 'react'
import { Pressable, View, Text as Label } from 'react-native'
import type { Reading } from '@/lib/mapApps/insights'
import { useTheme } from '../components/theme'

type Props = {
  /** Discrete categories use the labelled bars. Only a continuous series needs a slider. */
  categorical?: boolean
  dates: string[]
  first: Reading[]
  second?: Reading[]
  names: string[]
  unit: string
  title: string
  minimum?: number
  maximum?: number
  initial?: number
  control?: ReactElement
  index?: number
  onSelect?(index: number): void
  caption?: string
}
export const formatReading = (v: Reading, unit: string) =>
  v == null ? 'No reading' : [v.toLocaleString(undefined, { maximumFractionDigits: 2 }), unit].filter(Boolean).join(' ')

/** Both series share a scale and a cursor. A missing reading never draws a zero. */
export function SeriesChart({
  dates,
  categorical,
  first,
  second,
  names,
  unit,
  title,
  minimum,
  maximum,
  initial,
  caption,
  control,
  index,
  onSelect,
}: Props) {
  const theme = useTheme()
  const [cursor, select] = useState<number>()
  const end = dates.length - 1
  const i = Math.max(0, Math.min(index ?? cursor ?? initial ?? end, end))
  function choose(n: number) {
    if (index === undefined) select(n)
    onSelect?.(n)
  }
  const rows = second ? [first, second] : [first]
  const values = rows.flat().filter((v): v is number => v !== null)
  if (!dates.length || !values.length)
    return (
      <FieldGroup.Section title={title}>
        {control}
        <Text>No readings for this period.</Text>
      </FieldGroup.Section>
    )
  const min = minimum ?? Math.min(0, ...values),
    max = maximum ?? Math.max(0, ...values)
  const span = max - min || 1
  const colors = [theme.tint, theme.dark ? '#ffb87c' : '#b84910']
  const h = 82
  return (
    <FieldGroup.Section title={control ? undefined : title}>
      {control}
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ paddingVertical: 4, gap: 5 }}>
          <Label style={{ fontSize: 14, fontWeight: '600', color: theme.label }} accessibilityLiveRegion="polite">
            {dates[i]}
          </Label>
          {rows.map((row, k) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ height: 9, width: 9, borderRadius: 5, backgroundColor: colors[k] }} />
              <Label numberOfLines={1} style={{ flex: 1, color: theme.label, fontSize: 13 }}>
                {names[k]}
              </Label>
              <Label style={{ fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors[k] }}>
                {formatReading(row[i], unit)}
              </Label>
            </View>
          ))}
          <View
            style={{ height: h, marginTop: 5, flexDirection: 'row', borderBottomWidth: 1, borderColor: theme.outline }}
          >
            {[0, 0.5].map((ratio) => (
              <View
                key={ratio}
                style={{
                  position: 'absolute',
                  top: h * ratio,
                  left: 0,
                  right: 0,
                  borderTopWidth: 1,
                  borderColor: theme.outline,
                  opacity: 0.55,
                }}
              />
            ))}
            {dates.map((date, j) => (
              <Pressable
                key={j}
                testID={'chart-bar-' + j}
                accessibilityRole="button"
                accessibilityState={{ selected: j === i }}
                accessibilityLabel={[date, ...rows.map((r, k) => names[k] + ' ' + formatReading(r[j], unit))].join(
                  ', ',
                )}
                onPress={() => choose(j)}
                style={{
                  flex: 1,
                  paddingHorizontal: dates.length < 20 ? 2 : 0.5,
                  flexDirection: 'row',
                  borderRadius: 4,
                  backgroundColor: j === i ? theme.outline : undefined,
                }}
              >
                {rows.map((row, k) => {
                  const v = row[j]
                  return (
                    <View key={k} style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
                      {v != null ? (
                        <View
                          style={{
                            width: '100%',
                            maxWidth: 40,
                            height: Math.max(2, (Math.abs(v - (minimum ?? 0)) / span) * h),
                            bottom: minimum !== undefined ? 0 : ((Math.min(0, v) - min) / span) * h,
                            backgroundColor: colors[k],
                            opacity: j === i ? 1 : 0.5,
                            borderTopLeftRadius: 3,
                            borderTopRightRadius: 3,
                          }}
                        />
                      ) : null}
                    </View>
                  )
                })}
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            {dates.length === 3 && dates.every((label) => label.length <= 11) ? (
              dates.map((label, j) => (
                <Label
                  key={j}
                  style={{
                    flex: 1,
                    textAlign: 'center',
                    color: j === i ? theme.label : theme.secondaryLabel,
                    fontSize: 12,
                    fontWeight: j === i ? '600' : '400',
                  }}
                >
                  {label}
                </Label>
              ))
            ) : (
              <>
                <Label style={{ color: theme.secondaryLabel, fontSize: 12 }}>{dates[0]}</Label>
                {end > 0 ? <Label style={{ color: theme.secondaryLabel, fontSize: 12 }}>{dates[end]}</Label> : null}
              </>
            )}
          </View>
        </View>
      </RNHostView>
      {!categorical && end > 0 ? (
        <Slider
          testID="chart-timeline"
          value={i}
          min={0}
          max={end}
          step={1}
          onValueChange={(v) => choose(Math.round(v))}
        />
      ) : null}
      <ShareFigure build={() => seriesFigure(title, unit, dates, names, rows, categorical, i)} />
      {caption ? (
        <FieldGroup.SectionFooter>
          <Text>{caption}</Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
  )
}
