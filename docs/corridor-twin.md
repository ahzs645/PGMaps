# Corridor twin

[The corridor twin](/dev/corridor) watches B.C. power lines and pipelines through events that happened. Each place is a replay: a clock stops at a stated hour, everything before it is the public record, and everything after it is simulated from that hour with the weather forecast of that day. Never use it to dispatch a crew, order an evacuation or judge a pipe, slope or clearance.

The four line studies are places in the twin. Their first screens still open at `?view=prince-george`, `mcbride`, `lidar` and `fire`. Choose **Transmission lines** in **Explore BC maps** for the Prince George line, then change studies in the site list. See [their notes](corridor-data.md).

The folded map in the sidebar opens **Explore BC maps**. On phones, choose **More**. The menu opens [Live city](corridor-live-city.md), the [BC maps, site screening and tabletop models](corridor-views.md). These pages have independent clocks and sources. A current reading in Prince George has no effect on a replay or simulated outlook.

## The replays

| Place                  | Now                         | What is on record                                                                                                                                                                                                          |
| ---------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adams Lake             | 15 August 2023, 15:00 PDT   | The Bush Creek East fire (K21633), about 2 km from the 500 kV lines 5L071 and 5L072. The first satellite hotspot inside 1.5 km came 12 hours later.                                                                        |
| Coldwater River        | 14 November 2021, 12:00 PST | The flood that passed the gauge's record of 166 m³/s. The CER later listed both pipes as exposed here: Trans Mountain (INC2021-174) and Westcoast (INC2021-179). A dig 10 m from the Westcoast line is report DPR2021-243. |
| Shelley                | 9 October 2018, 18:00 PDT   | 36 minutes after the 36-inch gas line ruptured (INC2018-142, TSB P18H0088).                                                                                                                                                |
| Shelley, 2024          | 15 August 2024, 13:00 PDT   | A dig 25 m from the same right-of-way, found from the air (DPR2024-233).                                                                                                                                                   |
| Beaverley line         | 15 August 2024, 13:00 PDT   | 25 mapped towers. Two laser scans, 2019 and 2024, measured the first five and the wires and trees of the first four spans. Four more conditions are drills.                                                                |
| McBride line           | 14 August 2025, 06:00 PDT   | The public route and that day's weather. Its four hazards and its towers are made up.                                                                                                                                      |
| LiDAR spans, 2021      | 29 July 2021, 12:00 PDT     | Five poles and three wires found in one LidarBC tile near McBride.                                                                                                                                                         |
| Teare Creek fire, 2023 | 5 May 2023, 15:00 PDT       | Fire G30210 above McBride: five satellite passes, and the final edge of 1,006.4 ha that comes down to the line.                                                                                                            |

We found no source saying that either 2023 fire damaged a transmission line, so the page does not say one did.

Every kilometre on the page is counted along the line as drawn here, from its first point, and `kilometres.test.ts` holds the two together. The TSB calls the place of the Shelley rupture kilometre post 29.838. That is the operator's own count, which starts beyond this map; here it is km 15.4.

McBride has no hourly weather station. Those three places use Blue River, about 140 km south, and the page names it.

Reports of digging give positions to 0.01°, about a kilometre. The marker, the satellite pair and the work plan show a place near the report and say so.

## What is simulated

The label beside a reading says which kind it is: **Measured**, **Derived** from measurements by a formula, **Reported**, or **Simulated**.

