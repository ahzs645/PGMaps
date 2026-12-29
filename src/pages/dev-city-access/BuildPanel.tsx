import type { ReactNode } from 'react'
import { PencilLine, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { Slider } from '@/components/ui/slider'
import { StatGroup } from '@/components/ui/stat-group'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { firmness } from '@/lib/cityAccess/testRuns'
import type { BuildGoal, BuildStep, CityAccess } from '@/lib/cityAccess/types'
import { formatNumber } from '@/lib/format'
import { FIRMNESS_LABEL, LINK_COLORS } from './look'
import { percentText } from './text'

type Props = {
  city: CityAccess
  goal: BuildGoal
  built: number
  selected: number | null
  onGoal: (id: string) => void
  onBuilt: (count: number) => void
  onLink: (link: number) => void
  onDraw: () => void
  /** Sits between the figures and the list, which runs to the end of the panel. */
  children: ReactNode
}

const saved = ({ people }: BuildStep) =>
  people ? `${formatNumber(people)} people save a minute or more` : 'Small savings only'
const tenth = (share: number) => `${(share * 100).toFixed(1)}%`

export function BuildPanel({ city, goal, built, selected, onGoal, onBuilt, onLink, onDraw, children }: Props) {
  const { goals, links } = city.links
  const { runs, first } = city.built.tests
  const firm = goal.steps.filter((step) => firmness(step.held) === 'firm').length
  const last = built ? goal.steps[built - 1] : null
  const chosen = goal.steps.findIndex((step) => step.link === selected)
  const partners = goal.steps[chosen]?.with ?? []
  const total = goal.steps.reduce((sum, step) => sum + step.gain, 0)
  const gained = goal.steps.slice(0, built).reduce((sum, step) => sum + step.gain, 0)
  return (
    <>
      <SidebarSection
        title="Build order"
        icon={Route}
        subtitle={`${links.length} links proposed in the city plan, best return a kilometre first`}
      >
        <SelectField label="Judged by" value={goal.id} onChange={(event) => onGoal(event.target.value)}>
          {goals.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{goal.description}</p>
        <div className="mt-3">
          <label id="built-links" className="text-xs font-medium">
            Links built: {built} of {goal.steps.length}
          </label>
          <Slider
            aria-labelledby="built-links"
            className="mt-2"
            min={0}
            max={goal.steps.length}
            step={1}
            value={[built]}
            onValueChange={([count]) => onBuilt(count)}
          />
        </div>
        <StatGroup
          className="mt-3"
          variant="tiles"
          size="sm"
          columns={3}
          items={[
            { label: 'Kilometres', value: (last?.km ?? 0).toFixed(1) },
            { label: 'Of the full benefit', value: `${Math.round((gained / total) * 100)}%` },
            { label: 'Calm rides in time', value: tenth(last?.share ?? goal.share) },
          ]}
        />
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {tenth(goal.share)} of these trips are a calm ride within the standard with nothing built, and{' '}
          {tenth(goal.steps.at(-1)?.share ?? goal.share)} with every link that helps. Links mostly make rides shorter
          and calmer; they cannot bring a far shop near.
        </p>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {firm} links are firm: among the first {first} in at least 80% of {runs} runs with other assumptions. Trust
          those more than the exact order.
        </p>
        <Button className="mt-3" variant="outline" size="sm" onClick={onDraw}>
          <PencilLine className="size-4" />
          Try your own link
        </Button>
      </SidebarSection>
      {selected !== null && (
        <SidebarSection title={links[selected].name} subtitle="Selected link">
          <KeyValueRows
            variant="grid"
            rows={[
              { label: 'Place in the order', value: chosen < 0 ? 'Adds nothing to this goal' : String(chosen + 1) },
              { label: 'Length', value: `${links[selected].km.toFixed(2)} km` },
              ...(chosen < 0
                ? []
                : [
                    { label: 'Save a minute or more', value: `${formatNumber(goal.steps[chosen].people)} people` },
                    {
                      label: `Among the first ${first}`,
                      value: `${percentText(goal.steps[chosen].held)} of ${runs} test runs`,
                    },
                  ]),
              ...partners.map((partner) => ({ label: 'Worth building with', value: links[partner].name })),
              { label: 'Cyclist crashes within 30 m', value: formatNumber(links[selected].crashes) },
            ]}
          />
        </SidebarSection>
      )}
      {children}
      <VirtualResultList
        items={goal.steps}
        label="Links in build order"
        getKey={(step) => String(step.link)}
        estimateSize={64}
      >
        {(step) => {
          const link = links[step.link]
          const place = goal.steps.indexOf(step)
          return (
            <ResultRow
              className="border-b"
              title={`${place + 1}. ${link.name}`}
              subtitle={[
                FIRMNESS_LABEL[firmness(step.held)],
                saved(step),
                link.crashes && `${link.crashes} cyclist ${link.crashes === 1 ? 'crash' : 'crashes'} beside it`,
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={`${link.km.toFixed(1)} km`}
              dotColor={place < built ? LINK_COLORS.built : LINK_COLORS.next}
              selected={selected === step.link}
              onClick={() => onLink(step.link)}
            />
          )
        }}
      </VirtualResultList>
    </>
  )
}
