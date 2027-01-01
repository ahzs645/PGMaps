import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Points, PointsMaterial } from 'three'
import type { CityData } from './sceneData'
import { COMPLETION_COLOUR, type PermitSite } from './state/permitSites'
import { pictureColour } from '@/lib/theme/picture'
import type { Ground } from './terrain'

/** A single active permit layer, coloured by the metric on its address labels. */
export function permitStems(data: CityData, ground: Ground) {
  const stems = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthTest: false, depthWrite: false }),
  )
  const tips = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      color: '#ffffff',
      size: 6,
      sizeAttenuation: false,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  )
  stems.renderOrder = 9
  tips.renderOrder = 10
  return {
    stems,
    tips,
    fade(dim: number) {
      stems.material.opacity = 0.8 * dim
      tips.material.opacity = dim
    },
    update(sites: PermitSite[], light: boolean) {
      const colour = pictureColour(sites[0]?.kind === 'completed' ? COMPLETION_COLOUR : '#ffffff', light)
      stems.material.color.set(colour)
      tips.material.color.set(colour)
      const lines: number[] = [],
        dots: number[] = []
      for (const { index, height } of sites) {
        const at = data.addresses[index].at
        const y = ground.surface(at)
        const top = [at[0], y + height, at[1]]
        lines.push(at[0], y, at[1], ...top)
        dots.push(...top)
      }
      for (const [obj, positions] of [
        [stems, lines],
        [tips, dots],
      ] as const) {
        obj.visible = positions.length > 0
        obj.geometry.dispose()
        obj.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
        obj.geometry.computeBoundingSphere()
      }
    },
  }
}
