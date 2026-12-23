import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** The operator, area and formation tabs: one profile layout, whose panes differ only in what they rank. */

export type ProfileKind = 'operator' | 'area' | 'formation'
export type ProfilePane = 'index' | 'gas' | 'wells' | 'leaders' | 'breakdown'

interface ProfileWords {
  /** The tab's name, "Operators". */
  title: string
  one: string
  many: string
  /** The pane that ranks one thing. */
  leaders: string
  /** What the breakdown pane ranks besides orientation. */
  breakdown: string
}

export const PROFILE_WORDS: Record<ProfileKind, ProfileWords> = {
  operator: {
    title: 'Operators',
    one: 'operator',
    many: 'operators',
    leaders: 'Wells by area',
    breakdown: 'Wells by formation',
  },
  area: {
    title: 'Areas',
    one: 'area',
    many: 'areas',
    leaders: 'Top operators',
    breakdown: 'Formations in this area',
  },
  formation: {
    title: 'Formations',
    one: 'formation',
    many: 'formations',
    leaders: 'Top operators',
    breakdown: 'Areas producing this formation',
  },
}

function profileConfig(kind: ProfileKind): TiledWorkspaceConfig<ProfilePane, 'all'> {
  const words = PROFILE_WORDS[kind]
  return {
    namespace: `bcer-${kind}-profile`,
    defaultPreset: 'all',
    panes: [
      { id: 'index', label: `List of ${words.many}` },
      // The export has no fiscal years for an operator.
      ...(kind === 'operator' ? [] : [{ id: 'gas' as const, label: 'Gas by fiscal year' }]),
      { id: 'wells', label: 'Wells' },
      { id: 'leaders', label: words.leaders },
      { id: 'breakdown', label: `${words.breakdown}, orientation` },
    ],
    presets: [{ id: 'all', label: 'Everything', hidden: [], thumbnail: ['', '', '', ''] }],
  }
}

export const PROFILE_WORKSPACES: Record<ProfileKind, TiledWorkspaceConfig<ProfilePane, 'all'>> = {
  operator: profileConfig('operator'),
  area: profileConfig('area'),
  formation: profileConfig('formation'),
}

const GAS_PANE: TileColumnSpec<ProfilePane>['panes'][number] = {
  id: 'gas',
  label: 'gas by fiscal year',
  min: 150,
  stackedHeight: 300,
}

const columns = (gas: boolean): TileColumnSpec<ProfilePane>[] => [
  {
    id: 'bcer-profile-main',
    label: 'wells',
    min: 280,
    size: 1.15,
    panes: [...(gas ? [GAS_PANE] : []), { id: 'wells', label: 'wells', size: 1.1, min: 180, stackedHeight: 380 }],
  },
  {
    id: 'bcer-profile-ranks',
    label: 'rankings',
    min: 260,
    panes: [
      { id: 'leaders', label: 'first ranking', min: 150, stackedHeight: 380 },
      { id: 'breakdown', label: 'second ranking', min: 150, stackedHeight: 380 },
    ],
  },
]

export const PROFILE_COLUMNS: Record<ProfileKind, TileColumnSpec<ProfilePane>[]> = {
  operator: columns(false),
  area: columns(true),
  formation: columns(true),
}
