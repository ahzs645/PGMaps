import { topics, type Mode, type Site } from './model'

export type Structure = NonNullable<Site['structure']>
export type Network = '1' | Structure | null

export function networkFor(mode: Mode, key: string | null): Network {
  return mode === 'stations' && (key === '1' || key === 'turbines' || key === 'dams') ? key : null
}

export const shows = (view: Network, kind: Structure) => view === '1' || view === kind

export function toggleStructure(view: Network, kind: Structure): Network {
  if (view === '1') return kind === 'turbines' ? 'dams' : 'turbines'
  if (!view) return kind
  return view === kind ? null : '1'
}

/** The map and search can contain records of three kinds. The filter, total
 * and exported numeric columns for each inventory use only its own rows.
 * The archive uses unique keys across these three registers (checked on
 * refresh in network.test), so a feature keeps its original id. */
export function structures(kind: Structure, sites: Site[]): Site[] {
  const dam = kind === 'dams'
  return sites.map<Site>((row) => ({
    ...row,
    structure: kind,
    group: dam ? 'Dam · ' + row.group : 'Wind turbine',
    tint: dam ? '#ffca78' : row.tint,
    radius: dam ? 5 : 2.5,
    details: [['Source', topics[kind].date], ...row.details],
  }))
}