- **Forecast.** After "now" the page runs on the weather forecast that was really out by then, for every place. The best estimate is NOAA's GFS. The spread is GEFS, NOAA's ensemble. The run is picked with a margin (5 h after its start for GFS, 7 h for GEFS), and the time stamps of the archive show that every file used was there before "now". The weather page names the run and its age. What was recorded later is shown only where the reader ticks "What happened", as a dashed line with a sentence on how far off the forecast was. The switch is shared by the weather page, the risk page and a condition's panel.
- **Forecast cells.** Values are those of the model's nearest grid point, on a grid of 0.25°, about 28 km from north to south (1°, or 111 km, for 2018). It smooths valleys away: the nearest point to Hope Airport stands at 1,056 m and the airport at 39 m. The forecast there was 7 °C too cold over the next two days, and had 19 km/h as its strongest wind where 44 was recorded. Nothing is corrected for that. The weather page gives the distance and both heights for each station.
- **Fire.** The Canadian fire behaviour equations for open dry forest (C-7), run on the forecast for Kamloops, grow the detections of the last 36 hours. Flat ground and no suppression are assumed. The model crosses 1.5 km in about 2 hours and the first detection there came after 12.
- **River.** One tank that rain fills and the river drains, behind ground that must first get wet. It is set on 13 storms from October 2014 to October 2021 with 50 mm or more in 24 h at Hope Airport, October to January, held to the gauge's daily means. Sixteen more storms are left out because the gauge was under ice or read for part of a day. The rule was written in `storms.py` and committed before it was run, by an author who knew how the flood ended. Two settings are fitted, how much reaches the river and how wet the ground must be; how fast it drains and what soaks away are set by hand. Wet ground was kept because it cut the error on storms left out by 11%, just over the tenth the rule asks for.
- **How far off the river is.** Left out one at a time, a storm's highest day came out at 0.9 times the gauge's in the middle case, and from 0.16 to 1.9 times. Four in 13 were within 1.5 times and 10 in 13 within 2 times, so the river and both banks have the lowest confidence the rule gives, 1 of 4. It tends to be too high for small storms and too low for big ones: 0.16 times for the biggest, in November 2017. On this replay the best estimate is 30 m³/s now and peaks at 85 in 27 h. The gauge went on to average 260 on 15 November, where the outlook has 74. The rain was forecast well (182 mm in two days at Hope, 199 fell), so most of that miss is the river model's. An earlier version was set on 14 November, a day that ended 12 h after "now", and passed the record of 166 m³/s in 3 h. That was hindsight.
- **Bank.** The bank goes once flow passes a typical yearly peak, 67.4 m³/s, the middle one of the 53 years on record by then. The rate is set so that the flood the gauge went on to record takes the 21 m lost at Trans Mountain km 26, so that spot cannot test it, and the rate is the one setting that knows what came after "now". The outlook runs it on the river model's flow, so the best estimate loses under 1 m and reaches the limit at neither pipe. Of the 31 runs, 2 reach it at km 26 (none within 24 h) and 7 at km 32 (3 within 24 h). Both were exposed.
- **Slope.** An infinite slope with assumed soil: 2 m deep, 12 kPa of cohesion, 32° of friction. Read it as a ranking of places. The ground page uses wider cells than the condition, so it reads gentler. The map outlines the slope in question whatever its level: from the pipe, up and down for as long as the ground falls 7 m in every 40 m. How far it runs along the pipe, 110 m each way, is assumed.
- **Likelihood.** The share of the ensemble's runs that pass the threshold within the outlook: 31 runs, or 21 for 2018. Each is used once, with the rate of the fire, the bank or the soil also varied by up to 45%, by hand. For the river and the banks each run also divides the river model's gain by one of its measured errors on earlier storms, at even steps through the 13, so that spread is measured and not a guess. The draws are fixed, so the number is the same on every visit. The ensemble started 12 hours or so before the best estimate at most places, so that line can lie outside the shaded band. The drills read no weather: each has 24 runs with only its rate varied.
- **Spread contours.** "By likelihood" draws the ground that 9 in 10, half and 1 in 10 of the same runs reach by the hour shown. It is a count of runs, not a calibrated probability.
- **Drills.** Hazards made up for practice carry a **Drill** tag on the map, in lists, in the risk list and on missions.
- **What-ifs.** Rain, flood, ground movement, wind, a quake and four kinds of work have fixed effects, listed on each button. Only the ones that change something at the place are offered: `whatIf.ts` says which conditions each one moves, and a test holds it to the models. Wind is 1.8 times the record for 8 hours. It blows a fire at the line and pushes branches at a wire, so it is left out where only buried pipes are watched.
- **When it starts.** A reading stays exactly as it was until an added event starts. Work counts from the hour it is finished: "Simulate it" on a plan uses the plan's start and hours, and draws them under the timeline. Trimming takes 7 h.
- **A slope that would slide.** When the factor of safety goes under 1 after now, the page marks it as an event: "Would slide at 13:00" on the reading, the chart, the map and the list of changes. The mark stays for the rest of that run. The model has no slide in it: it reads on as if the ground had held, so its later numbers can be over 1 again, and the page says that does not undo it. `failure.ts` holds the rule.
- **People and missions.** Crews, aircraft, costs, telemetry, requests and replies are made up. Nothing is sent. Missions run at 30 times real speed. They, requests and decisions last until the tab is closed; "Start over" on the missions page asks first. It clears them at every place, with crossing finds, what-if branches and saved simulations, but not the shift log. The way to a site is drawn straight, not along the roads.
- **Driver weights** and consequence scores are judgements.
- **Ask** matches words and a small statement language to the readings. It uses no language model and shows the statement it ran.

