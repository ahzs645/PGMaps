import { epilogue, filmStage, replayAt, type Location } from './route'
import type { Sky } from './trip'

// These are holds or events within a shot. A cutaway can show somewhere
// other than the last known place. Never use its camera as a GPS fix.
type Interlude = [start: number, end: number, title: string, story: string]
const events: Interlude[] = [
  [
    0,
    17,
    'Two mowers, one desert',
    'A glimpse of the trip ahead. The route starts at Reno, where Michael and Ed prepared the machines. The opening lot could be elsewhere.',
  ],
  [
    17,
    33,
    'Reno to Las Vegas',
    'The dashed line previews a trip of roughly 700 miles. The road comparison later in the film covers a different distance.',
  ],
  [
    33,
    56,
    'Five hours north',
    'Michael heads north to meet Ed. His approach road is unknown, so the map stays in Reno.',
  ],
  [
    56,
    72,
    'Meeting Ed',
    'The first meeting is after dark. The next morning starts in the trailer yard near Carson City.',
  ],
  [84, 100, 'Start in neutral', 'Clutch in, gearbox in neutral. Michael learns the controls of the red mower.'],
  [100, 106, 'A practice lap', 'Michael gets a feel for the clutch with a short run around the yard.'],
  [
    106,
    120,
    'Packing the rack',
    'Knobby tires, a winch, a roll of paper, camping gear and a paper map. The back of the mower is already crowded.',
  ],
  [142, 148, 'A false start', 'A stall on the way out of town. Ed waits while Michael gets rolling again.'],
  [
    203,
    218,
    'A tow uphill',
    'With a dead battery on the green mower, Michael pulls Ed up the grade. They need something to bridge the gap.',
  ],
  [
    219,
    242,
    'The last of the light',
    'Both machines stop nose to nose. The aluminum Ed found by the road helps them get the green one running.',
  ],
  [
    252,
    266,
    'Canyon morning',
    'The tents come down on a dirt shelf between wooded slopes. The map sketch places them in the canyon.',
  ],
  [
    285,
    289,
    'Downhill to Minden',
    'Michael tows Ed ten miles down to town. They need a truck to get both machines back to the tools.',
  ],
  [
    289,
    305,
    'Back by truck',
    'Both mowers go in a rental truck for the 20.6-mile return to the yard. The dashed leg follows the map in the film.',
  ],
  [
    324,
    330,
    'The return transfer',
    'The truck returns to Minden. From here the mowers take over and head into the rain.',
  ],
  [
    360,
    373,
    'The bin comes loose',
    'Mud fills the tires. A fastener on the rear carrier gives way and a water bottle goes missing.',
  ],
  [396, 409, 'Packing up', 'Morning breaks at the mud camp. The red mower is about to give them trouble.'],
  [
    456,
    496,
    'Climbing through rock',
    'The elevation card reads 7,805 feet. Michael grew up in Hawaii and always loved the cold. This is the day that changes his mind.',
  ],
  [496, 505, 'Waiting out the rain', 'The mowers stop on the slope. The weather is closing in above the valley.'],
  [505, 533, 'Rain turns to snow', 'They keep climbing into the cloud. Without a working winch they have to push.'],
  [556, 592, 'A race against dark', 'One gear down and no sheltered place to stop. Ed and Michael push for the top.'],
  [
    601,
    626,
    'A steep descent',
    'They descend in the dark with a drop to their right. The first level ground among the trees will have to do.',
  ],
  [650, 671, 'Frozen oil', 'Snow on the ground and a clear morning. Even the cooking oil froze at camp.'],
  [671, 692, 'Down the other side', 'Ed still lacks low gear. The route descends toward running water.'],
  [707, 720, 'Down to the creek', 'Beyond the spring, the riders find a creek. Its course here is estimated.'],
  [
    720,
    747,
    'Meet Ed March',
    'Ed makes C90 Adventures and once rode a moped from Alaska to Argentina. He planned this trip and invited Michael, who came to learn.',
  ],
  [763, 775, 'A crowd in the parking lot', 'A new morning in Yerington. The parked mowers have drawn a small crowd.'],
  [
    775,
    815,
    'Progress so far',
    'A route poster and a break in the story. The position holds in Yerington until riding resumes.',
  ],
  [
    815,
    827,
    'One more town',
    'Michael has had enough. He plans to make an excuse and go home from the next town. He never tells Ed.',
  ],
  [
    827,
    841,
    'A detour on paper',
    'The map suggests a hot spring ahead. They stop to decide if they can make it before dark.',
  ],
  [
    888,
    894,
    'One last look at the pool',
    'Daylight reveals the low pool wall and tall grasses. The spring is identifiable. The tent site is unknown.',
  ],
  [
    948,
    970,
    'Back under the hood',
    'The film cuts between riding, Ed’s open hood and another wheel problem. The map holds the last known area.',
  ],
  [
    970,
    987,
    'Drilling the axle',
    'A drill comes out at the red mower. These cuts compress several repairs into a few seconds.',
  ],
  [
    987,
    992,
    'Staying on',
    'Ed’s mower breaks down every other day, and he fixes it every time. Michael decides to stay for a couple more towns.',
  ],
  [
    992,
    994,
    'Lights in the distance',
    'The night lights are unidentified. The poster suggests Hawthorne before the turn toward Garfield Flat.',
  ],
  [
    1001,
    1007,
    'A jump to Table Mountain Road',
    'The red mower passes a new ridge northeast of Mina. A route poster overlays Luning farther north.',
  ],
  [
    1042,
    1069,
    'Looking for provisions',
    'A local points toward a thrift shop. The storefronts suggest Goldfield. This is part of a montage.',
  ],
  [
    1087,
    1099,
    'The Belmont fire',
    'A piece of Tonopah history. The story mentions the mine, with no evidence of a separate ride to it.',
  ],
  [
    1099,
    1104,
    'Old Tonopah Cemetery',
    'The graves beside the Clown Motel come into view. The cemetery is the next landmark after the story of the mine fire.',
  ],
  [
    1140,
    1158,
    'Halfway, give or take',
    'The riders are outside the motel in daylight. A snowy flashback revisits the crossing.',
  ],
  [1158, 1188, 'A break in Tonopah', 'An aside interrupts the trip. The mower stays parked at the Clown Motel.'],
  [
    1188,
    1223,
    'South of Tonopah',
    'The film compresses the road south into a few shots. The towns on this stretch appeared earlier in the edit. Their passing times are estimates.',
  ],
  [
    1223,
    1225,
    'Sunset over the flats',
    'The pale tailings from the mining montage reappear above a dry lake. The Bonnie Claire mill area fits this view.',
  ],
  [
    1225,
    1258,
    'Coffee on the lakebed',
    'The ridge lines fit Sarcobatus Flat. After the stove on white crust, the coffee shot cuts to brown gravel. Its location is unclear. Michael estimates another 230 miles.',
  ],
  [
    1259.5,
    1263,
    'Dust on the road to Beatty',
    'The film jumps ahead along the dirt road, then cuts back to the edge of the playa where Ed gets stuck.',
  ],
  [
    1275,
    1284,
    'Towing on the highway',
    'The shoulder, white stripe and skyline fit US 95 on the last stretch into Beatty.',
  ],
  [
    1284,
    1297,
    'Day 10 becomes day 17',
    'A flashback counts the earlier days preparing the mowers in Reno. The riders are still on their way to Beatty.',
  ],
  [
    1297,
    1310,
    'A date to keep',
    'Both riders expected two weeks at most. Michael has work the next day that he can’t miss.',
  ],
  [1314, 1357, 'The last shared meal', 'At Denny’s in Beatty, the two riders sit down for a final meal together.'],
  [
    1357,
    1372,
    'Parting ways',
    'Michael loads up for the trip home. Ed plans to keep going. The next shot returns to this forecourt two years later.',
  ],
  [
    1380,
    1392,
    'Leaving Beatty',
    'Denny’s and the forecourt are visible again. Michael heads south alone toward his first solo camp.',
  ],
  [
    1417,
    1432,
    'Without Ed',
    'Ed would have come if asked. On the first trip he did the navigating and the repairs, so Michael wants to try it alone.',
  ],
  [
    1442,
    1466,
    'A wind advisory',
    'Morning coffee at the first solo camp. Michael checks the map before striking out for Big Dune.',
  ],
  [
    1466,
    1484,
    'Back for the tripod',
    'A solo travelling shot means setting up the camera, riding past, then walking back for it.',
  ],
  [
    1595,
    1614,
    'The old bolt',
    'The rack sags at the same fastener that failed in the mud. A strap holds it while Michael fits a replacement.',
  ],
  [
    1614,
    1632,
    'A straight rack at last',
    'After an hour and a half the carrier sits level. The Longstreet Inn is right next door. A room for one feels strange after the first trip.',
  ],
  [1632, 1644, 'Leaving Longstreet', 'Daylight at the motel. Rain is waiting on the approach to Crystal.'],
  [1658, 1662, 'A loose fastener', 'A short stop to tighten loose bolts turns into a chance to watch the weather.'],
  [
    1692,
    1720,
    'A repair that has to set',
    'The pulley comes apart. Michael files the surfaces and tries epoxy. The patch needs the night to cure.',
  ],
  [1723, 1738, 'No support car', 'Nobody is following. If the pulley doesn’t hold, Michael is on his own.'],
  [
    1738,
    1752,
    'The spin test',
    'The tent has survived the wind. A morning test gives the repaired pulley a chance to prove itself.',
  ],
  [
    1752,
    1773,
    'A short test drive',
    'The glued pulley holds for twelve minutes on the road. The film skips most of the test.',
  ],
  [1788, 1800, 'A wrench as a spacer', 'A ring from a box wrench buys enough time to look for a welder.'],
  [
    1800,
    1817,
    'Back in Crystal',
    'A neighbour points Michael toward Lee. The welder’s location in town is approximate.',
  ],
  [
    1893,
    1916,
    'The long way around',
    'The mountains block a direct ride into Vegas. Michael plans to take Potosi Pass and stocks up in town.',
  ],
  [
    1960,
    1992,
    'What goes on the mower',
    'Two supports have failed. Michael decides what he can carry without the rack. An axe from the first ride makes a brief return.',
  ],
  [
    1992,
    2014,
    'Leaving the rack',
    'The carrier comes off. With its load cut down, the mower can keep moving into the evening.',
  ],
  [
    2044,
    2076,
    'The last day, maybe',
    'An early start at camp. The view from above shows just how much country lies between Michael and Las Vegas.',
  ],
  [
    2076,
    2086,
    'Four and a half hours of ruts',
    'Hours of slow progress fit into seconds of film. The wheels are about to lose their grip.',
  ],
  [
    2086,
    2096,
    'The shrub that held',
    'A roadside shrub gives the winch something to pull against. The red mower inches out of the rut.',
  ],
  [2096, 2100, 'Water for the shrub', 'Michael asks anyone who passes the shrub to give it a drink.'],
  [
    2100,
    2108,
    'A missing camera',
    'One of the cameras disappeared on the rough section. The route continues without it.',
  ],
  [2121, 2132, 'Toward Potosi Pass', 'Snow is still in the hills. Another part of the mower’s drive is about to fail.'],
  [
    2160,
    2183,
    'A lift for the pulley',
    'Linus takes the second pulley away for a weld. He returns after dark with the repair and some wood.',
  ],
  [
    2192,
    2208,
    'Chili for breakfast',
    'Ice on the tent and chili on the stove. The glow behind the ridge came from Las Vegas.',
  ],
  [2208, 2214, 'One last start', 'A false start, then the little engine catches. There is a highway ahead.'],
  [
    2222,
    2239,
    'Better with company',
    'Michael came back to learn to fix things and travel alone. He finds that he likes these trips more with people.',
  ],
  [
    2277,
    2290,
    'A detour through the houses',
    'A silver SUV appears in a private neighbourhood. Michael describes a security escort. The detour is unlocated.',
  ],
  [
    2290,
    2304,
    'The edge of Las Vegas',
    'Michael calls the ride complete. The next shots jump between landmarks around the Strip.',
  ],
  [
    2332,
    2388,
    'After the ride',
    'The camera cuts to a night drive, a poster and model mowers. The map stays at the last sign.',
  ],
  [
    epilogue.garage,
    epilogue.flashback,
    'Back in the garage',
    'Michael checks the underside of the red mower. The garage is unlocated. The trip pin stays in Las Vegas.',
  ],
  [
    epilogue.flashback,
    epilogue.return,
    'The pyramid again',
    'A brief cut back to the Luxor shows the palms and red mower beside the pyramid.',
  ],
  [
    epilogue.return,
    epilogue.test,
    'One last repair',
    'Back in the driveway, Michael checks below the mower and works on a rear wheel. The garage location is unknown.',
  ],
  [
    epilogue.test,
    epilogue.outtake,
    'Still running',
    'The red mower rolls across the concrete in front of the open garage.',
  ],
  [
    epilogue.outtake,
    2466,
    'One last outtake',
    'Ed rides the red mower in an earlier desert shot. Its location is unknown, so the trip pin stays at the Las Vegas sign.',
  ],
]

