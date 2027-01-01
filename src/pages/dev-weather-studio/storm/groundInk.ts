/** The ground under a 3D storm: the atlas drawn on it. */
export interface GroundInk {
  water: string
  land: string
  shore: string
  border: string
  river: string
  mainRiver: string
  riverEdge: string
  lake: string
  lakeEdge: string
}
const DARK: GroundInk = {
  water: '#0d3149',
  land: '#39627a',
  shore: '#a1d4dcbb',
  border: '#ccd5de80',
  river: '#60aecf',
  mainRiver: '#74c6e3',
  riverEdge: '#0d344bbf',
  lake: '#145a82',
  lakeEdge: '#78c6df',
}
const LIGHT: GroundInk = {
  water: '#b4d0e2',
  land: '#e8e9e0',
  shore: '#456b84cc',
  border: '#4a5f7099',
  river: '#5b9cc4',
  mainRiver: '#3f87b3',
  riverEdge: '#ffffffa6',
  lake: '#a3c8df',
  lakeEdge: '#4c8bb0',
}
export const groundInk = (light: boolean) => (light ? LIGHT : DARK)
