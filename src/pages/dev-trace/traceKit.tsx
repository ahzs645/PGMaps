import {
  ArrowLeftRight,
  Box,
  BadgeCheck,
  ChartColumn,
  CirclePlay,
  ClipboardList,
  Info,
  Download,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  Files,
  Filter,
  Globe2,
  HandCoins,
  Languages,
  ListOrdered,
  MapPin,
  MapPinned,
  Package,
  PanelsTopLeft,
  Printer,
  Recycle,
  RotateCcw,
  Route,
  Scale,
  Settings2,
  Store,
  Truck,
  Undo2,
  Upload,
  Warehouse,
} from 'lucide-react'
import { layoutIconIds, type WorkspaceKit } from '@/components/interfaces/workspaceKit'
import { parseWorkspaceLayouts } from '@/components/interfaces/workspaceLayoutSchema'
import type { Section } from './shared'
import type { useLanguage } from './language'

function TraceLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={compact ? 'access-lockup access-lockup-compact' : 'access-lockup'}
      role="img"
      aria-label="DDC Trace"
      data-brand-surface="workspace"
    >
      <span>Trace</span>
    </span>
  )
}

export function traceKit({ t, material }: ReturnType<typeof useLanguage>) {
  const tabs: Record<Section, string> = {
    overview: t('Overview', 'Visão geral'),
    pickups: t('Pickups', 'Coletas'),
    routes: t('Routes', 'Rotas'),
    evidence: t('Evidence', 'Comprovantes'),
    trail: t('Follow a load', 'Acompanhar lote'),
    market: t('Market', 'Mercado'),
    report: t('Reports', 'Relatórios'),
    atlas: t('Public atlas', 'Atlas público'),
  }
  const commands = {
    newPickup: { icon: FilePlus2, label: t('New pickup', 'Nova coleta') },
    weigh: {
      icon: Scale,
      label: t('Weigh in', 'Pesar'),
      description: t('Open the pickup schedule to record a weight.', 'Abra a agenda para registrar uma pesagem.'),
    },
    routes: { icon: Route, label: t('Plan routes', 'Planejar rotas') },
    trail: { icon: Route, label: tabs.trail },
    bale: { icon: Files, label: t('Paper', 'Papel') },
    cartons: { icon: Box, label: t('Cardboard', 'Papelão') },
    bottles: { icon: Package, label: t('Glass', 'Vidro') },
    plastics: { icon: Recycle, label: t('Plastic', 'Plástico') },
    evidence: { icon: Files, label: t('View register', 'Ver registros') },
    market: { icon: Store, label: t('Compare offers', 'Comparar ofertas') },
    report: { icon: ChartColumn, label: t('View summary', 'Ver resumo') },
    atlas: { icon: MapPinned, label: t('Open atlas', 'Abrir atlas') },
    sources: {
      icon: Info,
      label: t('About the data', 'Sobre os dados'),
      description: t('Data sources, licences and a proposed pilot.', 'Fontes, licenças e uma proposta de piloto.'),
    },
    flows: { icon: ArrowLeftRight, label: t('Material flows', 'Fluxos') },
    points: { icon: MapPin, label: t('Pickup points', 'Pontos de coleta') },
    vehicles: { icon: Truck, label: t('Vehicle routes', 'Rotas dos veículos') },
    all: { icon: ClipboardList, label: t('All records', 'Todos os registros') },
    open: { icon: Filter, label: t('Needs review', 'Para revisar') },
    done: { icon: BadgeCheck, label: t('Reviewed', 'Conferidos') },
    import: { icon: Upload, label: t('Import CSV', 'Importar CSV') },
    paper: { icon: Files, label: material('paper') },
    plastic: { icon: Recycle, label: material('plastic') },
    glass: { icon: Package, label: material('glass') },
    metal: { icon: HandCoins, label: material('metal') },
    base: { icon: ListOrdered, label: t('List order', 'Ordem da lista') },
    short: { icon: Route, label: t('Shorter tour', 'Mais curta') },
    routeCsv: { icon: FileDown, label: t('Route CSV', 'Rotas em CSV') },
    publicCsv: { icon: FileSpreadsheet, label: t('Summary CSV', 'Resumo em CSV') },
    print: { icon: Printer, label: t('Print / PDF', 'Imprimir / PDF') },
    ledger: { icon: FileDown, label: t('Batch ledger', 'Livro de lotes') },
    project: { icon: Download, label: t('Project JSON', 'Projeto JSON') },
    sites: { icon: Globe2, label: t('All sites', 'Todos os locais') },
    cooperative: { icon: Warehouse, label: t('Cooperatives', 'Cooperativas') },
    ecoponto: { icon: Recycle, label: 'Ecopontos' },
    reset: { icon: RotateCcw, label: t('Reset demo', 'Reiniciar') },
    guide: { icon: CirclePlay, label: t('Guided demo', 'Demonstração') },
    language: { icon: Languages, label: t('Português', 'English') },
    undo: { icon: Undo2, label: t('Undo last edit', 'Desfazer alteração') },
    summarySettings: { icon: Settings2, label: t('Summary settings', 'Configurar resumo') },
    chooseInterface: { icon: PanelsTopLeft, label: t('Switch workspace', 'Mudar interface') },
  }
  const kit = {
    storage: 'trace',
    commands,
    widgetLabels: { projectInfo: t('Cooperative', 'Cooperativa') },
    brand: { compact: <TraceLockup compact />, full: <TraceLockup /> },
    headerGroups: {
      chooseInterface: 'workspace',
      guide: 'start',
      sources: 'start',
      language: 'workspace',
      reset: 'edit',
    },
    phoneHeaderTools: ['guide', 'language', 'chooseInterface'],
  } satisfies WorkspaceKit
  type Command = keyof typeof commands
  type Item = Command | 'projectInfo'
  const group = (label: string, items: Item[], primary?: Command) => ({
    label,
    rows: 2,
    items,
    ...(primary ? { primary } : {}),
  })
  const pickups = group(t('Collection', 'Coleta'), ['newPickup', 'weigh', 'routes'], 'newPickup')
  const project = group(t('Current project', 'Projeto atual'), ['projectInfo'])
  const records = group(t('Documentation', 'Documentação'), ['import', 'evidence'])
  const exports = group(t('Municipality', 'Prefeitura'), ['report', 'publicCsv'])
  const privateData = group(t('Cooperative only', 'Uso interno'), ['ledger', 'project'])
  const demo = group(t('Demonstration', 'Demonstração'), ['guide', 'reset'])
  const groups = {
    overview: [
      pickups,
      project,
      group(t('Collection map', 'Mapa de coletas'), ['flows', 'points', 'vehicles'], 'flows'),
      records,
      exports,
      demo,
    ],
    pickups: [
      group(t('Collection', 'Coleta'), ['newPickup', 'routes'], 'newPickup'),
      project,
      records,
      privateData,
      demo,
    ],
    routes: [
      group(t('Stop order', 'Sequência'), ['short', 'base', 'routeCsv'], 'short'),
      project,
      group(t('Collection', 'Coleta'), ['newPickup', 'weigh']),
      exports,
      demo,
    ],
    evidence: [
      group(t('Manifest register', 'Manifestos'), ['import', 'all', 'open', 'done'], 'import'),
      project,
      group(t('Operations', 'Operação'), ['weigh', 'market', 'trail']),
      privateData,
      exports,
      demo,
    ],
    trail: [
      group(t('Sample load', 'Lote de exemplo'), ['bale', 'bottles', 'cartons', 'plastics']),
      project,
      group(t('São Paulo workspace', 'São Paulo'), ['evidence', 'report', 'routes'], 'evidence'),
      group(t('Pilot', 'Piloto'), ['guide', 'sources']),
    ],
    market: [
      group(t('Material', 'Material'), ['paper', 'plastic', 'glass', 'metal']),
      project,
      group(t('Weigh-ins', 'Pesagens'), ['weigh', 'evidence']),
      exports,
      demo,
    ],
    report: [
      group(t('Municipality', 'Prefeitura'), ['print', 'publicCsv'], 'print'),
      project,
      privateData,
      records,
      demo,
    ],
    atlas: [
      group(t('Public facilities', 'Equipamentos públicos'), ['sites', 'cooperative', 'ecoponto'], 'sites'),
      group(t('GeoSampa', 'GeoSampa'), ['sources', 'report']),
      demo,
    ],
  } satisfies Record<Section, ReturnType<typeof group>[]>
  const sections = Object.keys(tabs) as Section[]
  const frame = {
    preset: 'linked',
    sidebar: 'collapsed',
    panelFrame: { background: 'gray', grayPercent: 19, inset: 12, gap: 14, resizeCorners: true },
  }
  const layouts = parseWorkspaceLayouts(
    [
      {
        ...frame,
        id: 'ribbon',
        name: t('Ribbon', 'Faixa de opções'),
        icon: 'ribbon',
        description: t(
          'Use tabs across the top and search all Trace tools.',
          'Use abas no topo e pesquise as ferramentas do Trace.',
        ),
        toolbar: {
          dock: 'top',
          fullWidth: true,
          header: 'controls',
          compact: true,
          quickAccess: ['undo', 'summarySettings'],
          label: t('Command ribbon', 'Faixa de comandos'),
          tabsLabel: t('Ribbon tabs', 'Abas'),
          groups: sections.map((key) => ({ label: tabs[key], sections: groups[key] })),
        },
      },
      {
        ...frame,
        id: 'guide',
        name: t('Side guide', 'Painel lateral'),
        icon: 'panels',
        description: t(
          'Keep the workflow and its actions beside the map.',
          'Mantenha as etapas e ações ao lado do mapa.',
        ),
        toolbar: {
          dock: 'side',
          label: 'Trace',
          title: t('Workspace', 'Operação'),
          tabsLabel: t('Sections', 'Seções'),
          groups: sections.map((key) => ({
            label: tabs[key],
            commands: groups[key][0].items.filter((id) => id !== 'projectInfo'),
          })),
        },
      },
    ],
    {
      icons: layoutIconIds,
      commands: Object.keys(commands) as Command[],
      widgets: ['projectInfo'] as const,
      editors: [],
      presets: ['linked'],
    },
  )
  return { tabs, sections, kit, layouts }
}
export type TraceCommand = keyof ReturnType<typeof traceKit>['kit']['commands']
