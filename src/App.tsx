import { INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH, INDOOR_PATH } from '@/pages/dev-indoor-maps/path'
import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate, Link, useLocation, useParams } from 'react-router-dom'
import { MapPinned } from 'lucide-react'
import { MiniMapProvider } from '@/components/map/mini-apps/MiniMapProvider'
import { standaloneRedirect, standaloneSite } from '@/lib/standalone'
import { Shell } from '@/components/layout/Shell'
import { ColorVisionPreview } from '@/components/ui/color-vision-preview'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Button } from '@/components/ui/button'
import { MapLoader } from '@/components/ui/map-loader'
import { useSiteWebMCP } from '@/lib/siteWebMCP'
import { usePageIcon } from '@/hooks/usePageIcon'
import Home from '@/pages/Home'
import MiscSection from '@/maps/pgdata/MiscSection'
import { ForestryVisit } from '@/pages/forestry-plan/Visit'
import { EnterWorkspace, WorkspaceMode } from '@/pages/forestry-plan/workspace/WorkspaceMode'

const SharedMapLayout = lazy(() =>
  import('@/components/layout/SharedMapLayout').then((m) => ({ default: m.SharedMapLayout })),
)
const FoodMap = lazy(() => import('@/maps/foodmap').then((m) => ({ default: m.FoodMap })))
const AirQualitySection = lazy(() => import('@/maps/airquality').then((m) => ({ default: m.AirQualitySection })))
const Labs = lazy(() => import('@/pages/Labs'))
const ScoreBuilderSection = lazy(() => import('@/maps/scorebuilder').then((m) => ({ default: m.ScoreBuilderSection })))
const EnmodsSection = lazy(() => import('@/maps/enmods/EnmodsSection'))
const ExplorerSection = lazy(() => import('@/maps/explorer').then((m) => ({ default: m.ExplorerSection })))
const PGDataSection = lazy(() => import('@/maps/pgdata').then((m) => ({ default: m.PGDataSection })))
const BcAssessmentSection = lazy(() => import('@/maps/bcassessment').then((m) => ({ default: m.BcAssessmentSection })))
const DevIndoorMaps = lazy(() => import('@/pages/DevIndoorMaps'))
const DevIndoorClasses = lazy(() => import('@/pages/DevIndoorClasses'))
const DevIndoorLive = lazy(() => import('@/pages/DevIndoorLive'))
const DevIndoorStats = lazy(() => import('@/pages/DevIndoorStats'))
const DevLibrary = lazy(() => import('@/pages/DevLibrary'))
const DevReports = lazy(() => import('@/pages/DevReports'))
const TreeTurnoverReport = lazy(() => import('@/pages/dev-reports/tree-turnover/TreeTurnoverReport'))
const DevGov = lazy(() => import('@/pages/DevGov'))
const DevGovAir = lazy(() => import('@/pages/DevGovAir'))
const LidarRouteSession = lazy(() =>
  import('@/pages/dev-lidar/LidarRoutes').then((m) => ({ default: m.LidarRouteSession })),
)
const LidarEntryRoute = lazy(() =>
  import('@/pages/dev-lidar/LidarRoutes').then((m) => ({ default: m.LidarEntryRoute })),
)
const DevLidar = lazy(() => import('@/pages/DevLidar'))
const DevLidarChange = lazy(() => import('@/pages/DevLidarChange'))
const DevLidarWalk = lazy(() => import('@/pages/DevLidarWalk'))
const DevAirphotos = lazy(() => import('@/pages/DevAirphotos'))
const DevLidarRestoration = lazy(() => import('@/pages/DevLidarRestoration'))
const DevNechako = lazy(() => import('@/pages/DevNechako'))
const DevNechakoPortal = lazy(() => import('@/pages/DevNechakoPortal'))
const DevFloodplains = lazy(() => import('@/pages/DevFloodplains'))
const DevColorPalettes = lazy(() => import('@/pages/DevColorPalettes'))
const DevPoster = lazy(() => import('@/pages/DevPoster'))
const DevTimelines = lazy(() => import('@/pages/DevTimelines'))
const DevIllustratedMap = lazy(() => import('@/pages/DevIllustratedMap'))
const DevEarlyLearning = lazy(() => import('@/pages/DevEarlyLearning'))
const DevBcerBoundaries = lazy(() => import('@/pages/DevBcerBoundaries'))
const DevDesign = lazy(() => import('@/pages/DevDesign'))
const DevLoad = lazy(() => import('@/pages/DevLoad'))
const DevView = lazy(() => import('@/pages/DevView'))
const DevGeoreference = lazy(() => import('@/pages/DevGeoreference'))
const DevData = lazy(() => import('@/pages/DevData'))
const DevCorridor = lazy(() => import('@/pages/DevCorridor'))
const DevMmgis = lazy(() => import('@/pages/DevMmgis'))
const DevUrban = lazy(() => import('@/pages/DevUrban'))
const DevInteract = lazy(() => import('@/pages/DevInteract'))
const DevInteractSewage = lazy(() => import('@/pages/DevInteractSewage'))
const BlockPlanning = lazy(() => import('@/pages/BlockPlanningWorkspace'))
const LegalWorkbench = lazy(() => import('@/pages/legal-workbench/Workspace'))
const LegalReview = lazy(() => import('@/pages/LegalReviewWorkspace'))
const ContractReview = lazy(() => import('@/pages/DevContractReview'))
const TimberVolume = lazy(() => import('@/pages/TimberVolumeWorkspace'))
const DevForestryVisuals = lazy(() => import('@/pages/ForestryVisualsWorkspace'))
const DevCcissSuitability = lazy(() => import('@/pages/DevCcissSuitability'))
const DevAcknowledgement = lazy(() => import('@/pages/DevAcknowledgement'))
const DevSentinel = lazy(() => import('@/pages/DevSentinel'))
const DevSentinelLab = lazy(() => import('@/pages/DevSentinelLab'))
const DevCloudburst = lazy(() => import('@/pages/DevCloudburst'))
const DevReliefLens = lazy(() => import('@/pages/dev-relief-lens'))
const DevViewshed = lazy(() => import('@/pages/DevViewshed'))
const DevDrone = lazy(() => import('@/pages/DevDrone'))
const DevViewshedTerrain = lazy(() => import('@/pages/DevViewshedTerrain'))
const DevAvastVolume = lazy(() => import('@/pages/DevAvastVolume'))
const DevThlbImpact = lazy(() => import('@/pages/DevThlbImpact'))
const DevFuelTypes = lazy(() => import('@/pages/DevFuelTypes'))
const OpenGround = lazy(() => import('@/pages/open-ground/OpenGround'))
const FishHabitat = lazy(() => import('@/pages/dev-fish-habitat/FishHabitat'))
const DevCutblocks = lazy(() => import('@/pages/DevCutblocks'))
const DevForestry = lazy(() => import('@/pages/DevForestry'))
const DevForestryTools = lazy(() => import('@/pages/DevForestryTools'))
const DevInterface = lazy(() => import('@/pages/DevInterface'))
const DevTimberSales = lazy(() => import('@/pages/DevTimberSales'))
const DevForestDrought = lazy(() => import('@/pages/DevForestDrought'))
const DevShrubFinder = lazy(() => import('@/pages/DevShrubFinder'))
const DevForestryFresh = lazy(() => import('@/pages/DevForestryFresh'))
const WatershedEca = lazy(() => import('@/pages/eca/WatershedEca'))
const DevForestryCastor = lazy(() => import('@/pages/DevForestryCastor'))
const DevForestryBlockSheets = lazy(() => import('@/pages/DevForestryBlockSheets'))
const DevTrace = lazy(() => import('@/pages/DevTrace'))
const DevBrazilInfrastructure = lazy(() =>
  import('@/pages/DevBrazilInfrastructure').then((m) => ({ default: m.DevBrazilInfrastructure })),
)
const DevForestryRoads = lazy(() => import('@/pages/ForestryRoadWorkspace'))
const Help = lazy(() => import('@/pages/help/Help'))
const StreamExamples = lazy(() => import('@/pages/dev-streams/StreamExamples'))
const DevTraffic = lazy(() => import('@/pages/DevTraffic'))
const DevTransit = lazy(() => import('@/pages/DevTransit'))
const DevCityAccess = lazy(() => import('@/pages/DevCityAccess'))
const DevBikeParking = lazy(() => import('@/pages/DevBikeParking'))
const DevVisits = lazy(() => import('@/pages/DevVisits'))
const DevSidewalks = lazy(() => import('@/pages/DevSidewalks'))
const DevTreeChange = lazy(() => import('@/pages/DevTreeChange'))
const DevIsochrone = lazy(() => import('@/pages/DevIsochrone'))
const DevTripPlanner = lazy(() => import('@/pages/DevTripPlanner'))
const DevAskMap = lazy(() => import('@/pages/DevAskMap'))
const DevFlatten = lazy(() => import('@/pages/DevFlatten'))
const DevOutdoors = lazy(() => import('@/pages/DevOutdoors'))
const Library = lazy(() => import('@/pages/Library'))
const SharedLink = lazy(() => import('@/pages/SharedLink'))
const Trips = lazy(() => import('@/pages/Trips'))
const DevTripOptions = lazy(() => import('@/pages/DevTripOptions'))
const DevSkiHills = lazy(() => import('@/pages/DevSkiHills'))
const DevMichaelSimulator = lazy(() => import('@/pages/DevMichaelSimulator'))
const MiniApps = lazy(() => import('@/pages/MiniApps'))
const Projects = lazy(() => import('@/pages/Projects'))
const DevRoadRadio = lazy(() => import('@/pages/DevRoadRadio'))
const DevBctsSales = lazy(() => import('@/pages/DevBctsSales'))
const DevCambio = lazy(() => import('@/pages/DevCambio'))
const DevVoyage = lazy(() => import('@/pages/DevVoyage'))
const DevWaterTemperature = lazy(() => import('@/pages/DevWaterTemperature'))
const DevWeatherStudio = lazy(() => import('@/pages/DevWeatherStudio'))
const DevWeather = lazy(() => import('@/pages/DevWeather'))
const DevBcer = lazy(() => import('@/pages/DevBcer'))
const DevDrillholes = lazy(() => import('@/pages/DevDrillholes'))
const DevGoldflow = lazy(() => import('@/pages/DevGoldflow'))
const AqMapSection = lazy(() => import('@/maps/aqmap').then((m) => ({ default: m.AqMapSection })))

