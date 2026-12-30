import { useId } from 'react'
import { useAtom } from '@effect/atom-react'
import { Building2, Layers, RotateCcw, SquareStack } from 'lucide-react'
import { BaseMapGroup, LayerSwitchGroup, LayersHideAllButton } from '@/components/map-layers/LayerTree'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { cn } from '@/lib/utils'
import { editorLayersAtom, layersOpenAtom } from '../state/editorView'
import {
  editorLayers,
  FAINTEST,
  insideLayers,
  layerNeeded,
  layersChanged,
  layerShown,
  outdoorLayers,
  plainLayers,
  switchLayer,
  type EditorLayer,
} from './layers'
import type { EditorStep } from './steps'

const percent = (value: number) => Math.round(value * 100) + '%'

/** What the editor shows on the map, and how solid the buildings are. */
export default function EditorLayersMenu({
  step,
  floor,
  className,
}: {
  step: EditorStep
  /** A floor can also be opened by picking it, and is then closed here. */
  floor: { open: boolean; onOpen: (open: boolean) => void }
  className?: string
}) {
  const [choices, setChoices] = useAtom(editorLayersAtom)
  const [open, setOpen] = useAtom(layersOpenAtom)
  // An open floor takes the buildings apart, so it is not part of showing everything.
  const free = [...outdoorLayers, ...insideLayers].filter((layer) => layer !== 'floors' && !layerNeeded(step, layer))
  const changed = layersChanged(choices) || floor.open
  const visible = (layer: EditorLayer) => (layer === 'floors' ? floor.open : layerShown(choices, step, layer))
  function change(layer: EditorLayer, on: boolean) {
    // Each from what the one before it left: a group switches its rows one by one.
    setChoices((now) => switchLayer(now, layer, on))
    if (layer === 'floors') floor.onOpen(on)
  }
  const rows = (layers: readonly EditorLayer[]) =>
    layers.map((layer) => ({
      key: layer,
      ...editorLayers[layer],
      visible: visible(layer),
      unavailable: layerNeeded(step, layer) ? 'This step works on them, so they stay on.' : undefined,
      status: layerNeeded(step, layer) ? 'Always on here' : undefined,
      onVisibleChange: (on: boolean) => change(layer, on),
    }))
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
      <div className="space-y-3 p-3" data-testid="editor-layers">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Layers</h2>
          <span className="flex items-center">
            {changed && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Back to the usual layers"
                title="Back to the usual layers"
                onClick={() => {
                  setChoices(plainLayers)
                  floor.onOpen(false)
                }}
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
            <>
              <LayerSwitchGroup
                name="Buildings and outdoors"
                icon={<Building2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                layers={rows(outdoorLayers)}
              />
              <LayerSwitchGroup
                name="Inside the buildings"
                icon={<SquareStack className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                layers={rows(insideLayers)}
              />
            </>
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
