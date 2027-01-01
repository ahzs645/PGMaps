/** The same pair across comparison charts. Keep the light inks for a printed figure. */
function pair(teal: string, amber: string) {
  return {
    destination: { washroom: teal, exit: amber },
    route: { walk: teal, nosteps: amber },
  }
}

const light = pair('#0c7471', '#b45309')
const night = pair('#5cd4c4', '#fbb665')

/** For single-series figures on white paper, independent of the page theme. */
export const printInk = light.destination.washroom
export const destinationColours = (dark: boolean) => (dark ? night : light).destination
export const routeColours = (dark: boolean) => (dark ? night : light).route
