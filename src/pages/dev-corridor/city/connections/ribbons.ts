import { Group } from 'three'
import { disposeParts } from '@/lib/three/stage'
import { pictureColour } from '@/lib/theme/picture'
import { undatedMainColour, type CityLayer, type View } from '../cityModel'
import { ribbon } from '../ribbon'
import type { CityUniforms, Ground } from '../terrain'
import { CONNECTIONS, type ConnectionLines, type Connections } from '.'
import { connectionKeys, type ConnectionKey } from './kinds'

/** The lines read on request, drawn like the mains and added as each answer arrives. */
export function connectionRibbons(ground: Ground, common: CityUniforms) {
  const group = new Group()
  const drawn = new Map<
    ConnectionKey,
    { from: ConnectionLines; parts: (ReturnType<typeof ribbon> & { colour: string })[] }
  >()
  let size = [1, 1],
    light = false
  const every = () => [...drawn.values()].flatMap(({ parts }) => parts)
  function paint() {
    for (const { uniforms, colour } of every()) {
      uniforms.tint.value.set(pictureColour(colour, light)).convertLinearToSRGB()
      uniforms.undatedTint.value.set(pictureColour(undatedMainColour, light)).convertLinearToSRGB()
    }
  }
  function release(key: ConnectionKey) {
    const old = drawn.get(key)
    if (!old) return
    const meshes = old.parts.map((part) => part.mesh)
    group.remove(...meshes)
    disposeParts(meshes)
    drawn.delete(key)
  }
  return {
    group,
    update(next: Connections) {
      for (const key of connectionKeys) {
        const from = next[key]
        if (!from || drawn.get(key)?.from === from) continue
        release(key)
        const parts = CONNECTIONS[key].sources.map(({ id, colour, level, width }) => {
          const lines = from.find((source) => source.id === id)?.lines ?? []
          const part = ribbon(
            lines.map((line, index) => ({ ...line, id: index })),
            ground,
            common,
            { colour, level, width, dash: 0 },
          )
          part.uniforms.canvas.value.set(size[0], size[1])
          // Under the mains they join.
          part.mesh.renderOrder = 4.5
          return { ...part, colour }
        })
        drawn.set(key, { from, parts })
        group.add(...parts.map((part) => part.mesh))
      }
      paint()
    },
    resize(w: number, h: number) {
      size = [w, h]
      for (const { uniforms } of every()) uniforms.canvas.value.set(w, h)
    },
    setLight(next: boolean) {
      light = next
      paint()
    },
    show(view: View, focus: CityLayer | null) {
      for (const [key, { parts }] of drawn)
        for (const { mesh, uniforms } of parts) {
          mesh.visible = view.mode !== 'surface' && view.shown[key]
          uniforms.installed.value = view.installed ?? 0
          uniforms.dim.value = focus && focus !== key ? 0.12 : 1
        }
    },
    dispose() {
      for (const key of connectionKeys) release(key)
    },
  }
}
