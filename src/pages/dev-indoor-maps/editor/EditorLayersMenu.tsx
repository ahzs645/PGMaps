import { useId } from 'react'
import { useAtom } from '@effect/atom-react'
import { Layers, RotateCcw } from 'lucide-react'
import { BaseMapGroup, LayerSwitchGroup, LayersHideAllButton } from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { cn } from '@/lib/utils'
import { editorLayersAtom, layersOpenAtom } from '../state/editorView'
import {
  editorLayers,
  FAINTEST,
  layerNeeded,
  layersChanged,
  layerShown,
  plainLayers,
  switchLayer,
  type EditorLayer,
} from './layers'
import type { EditorStep } from './steps'

const list = Object.keys(editorLayers) as EditorLayer[]
const percent = (value: number) => Math.round(value * 100) + '%'

/** What the editor shows on the map, and how solid the buildings are. */
export default function EditorLayersMenu({ step, className }: { step: EditorStep; className?: string }) {
  const [choices, setChoices] = useAtom(editorLayersAtom)
  const [open, setOpen] = useAtom(layersOpenAtom)
  const free = list.filter((layer) => !layerNeeded(step, layer))
  const changed = layersChanged(choices)
  // Its own legend has the layers of the campus plan.
  const plan = step === 'plan'
  return (
    <ToolbarPopover
      label="Layers"
      icon={<Layers className="size-4" />}
      caption={<span className="max-sm:hidden">Layers</span>}
      open={open}
      onOpenChange={setOpen}
      align="start"
      width={296}
      buttonSize="sm"
      variant="outline"
      buttonClassName={cn('h-auto', className)}
    >
      <div className="space-y-3 p-1" data-testid="editor-layers">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Layers</h2>
          <span className="flex items-center">
            {changed && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Back to the usual layers"
                title="Back to the usual layers"
                onClick={() => setChoices(plainLayers)}
              >
                <RotateCcw />
              </Button>
            )}
            {!plan && (
              <LayersHideAllButton
                shown={free.some((layer) => layerShown(choices, step, layer))}
                hideTitle="Hide everything this step does not need"
                showTitle="Show everything"
                // One change, so that each row does not start from the one before it.
                onToggle={(on) => setChoices(free.reduce((all, layer) => switchLayer(all, layer, on), choices))}
              />
            )}
          </span>
        </div>
        <ul aria-label="Layers" className="space-y-0.5">
          {!plan && (
            <LayerSwitchGroup
              name="On the map"
              icon={<Layers className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              layers={list.map((layer) => ({
                key: layer,
                ...editorLayers[layer],
                visible: layerShown(choices, step, layer),
                unavailable: layerNeeded(step, layer) ? 'This step works on them, so they stay on.' : undefined,
                status: layerNeeded(step, layer) ? 'Always on here' : undefined,
                onVisibleChange: (on) => setChoices(switchLayer(choices, layer, on)),
              }))}
            />
          )}
          <BaseMapGroup
            basemap={{
              value: choices.base,
              options: [
                { value: 'map', label: 'Map' },
                { value: 'satellite', label: 'Satellite photo' },
              ],
              onChange: (base) => setChoices({ ...choices, base: base === 'satellite' ? base : 'map' }),
            }}
          />
        </ul>
        {!plan && (
          <Strength label="Floor" value={choices.floor} onChange={(floor) => setChoices({ ...choices, floor })} />
        )}
        <Strength
          label={plan ? 'Areas and buildings of the plan' : 'Outside of the buildings'}
          value={choices.outside}
          onChange={(outside) => setChoices({ ...choices, outside })}
        />
        <p className="text-xs text-muted-foreground">
          Slide left to see through. Only you see this, and this browser remembers it.
        </p>
      </div>
    </ToolbarPopover>
  )
}

function Strength({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const id = useId()
  return (
    <div className="space-y-1.5 px-1">
      <div className="flex justify-between gap-2 text-xs">
        <span id={id}>{label}</span>
        <span className="tabular-nums text-muted-foreground">{percent(value)}</span>
      </div>
      <Slider
        aria-labelledby={id}
        min={FAINTEST}
        max={1}
        step={0.05}
        value={[value]}
        formatValue={percent}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  )
}
