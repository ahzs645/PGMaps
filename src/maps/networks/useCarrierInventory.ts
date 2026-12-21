import { useEffect, useMemo, useState } from 'react'
import {
  availableCarriers,
  carrierControls,
  carrierGroups,
  carrierOpacity,
  carrierStyles,
  type CarrierProvider,
} from './carrierTiles'

export type InventorySource = { override?: string; local?: string; discovery: string }
type Inventory = { base: string; providers: CarrierProvider[]; snapshots?: string }

export const carrierDiscoveryPath = '/carrier-tiles.json'
export const carrierUnavailable =
  'Individual carrier maps haven’t been published. Combined coverage and cell sites are still available.'
const carrierCaution = 'Blank areas can mean missing tiles. Check current service with the carrier.'

function service(url: unknown) {
  if (
    typeof url !== 'string' ||
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9_./-]*)?$/i.test(url) ||
    url.includes('..')
  )
    throw Error('Invalid coverage service.')
  return url.replace(/\/+$/, '')
}

// Both clients read the same small switch on the PGMaps site. It carries no keys
// or carrier data. Local archive review and explicit staging URLs still work.
export async function readCarrierInventory(
  source: InventorySource,
  signal: AbortSignal,
  read: typeof fetch = fetch,
): Promise<Inventory> {
  async function json(path: string) {
    const response = await read(path, { signal })
    if (!response.ok) throw Error('Coverage inventory unavailable.')
    return response.json()
  }
  async function catalog(base: string) {
    const data = await json(base + '/catalog.json?details=1')
    // Older services and local Vite return a provider list without capture dates.
    const providers = availableCarriers(Array.isArray(data) ? data : data?.providers)
    const dates = providers.flatMap((id) => {
      const date = data?.dates?.[id]
      return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? [carrierGroups[id].name + ' · ' + date] : []
    })
    return { base, providers, ...(dates.length ? { snapshots: dates.join('\n') } : {}) }
  }
  if (source.override) return catalog(service(source.override))
  if (source.local) {
    // A remote simulator or device may not have a loopback server or local files.
    try {
      const local = await catalog(source.local)
      if (local.providers.length) return local
    } catch (error) {
      if (signal.aborted) throw error
    }
  }
  // A site predating discovery may return its HTML fallback with a 404.
  // It has not published a service. Never guess a domain or contact a carrier.
  const discovery = await read(source.discovery, { signal })
  if (discovery.status === 404) return { base: '', providers: [] }
  if (!discovery.ok) throw Error('Coverage discovery unavailable.')
  const config = await discovery.json()
  if (config?.service === null) return { base: '', providers: [] }
  return catalog(service(config?.service))
}

export function useCarrierInventory(active: boolean, source: InventorySource) {
  const [inventory, setInventory] = useState<Inventory>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let disposed = false
    const timer = setTimeout(() => controller.abort(), 7500)
    void readCarrierInventory(source, controller.signal)
      .then((value) => {
        if (!disposed) {
          setInventory(value)
          setFailed(false)
        }
      })
      .catch(() => {
        if (!disposed) {
          setInventory(undefined)
          setFailed(true)
        }
      })
      .finally(() => clearTimeout(timer))
    return () => {
      disposed = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, source, retry])
  const [enabled, setEnabled] = useState<string[]>()
  const layers = useMemo(() => carrierStyles(inventory?.base ?? '', inventory?.providers ?? []), [inventory])
  const defaults = useMemo(() => layers.filter((layer) => layer.standard).map((layer) => layer.id), [layers])
  const { selected, visible } = useMemo(() => {
    const activeLayers = layers.filter((layer) => (enabled ?? defaults).includes(layer.id))
    const visible: Record<CarrierProvider, string[]> = { telus: [], bell: [], rogers: [] }
    for (const layer of activeLayers) visible[layer.provider].push(layer.layerId)
    const selected = activeLayers.map((layer) => ({
      ...layer,
      opacity: carrierOpacity(layer.provider, layer.rgba, activeLayers.length),
    }))
    return { visible, selected }
  }, [layers, enabled, defaults])
  return {
    layers,
    selected,
    visible,
    controls: useMemo(() => carrierControls(layers, visible), [layers, visible]),
    toggle(id: string) {
      setEnabled((ids = defaults) => (ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id]))
    },
    toggleProvider(provider: CarrierProvider) {
      const group = layers.filter((l) => l.provider === provider)
      setEnabled((ids = defaults) =>
        group.some((l) => ids.includes(l.id))
          ? ids.filter((id) => !group.some((l) => l.id === id))
          : [...ids, ...group.filter((l) => l.standard).map((l) => l.id)],
      )
    },
    toggleAll: () => setEnabled(selected.length ? [] : undefined),
    base: inventory?.base ?? '',
    providers: inventory?.providers,
    notice: inventory?.snapshots ? inventory.snapshots + '\n' + carrierCaution : carrierCaution,
    waiting: active && !failed && !inventory,
    retry: failed
      ? () => {
          setFailed(false)
          setInventory(undefined)
          setRetry((i) => i + 1)
        }
      : undefined,
  }
}
