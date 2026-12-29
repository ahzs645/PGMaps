/** The words on the sheet, its layout and frame, and the six layers' arrangement. */
import { Dices, Orbit, RotateCcw } from 'lucide-react'
import {
  LAYER_STACK_MODES,
  POSTER_FONTS,
  POSTER_LAYOUTS,
  POSTER_ORNAMENTS,
  POSTER_TITLE_POSITIONS,
} from '@pgmaps/geo-toolkit/poster'
import { Button } from '@/components/ui/button'
import { ColorField } from '@/components/ui/color-field'
import { CheckboxField, FormField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { ToolSubsection } from '@/components/ui/tool-section'
import { cn } from '@/lib/utils'
import type { PosterCity } from '@pgmaps/poster-studio/cities'
import { STACK_DEFAULTS, type StackView } from '@pgmaps/poster-studio/LayerStage'
import { MOCKUPS } from '@pgmaps/poster-studio/PosterPreview'
import { POSTER_SLICES, type PosterSlice } from '@pgmaps/poster-studio/posterStyle'
import { Choice, Dropdown, Note, Range, TextField } from './controls'
import type { PosterSettings, TextColour } from './settings'

type PanelProps = { settings: PosterSettings; update: (patch: Partial<PosterSettings>) => void }

const CHOICE_BUTTON = 'rounded-md border p-2 text-left text-xs transition-colors hover:bg-accent'
const CHOSEN = 'border-primary bg-primary/10'

export function TitlePanel({ settings, update, city }: PanelProps & { city: PosterCity }) {
  return (
    <>
      <CheckboxField
        label="Show the title"
        checked={settings.showTitle}
        onCheckedChange={(on) => update({ showTitle: on === true })}
      />
      <TextField
        label="Title"
        value={settings.title}
        maxLength={60}
        placeholder={city.name}
        disabled={!settings.showTitle}
        onValueChange={(title) => update({ title })}
      />
      <TextField
        label="Subtitle or dedication"
        value={settings.subtitle}
        maxLength={80}
        placeholder={city.subtitle}
        disabled={!settings.showTitle}
        onValueChange={(subtitle) => update({ subtitle })}
      />
      <CheckboxField
        label="Coordinates"
        checked={settings.showCoordinates}
        onCheckedChange={(on) => update({ showCoordinates: on === true })}
      />
      <Dropdown label="Font" value={settings.font} options={POSTER_FONTS} onChange={(font) => update({ font })} />
      {settings.layout === 'full-bleed' && (
        <>
          <FormField label="Title position" group>
            <div className="grid w-28 grid-cols-3 gap-1">
              {POSTER_TITLE_POSITIONS.map((position) => {
                const chosen = settings.titlePosition === position.id
                return (
                  <button
                    key={position.id}
                    type="button"
                    title={position.label}
                    aria-label={position.label}
                    aria-pressed={chosen}
                    onClick={() => update({ titlePosition: position.id })}
                    className={cn('grid h-6 place-items-center rounded-sm border hover:bg-accent', chosen && CHOSEN)}
                  >
                    <i className={cn('size-1.5 rounded-full bg-muted-foreground/40', chosen && 'bg-primary')} />
                  </button>
                )
              })}
            </div>
          </FormField>
          <Choice<TextColour>
            label="Text colour"
            value={settings.textColour}
            options={[
              { id: 'auto', label: 'Theme' },
              { id: 'dark', label: 'Dark' },
              { id: 'light', label: 'Light' },
            ]}
            onChange={(textColour) => update({ textColour })}
          />
          <Range
            label="Fade behind the title"
            unit="%"
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.backdrop * 100)}
            onChange={(value) => update({ backdrop: value / 100 })}
          />
        </>
      )}
      <TextField
        label="Signature"
        value={settings.signature}
        maxLength={40}
        placeholder="Your name (optional)"
        onValueChange={(signature) => update({ signature })}
      />
      {city.source === 'openfreemap' && (
        <Note>OpenStreetMap&rsquo;s credit is printed after it: the map&rsquo;s licence asks for it.</Note>
      )}
    </>
  )
}

const ACCENTS = ['#b3261e', '#1f6f4a', '#b8892e', '#2a5d9f']

