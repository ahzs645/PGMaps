import { createRoot } from 'react-dom/client'
import './font.css'
import Atlas from './src/Atlas'
import source from './src/pg.generated.json?raw'
import { prepareComparison, withDatasets, type AtlasData } from './src/model'

const model = prepareComparison(JSON.parse(source) as AtlasData, new URLSearchParams(location.search).get('datasets'))
function saveSelection(ids: string[]) {
  if (location.protocol === 'file:') return
  const url = new URL(location.href)
  url.search = withDatasets(url.searchParams, ids, model.initial).toString()
  history.replaceState(history.state, '', url)
}
createRoot(document.getElementById('root')!).render(<Atlas model={model} onChange={saveSelection} />)
