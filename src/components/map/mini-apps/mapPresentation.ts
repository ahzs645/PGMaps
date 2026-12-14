import {
  Activity,
  BarChart3,
  Building2,
  Bus,
  ChartScatter,
  Compass,
  Database,
  Droplets,
  Flame,
  FolderKanban,
  Footprints,
  Grid3x3,
  LandPlot,
  MapPin,
  PawPrint,
  RadioTower,
  ShieldAlert,
  Trash2,
  Trees,
  UtensilsCrossed,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { mapApp, mapLabel, type MapAppId, type MapTone } from '@/lib/mapApps/catalogue'

const icons = {
  explorer: Compass,
  food: UtensilsCrossed,
  parks: Trees,
  transit: Bus,
  ev: Zap,
  projects: FolderKanban,
  air: Wind,
  heatShade: Trees,
  water: Droplets,
  flood: Waves,
  drought: Droplets,
  monitoring: Activity,
  canue: Database,
  openLitterMap: Trash2,
  census: BarChart3,
  crime: ShieldAlert,
  walkability: Footprints,
  network: RadioTower,
  icbc: ShieldAlert,
  wars: PawPrint,
  assessment: Building2,
  parcelmap: LandPlot,
  bcer: Flame,
  remediation: ShieldAlert,
  index: MapPin,
  density: Grid3x3,
  correlate: ChartScatter,
} satisfies Record<MapAppId, LucideIcon>
const tones = {
  blue: 'text-blue-500',
  green: 'text-green-500',
  orange: 'text-orange-500',
  sky: 'text-sky-500',
  teal: 'text-teal-600',
  indigo: 'text-indigo-500',
  amber: 'text-amber-600',
  violet: 'text-violet-500',
  rose: 'text-rose-500',
} satisfies Record<MapTone, string>

export function mapLink<T extends MapAppId>(id: T, shortLabel?: string) {
  const app = mapApp(id)
  return { id, path: app.path, label: mapLabel(app), icon: icons[id], shortLabel }
}

export function mapDestination(id: MapAppId) {
  const app = mapApp(id)
  return { sectionPath: app.path, icon: icons[id], iconColor: tones[app.tone] }
}
