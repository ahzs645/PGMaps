/**
 * Travel order, independent of the cuts in the film. Each point is a story
 * anchor, never a navigation fix. See docs/michael-simulator.md for sources.
 */
import type { LngLat } from '@/lib/routeTools/geometry'

export const FILM_DURATION = 2465.75
export const DEPARTURE = 72
export const RETURN = 1372

export const chapters = [
  ['Day 1', 'First descent', 'Carson City', 'basin'],
  ['Day 2', 'Wheel down', 'Brunswick Canyon', 'canyon'],
  ['Day 3', 'The workshop', 'Carson City', 'shop'],
  ['Day 4', 'Mud season', 'Carson Valley', 'mud'],
  ['Day 5', 'Whiteout', 'Pine Nut Mountains', 'summit'],
  ['Day 6', 'Running water', 'Mason Valley', 'creek'],
  ['Day 7', 'The hot spring', 'East Walker River', 'river'],
  ['Mining towns', 'The silver trail', 'Tonopah', 'mine'],
  ['Southbound', 'Ghost towns', 'Goldfield', 'ghost'],
  ['Day 17', 'The last tow', 'Beatty', 'salt'],
  ['Solo day 1', 'Two years later', 'Beatty', 'beatty'],
  ['Solo day 2', 'Big Dune', 'Amargosa Valley', 'dune'],
  ['Solo day 3', 'After the rain', 'Crystal', 'storm'],
  ['Solo day 4', 'Twelve minutes', 'Crystal', 'crystal'],
  ['Solo day 5', 'Travel light', 'Pahrump', 'scrub'],
  ['Solo day 6', 'The long climb', 'Potosi Pass', 'pass'],
  ['Solo day 7', 'The last mile', 'Las Vegas', 'vegas'],
] as const

export type Landscape = (typeof chapters)[number][3]
export type Evidence = 'Place' | 'Inferred' | 'Area'
export type StopKind = 'start' | 'repair' | 'camp' | 'water' | 'town' | 'view' | 'finish' | 'supply' | 'transfer'
export type Sky = 'morning' | 'sun' | 'warm' | 'dusk' | 'night' | 'rain' | 'snow' | 'frost' | 'rainbow'
export type Feature =
  | 'trailer'
  | 'motel'
  | 'mine'
  | 'bridge'
  | 'pool'
  | 'creek'
  | 'ghost'
  | 'thrift'
  | 'cemetery'
  | 'clown'
  | 'diner'
  | 'dune'
  | 'market'
  | 'cow'
  | 'workshop'
  | 'tower'
  | 'sign'
  | 'strip'
  | 'pass'
  | 'city'
  | 'spring'
export type Stop = {
  id: string
  name: string
  kind: StopKind
  chapter: number
  /** Seconds of the most distinctive frame, then time spent here before the next drive. */
  at: number
  until: number
  point: LngLat
  evidence: Evidence
  note: string
  sky: Sky
  /** Playable metres from the preceding stop. Zero means a cut. */
  approach: number
  via: LngLat[]
  feature?: Feature
}

const carson: LngLat = [-119.693, 39.194]
const minden: LngLat = [-119.75243, 38.94433]
const beatty: LngLat = [-116.75395, 36.914]
const haul: LngLat[] = [
  [-119.777, 38.957],
  [-119.777, 39.068],
  [-119.769, 39.116],
  [-119.748, 39.119],
  [-119.747, 39.14],
  [-119.738, 39.172],
  [-119.721, 39.178],
]

function stop<const Id extends string>(
  id: Id,
  name: string,
  kind: StopKind,
  chapter: number,
  at: number,
  until: number,
  point: LngLat,
  evidence: Evidence,
  note: string,
  sky: Sky,
  approach: number,
  feature?: Feature,
  via: LngLat[] = [],
): Stop & { id: Id } {
  return { id, name, kind, chapter, at, until, point, evidence, note, sky, approach, feature, via }
}

