import { stops, type StopId } from './trip'
import type { Challenge } from './fieldwork'

export const supplies = {
  cable: 'Winch line',
  kit: 'Socket kit',
  tent: 'Tent',
  stove: 'Stove',
  strap: 'Ratchet strap',
  alloy: 'Aluminum strip',
  wheel: 'Loose wheel',
  pin: 'Retaining pin',
  chain: 'Drive chain',
  fuse: 'Spare fuse',
  bolt: 'Rack bolt',
  axe: 'Trail axe',
  spring: 'Water filter',
  tins: 'Tinned food',
  bars: 'Trail bars',
  roll: 'Paper roll',
  can: 'Fuel can',
  file: 'Metal file',
  epoxy: 'Putty epoxy',
  ring: 'Box wrench',
  disc: 'Pulley half',
  cookies: '20 cookies',
  rope: 'Guy lines',
  map: 'Paper map',
  brace: 'Axle brace',
  splice: 'Welded pulley',
  wood: 'Firewood',
  light: 'Light pack',
  spare: 'Spare wrench',
} as const
export type Item = keyof typeof supplies

export const initialKit: Item[] = ['kit', 'cable', 'strap', 'tent', 'stove', 'map', 'rope', 'can', 'bars']

export type Choice = {
  label: string
  checked?: boolean
  requires?: Item
  /** A missed diagnosis costs time, never an irreplaceable part. */
  wrong?: string
  take?: Item
  give?: Item
  benefit?:
    | 'water'
    | 'food'
    | 'fuel'
    | 'service'
    | 'rest'
    | 'stoke'
    | 'pegs'
    | 'pack'
    | 'tow'
    | 'release'
    | 'low'
    | 'start'
    | 'drive'
    | 'pitch'
}
type Step = {
  title: string
  text: string
  search?: Item
  challenge?: Challenge
  choices: Choice[]
  camera?: 'hood' | 'rear' | 'ground' | 'camp' | 'wide'
}
export type Job = { steps: Step[]; pickup?: Item; repair?: boolean }

const action = (label: string, benefit?: Choice['benefit'], give?: Item): Choice => ({ label, benefit, give })
const miss = (label: string, wrong: string): Choice => ({ label, wrong })
const fitPart = (take: Item, benefit?: Choice['benefit'], give?: Item): Choice => ({
  label: supplies[take],
  take,
  benefit,
  give,
})
const one = (title: string, text: string, choice: Choice, camera?: Step['camera']): Step => ({
  title,
  text,
  choices: [choice],
  camera,
})
const challenge = (game: Challenge, title: string, text: string, choice: Choice, camera: Step['camera']): Step => ({
  ...one(title, text, choice, camera),
  challenge: game,
})
const choose = (title: string, text: string, choices: Choice[], camera?: Step['camera']): Step => ({
  title,
  text,
  choices,
  camera,
})

// The unpaired name holds the item. Each other location has one observation
// the player can make there. Keep controls in place as locations are ruled out.
type Empty = [label: string, observation: string]
type Search = {
  clue: string
  hint: string
  places: [string, Empty, Empty] | [Empty, string, Empty] | [Empty, Empty, string]
  camera: NonNullable<Step['camera']>
}