## Choose a place, a stretch or a whole line

A line's panel has one control for how much of it is chosen, and a ruler of the line under it. The ruler shows what threatens the line and where it crosses rivers and other lines. Drag an end to take a stretch, or back to both ends for the whole line. A stretch starts as the 5 km that hold the place, or as all that a wider threat covers. On the map, Shift and a click on the same line lets the choice out to there, or takes it in.

The panel of a stretch lists what threatens it, its length, towers or steepest ground, crossings and incident reports. The address keeps it as `stretch=line:from-to` in kilometres. `lines.ts` holds the sums.

## What to deal with first

The risk page lists every condition by the hour it reaches high risk, on one axis counted from each replay's own now, so places from different years can share it. Conditions already high come first, the gravest on top. Drills have a group of their own, and what never gets there is folded away.

- **The strip** shows the level over three days by thickness as well as colour. The faint red is where at least 1 run in 10 is high. A report has no outlook, so it is dotted.
- **Within 24 h** counts the runs, "29 of 31", and says so where there are none to count.
- **Start work** is the hour of high risk less the hours the planned work takes. Both the hours and the drafted start are planning figures set by hand in `WorkPlan.tsx`.
- **What happened** marks the first reading on record past the limit, for the few that have one. It may have got there earlier: nobody looked between two satellite passes or two daily means.
- **Matrix** puts the same conditions in likelihood and consequence bands. There is no total score: adding up places from different years, or four effects of one storm, means nothing.

`risk.ts` holds the order, the groups and the words. A condition somebody is on the way to counts as in hand.

## How often a limit was passed

A condition's panel and its row on the risk page say how often its limit was passed in the years on record, before the replay's own day. **Year by year** opens a chart, the gaps, and a list of the times. What came from the replay's day on is faded and listed apart, and is not in the counts. The readings and their sums are in `record.json`, and nothing in it comes from the page's models.

| Limit                       | Record                                                                                                                 | How it differs from the page's own reading                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| River, 166 and 67.4 m³/s    | Average flow of each day at 08LG048, September 1965 to 2024. The highest moment of a year is kept apart, for 55 years. | A day's average is never above its highest moment, so it counts too few.                                                |
| Rain, 100 and 50 mm in 24 h | Day totals at Hope's airport since June 1934, from four stations in turn. The hourly record starts in December 2012.   | A storm that runs past the day's end is split, so it counts too few. The hourly record adds two before the 2021 replay. |
| Wind, 40 and 25 km/h        | Hourly at Kamloops (April 2006) and Blue River (October 1993)                                                          | None: both are read once an hour.                                                                                       |
| Dry fuel, 5% and 9%         | The page's formula on each hour's temperature and humidity at Kamloops, Blue River and Prince George (November 2009)   | None. It is derived, not measured.                                                                                      |

