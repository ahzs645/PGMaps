import { loadModel, readSurface, type Request, type Reply } from './sources'
import { runInventory } from './inventory'
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const [s, model] = await Promise.all([readSurface(data), loadModel()])
    const inventory = runInventory(s, data.shape, model, data.settings)
    self.postMessage({ inventory } satisfies Reply)
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Unable to calculate the inventory.' } satisfies Reply)
  }
}
