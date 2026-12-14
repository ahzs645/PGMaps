import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LinkedMaps } from '@/maps/project-linked/ProjectLinkedMaps'
import { MapLoader } from '@/components/ui/map-loader'
import { fetchJson } from '@/lib/fetchJson'
import { prepareAtlanta } from '../../standalone/atlas/src/atlanta'
import type { AtlasData, AtlasModel } from '../../standalone/atlas/src/model'
import snapshotUrl from '../../standalone/atlas/src/atlanta.json?url'

const project = {
  backLabel: 'Dev library',
  title: 'Atlanta Atlas',
  region: 'Atlanta, GA',
  links: [{ label: 'American Community Survey', href: 'https://www.census.gov/programs-surveys/acs/' }],
}
export default function DevAtlas() {
  const navigate = useNavigate()
  const [model, setModel] = useState<AtlasModel>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetchJson<Pick<AtlasData, 'features' | 'roads'>>(snapshotUrl, controller.signal)
      .then((snapshot) => {
        if (!controller.signal.aborted) setModel(prepareAtlanta(snapshot))
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])
  if (failed)
    return (
      <p role="alert" className="p-6">
        Atlanta map data is unavailable. Reload to try again.
      </p>
    )
  return model ? (
    <LinkedMaps model={model} project={project} onBack={() => navigate('/dev')} />
  ) : (
    <MapLoader label="Loading Atlanta maps" />
  )
}
