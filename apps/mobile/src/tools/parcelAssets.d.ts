declare module '*.geojson.gz' {
  const id: number
  export default id
}
declare module '*.geojson?raw' {
  const text: string
  export default text
}