function RouteLoadingFallback() {
  return (
    <div className="relative h-full min-h-64 bg-background">
      <MapLoader label="Loading map" />
    </div>
  )
}

/** Redirects a moved route while keeping its query string and hash. */
function LegacyRedirect({ to, view }: { to: string; view?: string }) {
  const { search, hash } = useLocation()
  if (view) {
    const params = new URLSearchParams(search)
    params.set('view', view)
    return <Navigate to={{ pathname: to, search: params.toString(), hash }} replace />
  }
  return <Navigate to={{ pathname: to, search, hash }} replace />
}

function LegacyProjectRedirect() {
  const { projectSlug = '' } = useParams()
  return <LegacyRedirect to={`/projects/${encodeURIComponent(projectSlug)}`} />
}

function MiscTabRedirect({ tab }: { tab: 'census' | 'boundaries' }) {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  params.set('tab', tab)
  return <Navigate to={{ pathname: '/misc', search: `?${params.toString()}`, hash }} replace />
}

function NotFound() {
  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-b from-background to-muted/30 px-6 py-16 text-center">
      <div className="max-w-md">
        <MapPinned className="mx-auto mb-5 h-12 w-12 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">404</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Map not found</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          This page may have moved, or the address may be incomplete.
        </p>
        <Button asChild className="mt-6">
          <Link to="/">Return to PGMaps</Link>
        </Button>
      </div>
    </div>
  )
}

