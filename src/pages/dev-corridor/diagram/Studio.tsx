import { contourPaths } from './contours'
import { Link } from 'react-router-dom'
import { ArrowUpRight, EyeOff, Map, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { NumberField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { screeningForPoint } from '../shell/handoff'
import { corridorLink } from '../shell/views'
import { cityCentre, inCity } from './site'
import { diagramToCity } from './links'
import { basicStyle, distanceText, inUnits, fromUnits, uses, type Style } from './model'
import { colours, inkKeys, preset } from './palettes'
import { photoStyle } from './state/web'
import type { Diagram } from './useDiagram'
import {
  ContextStats,
  LocationButton,
  StyleButton,
  FileButton,
  Hint,
  images,
  Inks,
  Layers,
  NameField,
  Radius,
  Ranges,
  Section,
  Swatch,
} from './Fields'
import { ObjectEditor } from './ObjectEditor'
import { QuickStyles } from './StyleTiles'
import { SunControls, WindControls } from './Weather'
import { LayerManager, Views } from './Objects'

const maps: Record<Style['basemap'], string> = {
  diagram: 'Diagram palette',
  streets: 'Streets',
  satellite: 'Satellite',
  hybrid: 'Satellite + streets',
  light: 'Light map',
  dark: 'Dark map',
  outdoors: 'Outdoors',
  day: 'Navigation day',
  night: 'Navigation night',
  none: 'No basemap',
}
function Location({ d }: { d: Diagram }) {
  const { p, source } = d,
    { style: s } = p
  const contours = s.show.contours && source.data.elevation ? contourPaths(source.data, p.radius, s) : undefined
  return (
    <>
      <Section title="Study area">
        <LocationButton d={d} />
        {!d.flat && (
          <Button variant="outline" size="sm" onClick={() => d.dialog('map')}>
            <Map /> Choose on map
          </Button>
        )}
        <Hint>
          {p.site.lat.toFixed(5)}°, {p.site.lng.toFixed(5)}° · {p.site.zone}
        </Hint>
        <Radius d={d} />
        <NumberField
          label="Exact radius"
          min={inUnits(25, p.units)}
          max={inUnits(1200, p.units)}
          step={1}
          unit={p.units}
          value={inUnits(p.radius, p.units)}
          precision={2}
          onValueChange={(v) => d.patch({ radius: Math.max(25, Math.min(1200, fromUnits(v, p.units))) }, 'radius')}
        />
        <SegmentedControl
          label="Boundary"
          options={[
            { value: 'circle', label: 'Circle' },
            { value: 'square', label: 'Square' },
          ]}
          value={s.footprint}
          onChange={(footprint) => d.style({ footprint })}
        />
        <NumericRangeField
          label="True north offset"
          value={p.north}
          min={-360}
          max={360}
          step={1}
          unit="°"
          onChange={(north) => d.patch({ north }, 'north')}
        />
        <Hint>Rotate the site, compass and sun together. Positive values turn clockwise.</Hint>
      </Section>
      <Section
        title="Context map"
        after={
          p.site.source !== 'blank' && (
            <Button size="xs" variant="ghost" disabled={source.loading} onClick={source.refresh}>
              <RefreshCw /> Update
            </Button>
          )
        }
      >
        <StyledSelect
          aria-label="Site data"
          value={p.site.source}
          onValueChange={(source) => d.site({ ...p.site, source: source as typeof p.site.source })}
        >
          {inCity(p.site) && <option value="city">Prince George inventory</option>}
          <option value="world" disabled={Math.abs(p.site.lat) >= 85}>
            OpenStreetMap
          </option>
          <option value="blank">Blank study</option>
        </StyledSelect>
        <StyledSelect
          aria-label="Map style"
          value={s.basemap}
          onValueChange={(key) => {
            const basemap = key as Style['basemap']
            const roads =
              basemap === 'satellite' ? false : basemap === 'hybrid' || s.basemap === 'satellite' ? true : s.show.roads
            d.style({ basemap, show: { ...s.show, roads } })
          }}
        >
          {Object.entries(maps).map(([v, name]) => (
            <option key={v} value={v} disabled={p.site.source === 'blank' && (v === 'satellite' || v === 'hybrid')}>
              {name}
            </option>
          ))}
        </StyledSelect>
        {photoStyle(s.basemap) && (
          <>
            <StyledSelect
              aria-label="Imagery zoom"
              value={String(s.tileZoom)}
              onValueChange={(v) => d.style({ tileZoom: Number(v) })}
            >
              <option value="0">Auto zoom{source.photo ? ' · ' + source.photo.zoom : ''}</option>
              {[12, 13, 14, 15, 16, 17, 18].map((n) => (
                <option value={n} key={n}>
                  Zoom {n}
                </option>
              ))}
            </StyledSelect>
            <Hint>Imagery © Esri and partners. The project references this service without saving its tiles.</Hint>
          </>
        )}
        <Ranges
          d={d}
          fields={[
            ['mapOpacity', 'Map opacity', 0, 1, 0.01, '%'],
            ['feather', 'Edge feather', 0, 1, 0.01, '%'],
          ]}
        />
        <ContextStats d={d} />
        {source.data.note && <Hint>{source.data.note}</Hint>}
      </Section>
      <Section title="Terrain and cutaway">
        <ToggleRow
          active={s.terrain}
          disabled={p.site.source === 'blank'}
          label="3D terrain"
          onClick={() => d.style({ terrain: !s.terrain })}
        />
        {s.terrain && (
          <Ranges
            d={d}
            fields={[
              ['relief', 'Vertical exaggeration', 0.1, 5, 0.1, '×'],
              ['foundation', 'Foundation depth', 0, 80, 1, 'm'],
            ]}
          />
        )}
        <Ranges d={d} fields={[['elevation', 'Elevation offset', -300, 300, 1, 'm']]} />
        <ToggleRow active={s.solid} label="Solid base" onClick={() => d.style({ solid: !s.solid })} />
        {s.solid && (
          <>
            <Ranges d={d} fields={[['thickness', 'Base thickness', 1, 200, 1, 'm']]} />
            <Inks d={d} keys={['base']} />
          </>
        )}
        <Layers d={d} keys={['contours', 'grid', 'rings', 'axes']} />
        {s.show.contours && <Ranges d={d} fields={[['contourStep', 'Contour interval', 0.5, 100, 0.5, 'm']]} />}
        {contours && (
          <Hint>
            {contours.count} lines · {contours.levels.length} elevation levels.{' '}
            {contours.widened ? 'Dense terrain uses ' + distanceText(contours.interval, p.units) + ' spacing.' : ''}
          </Hint>
        )}
        {s.show.grid && <Ranges d={d} fields={[['gridStep', 'Grid spacing', 5, 1000, 5, 'm']]} />}
        {s.show.rings && (
          <Ranges
            d={d}
            fields={[
              ['rings', 'Ring count', 1, 12, 1],
              ['ringDash', 'Dash length', 0, 20, 1],
            ]}
          />
        )}
        <Inks d={d} keys={['ground', 'contour', 'ring']} />
      </Section>
      <Section title="Corridor">
        {inCity(p.site) && (
          <Link className="sd-link" to={diagramToCity(cityCentre(p.site), p.radius, p.clock.minute)}>
            Open this site in Live city <ArrowUpRight size={14} />
          </Link>
        )}
        <Link className="sd-link" to={corridorLink('tabletop')}>
          Tabletop models <ArrowUpRight size={14} />
        </Link>
        <Link className="sd-link" to={screeningForPoint(p.site)}>
          Wind & solar screening <ArrowUpRight size={14} />
        </Link>
        <Link className="sd-link" to={corridorLink('replay')}>
          Corridor replay <ArrowUpRight size={14} />
        </Link>
      </Section>
    </>
  )
}

function Inspect({ d }: { d: Diagram }) {
  const { building: b, tree, p } = d
  if (!b && !tree) return null
  const change = b ? p.changes[b.id] : null
  return (
    <Section
      title={b ? 'Building' : 'Tree'}
      after={
        <Button size="xs" variant="ghost" onClick={() => d.select(null)}>
          Done
        </Button>
      }
    >
      {b && (
        <>
          <strong>{b.name}</strong>
          <Hint>
            {b.height === null
              ? 'No mapped height. Shown as a low footprint.'
              : 'Source height · ' + distanceText(b.height, p.units)}
          </Hint>
          <NumberField
            label="Height override"
            unit={p.units}
            min={inUnits(0.5, p.units)}
            max={inUnits(1000, p.units)}
            step={0.1}
            precision={2}
            value={inUnits(change?.height ?? b.height ?? 0.5, p.units)}
            onValueChange={(v) => d.editBuilding({ height: fromUnits(v, p.units) }, 'building-height')}
          />
          <StyledSelect
            aria-label="Building use"
            value={change?.use ?? b.use}
            onValueChange={(v) => d.editBuilding({ use: v as typeof b.use })}
          >
            {uses.map((use) => (
              <option key={use} value={use}>
                {use === 'regular' ? 'Regular building' : colours[use]}
              </option>
            ))}
          </StyledSelect>
          <Swatch
            label="Building"
            value={change?.colour ?? p.style.ink.building}
            onChange={(colour) => d.editBuilding({ colour })}
          />
          {change?.colour && (
            <>
              <ToggleRow
                label="List colour in notes"
                active={!!change.note}
                onClick={() =>
                  d.editBuilding({ note: change.note ? undefined : b.name.trim().slice(0, 100) || 'Building' })
                }
              />
              {change.note && (
                <NameField label="Building note" name={change.note} change={(note) => d.editBuilding({ note })} />
              )}
            </>
          )}
          <div className="sd-buttons">
            <Button
              variant="ghost"
              size="xs"
              disabled={change?.height == null}
              onClick={() => d.editBuilding({ height: undefined })}
            >
              Reset height
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={!change?.colour}
              onClick={() => d.editBuilding({ colour: undefined, note: undefined })}
            >
              Reset colour
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={!change?.use}
              onClick={() => d.editBuilding({ use: undefined })}
            >
              Reset use
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const changes = { ...p.changes }
              delete changes[b.id]
              d.patch({ changes })
            }}
          >
            Reset this building
          </Button>
        </>
      )}
      {tree && (
        <Hint>
          {tree.species || 'Unknown species'} ·{' '}
          {tree.height ? distanceText(tree.height, p.units) : 'Height unavailable'}
        </Hint>
      )}
      <Button variant="outline" size="sm" onClick={() => d.hide(d.selected)}>
        <EyeOff /> Hide {b ? 'building' : 'tree'}
      </Button>
    </Section>
  )
}
function ContextControls({ d }: { d: Diagram }) {
  const { p } = d,
    { style: s } = p
  return (
    <>
      <Inspect d={d} />
      <Section
        title="3D context"
        after={
          <Button
            size="xs"
            variant="ghost"
            onClick={d.source.refresh}
            disabled={d.loading || p.site.source === 'blank'}
          >
            <RefreshCw /> Refresh
          </Button>
        }
      >
        <ContextStats d={d} />
        <Hint>Click a building to change its height, colour or use. Select a tree to inspect or hide it.</Hint>
        <ToggleRow
          active={d.tool === 'hide'}
          label="Hide on click"
          onClick={() => d.mode(d.tool === 'hide' ? 'select' : 'hide')}
        />
        {p.hiddenOrder.length > 0 && (
          <div className="sd-pair">
            <Button size="sm" variant="outline" onClick={() => d.unhide(false)}>
              Unhide last
            </Button>
            <Button size="sm" variant="outline" onClick={() => d.unhide(true)}>
              Unhide all ({p.hiddenOrder.length})
            </Button>
          </div>
        )}
        {Object.keys(p.changes).length > 0 && (
          <Button variant="outline" size="sm" onClick={() => d.patch({ changes: {}, hiddenOrder: p.hideTrees })}>
            Reset building edits
          </Button>
        )}
        <Layers d={d} keys={['buildings', 'trees', 'roads', 'water', 'parks', 'landUse']} />
        {p.site.source === 'city' && (
          <>
            <h3>Prince George overlays</h3>
            <Layers d={d} keys={['zones', 'flood', 'mains', 'lights']} />
            <Hint>
              Municipal inventories are for orientation. Confirm utility and flood boundaries with the City before
              planning work.
            </Hint>
          </>
        )}
      </Section>
      {s.show.buildings && (
        <Section title="Buildings">
          <Inks d={d} keys={['building', 'edge']} />
          <Ranges
            d={d}
            fields={[
              ['height', 'Height scale', 0.1, 6, 0.1, '×'],
              ['opacity', 'Building opacity', 0, 1, 0.01, '%'],
              ['foundation', 'Foundation depth', 0, 80, 1, 'm'],
            ]}
          />
          <ToggleRow label="Show edges" active={s.edges} onClick={() => d.style({ edges: !s.edges })} />
          {d.source.data.buildings.some((b) => b.height === null) && (
            <Hint>Buildings without a height are marked by their footprints. Foundations apply to raised terrain.</Hint>
          )}
        </Section>
      )}
      {s.show.landUse && (
        <Section title="Land use">
          <Layers d={d} keys={['education', 'health', 'civic', 'utility']} />
          <Inks d={d} keys={['education', 'health', 'civic', 'utility']} />
          <Hint>Colours follow mapped uses and your overrides. Some public buildings may be unclassified.</Hint>
        </Section>
      )}
      {s.show.trees && (
        <Section title="Trees">
          <Inks d={d} keys={['tree']} />
          <Ranges
            d={d}
            fields={[
              ['treeHeight', 'Tree scale', 0.1, 5, 0.1, '×'],
              ['treeOpacity', 'Tree opacity', 0, 1, 0.01, '%'],
              ['density', 'Density', 0, 1, 0.01, '%'],
            ]}
          />
        </Section>
      )}
      {s.show.roads && (
        <Section title="Streets">
          <ToggleRow label="Split road classes" active={s.split} onClick={() => d.style({ split: !s.split })} />
          {s.split && <Layers d={d} keys={['primary', 'secondary', 'local']} />}
          <Inks d={d} keys={s.split ? ['road', 'secondary', 'local'] : ['road']} />
          <Ranges
            d={d}
            fields={[
              ['roadWidth', 'Road width', 0.1, 4, 0.1, '×'],
              ['roadOpacity', 'Road opacity', 0, 1, 0.01, '%'],
            ]}
          />
          {p.site.source === 'city' && <Hint>Road hierarchy is a drawing convention based on street names.</Hint>}
        </Section>
      )}
      <Section title="Landscape">
        <Inks d={d} keys={['water', 'park']} />
        <Ranges
          d={d}
          fields={[
            ['waterOpacity', 'Water opacity', 0, 1, 0.01, '%'],
            ['parkOpacity', 'Park opacity', 0, 1, 0.01, '%'],
          ]}
        />
      </Section>
    </>
  )
}

