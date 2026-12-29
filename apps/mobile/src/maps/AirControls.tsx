import { FieldGroup, ListItem, Text } from '@expo/ui'
import { CORRECTION_MODEL_OPTIONS as models, DEFAULT_CORRECTION_MODEL } from '@/maps/airquality/lib/corrections'
import { Menu } from '../tools/controls'
import { DensityToggle } from './DensityToggle'
import type { Workspace } from './useMapWorkspace'

export function AirControls({ w }: { w: Workspace }) {
  const choice = w.colourChoice
  const selected = choice?.kind === 'correction' ? choice.model : DEFAULT_CORRECTION_MODEL
  const index = models.findIndex((m) => m.value === selected)
  return (
    <FieldGroup.Section title="Air quality">
      <DensityToggle
        id="air-density"
        enabled={w.airDensity}
        toggle={() => w.setDensity(!w.airDensity)}
        label="Station density heatmap"
      />
      {choice?.kind === 'air' ? (
        <ListItem onPress={() => w.setMapChoice(undefined)}>Return to recent readings</ListItem>
      ) : (
        <Menu
          title="PM2.5 correction"
          value={index}
          options={models.map((m) => m.label)}
          onChange={(i) => w.setMapChoice({ kind: 'correction', model: models[i].value })}
        />
      )}
      <FieldGroup.SectionFooter>
        <Text>
          {choice?.kind === 'air'
            ? 'Historical readings use the published hourly values.'
            : models[index].description +
              ' The table and station details show the selected model. Missing humidity uses 50% where required.'}
        </Text>
        <Text>Heat shows station density. Each visible station counts once.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
