import { createRequire } from 'node:module'
import type { ConfigContext } from 'expo/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import appConfig from '../app.config'
import { attachTerrain } from '../src/maps/attachTerrain'

const { terrainPodfile } = createRequire(import.meta.url)('../plugins/withNativeTerrain.js') as {
  terrainPodfile(source: string, revision: string | null): string
}
const podfile = '  post_install do |installer|\n    $MLRN.post_install(installer)\n  end\n'

describe('MapLibre on the iOS builder', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('builds the bridge against the binding’s framework without archiving another MapLibre signature', () => {
    const native = terrainPodfile(podfile, 'a'.repeat(40))
    expect(native).toContain("t.name == 'MapLibreReactNative'")
    expect(native).toContain('target.add_dependency(binding_target)')
    expect(native).toContain('$(PODS_CONFIGURATION_BUILD_DIR)/MapLibreReactNative')
    expect(native).not.toContain('_add_spm_to_target')
  })

  it.each(['development', 'preview', 'production'])('enables native terrain for %s, including EAS', (variant) => {
    vi.stubEnv('APP_VARIANT', variant)
    vi.stubEnv('PGMAPS_FIELD_TESTFLIGHT', variant === 'production' ? '1' : undefined)
    vi.stubEnv('EAS_BUILD', 'true')
    vi.stubEnv('PGMAPS_FIELD_STABLE_MAPLIBRE', undefined)
    const plugin = () => {
      const plugins = appConfig({ config: {} } as ConfigContext).plugins!
      const index = plugins.findIndex((p) => Array.isArray(p) && p[0] === './plugins/withNativeTerrain.js')
      expect(index).toBeGreaterThanOrEqual(0)
      expect(plugins[index + 1]).toBe('@maplibre/maplibre-react-native')
      return (plugins[index] as [string, { revision: string | null }])[1].revision
    }
    const pin = plugin()
    expect(pin).toMatch(/^[0-9a-f]{40}$/)
    const native = terrainPodfile(podfile, pin)
    expect(native).toContain('PGMAPS_NATIVE_TERRAIN')
    expect(native.indexOf('$MLRN_SPM_SPEC =')).toBeLessThan(native.indexOf('$MLRN.post_install'))
    expect(terrainPodfile(native, pin)).toBe(native)
    vi.stubEnv('PGMAPS_FIELD_STABLE_MAPLIBRE', '1')
    expect(plugin()).toBeNull()
    expect(terrainPodfile(native, plugin())).toBe(podfile)
  })
})

describe('attaching terrain to an existing map', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for the source, then for a real elevation without resetting terrain each poll', async () => {
    const setTerrain = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const hasTerrainElevation = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    const done = vi.fn()
    const stop = attachTerrain({ setTerrain, hasTerrainElevation }, 10, 'ski-dem', 1.5, true, done)
    await vi.advanceTimersByTimeAsync(100)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(done).toHaveBeenCalledWith(true)
    expect(setTerrain).toHaveBeenCalledTimes(2)
    expect(hasTerrainElevation).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(6000)
    expect(done).toHaveBeenCalledTimes(1)
    stop()
    expect(setTerrain).toHaveBeenLastCalledWith(10, 'ski-dem', 0)
  })

  it.each(['missing source', 'unreadable archive', 'rejection', 'stalled bridge'])(
    'falls back once on %s',
    async (cause) => {
      const setTerrain = vi.fn(async (_tag, _source, scale) => {
        if (!scale) return true
        if (cause === 'stalled bridge') return new Promise<boolean>(() => {})
        if (cause === 'rejection') throw Error('Cannot attach')
        return cause !== 'missing source'
      })
      const done = vi.fn()
      const stop = attachTerrain({ setTerrain, hasTerrainElevation: async () => false }, 5, 'ski-dem', 1, true, done)
      await vi.advanceTimersByTimeAsync(6000)
      stop()
      expect(done.mock.calls).toEqual([[false]])
      expect(setTerrain.mock.calls.filter((call) => !call[2])).toEqual([[5, 'ski-dem', 0]])
      expect(vi.getTimerCount()).toBe(0)
    },
  )

  it('ignores a reply after changing hills or switching to 2D', async () => {
    const done = vi.fn()
    const stop = attachTerrain({ setTerrain: async () => true }, 3, 'ski-dem', 1, true, done)
    stop()
    await vi.advanceTimersByTimeAsync(6000)
    expect(done).not.toHaveBeenCalled()
  })

  it('allows Explorer to start outside the downloaded area', async () => {
    const done = vi.fn()
    const stop = attachTerrain(
      { setTerrain: async () => true, hasTerrainElevation: async () => false },
      3,
      'pack-dem',
      1,
      false,
      done,
    )
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalledWith(true)
    stop()
  })
})