// Distances are intentionally short in the game. Repeated places have distinct IDs.
// prettier-ignore
export const stops = [
  stop('reno','Reno','start',0,0,71,[-119.813,39.526],'Place','The opening names Reno. At 21:30 Michael explains that preparing the mowers here took several extra days.','morning',0,'city'),
  stop('carson','Carson City','start',0,72,132,carson,'Inferred','The trailer yard reappears at 05:06. The return map places it on US 50 by Eagle Valley Golf Course. This is where the mowers roll out.','warm',0,'trailer'),
  stop('descent','The first hill','view',0,154,170,[-119.688,39.174],'Area','A nervous descent just beyond the yard. Ed offers to take the wheel. The map at 05:00 shows the route south into Brunswick Canyon.','warm',108,undefined,[[-119.692,39.189],[-119.688,39.181],[-119.689,39.176]]),
  stop('battery','Brunswick Canyon','repair',0,195,202,[-119.665,39.154],'Area','Ed’s starter falls silent. Michael tows the green mower three miles uphill while they look for something that will get it running.','warm',102,undefined,[[-119.685,39.17],[-119.68,39.163],[-119.674,39.16]]),
  stop('jump','Aluminum in the dust','repair',0,219,242,[-119.632,39.12],'Area','No jumper leads. Ed finds a strip of aluminum and the pair improvise a jump with the winch cable.','dusk',148,undefined,[[-119.656,39.149],[-119.651,39.144],[-119.648,39.136],[-119.644,39.129],[-119.637,39.125]]),
  stop('canyon','Canyon camp','camp',0,246,257,[-119.6304,39.1093],'Area','Michael says he got no footage of this camp. The morning sketch shows the canyon before the turn west. This clearing is an estimate.','dusk',42,undefined,[[-119.63,39.112]]),
  stop('wheel','The loose wheel','repair',1,271,276,[-119.632,39.079],'Area','One of Ed’s small front wheels comes off. The second morning follows the canyon south through junipers.','morning',141,undefined,[[-119.628,39.1],[-119.623,39.093],[-119.625,39.088]]),
  stop('gearbox','Gearbox failure','repair',1,280,284,[-119.613,39.049],'Area','Two miles later the transmission stops pulling. The downhill tow to Minden begins here.','sun',84,undefined,[[-119.631,39.073],[-119.633,39.066],[-119.626,39.058]]),
  stop('minden','Minden','transfer',1,289,294,minden,'Place','The white truck and Pacific Gasoline sign identify the rental counter near Minden. Their map shows a 20.6-mile drive back to the yard.','sun',174,'city',[[-119.6,39.032],[-119.591,39.018],[-119.596,39.01],[-119.659,39.013],[-119.707,39.013],[-119.704,38.988],[-119.704,38.957],[-119.754,38.957],[-119.757,38.953]]),
  stop('chain','Carson workshop','repair',2,305,323,carson,'Inferred','The torn drive chain takes a full day to replace with the tools back at the starting yard. The blue line in the film is the truck ride.','sun',0,'trailer',haul),
  stop('rejoin','Back to Minden','transfer',3,325,329,minden,'Place','The rental truck brings both mowers back to the point where the tow ended. Rain sets in on the way east.','rain',0,'city',[...haul].reverse()),
  stop('mud','The missing bottle','repair',3,369,373,[-119.586,38.895],'Area','Mud fills the treads and the luggage carrier tips off the back. Remember this fastener when the rack sags again.','rain',201,undefined,[[-119.705,38.947],[-119.666,38.916],[-119.651,38.905],[-119.617,38.898],[-119.6,38.899]]),
  stop('spam','Juniper camp','camp',3,378,408,[-119.578,38.889],'Area','They clear mud from the tyres and fry slices of Spam by the track. Juniper and sage are visible in the morning.','dusk',40),
  stop('fuse','A silent ignition','repair',4,413,428,[-119.578,38.889],'Area','This time it is Michael’s machine. Ed diagnoses the blown fuse at the same campsite.','morning',0),
  stop('climb','Pine Nut climb','view',4,456,456,[-119.5251,38.8522],'Area','The elevation card says 7,805 feet. Tracks above Pine Nut Creek reach this height on the west side of the range.','rain',144,undefined,[[-119.574,38.88],[-119.574,38.862],[-119.562,38.855],[-119.546,38.851],[-119.531,38.851]]),
  stop('storm','A gear short','repair',4,538,556,[-119.516,38.855],'Area','The winch is down and Ed loses low gear on an exposed slope. They push for shelter before dark.','snow',120,undefined,[[-119.52,38.854]]),
  stop('crest','Pine Nut crest','view',4,592,601,[-119.5109,38.8533],'Area','The film says 9,000 feet. A track just west of Galena Summit reaches this height before descending east. The crossing is an estimate.','snow',147,'pass',[[-119.514,38.856]]),
  stop('frozen','Snow camp','camp',4,626,671,[-119.4925,38.853],'Area','After a drop on the right, the first level spot among trees offers shelter from the wind. Even the cooking oil freezes.','night',118,undefined,[[-119.507,38.853],[-119.505,38.857],[-119.502,38.859],[-119.496,38.858]]),
  stop('axe','The trail axe','supply',5,693,697,[-119.437,38.847],'Area','A handy find on the descent. Michael tries it again much later when the luggage rack breaks outside Pahrump.','frost',110,undefined,[[-119.488,38.857],[-119.475,38.854],[-119.474,38.846],[-119.479,38.845],[-119.475,38.837],[-119.463,38.837],[-119.457,38.841]]),
  stop('water','Freshwater spring','water',5,699,706,[-119.413,38.86],'Area','The bottles come out at a spring above a creek. The footage does not identify this water source.','morning',74,'spring',[[-119.425,38.848],[-119.416,38.852]]),
  stop('ludwig','Ludwig Mine area','view',5,755,755,[-119.282,38.985],'Inferred','The map labels Ludwig Mine Ruins just south of the red line. The marker is on the route north of the ruins.','sun',108,'mine',[[-119.413,38.883],[-119.398,38.92],[-119.38,38.946],[-119.351,38.992],[-119.31,38.987]]),
  stop('yerington','Yerington','town',5,759,816,[-119.16256,38.98696],'Place','The on-screen correction settles it. They get a room in Yerington and chat with locals in the morning.','warm',62,'motel',[[-119.247,38.988],[-119.222,38.994],[-119.186,38.991]]),
  stop('walker','Walker River Hot Spring','camp',6,857,894,[-118.97907,38.49059],'Place','The paper map at 15:30 names the hot spring beside the East Walker River. The pin marks the pool. The exact place they slept is unclear.','dusk',220,'pool',[[-119.145,38.881],[-119.075,38.847],[-119.047,38.813],[-119.02,38.778],[-118.979,38.719],[-118.989,38.7],[-119.014,38.688],[-119.035,38.684],[-118.998,38.629],[-119,38.584],[-118.972,38.562],[-118.953,38.551],[-118.971,38.538],[-118.976,38.514]]),
  stop('steering','Aldrich Grade','repair',7,903,988,[-118.947,38.485],'Inferred','A buried rock leaves Ed unable to turn right. The map names Aldrich Grade and Baldwin Canyon right by the spring.','sun',98,undefined,[[-118.971,38.49],[-118.966,38.481],[-118.957,38.48]]),
  stop('basin','Basin camp','camp',7,996,998,[-118.698,38.541],'Area','A quick cut shows both tents beside a broad valley. Its location between the spring and the mining towns is uncertain.','warm',114,undefined,[[-118.916,38.479],[-118.901,38.478],[-118.853,38.46],[-118.809,38.443],[-118.771,38.478],[-118.721,38.492]]),
  stop('hawthorne','Hawthorne','town',7,1002,1003,[-118.6245,38.5259],'Place','The animated poster follows Hawthorne east toward Luning before turning south.','sun',84,'city',[[-118.668,38.553],[-118.645,38.547]]),
  stop('luning','Luning','town',7,1006,1006,[-118.1785,38.5055],'Place','Luning is labelled on the moving route behind the red mower.','sun',86,'tower',[[-118.55,38.546],[-118.457,38.554],[-118.36,38.565],[-118.258,38.536]]),
  stop('mina','Mina','town',7,1021,1023,[-118.1087,38.3905],'Place','The aerial caption picks out Mina. The edit mixes places from both sides of Tonopah into one sequence.','sun',60,'ghost',[[-118.141,38.472],[-118.13,38.433]]),
  stop('tonopah','Tonopah','town',7,1073,1086,[-117.231,38.0681],'Place','The film recounts the 1900 silver discovery and the 1911 Belmont Mine fire.','warm',135,'city',[[-118.116,38.344],[-118.099,38.298],[-118.084,38.234],[-118.088,38.159],[-117.94,38.079],[-117.642,38.024],[-117.384,38.138]]),
  stop('cemetery','Old Tonopah Cemetery','view',7,1099,1102,[-117.2391,38.0716],'Place','The town records the cemetery beside the motel and the burial of rescuers from the Belmont fire.','dusk',42,'cemetery'),
  stop('clown','Clown Motel','town',7,1104,1188,[-117.23777,38.07215],'Place','521 North Main Street. A room full of clowns marks roughly the halfway point of the original plan.','dusk',36,'clown'),
  stop('gem','Gemfield','view',8,1019,1019,[-117.2951,37.7397],'Place','Named during the mining montage. The sign in Goldfield also advertises the nearby gem field.','morning',122,'mine',[[-117.259,38.029],[-117.281,37.981],[-117.315,37.939],[-117.334,37.86],[-117.309,37.779]]),
  stop('goldfield','Goldfield','supply',8,1044,1069,[-117.234,37.7081],'Inferred','The historic storefronts match Goldfield. A local points the riders toward a thrift shop for provisions.','sun',78,'thrift',[[-117.281,37.727],[-117.254,37.728]]),
  stop('goldpoint','Gold Point','town',8,1009,1013,[-117.3651,37.3547],'Place','The saloon stop is identified aloud. The film shows it before Tonopah. The route poster places it south of Goldfield.','warm',121,'ghost',[[-117.186,37.503],[-117.27,37.457]]),
  stop('ore','The old workings','view',8,1026,1041,[-117.13,37.23],'Area','Pale tailings and a strip of playa return in the sunset shot at 20:24. The view fits the Bonnie Claire mill area. The site is unnamed.','dusk',78,'mine',[[-117.324,37.344],[-117.256,37.279],[-117.208,37.252],[-117.149,37.242]]),
  stop('playa','Salt flat camp','camp',9,1225,1258,[-117.09,37.215],'Area','Two tents sit on an unnamed dry lake north of Beatty. Sarcobatus Flat fits the broad sunrise horizon. Day 10 becomes day 17 at 21:25.','warm',160,undefined,[[-117.122,37.226],[-117.103,37.222]]),
  stop('sand','Sand beyond the playa','view',9,1264,1266,[-117.079,37.183],'Area','The hard lakebed gives way to loose sand. Ed needs a push to get moving again.','sun',85,undefined,[[-117.084,37.197]]),
  stop('belt','Ed’s last belt','repair',9,1272,1274,[-116.904,37.028],'Area','The green mower’s drive belt is on its last legs. Michael agrees to one more tow.','sun',100,undefined,[[-117.054,37.156],[-117.017,37.147],[-116.984,37.102],[-116.968,37.057]]),
  stop('beatty','Eddie World','town',9,1302,1371,beatty,'Place','Beatty, Nevada. Michael tows Ed into the gas station, eats a farewell meal at Denny’s and catches a ride home.','warm',156,'diner',[[-116.84,36.996],[-116.767,36.953]]),
  stop('return','Beatty, two years later','start',10,1372,1380,beatty,'Place','The same forecourt, two years later. Michael returns alone to test what he learned from Ed.','warm',0,'diner'),
  stop('rice','First solo camp','camp',10,1405,1465,[-116.769,36.842],'Area','Just outside Beatty, he picks his own campsite for the first time. Rice without a lid, donkeys in the dark and a wind advisory.','dusk',136,undefined,[[-116.76,36.903],[-116.753,36.877],[-116.762,36.854]]),
  stop('dune','Big Dune','view',11,1504,1520,[-116.5812,36.6472],'Place','The recreation area sign confirms this landmark. After a lunch of two fruit bars, the water reserve is running low.','sun',169,'dune',[[-116.757,36.805],[-116.724,36.765],[-116.704,36.744],[-116.681,36.703],[-116.624,36.676],[-116.606,36.647]]),
  stop('market','Amargosa market','supply',11,1524,1552,[-116.5528,36.5686],'Inferred','The location and storefront suggest Martell Market on Amargosa Farm Road. The clerk remembers a Brit on a mower two years earlier.','sun',95,'market',[[-116.578,36.611],[-116.554,36.604]]),
  stop('fuel','The dying engine','repair',11,1556,1567,[-116.489,36.568],'Area','A terrible sound after the store. The engine is fine. The fuel tank is empty.','warm',86),
  stop('cow','The big cow','view',11,1582,1590,[-116.42314,36.41131],'Place','The cow sculpture and windmill appear at dusk on the approach to Longstreet Inn, one of Ed’s recommendations.','warm',102,'cow',[[-116.424,36.567],[-116.424,36.496]]),
  stop('bolt','Longstreet Inn','repair',11,1596,1643,[-116.42504,36.41217],'Place','The same rack bolt as in the mud. An hour and a half later the luggage is secure and it is dark enough to get a room.','dusk',37,'motel'),
  stop('crystal','Crystal','town',12,1653,1655,[-116.168,36.492],'Place','After two hours in the rain Michael says he just passed Crystal. He will return here for help.','rain',166,'city',[[-116.356,36.521],[-116.235,36.529]]),
  stop('rainbow','Double rainbow','view',12,1662,1669,[-116.132,36.462],'Area','The rocky track shakes bolts loose. A break in the rain reveals a double rainbow.','rainbow',72),
  stop('pulley','The split pulley','repair',12,1674,1719,[-116.111,36.443],'Area','A hot disc falls from the mower. Two halves of a drive pulley need to stay together so the belt can transmit power.','rainbow',83),
  stop('epoxy','Wind camp','camp',12,1720,1751,[-116.111,36.443],'Area','The epoxy patch needs all night to cure. Wind catches the fly as Michael sets up his orange tent.','dusk',0),
  stop('spacer','Twelve minutes later','repair',13,1773,1793,[-116.102,36.441],'Area','The glue lets go. A ring the size of a box wrench might keep the halves together just long enough to reach help.','morning',122),
  stop('lee','Liberty Off-Road','repair',13,1800,1863,[-116.168,36.492],'Place','Back in Crystal, Lee welds the pulley. His family sends Michael off with directions and twenty cookies. The marker represents the town.','sun',113,'workshop',[[-116.112,36.444],[-116.133,36.463]]),
  stop('pahrump','Pahrump','supply',13,1888,1915,[-115.9818,36.2077],'Inferred','The hotel and the map fit Pahrump. The mountains block the direct line east. He stocks up and chooses Potosi Pass to the south.','warm',154,'motel',[[-116.072,36.402],[-116.031,36.331]]),
  stop('rack','Two broken supports','repair',14,1925,1997,[-115.903,36.155],'Area','Two of the three rack supports snap. The axe barely makes a dent. Michael leaves the bin behind and keeps the essentials.','sun',128),
  stop('chili','Open desert camp','camp',14,2014,2076,[-115.815,36.052],'Area','No open fire on this stretch. The flames in the film are an edit. Michael cooks on the stove and plans the approach to the pass.','night',125,undefined,[[-115.873,36.123],[-115.855,36.099],[-115.843,36.067]]),
  stop('winch','The winch bush','repair',15,2085,2107,[-115.72,35.982],'Area','Deep ruts stretch for hours and there are almost no trees. A single shrub becomes the hero of the morning.','morning',145,undefined,[[-115.799,36.026],[-115.765,36.012],[-115.751,35.989]]),
  stop('pickup','A little water','water',15,2112,2121,[-115.583,35.932],'Area','A driver in a camouflaged truck offers water and some uncertain directions. The Potosi approach turns northeast.','sun',113,undefined,[[-115.654,35.94]]),
  stop('second','Potosi Pass','repair',15,2132,2182,[-115.5263,35.989],'Place','The named pass is mapped. The precise bend where the other pulley fails is unknown. Linus takes it away and brings it back welded.','warm',171,'pass',[[-115.577,35.934],[-115.563,35.941],[-115.557,35.946],[-115.552,35.953],[-115.548,35.964],[-115.54,35.975],[-115.531,35.981]]),
  stop('glow','Vegas glow camp','camp',15,2184,2213,[-115.5201,35.9905],'Area','Frost on the tent and a glow in the sky beyond the hills. Linus brought wood, but Michael keeps the fire virtual.','night',14,undefined,[[-115.524,35.989]]),
  stop('highway','Potosi Canyon junction','view',16,2243,2258,[-115.4847,36.0012],'Inferred','The dirt trail meets a divided highway. The pass and the direction of the city suggest the NV 160 corridor.','morning',193,'bridge',[[-115.511,35.992],[-115.501,35.996],[-115.491,35.999]]),
  stop('overlook','Las Vegas overlook','finish',16,2263,2303,[-115.315,36.027],'Area','Michael spots Las Vegas and declares the ride complete at its edge. The Strip shots that follow are a separate montage.','sun',166,'city',[[-115.462,35.994],[-115.445,36],[-115.428,36.011],[-115.405,36.024],[-115.396,36.032],[-115.359,36.035],[-115.346,36.033]]),
  stop('sphere','Sphere','view',16,2310,2315,[-115.1614,36.1207],'Place','A bonus lawn to mow with Sphere on the skyline. The film cuts between landmarks around the Strip.','sun',79,'strip'),
  stop('luxor','Luxor pyramid','view',16,2316,2321,[-115.17683,36.09546],'Place','The dark pyramid and palm trees appear behind the mower in the closing montage.','sun',51,'strip'),
  stop('rio','Rio','view',16,2322,2325,[-115.18767,36.11796],'Place','A quick cut past the Rio sign west of the Strip.','sun',48,'strip'),
  stop('vegas','Welcome to Las Vegas','finish',16,2328,FILM_DURATION,[-115.17277,36.08206],'Place','The famous sign on Las Vegas Boulevard closes the montage. Credits and the garage epilogue follow.','sun',53,'sign'),
]
export type StopId = (typeof stops)[number]['id']
export const indexOf = (id: StopId) => stops.findIndex((stop) => stop.id === id)
export const FIRST_STOP = indexOf('carson')
export const LAST_STOP = indexOf('vegas')
export const TEAM_END = indexOf('beatty')
