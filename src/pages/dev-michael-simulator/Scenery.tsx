import { useState } from 'react'
import { RotateCcw, Waypoints } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CheckboxField, StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { DrylandInspector } from '@/components/ui/dryland-viewer'
import { drylandKey, drylandKeys, drylandNames, type DrylandKey } from '@/lib/trees/dryland'
import { natural, shrubs, type Habitat, type Brush } from './core/habitat'
import { replayAt } from './core/route'
import { position } from './core/drive'
import type { TripController } from './controller'
import type { Hud } from './state/trip'

type Props = { driver: TripController; ui: Hud }
const example: Record<DrylandKey, number> = {
  sage: 175,
  rabbitbrush: 167,
  bitterbrush: 264,
  creosote: 1574,
  brittle: 1662,
  plume: 2085,
  saltbush: 1445,
  mahogany: 465,
  beavertail: 1665,
  agave: 1987,
  rice: 1971,
  grama: 139,
  feather: 1445,
  fiveSpot: 1618,
  marigold: 1651,
  juniper: 348,
  pinyon: 502,
  pine: 676,
  cottonwood: 836,
  joshua: 1469,
  mesquite: 1662,
  palm: 2316,
  granite: 676,
  sandstone: 1637,
  ironstone: 149,
  scoria: 1957,
  pebbles: 1469,
  scree: 520,
  cliff: 139,
  slate: 328,
  limestone: 1051,
  stump: 691,
  log: 676,
  twigs: 319,
  cones: 671,
}

function exposure(key: 'groundEV' | 'canopyEV', label: string, choices: Habitat, driver: TripController) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      {label}
      <StyledSelect
        aria-label={label}
        value={String(choices[key])}
        onValueChange={(v) => driver.habitat({ [key]: Number(v) })}
      >
        {[-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map((v) => (
          <option key={v} value={v}>
            {v > 0 ? '+' : ''}
            {v} EV
          </option>
        ))}
      </StyledSelect>
    </label>
  )
}

export function Scenery({ driver, ui }: Props) {
  const h = ui.habitat
  const land = ui.replay ? replayAt(ui.time).stage : position(ui.run).stage
  const [model, show] = useState<DrylandKey>(
    () =>
      drylandKey(new URLSearchParams(location.search).get('model')) ??
      (h.brush === 'local' ? (land.chapter < 9 ? 'sage' : 'creosote') : h.brush),
  )
  const select = (v: string) => {
    const brush = v as Brush
    driver.habitat({ brush, shrubs: true })
    if (brush !== 'local') show(brush)
  }
  const brush = shrubs.find((k) => k === model)
  const demo = example[model]
  return (
    <>
      <div className="ms-stat-row">
        <h3>{land.area}</h3>
        <Button size="sm" variant="outline" onClick={() => driver.habitat(natural)}>
          <RotateCcw />
          Reset scenery
        </Button>
      </div>
      <SegmentedControl
        label="Plant density"
        value={h.density}
        options={[
          { value: 'sparse', label: 'Sparse' },
          { value: 'natural', label: 'Natural' },
          { value: 'lush', label: 'Dense' },
        ]}
        onChange={(density) => driver.habitat({ density })}
        className="ms-options"
      />
      <div className="ms-stat-row">
        <CheckboxField label="Brush" checked={h.shrubs} onCheckedChange={(shrubs) => driver.habitat({ shrubs })} />
        <StyledSelect aria-label="Brush species" value={h.brush} onValueChange={select}>
          <option value="local">Local mix</option>
          {shrubs.map((k) => (
            <option key={k} value={k}>
              {drylandNames[k]}
            </option>
          ))}
        </StyledSelect>
      </div>
      <div className="ms-menu-grid">
        <CheckboxField
          label="Trees and palms"
          checked={h.trees}
          onCheckedChange={(trees) => driver.habitat({ trees })}
        />
        <CheckboxField
          label="Young trees"
          checked={h.regeneration}
          disabled={!h.trees}
          onCheckedChange={(regeneration) => driver.habitat({ regeneration })}
        />
        <CheckboxField
          label="Grass, cacti and flowers"
          checked={h.groundCover}
          onCheckedChange={(groundCover) => driver.habitat({ groundCover })}
        />
        <CheckboxField
          label="Brush to the hills"
          checked={h.horizon}
          disabled={!h.shrubs}
          onCheckedChange={(horizon) => driver.habitat({ horizon })}
        />
        <CheckboxField
          label="Logs, twigs and stumps"
          checked={h.debris}
          onCheckedChange={(debris) => driver.habitat({ debris })}
        />
      </div>
      <div className="ms-menu-grid">
        {exposure('canopyEV', 'Canopy light', h, driver)}
        {exposure('groundEV', 'Ground light', h, driver)}
      </div>
      <p>Resume to see your changes. Trail hazards, the winch anchor and your saved trip stay in place.</p>
      <h3>TreeGen · {drylandKeys.length} models</h3>
      <DrylandInspector selected={model} onChange={show} />
      <div className="flex flex-wrap gap-2">
        {brush && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              select(brush)
              driver.panel(null)
            }}
          >
            Use this brush
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            driver.map(false)
            driver.seek(demo)
          }}
        >
          <Waypoints />
          Visit {replayAt(demo).stage.area}
        </Button>
      </div>
      <p>
        The near and far views use{' '}
        <a href="https://github.com/SamG-Coder/ProcThreeTree" target="_blank" rel="noreferrer">
          TreeGen
        </a>{' '}
        recipes and textures. The live engine draws solid meshes and uses regional stand-ins for distant trees.
        Placement is illustrative.
      </p>
    </>
  )
}
