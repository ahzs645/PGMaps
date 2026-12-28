import { useRead } from '@/lib/state/web/hooks'
import { areasAtom, officesAtom, salesAtom } from './state/schedule'

const empty: never[] = []

export function useSchedule() {
  const sales = useRead(salesAtom)
  const offices = useRead(officesAtom)
  const areas = useRead(areasAtom)
  return {
    sales: { ...sales, loaded: sales.data?.loaded, rows: sales.data?.rows ?? empty },
    offices: { ...offices, loaded: offices.data?.loaded, rows: offices.data?.rows ?? empty },
    areas: { ...areas, loaded: areas.data?.loaded, rows: areas.data?.rows ?? empty },
    refresh: () => {
      sales.retry()
      offices.retry()
      areas.retry()
    },
  }
}
