import { describe, expect, it } from 'vitest'
import { estimateRender } from './renderEstimate'
import { chooseRenderSite, type DeviceProbe } from './renderSite'

const desktop: DeviceProbe = { webgpuAdapter: true, softwareGpu: false, deviceMemoryGb: 16, touchOnly: false }
const server = { available: true, allowed: true }
const render = (over: { estimateMs?: number; needsWebGpu?: boolean; batch?: number } = {}) => ({
  kind: 'engine-render' as const,
  engine: 'nanite' as const,
  needsWebGpu: true,
  estimateMs: 60_000,
  ...over,
})

describe('where a job runs', () => {
  it('keeps the live view here, whatever the device', () => {
    expect(chooseRenderSite({ kind: 'live-view' }, { ...desktop, webgpuAdapter: false }, server).site).toBe('local')
  })

  it('never sends without a server the project may go to, or against the reviewer', () => {
    const weak = { ...desktop, webgpuAdapter: false }
    expect(chooseRenderSite(render(), weak, { available: false, allowed: true }).site).toBe('local')
    expect(chooseRenderSite(render(), weak, { available: true, allowed: false }).site).toBe('local')
    expect(chooseRenderSite(render(), weak, server, 'local-only').site).toBe('local')
    expect(chooseRenderSite(render(), desktop, server, 'server-preferred').site).toBe('server')
  })

  it('sends a final render this device cannot draw well, or would take long over', () => {
    expect(chooseRenderSite(render(), { ...desktop, webgpuAdapter: false }, server).site).toBe('server')
    expect(chooseRenderSite(render({ needsWebGpu: false }), { ...desktop, webgpuAdapter: false }, server).site).toBe(
      'local',
    )
    expect(chooseRenderSite(render(), { ...desktop, softwareGpu: true }, server).site).toBe('server')
    expect(chooseRenderSite(render(), { ...desktop, touchOnly: true }, server).site).toBe('server')
    expect(chooseRenderSite(render(), { ...desktop, deviceMemoryGb: 4 }, server).site).toBe('server')
    expect(chooseRenderSite(render({ estimateMs: 180_000 }), desktop, server).site).toBe('server')
    expect(chooseRenderSite(render({ batch: 6 }), desktop, server).site).toBe('server')
    expect(chooseRenderSite(render(), desktop, server)).toEqual({ site: 'local', reason: 'This computer can draw it.' })
  })

  it('reads renderEstimate: a library-sized Nanite render stays here on a capable desktop', () => {
    const estimate = estimateRender('nanite', { frames: 3, width: 800, height: 589, samples: 24 }, [], true)
    expect(chooseRenderSite(render({ estimateMs: estimate.totalMs }), desktop, server).site).toBe('local')
  })

  it('keeps a short sightline run here and sends a long one or a batch', () => {
    expect(chooseRenderSite({ kind: 'sightline-run', estimateMs: 3_000 }, desktop, server).site).toBe('local')
    expect(chooseRenderSite({ kind: 'sightline-run', estimateMs: 90_000 }, desktop, server).site).toBe('server')
    expect(chooseRenderSite({ kind: 'sightline-run', estimateMs: 3_000, batch: 10 }, desktop, server).site).toBe(
      'server',
    )
  })
})
