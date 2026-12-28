import { useState } from 'react'
import { Plus, Server, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_ROW_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import {
  layerId,
  layerList,
  MOST_LAYERS,
  USES,
  type LayerUse,
  type OfficeLayer,
} from '@/lib/forestry/officeLayers/model'
import { findAtom, holdKey, useOfficeLayers, useSetOfficeLayers, type FindState } from '@/lib/forestry/officeLayers/web'
import { downloadText } from '@pgmaps/geo-toolkit/export'
import { usePanelRead } from '@/lib/state/web/hooks'

const IDLE: FindState = { status: 'idle' }
/** A server can list hundreds of layers: this many show, and the search finds the rest. */
const LISTED = 30

/** Opens the office's own layers: connect one by its address, choose what it does, take one off. */
export function OfficeLayersButton({
  label = 'Connect a server',
  onChanged,
}: {
  label?: string
  onChanged?: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Server />
        {label}
      </Button>
      {open && (
        <PanelDialog title="Your office’s layers" size="lg" onClose={() => setOpen(false)}>
          <OfficeLayers onChanged={onChanged} />
        </PanelDialog>
      )}
    </>
  )
}

function OfficeLayers({ onChanged }: { onChanged?: () => void }) {
  const mine = useOfficeLayers()
  const set = useSetOfficeLayers()
  const { state, start, cancel } = usePanelRead(findAtom, IDLE)
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [search, setSearch] = useState('')
  const [use, setUse] = useState<LayerUse>('out')
  const change = (next: OfficeLayer[]) => {
    set(next)
    onChanged?.()
  }
  const found = state.status === 'found' ? state.layers : []
  const words = search.trim().toLowerCase()
  const matching = found.filter((l) => !words || l.name.toLowerCase().includes(words))
  const full = mine.length >= MOST_LAYERS
  return (
    <div className="space-y-5 text-sm">
      {mine.length > 0 && (
        <ul className="divide-y rounded-md border" aria-label="Connected layers">
          {mine.map((layer) => (
            <li key={layer.id} className="flex items-center gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{layer.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{new URL(layer.url).host}</span>
              </span>
              <UseField
                label={`What ${layer.name} does`}
                hideLabel
                value={layer.use}
                onChange={(next) => change(mine.map((l) => (l.id === layer.id ? { ...l, use: next } : l)))}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${layer.name}`}
                onClick={() => change(mine.filter((l) => l.id !== layer.id))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          setSearch('')
          start({ url, key: key.trim() || undefined })
        }}
      >
        <FormField
          label={
            <>
              Address of a layer
              <InfoTip label="Which addresses work">
                <span className="block">
                  An ArcGIS layer or service (FeatureServer or MapServer), a WFS, a GeoJSON file, or a list your office
                  put on its web server.
                </span>
                <span className="mt-1.5 block">
                  Your browser reads it straight from that server and sends it only a box round the area you are looking
                  at. PGMaps never gets the data. The address is kept in this browser.
                </span>
              </InfoTip>
            </>
          }
        >
          <input
            className={FORM_ROW_INPUT_CLASS}
            value={url}
            placeholder="https://…/FeatureServer/0"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setUrl(e.target.value)
              if (state.status !== 'idle') cancel()
            }}
          />
        </FormField>
        {(key || (state.status === 'failed' && state.needsKey)) && (
          <FormField label="Key or token" description="Kept until you close or reload this tab, never saved.">
            <input
              className={FORM_ROW_INPUT_CLASS}
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </FormField>
        )}
        <Button type="submit" size="sm" disabled={!url.trim() || state.status === 'asking'}>
          {state.status === 'asking' ? 'Looking…' : 'Find layers'}
        </Button>
        {state.status === 'failed' && <InlineAlert tone="warning">{state.failed}</InlineAlert>}
      </form>
      {found.length > 0 && (
        <section aria-label="Layers found" className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <UseField label="On the map" value={use} onChange={setUse} />
            {found.length > 8 && (
              <SearchInput
                icon
                className="min-w-40 flex-1"
                aria-label="Search the layers"
                placeholder={`Search ${found.length} layers`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
              />
            )}
          </div>
          <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
            {matching.slice(0, LISTED).map((layer) => {
              const id = layerId(layer.url, layer.typeName)
              const has = mine.some((l) => l.id === id)
              return (
                <li key={id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">{layer.name}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={has || full}
                    aria-label={has ? `${layer.name} is added` : `Add ${layer.name}`}
                    onClick={() => {
                      holdKey(layer.url, key)
                      change([...mine, { ...layer, id, use: layer.use ?? use }])
                    }}
                  >
                    {has ? (
                      'Added'
                    ) : (
                      <>
                        <Plus /> Add
                      </>
                    )}
                  </Button>
                </li>
              )
            })}
          </ul>
          {matching.length > LISTED && (
            <p className="text-xs text-muted-foreground">{matching.length - LISTED} more. Search to find them.</p>
          )}
          {!matching.length && <p className="text-xs text-muted-foreground">No layer has that name.</p>}
          {full && <p className="text-xs text-muted-foreground">Up to {MOST_LAYERS} layers can be connected.</p>}
        </section>
      )}
      {mine.length > 0 && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <button
            type="button"
            className="underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => downloadText(layerList(mine), 'office-layers.json', 'application/json')}
          >
            Save this list
          </button>
          <InfoTip label="What the list is for">
            Put the file on your office’s web server. Anyone who pastes its address here gets the same layers. It holds
            addresses only, never a key.
          </InfoTip>
        </p>
      )}
    </div>
  )
}

function UseField({
  label,
  hideLabel,
  value,
  onChange,
}: {
  label: string
  hideLabel?: boolean
  value: LayerUse
  onChange: (use: LayerUse) => void
}) {
  return (
    <SelectField
      label={label}
      hideLabel={hideLabel}
      className={FORM_ROW_INPUT_CLASS}
      value={value}
      onValueChange={(v) => onChange(v as LayerUse)}
    >
      {USES.map(({ id, label: text }) => (
        <option key={id} value={id}>
          {text}
        </option>
      ))}
    </SelectField>
  )
}
