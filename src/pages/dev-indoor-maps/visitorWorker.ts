import { runIndoorWorker } from '@pgmaps/geo-toolkit/indoor'
import { readGraph } from './routeGraph'
import type { RouteWorker } from './ruledRoute'

type Script = { url: string; users: number; release?: ReturnType<typeof setTimeout> }

/** The browser, Field's embedded map and a kiosk all ask the same packaged worker under local rules. */
export function visitorWorker(url: string, text: string): RouteWorker {
  // Comparing entrances asks several questions of the same graph. Share only identical scripts,
  // never a running worker, a reply or an abort signal. A closure can change the very next graph.
  const scripts = new Map<string, Script>()
  return {
    url,
    text,
    graph: readGraph(text),
    async run(copy, input, signal) {
      signal.throwIfAborted()
      let script = scripts.get(copy)
      if (!script) {
        script = { url: URL.createObjectURL(new Blob([copy], { type: 'text/javascript' })), users: 0 }
        scripts.set(copy, script)
      }
      clearTimeout(script.release)
      script.users++
      const href = script.url
      try {
        return await runIndoorWorker(() => new Worker(href, { type: 'module' }), input, signal)
      } finally {
        // Even after terminate(), WebKit can still be reading the module when a request was
        // cancelled during startup. Keep the URL briefly after the last worker has stopped.
        if (--script.users === 0)
          script.release = setTimeout(() => {
            scripts.delete(copy)
            URL.revokeObjectURL(href)
          }, 1000)
      }
    },
  }
}
