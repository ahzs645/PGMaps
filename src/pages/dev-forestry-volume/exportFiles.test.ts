import { describe, expect, it } from 'vitest'
import type { VolumeEstimate } from '@/lib/forestry/timberVolume/types'
import { estimatesCsv, volumeReadme } from './exportFiles'

const e: VolumeEstimate = {
  methodId: 'bc_vri_volume_lookup',
  label: 'BC VRI published volume',
  quantity: 'net-inventory',
  definition: 'Net, 17.5 cm, "live"',
  evidence: 'inventory',
  totalM3: 36795.9,
  supportedHa: 169.39,
  areaHa: 228.17,
  missingHa: 0,
  excluded: [{ label: 'Non-treed inventory with recorded volume', ha: 0.8, m3: 194.2 }],
  partial: [],
  dates: ['Projected to 2025-12-31'],
  source: 'BC VRI',
}

describe('timber volume export', () => {
  it('writes each estimate with its definition, quoting what needs it', () => {
    const csv = estimatesCsv('Block 1', [e])
    const [header, row] = csv.trim().split('\r\n')
    expect(header.split(',')).toContain('missing_ha')
    expect(row).toContain('"Net, 17.5 cm, ""live"""')
    expect(row).toContain('36795.9')
    expect(row).toContain('217.2')
    expect(row).toContain('Non-treed inventory with recorded volume: 0.80 ha, 194 m3')
  })
  it('says what the figures are not', () => {
    expect(volumeReadme('Block 1', [e], { estimate: e, reason: 'x' })).toMatch(/not a cruise/)
  })
})
