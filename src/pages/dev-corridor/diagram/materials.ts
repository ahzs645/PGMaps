import type { Item, MaterialSlot, Project, SceneMaterial, Surface } from './model'
import { MAX_MATERIALS } from './model'
import { editable } from './state/project'

/** The GLTF material table follows the stable mesh traversal order in the local asset. */
export type Part = { id: string; name: string; colour: string; opacity: number }
export function surfaceOf(i: Surface): Surface {
  const { colour, opacity, mask, invert, maskImage, texture, uv, size, rotation, dx, dy, blur, spread } = i
  return { colour, opacity, mask, invert, maskImage, texture, uv, size, rotation, dx, dy, blur, spread }
}
export function materialId(i: Item, part?: Part) {
  return part ? i.parts?.[part.id]?.material : i.material
}
export function linked(p: Project, i: Item, part?: Part) {
  const id = materialId(i, part)
  return id ? p.materials.find((m) => m.id === id) : undefined
}
export function surfaceFor(p: Project, i: Item, part?: Part): Surface {
  const common = linked(p, i, part)
  if (common) return common.surface
  if (!part) return surfaceOf(i)
  const own = i.parts?.[part.id]?.surface
  if (own) return own
  const base = surfaceFor(p, i)
  const channel = (s: string, j: number) => Number.parseInt(s.slice(j, j + 2), 16)
  const colour =
    '#' +
    [1, 3, 5]
      .map((j) =>
        Math.round((channel(base.colour, j) * channel(part.colour, j)) / 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  return { ...base, colour, opacity: base.opacity * part.opacity }
}
export function resolved(p: Project, i: Item) {
  const common = linked(p, i)
  return common ? { ...i, ...common.surface } : i
}
export function withPart(i: Item, part: Part, values: MaterialSlot) {
  return { ...i, parts: { ...i.parts, [part.id]: { ...i.parts?.[part.id], ...values } } }
}

export function assignMaterial(p: Project, ids: string[], material?: string, part?: Part) {
  if (material && !p.materials.some((m) => m.id === material)) return p
  const items = p.items.map((i) => {
    if (!ids.includes(i.id) || !editable(p, i)) return i
    const surface = surfaceFor(p, i, part)
    if (part) return withPart(i, part, { material, surface: material ? undefined : surface })
    return { ...i, ...surface, material }
  })
  return { ...p, items }
}
export function createMaterial(p: Project, ids: string[], id: string, part?: Part) {
  const seed = p.items.find((i) => ids.includes(i.id) && editable(p, i))
  if (!seed || p.materials.length >= MAX_MATERIALS || p.materials.some((m) => m.id === id)) return p
  let n = p.materials.length + 1
  while (p.materials.some((m) => m.name === 'Material ' + n)) n++
  const entry: SceneMaterial = { id, name: 'Material ' + n, surface: surfaceFor(p, seed, part) }
  return assignMaterial({ ...p, materials: [...p.materials, entry] }, ids, id, part)
}

/** Editing a link changes its one scene material. A detached layer owns a copy of the last appearance. */
export function editSurface(p: Project, ids: string[], values: Partial<Surface>, part?: Part) {
  const links = new Set<string>()
  const items = p.items.map((i) => {
    if (!ids.includes(i.id) || !editable(p, i)) return i
    const id = materialId(i, part)
    if (id) {
      links.add(id)
      return i
    }
    if (part) return withPart(i, part, { surface: { ...surfaceFor(p, i, part), ...values } })
    return { ...i, ...values }
  })
  const materials = links.size
    ? p.materials.map((m) => (links.has(m.id) ? { ...m, surface: { ...m.surface, ...values } } : m))
    : p.materials
  return { ...p, items, materials }
}
export function usedMaterials(p: Project) {
  return new Set(
    p.items.flatMap((i) => [i.material, ...Object.values(i.parts ?? {}).map((part) => part.material)]).filter(Boolean),
  )
}
