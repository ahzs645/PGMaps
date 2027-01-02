import { Map, Mountain, Route, ScanSearch } from 'lucide-react'

/** Keep the Dev Library links and studio controls on the same view keys. */
export const urbanViews = [
  { value: 'plan', label: 'Site plan', icon: Map },
  { value: 'scan', label: 'Urban scan', icon: ScanSearch },
  { value: 'street', label: 'Street design', icon: Route },
  { value: 'landform', label: 'Landform', icon: Mountain },
] as const

export type UrbanView = (typeof urbanViews)[number]['value']