- 166 m³/s is a moment, on 29 November 1995. That whole day averaged 104. The only day on record to average over 166 is 15 November 2021, at 260.
- 67.4 m³/s is the median of the yearly highest moments, so about half of all years pass it. Before the replay, day averages passed it 16 times.
- River days belong to one spell until the river has been under the limit for a week. For weather, days in a row are one spell.
- An hourly day counts as read with 20 of its 24 hours. A year is full with nine days in ten. Years with less are marked, and never counted as quiet. "In 79 of 84 full years" leaves them out.
- A limit passed in at least half of the full years is told in days a year: Kamloops wind passes 40 km/h on about 14.
- Bank erosion shows the river's record at 67.4 m³/s, the flow at which its model starts. Nobody has kept a record of the bank.
- Fire distance, slope safety, digging and trees at the wire say "No record to compare" and why. The 2018 rupture and the drills show nothing.
- What followed comes from two lists: the province's floods and landslides to 2006, read by hand (page numbers are in `record.py`), and pipeline incidents with a natural cause reported to the CER between Hope and Merritt within 30 days, which start in 2008. That list gives the day of the report, not the storm behind it. All others say "not known".

## On a phone

Up to 860 px wide, or on a phone's side, the rail becomes five tabs: Map, Risk, Missions, Weather and More, which holds the rest. Details open in a sheet over the map; pull its handle up to fill the screen or down to put it away. Pages about an hour keep a one-row timeline under the sheet. On its side the sheet stands beside the map instead. `phone` in `model.ts` and the last blocks of `twin.css` ask the same width, so change them together. While simulating, the timeline folds to one row and the what-if card scrolls above it. On its side, the card has the left half of the screen and the map or the details the right half.

## Plan a drone flight

A drone mission starts from an area, a start point and what to collect. The page works out the rest: how far apart the passes go, the route, where the battery is changed, the time, the pictures and the size of the data. Drag a corner or the start and it is all worked out again.

| Collect                | Sensor assumed                          | Height | Passes                                  |
| ---------------------- | --------------------------------------- | ------ | --------------------------------------- |
| Photos                 | 20-megapixel camera, 1-inch sensor      | 100 m  | 70% overlap beside, 80% ahead           |
| Laser scan             | 70° scanner, 240,000 pulses a second    | 80 m   | 50% overlap                             |
| Heat pictures          | 640 by 512, 9 mm lens                   | 90 m   | 50% beside, 70% ahead                   |
| Close look at the line | The photo camera, tilted                | 60 m   | Up one side of the line, down the other |
| Gas sweep              | Laser methane sensor, on gas pipes only | 40 m   | Every 15 m                              |

These figures and the speeds are set by hand in `survey.ts`. A battery is counted as 22 minutes of its 30, so the drone lands with about a quarter left. Corners, climbs and descents take time, and a low photo flight slows to what the camera can keep up with. The start is put at least 50 m from a power line. The page warns when the route crosses a power line too low, goes over 122 m, or gets more than 1 km from the start. It makes no airspace, landowner or wildlife check. A finished flight has no pictures, because nothing flew.

## Before a mission goes

Every mission is held against the hazards of its place at the hours it is out, not only now. What stops it is marked "Held" and is never the suggested kind. It can go only when somebody is named as having cleared it, with a reason; both stay on the mission and in the shift log. A name counts for the start it was given for, within an hour. Moving the mission further, or starting it early by hand, asks again.

| Hazard                | Who                             | Stops                                    | Warns                       |
| --------------------- | ------------------------------- | ---------------------------------------- | --------------------------- |
| Wildfire, by air      | Drones under 3,000 feet (914 m) | Within 9.3 km (5 nautical miles)         |                             |
| Wildfire, on foot     | Crews                           | Within 1.5 km of its edge                | Within 5 km                 |
| Gas cordon, Shelley   | Crews, and drones under 1,000 m | Within 2 km of the break                 |                             |
| Slope or eroding bank | Crews within 250 m or 200 m     | While the reading is past the high limit | While it is past the medium |
| River level           | Crews within 200 m              |                                          | Past the medium limit       |

The drone rule is Canadian Aviation Regulations 601.15, with 601.17 for who may fly: those asked for or allowed by the fire service in charge. Transport Canada gives the same distance for drones. The text of the regulation was seen only as quoted in search results, because the justice site turned our reader away; Transport Canada's page was read directly. The distances on foot are set by hand. The cordon is the page's own draft from the TSB report, and it is held for the whole replay because no hour is given for lifting it. Where a model is little trusted (1 of 4: the river and both banks) and 50 mm or more of rain is forecast in 24 h while a crew is out, the check warns on the rain itself and says how far off the river model has been. It does so even where the outlook stays low. It is a warning, not a stop. A stop still needs the outlook to pass its limit, so with a river model that is too low it can come too late.

