import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { CheckboxField, NumberField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StackedShareBar } from '@/components/ui/share-bars'
import { ToolDisclosure } from '@/components/ui/tool-section'
import { importRetentionAreas } from '../imports'
import type { PatchMethods } from './usePatchMethods'

const hectares = (v: number) => v.toFixed(2) + ' ha'

export function HabitatReview({ methods: m }: { methods: PatchMethods }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string>()
  const [reading, setReading] = useState(false)
  const { answer, habitat } = m
  const ground = answer?.ground
  async function open(file: File) {
    setError(undefined)
    setReading(true)
    try {
      const areas = importRetentionAreas([], JSON.parse(await file.text()), file.name)
      if (input.current) m.setHabitat({ name: file.name, areas: areas.map((a) => a.geometry), protect: false })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the habitat polygons.')
    } finally {
      setReading(false)
    }
  }
  return (
    <>
      <NumberField
        label="Distance from openings (m)"
        min={0}
        max={500}
        value={m.edge}
        updateOn="commit"
        onValueChange={(v) => m.setEdge(Math.max(0, Math.min(500, v)))}
      />
      <ToolDisclosure
        label="Habitat and retention"
        summary={habitat?.name ?? 'Whole window'}
        help="Use WGS84 GeoJSON polygons for a local habitat screen or reuse plan retention areas. Overlapping polygons count once. The window extends 500 m around all block shapes. Amber marks the edge zone and green the interior. Verify habitat and retained trees in the field. This comparison leaves the plan and its assessments unchanged."
      >
        <div className="flex flex-wrap gap-1">
          <input
            className="hidden"
            type="file"
            ref={input}
            aria-label="Habitat GeoJSON"
            accept=".json,.geojson"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void open(file)
              event.target.value = ''
            }}
          />
          <Button variant="outline" size="xs" disabled={reading} onClick={() => input.current?.click()}>
            {reading ? 'Reading…' : 'Load habitat GeoJSON'}
          </Button>
          {!!m.retention?.length && !m.usePlanHabitat && (
            <Button
              size="xs"
              variant="outline"
              disabled={reading}
              onClick={() => {
                setError(undefined)
                m.setHabitat('plan')
              }}
            >
              Use plan retention
            </Button>
          )}
          {habitat && (
            <Button
              size="xs"
              variant="outline"
              disabled={reading}
              onClick={() => {
                setError(undefined)
                m.setHabitat(undefined)
              }}
            >
              Whole window
            </Button>
          )}
        </div>
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {habitat && (
          <>
            <p className="break-words">
              {habitat.name} · {habitat.areas.length} {habitat.areas.length === 1 ? 'feature' : 'features'}
            </p>
            <CheckboxField
              label="Retain mapped areas inside this block"
              checked={habitat.protect}
              onCheckedChange={m.setProtect}
              description="For this edge comparison only. Other openings still remove covered ground."
            />
          </>
        )}
      </ToolDisclosure>
      {answer?.groundError && <InlineAlert tone="error">{answer.groundError}</InlineAlert>}
      {ground && (
        <div className="space-y-2 tabular-nums" data-testid="ground-results">
          <p>
            {habitat ? 'Mapped habitat' : 'Study window'} · {hectares(ground.studyHa)}
            {habitat && ' of ' + hectares(ground.windowHa)}
          </p>
          {ground.withinBlock !== null && ground.blockHa !== null && (
            <p>
              Inside block · {hectares(ground.withinBlock)} of {hectares(ground.blockHa)} (
              {((100 * ground.withinBlock) / ground.blockHa).toFixed(1)}%)
            </p>
          )}
          {(
            [
              ['Without', ground.before],
              ['With', ground.after],
            ] as const
          ).map(([label, r]) => (
            <FigureMenu
              className="space-y-1"
              key={label}
              build={() =>
                plots.bars(
                  label + ' habitat',
                  'ha',
                  ['Opening', 'Edge', 'Interior'],
                  [{ name: 'Area', values: [r.openingHa, r.edgeHa, r.ha], colors: ['#94a3b8', '#df8926', '#15835e'] }],
                  false,
                  undefined,
                  true,
                )
              }
            >
              <p>
                <strong>{label}</strong> · {hectares(r.ha)} in {r.pieces} {r.pieces === 1 ? 'piece' : 'pieces'}
              </p>

              <StackedShareBar
                aria-label={label + ' block, opening, edge and interior areas'}
                total={ground.studyHa}
                segments={[
                  { key: 'open', value: r.openingHa, color: '#94a3b8', title: hectares(r.openingHa) + ' in openings' },
                  { key: 'edge', value: r.edgeHa, color: '#df8926', title: hectares(r.edgeHa) + ' near openings' },
                  { key: 'core', value: r.ha, color: '#15835e', title: hectares(r.ha) + ' beyond edges' },
                ]}
              />
              <p className="text-2xs text-muted-foreground">
                {hectares(r.openingHa)} open · {hectares(r.edgeHa)} near openings · {r.edgeM.toFixed(0)} m exposed
              </p>
            </FigureMenu>
          ))}
          <p className="font-medium">Interior loss · {hectares(Math.max(0, ground.before.ha - ground.after.ha))}</p>
        </div>
      )}
    </>
  )
}
