import { describe, expect, it } from 'vitest'
import { previewAddresses, rendererUrl } from './catalogue'
import { chooseEngine, failedReason, helloReason, missingCapabilities, parsePreference } from './chooseEngine'

const desktop = { webGpu: true, coarsePointer: false }
const env = { BASE_URL: '/app/' }

describe('choosing the engine', () => {
  it('tries the page’s first engine on a desktop with WebGPU, at the catalogue’s address', () => {
    expect(chooseEngine({ engines: ['smartimposter'], preference: 'auto', device: desktop, env })).toEqual({
      engine: 'smartimposter',
      label: 'SmartImposter',
      url: '/app/engines/smartimposter/pgmaps-engine.js?embed',
      reason: null,
    })
  })

  it('draws for itself without WebGPU, and says why', () => {
    const plan = chooseEngine({
      engines: ['smartimposter'],
      preference: 'auto',
      device: { webGpu: false, coarsePointer: false },
      env,
    })
    expect(plan.engine).toBeNull()
    expect(plan.reason).toBe('SmartImposter needs WebGPU, which this browser does not offer.')
  })

  it('blames the http address, not the browser, when that is what hides WebGPU', () => {
    const reason = (webGpu: boolean, secureContext: boolean) =>
      chooseEngine({
        engines: ['smartimposter'],
        preference: 'smartimposter',
        device: { webGpu, coarsePointer: true, secureContext },
        env,
      }).reason
    expect(reason(false, false)).toBe(
      'SmartImposter needs WebGPU, which only works over https://. This page was loaded over http://.',
    )
    expect(reason(false, true)).toBe('SmartImposter needs WebGPU, which this browser does not offer.')
    expect(reason(true, false)).toBeNull()
  })

  it('does not try a desktop-only engine on a phone unless the person chose it', () => {
    const phone = { webGpu: true, coarsePointer: true }
    expect(chooseEngine({ engines: ['smartimposter'], preference: 'auto', device: phone, env }).reason).toMatch(
      /phone or tablet/,
    )
    expect(chooseEngine({ engines: ['smartimposter'], preference: 'smartimposter', device: phone, env }).engine).toBe(
      'smartimposter',
    )
  })

  it('goes on down the page’s list, and gives the page’s own picture no reason when the person chose it', () => {
    const plan = chooseEngine({
      engines: ['smartimposter', 'worldgen'],
      preference: 'auto',
      device: { webGpu: false, coarsePointer: false },
      env,
    })
    expect(plan.engine).toBe('worldgen')
    expect(chooseEngine({ engines: ['smartimposter'], preference: 'own', device: desktop, env })).toEqual({
      engine: null,
      label: null,
      url: null,
      reason: null,
    })
    expect(chooseEngine({ engines: [], preference: 'auto', device: desktop, env }).engine).toBeNull()
  })

  it('reads a stored choice back, anything strange as automatic', () => {
    expect(parsePreference('own', ['smartimposter'])).toBe('own')
    expect(parsePreference('smartimposter', ['smartimposter'])).toBe('smartimposter')
    expect(parsePreference('nanite', ['smartimposter'])).toBe('auto')
    expect(parsePreference(null, ['smartimposter'])).toBe('auto')
  })
})

describe('pointing an engine at a preview build', () => {
  it('reads id=address pairs and puts a bare address under the site’s base', () => {
    const value = 'smartimposter=engines/smartimposter-ride-preview/pgmaps-engine.js, nanite=http://localhost:5199/x.js'
    expect([...previewAddresses(value).keys()]).toEqual(['smartimposter', 'nanite'])
    const previewEnv = { ...env, VITE_ENGINE_PREVIEW: value }
    expect(rendererUrl('smartimposter', previewEnv)).toBe('/app/engines/smartimposter-ride-preview/pgmaps-engine.js')
    expect(rendererUrl('nanite', previewEnv)).toBe('http://localhost:5199/x.js')
    expect(rendererUrl('worldgen', previewEnv)).toBe('/app/engines/worldgen/pgmaps-engine.js?embed')
    expect(previewAddresses('nonsense').size).toBe(0)
  })

  it('wins over the engine’s own variable and keeps this browser’s choices', () => {
    const both = { ...env, VITE_ENGINE_PREVIEW: 'nanite=/new/x.js', VITE_FORESTRY_NANITE_URL: 'https://old.example/' }
    expect(rendererUrl('nanite', both)).toBe('/new/x.js')
    expect(rendererUrl('nanite', both, { keepGrownTrees: true })).toBe('/new/x.js?treecache=1')
    expect(rendererUrl('pgmaps', { ...env, VITE_ENGINE_PREVIEW: 'pgmaps=x.js' })).toBeNull()
  })
})

describe('reasons after the engine answers', () => {
  it('names what a hello lacked and what a failing engine said', () => {
    expect(missingCapabilities(['live-frames-v1', 'x'], ['live-frames-v1', 'scene-meshes-v1'])).toEqual([
      'scene-meshes-v1',
    ])
    expect(missingCapabilities(undefined, ['a'])).toEqual(['a'])
    expect(helloReason('SmartImposter', ['live-frames-v1', 'scene-meshes-v1'])).toBe(
      'This build of SmartImposter cannot draw a live scene (it lacks live-frames-v1 and scene-meshes-v1).',
    )
    expect(failedReason('SmartImposter', 'WebGPU device lost.')).toBe('SmartImposter stopped: WebGPU device lost.')
    expect(
      failedReason(
        'SmartImposter',
        'No suitable graphics adapter found; metal support not compiled in, webgpu found no adapters.',
      ),
    ).toBe('SmartImposter couldn’t find a compatible graphics adapter on this device.')
    expect(failedReason('SmartImposter', '')).toBe('SmartImposter stopped.')
  })
})
