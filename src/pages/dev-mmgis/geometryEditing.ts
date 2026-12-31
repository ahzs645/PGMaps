import { DEFAULT_LOCALE } from '@/lib/format'
import { MAX_EDITABLE_VERTICES } from '@pgmaps/geo-toolkit/editing/vertices'

export * from '@pgmaps/geo-toolkit/editing/vertices'

export const tooManyVerticesMessage = (count: number) =>
  `This geometry has ${count.toLocaleString(DEFAULT_LOCALE)} vertices. Vertex editing is limited to ${MAX_EDITABLE_VERTICES.toLocaleString(DEFAULT_LOCALE)} so the map stays responsive; simplify or split it in a desktop GIS, then import it again. Its properties can still be edited here.`
