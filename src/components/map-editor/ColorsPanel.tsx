import { useState } from 'react'
import { z } from 'zod'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FormField } from '@/components/ui/form-field'
import { Color, Action, Slider, Text } from './fields'
import { type MapEditorController } from './use-map-editor'
import { themes, preset, palettes, recolor, type Family } from './colors'
import { themeSchema, type Theme } from './document'
import { ThemeSwatch, deriveThemeColors } from './theme-presets'
import { promptJSON } from './services'

const roleNames = {
  primaryColor: 'Primary',
  backgroundColor: 'Land',
  waterColor: 'Water',
  roadColor: 'Roads',
  landcoverColor: 'Grass',
  buildingColor: 'Buildings',
  countryBoundaryColor: 'Country boundaries',
  otherBoundaryColor: 'Other boundaries',
  labelColor: 'Labels',
  labelHaloColor: 'Label halo',
  markerFill: 'Marker fill',
  markerInset: 'Marker inset',
}
async function sampleImage(f: File) {
  const bitmap = await createImageBitmap(f)
  const c = document.createElement('canvas').getContext('2d')!
  c.drawImage(bitmap, 0, 0, 3, 3)
  bitmap.close()
  const bytes = c.getImageData(0, 0, 3, 3).data
  return Array.from(
    { length: 9 },
    (_, i) =>
      '#' +
      Array.from(bytes.slice(i * 4, i * 4 + 3))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join(''),
  )
}
export function ColorsPanel({ ed }: { ed: MapEditorController }) {
  const t = ed.doc.theme
  const [category, set] = useState(themes.find((v) => v.key === t.preset)?.category ?? 'Classic')
  const [family, choose] = useState<Family>('Theme')
  const [prompt, write] = useState('')
  const [refs, images] = useState<string[]>([])
  const [busy, wait] = useState(false)
  function apply(value: Theme) {
    ed.theme({ ...value, font: t.font, language: t.language })
    ed.setMarker((m) => ({ ...m, color1: value.markerFill, color2: value.markerInset }))
  }
  function adjust(hue = t.hue, vibrance = t.vibrance, tone = t.tone) {
    apply(preset(t.preset, { hue, vibrance, tone }))
  }
  async function design() {
    wait(true)
    try {
      const data = await promptJSON(
        'Choose four six-digit CSS hex colors in a JSON array for land, water, roads and parks respectively. Brief ' +
          prompt +
          '. Reference colors ' +
          refs.join(', '),
      )
      const colors = z
        .array(z.string().regex(/^#[\da-f]{6}$/i))
        .length(4)
        .parse(data)
      ed.theme({ ...deriveThemeColors(colors), preset: '' })
    } catch {
      ed.notify(
        'AI Design requires a ready on-device language model. You can still apply sampled colors or remix any theme.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <div className="lab-stack">
      <div className="lab-row">
        {['Classic', 'Minimal', 'Editorial', 'Poster', 'Original'].map((group) => (
          <button key={group} className="lab-chip" aria-pressed={group === category} onClick={() => set(group)}>
            {group}
          </button>
        ))}
      </div>
      <div className="lab-grid lab-themes">
        {themes
          .filter((v) => v.category === category)
          .map((theme) => (
            <button
              key={theme.key}
              aria-label={theme.name}
              aria-pressed={t.preset === theme.key}
              onClick={() => apply(preset(theme.key))}
            >
              <ThemeSwatch colors={theme.colors} size={40} />
              {theme.name}
            </button>
          ))}
      </div>
      {t.preset && (
        <details open className="lab-group">
          <summary>Remix · {themes.find((v) => v.key === t.preset)?.name}</summary>
          <div className="lab-stack">
            <Slider label="Hue" min={-180} max={180} value={t.hue} set={(h) => adjust(h)} />
            <Slider label="Vibrance" min={-60} max={60} value={t.vibrance} set={(v) => adjust(t.hue, v)} />
            <Slider label="Tone" min={-100} value={t.tone} set={(n) => adjust(t.hue, t.vibrance, n)} />
            <Action onClick={() => adjust(0, 0, 0)}>Reset remix</Action>
          </div>
        </details>
      )}
      <h3>Element palettes</h3>
      <SegmentedControl
        label="Palette family"
        value={family}
        size="sm"
        options={(['Theme', 'Warm', 'Cool', 'Multi'] as const).map((value) => ({ value, label: value }))}
        onChange={choose}
      />
      <div className="grid grid-cols-2 gap-2">
        {palettes(family, t).map(({ key, colors }) => (
          <button
            className="lab-scheme"
            key={key}
            onClick={() => {
              ed.studio((v) => recolor(v, colors))
              ed.setArea((a) => ({ ...a, fill: colors[3], stroke: colors[1] }))
              ed.setMarker((m) => ({ ...m, color1: colors[0] }))
              ed.setPath((p) => ({ ...p, fillColors: [colors[2]] }))
            }}
          >
            <span className="flex overflow-hidden rounded">
              {colors.map((color, i) => (
                <span className="h-6 flex-1" key={i} style={{ backgroundColor: color }} />
              ))}
            </span>
            {key.replace(/-/g, ' ')}
          </button>
        ))}
      </div>
      <p className="lab-hint">
        Apply a coordinated palette to markers, paths and areas. Undo brings back individual colors.
      </p>
      <details className="lab-group">
        <summary>Custom colors</summary>
        <div className="lab-stack">
          {(Object.keys(roleNames) as (keyof typeof roleNames)[]).map((k) => (
            <Color
              key={k}
              label={roleNames[k]}
              value={t[k]}
              set={(v) => {
                ed.theme({ [k]: v, preset: '' })
                if (k === 'markerFill' || k === 'markerInset')
                  ed.setMarker((m) => ({ ...m, [k === 'markerFill' ? 'color1' : 'color2']: v }))
              }}
            />
          ))}
        </div>
      </details>
      <details className="lab-group">
        <summary>AI Design & image colors</summary>
        <div className="lab-stack">
          <Text label="Describe a map" value={prompt} set={write} multi />
          <FormField label="Up to four JPG or PNG files · 4 MB total">
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg"
              className="w-full text-xs"
              onChange={async (e) => {
                const files = Array.from(e.target.files ?? [])
                if (
                  files.length > 4 ||
                  files.reduce((a, b) => a + b.size, 0) > 4194304 ||
                  files.some((f) => !['image/png', 'image/jpeg'].includes(f.type))
                ) {
                  ed.notify('Select up to four JPG or PNG files totaling 4 MB.')
                  return
                }
                try {
                  images((await Promise.all(files.map(sampleImage))).flat())
                } catch {
                  ed.notify('Could not read this reference image.')
                }
              }}
            />
          </FormField>
          {refs.length > 0 && (
            <Action onClick={() => ed.theme({ ...deriveThemeColors(refs.slice(0, 4)), preset: '' })}>
              Apply sampled colors
            </Action>
          )}
          <Action disabled={busy || (!prompt && !refs.length)} onClick={design}>
            {busy ? 'Designing…' : 'Generate on device'}
          </Action>
        </div>
      </details>
      <div className="lab-row">
        <Action onClick={() => apply(themeSchema.parse({}))}>Reset capture theme</Action>
        <Action
          onClick={() =>
            apply(
              themeSchema.parse({
                primaryColor: '#0f766e',
                backgroundColor: '#f7fee7',
                waterColor: '#67e8f9',
                landcoverColor: '#bef264',
                roadColor: '#fefce8',
                buildingColor: '#d9f99d',
                markerFill: '#0f766e',
                markerInset: '#f7fee7',
              }),
            )
          }
        >
          Alternate
        </Action>
      </div>
    </div>
  )
}
