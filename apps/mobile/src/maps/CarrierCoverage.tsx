import { useState } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { carrierDiscoveryPath, carrierUnavailable, useCarrierInventory } from '@/maps/networks/useCarrierInventory'
import { withBase } from './source'
import { networkLabels, rgbaCss } from '@/maps/networks/networkLegend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Swatch } from './Legend'

const inventorySource = {
  override: process.env.EXPO_PUBLIC_PGMAPS_CARRIER_TILES,
  local: typeof __DEV__ !== 'undefined' && __DEV__ ? 'http://127.0.0.1:5173/__dev_network_data' : undefined,
  discovery: withBase(carrierDiscoveryPath),
}

export function useCarrierCoverage(active: boolean) {
  return useCarrierInventory(active, inventorySource)
}

export function CarrierControls({ state }: { state: ReturnType<typeof useCarrierCoverage> }) {
  const [open, setOpen] = useState(false)
  return (
    <FieldGroup.Section title={networkLabels.carriers}>
      {state.layers.length ? (
        <>
          <ListItem testID="carrier-layers" onPress={() => setOpen((s) => !s)}>
            {open ? 'Close carrier layers' : 'Choose carrier layers · ' + state.selected.length + ' visible'}
          </ListItem>
          <ListItem onPress={state.toggleAll}>{state.controls.action}</ListItem>
          {open &&
            state.controls.groups.map(({ id: provider, action }) => (
              <ListItem
                key={provider}
                testID={'carrier-group-' + provider}
                onPress={() => state.toggleProvider(provider)}
              >
                {action}
              </ListItem>
            ))}
          {open
            ? state.layers.map((layer) => (
                <ListItem
                  key={layer.id}
                  testID={'carrier-' + layer.id}
                  leading={<Swatch color={rgbaCss(layer.rgba)} symbol="area" />}
                  trailing={
                    state.visible[layer.provider].includes(layer.layerId) ? (
                      <RowIcon name={ROW_ICONS.selected} />
                    ) : undefined
                  }
                  onPress={() => state.toggle(layer.id)}
                >
                  {layer.label}
                </ListItem>
              ))
            : null}
          <FieldGroup.SectionFooter>
            <Text>{state.notice}</Text>
          </FieldGroup.SectionFooter>
        </>
      ) : state.waiting ? (
        <Text>Checking for saved coverage…</Text>
      ) : state.retry ? (
        <ListItem onPress={state.retry}>Carrier tiles unavailable · Retry</ListItem>
      ) : (
        <Text>{carrierUnavailable}</Text>
      )}
    </FieldGroup.Section>
  )
}
