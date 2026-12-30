/** The live view's colours. A state has one for lines and markers, and a paler one for a room's floor. */
import type { FeedKind } from './feed'
import type { DeviceKind, DoorStatus, OfficeState, Priority, RoomUse } from './simulate'

export const doorColour: Record<DoorStatus, string> = { open: '#1f9d62', closed: '#d38a12', locked: '#c9372f' }
export const doorName: Record<DoorStatus, string> = { open: 'Open', closed: 'Closed', locked: 'Locked' }

export const roomName: Record<RoomUse, string> = { free: 'Free', soon: 'Starting soon', busy: 'In use' }
const rooms: Record<'light' | 'dark', Record<RoomUse, string>> = {
  light: { free: '#8fd3a8', soon: '#f3cd74', busy: '#ec978e' },
  dark: { free: '#2f8a55', soon: '#97701f', busy: '#a0453d' },
}
export const roomColour = (state: RoomUse, dark: boolean) => rooms[dark ? 'dark' : 'light'][state]

interface Step {
  /** Up to and without this value. */
  below: number
  label: string
  light: string
  dark: string
}
export const temperatureSteps: Step[] = [
  { below: 19, label: 'Below 19 °C', light: '#6fa8d8', dark: '#2f6ea3' },
  { below: 20.5, label: '19 to 20.4 °C', light: '#b9d7ee', dark: '#4c7391' },
  { below: 22.5, label: '20.5 to 22.4 °C', light: '#e3ead9', dark: '#5d665a' },
  { below: 24, label: '22.5 to 23.9 °C', light: '#f7c893', dark: '#93622c' },
  { below: Infinity, label: '24 °C and over', light: '#e4845b', dark: '#a8472a' },
]
export const peopleSteps: Step[] = [
  { below: 1, label: 'Nobody', light: '#eceff1', dark: '#454b54' },
  { below: 10, label: '1 to 9 people', light: '#cdbfe8', dark: '#5d4f86' },
  { below: 25, label: '10 to 24 people', light: '#a084d4', dark: '#7a5fb8' },
  { below: Infinity, label: '25 people and over', light: '#7248b8', dark: '#a487e6' },
]
export const stepColour = (steps: readonly Step[], value: number, dark: boolean) =>
  steps.find(({ below }) => value < below)![dark ? 'dark' : 'light']

export const deviceColour: Record<DeviceKind, string> = {
  sensor: '#0b7f86',
  'access-point': '#4a63c9',
  camera: '#8a4bb0',
  screen: '#b2560d',
}
export const deviceName: Record<DeviceKind, readonly [one: string, many: string]> = {
  sensor: ['Sensor', 'Sensors'],
  'access-point': ['Access point', 'Access points'],
  camera: ['Camera', 'Cameras'],
  screen: ['Screen', 'Screens'],
}
export const offline = '#7b868c'

export const priorityColour: Record<Priority, string> = { urgent: '#c9372f', soon: '#c07a08', routine: '#3c6f8f' }
export const priorityName: Record<Priority, string> = { urgent: 'Urgent', soon: 'Soon', routine: 'Routine' }

export const alarm = '#c9372f'
export const safe = '#1a8a55'
export const youColour = '#00629d'

export const officeName: Record<OfficeState, string> = { in: 'In', meeting: 'In a meeting', out: 'Out' }
const offices: Record<'light' | 'dark', Record<OfficeState, string>> = {
  light: { in: '#8fd3a8', meeting: '#f3cd74', out: '#ccd3d8' },
  dark: { in: '#2f8a55', meeting: '#97701f', out: '#49525a' },
}
export const officeColour = (state: OfficeState, dark: boolean) => offices[dark ? 'dark' : 'light'][state]

export const feedColour: Record<FeedKind, string> = {
  lock: '#3c6f8f',
  sensor: '#0b7f86',
  people: '#7248b8',
  alarm: '#c9372f',
}
export const feedName: Record<FeedKind, string> = {
  lock: 'Locks',
  sensor: 'Sensors',
  people: 'Rooms',
  alarm: 'Alarms',
}

/** The same colours as the steps, for a colour that runs over a floor. Each is the colour at its own value. */
const heat = {
  temperature: [
    [17, '17 °C and under'],
    [19.75, '20 °C'],
    [21.5, '21.5 °C'],
    [23.25, '23 °C'],
    [25.5, '25.5 °C and over'],
  ],
  people: [
    [0, 'Nobody near'],
    [12, '12 people near'],
    [45, '45 people near'],
    [110, '110 people and over'],
  ],
} as const
export const heatStops = (kind: keyof typeof heat, dark: boolean) =>
  heat[kind].map(([value, label], i) => ({
    value,
    label,
    colour: (kind === 'people' ? peopleSteps : temperatureSteps)[i][dark ? 'dark' : 'light'],
  }))
