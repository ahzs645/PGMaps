import { useState, type ReactNode } from 'react'
import { ArrowLeftRight, ChevronDown, CircleHelp, Grid2X2, Layers3, Mountain, Palette } from 'lucide-react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { attributeLabel, continuous, RAMPS, type Ramp } from '../../attributes'
import type { ExplorerView } from '../../ExplorerViews'
import { SURFACES, type SurfaceField } from '../../sceneData'
import { TILE_METRICS } from '../../tileMetrics'
import type { SceneController } from '../../useScene'
import { choice, heading, pointChoices, showColour } from './choices'
import { ProductGuide, useSurveyProducts } from './ProductGuide'

interface Props {
  c: SceneController
  open: (view: ExplorerView) => void
  onStyles: () => void
}

const control =
  'flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 touch:h-10 [@container(min-width:43rem)]:px-2.5'
const tone = (active = false) =>
  active ? 'bg-teal-700 text-white hover:bg-teal-800 hover:text-white' : 'hover:bg-muted aria-expanded:bg-muted'

function Menu({
  label,
  children,
  items,
  active,
  end,
  className,
}: {
  label: string
  children?: ReactNode
  items: ActionMenuItem[]
  active?: boolean
  end?: boolean
  className?: string
}) {
  return (
    <ActionMenu
      label={label}
      align={end ? 'end' : 'start'}
      width={284}
      items={items}
      triggerClassName={cn(control, tone(active), className)}
      trigger={
        <>
          {children ?? label}
          <ChevronDown className="size-3.5 shrink-0 opacity-75" aria-hidden />
        </>
      }
    />
  )
}

function PointColours({ c, onStyles }: Pick<Props, 'c' | 'onStyles'>) {
  const { cloud, s, channel } = c
  const visible = !(s.hidePoints && c.backdrop)
  const { basic, fields, segments, species, all, segmentActive, speciesActive } = pointChoices(c)
  const styles: ActionMenuItem = {
    id: 'styles',
    label: 'Colour and filter controls',
    icon: <Palette />,
    onSelect: onStyles,
  }
  const more: ActionMenuItem[] = [{ type: 'separator', id: 'more' }, styles]
  return (
    <>
      <Menu
        label={visible ? 'Colour by ' + channel.label : 'Show points by colour'}
        className="min-w-0 shrink justify-start px-2 [@container(min-width:32rem)]:hidden"
        items={[...all, ...more]}
        active={visible}
      >
        <Palette aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{!visible ? 'Points' : channel.key === 'rgb' ? 'RGB' : channel.label}</span>
      </Menu>
      <div className="hidden items-center gap-0.5 [@container(min-width:32rem)]:flex">
        {basic.map((key) => {
          const active = visible && s.attribute === key
          return (
            <Button
              key={key}
              type="button"
              variant="ghost"
              className={cn(control, tone(active), 'touch:min-w-10')}
              title={attributeLabel(cloud, key)}
              aria-pressed={active}
              onClick={() => showColour(c, key)}
            >
              {key === 'rgb' ? 'RGB' : cloud.local && !cloud.local.normalized ? 'Z above minimum' : 'Height'}
            </Button>
          )
        })}
        {!!segments.length && (
          <Menu label="Segments by model" active={visible && segmentActive} items={segments}>
            Segments
          </Menu>
        )}
        {!!species.length && (
          <Menu
            label="Species"
            active={visible && speciesActive}
            items={[heading('predictions', 'Experimental predictions'), ...species]}
          />
        )}
        <Menu
          label="Point attributes"
          active={visible && !basic.includes(s.attribute) && !segmentActive && !speciesActive}
          items={[...fields, ...more]}
        >
          <span className="hidden [@container(min-width:43rem)]:inline">Point attributes</span>
          <span className="[@container(min-width:43rem)]:hidden">Attributes</span>
        </Menu>
      </div>
    </>
  )
}

function GridControls({ c }: Pick<Props, 'c'>) {
  const { s, cloud, patch } = c
  const surface = s.mode === 'surface'
  const relative = cloud.local && !cloud.local.normalized
  const name = (key: SurfaceField) => (relative ? SURFACES[key].replace('height', 'Z above minimum') : SURFACES[key])
  const short: Record<SurfaceField, string> = {
    max: relative ? 'Max local Z' : 'Max height',
    mean: relative ? 'Avg local Z' : 'Avg height',
    min: relative ? 'Min local Z' : 'Min height',
    count: 'Returns',
    terrain: 'Avg terrain',
    elevation: 'Max elev.',
  }
  const fields = (Object.keys(SURFACES) as SurfaceField[]).filter((k) =>
    k === 'terrain' ? !!cloud.elevation && !cloud.local : k !== 'elevation' || !!cloud.elevation,
  )
  return (
    <>
      {surface ? (
        <Menu
          label={'Surface field · ' + name(s.surface)}
          className="min-w-0 shrink px-2"
          active
          items={[
            ...fields.map((key) =>
              choice(key, name(key), key === s.surface, () => patch({ surface: key, scale: null })),
            ),
            ...(s.surface === 'count'
              ? []
              : [
                  heading('display', 'Display'),
                  choice('relief', 'Relief', !s.flat, () => patch({ flat: false })),
                  choice('flat', 'Flat', s.flat, () => patch({ flat: true })),
                ]),
          ]}
        >
          <span className="truncate [@container(min-width:26rem)]:hidden">{short[s.surface]}</span>
          <span className="hidden truncate [@container(min-width:26rem)]:block">{name(s.surface)}</span>
        </Menu>
      ) : (
        <span className="truncate px-1 text-xs font-medium">
          Returns<span className="hidden [@container(min-width:26rem)]:inline"> per voxel</span>
        </span>
      )}
      <Menu
        label={'Grid spacing · ' + s.cell + ' m'}
        items={[0.5, 1, 2, 5].map((size) =>
          choice(String(size), size + ' m', s.cell === size, () => patch({ cell: size, minimum: 1, scale: null })),
        )}
      >
        <Grid2X2 className="hidden size-3.5 [@container(min-width:32rem)]:block" aria-hidden />
        {s.cell} m
      </Menu>
    </>
  )
}