const searches: Partial<Record<Item, Search>> = {
  alloy: {
    clue: 'Ed saw a flash of silver as you pulled off the trail.',
    hint: 'Something is caught in a shrub along the shoulder.',
    places: [
      ['Seat pocket', 'Just the folded map in here.'],
      'Roadside sage',
      ['Fuel rack', 'The glint on the rack is the buckle.'],
    ],
    camera: 'wide',
  },
  wheel: {
    clue: 'A narrow track crosses the tyre marks and heads downhill.',
    hint: 'The track runs between two banks of dry sand.',
    places: [
      ['Uphill bend', 'The tracks get fainter uphill.'],
      ['Tool roll', 'There’s a jack handle, but no wheel.'],
      'Dry wash',
    ],
    camera: 'ground',
  },
  pin: {
    clue: 'The spare is small enough to slip through a gap in the rack. Listen for a rattle.',
    hint: 'Something is clicking against the sockets.',
    places: [
      'Socket tin',
      ['Cookware', 'The stove lid is rattling.'],
      ['Fuel rack', 'Just a loose strap slapping the can.'],
    ],
    camera: 'ground',
  },
  chain: {
    clue: 'Back at the trailer shop, a trail of oily prints leads away from the truck.',
    hint: 'The oil leads to a row of spare sprockets beside the vise.',
    places: [
      ['Truck bed', 'The only chain here is holding down the mower.'],
      'Parts bench',
      ['Front desk', 'The delivery slip says the parts came in.'],
    ],
    camera: 'hood',
  },
  fuse: {
    clue: 'The spare is tiny. Keep an eye out for a row of coloured plastic tabs.',
    hint: 'Look beside the coils of insulated cable.',
    places: [
      ['Gearbox', 'Just steel gears and oil.'],
      ['Food bag', 'Those coloured tabs are bread clips.'],
      'Wiring pouch',
    ],
    camera: 'hood',
  },
  bolt: {
    clue: 'When the cargo tipped over, you heard metal tap against plastic.',
    hint: 'Look for a strip of tape under the top of the cargo bin.',
    places: [
      'Bin lid',
      ['Tool roll', 'Only the ratchet and sockets in here.'],
      ['Seat', 'A few washers slipped under the cushion.'],
    ],
    camera: 'rear',
  },
  axe: {
    clue: 'There are fresh wood chips on the descent. Follow them to the cut.',
    hint: 'A wooden handle sticks out between two trunks.',
    places: [
      ['Snow bank', 'The chips are lying on top of the snow.'],
      'Pine logs',
      ['Creek', 'Just a broken branch in the shallows.'],
    ],
    camera: 'wide',
  },
  spring: {
    clue: 'Look for a short hose that fits the neck of a canteen.',
    hint: 'The hose runs inside the cover of the water bottle.',
    places: [
      ['Tool roll', 'That hose is for the tyre pump.'],
      ['Tent poles', 'Elastic cord runs through the poles.'],
      'Bottle sleeve',
    ],
    camera: 'wide',
  },
  tins: {
    clue: 'Goldfield has no grocery store. A local says one shop sells a bit of everything.',
    hint: 'Look for a shelf of cans behind a rack of second-hand clothes.',
    places: [
      ['Fireworks', 'Those colourful tins are full of sparklers.'],
      'Thrift shop',
      ['Post office', 'The parcels are waiting for their owners.'],
    ],
    camera: 'wide',
  },
  brace: {
    clue: 'The holes on the replacement bracket need to match the green mower.',
    hint: 'Check the spare hardware Ed brought for his machine.',
    places: [
      'Ed’s toolbox',
      ['Lunch bag', 'The bent metal clip is too small.'],
      ['Old mine', 'The rusty brackets have crumbled away.'],
    ],
    camera: 'ground',
  },
  file: {
    clue: 'Find a long, flat tool with fine teeth under the handle.',
    hint: 'Feel for a rough edge in the longest canvas pocket.',
    places: [
      ['Side pouch', 'The handle belongs to a screwdriver.'],
      'Tool roll',
      ['Seat', 'The metal bar under the seat is smooth.'],
    ],
    camera: 'ground',
  },
  epoxy: {
    clue: 'You packed a stick of two-part putty with the supplies for fixing leaks.',
    hint: 'Look for a sealed tube beside the rubber patches.',
    places: [
      'Patch bag',
      ['Gloves', 'Only dried putty on the fingertips.'],
      ['Cookware', 'That tube is for the stove.'],
    ],
    camera: 'ground',
  },
  disc: {
    clue: 'A scrape runs out from under the mower. Where did the spinning half land?',
    hint: 'A little fan of loose stones marks the end of the scrape.',
    places: [
      ['Tyre tread', 'A shiny stone is wedged in the tread.'],
      ['Cargo bin', 'The rattling is coming from the tins.'],
      'Gravel',
    ],
    camera: 'ground',
  },
  ring: {
    clue: 'The shaft bolt needs a steel ring. Which tool has a closed end?',
    hint: 'One end of a box wrench is just the right size.',
    places: [
      ['Stake bag', 'The loops on the stakes are too thin.'],
      'Wrench roll',
      ['Cup holder', 'The ring around the rim is rubber.'],
    ],
    camera: 'ground',
  },
  can: {
    clue: 'You strapped down the reserve before setting out from Beatty.',
    hint: 'Look for a red container behind the seat.',
    places: [
      'Fuel rack',
      ['Cooler', 'Only drinking water in the cooler.'],
      ['Tool roll', 'That little bottle is engine oil.'],
    ],
    camera: 'rear',
  },
  roll: {
    clue: 'The clerk remembers Ed from two years ago. Where would you pick up the gift?',
    hint: 'The clerk sets a small package beside the till.',
    places: [
      ['Truck bed', 'The truck belongs to another customer.'],
      'Shop counter',
      ['Tool roll', 'That’s the last of the shop towels.'],
    ],
    camera: 'wide',
  },
}

