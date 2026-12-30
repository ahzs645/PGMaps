import { useState } from 'react'
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { frameTicks, sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import type { TwinSupports } from './model'
import { Section } from './parts'
import { useTwin } from './store'
import { CLEARANCE, fallSection, reachColors, reachWords, type SpanTrees, type TallTree } from './tallTrees'

const INSET = { top: 14, right: 6, bottom: 20, left: 30 }

/** One tree beside the line from the side: standing, the way its tip would take, and the wires. */
function FallFigure({ tree, trees, name }: { tree: TallTree; trees: SpanTrees; name: string }) {
  const { ground, crowns, wires, arc, reached, x, y } = fallSection(tree, trees.wires, trees.length)
  const color = reachColors[tree.reach]
  const near = wires.filter((wire) => wire.nearest)
  const limit = Array.from({ length: 73 }, (_, i) => {
    const angle = (i * 5 * Math.PI) / 180
    return { x: near[0].x + CLEARANCE * Math.cos(angle), y: near[0].y + CLEARANCE * Math.sin(angle) }
  })
  const layers: Layer[] = [
    {
      kind: 'area',
      name: 'Other plants in the scan',
      span: 'top to ground',
      color: '#7fb07a',
      print: '#4d7c0f',
      opacity: 0.28,
      points: crowns,
    },
    { kind: 'area', name: 'Ground', color: '#2a2d2c', print: '#57534e', points: ground },
    { kind: 'line', color: '#8c9196', size: 1.2, points: ground },
    { kind: 'line', color: '#ff5a4d', size: 1, dash: [2, 4], points: limit },
    { kind: 'line', name: 'Way its tip would fall', color, print: '#b45309', size: 1.6, dash: [5, 4], points: arc },
    { kind: 'line', name: 'Closest it comes', color, print: '#b45309', size: 2, points: [{ x: 0, y: 0 }, reached] },
    {
      kind: 'trees',
      name: 'The tree',
      span: 'top to ground',
      color: '#a8dba2',
      print: '#166534',
      size: 2.4,
      points: [{ x: 0, y: tree.height, to: 0 }],
    },
    { kind: 'dots', name: 'Wires', color: '#fff6de', print: '#1d4ed8', size: 3.4, points: wires },
  ]
  const title = `${name}: ${tree.height.toFixed(1)} m tree and the nearest wire`
  return (
    <FigureMenu
      build={() =>
        sectionFigure({ title, xLabel: 'From the foot of the tree towards the wire (m)', unit: 'Height (m)', layers })
      }
    >
      <CorridorPlot
        label={`${title}, ${tree.nearest.distance.toFixed(1)} m apart. ${reachWords(tree)}.`}
        layers={layers}
        x={x}
        y={y}
        // One metre is as long up as it is across, so the fall is a true circle.
        height={(width) =>
          ((width - INSET.left - INSET.right) * (y[1] - y[0])) / (x[1] - x[0]) + INSET.top + INSET.bottom
        }
        inset={INSET}
        xAxis={(frame) => ({ ticks: frameTicks(frame, 'x').map((value) => ({ value, label: `${value} m` })) })}
        yAxis={(frame) => ({
          ticks: frameTicks(frame, 'y').map((value) => ({ value, label: `${value}` })),
          grid: true,
        })}
        notes={[{ x: near[0].x, y: near[0].y + 0.8, text: 'Nearest wire', short: 'Wire', color: '#fff6de' }]}
      />
    </FigureMenu>
  )
}

const least = (trees: readonly TallTree[], of: (tree: TallTree) => number) =>
  trees.reduce((a, b) => (of(b) < of(a) ? b : a))
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-CA')} ${count === 1 ? one : many}`

/** What a scan says of the trees beside one span: how many could reach its wires, and one of them drawn. */
export function SpanTallTrees({ trees, name, taken }: { trees: SpanTrees; name: string; taken: string }) {
  const { tallTree, setTallTree } = useTwin()
  const [own, setOwn] = useState(0)
  const { touch, near, strip } = trees
  const listed = [...touch, ...near]
  const picked = trees.trees.findIndex(({ id }) => id === tallTree)
  const at = picked >= 0 ? picked : Math.min(own, trees.trees.length - 1)
  const tree = trees.trees[at]
  const outside = touch.filter((item) => item.outside).length
  const step = (by: number) => {
    const next = (at + by + trees.trees.length) % trees.trees.length
    setOwn(next)
    // Once a tree is marked on the map, the mark follows the picture.
    if (picked >= 0) setTallTree(trees.trees[next].id)
  }
  const edges = strip.filter(({ metres }) => metres !== null)
  return (
    <div className="tw-talltrees">
      {listed.length > 0 && (
        <dl className="tw-facts">
          <div>
            <dt>Could reach the wire</dt>
            <dd>{plural(touch.length, 'tree')}</dd>
          </div>
          <div>
            <dt>Would stop within {CLEARANCE} m of it</dt>
            <dd>{near.length} more</dd>
          </div>
          <div>
            <dt>Tallest of them</dt>
            <dd>{least(listed, (item) => -item.height).height.toFixed(1)} m</dd>
          </div>
          <div>
            <dt>Nearest of them</dt>
            <dd>{least(listed, (item) => item.nearest.distance).nearest.distance.toFixed(1)} m from the wire</dd>
          </div>
        </dl>
      )}
      <p>
        {listed.length === 0 &&
          `No tree beside this span is tall enough to come within ${CLEARANCE}\u00a0m of a wire. ${tree ? `The one that comes closest ${reachWords(tree).replace(/^F/, 'f')}. ` : ''}`}
        {touch.length > 0 &&
          (outside === touch.length
            ? `${touch.length === 1 ? 'It stands' : touch.length === 2 ? 'Both stand' : `All ${touch.length} stand`} outside the cleared strip. `
            : `${outside} of the ${touch.length} stand outside the cleared strip. `)}
        The scan shows {plural(trees.seen, 'treetop')} over 5 m within {trees.side} m of the line
        {edges.length > 0 &&
          `, and the trees begin about ${edges.map(({ side, metres }) => `${metres} m from it on the ${side} side`).join(' and ')}`}
        .
      </p>
      {tree && (
        <>
          <div className="tw-treepick">
            <b style={{ color: cssPictureColour(reachColors[tree.reach]) }}>
              {tree.height.toFixed(1)} m tree, {tree.nearest.distance.toFixed(1)} m from the wire
            </b>
            {trees.trees.length > 1 && (
              <div role="group" aria-label="Step through the trees">
                <Button size="icon-xs" variant="ghost" aria-label="Previous tree" onClick={() => step(-1)}>
                  <ChevronLeft />
                </Button>
                <small>
                  {at + 1} of {trees.trees.length}
                </small>
                <Button size="icon-xs" variant="ghost" aria-label="Next tree" onClick={() => step(1)}>
                  <ChevronRight />
                </Button>
              </div>
            )}
          </div>
          <FallFigure tree={tree} trees={trees} name={name} />
          <p>
            {reachWords(tree)}. The solid line is its stem at the closest it comes, the dashed one the way its tip would
            take.
          </p>
          <div className="tw-foot">
            <Button
              size="xs"
              variant="outline"
              aria-pressed={picked >= 0}
              onClick={() => setTallTree(picked >= 0 ? null : tree.id)}
            >
              <MapPin size={12} /> {picked >= 0 ? 'Clear the mark' : 'Show it on the map'}
            </Button>
          </div>
        </>
      )}
      <p className="tw-legend">
        Places and heights are measured, as they stood in {taken}. The rest is worked out: a tree counts when it is
        taller than the straight distance from its foot to the wire, as if it fell whole and stiff, straight at it. The
        count is approximate, because crowns that touch can read as one tree or two. Lean, wind, a stem that snaps
        higher up, growth since the scan and the swing of the wire are left out. Nothing here tells which trees are sick
        or likely to fall. The dotted ring is {CLEARANCE} m from the wire, an example limit.
      </p>
    </div>
  )
}

/** The scanned spans of a line, one at a time, the one with the most trees that could reach it first. */
export function TallTrees({ supports }: { supports: TwinSupports }) {
  const { tallTree } = useTwin()
  const spans = supports.route.flatMap((_, index) => {
    const trees = supports.tallTrees?.(index)
    return trees ? [{ index, trees }] : []
  })
  const [chosen, setChosen] = useState(() =>
    spans.reduce((best, { trees }, i) => (trees.touch.length > spans[best].trees.touch.length ? i : best), 0),
  )
  const [followed, setFollowed] = useState<string | null>(null)
  // A tree pressed on the map brings its span with it.
  if (tallTree !== followed) {
    setFollowed(tallTree)
    const span = spans.findIndex(({ trees }) => trees.trees.some(({ id }) => id === tallTree))
    if (span >= 0) setChosen(span)
  }
  if (!spans.length) return null
  const { index, trees } = spans[chosen]
  const taken = supports.profile?.(index)?.taken ?? ''
  const total = spans.reduce((sum, span) => sum + span.trees.touch.length, 0)
  return (
    <Section title="Trees tall enough to reach a wire" detail={`${total} beside ${plural(spans.length, 'span')}`}>
      <div className="tw-spanpick" role="group" aria-label="Span">
        {spans.map((span, i) => (
          <button key={span.index} type="button" aria-pressed={i === chosen} onClick={() => setChosen(i)}>
            Span {span.index + 1}
            <small>{span.trees.touch.length || 'none'}</small>
          </button>
        ))}
      </div>
      <SpanTallTrees key={index} trees={trees} name={`Span ${index + 1}`} taken={taken} />
    </Section>
  )
}