A hazard made up for a drill stops only the mission that answers it, and warns the others. Satellites are never held.

A mission that has not left can be changed on the missions page: its start, crew, lead, objective and notes. A drone's area cannot; cancel it and plan another. A cancel needs a reason, and the case then counts as open again.

## What changed

When the clock jumps, a list says what is different between the hour you left and the hour you are at. A jump is 2 hours or more, or less if a condition changed its level. The list opens beside the timeline on a computer, and from a button such as "5 changes" on a phone. A row opens that condition.

- **What is listed:** a condition that came to another level or passed through one, with both readings, the limit and the hour it crossed; a reading that moved a good part of its limit; missions that set off or came back; new fire detections. A slope that would slide comes first, then the gravest. Drills come last.
- **What is not:** small moves, anything while the clock is playing, and missions that were stopped. A play is compared as one jump when it ends.

`changes.ts` holds the rules and the words.

## Compare two what-ifs

What-if keeps two branches, A and B. **Compare** draws the chosen condition in the outlook, A and B with its limit, says which branch is better and by how much, and lists what each one holds. The table under it has every condition at the place: the first hour of high risk, the hours gained or lost, and how many of the runs pass the limit before the outlook ends.

"Better" is about that one condition, and goes by the first of these that differs: whether the slope slides, the first hour of high risk, the hours at high risk, the runs past the limit, the worst reading. It leaves out what the work costs. A branch that changes nothing says so.

The buttons come in two groups: what acts on the chosen condition, and what acts only on the rest of the place. When something added has not started to show, the panel says when it will and offers to go to the hour it is greatest.

`compare.ts` holds the sums and the sentences.

## When crews can work

Each job has example limits for wind and rain and needs daylight (`windows.ts`). The strip shows the next 48 hours of the forecast against them. A crew or drone sent in a shut hour gets a warning, and so does one sent to stand at a slope, a bank or a fire that is not at low risk by then. An hour with no reading is shut, not guessed. The forecast is read as hourly means: gusts are given on the weather page and are not part of the limits, and there is no lightning.

A visit that only drives there and talks, such as stopping a dig, has its own wider limits: 80 km/h of wind, 20 mm of rain an hour, by day or night. A mission opened from a work plan takes the plan's work, crew, start and hours, and is held to the limits of that work.

## Shift log

The log page writes down decisions, requests, missions, changes to a planned mission, cancels with their reason, who cleared a held one, replies, notes and what was found on site, with the time on the wall. A reading in it carries its own time in the replay. "Make the sheet" turns it into a PDF through `document-kit`, on dark or white pages. A sheet that no longer matches the log has to be updated before it prints or downloads. The log is kept in the tab, and starting over does not clear it.

## Land and digs

`data/land.json` holds the three digging reports in full and the registered parcels within reach of each. A report's position is good to about 1 km, so the page lists every lot the work could be on and never names one. It also says how much of that pipe has no lot on the map. Lengths inside a right-of-way plan count overlapping parts once. Owner names are not in the public parcel map. The notice to stop work takes the right-of-way plan number from it and leaves the registration number and holder to be confirmed on the title. The land list for legal is a separate file, so it cannot go out with the letter.

## Trees tall enough to reach a wire

The Canopy tab of Vegetation, and the panel of a scanned tower, count the trees that are at least as tall as their distance to a wire. They come from the laser scans of the first four spans of the Beaverley line (July 2024) and the four spans of LiDAR spans, 2021. Both sides are read out to 80 m, well past the cleared strip and further than the tallest tree there.

A tree is put in one of three groups by its height and the straight distance from its foot to the nearest wire, sideways and up together:

- Could reach the wire: the height is at least the distance.
- Would stop within 6 m: it falls short by 6 m or less. 6 m is the page's own example limit, not a rule from a utility.
- Neither.