function App() {
  const location = useLocation()
  if (standaloneSite === 'invalid')
    return (
      <p role="alert" className="p-6">
        This standalone site has an invalid configuration.
      </p>
    )
  if (standaloneSite) {
    const redirect = standaloneRedirect(standaloneSite, location)
    if (redirect) return <Navigate to={redirect} replace />
    return <Application />
  }
  return (
    <MiniMapProvider>
      <SiteTools />
      <Application />
    </MiniMapProvider>
  )
}

function SiteTools() {
  useSiteWebMCP()
  return null
}

function Application() {
  usePageIcon()

  return (
    <Shell>
      <ColorVisionPreview />
      <ErrorBoundary>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/mini-maps" element={<MiniApps />} />
            <Route path="/mini-apps" element={<LegacyRedirect to="/mini-maps" />} />
            <Route path="/explorer" element={<ExplorerSection />} />
            {/* The library, and where share links open (src/config/site.json's sharePath). */}
            <Route path="/library" element={<Library />} />
            <Route path="/s" element={<SharedLink />} />
            <Route path="/trips" element={<Trips />} />
            <Route path="/monitoring" element={<EnmodsSection />} />
            <Route element={<SharedMapLayout />}>
              <Route path="/foodmap" element={<FoodMap />} />
              <Route path="/airquality" element={<AirQualitySection />} />
              <Route path="/pgdata" element={<PGDataSection />} />
            </Route>
            <Route path="/census" element={<MiscTabRedirect tab="census" />} />
            <Route path="/socioeconomic" element={<MiscTabRedirect tab="census" />} />
            <Route path="/dev/boundaries" element={<MiscTabRedirect tab="boundaries" />} />
            <Route path="/parks" element={<Navigate to="/pgdata?tab=parks" replace />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:projectSlug" element={<Projects />} />
            {/* Projects graduated from the dev library; old links keep working. */}
            <Route path="/dev/atlas" element={<LegacyRedirect to="/projects/prince-george-census" />} />
            <Route path="/dev/fallout" element={<LegacyRedirect to="/projects/fallout" />} />
            <Route path="/dev/health/msp" element={<LegacyRedirect to="/projects/msp" />} />
            <Route
              path="/dev/climate-vulnerability"
              element={<LegacyRedirect to="/projects/climate-vulnerability" />}
            />
            <Route path="/dev/health/wait" element={<LegacyRedirect to="/projects/wait-times" />} />
            <Route
              path="/dev/health/wait/specialist"
              element={<LegacyRedirect to="/projects/wait-times" view="specialist" />}
            />
            <Route path="/dev/wait" element={<LegacyRedirect to="/projects/wait-times" />} />
            <Route
              path="/dev/wait/specialist"
              element={<LegacyRedirect to="/projects/wait-times" view="specialist" />}
            />
            <Route path="/dev/projects" element={<LegacyRedirect to="/projects" />} />
            <Route path="/dev/projects/:projectSlug" element={<LegacyProjectRedirect />} />
            <Route path="/labs" element={<Labs />} />
            {/* One pipeline, three pages; the keys keep each lab's state separate. */}
            <Route path="/score-builder" element={<ScoreBuilderSection key="index" lab="index" />} />
            <Route path="/density-lab" element={<ScoreBuilderSection key="density" lab="density" />} />
            <Route path="/correlation-lab" element={<ScoreBuilderSection key="correlate" lab="correlate" />} />
            <Route path="/misc" element={<MiscSection />} />
            <Route path="/bc-assessment" element={<BcAssessmentSection />} />
            <Route path="/dev" element={<DevLibrary />} />
            <Route path="/dev/reports" element={<DevReports />} />
            <Route path="/dev/reports/tree-turnover" element={<TreeTurnoverReport />} />
            <Route path={INDOOR_PATH} element={<DevIndoorMaps />} />
            <Route path={INDOOR_CLASSES_PATH} element={<DevIndoorClasses />} />
            <Route path={INDOOR_LIVE_PATH} element={<DevIndoorLive />} />
            <Route path="/dev/indoor-maps/stats" element={<DevIndoorStats />} />
            <Route path="/dev/gov" element={<DevGov />} />
            <Route path="/dev/gov/air" element={<DevGovAir />} />
            <Route path="/dev/lidar" element={<LidarRouteSession />}>
              <Route index element={<LidarEntryRoute />} />
              <Route path="explorer" element={<LidarEntryRoute explorer />} />
              <Route path="*" element={<DevLidar />} />
            </Route>
            <Route path="/dev/lidar/change" element={<DevLidarChange />} />
            <Route path="/dev/lidar/walk" element={<DevLidarWalk />} />
            <Route path="/dev/lidar/restoration" element={<DevLidarRestoration />} />
            <Route path="/dev/nechako" element={<DevNechako />} />
            <Route path="/dev/nechako/portal" element={<DevNechakoPortal />} />
            <Route path="/dev/floodplains" element={<DevFloodplains />} />
            <Route path="/dev/interface" element={<DevInterface />} />
            <Route path="/dev/color-palettes" element={<DevColorPalettes />} />
            <Route path="/dev/poster" element={<DevPoster />} />
            <Route path="/dev/timelines" element={<DevTimelines />} />
            <Route path="/dev/illustrated-map" element={<DevIllustratedMap />} />
            <Route path="/dev/early-learning" element={<DevEarlyLearning />} />
            <Route path="/dev/boundaries/bcer" element={<DevBcerBoundaries />} />
            <Route path="/dev/design" element={<DevDesign />} />
            <Route path="/dev/load" element={<DevLoad />} />
            <Route path="/dev/view" element={<DevView />} />
            <Route path="/dev/georeference" element={<DevGeoreference />} />
            <Route path="/dev/view/edit" element={<LegacyRedirect to="/dev/georeference" />} />
            <Route path="/dev/data" element={<DevData />} />
            <Route path="/dev/corridor" element={<DevCorridor />} />
            <Route path="/dev/site-diagram" element={<DevCorridor entry="diagram" />} />
            <Route path="/dev/mmgis" element={<DevMmgis />} />
            <Route path="/dev/urban" element={<DevUrban />} />
            <Route path="/dev/interact" element={<DevInteract />} />
            <Route path="/dev/interact/sewage" element={<DevInteractSewage />} />
            <Route element={<WorkspaceMode />}>
              <Route path="/dev/forestry/workspace" element={<EnterWorkspace />} />
              <Route path="/dev/forestry" element={<DevForestry />} />
              <Route path="/dev/forestry/tools" element={<DevForestryTools />} />
              <Route path="/dev/forestry/cutblock-editor" element={<DevCutblocks />} />
              <Route element={<ForestryVisit key="StandardsUnits" tool="standards-unit-builder" />}>
                <Route path="/dev/forestry/standards-unit-builder" element={<DevCutblocks initial="units" />} />
              </Route>
              <Route path="/dev/forestry/timber-sales" element={<DevTimberSales />} />
              <Route path="/dev/forestry/road-radio" element={<DevRoadRadio />} />
              <Route path="/dev/forestry/bcts-sales" element={<DevBctsSales />} />
              <Route path="/dev/forestry/drought-risk" element={<DevForestDrought />} />
              <Route path="/dev/forestry/road-restoration" element={<DevLidarRestoration />} />
              <Route path="/dev/forestry/shrub-finder" element={<DevShrubFinder />} />
              <Route path="/dev/forestry/fresh" element={<DevForestryFresh />} />
              <Route element={<ForestryVisit key="WatershedEca" tool="eca" />}>
                <Route path="/dev/forestry/eca" element={<WatershedEca />} />
              </Route>
              <Route path="/dev/forestry/castor" element={<DevForestryCastor />} />
              <Route path="/dev/forestry/airphotos" element={<DevAirphotos />} />
              <Route path="/dev/forestry/block-planning" element={<BlockPlanning />} />
              <Route path="/dev/forestry/legal-review" element={<LegalReview />} />
              <Route element={<ForestryVisit key="TimberVolume" tool="timber-volume" />}>
                <Route path="/dev/forestry/timber-volume" element={<TimberVolume />} />
              </Route>
              <Route path="/dev/forestry/patches" element={<LegacyRedirect to="/dev/forestry/block-planning" />} />
              <Route path="/dev/forestry/streams" element={<StreamExamples />} />
              <Route element={<ForestryVisit key="DevForestryRoads" tool="road-design" />}>
                <Route path="/dev/forestry/road-design" element={<DevForestryRoads />} />
              </Route>
              <Route path="/dev/forestry/block-sheets" element={<DevForestryBlockSheets />} />
              <Route path="/dev/forestry/roads" element={<LegacyRedirect to="/dev/forestry/road-design" />} />
              <Route element={<ForestryVisit key="DevForestryVisuals" tool="visual-quality" />}>
                <Route path="/dev/forestry/visual-quality" element={<DevForestryVisuals />} />
              </Route>
              <Route path="/dev/forestry/cciss-suitability" element={<DevCcissSuitability />} />
              <Route path="/dev/forestry/avast-volume" element={<DevAvastVolume />} />
              <Route element={<ForestryVisit key="DevThlbImpact" tool="thlb-impact" />}>
                <Route path="/dev/forestry/thlb-impact" element={<DevThlbImpact />} />
              </Route>
              <Route element={<ForestryVisit key="DevFuelTypes" tool="fuel-types" />}>
                <Route path="/dev/forestry/fuel-types" element={<DevFuelTypes />} />
              </Route>
              <Route path="/dev/forestry/fish-habitat" element={<FishHabitat />} />
              <Route path="/dev/forestry/open-ground" element={<OpenGround />} />
            </Route>
            <Route path="/dev/legal-rules" element={<LegalWorkbench />} />
            <Route path="/dev/contract-review" element={<ContractReview />} />
            <Route path="/dev/trace" element={<DevTrace />} />
            <Route path="/dev/brazil-infrastructure" element={<DevBrazilInfrastructure />} />
            {/* The road designer's help; `/help/*` also takes the old static help's addresses. */}
            <Route path="/help" element={<Help />} />
            <Route path="/help/*" element={<Help />} />
            <Route path="/dev/acknowledgement" element={<DevAcknowledgement />} />
            <Route path="/dev/networks" element={<Navigate to="/misc?tab=network" replace />} />
            <Route path="/dev/sentinel" element={<DevSentinel />} />
            <Route path="/dev/sentinel-lab" element={<DevSentinelLab />} />
            <Route path="/dev/cloudburst" element={<DevCloudburst />} />
            <Route path="/dev/relief-lens" element={<DevReliefLens />} />
            <Route path="/dev/viewshed" element={<DevViewshed />} />
            <Route path="/dev/drone" element={<DevDrone />} />
            <Route path="/dev/viewshed/terrain" element={<DevViewshedTerrain />} />
            <Route path="/dev/traffic" element={<DevTraffic />} />
            <Route path="/dev/transit" element={<DevTransit />} />
            <Route path="/dev/access" element={<DevCityAccess />} />
            <Route path="/dev/bike-parking" element={<DevBikeParking />} />
            <Route path="/dev/visits" element={<DevVisits />} />
            <Route path="/dev/sidewalks" element={<DevSidewalks />} />
            <Route path="/dev/tree-change" element={<DevTreeChange />} />
            <Route path="/dev/isochrone" element={<DevIsochrone />} />
            <Route path="/dev/trip-planner" element={<DevTripPlanner />} />
            <Route path="/dev/trip-options" element={<DevTripOptions />} />
            <Route path="/dev/ask-map" element={<DevAskMap />} />
            <Route path="/dev/flatten" element={<DevFlatten key="sf" />} />
            <Route path="/dev/flatten/pg" element={<DevFlatten key="pg" cityId="pg" />} />
            <Route path="/dev/outdoors" element={<DevOutdoors />} />
            <Route path="/dev/ski-hills" element={<DevSkiHills />} />
            <Route path="/dev/michael-simulator" element={<DevMichaelSimulator />} />
            <Route path="/dev/cambio" element={<DevCambio />} />
            <Route path="/dev/voyage" element={<DevVoyage />} />
            <Route path="/dev/water-temperature" element={<DevWaterTemperature />} />
            <Route path="/dev/weather-studio" element={<DevWeatherStudio />} />
            <Route path="/dev/weather" element={<DevWeather />} />
            <Route path="/dev/bcer" element={<DevBcer />} />
            <Route path="/dev/drillholes" element={<DevDrillholes />} />
            <Route path="/dev/goldflow" element={<DevGoldflow />} />
            <Route path="/dev/aqmap" element={<AqMapSection />} />
            <Route path="/dev/aqmap/main" element={<AqMapSection variant="main" />} />
            <Route path="/dev/aqmap/ring" element={<AqMapSection variant="ring" />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  )
}

export default App