// A missed roadside pickup or an incomplete kit in an old checkpoint must
// still be recoverable on foot.
export function searchFor(item: Item, inspected = false): Step {
  const { clue, hint, places, camera }: Search = searches[item] ?? {
    clue: 'Look for the spare in the packed gear.',
    hint: 'Check the labelled pockets in the tool roll.',
    places: ['Tool roll', ['Lunch bag', 'Only food here.'], ['Wash kit', 'Just soap and a towel.']],
    camera: 'rear',
  }
  const choices = places.map((place) => (typeof place === 'string' ? action(place, undefined, item) : miss(...place)))
  return {
    ...choose('Find the ' + supplies[item].toLowerCase(), inspected ? hint : clue, choices, camera),
    search: item,
  }
}

const camps: Partial<Record<StopId, [string, string, string, string]>> = {
  canyon: ['The light is going. Pick a flat bench above the wash.', 'Dry bench', 'Wash bottom', 'Heat a trail meal'],
  spam: [
    'Mud fills the ruts. Clear the tread and get the gear onto firmer ground.',
    'Juniper shelf',
    'Muddy rut',
    'Fry the Spam',
  ],
  frozen: [
    'Snow is blowing over the crest. Find the level spot behind the trees.',
    'Tree shelter',
    'Open crest',
    'Warm the stew',
  ],
  walker: [
    'The pool is right beside the East Walker. Keep the tent clear of the water.',
    'High bank',
    'Pool edge',
    'Cook by the spring',
  ],
  basin: [
    'The valley is wide open. Pitch in the lee of the low ridge.',
    'Rock shelter',
    'Windward slope',
    'Heat a trail meal',
  ],
  playa: [
    'The lakebed looks level. Choose firm ground clear of tyre tracks.',
    'Firm crust',
    'Soft ruts',
    'Brew coffee',
  ],
  rice: [
    'No Ed to choose this time. Donkeys call as you look for a level patch.',
    'Gravel flat',
    'Steep bank',
    'Cook rice without a lid',
  ],
  epoxy: [
    'The pulley needs a night to cure. Wind keeps trying to take the tent.',
    'Behind the mower',
    'Exposed rise',
    'Cook rice and Spam',
  ],
  chili: [
    'No open fires here. Find a stable pad away from the track.',
    'Level ground',
    'Middle of trail',
    'Use the stove',
  ],
  glow: [
    'Vegas lights below and frost on the tent. Leave the firewood packed.',
    'Sheltered pad',
    'Rocky slope',
    'Heat the last chili',
  ],
}

function camp(id: StopId): Job {
  const [text, right, wrong, meal] = camps[id]!
  const pads = [action(right, 'pitch'), miss(wrong, 'Too exposed or uneven. Choose a sheltered, level spot.')]
  if (stops.findIndex((s) => s.id === id) % 2) pads.reverse()
  const steps: Step[] = [
    choose('Choose a tent site', text, pads, 'camp'),
    challenge(
      'tent',
      'Set the tent',
      id === 'epoxy'
        ? 'The wind is lifting the tent. Pin the windward corner first, then work diagonally.'
        : 'Start on the windward corner. Stake the opposite corner next, then the last pair.',
      action('Drive a peg', 'pegs'),
      'camp',
    ),
  ]
  if (id === 'frozen')
    steps.push(
      choose(
        'Get warm',
        'Your gloves are wet. Find dry tinder before the cold sets in.',
        [miss('Snowy brush', 'Too wet to light.'), action('Dry kindling', 'stoke')],
        'camp',
      ),
    )
  if (id === 'walker')
    steps.push(
      one(
        'Walker River Hot Spring',
        'Leave the boots at the edge. A hot soak buys back some energy.',
        action('Take a soak', 'food'),
        'camp',
      ),
    )
  const breakfast = id === 'playa' || id === 'glow'
  steps.push(
    one(
      breakfast ? 'Camp breakfast' : 'Camp kitchen',
      id === 'playa'
        ? 'Warm up with coffee on the lakebed.'
        : id === 'chili' || id === 'glow'
          ? 'The flames in the film were added later. Use the little stove.'
          : 'A warm meal restores energy for tomorrow.',
      action(meal, 'food'),
      'camp',
    ),
  )
  steps.push(
    one(
      'Turn in',
      id === 'frozen'
        ? 'Even the olive oil will freeze tonight.'
        : id === 'epoxy'
          ? 'Leave the pulley to set overnight. Test it in the morning.'
          : 'The tent is up. Rest, then pack away before rolling out.',
      action('Sleep until morning', 'rest'),
      'camp',
    ),
  )
  if (breakfast) steps.splice(2, 0, steps.pop()!)
  return { steps }
}