function StyleEditor({ d }: { d: Diagram }) {
  return (
    <>
      <Section title={preset(d.p.style.preset).name} after={<StyleButton d={d} />}>
        <QuickStyles d={d} />
        <Button size="sm" variant="outline" onClick={() => d.dialog('styles')}>
          Manage & save styles
        </Button>
      </Section>
      <Section title="Colour palette">
        <Hint>Choose Diagram palette in Location to apply ground, street and park colours to the basemap.</Hint>
        <Inks d={d} keys={inkKeys} />
      </Section>
    </>
  )
}
function Settings({ d }: { d: Diagram }) {
  const { p } = d,
    { style: s } = p
  return (
    <>
      <Section title="Workspace">
        <SegmentedControl
          label="Units"
          value={p.units}
          options={[
            { value: 'm', label: 'Metres' },
            { value: 'ft', label: 'Feet' },
          ]}
          onChange={(units) => d.patch({ units })}
        />
        <Ranges
          d={d}
          fields={[
            ['scale', 'Symbol & sun scale', 0.2, 2, 0.05, '×'],
            ['text', 'Text size', 0.5, 2, 0.05, '×'],
          ]}
        />
        <Layers d={d} keys={['grid', 'axes', 'objects', 'labels']} />
        <Inks d={d} keys={['paper', 'text']} />
        <FileButton accept={images} choose={(file) => d.importFile(file, 'background')}>
          {p.background ? 'Change background' : 'Background image'}
        </FileButton>
        {p.background && (
          <Button size="sm" variant="outline" onClick={() => d.patch({ background: undefined })}>
            Remove image
          </Button>
        )}
      </Section>
      <Section title="Notes">
        <ToggleRow label="Show on-screen notes" active={s.hud} onClick={() => d.style({ hud: !s.hud })} />
        <StyledSelect
          aria-label="Notes position"
          value={s.hudCorner}
          onValueChange={(v) => d.style({ hudCorner: v as Style['hudCorner'] })}
        >
          {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((v) => (
            <option key={v} value={v}>
              {v.replace('-', ' ')}
            </option>
          ))}
        </StyledSelect>
        <Ranges d={d} fields={[['hudScale', 'Notes scale', 0.5, 2, 0.05, '×']]} />
        <Hint>Notes hide on narrow screens. They can still be included in exports.</Hint>
      </Section>
      <Section title="Defaults">
        <Button size="sm" variant="outline" onClick={() => d.dialog('styles')}>
          Save or load settings
        </Button>
        <Button size="sm" variant="outline" onClick={() => d.style(basicStyle(d.light))}>
          Reset display settings
        </Button>
        <Button size="sm" variant="ghost" onClick={() => d.dialog('help')}>
          About the data & shortcuts
        </Button>
      </Section>
    </>
  )
}
export function Studio({ d }: { d: Diagram }) {
  switch (d.panel) {
    case 'site':
      return <Location d={d} />
    case 'context':
      return <ContextControls d={d} />
    case 'sun':
      return <SunControls d={d} />
    case 'wind':
      return <WindControls d={d} />
    case 'objects':
      return <ObjectEditor d={d} />
    case 'layers':
      return <LayerManager d={d} />
    case 'views':
      return <Views d={d} />
    case 'style':
      return <StyleEditor d={d} />
    case 'settings':
      return <Settings d={d} />
  }
}