function PaletteMenu({ c, onStyles }: Pick<Props, 'c' | 'onStyles'>) {
  const { s, patch } = c
  const swatch = (ramp: Ramp) => (
    <span
      className={cn('h-3 w-7 rounded-sm ring-1 ring-inset ring-black/10', s.reverse && 'rotate-180')}
      style={{ background: 'linear-gradient(to right,' + RAMPS[ramp].join(',') + ')' }}
    />
  )
  return (
    <Menu
      end
      label={'Palette · ' + s.ramp}
      items={[
        ...(Object.keys(RAMPS) as Ramp[]).map((ramp) => ({
          id: ramp,
          label: ramp === s.ramp ? ramp + ' (current)' : ramp,
          icon: swatch(ramp),
          onSelect: () => patch({ ramp }),
        })),
        { type: 'separator', id: 'options' },
        { id: 'reverse', label: 'Reverse colours', checked: s.reverse, onSelect: () => patch({ reverse: !s.reverse }) },
        ...(!s.hidePoints || !c.backdrop
          ? [{ id: 'scale', label: 'Adjust colour range', icon: <ArrowLeftRight />, onSelect: onStyles }]
          : []),
      ]}
    >
      {swatch(s.ramp)}
      <span className="hidden [@container(min-width:43rem)]:inline">{s.ramp}</span>
    </Menu>
  )
}

function RasterMenu({ c, open }: Pick<Props, 'c' | 'open'>) {
  const { cloud, patch } = c
  const [trigger, setTrigger] = useState<HTMLSpanElement | null>(null)
  const [guide, setGuide] = useState<{ portal: HTMLElement | null } | null>(null)
  const products = useSurveyProducts(c, open)
  const openLayers = () => open('rasters')
  const items: ActionMenuItem[] = []
  if (products.actions.length) {
    items.push(heading('source', 'Survey products'), ...products.actions, {
      id: 'guide',
      label: 'About survey products',
      icon: <CircleHelp />,
      // Keep the dialog inside the expanded viewer's keyboard focus boundary.
      onSelect: () => setGuide({ portal: trigger?.closest<HTMLElement>('[data-fullscreen="true"]') ?? null }),
    })
  }
  if (!cloud.local) items.push({ id: 'layers', label: 'Raster layers', icon: <Layers3 />, onSelect: openLayers })
  const surface = (key: SurfaceField, label: string, flat = false) => {
    items.push({
      id: key + '-' + flat,
      label,
      icon: flat ? <Grid2X2 /> : <Mountain />,
      onSelect: () => {
        open('surface')
        patch({ surface: key, flat, scale: null })
      },
    })
  }
  items.push(heading('grid', 'Filtered returns · ' + c.s.cell + ' m grid'))
  const elevation = cloud.local && !cloud.local.normalized && cloud.elevation
  surface(elevation ? 'elevation' : 'max', elevation ? 'Flat elevation map' : 'Flat height map', true)
  if (!elevation) surface('max', 'Height relief')
  if (cloud.elevation) surface('elevation', 'Elevation relief')
  if (cloud.elevation && !cloud.local) surface('terrain', 'Terrain relief')
  surface('count', 'Return count', true)
  return (
    <>
      <Menu end label="Raster" items={items} active={!!c.backdrop && c.s.hidePoints}>
        <Layers3 className="hidden size-4 [@container(min-width:43rem)]:block" aria-hidden />
        <span ref={setTrigger}>Raster</span>
      </Menu>
      {guide && (
        <ProductGuide {...products} portal={guide.portal} openLayers={openLayers} close={() => setGuide(null)} />
      )}
    </>
  )
}

export function QuickToolbar({ c, open, onStyles }: Props) {
  if (c.s.mode === 'tiles') return null
  const points = c.s.mode === 'points'
  const sheet = c.s.hidePoints && c.backdrop
  const fixedDifference =
    c.s.sheet === 'tiles' &&
    c.s.compare === 'delta' &&
    TILE_METRICS.some((m) => m.key === c.s.metric && m.modelDependent)
  const palette = sheet ? !!sheet.domain && !fixedDifference : !points || continuous(c.channel)
  return (
    <div
      role="group"
      aria-label="Scene colours and grids"
      className="w-full min-w-0 shrink-0 border-b bg-background [container-type:inline-size]"
    >
      <div className="flex items-center gap-1 px-2 py-1 [@container(min-width:43rem)]:px-3">
        {points ? <PointColours c={c} onStyles={onStyles} /> : <GridControls c={c} />}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {palette && <PaletteMenu c={c} onStyles={onStyles} />}
          <span className="h-5 w-px bg-border" aria-hidden />
          <RasterMenu c={c} open={open} />
        </div>
      </div>
    </div>
  )
}
