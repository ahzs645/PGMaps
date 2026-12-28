/** What the campus through the years is drawn in. */
export const historyColours = (dark: boolean) =>
  dark
    ? {
        ground: '#1f2634',
        road: '#414758',
        edge: '#414758',
        path: '#4b5366',
        trail: '#72d4cc',
        gravel: '#2d3341',
        water: '#24405a',
        structure: '#8c9faa',
        rising: '#f0a35c',
        planned: '#f0a35c',
      }
    : {
        ground: '#fbfbf9',
        road: '#fdfdfd',
        edge: '#d5d5d2',
        path: '#dfe1da',
        trail: '#32998e',
        gravel: '#efece4',
        water: '#cfe3ec',
        structure: '#a9b9c3',
        rising: '#c2661a',
        planned: '#d9731c',
      }
