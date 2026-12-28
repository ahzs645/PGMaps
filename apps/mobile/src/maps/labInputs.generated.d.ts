import type { LabLevel } from '@/lib/mapApps/boundaries'
type Measure = [id: string, value: number, color: string]
type LabInputs = {
  inputs: string
  index: Measure[]
  density: Measure[]
  correlate: [id: string, populationDensity: number, parkWalk10Access: number, color: string][]
}
declare const snapshot: { date: string; data: Record<LabLevel, LabInputs> }
export default snapshot