The sum treats the tree as a stiff stick that falls whole, from its foot, straight at the wire. Ground height is read under each tree, so a tree above the line counts for more than one below it. Lean, wind direction, a stem that snaps part way up, growth since the scan and the swing of the wire are left out. The scan does not show which trees are sick. "Tall enough to reach" is not a forecast that a tree will fall.

What the scans show:

| Place                           | Could reach      | Within 6 m              | Outside the cleared strip |
| ------------------------------- | ---------------- | ----------------------- | ------------------------- |
| Beaverley, spans 1 to 4         | 0                | 0                       | none to count             |
| LiDAR spans, 2021, spans 1 to 4 | 22 (14, 2, 1, 5) | 54 more (23, 18, 10, 3) | 21 of the 22              |

- Treetops are the highest points of a smoothed 0.5 m surface, 5 m or taller. Crowns that touch can read as one tree or two. With a narrower or wider search the 22 becomes 30 or 17. The tree with most to spare stays the same, at 7.1 m.
- Nine trees were checked by hand against the raw points. Heights agreed within 0.5 m and every tree stayed in its group.
- The strip's edge is where trees begin, read every 10 m along each side. The page gives the middle reading. South-west of the 2021 spans it includes a road.
- Trees past the first and last support are not counted.
- At the 2021 spans a thinner wire hangs about 3 m under the three that were fitted. It is not in the sum, so more trees could reach that one.
- A place or span with no scan says so. It does not borrow another place's trees.

On the map the trees stand at their scanned place and height, red where they could reach and orange where they would stop within 6 m. A ring shows how far out the tip of a red one would come down. The layer is on where the panel is about these trees, and can be turned on or off under Layers.

## Where two pipelines meet

The two Coldwater pipelines cross four times and run under 60 m apart on two more stretches. Under 60 m, the 30 m strips beside them where digging needs consent overlap, so one event can reach both. OpenStreetMap marks both pipes as underground on the same level, and no public record gives their depths, so the page shows both orders. What a crew finds can be entered: it is saved in the tab, logged, and drawn on the map.

## People near a rupture

Open a place or a stretch of a gas line, or the Shelley rupture, and the panel says how far a break could reach and who is inside. The ground is shaded on the map, a strip shows the mapped buildings in reach by kilometre, and the line below it opens the kilometre with the most.

The distance is the US potential impact radius for natural gas, r = 0.69 x sqrt(p x d²) in feet, psi and inches (49 CFR 192.903). It is a US rule for deciding where to inspect. It is not an evacuation distance, and no Canadian rule using it was found: the CER Filing Manual asks for an "area of potential impact" and gives no formula. The text of CSA Z662 was not read.

| Line                 | Diameter | Approved for | Radius | Source                          |
| -------------------- | -------- | ------------ | ------ | ------------------------------- |
| Westcoast, Shelley   | 914.4 mm | 6,453 kPa    | 232 m  | TSB P18H0088                    |
| Westcoast, Coldwater | 762.0 mm | 6,453 kPa    | 193 m  | TSB P00H0037, stations 8A to 8B |

Trans Mountain carries crude oil, so the rule does not apply and the panel says so.

Buildings are those on OpenStreetMap, sheds included, and some are missing. People are an estimate from the 2021 census, given as a range between two ways of spreading each census block: evenly over its ground, and over its mapped buildings at no more than an average household each. The two can differ several times over. Held against the Shelley record, the estimate gives 0 to 60 people within 2 km and 150 to 200 within 3 km. The report says about 125 people within 2 km were moved out, and puts 22 of their homes about 2.5 km away.

Only counts by distance along a line are stored. No building's place, address or household is written or listed, and the strip is left out on a line with fewer than three buildings in reach.

## The 3D models

