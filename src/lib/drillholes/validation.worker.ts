import { readPackage } from './package'
import { validatePackage, type Validation } from './validation'

export type ValidationMessage = { done: number; total: number } | { result: Validation }

self.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
  const result = validatePackage(readPackage(data), (done, total) => {
    self.postMessage({ done, total } satisfies ValidationMessage)
  })
  self.postMessage({ result } satisfies ValidationMessage)
}
