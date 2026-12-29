import { FILM_DURATION, indexOf, stops, type StopId } from './trip'
import { clamp } from './route'
import { placeSource, type Source } from './placeSources'

/**
 * Story references to visible things. A coordinate belongs to the linked
 * map feature or the representative area. It is never a camera solution.
 * Marks are percentages of the full 16:9 picture and can be refined on it.
 */
export const matchTypes = {
  site: 'Identifiable landmark',
  town: 'Named place',
  probable: 'Likely match',
  area: 'Estimated area',
  graphic: 'Map or caption',
} as const
export type MatchType = keyof typeof matchTypes
export type XY = [number, number]
type Observation = [
  time: number,
  id: StopId,
  title: string,
  x: number,
  y: number,
  kind: MatchType,
  note: string,
  group?: string,
]

// prettier-ignore
const observations:Observation[]=[
  [24,'reno','Route overview',38,31,'graphic','Reno is labelled at the top of the dashed route. This establishes the city, not a ride out of it.'],
  [102,'carson','Trailer yard',23.5,30,'probable','An unhitched trailer stands beside the practice area. Compare the row of trailers at departure.','Yard'],
  [108,'carson','Rear wheel and luggage carrier',39,74,'probable','The red mower has deep tyre treads, an orange strap and two canvas bins hanging behind the seat. Compare the later rack failures.','Rack'],
  [132,'carson','Carson Trailer sign',96,15.5,'probable','The name appears on the grey building. Its siding and yellow roof sign reappear on the return.','Yard'],
  [138,'descent','Off the pavement',59,70,'area','A broad dirt track turns off the paved surface. The riders head for the canyon after leaving the yard.','First hill'],
  [174,'descent','Tracks down the first hill',50,69,'area','Two ruts descend through open hill country. The exact hillside is unknown.','First hill'],
  [198,'battery','Starter on the green mower',55,47,'area','The green hood is raised. This starts the first breakdown sequence in the canyon.','First tow'],
  [204,'battery','Towing uphill',51,67,'area','A thin line runs from the green hood to the centre of the carrier ahead. Scrub covers both sides of the canyon track.','First tow'],
  [222,'jump','A cable at dusk',53,66,'area','The cable crosses the picture between the two mowers. The terrain is almost hidden by dusk.','First tow'],
  [234,'jump','The jump in fading light',61,55,'area','Ed holds the salvaged metal between the mowers in the fading light.','First tow'],
  [240,'jump','Starter back in action',52,26,'area','The green mower is lit by a torch as the engine catches. The next overnight halt is off camera.','First tow'],
  [264,'canyon','The first overnight stop',44,94,'graphic','The morning sketch is the only clue. Michael says the cameras missed this camp entirely.'],
  [270,'wheel','The second morning',90,53,'area','The green mower is stopped on a wooded track. The following close-up shows the detached front wheel.','Front wheel'],
  [274,'wheel','Detached front wheel',71,72,'area','Ed has the small yellow-rimmed wheel on the ground. The green mower stands on the left side of the track.','Front wheel'],
  [282,'gearbox','Green mower stalled',68,64,'area','The side of the mower and a rider inspecting the transmission mark the second tow.'],
  [289,'minden','Pacific Gasoline',21,16,'site','The tall Pacific Gasoline sign says U-Haul above Food Mart. A rental truck sits directly beside it.','Truck transfer'],
  [300,'minden','Rental route',59,88,'graphic','The blue line starts near the station and ends at the yard. It is labelled 20.6 miles and 26 minutes.','Truck transfer'],
  [306,'chain','Return to the workshop',49,43,'probable','The same grey facade, yard and roof sign are visible through the truck windscreen.','Yard'],
  [312,'chain','Gearbox on the ground',48,56,'probable','The transmission lies among sockets and tools on the concrete. This follows the return to the starting yard.','Yard'],
  [330,'rejoin','The road east',42,61,'area','Fences flank an unpaved road under storm clouds as the ride resumes.','Truck transfer'],
  [355,'rejoin','Minden on the route sketch',92,58,'graphic','The sketch places Minden west of the next stretch. The far end of the drawing is approximate.'],
  [372,'mud','Fallen luggage carrier',48,58,'area','The black carrier and orange strap are down in the mud behind the red mower.','Rack'],
  [384,'spam','Dinner by the fire',50,58,'area','A pan over a wood fire identifies the meal at the mud camp. It provides no separate location fix.','Juniper camp'],
  [408,'spam','Junipers at camp',86,52,'area','The next morning shows dense juniper cover and the stationary green mower.','Juniper camp'],
  [414,'fuse','Red mower at the trees',62,44,'area','The red mower is still at the edge of the trees when the fuse trouble starts.','Juniper camp'],
  [426,'fuse','Blown fuse',43.5,61,'area','Ed holds up the tiny part beside the same trees visible before breakfast. The red mower is the one that will not start.','Juniper camp'],
  [456,'climb','7,805 feet',19,21,'graphic','The altitude card constrains the climb to roughly 2,380 metres. Several tracks reach this elevation.','Crossing'],
  [486,'climb','A lifted wheel',37,61,'area','The mower climbs a deeply eroded rocky chute. The exact bend is unknown.','Crossing'],
  [534,'storm','Snow on the grade',72,45,'area','Exposed scrub gives way to snow and cloud high on the crossing.','Crossing'],
  [550,'storm','Stopped on the slope',44,53,'area','Ed is at the green hood in the cloud. This is the section where the green mower loses a gear.','Crossing'],
  [558,'crest','The last exposed stretch',64,30,'area','The green mower is pushing on along a snow-covered double track. The exposed slope offers little shelter.','Crossing'],
  [576,'crest','The last light',38,30,'area','The mowers are still climbing at dusk. The narrated 9,000-foot crest is off camera.','Crossing'],
  [642,'frozen','Supper by headlamp',54,68,'area','A can sits above a pot with the green tent on the right. The next morning shows snow beside the clearing.','Snow camp'],
  [654,'frozen','Wooded slopes at dawn',63,51,'area','An aerial view shows patchy snow and wooded ridges. The camp is somewhere below the crest.','Snow camp'],
  [660,'frozen','Frozen oil',37,51,'area','Michael holds a bottle of solid cooking oil against a ridge of patchy snow. Compare the earlier aerial view.','Snow camp'],
  [666,'frozen','Snow at the clearing',21,88,'area','Seen from above, snow lies close to the parked mower. The two shots establish the terrain type.','Snow camp'],
  [696,'axe','Axe on the descent',31,72,'area','The handle protrudes beside the mower. The axe turns up again when the rack fails.'],
  [702,'water','Bottles at a spring',53.5,55,'area','Ed holds a bottle against the pale rocks during the water stop. The spring is unnamed.'],
  [755,'ludwig','Ludwig Mine Ruins',14.6,53,'graphic','The label sits below the red route line. The riders pass to the north. The route gives no evidence of a mine visit.'],
  [762,'yerington','Town name correction',57,22,'graphic','The on-screen correction identifies Yerington as the overnight stop.','Yerington'],
  [768,'yerington','Motel courtyard',36,41,'probable','A two-storey motel and street sign across the car park are consistent with Yerington Inn.','Yerington'],
  [782,'yerington','Leaving Yerington',16.7,15.5,'graphic','The poster places the two small mowers southeast of Yerington. The dashed line continues toward Hawthorne.','Yerington'],
  [782,'hawthorne','Hawthorne bend',62.3,54,'graphic','The dot marks Hawthorne along the dashed route. A later cut shows the same line in red.','Mining towns'],
  [782,'luning','Route toward Luning',96,42.5,'graphic','The line runs east before turning south at Luning. The next map view confirms the name.','Mining towns'],
  [783,'carson','Carson City on the poster',14.4,16,'graphic','The Carson City label sits between the Reno star and Minden. This is the first departure yard.','Route poster'],
  [783,'minden','The Minden turn',22.4,27,'graphic','Minden appears south of Carson City. The earlier rental map shows the return trip in more detail.','Route poster'],
  [783,'mina','Mina on the way south',71.8,65,'graphic','The poster puts Mina south of Luning, before Tonopah. This establishes the order for Drive.','Route poster'],
  [783,'tonopah','Tonopah to the southeast',94.1,69,'graphic','The dot labelled Tonopah sits where the dotted route turns south again. The mining montage jumps ahead.','Route poster'],
  [888,'walker','Stone rim of the hot spring',52,58,'site','The low pool wall and reeds match the pool named on the paper map. The nearby tent site is unknown.','Spring'],
  [912,'steering','Green mower on the grade',36,60,'area','The mower is stopped on a sandy climb with the front end exposed. The paper map appears during the repair.','Steering repair'],
  [918,'steering','Tool under the front axle',62,50,'area','Ed works under the front of the mower at the yellow wheel. The narration explains that it cannot turn right.','Steering repair'],
  [930,'walker','Pool on the paper map',43,34,'graphic','The Walker River Hot Spring label appears at the bend of the East Walker River.','Spring'],
  [936,'steering','Winch at the front axle',55,80,'area','The green mower’s front end is supported after the steering impact. A map bend is the only clue to the repair site.','Steering repair'],
  [972,'steering','Drilling the axle',52,77,'area','A drill is held against an axle beside a front winch. This is a repair montage. Its individual shots may be from other stops.','Steering repair'],
  [996,'basin','Tents on the basin floor',31,51,'area','Two tents appear in front of a grey-brown ridge. Approaching Hawthorne is one possibility.'],
  [1006,'hawthorne','Hawthorne on the poster',10,18,'graphic','The red line passes Hawthorne on the left of the illustration. This does not establish a stop.','Mining towns'],
  [1006,'luning','The turn by Luning',34,9.5,'graphic','Luning appears where the red line turns south on the poster.','Mining towns'],
  [1008,'goldpoint','Gold Point main street',84,58,'town','The saloon is named aloud. Timber buildings and a flagpole flank the dirt road.','Mining towns'],
  [1017,'goldfield','Goldfield storefronts',95,31,'probable','The historic main street and storefronts fit Goldfield. The film cuts here before it reaches Tonopah.','Goldfield'],
  [1019,'gem','Gem Field on the aerial',45.8,47.3,'graphic','The Gem Field caption appears above a dot on the satellite view. Its place in the edit is separate from the ride south.','Mining towns'],
  [1021,'mina','Mina aerial',42.5,44,'graphic','The printed name identifies Mina in an aerial montage. It does not locate a camera on the ground.','Mining towns'],
  [1036,'ore','Rusting conveyor',48,60,'area','A conveyor runs down toward the pale tailings. The terrain suggests the Bonnie Claire mill district.','Mill'],
  [1038,'ore','Tailings and pale playa',54,42,'area','Look for pale deposits, tracks and the bright dry lake in both this view and the later sunset.','Mill'],
  [1038,'playa','Dry lake in the distance',28,15,'probable','The bright strip below the ridge lines up with Sarcobatus Flat in a southeast view. The overnight site is still an estimate.','Lakebed'],
  [1062,'goldfield','Roadside provisions',23,45,'probable','Clothing rails and an open front mark the shop. Its exact address is unconfirmed.','Goldfield'],
  [1074,'tonopah','Painted Tonopah lettering',41,45,'town','A faded sign gives the town and state. The building itself is not located.','Tonopah'],
  [1100,'cemetery','Old Tonopah Cemetery',60,56,'site','The caption points at the cemetery beside the motel. The preceding mine-fire story is historical background.','Tonopah'],
  [1116,'clown','Cabinet in the lobby',50,52,'site','The lobby display is packed with clown dolls. The exterior sign appears when the film cuts back to daylight.','Tonopah'],
  [1140,'clown','Clown Motel sign',29,22,'site','The motel name appears above its roadside frontage. The cemetery is next door.','Tonopah'],
  [1224,'ore','The mill at sunset',46,85,'area','The pale tailings, tracks and bright strip beyond them return just before the lakebed camp. The mine is unnamed.','Mill'],
  [1230,'playa','Two tents on a dry lake',40,60,'area','A broad low horizon and dry crust fit Sarcobatus Flat. Other nearby playas remain possible.','Lakebed'],
  [1234,'playa','Tracks on the lakebed',29,21,'area','Parallel tracks and the open horizon are visible behind the tent.','Lakebed'],
  [1242,'playa','Cracked playa surface',67,18,'area','The cracked surface under the stove confirms a dry lake, with no feature to identify its name.','Lakebed'],
  [1260,'sand','The soft shoulder',67,64,'area','Ed kicks up a cloud of sand just beyond the hard lakebed.'],
  [1272,'belt','Worn drive belt',27,58,'area','The underside of the mower shows the belt just before the last tow.'],
  [1308,'beatty','Tow into Beatty',54,33,'probable','A loaded mower passes palms approaching a fuel stop. The stone sign in the next shot identifies Eddie World.','Beatty'],
  [1314,'beatty','Eddie World tower',70,34,'site','The cupola, stone sign and Beatty caption identify the forecourt. Compare the palm and cupola on Michael’s return.','Beatty'],
  [1374,'return','Return to the pumps',68,22,'site','The same cupola rises above the blue fuel canopy two years later. The mowers now part ways in the edit.','Beatty'],
  [1386,'return','The diner across the lot',51,56,'site','The Denny’s sign appears on the ride out. This is the diner Michael remembers from the first trip.','Beatty'],
  [1422,'rice','First solo tent',33,58,'area','One orange tent after leaving Beatty. The isolated light reveals no exact pitch location.','Solo camp'],
  [1452,'rice','Morning map check',36,68,'area','Michael checks the folded map on the red hood. He says he is just outside Beatty, on a broad bench below two ridges.','Solo camp'],
  [1506,'dune','Big Dune sign',43,62,'site','The recreation area sign names Big Dune. The marker represents the dune, not the roadside sign.','Big Dune'],
  [1512,'dune','The dune face',79,59,'area','Parallel ripples cover the dune behind the stopped mower.','Big Dune'],
  [1524,'market','Amargosa storefront',77,77,'probable','A low veranda and flag stand south of the road. Martell Market fits the eastbound approach. The full name is not legible.','Market'],
  [1548,'market','Market lettering',83,30,'probable','The post carries the word MARKET. Stone cladding, timber posts and an American flag match the approach at 25:24.','Market'],
  [1560,'fuel','Fuel tank under the hood',57.3,58.5,'area','The hood is up while Michael checks the fuel system. The mower has only just left the market.','Fuel'],
  [1566,'fuel','Refuelling by the road',61,52,'area','The hood is still open as the mower restarts on a paved road. Michael explains he had run out of fuel.','Fuel'],
  [1584,'cow','Windmill beside the cow',42,21,'site','A tall windmill and the edge of the cow sculpture appear together on the Longstreet grounds.','Longstreet'],
  [1590,'cow','Longstreet cow',50,60,'site','The black and white cow faces the camera in front of the western ridge. Its mapped sculpture pin is distinct from the inn.','Longstreet'],
  [1590,'bolt','South pond at Longstreet',20,61,'probable','The water beyond the cow on the left fits the southern pond if the camera faces west. The lens angle is uncertain.','Longstreet'],
  [1596,'bolt','Carrier angle',26,45,'area','The carrier tilts as it did in the mud. The next shot establishes the location at the inn.','Rack'],
  [1608,'bolt','Illuminated hotel sign',19,28,'site','The lit Longstreet sign is behind the failed rack. The front entrance appears again the following morning.','Longstreet'],
  [1632,'bolt','Longstreet entrance',39,25,'site','Lettering above the entrance identifies the same hotel by daylight.','Longstreet'],
  [1650,'crystal','Road past Crystal',57,51,'area','A wide gravel road and storm cloud appear before Michael mentions passing Crystal. The town marker is a reference.','Crystal'],
  [1668,'rainbow','Rainbow after the rain',81,53,'area','Two arcs stand over the desert near the failed drive. The road continues toward the wind camp.','Pulley'],
  [1678,'pulley','Loose pulley face',52,85,'area','The separated disc is held above the rocky road. Repairs and the next camp take place together.','Pulley'],
  [1692,'pulley','Two pulley halves',51,25,'area','The two discs appear in close-up. The breakdown takes place after passing Crystal.','Pulley'],
  [1710,'pulley','Patching the pulley',44,87,'area','The two halves rest on the red hood for the attempt to glue them together. Michael camps while the patch cures.','Pulley'],
  [1722,'epoxy','Pitching beside the mower',46,77,'area','The orange tent lies half raised on a gravel bench. The next view shows the wind catching it.','Pulley'],
  [1728,'epoxy','Tent in the wind',39,54,'area','The lifted orange fly and the red mower stand together in scrub. The terrain is open to the west.','Pulley'],
  [1740,'epoxy','Morning spin test',53,63,'area','Michael checks the repair from under the mower before leaving this camp.','Pulley'],
  [1776,'spacer','The failed patch',45,45,'area','The two halves no longer stay together. Twelve minutes of riding separate this spot from camp.','Pulley'],
  [1788,'spacer','Box wrench as a spacer',58,57,'area','A spanner and a sketch of a ring appear beside the drive. This short-lived repair gets Michael back toward Crystal.','Pulley'],
  [1818,'lee','Liberty Off-Road',26,34,'town','The narration names the shop after a return to Crystal. The pin marks the town only.','Crystal'],
  [1836,'lee','Welding bench',47,55,'town','The workbench inside the timber shed is where the two halves are joined. The workshop address is unverified.','Crystal'],
  [1848,'lee','Spare drive belts',30,64,'town','Belts are laid out on the hood before departure. The narration names Liberty Off-Road in Crystal.','Crystal'],
  [1902,'pahrump','Three-storey hotel',62,29,'probable','The green sign and low entrance canopy fit the Holiday Inn Express in Pahrump.','Pahrump'],
  [1934,'rack','A snapped support',58,70,'area','Michael lifts one of the broken struts by the back wheel. Two of the three supports have failed since the last repair.','Rack'],
  [1962,'rack','Unloading the rack',38,53,'area','The load comes off the red mower on the open approach to the mountains.','Rack'],
  [1992,'rack','The carrier comes off',61,56,'area','The basket frame hangs by the rear wheel. Michael leaves most of his luggage to recover after the ride.','Rack'],
  [2004,'rack','Leaving the carrier',19,50,'area','The black carrier is left on the ground. The mower leaves without it.','Rack'],
  [2022,'chili','Cooking on the burner',43,72,'area','A pot sits on the red burner at the tent. Compare the added flame in the next shot.','Open desert'],
  [2028,'chili','Open desert camp',62,46,'area','A single tent is lit in the dark. The animated flame is an edit. The narration rules out a campfire.','Open desert'],
  [2076,'chili','Path across the basin',25,65,'area','A worn track leads out across a broad plain with snowy ridges in the distance.','Open desert'],
  [2082,'winch','The line to the mountains',61,57,'area','An aerial view shows the route bending between patches of scrub. The camera could be well above the mower.','Winch'],
  [2082,'second','Potosi Mountain on the skyline',22,9,'probable','The summit fits the left-hand crest when the drone looks east-southeast. Its height above the desert is unknown.','Potosi'],
  [2088,'winch','The rocky rut',23,60,'area','The red mower is stuck in a channel of loose rock before the shrub comes into view.','Winch'],
  [2094,'winch','The winch shrub',62,42,'area','The small shrub takes the strain of the cable. The plant and exact rut are unlocated.','Winch'],
  [2097,'winch','Clear of the channel',53,56,'area','The red mower is back over the loose rocks. The shrub and the winching sequence put this shot in the same stretch of trail.','Winch'],
  [2112,'pickup','The camouflaged pickup',87,43,'area','A pale truck with broad green stripes pulls up at a dirt junction below the pass.'],
  [2124,'second','The pass road',49,72,'area','A valley narrows between dark hills. The Potosi Pass name identifies the corridor, not the exact repair bend.','Potosi'],
  [2142,'second','The second pulley',58,44,'area','Another ring has come loose on the pass. Michael needs a second welding repair, well beyond Crystal.','Potosi'],
  [2154,'second','Tools out on the pass',34.5,27,'area','The socket wrench comes out after another pulley fails above the valley. This is a separate part from the Crystal repair.','Potosi'],
  [2166,'second','Help on the pass',37,52,'area','An SUV has stopped at dusk. Linus takes the loose pulley to weld it, then brings it back after dark.','Potosi'],
  [2184,'glow','The last night out',54,76,'area','The edited flame lights the shot. Michael says he could not use the wood. The sky beyond the trees glows in the next view.','Last camp'],
  [2190,'glow','The glow above the ridge',15,36,'area','Only skyglow shows behind a dark, wooded ridge. There is no direct view of the Strip from this camp.','Last camp'],
  [2196,'glow','Breakfast among trees',35,83,'area','Morning light, scattered trees and a stove at the last camp. The precise pitch is unknown.','Last camp'],
  [2214,'glow','Leaving the clearing',36,28,'area','A dirt road is visible through the trees beyond the steering wheel as Michael leaves the pass.','Last camp'],
  [2244,'highway','The divided highway',61,53,'probable','A shoulder and concrete wall fit the approach along SR 160. The connection from Potosi Canyon is inferred.','Highway'],
  [2250,'highway','Dirt beside the road',51,65,'probable','Parallel tracks on the dirt verge lead east beside the traffic lanes.','Highway'],
  [2268,'overlook','Red rock overlook',78,55,'area','He stands on the red mower between rocky ridges. The marker represents a valley view, not a verified vantage point.','Overlook'],
  [2286,'overlook','Security escort',62,69,'area','A white SUV leads the mower along a paved street. The film does not locate the neighbourhood or its security gate.','Overlook'],
  [2298,'overlook','The distant city',59,85,'area','The city is just visible beyond the valley floor as Michael declares the ride complete. The exact viewpoint remains unknown.','Overlook'],
  [2304,'vegas','The Welcome sign',28,22,'site','The lettering and frame identify the Las Vegas sign. The cut returns to it at the end of the montage.','Sign'],
  [2310,'sphere','Sphere',43,34,'site','The round LED facade dominates the background. This pin marks the structure, not the strip of grass.','Strip'],
  [2317,'luxor','Luxor pyramid',38,36,'site','A pyramid of dark glass rises behind the palms. The pyramid footprint anchors this shot.','Strip'],
  [2322,'rio','Rio sign',22,34,'site','The tilted red and blue letters and striped hotel tower identify the Rio property west of the Strip.','Strip'],
  [2328,'vegas','The final pass',22,20,'site','The rider passes the same fence, sign supports and lettering as at 38:24.','Sign'],
  [2400,'luxor','Luxor in the epilogue',44,29,'site','The pyramid appears again during the garage story. This is a cut back to Las Vegas. The garage location is unknown.','Strip'],
]