export function LayoutPanel({ settings, update, onSurprise }: PanelProps & { onSurprise: () => void }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Poster layout">
        {POSTER_LAYOUTS.map((entry) => {
          const chosen = settings.layout === entry.id
          return (
            <button
              key={entry.id}
              type="button"
              aria-pressed={chosen}
              onClick={() =>
                update({ layout: entry.id, ...(entry.id === 'fine-art' ? { font: 'editorial-serif' } : {}) })
              }
              className={cn(CHOICE_BUTTON, chosen && CHOSEN)}
            >
              <span className="block font-medium">{entry.label}</span>
              <span className="block text-2xs text-muted-foreground">{entry.description}</span>
            </button>
          )
        })}
      </div>
      {settings.layout === 'holiday-card' && (
        <ToolSubsection title="Holiday card">
          <TextField
            label="Greeting"
            value={settings.greeting}
            maxLength={48}
            onValueChange={(greeting) => update({ greeting })}
          />
          <Dropdown
            label="Ornament"
            value={settings.ornament}
            options={POSTER_ORNAMENTS}
            onChange={(ornament) => update({ ornament })}
          />
          <FormField label="Card colour" group>
            <ColorField
              label="Card colour"
              value={settings.accent}
              presets={ACCENTS}
              resetLabel="Use the theme's colour"
              onChange={(accent) => update({ accent })}
            />
          </FormField>
          <Button type="button" variant="outline" size="field" className="w-full" onClick={onSurprise}>
            <Dices aria-hidden /> Surprise city
          </Button>
        </ToolSubsection>
      )}
      <Choice
        label="Frame on screen"
        value={settings.mockup}
        options={MOCKUPS.map(({ id, label }) => ({ id, label }))}
        onChange={(mockup) => update({ mockup })}
      />
      <Note>The frame is a preview; the file is the sheet alone.</Note>
    </>
  )
}

export function LayersPanel({
  stack,
  onStack,
  visible,
  onVisible,
  onHighlight,
  labels,
  onLabels,
  onZoomToBuildings,
}: {
  stack: StackView
  onStack: (update: (current: StackView) => StackView) => void
  visible: ReadonlySet<PosterSlice['id']>
  onVisible: (next: Set<PosterSlice['id']>) => void
  onHighlight: (slice: PosterSlice['id'] | null) => void
  labels: boolean
  onLabels: (on: boolean) => void
  /** Given when the map is too far out for its data to carry buildings. */
  onZoomToBuildings?: () => void
}) {
  return (
    <>
      <Choice
        label="Arrangement"
        value={stack.mode}
        options={LAYER_STACK_MODES}
        onChange={(mode) => onStack((current) => ({ ...current, mode }))}
      />
      <Choice<StackView['shape']>
        label="Plate shape"
        value={stack.shape}
        options={[
          { id: 'plate', label: 'Sheet' },
          { id: 'circle', label: 'Circle' },
        ]}
        onChange={(shape) => onStack((current) => ({ ...current, shape }))}
      />
      <Range
        label="Spread"
        unit="%"
        min={0}
        max={100}
        value={Math.round(stack.spread * 100)}
        onChange={(value) => onStack((current) => ({ ...current, spread: value / 100 }))}
      />
      <div className="flex gap-1.5">
        <Button
          type="button"
          variant={stack.spin ? 'default' : 'outline'}
          size="field"
          className="flex-1"
          aria-pressed={stack.spin}
          disabled={stack.mode === 'unfold'}
          onClick={() => onStack((current) => ({ ...current, spin: !current.spin }))}
        >
          <Orbit aria-hidden /> Spin
        </Button>
        <Button
          type="button"
          variant="outline"
          size="field"
          className="flex-1"
          onClick={() => onStack(({ mode, shape }) => ({ ...STACK_DEFAULTS, mode, shape }))}
        >
          <RotateCcw aria-hidden /> Reset angle
        </Button>
      </div>
      <ul className="space-y-2" aria-label="Layers">
        {[...POSTER_SLICES].reverse().map((slice) => (
          <li key={slice.id} onMouseEnter={() => onHighlight(slice.id)} onMouseLeave={() => onHighlight(null)}>
            <CheckboxField
              label={`${slice.index} ${slice.title}`}
              description={slice.summary}
              checked={visible.has(slice.id)}
              onCheckedChange={(on) => {
                const next = new Set(visible)
                if (on === true) next.add(slice.id)
                else next.delete(slice.id)
                onVisible(next)
              }}
            />
          </li>
        ))}
      </ul>
      {onZoomToBuildings && visible.has('buildings') && (
        <Note>
          Building mass is empty this far out: the map data has buildings from neighbourhood level.{' '}
          <TextButton onClick={onZoomToBuildings}>Zoom in</TextButton>
        </Note>
      )}
      <CheckboxField label="Print the layers' names" checked={labels} onCheckedChange={(on) => onLabels(on === true)} />
    </>
  )
}