| Model                                                             | Where it stands                             | Its size                                                   |
| ----------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------- |
| Towers of 5L071, 5L072, 1L209, 5L81, 5L82, 5L1, 5L2 and 5L7       | Mapped in OpenStreetMap                     | Assumed from the voltage: 40 m at 500 kV, 22 m at 138 kV   |
| Towers at Beaverley                                               | Mapped                                      | The first five measured, the rest 31 m                     |
| Poles in the 2021 scan                                            | Measured                                    | Measured                                                   |
| Towers of the McBride line                                        | Made up, 350 m apart                        | Made up                                                    |
| Buildings, tanks and stacks at the pulp mill and the pump station | Mapped outlines                             | Assumed heights by kind                                    |
| Pipes                                                             | Mapped route                                | Drawn above the ground on stands. The real ones are buried |
| Drone, pickup and excavator                                       | The mission's position, or the reported dig | Drawn large enough to see                                  |

From far away the models are drawn up to 20 times life size, with only as many towers as fit. They reach life size as you zoom in. Towers double in number as they fit: a new one grows in on the wire that already hangs there, so the line never jumps or breaks. Where lines share a right-of-way, only one keeps its towers in the far view. A stretch turns amber or red with the condition that threatens it. `exposure.ts` works out that stretch once, and the map, the models and the panels all use it. For a fire, red is within the high-risk distance now and amber is ground the outlook reaches inside a day.

Click any tower or wire to inspect it: step along the line, look along it or from the side, fly it, circle it, or open its parts and export them as GLB. Measured spans also show their profile, and at Beaverley the scanned treetops and the measured gaps.

Click a pipe to follow it kilometre by kilometre: what threatens it there, how far the river is, and what it crosses. Crossings with another pipe, a power line or a river are marked. One pipe steps over the other and a pipe dips at a river; which one is really on top is not on record.

## A case

Every condition opens with the same card: where the case stands, three numbers, what made the case, and the drafted actions. The card is `CaseCard.tsx` and the drafts are in `actions.ts`. A hazard that nears several lines is one tag on the map with a row for each line.

For a fire the map shows the wind, the way the front runs and labels of when it gets there. Click a label to move the clock to that hour.

## Links

The address holds the place and the page: `site`, `asset`, `condition`, `tower` (a line and a support counted from 0, as in `tower=beaverley:1`), `pipe` (a line and a kilometre), `mission`, `row`, `by` and `show` on the risk page, `page` (`risk`, `missions`, `weather`, `ask`, `log`, `ground`, `vegetation`, `session`) and `mode=simulate`. Examples: [the fire](/dev/corridor?condition=fire-5l072), [a session about the dig](/dev/corridor?condition=digging-dpr2021-243&page=session), [the risk page](/dev/corridor?page=risk).

## Rebuild the data

```sh
python -m venv "$work/venv" && "$work/venv/bin/pip" install -r scripts/corridor/requirements-twin.txt
"$work/venv/bin/python" scripts/corridor/twin.py fetch "$work/cache"
"$work/venv/bin/python" scripts/corridor/twin.py build "$work/cache"
"$work/venv/bin/python" scripts/corridor/twin.py images "$work/cache"
"$work/venv/bin/pip" install -r scripts/corridor/requirements.txt
"$work/venv/bin/python" scripts/corridor/tall_trees.py fetch "$work/cache"
"$work/venv/bin/python" scripts/corridor/tall_trees.py build "$work/cache"
"$work/venv/bin/python" scripts/corridor/people.py fetch "$work/cache"
"$work/venv/bin/python" scripts/corridor/people.py build "$work/cache"
python scripts/corridor/record.py fetch "$work/record"
python scripts/corridor/record.py build "$work/record"
python scripts/corridor/storms.py "$work/record"
"$work/venv/bin/python" scripts/corridor/forecast.py fetch "$work/forecast"
"$work/venv/bin/python" scripts/corridor/forecast.py build "$work/forecast"
"$work/venv/bin/python" scripts/corridor/forecast.py check "$work/forecast"
```

