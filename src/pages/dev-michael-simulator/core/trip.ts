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
export type Sky = 'morning' | 'sun' | 'warm' | 'dusk' | 'night' | 'rain' | 'snow' | 'snowDusk' | 'frost' | 'rainbow'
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
  stop('battery','Brunswick Canyon','repair',0,195,202,[-119.68193,39.16422],'Area','Ed’s starter falls silent. Michael tows the green mower three miles uphill while they look for something that will get it running.','warm',102,undefined,[[-119.68855,39.17203],[-119.68407,39.16969]]),
  stop('jump','Aluminum in the dust','repair',0,219,242,[-119.64776,39.1346],'Area','No jumper leads. Ed finds a strip of aluminum and the pair improvise a jump with the winch cable.','dusk',148,undefined,[[-119.67416,39.15937],[-119.67137,39.15912],[-119.6692,39.15692],[-119.65709,39.15116],[-119.65462,39.14679],[-119.64958,39.1419]]),
  stop('canyon','Canyon camp','camp',0,246,266,[-119.6458,39.13267],'Area','The first evening went unfilmed. Two tents appear on a shelf among the trees at 04:19. The map suggests the turn near Bidwell Mine Road.','dusk',42,undefined),
  stop('wheel','The loose wheel','repair',1,271,276,[-119.61524,39.077],'Area','One of Ed’s small front wheels comes off and he hurts his hand in the crash. The sketch follows the east fork. The next breakdown is two miles on.','morning',141,undefined,[[-119.64197,39.12792],[-119.64024,39.12774],[-119.63592,39.12425],[-119.63193,39.12306],[-119.63336,39.11729],[-119.63017,39.11225],[-119.63042,39.1054],[-119.62349,39.09497],[-119.62033,39.08524]]),
  stop('gearbox','Gearbox failure','repair',1,280,284,[-119.59823,39.05565],'Area','The transmission stops pulling. The sketch shows a turn west onto Sunrise Pass Road for the tow to Minden.','sun',84,undefined,[[-119.61327,39.07585],[-119.61227,39.07214],[-119.6085,39.06669],[-119.60484,39.06571],[-119.60301,39.05829],[-119.60119,39.05815]]),
  stop('minden','Minden','transfer',1,289,294,minden,'Place','The white truck and Pacific Gasoline sign identify the rental counter near Minden. Their map shows a 20.6-mile drive back to the yard.','sun',174,'city',[[-119.60931,39.04903],[-119.61198,39.04589],[-119.61224,39.04358],[-119.62393,39.04238],[-119.6347,39.03218],[-119.64263,39.02942],[-119.65366,39.02128],[-119.66184,39.01946],[-119.66612,39.01952],[-119.66999,39.01802],[-119.6756,39.0179],[-119.68619,39.02043],[-119.69411,39.0153],[-119.69569,39.01227],[-119.70109,39.01228],[-119.707,39.013],[-119.704,38.988],[-119.704,38.957],[-119.754,38.957],[-119.757,38.953]]),
  stop('chain','Carson workshop','repair',2,305,323,carson,'Inferred','The torn drive chain takes a full day to replace with the tools back at the starting yard. The blue line in the film is the truck ride.','sun',0,'trailer',haul),
  stop('rejoin','Back to Minden','transfer',3,325,329,minden,'Place','The rental truck brings both mowers back to the point where the tow ended. Rain sets in on the way east.','rain',0,'city',[...haul].reverse()),
  stop('mud','The missing bottle','repair',3,369,373,[-119.53992,38.96747],'Area','Mud fills the treads and the luggage carrier tips off the back. Remember this fastener when the rack sags again.','rain',201,undefined,[[-119.7266,38.939517],[-119.70776,38.93951],[-119.70137,38.93702],[-119.68893,38.93694],[-119.67628,38.93326],[-119.65265,38.93672],[-119.64813,38.93534],[-119.64127,38.93571],[-119.6408,38.95625],[-119.63915,38.96108],[-119.63416,38.96713],[-119.6305,38.96802],[-119.62618,38.97258],[-119.62403,38.981],[-119.61968,38.98511],[-119.62029,38.98816],[-119.60466,38.98448],[-119.58819,38.98425],[-119.56582,38.97696],[-119.55674,38.97875],[-119.5516,38.97675]]),
  stop('spam','Juniper camp','camp',3,378,408,[-119.53575,38.96716],'Area','They fry Spam and clear mud from the tires. Juniper clearings along Buckeye Creek fit the morning shot. The exact bend is unclear.','dusk',40),
  stop('fuse','A silent ignition','repair',4,413,428,[-119.53575,38.96716],'Area','This time it is Michael’s machine. Ed diagnoses the blown fuse at the same campsite.','morning',0),
  stop('climb','Pine Nut climb','view',4,456,456,[-119.48759,38.89972],'Area','The 7,805 ft card fits a climb toward Oreana Peak. This approach from Buckeye Creek reaches about 2,380 m.','rain',144,undefined,[[-119.53397,38.96764],[-119.52413,38.96366],[-119.51306,38.96398],[-119.50945,38.96243],[-119.50739,38.95875],[-119.49572,38.9557],[-119.4913,38.95208],[-119.49079,38.93451],[-119.493,38.92836],[-119.49256,38.92636],[-119.48952,38.92496],[-119.48828,38.91487],[-119.49274,38.913],[-119.48789,38.91025],[-119.4861,38.90493]]),
  stop('storm','A gear short','repair',4,538,556,[-119.48883,38.87398],'Area','The winch is down and Ed loses low gear on an exposed slope. They push for shelter before dark.','snow',120,undefined,[[-119.48548,38.89567],[-119.49261,38.88227],[-119.49198,38.87812]]),
  stop('crest','Pine Nut crest','view',4,592,601,[-119.48392,38.86514],'Area','The arrow at 09:57 marks the top in darkness. This shoulder of Oreana Peak reaches about 8,990 ft, close to the narrated 9,000 ft.','snow',147,'pass'),
  stop('frozen','Snow camp','camp',4,626,671,[-119.48069,38.8579],'Area','A drop on the right leads to shelter among the trees. The 10:54 skyline and the hairpin at 11:05 both point to this bend. The exact tent site is unknown.','night',118,undefined,[[-119.48146,38.86171],[-119.48155,38.85873]]),
  stop('axe','The trail axe','supply',5,693,697,[-119.43704,38.84725],'Area','A handy find on the descent. Michael tries it again much later when the luggage rack breaks outside Pahrump.','frost',110,undefined,[[-119.48339,38.8587],[-119.483,38.8568],[-119.47382,38.85322],[-119.47356,38.84612],[-119.47433,38.84542],[-119.47487,38.8478],[-119.47677,38.84807],[-119.48114,38.84382],[-119.47408,38.83681],[-119.4633,38.83721],[-119.45032,38.84449]]),
  stop('water','Freshwater spring','water',5,699,706,[-119.41259,38.8597],'Area','The bottles come out at a spring above a creek. The footage does not identify this water source.','morning',74,'spring',[[-119.43289,38.84899],[-119.42642,38.84864],[-119.41884,38.8533]]),
  stop('ludwig','Ludwig Mine area','view',5,755,755,[-119.282,38.985],'Inferred','The map labels Ludwig Mine Ruins just south of the red line. The marker is on the route north of the ruins.','sun',108,'mine',[[-119.413,38.883],[-119.398,38.92],[-119.38,38.946],[-119.351,38.992],[-119.31,38.987]]),
  stop('yerington','Yerington','town',5,759,816,[-119.16256,38.98696],'Place','The on-screen correction settles it. They get a room in Yerington and chat with locals in the morning.','warm',62,'motel',[[-119.247,38.988],[-119.222,38.994],[-119.186,38.991]]),
  stop('walker','Walker River Hot Spring','camp',6,857,894,[-118.97907,38.49059],'Place','The paper map at 15:30 names the hot spring beside the East Walker River. The pin marks the pool. The exact place they slept is unclear.','dusk',220,'pool',[[-119.145,38.881],[-119.075,38.847],[-119.047,38.813],[-119.02,38.778],[-118.979,38.719],[-118.989,38.7],[-119.014,38.688],[-119.035,38.684],[-119.0174,38.6543],[-118.998,38.629],[-119,38.584],[-118.972,38.562],[-118.953,38.551],[-118.971,38.538],[-118.976,38.514]]),
  stop('steering','East Walker bend','repair',7,903,988,[-118.9492,38.4841],'Inferred','A buried rock leaves Ed unable to turn right. Two views of the ridge place the bend on River End Road K, west of Aldrich Grade.','sun',98,undefined,[[-118.9739,38.4893],[-118.9727,38.4902],[-118.9662,38.4877],[-118.9575,38.4914],[-118.9571,38.4898]]),
  stop('hawthorne','Hawthorne','town',7,992,992,[-118.6245,38.5259],'Place','The route poster names Hawthorne. The night lights are unidentified. Passing the town before camp is an estimate.','dusk',84,'city',[[-118.9488,38.4838],[-118.9467,38.4838],[-118.9459,38.483],[-118.9468,38.4817],[-118.9483,38.4753],[-118.9432,38.4737],[-118.943,38.4671],[-118.916,38.479],[-118.901,38.478],[-118.853,38.46],[-118.809,38.443],[-118.771,38.478],[-118.721,38.492],[-118.668,38.553],[-118.645,38.547]]),
  stop('basin','Garfield Flat camp','camp',7,994,1000,[-118.421,38.452],'Inferred','Two views share the same erosion channels on the ridge. They fit a side track off Garfield Flat Road east of Hawthorne. The tent site is approximate.','night',114,undefined,[[-118.55,38.546],[-118.472,38.5493],[-118.4676,38.519],[-118.4553,38.5014],[-118.4555,38.4833],[-118.419,38.4543]]),
  stop('mina','Mina','town',7,1021,1023,[-118.1087,38.3905],'Place','An aerial caption names Mina. The route from camp follows Garfield Flat Road. The poster shows Luning farther north, but that detour is unconfirmed.','sun',60,'ghost',[[-118.419,38.4543],[-118.4142,38.4513],[-118.318,38.4052],[-118.3003,38.386],[-118.2451,38.3859],[-118.2229,38.374],[-118.2131,38.3821],[-118.1942,38.3756],[-118.1775,38.3812],[-118.1608,38.3823],[-118.1522,38.3771],[-118.1156,38.3843],[-118.108,38.385]]),
  stop('table','Table Mountain Road','view',7,1001,1007,[-118.0822,38.4227],'Inferred','The ridge beyond the red mower fits the northeast side of Mina. The film overlays a sketch of the route through Luning. The return to town is reconstructed.','sun',86,undefined,[[-118.1151,38.4005],[-118.109,38.4045],[-118.1038,38.408],[-118.0851,38.4207]]),
  stop('tonopah','Tonopah','town',7,1073,1086,[-117.231,38.0681],'Place','The film recounts the 1900 silver discovery and the 1911 Belmont Mine fire.','warm',135,'city',[[-118.0851,38.4207],[-118.1038,38.408],[-118.109,38.4045],[-118.1033,38.3886],[-118.1072,38.3874],[-118.1069,38.3848],[-118.0966,38.3431],[-118.099,38.298],[-118.084,38.234],[-118.088,38.159],[-117.94,38.079],[-117.642,38.024],[-117.384,38.138]]),
  stop('cemetery','Old Tonopah Cemetery','view',7,1099,1102,[-117.2391,38.0716],'Place','The town records the cemetery beside the motel and the burial of rescuers from the Belmont fire.','dusk',42,'cemetery'),
  stop('clown','Clown Motel','town',7,1104,1188,[-117.23777,38.07215],'Place','521 North Main Street. A room full of clowns marks roughly the halfway point of the original plan.','dusk',36,'clown'),
  stop('gem','Gemfield','view',8,1019,1019,[-117.2951,37.7397],'Place','Named during the mining montage. The sign in Goldfield also advertises the nearby gem field.','morning',122,'mine',[[-117.259,38.029],[-117.281,37.981],[-117.315,37.939],[-117.334,37.86],[-117.309,37.779]]),
  stop('goldfield','Goldfield','supply',8,1044,1069,[-117.234,37.7081],'Inferred','The historic storefronts match Goldfield. A local points the riders toward a thrift shop for provisions.','sun',78,'thrift',[[-117.281,37.727],[-117.254,37.728]]),
  stop('goldpoint','Gold Point','town',8,1009,1013,[-117.3651,37.3547],'Place','The saloon stop is identified aloud. The film shows it before Tonopah. The route poster places it south of Goldfield.','warm',121,'ghost',[[-117.186,37.503],[-117.27,37.457]]),
  stop('ore','The old workings','view',8,1026,1041,[-117.1303,37.22895],'Inferred','The rusty conveyor, pale tailings and strip of playa return at sunset. The ridges fit the Bonnie Claire mill site, about three kilometres from the lakebed camp.','dusk',78,'mine',[[-117.324,37.344],[-117.256,37.279],[-117.208,37.252],[-117.149,37.242]]),
  stop('playa','Salt flat camp','camp',9,1225,1258,[-117.1025,37.2131],'Inferred','The eastern ridge, western shoulder and wheel tracks fit the edge of Sarcobatus Flat by Bonnie Claire Road. The precise tent site is unknown.','warm',160,undefined,[[-117.13006,37.228065],[-117.125177,37.227606],[-117.124612,37.227218],[-117.11773,37.22177],[-117.10906,37.21493],[-117.10637,37.21462],[-117.10387,37.21419]]),
  stop('sand','Sand beyond the playa','view',9,1263,1266,[-117.0981,37.2075],'Inferred','The hard lakebed gives way to loose sand. Ed needs a push. The low ridge fits the next stretch of Bonnie Claire Road.','sun',85,undefined,[[-117.1009,37.2114]]),
  stop('belt','Ed’s last belt','repair',9,1272,1274,[-116.895,37.0934],'Area','The green mower’s drive belt is on its last legs. The hills before the close-up fit the dirt road toward US 95. The exact tow point is unknown.','sun',100,undefined,[[-117.079447,37.191337],[-117.035013,37.159838],[-117.006862,37.144897],[-116.949724,37.127751],[-116.93056,37.12205],[-116.91478,37.10903]]),
  stop('beatty','Eddie World','town',9,1302,1371,beatty,'Place','Beatty, Nevada. Michael tows Ed into the gas station, eats a farewell meal at Denny’s and catches a ride home.','warm',156,'diner',[[-116.838458,37.052745],[-116.819326,37.042543],[-116.815095,37.042386],[-116.801886,37.045284],[-116.791223,37.051671],[-116.778725,37.051872],[-116.771672,37.049172],[-116.767895,37.04172],[-116.754266,37.027489],[-116.735536,37.019082],[-116.727445,37.010982],[-116.723524,36.974187],[-116.714729,36.952066],[-116.716386,36.947372],[-116.72583,36.9371],[-116.754083,36.913895]]),
  stop('return','Beatty, two years later','start',10,1372,1380,beatty,'Place','The same forecourt, two years later. Michael returns alone to test what he learned from Ed.','warm',0,'diner'),
  stop('rice','First solo camp','camp',10,1405,1479,[-116.7678,36.8456],'Area','Just outside Beatty, he picks his own campsite for the first time. Rice without a lid, donkeys in the dark and a wind advisory.','dusk',136,undefined,[[-116.76,36.903],[-116.753,36.877],[-116.762,36.854]]),
  stop('dune','Big Dune','view',11,1504,1520,[-116.5812,36.6472],'Place','The recreation area sign confirms this landmark. After a lunch of two fruit bars, the water reserve is running low.','sun',169,'dune',[[-116.757,36.805],[-116.724,36.765],[-116.704,36.744],[-116.681,36.703],[-116.624,36.676],[-116.606,36.647]]),
  stop('market','Amargosa market','supply',11,1524,1552,[-116.5528,36.5686],'Inferred','The location and storefront suggest Martell Market on Amargosa Farm Road. The clerk remembers a Brit on a mower two years earlier.','sun',95,'market',[[-116.578,36.611],[-116.554,36.604]]),
  stop('fuel','The dying engine','repair',11,1556,1567,[-116.489,36.568],'Area','A terrible sound after the store. The engine is fine. The fuel tank is empty.','warm',86),
  stop('cow','The big cow','view',11,1582,1590,[-116.42314,36.41131],'Place','The cow sculpture and windmill appear at dusk on the approach to Longstreet Inn, one of Ed’s recommendations.','warm',102,'cow',[[-116.424,36.567],[-116.424,36.496]]),
  stop('bolt','Longstreet Inn','repair',11,1596,1643,[-116.42504,36.41217],'Place','The same rack bolt as in the mud. An hour and a half later the luggage is secure and it is dark enough to get a room.','dusk',37,'motel'),
  stop('crystal','Crystal','town',12,1653,1655,[-116.168,36.492],'Place','After two hours in the rain Michael says he just passed Crystal. He will return here for help.','rain',166,'city',[[-116.356,36.521],[-116.235,36.529]]),
  stop('rainbow','Double rainbow','view',12,1662,1669,[-116.166,36.47],'Area','The rocky track shakes bolts loose. A break in the rain reveals a double rainbow.','rainbow',72,undefined,[[-116.162,36.479]]),
  stop('pulley','The split pulley','repair',12,1674,1719,[-116.172,36.458],'Area','A hot disc falls from the mower. Two halves of a drive pulley need to stay together so the belt can transmit power.','rainbow',83,undefined,[[-116.1749,36.46]]),
  stop('epoxy','Wind camp','camp',12,1720,1768,[-116.172,36.458],'Area','The epoxy patch needs all night to cure. Wind catches the fly as Michael sets up his orange tent.','dusk',0),
  stop('spacer','Twelve minutes later','repair',13,1773,1793,[-116.155,36.452],'Area','The glue lets go. A ring the size of a box wrench might keep the halves together just long enough to reach help.','morning',122),
  stop('lee','Liberty Off-Road','repair',13,1800,1863,[-116.168,36.492],'Place','Back in Crystal, Lee welds the pulley. His family sends Michael off with directions and twenty cookies. The marker represents the town.','sun',113,'workshop',[[-116.172,36.458],[-116.1749,36.46],[-116.166,36.47],[-116.162,36.479]]),
  stop('pahrump','Pahrump','supply',13,1888,1915,[-115.9818,36.2077],'Inferred','The hotel and the map fit Pahrump. The mountains block the direct line east. He stocks up and chooses Potosi Pass to the south.','warm',154,'motel',[[-116.072,36.402],[-116.031,36.331]]),
  stop('rack','Two broken supports','repair',14,1925,1997,[-115.903,36.155],'Area','Two of the three rack supports snap. The axe barely makes a dent. Michael leaves the bin behind and keeps the essentials.','sun',128),
  stop('chili','Open desert camp','camp',14,2014,2076,[-115.774,36.011],'Area','Michael uses the stove. The flames are an edit. The morning skyline points to a track off Cathedral Canyon Road. The tent could be farther away.','night',125,undefined,[[-115.873,36.123],[-115.855,36.099],[-115.843,36.067],[-115.815,36.052],[-115.811,36.023],[-115.789,36.017],[-115.78,36.016]]),
  stop('winch','The winch bush','repair',15,2085,2107,[-115.72,35.982],'Area','Deep ruts cross open scrub. A single bush becomes the winch anchor. The track and peaks match the morning view, but the precise repair site is unknown.','morning',145,undefined,[[-115.767,36.0054],[-115.7644,36.0041],[-115.756,35.9958],[-115.751,35.989]]),
  stop('pickup','A little water','water',15,2112,2121,[-115.583,35.932],'Area','A driver in a camouflaged truck offers water and some uncertain directions. The Potosi approach turns northeast.','sun',113,undefined,[[-115.654,35.94]]),
  stop('second','Potosi Pass approach','repair',15,2132,2182,[-115.5291,35.9841],'Area','The other pulley fails on the approach. Linus takes it away and brings it back welded. The exact spot is unknown.','warm',171,'pass',[[-115.577,35.934],[-115.563,35.941],[-115.557,35.946],[-115.552,35.953],[-115.548,35.964],[-115.54,35.975],[-115.531,35.981]]),
  stop('glow','Vegas glow camp','camp',15,2184,2213,[-115.529,35.9843],'Area','The breakfast cliffs fit a pullout short of the pass. This is the last night with frost on the tent and a glow beyond the hills.','night',14),
  stop('highway','Potosi Canyon junction','view',16,2243,2258,[-115.4847,36.0012],'Inferred','The dirt trail meets a divided highway. The pass and the direction of the city suggest the NV 160 corridor.','morning',193,'bridge',[[-115.5263,35.989],[-115.524,35.989],[-115.5201,35.9905],[-115.511,35.992],[-115.501,35.996],[-115.491,35.999]]),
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
