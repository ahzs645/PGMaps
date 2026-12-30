import { withBase } from '@/lib/dataUrl'

/**
 * A generated Corridor file. bcdatamapper publishes them from
 * `datascrapers/corridor/output` as `/data/corridor/` (docs/data-hosts.md).
 */
export const corridorData = (path: string) => withBase('/data/corridor/' + path)
