/** The colours of the ground of campus, for each look and theme. */
export interface GroundTones {
  grass: string
  woods: string
  garden: string
  bed: string
  water: string
  track: string
  plot: string
  gravel: string
  /** Roads and lots. */
  asphalt: string
  /** The line round roads and lots. */
  edge: string
  /** Concrete sidewalks and paved paths. */
  walk: string
  plaza: string
  /** The line round walks and plazas. */
  kerb: string
  /** A crosswalk's painted bars. */
  bar: string
}

export const groundTones: Record<'simple' | 'real', Record<'light' | 'dark', GroundTones>> = {
  /** Pale, as the rest of the map. */
  simple: {
    light: {
      ...{ grass: '#e4eed9', woods: '#cfe0c3', garden: '#dbe8cc', bed: '#c5d9b2', water: '#b5d2de', track: '#e6dcc4' },
      ...{ plot: '#c9bfa8', gravel: '#e8dab9', asphalt: '#d6dbe0', edge: '#b8bfc7' },
      ...{ walk: '#fbf7ee', plaza: '#f1e8d8', kerb: '#c2b9a7', bar: '#ffffff' },
    },
    dark: {
      ...{ grass: '#24332c', woods: '#1b2923', garden: '#293b31', bed: '#32493b', water: '#1c3a4c', track: '#453f34' },
      ...{ plot: '#5a5547', gravel: '#4a4335', asphalt: '#39414b', edge: '#535d69' },
      ...{ walk: '#6a675f', plaza: '#57524a', kerb: '#837e73', bar: '#aeb6c4' },
    },
  },
  /** The colours of what the ground is made of. Its textures (`groundTextures.ts`) have the same ones in the middle. */
  real: {
    light: {
      ...{ grass: '#b9cc94', woods: '#94ae78', garden: '#adc389', bed: '#93aa6c', water: '#86abb5', track: '#bfb297' },
      ...{ plot: '#8f7a5c', gravel: '#bfb7a4', asphalt: '#a5a29e', edge: '#85827e' },
      ...{ walk: '#ccc6b9', plaza: '#cbc5b7', kerb: '#a19b8e', bar: '#f6f6f2' },
    },
    dark: {
      ...{ grass: '#33452b', woods: '#22321e', garden: '#3b4e31', bed: '#465a37', water: '#24434e', track: '#554d3e' },
      ...{ plot: '#4d402f', gravel: '#575146', asphalt: '#424140', edge: '#5a5854' },
      ...{ walk: '#6b675f', plaza: '#69655c', kerb: '#7f7b71', bar: '#b9b9b2' },
    },
  },
}

/** The paving that is known from photographs, which keeps their differences: white paint in them tells the light. */
export const pavingTones = {
  light: {
    pavers: '#c3bcac',
    grey: '#bab7ac',
    old: '#c6c0b3',
    stone: '#969d97',
    chips: '#b9bbbd',
    brick: '#b5aa9c',
    band: '#aaa499',
    centre: '#e9c23f',
  },
  dark: {
    pavers: '#645f55',
    grey: '#5f5c55',
    old: '#67635a',
    stone: '#4b514f',
    chips: '#5d5e60',
    brick: '#5c544b',
    band: '#524e47',
    centre: '#ae9138',
  },
}
