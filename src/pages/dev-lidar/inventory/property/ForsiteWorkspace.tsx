import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, BookOpen, MapPin } from 'lucide-react'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { SelectField } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import type { Basemap } from '../../basemaps'
import { examples } from './grid'
import { deck, lessons, lessonUrl, workshop } from './lessons'
import { HybridGuide } from './HybridGuide'
import register from './slides.tsv?raw'
import q from './quesnel-search.webp'
import t from './thompson-search.webp'
import o from './omineca-search.webp'
import rgb from './drone/EN22063_00-rgb.webp'
import nir from './drone/EN22063_00-nir.webp'

const PropertyWorkspace = lazy(() => import('./PropertyWorkspace'))
const DroneReview = lazy(() => import('./DroneReview'))
const images = { quesnel: q, thompson: t, omineca: o }
const pages = register
  .trim()
  .split('\n')
  .map((line) => {
    const [page, title, id, ...items] = line.split('\t')
    return { page, title, id, items }
  })
const groups = [
  ['Surface and habitat', 2, 7],
  ['Trees, timber and value', 7, 12],
  ['Hexagons and stands', 12, 19],
  ['Planning and carbon', 19, 21],
] as const
function Gallery({ site }: { site: (typeof examples)[number] }) {
  const navigate = useNavigate()
  const [index, showIndex] = useState(false)
  const [filter, search] = useState('')
  const selected = pages.filter((p) =>
    [p.page, p.title, ...p.items].join(' ').toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-muted/20" aria-label="Forsite workshop">
      <div className="mx-auto max-w-6xl pgmaps-toolbar-inset pb-16 pt-[var(--pgmaps-toolbar-top)] md:pt-8">
        <ToolPageHeader
          back={
            <Link className="inline-flex items-center gap-1 text-sm" to="/dev/lidar/">
              <ArrowLeft className="size-4" />
              LiDAR tools
            </Link>
          }
          title="Forsite examples"
          eyebrow="LiDAR workshop"
          eyebrowIcon={BookOpen}
          description="Explore the 2019 workshop with BC data. Select a study area, then open an example to run it in PGMaps."
        />
        <div className="my-5 flex flex-wrap items-end justify-between gap-3">
          <div className="flex gap-1">
            <Button size="sm" variant={index ? 'outline' : 'default'} onClick={() => showIndex(false)}>
              Live examples
            </Button>
            <Button size="sm" variant={index ? 'default' : 'outline'} onClick={() => showIndex(true)}>
              Slide index · 66
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <MapPin className="mb-2 size-4 text-muted-foreground" />
            <SelectField
              label="BC example · 9 ha"
              value={site.value}
              onChange={(e) => navigate(workshop + '?site=' + e.target.value, { replace: true })}
            >
              {examples.map((ex) => (
                <option key={ex.value} value={ex.value}>
                  {ex.label}
                </option>
              ))}
            </SelectField>
          </div>
        </div>
        <div className="mb-4 text-sm">
          <HybridGuide />
        </div>
        {index ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              220 items from Craig Robinson’s workshop. Expand a page for its views, calculations and methods. Related
              examples demonstrate the nearest PGMaps workflow. The workshop’s original sites, proprietary models and
              historical outputs are not reproduced.
            </p>
            <input
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={filter}
              onChange={(e) => search(e.target.value)}
              type="search"
              aria-label="Filter slides"
              placeholder="Find a page, method or table"
            />
            {!selected.length && <p className="text-sm">No matching slides.</p>}
            {selected.map((p) => {
              const lesson = lessons.find((l) => l.id === p.id)
              return (
                <details className="rounded-lg border bg-background px-4 py-3" key={p.page}>
                  <summary className="cursor-pointer text-sm font-medium">
                    <span className="mr-3 inline-block w-5 text-muted-foreground">{p.page}</span>
                    {p.title}
                  </summary>
                  <ul className="my-3 list-disc space-y-1 pl-6 text-sm">
                    {p.items.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                  <div className="mb-3 text-sm text-muted-foreground">
                    {lesson?.note ?? 'Workshop context and operational guidance. Refer to the source slide.'}
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm">
                    {lesson && (
                      <Link className="font-medium underline" to={lessonUrl(lesson.id, site.value)}>
                        Try {lesson.title}
                      </Link>
                    )}
                    <a className="underline" href={deck + '#page=' + p.page} target="_blank" rel="noreferrer">
                      Source page {p.page}
                    </a>
                  </div>
                </details>
              )
            })}
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {lessons.slice(0, 2).map((l, i) => (
                <Link
                  key={l.id}
                  to={lessonUrl(l.id, site.value)}
                  className="group overflow-hidden rounded-xl border bg-background hover:border-primary"
                >
                  <div
                    className="flex aspect-[3/1] bg-muted"
                    role="img"
                    aria-label={i ? 'Visible light and infrared at EN22063' : site.label + ' original and review dots'}
                  >
                    {(i ? [rgb, nir] : [images[site.value]]).map((url) => (
                      <div
                        key={url}
                        className="flex-1 bg-cover bg-center"
                        style={{ backgroundImage: 'url(' + url + ')' }}
                      />
                    ))}
                  </div>
                  <div className="space-y-1.5 p-4">
                    <p className="text-xs font-medium text-muted-foreground">
                      {i ? 'BorFIT · 13 northern BC plots' : site.label + ' · 9 ha'}
                    </p>
                    <h2 className="flex items-center justify-between text-lg font-semibold">
                      {l.title}
                      <ArrowUpRight className="size-5" />
                    </h2>
                    <p className="text-sm text-muted-foreground">{l.note}</p>
                  </div>
                </Link>
              ))}
            </div>
            {groups.map(([label, start, end]) => (
              <section className="mt-7" key={label}>
                <h2 className="mb-3 text-base font-semibold">{label}</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {lessons.slice(start, end).map((l) => (
                    <Link
                      key={l.id}
                      to={lessonUrl(l.id, site.value)}
                      className="space-y-1.5 rounded-lg border bg-background p-4 hover:border-primary"
                    >
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        Pages {l.pages}
                        <ArrowUpRight className="size-4" />
                      </div>
                      <h3 className="font-semibold">{l.title}</h3>
                      <p className="text-sm text-muted-foreground">{l.note}</p>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
            <div className="mt-6 flex flex-wrap gap-4 border-t py-4 text-sm">
              <Link className="underline" to="/dev/lidar/inventory/?property=1">
                Use your own property
              </Link>
              <Link className="underline" to="/dev/lidar/trees/">
                3D tree inspector
              </Link>
              <Link className="underline" to="/dev/forestry/visual-quality/">
                Viewpoint assessment
              </Link>
              <Link className="underline" to="/dev/forestry/road-design/">
                Road design
              </Link>
              <a className="underline" href={deck} target="_blank" rel="noreferrer">
                Original workshop PDF
              </a>
            </div>
          </>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Independent research examples. Published formulas, sites and coverage differ. Contains information licensed
          under the Open Government Licence – British Columbia. Drone imagery adapted from Kruse et al. (2026),{' '}
          <a className="underline" href="https://doi.org/10.1594/PANGAEA.995738">
            PANGAEA
          </a>
          , CC BY 4.0.
        </p>
      </div>
    </div>
  )
}

export default function ForsiteWorkspace({ basemap }: { basemap: Basemap }) {
  const [params] = useSearchParams(),
    navigate = useNavigate()
  const site = examples.find((e) => e.value === params.get('site')) ?? examples[0]
  const lesson = lessons.find((l) => l.id === params.get('example'))
  const [revision, restart] = useState(0)
  const back = () => navigate(workshop + '?site=' + site.value)
  if (!lesson) return <Gallery site={site} />
  const testing = params.get('variant') === 'test'
  const scenario = {
    lesson,
    site,
    testing,
    reset: () => {
      restart((v) => v + 1)
      navigate(lessonUrl(lesson.id, site.value), { replace: true })
    },
  }
  // Only a change of model inputs needs a new worker. A view trial keeps
  // the current estimates, selection and any traced catchment available.
  const key = [lesson.id, site.value, revision, testing && !!lesson.trial.settings, params.get('plot')].join('-')
  return (
    <Suspense
      fallback={
        <InlineAlert loading className="m-4">
          Opening example…
        </InlineAlert>
      }
    >
      {lesson.id === 'drone' ? (
        <DroneReview key={key} basemap={basemap} close={back} scenario={scenario} />
      ) : (
        <PropertyWorkspace key={key} basemap={basemap} scenario={scenario} close={back} />
      )}
    </Suspense>
  )
}