// Some frames include a distant subject away from the route marker.
// Give these subjects their own public map position. In particular the
// riders pass north of the Ludwig label and never visit the summit.
const subjects: Record<string, [XY, Source]> = {
  '755-ludwig': [
    [-119.27432, 38.95547],
    ['Ludwig Mine', 'n369153403'],
  ],
  '1038-playa': [
    [-117.0878, 37.2081],
    ['Sarcobatus Flat', 'w99263722'],
  ],
  '1386-return': [
    [-116.75281, 36.91484],
    ['Denny’s in Beatty', 'n2763364656'],
  ],
  '1590-bolt': [
    [-116.42431, 36.41068],
    ['Southern pond', 'w329971017'],
  ],
  '2082-second': [
    [-115.50112, 35.96581],
    ['Potosi Mountain', 'n301946299'],
  ],
}
export const references = observations.map(([time, id, title, x, y, kind, note, group]) => {
  const slug = time + '-' + id
  const stop = stops[indexOf(id)]
  const subject = subjects[slug]
  const map = placeSource(id, subject?.[1])
  const place = subject ? map.label : stop.name
  const point = subject?.[0] ?? stop.point
  return { key: 'ref-' + slug, time, id, title, x, y, kind, note, group, stop, place, point, map }
})

export const frameTimes = [...new Set(references.map((ref) => ref.time))]
export function closestTime(time: number, times: readonly number[] = frameTimes) {
  const t = clamp(time, 0, FILM_DURATION)
  return times.reduce((a, b) => (Math.abs(b - t) < Math.abs(t - a) ? b : a), times[0] ?? t)
}

export const matchLabel = (time: number, stop?: string) => {
  const list = stop ? references.filter((ref) => ref.id === stop) : references
  const t = closestTime(
    time,
    list.map((ref) => ref.time),
  )
  return list.find((ref) => ref.time === t)
}

/** During a montage the subject can be far from the route. An exact
 * frame wins over the next stop, including a selected secondary pin.
 * Explicit stop selections always open the nearest shot at that stop. */
export function routeShot(time: number, stop: StopId, selected: boolean, key = '') {
  if (!selected) {
    const same = references.filter((s) => Math.abs(s.time - time) < 0.0005)
    if (same.length) return same.find((s) => s.key === key) ?? same.find((s) => s.id === stop) ?? same[0]
  }
  return matchLabel(time, stop)
}
