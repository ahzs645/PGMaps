import { z } from 'zod'

/** The names and inks belong to PGMaps. The reference contained 27 distinct previews, without their settings. */
export const colours = {
  paper: 'Background',
  ground: 'Ground',
  base: 'Cut face',
  building: 'Buildings',
  edge: 'Building edges',
  road: 'Main roads',
  secondary: 'Secondary roads',
  local: 'Local roads',
  water: 'Water',
  park: 'Parks',
  tree: 'Trees',
  education: 'Education',
  health: 'Healthcare',
  civic: 'Civic and culture',
  utility: 'Utility and industry',
  contour: 'Contours',
  ring: 'Distance rings',
  compass: 'Compass',
  text: 'Text',
  path: 'Sun path',
  sun: 'Sun',
  hour: 'Hourly marks',
  sky: 'Sky dome',
  wind: 'Primary wind',
  breeze: 'Secondary wind',
}
export type Ink = keyof typeof colours
export const hex = z.string().regex(/^#[0-9a-f]{6}$/i)
export const paletteSchema = z.record(z.enum(Object.keys(colours) as Ink[]), hex)
export type Palette = z.infer<typeof paletteSchema>
export interface Preset {
  id: number
  name: string
  night: boolean
  ink: Palette
  hierarchy: boolean
  landUse: boolean
  edges: boolean
  buildings: number
  trees: number
  shadow: number
}

const day = {
  text: '374651',
  compass: '335564',
  ring: '79919a',
  contour: '867e6a',
  path: 'd47811',
  sun: 'f46a21',
  hour: 'e59916',
  sky: 'f8be45',
  wind: '218998',
  breeze: 'c26d98',
  education: 'ca9540',
  health: 'd17178',
  civic: '679eb5',
  utility: '967db8',
}
const night = {
  text: 'ecf1f7',
  compass: 'e1d690',
  ring: '9faec0',
  contour: '75858b',
  path: 'ffcd4c',
  sun: 'ff623a',
  hour: 'feda64',
  sky: 'ffdf68',
  wind: '6bdfcd',
  breeze: 'f49fc9',
  education: 'e2a355',
  health: 'f47674',
  civic: '5ca6df',
  utility: 'b384d7',
}

type Options = Partial<Pick<Preset, 'landUse' | 'hierarchy' | 'edges' | 'buildings' | 'trees' | 'shadow'>> & {
  accents?: Partial<Palette>
}

/** Paper, ground, cut face, roof, edge, three street weights, water, park and canopy. */
function look(
  id: number,
  name: string,
  dark: boolean,
  swatches: string,
  { accents, ...options }: Options = {},
): Preset {
  const [paper, ground, base, building, edge, road, secondary, local, water, park, tree] = swatches.split(' ')
  const inks = {
    ...(dark ? night : day),
    paper,
    ground,
    base,
    building,
    edge,
    road,
    secondary,
    local,
    water,
    park,
    tree,
    ...accents,
  }
  return {
    id,
    name,
    night: dark,
    ink: paletteSchema.parse(Object.fromEntries(Object.entries(inks).map(([k, v]) => [k, '#' + v]))),
    hierarchy: true,
    landUse: false,
    edges: true,
    buildings: 1,
    trees: 0.9,
    shadow: 0.34,
    ...options,
  }
}

export const presets: Preset[] = [
  look(1, 'Midnight', true, '101929 222d3d 151f31 536172 94afbc 79848d 4a5a6b 394959 185372 264a43 649876', {
    buildings: 0.87,
  }),
  look(2, 'Vellum', false, 'fffefa f8f8f5 e6e5e0 f7f6f2 888c9a b9b9b4 cac9c6 dddee0 b8dfeb dfebcd abc683', {
    shadow: 0.24,
  }),
  look(3, 'Cyanotype', true, '111a2c 1c2a40 12172c 35445a 75859c 070f22 121c32 202d45 1a294e 0f423f 51956e', {
    buildings: 0.76,
    accents: { path: 'f2d77a', breeze: 'fa98bc' },
  }),
  look(4, 'Graphite', true, '08090c 191a1d 0b0d11 424346 8c9096 797773 5e5d5b 303136 162730 263127 6e7855', {
    shadow: 0.54,
  }),
  look(5, 'Ember', true, '090a0a 242723 131712 efeae3 aeaba1 b66135 8d5a3b 464a41 1e3d4c 374426 6b8136', {
    edges: false,
    shadow: 0.59,
    accents: { wind: 'f69abe' },
  }),
  look(6, 'Moonlight', true, '0b1016 2c3334 121f29 f0f2f2 9aa3ae 254564 465567 424b52 19425a 374939 7c9755', {
    edges: false,
    shadow: 0.52,
  }),
  look(7, 'Daylight', false, 'fbfbf8 f1f0e9 d8dad4 ffffff 7e8d95 b2b8bc cdd0ce ffffff aed7e4 d4e6cd 84ac87'),
  look(8, 'Sea glass', false, 'eefbf4 e6f3eb cddfd3 eaf4ea 819a92 91afa5 bdcfc7 dbe4dd 9dd7e8 c7e6ca 80ac75', {
    shadow: 0.22,
  }),
  look(9, 'Street atlas', false, 'fffefa f6f2ea d9dad3 f8f7f3 80919b f2a966 f3c385 ffffff a3dce9 cee5c0 80b873', {
    shadow: 0.26,
  }),
  look(10, 'Parkland', false, 'fcfcfa f0f0ec d4dad4 e5e5df 8c9393 667c90 94a2ad ffffff accddd b6d4c2 608f79', {
    edges: false,
    accents: { wind: 'd26f9a' },
  }),
  look(11, 'Silver', true, '08090b 131619 06080a 22262b 7d8083 030608 08090b 161c1d 132b36 1a2a29 687451', {
    accents: { text: 'ffffff', hour: 'e2e2df', path: 'ededed', sky: 'f5f5ec', compass: 'e7ecf5' },
    shadow: 0.51,
  }),
  look(12, 'Carbon', false, 'ffffff f5f5f5 dadada eaeaec 484a51 21232b 484950 888a91 e5e5e7 e2e3e3 858981', {
    accents: { path: '6b6f79', sky: 'babbc0', hour: '626670' },
  }),
  look(13, 'Arterial', false, 'fffefa f9f7f3 dddcd7 fefefe 9698a1 ea7123 f09a3a f7d377 dde7e8 eee9d8 ceb989', {
    shadow: 0.19,
  }),
  look(14, 'Campus', false, 'fdfdfb f5f5f0 d8d8c7 d3d3ae 8b896a c2c1bf d9d6d0 ffffff d6e7e9 e3ebd6 acc394', {
    landUse: true,
    accents: { civic: 'ab4772', education: 'acd16f', utility: '949b80', health: 'c44e4e' },
  }),
  look(15, 'Watershed', false, 'ffffff f5f6f8 d9e1e6 f4f5f8 8c9ca8 a3b1bb c4cbd0 ffffff 80c8de d2eade 84b597', {
    shadow: 0.18,
  }),
  look(16, 'Sage', false, 'f4f5ee e7e6db cebfae d4d1be 74766a 888d78 afb2a1 f4f0e5 afced0 c7dcbb 6e9461', {
    edges: false,
    shadow: 0.36,
  }),
  look(17, 'Terracotta', false, 'f9f1e8 f2e4d6 cbb49f d8bdae 8f6255 b55939 c88765 f9efe2 a4bfcb dbdfc6 a4a674', {
    accents: { compass: '7f503c', text: '6c4838', ring: 'b78064', path: 'c55828' },
  }),
  look(18, 'Electric', false, 'ffffff f8f7ef d3e4e1 26adbe 126770 f64086 f99e47 ffffff 95dce9 d0ebc8 59b397', {
    landUse: true,
    accents: { civic: 'f73671', education: 'f2b440', wind: '4748b7', sky: 'fed66e' },
  }),
  look(19, 'Figure ground', false, 'ffffff ffffff e7e7e7 11111a 11111a efefef f5f5f5 ffffff e4e4e4 f9f9f9 8c9393', {
    edges: false,
    trees: 0.12,
    shadow: 0.08,
    accents: { compass: '161922', text: '161922', ring: '929498' },
  }),
  look(20, 'Copper', true, '100f15 201d21 130f16 62473f 8e756b f9f5f0 c2b2a0 564941 4b616d 313c37 677059', {
    edges: false,
    accents: { path: 'f5ab72', hour: 'fff0b8' },
  }),
  look(21, 'Limestone', false, 'fffefc faf9f6 e8e7df e6e2d6 a5a08c e2d9c4 f0ebe0 ffffff e1eaee edf0e3 b6c0a2', {
    edges: false,
    shadow: 0.2,
  }),
  look(22, 'City lights', true, '08121e 101c2d 0a101a 19365a 327197 f7dc42 dbb32e 37668c 071626 102f35 478768', {
    shadow: 0.5,
    accents: { path: 'ffec92', ring: '4c9bc8' },
  }),
  look(23, 'Ochre', false, 'fffaf3 f8f0e3 e0c7a2 e5c693 9e794d e9a968 f5c587 ffffff bbd4de e2e9c7 aab873', {
    landUse: true,
    accents: { civic: 'c7937c', education: 'd29ab2', utility: 'b6a788' },
  }),
  look(24, 'Signal', true, '100f15 1d1d24 151418 343442 737280 f3173b b92237 452431 0e1420 172926 3c6c58', {
    landUse: true,
    accents: { utility: 'be263d', civic: 'ff3346', path: 'ffe394', sun: 'ff654a' },
  }),
  look(25, 'Clay', false, 'fcf9f6 f4eeea d5bfb2 e5c9ba 937769 e29c78 f2b28f ffffff b7d8e5 d8e5d4 8ca889', {
    shadow: 0.31,
  }),
  look(26, 'Blueprint', false, 'f8f8f5 f1f0ec d6d9d5 e8e6df 777e83 617896 8193ab fcfcf9 dce5eb e1e4db 768e84', {
    accents: { path: 'db902c', compass: '455f80', wind: '4e95ad' },
  }),
  look(27, 'Sandstone', false, 'fdf8f1 f4efe4 d2c4b2 d8c6aa 8e7964 d4b793 e6c8a3 fffcf6 bfd5dc dce7cd 95ad7e', {
    edges: false,
  }),
]
export const preset = (id: number) => presets.find((item) => item.id === id) ?? presets[6]
export const inkKeys = Object.keys(colours) as Ink[]
