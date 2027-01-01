import type { StopId } from './trip'

/** Public features a reviewer can inspect. On uncertain sections these are
 * geographic context only. A road or town does not locate a camera. */
export type Source = [string, string]
const brunswick: Source = ['Brunswick Canyon Road', 'w14401812']
const juniper: Source = ['Buckeye Creek track', 'w14283714']
const oreana: Source = ['Oreana Peak switchback', 'w14285477']
const crystalTrack: Source = ['Track south of Crystal', 'w415309946']
const station: Source = ['Pacific Gasoline', 'w432939200']
const crystal: Source = ['Crystal', 'n150941744']
const playa: Source = ['Sarcobatus Flat', 'w99263722']
const beatty: Source = ['Eddie World', 'w264407440']
const passRoad: Source = ['Mt Potosi Canyon Road', 'w828557549']
const inn: Source = ['Longstreet Inn', 'w896401439']
const eagle: Source = ['Carson City', 'https://www.openstreetmap.org/#map=14/39.19/-119.70']
const mine: Source = ['Ludwig Mine', 'n369153403']
const references: Record<StopId, Source> = {
  reno: ['Reno', 'n150959273'],
  carson: eagle,
  descent: brunswick,
  battery: brunswick,
  jump: brunswick,
  canyon: brunswick,
  wheel: ['East fork', 'w14400263'],
  gearbox: ['Sunrise Pass Road', 'w14288718'],
  minden: station,
  chain: eagle,
  rejoin: station,
  mud: juniper,
  spam: juniper,
  fuse: juniper,
  climb: ['North approach', 'w14283483'],
  storm: ['Oreana shoulder', 'w14285477'],
  crest: ['Track by Oreana Peak', 'w14285477'],
  frozen: oreana,
  axe: ['Eastern descent', 'w14285723'],
  water: ['Creek approach', 'w805564611'],
  ludwig: mine,
  yerington: ['Yerington Inn', 'w469270204'],
  walker: ['Walker River Hot Spring', 'n12793322718'],
  steering: ['River End Road K', 'w849563697'],
  basin: ['Garfield Flat side track', 'w885722770'],
  hawthorne: ['Hawthorne', 'n150981995'],
  table: ['Table Mountain Road', 'w14363728'],
  mina: ['Mina', 'n150939239'],
  tonopah: ['Tonopah', 'n150941645'],
  cemetery: ['Old Tonopah Cemetery', 'w510537371'],
  clown: ['Clown Motel', 'https://www.theclownmotelusa.com/'],
  gem: ['Gemfield', 'n150968761'],
  goldfield: ['Goldfield', 'n150960345'],
  goldpoint: ['Gold Point', 'n150975557'],
  ore: ['Bonnie Claire mill track', 'w959351679'],
  playa,
  sand: ['Bonnie Claire Road', 'w228457728'],
  belt: ['Dirt track to US 95', 'w908492237'],
  beatty,
  return: beatty,
  rice: ['Track south of Beatty', 'w1328035774'],
  dune: ['Big Dune', 'w125523020'],
  market: ['Martell Market', 'w1315610756'],
  fuel: ['Amargosa Valley', 'n1396600295'],
  cow: ['Cow sculpture', 'n11668407084'],
  bolt: inn,
  crystal,
  rainbow: crystalTrack,
  pulley: crystalTrack,
  epoxy: crystalTrack,
  spacer: crystal,
  lee: crystal,
  pahrump: ['Holiday Inn Express', 'w703488085'],
  rack: ['Pahrump', 'n150970488'],
  chili: ['Cathedral Canyon Road', 'w41680961'],
  winch: ['Old Spanish Trail Road', 'w14302515'],
  pickup: ['Potosi Pass Road', 'w828559088'],
  second: passRoad,
  glow: passRoad,
  highway: ['SR 160 connector', 'w895075059'],
  overlook: ['Blue Diamond Road', 'w1498076341'],
  sphere: ['Sphere', 'w976405284'],
  luxor: ['Luxor', 'w27858544'],
  rio: ['Rio', 'w116876230'],
  vegas: ['Welcome sign', 'n1485974042'],
}
export function placeSource(id: StopId, override?: Source) {
  const [label, code] = override ?? references[id]
  const url = code.startsWith('https://')
    ? code
    : 'https://www.openstreetmap.org/' + (code.startsWith('w') ? 'way' : 'node') + '/' + code.slice(1)
  return { label, url }
}
