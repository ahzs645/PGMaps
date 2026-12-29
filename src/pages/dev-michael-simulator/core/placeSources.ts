import type { StopId } from './trip'

/** Public features a reviewer can inspect. On uncertain sections these are
 * geographic context only. A road or town does not locate a camera. */
export type Source = [string, string]
const brunswick: Source = ['Brunswick Canyon Road', 'w14401812']
const juniper: Source = ['Pinenut Creek Road', 'w14289613']
const summit: Source = ['Galena Summit', 'n7338822227']
const forest: Source = ['Track below the summit', 'w805561081']
const station: Source = ['Pacific Gasoline', 'w432939200']
const crystal: Source = ['Crystal', 'n150941744']
const playa: Source = ['Sarcobatus Flat', 'w99263722']
const beatty: Source = ['Eddie World', 'w264407440']
const pass: Source = ['Potosi Pass', 'n137193260']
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
  wheel: brunswick,
  gearbox: brunswick,
  minden: station,
  chain: eagle,
  rejoin: station,
  mud: juniper,
  spam: juniper,
  fuse: juniper,
  climb: juniper,
  storm: summit,
  crest: summit,
  frozen: forest,
  axe: forest,
  water: forest,
  ludwig: mine,
  yerington: ['Yerington Inn', 'w469270204'],
  walker: ['Walker River Hot Spring', 'n12793322718'],
  steering: ['Aldrich Grade Spur', 'w1381807652'],
  basin: ['Track west of Hawthorne', 'w827161474'],
  hawthorne: ['Hawthorne', 'n150981995'],
  luning: ['Luning', 'n150969511'],
  mina: ['Mina', 'n150939239'],
  tonopah: ['Tonopah', 'n150941645'],
  cemetery: ['Old Tonopah Cemetery', 'w510537371'],
  clown: ['Clown Motel', 'https://www.theclownmotelusa.com/'],
  gem: ['Gemfield', 'n150968761'],
  goldfield: ['Goldfield', 'n150960345'],
  goldpoint: ['Gold Point', 'n150975557'],
  ore: ['Bonnie Claire', 'n150968378'],
  playa,
  sand: playa,
  belt: ['Beatty', 'n150947246'],
  beatty,
  return: beatty,
  rice: ['Track south of Beatty', 'w1328035774'],
  dune: ['Big Dune', 'w125523020'],
  market: ['Martell Market', 'w1315610756'],
  fuel: ['Amargosa Valley', 'n1396600295'],
  cow: ['Cow sculpture', 'n11668407084'],
  bolt: inn,
  crystal,
  rainbow: crystal,
  pulley: crystal,
  epoxy: ['Track by Crystal', 'w415309946'],
  spacer: crystal,
  lee: crystal,
  pahrump: ['Holiday Inn Express', 'w703488085'],
  rack: ['Pahrump', 'n150970488'],
  chili: ['Tecopa Road', 'w14309271'],
  winch: ['Old Spanish Trail Road', 'w14302515'],
  pickup: ['Potosi Pass Road', 'w828559088'],
  second: pass,
  glow: ['Mt Potosi Canyon Road', 'w828557549'],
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
