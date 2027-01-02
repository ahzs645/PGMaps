import { Box, MapPin, Palette, Ruler, ScanLine, Spline, Trees, Wrench } from 'lucide-react'
import type { ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { attributeLabel } from '../../attributes'
import type { SceneTool } from '../../ExplorerViews'
import type { LayerFocus } from '../../extras/rowFocus'
import type { SceneExtras } from '../../extras/useSceneExtras'
import type { RasterStack } from '../../rasters/useRasterStack'
import type { SceneCard, SceneController } from '../../useScene'
import { heading, pointChoices, showColour } from './choices'
import { control, Menu, tone } from './Menu'
import { RasterMenu } from './RasterMenu'
import { SceneSettings } from './SceneSettings'

/** The one place that chooses what colours the returns. Palette, range and categories are in the Points layer. */
function PointColours({ c }: { c: SceneController }) {
  const { cloud, s, channel } = c
  const visible = c.pointsShown
  const { basic, fields, segments, species, all, segmentActive, speciesActive } = pointChoices(c)
  return (
    <>
      <Menu
        label={visible ? 'Colour by ' + channel.label : 'Show points by colour'}
        className="min-w-0 shrink justify-start px-2 [@container(min-width:34rem)]:hidden"
        items={all}
        active={visible}
      >
        <Palette aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{!visible ? 'Points' : channel.key === 'rgb' ? 'RGB' : channel.label}</span>
      </Menu>
      <div className="hidden items-center gap-0.5 [@container(min-width:34rem)]:flex">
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
        {!!fields.length && (
          <Menu
            label="Point attributes"
            active={visible && !basic.includes(s.attribute) && !segmentActive && !speciesActive}
            items={fields}
          >
            <span className="hidden [@container(min-width:47rem)]:inline">Point attributes</span>
            <span className="[@container(min-width:47rem)]:hidden">Attributes</span>
          </Menu>
        )}
      </div>
    </>
  )
}

/** Things to do with the returns. Each works on the scene and can be put away again. */
function ToolsMenu({
  c,
  tool,
  onTool,
}: {
  c: SceneController
  tool?: SceneTool | null
  onTool?: (t: SceneTool) => void
}) {
  const card = (id: SceneCard, label: string, Icon: typeof Ruler, shortcut?: string): ActionMenuItem => ({
    id,
    label,
    icon: <Icon className="size-4" />,
    shortcut,
    checked: c.card === id,
    onSelect: () => c.openCard(c.card === id ? null : id),
  })
  const items: ActionMenuItem[] = [
    card('measure', 'Measure', Ruler, 'D'),
    card('clip', 'Clip box', Box, 'B'),
    card('trees', 'Find trees', Trees),
    ...(onTool
      ? [
          {
            id: 'section',
            label: 'Cross-section',
            icon: <ScanLine className="size-4" />,
            shortcut: 'T',
            checked: tool === 'section',
            onSelect: () => onTool('section'),
          },
        ]
      : []),
    ...(onTool && c.cloud.crs
      ? [
          {
            id: 'boundaries',
            label: 'Plot boundaries',
            icon: <Spline className="size-4" />,
            checked: tool === 'boundaries',
            onSelect: () => onTool('boundaries'),
          },
        ]
      : []),
    // Notes belong to the whole plot. A close-up has none.
    ...(onTool ? [card('notes', 'Notes and tour', MapPin)] : []),
  ]
  return (
    <Menu end label="Tools" items={items} active={!!tool || !!c.card}>
      <Wrench className="size-4" aria-hidden />
      <span className="hidden [@container(min-width:30rem)]:inline">Tools</span>
    </Menu>
  )
}

interface Props {
  c: SceneController
  /** Grids, tools with a panel and their rows belong to the whole plot. A close-up leaves them out. */
  grids?: { rasters: RasterStack; extras: SceneExtras; onRow: (row: LayerFocus) => void; onOpen: () => void }
  tool?: SceneTool | null
  onTool?: (tool: SceneTool) => void
}

/** Colour of the returns, then grids to add, tools to use and how the scene is drawn. Layers has everything else. */
export function QuickToolbar({ c, grids, tool, onTool }: Props) {
  return (
    <div
      role="group"
      aria-label="Scene toolbar"
      className="w-full min-w-0 shrink-0 border-b bg-background [container-type:inline-size]"
    >
      <div className="flex items-center gap-1 px-2 py-1 [@container(min-width:47rem)]:px-3">
        <PointColours c={c} />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {grids && <RasterMenu c={c} {...grids} />}
          <ToolsMenu c={c} tool={tool} onTool={onTool} />
          <SceneSettings c={c} className={cn(control, tone(), 'px-2')} />
        </div>
      </div>
    </div>
  )
}