The script writes the JSON and the satellite pairs in `src/pages/dev-corridor/twin/data`. [The tests](../src/pages/dev-corridor/twin/twin.test.ts) hold the models to the record, so run them after a rebuild. Run `people.py build` after `twin.py build`: it measures along the lines written there. `record.py` repeats the page's limits, and a test fails when the two differ. Files already downloaded are not fetched again, so use a new folder for newer readings. The two laser scans for `tall_trees.py` are about 730 MB and its build takes about three minutes and 1.3 GB of memory. It checks the stored wires against the raw points first. `forecast.py fetch` reads about 2 GB in byte ranges, keeps a few MB and goes on where it stopped; its build fails if a run was not out before "now". `storms.py` holds the rule for setting the river model, and `river.test.ts` sets it again with the page's own code.

## Where things are

- `twin/sites.ts` builds the replays, `twin/models.ts` holds the small models and `twin/store.tsx` the page's state.
- `twin/build.ts` has the parts every replay shares, `twin/robson.ts` the three McBride places, `twin/scenario.ts` the made-up hazards and `twin/supports.ts` the towers.
- `twin/powerLayers.ts`, `pipeLayers.ts` and `vehicles.ts` draw the lines, pipes and machines, `modelLayers.ts` puts them together and `TwinModels.tsx` redraws them as the map moves. The shapes come from [the toolkit](../packages/geo-toolkit/API.md#solid-models).
- `twin/TwinMap.tsx` and `GroundLayers.tsx` draw the map. The other files are one page or panel each.
- `twin/hazardGate.ts` has the hazard rules and distances, `missionForm.ts` the crews and log words, `MissionPlanned.tsx` and `MissionEdit.tsx` what can be done with a planned mission, and `PlannedWork.tsx` the hours under the timeline.
- `twin/tallTrees.ts` has the sums for trees tall enough to reach a wire, `TallTrees.tsx` the panel and its picture, `TallTreeMarks.tsx` and `tallTreeLayers.ts` the map.
- `twin/forecast.ts` joins the forecast to a station's record and has the words for its run, its cell and how far off it was; `ForecastPanel.tsx` shows them. A station holds the record up to now and the forecast after it, so every model reads the forecast. `station.record` is what happened: only the dashed lines read it. `forecast.test.ts` changes the record after "now" and checks that no outlook moves but the bank's, whose rate is set on the flood.
- `twin/river.ts` has the storms' fit and the words for how far off it was. `gainsOf` in `models.ts` spreads it over the runs.
- `twin/record.ts` counts how often a limit was passed; `RecordSection.tsx` and `RecordChart.tsx` show it.
- `twin/people.ts` has the radius, the counts and the shaded ground; `PeopleSection.tsx` is the panel part and `PeopleRings.tsx` the map part.
- [Watching an asset](../packages/geo-toolkit/API.md#watching-an-asset) in the toolkit has the parts another page can use: the thresholds, fire growth, mission clock, statements, charts, timeline and moving map drawings.

To add a place, extract its records in `twin.py`, add a `TwinSite` in `sites.ts` with its sources, give its "now" and stations to `PLACES` in `forecast.py`, and test its outlook against what happened next.

## Sources

Hotspots: Canadian Wildland Fire Information System. Weather and river flow: Environment and Climate Change Canada. Floods to 2006: D. Septer, Flooding and Landslide Events, Southern British Columbia, 1808-2006 (Province of British Columbia), restated in our words. Rupture distance: 49 CFR 192.903 (US). Pressures: TSB reports P18H0088 and P00H0037. People: Statistics Canada, 2021 census. Forecasts: NOAA Global Forecast System (public domain). Ensemble: NOAA Global Ensemble Forecast System, 00 UTC runs, from dynamical.org's copy (CC BY 4.0); for October 2018, NOAA's own archive, the unvaried run and its 20 varied ones, at 18 UTC. Incidents and digging reports: Canada Energy Regulator. Fire perimeter, transmission lines and river: Province of British Columbia (Open Government Licence – British Columbia). Land parcels: ParcelMap BC, Province of British Columbia (Open Government Licence – British Columbia). Pipelines, towers and buildings: © OpenStreetMap contributors, ODbL. Laser scans: LidarBC, tiles `bc_093g076_4_4_3` (2024) and `bc_093h039_2_3_3` (2021) for the trees. Satellite pairs contain modified Copernicus Sentinel data. Terrain tiles: Mapzen on AWS. The help button on the page links to each one.