const tasks: Partial<Record<StopId, Job>> = {
  carson: {
    steps: [
      one(
        'Start in neutral',
        'Hold the clutch and turn the key. The red mower starts in neutral.',
        action('Start engine', 'start'),
      ),
      choose(
        'Choose a gear',
        'Small front tyres, knobby rears, winch and camping gear. Take it easy on the first descent.',
        [action('Low gear', 'low'), action('Drive', 'drive')],
      ),
    ],
  },
  battery: {
    repair: true,
    steps: [
      choose(
        'Ed’s mower won’t start',
        'The starter clicks, but the green mower won’t turn over. What should you check?',
        [
          miss('Drive chain', 'The chain is intact. Listen to that faint click.'),
          action('Battery'),
          miss('Tyre pressure', 'Both tyres are holding air.'),
        ],
        'hood',
      ),
      one(
        'Three miles uphill',
        'The battery is flat and there are no jumper leads. Tow Ed and watch for scrap aluminum on the shoulder.',
        action('Attach tow line', 'tow'),
        'wide',
      ),
    ],
  },
  jump: {
    pickup: 'alloy',
    repair: true,
    steps: [
      choose(
        'Get Ed running',
        'The winch line is ready. Choose the missing piece from the film’s improvised jump.',
        [
          fitPart('alloy', 'release'),
          miss('Ratchet strap', 'Fabric won’t help a flat battery.'),
          miss('Fuel can', 'The tank is full.'),
        ],
        'hood',
      ),
    ],
  },
  wheel: {
    pickup: 'wheel',
    repair: true,
    steps: [
      one(
        'Wheel off',
        'Ed hit a rut. Retrieve the wheel and check the little pin that keeps it on the axle.',
        fitPart('wheel'),
        'ground',
      ),
      one(
        'Secure the hub',
        'The retaining pin is missing. Search the spares before you drive on.',
        fitPart('pin', 'service'),
        'ground',
      ),
    ],
  },
  gearbox: {
    repair: true,
    steps: [
      one(
        'No drive',
        'The engine runs but Ed’s rear wheels won’t turn. Get him downhill to Minden.',
        action('Hook up the tow', 'tow'),
        'wide',
      ),
    ],
  },
  minden: {
    steps: [
      one(
        'Call in the U-Haul',
        'Two days on the trail. Just 26 minutes back to the workshop by truck.',
        action('Return to the yard', 'release'),
        'wide',
      ),
    ],
  },
  chain: {
    repair: true,
    steps: [
      choose(
        'Open the gearbox',
        'A broken loop of links is sitting in the case. Pick the replacement.',
        [
          miss('Belt', 'Look for linked metal, not rubber.'),
          fitPart('chain'),
          miss('Fuse', 'The engine already starts.'),
        ],
        'hood',
      ),
      challenge(
        'chain',
        'Reset the drive chain',
        'Turn the sprocket until its gold timing mark lines up with the green notch.',
        action('Fit chain', 'service'),
        'hood',
      ),
      one(
        'A day in the workshop',
        'Both mowers are ready. Load up for the return to Minden.',
        action('Take the truck', 'rest'),
        'wide',
      ),
    ],
  },
  rejoin: {
    steps: [
      one(
        'Back in Minden',
        'Unload the two mowers. Rain is turning the track into a mud bath. Low gear gives better grip.',
        action('Unload in low gear', 'low'),
        'wide',
      ),
    ],
  },
  mud: {
    repair: true,
    steps: [
      one(
        'Cargo in the mud',
        'The bin has tipped and a water bottle is gone. Lift it back onto the rack.',
        action('Lift the bin'),
        'rear',
      ),
      one(
        'Secure the load',
        'Use the orange strap for now. The loose bolt will need another look later.',
        fitPart('strap', 'service'),
        'rear',
      ),
    ],
  },
  fuse: {
    repair: true,
    steps: [
      choose(
        'Red mower, dead dash',
        'The battery is charged. Ed spots a break in the small protected circuit.',
        [
          miss('Fuel cap', 'There is plenty of fuel.'),
          miss('Air filter', 'Check the electrics.'),
          fitPart('fuse', 'service'),
        ],
        'hood',
      ),
    ],
  },
  storm: {
    steps: [
      one(
        'Beat the whiteout',
        'No winch and no low gear on Ed’s mower. Help him up and cross the crest before the last light goes.',
        action('Push in low gear', 'low'),
        'wide',
      ),
    ],
  },
  axe: {
    pickup: 'axe',
    steps: [
      one(
        'The legendary axe',
        'Tuck the axe into the cargo bin. It will come up again near Pahrump.',
        fitPart('axe'),
        'rear',
      ),
    ],
  },
  water: {
    pickup: 'spring',
    steps: [
      one(
        'Spring water',
        'A spring feeds the creek below. Refill both bottles with the filter kit.',
        fitPart('spring', 'water'),
        'wide',
      ),
    ],
  },
  yerington: {
    steps: [
      one(
        'A hot shower',
        'The sign settles it. Yerington. The mowers are drawing a crowd in the parking lot.',
        action('Check in and restock', 'rest'),
        'wide',
      ),
    ],
  },
  steering: {
    repair: true,
    steps: [
      choose(
        'No right turns',
        'A buried rock bent Ed’s front end. Which assembly should you inspect?',
        [
          miss('Rear pulley', 'The rear wheels still pull.'),
          action('Steering linkage'),
          miss('Ignition', 'There is plenty of spark.'),
        ],
        'ground',
      ),
      one(
        'Brace the axle',
        'The next bend goes right. Recover a bracket so Ed can steer again.',
        fitPart('brace', 'service'),
        'ground',
      ),
    ],
  },
  clown: {
    steps: [
      one(
        'One room for two',
        'Next to the Old Tonopah Cemetery, clowns watch over every room. Halfway, give or take.',
        action('Stay at the motel', 'rest'),
        'wide',
      ),
    ],
  },
  goldfield: {
    steps: [
      one(
        'Trail provisions',
        'No grocery store in sight. Find canned food before heading south.',
        fitPart('tins', 'food'),
        'wide',
      ),
    ],
  },
  sand: {
    steps: [
      one(
        'Buried in sand',
        'Ed’s wheels are spinning. Ease him out of the soft shoulder before you move on.',
        action('Give Ed a push', 'low'),
        'wide',
      ),
    ],
  },
  belt: {
    repair: true,
    steps: [
      one(
        'One last tow',
        'The belt on the green mower is nearly worn through. Take Ed the rest of the way to Beatty.',
        action('Attach the line', 'tow'),
        'wide',
      ),
    ],
  },
  beatty: {
    steps: [
      one(
        'Last dinner with Ed',
        'Work calls Michael home. Ed plans to keep going. Pack the red mower for the ride home.',
        action('Return two years later', 'release'),
        'wide',
      ),
    ],
  },
  return: {
    steps: [
      one(
        'Back at Eddie World',
        'Two years later, start again at the same forecourt. This time, choose your own campsite.',
        action('Ride out alone', 'drive'),
        'wide',
      ),
    ],
  },
  market: {
    steps: [
      one(
        'The same clerk',
        'Two years apart, both riders hit the same market. Refill the bottles and grab the clerk’s gift.',
        fitPart('roll', 'water'),
        'wide',
      ),
    ],
  },
  fuel: {
    repair: true,
    steps: [
      choose(
        'The engine cuts out',
        'The dash still lights up. Check the gauge before tearing the engine apart.',
        [
          miss('New fuse', 'Power is fine. The needle is on empty.'),
          fitPart('can', 'fuel'),
          miss('Socket kit', 'Check the gauge first.'),
        ],
        'hood',
      ),
    ],
  },
  bolt: {
    pickup: 'bolt',
    repair: true,
    steps: [
      one(
        'That same bolt',
        'The cow is fine. The rack is not. Lift the bin and secure it with the orange strap.',
        fitPart('strap'),
        'rear',
      ),
      one(
        'Stop the sag',
        'Fit the spare bolt and check into the Longstreet Inn for the night.',
        fitPart('bolt', 'rest'),
        'rear',
      ),
    ],
  },
  pulley: {
    pickup: 'disc',
    repair: true,
    steps: [
      one(
        'A disc in the gravel',
        'The double rainbow was a distraction. Find the missing half of the drive pulley.',
        fitPart('disc'),
        'ground',
      ),
      choose(
        'Prep the pulley',
        'The broken faces are rough and dirty. What tool belongs here?',
        [miss('Winch line', 'That’s for a tow.'), fitPart('file'), miss('Axle pin', 'The wheel is still attached.')],
        'ground',
      ),
      challenge(
        'pulley',
        'A temporary patch',
        'Use the putty to join both halves. Line up the gold and green marks before the patch sets.',
        fitPart('epoxy'),
        'ground',
      ),
    ],
  },
  spacer: {
    repair: true,
    steps: [
      choose(
        'The patch failed',
        'It lasted twelve minutes. Find a steel ring that fits under the shaft bolt.',
        [
          miss('Tent peg', 'Look for a closed loop.'),
          miss('More epoxy', 'The first patch didn’t hold.'),
          fitPart('ring'),
        ],
        'ground',
      ),
      challenge(
        'spacer',
        'Fit the spacer',
        'Turn the wrench ring until the gold notch lines up with the green mark.',
        action('Fit spacer', 'service'),
        'ground',
      ),
    ],
  },
  lee: {
    repair: true,
    steps: [
      one(
        'Ask for a welder',
        'The improvised spacer held all the way back to Crystal. Lee has a workshop.',
        action('Get the pulley welded', 'service', 'splice'),
        'wide',
      ),
      one(
        'Twenty cookies',
        'Lee’s family sends you off with directions and a bag of cookies for the road.',
        action('Pack the cookies', 'food', 'cookies'),
        'wide',
      ),
    ],
  },
  pahrump: {
    steps: [
      one(
        'Last supply stop',
        'A wall of mountains blocks the direct route. Restock for a detour over Potosi Pass.',
        action('Stock up and rest', 'rest'),
        'wide',
      ),
    ],
  },
  rack: {
    repair: true,
    steps: [
      choose(
        'Two broken supports',
        'Carry up to 11 kg without the rack. A weld costs 3 minutes and 22% fuel.',
        [
          action('Leave the rack'),
          action('Go back for a weld', 'service'),
          { ...miss('Try the trail axe', 'The axe barely dents the steel.'), requires: 'axe' },
        ],
        'rear',
      ),
      challenge(
        'pack',
        'Travel light',
        'Tools are strapped down. Keep water, trail food, a paper roll and the tent within the weight limit.',
        action('Pack essentials', 'pack'),
        'rear',
      ),
    ],
  },
  winch: {
    repair: true,
    steps: [
      choose(
        'Stuck in the ruts',
        'No trees in sight. Find the anchor Michael thanked in the video.',
        [
          miss('Loose rock', 'It rolls away.'),
          action('The lone bush'),
          miss('More throttle', 'The tyres just dig deeper.'),
        ],
        'wide',
      ),
      challenge(
        'winch',
        'Pull free',
        'Pull in short bursts. Ease off before the next pull crosses into red. Green gives better traction.',
        fitPart('cable', 'service'),
        'hood',
      ),
    ],
  },
  pickup: {
    steps: [
      one(
        'A kind stranger',
        'The driver’s directions are vague. The water is welcome.',
        action('Refill the bottles', 'water'),
        'wide',
      ),
    ],
  },
  second: {
    repair: true,
    steps: [
      choose(
        'Another broken pulley',
        'This is a different pulley. There’s a car coming up the pass. How will you get it repaired?',
        [miss('Epoxy', 'Remember the twelve minutes?'), action('Flag down Linus')],
        'ground',
      ),
      challenge(
        'pulley',
        'Headlights at dusk',
        'Linus returns with a welded pulley and some firewood. Match the gold notch to the green mark to finish the repair.',
        action('Fit the pulley', 'service', 'wood'),
        'ground',
      ),
    ],
  },
  overlook: {
    steps: [
      one(
        'Las Vegas in sight',
        'You made it to the city limits. Finish the last few shots on a closed course inspired by the Strip.',
        action('Roll the montage'),
        'wide',
      ),
    ],
  },
}

for (const stop of stops) if (stop.kind === 'camp') tasks[stop.id] = camp(stop.id)
export const jobFor = (index: number) => tasks[stops[index].id]
export const isWorkshop = (index: number) => !!jobFor(index)?.repair
