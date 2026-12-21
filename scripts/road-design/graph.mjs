/**
 * The road designer's import graph, walked from its own files through everything they reach: the
 * shared walker (`scripts/standalone/graph.mjs`) bound to `manifest.mjs`. Reads files only; used by
 * `check-boundary.mjs` and `export.mjs`.
 */
import * as manifest from './manifest.mjs'
import { toolGraph } from '../standalone/graph.mjs'

export {
  chain,
  installedVersion,
  isTest,
  packageDependencies,
  packageName,
  trackedFiles,
} from '../standalone/graph.mjs'

export const { isOwn, isShared, isPublic, walk, toolStarts, boundaryProblems } = toolGraph(manifest, {
  name: 'the road designer',
})
