import { createLazPerf } from 'laz-perf'
import { openLocal, type FileOptions } from './localCloud'
import { serveDetail } from './detail/serve'

serveDetail(
  self as unknown as Parameters<typeof serveDetail>[0],
  ({ file, options, wasmUrl }: { file: File; options: FileOptions; wasmUrl: string }) =>
    openLocal(file, options, () => createLazPerf({ locateFile: () => wasmUrl })),
  'The LAS/LAZ file could not be read.',
)
