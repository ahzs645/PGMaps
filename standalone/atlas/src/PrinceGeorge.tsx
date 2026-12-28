import { prepareAtlas, type AtlasData } from './model'
import Atlas from './Atlas'

// Metro bundles the generated snapshot for offline use on the device.
const model = prepareAtlas(require('./pg.generated.json') as AtlasData)
export default function PrinceGeorge() {
  return <Atlas model={model} />
}
