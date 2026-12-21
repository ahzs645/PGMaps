import { defineStepTool } from '@/components/interfaces/stepTool'
import { VOLUME_COLUMNS, VOLUME_WORKSPACE } from '../workspace'
import { VOLUME_STEPS, volumeCommands } from './commands'

/** Timber volume on the shared interfaces, with its own browser storage (`pgmaps-timber-volume-…`). */
export const VOLUME_TOOL = defineStepTool({
  storage: 'timber-volume',
  title: 'Timber volume',
  file: 'timber-volume-layouts.json',
  stepsTitle: 'Volume steps',
  commands: volumeCommands,
  widgets: { areaPicker: 'Area', utilizationPicker: 'Utilization' },
  steps: VOLUME_STEPS,
  workspace: VOLUME_WORKSPACE,
  columns: VOLUME_COLUMNS,
  guided: 'Choose an area, see what can estimate its volume, and compare the estimates in the sidebar.',
  headerTools: [
    'controls',
    'areaPicker',
    'presets',
    'importFiles',
    'heatMap',
    'export',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: {
    areaPicker: 'view',
    utilizationPicker: 'view',
    importFiles: 'file',
    heatMap: 'view',
    projectInfo: 'more',
  },
  phoneHeaderTools: ['presets', 'export'],
})