export function filmNote(time: number, loc = replayAt(time)) {
  const stage = filmStage(time)
  const event = events.find(([a, b]) => time >= a && time < b)
  const at = event?.[0] ?? loc.cue
  const title = event?.[2] ?? loc.stop.name
  const note = event?.[3] ?? loc.stop.note
  const held = time < 72 || (time >= 2332 && loc.stop.id === 'vegas') || (time >= 2277 && time < 2290)
  return {
    stage,
    at,
    title,
    note,
    held,
    day: time < 72 ? 'Prologue' : time >= 2332 ? 'Epilogue' : time >= 1225 && time < 1285.7 ? 'Day 10' : stage.day,
    aside: !!event,
  }
}

export function sceneSky({ stop, stage, s }: Location, time: number | null): Sky {
  if (time !== null) {
    if (time < 56) return 'morning'
    if (
      time < 72 ||
      (time >= 231 && time < 245) ||
      (time >= 378 && time < 396) ||
      (time >= 573 && time < 650) ||
      (time >= 857 && time < 888) ||
      (time >= 992 && time < 996) ||
      (time >= 1104 && time < 1140) ||
      (time >= 1404 && time < 1442) ||
      (time >= 1614 && time < 1632) ||
      (time >= 2175 && time < 2192) ||
      (time >= 2332 && time < 2388)
    )
      return 'night'
    if (
      (time >= 252 && time < 268) ||
      (time >= 396 && time < 413) ||
      (time >= 763 && time < 816) ||
      (time >= 888 && time < 900) ||
      (time >= 996 && time < 1001) ||
      (time >= 1140 && time < 1188) ||
      (time >= 1225 && time <= 1258) ||
      (time >= 1442 && time < 1480) ||
      (time >= 1632 && time < 1644) ||
      (time >= 1738 && time < 1773) ||
      (time >= 1893 && time < 1916) ||
      (time >= 2044 && time < 2077) ||
      (time >= 2192 && time < 2214)
    )
      return 'morning'
    // Blue sky above the shaded canyon walls, and broken cloud over the pass.
    if ((time >= 196 && time < 219) || (time >= 2121 && time < 2157)) return 'sun'
    if (time >= 1380 && time < 1392) return 'warm'
    if (time >= 456 && time < 505) return 'rain'
    // The clock on screen reads 7:32 pm at 09:20.
    if (time >= 558 && time < 573) return 'snowDusk'
    if (time >= 505 && time < 558) return 'snow'
    if (time >= 650 && time < 693) return 'frost'
    // Low sun as he leaves the rack at 33:18, then dusk on the road.
    if (time >= 1997 && time < 2004.5) return 'warm'
    if (time >= 2004.5 && time < 2009.5) return 'dusk'
    if (
      (time >= 819 && time < 857) ||
      (time >= 1217 && time < 1225) ||
      (time >= 1392 && time < 1404) ||
      (time >= 1585.5 && time < 1592.5) ||
      // The sun is down before Linus stops at 36:06.
      (time >= 2157 && time < 2175)
    )
      return 'dusk'
  }
  if (stage.land === 'summit' && s > 365 && s < 419) return 'snow'
  if (stage.land === 'pass' && s > 402 && stop.id !== 'glow') return 'dusk'
  return stop.sky
}

export function winchStation(loc: Location, time: number | null, percent: number) {
  if (loc.stop.id !== 'winch') return loc.s
  const gap = loc.stop.approach * (1 - loc.fraction)
  const behind = Math.min(1, Math.max(0, (8 - gap) / 8))
  const progress = time === null ? percent / 100 : Math.max(0, Math.min(1, (time - 2087) / 8))
  return loc.s - 2.4 * behind * (1 - progress)
}
