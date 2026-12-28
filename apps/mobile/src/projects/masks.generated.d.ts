import type { MaskGrid } from '@/maps/pgdata/walkabilityMaskModel'
declare const inputs: MaskGrid & { inside: string; masks: Record<string, string> }
export default inputs
