# Corridor twin

[The corridor twin](/dev/corridor) watches B.C. power lines and pipelines through events that happened. Each place is a replay: a clock stops at a stated hour, everything before it is the public record, and everything after it is simulated from that hour. Never use it to dispatch a crew, order an evacuation or judge a pipe, slope or clearance.

The older tower-by-tower views are at `?view=prince-george`, `mcbride`, `lidar` and `fire`. See [their notes](corridor-data.md).

## The replays

| Place           | Now                         | What is on record                                                                                                                                                                                                          |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adams Lake      | 15 August 2023, 15:00 PDT   | The Bush Creek East fire (K21633), about 2 km from the 500 kV lines 5L071 and 5L072. The first satellite hotspot inside 1.5 km came 12 hours later.                                                                        |
| Coldwater River | 14 November 2021, 12:00 PST | The flood that passed the gauge's record of 166 m³/s. The CER later listed both pipes as exposed here: Trans Mountain (INC2021-174) and Westcoast (INC2021-179). A dig 10 m from the Westcoast line is report DPR2021-243. |
| Shelley         | 9 October 2018, 18:00 PDT   | 36 minutes after the 36-inch gas line ruptured (INC2018-142, TSB P18H0088).                                                                                                                                                |
| Shelley, 2024   | 15 August 2024, 13:00 PDT   | A dig 25 m from the same right-of-way, found from the air (DPR2024-233).                                                                                                                                                   |
| Beaverley line  | 15 August 2024, 13:00 PDT   | Wire and tree heights from the July 2024 LidarBC flight.                                                                                                                                                                   |

We found no source saying that the 2023 fire damaged the transmission lines, so the page does not say it did.

Reports of digging give positions to 0.01°, about a kilometre. The marker, the satellite pair and the work plan show a place near the report and say so.

## What is simulated

The label beside a reading says which kind it is: **Measured**, **Derived** from measurements by a formula, **Reported**, or **Simulated**.

- **Forecast.** There is no archived forecast. The weather recorded after "now" stands in for one, and the page says so. A real operator would have had a worse one.
- **Fire.** The Canadian fire behaviour equations for open dry forest (C-7), run on hourly weather at Kamloops, grow the detections of the last 36 hours. Flat ground and no suppression are assumed. The model crosses 1.5 km in about 4 hours and the first detection there came after 12.
- **River.** One tank that rain fills and the river drains, with its gain set to match the gauge on 14 November. The next day it averages about 217 m³/s. The gauge recorded 260.
- **Bank.** The bank goes once flow passes a typical yearly peak, 66.6 m³/s. The rate is set so that the flood takes the 21 m lost at Trans Mountain km 26, so that spot cannot test it.
- **Slope.** An infinite slope with assumed soil: 2 m deep, 12 kPa of cohesion, 32° of friction. Read it as a ranking of places. The ground page uses wider cells than the condition, so it reads gentler.
- **Likelihood.** The share of 24 runs, with wind, rain and rates varied by fixed amounts, that pass the threshold within the outlook. The draws are fixed, so the number is the same on every visit.
- **What-ifs.** Rain, flood, ground movement, wind, a quake and four kinds of work have fixed effects, listed on each button. The added wind blows from the fire at the line, which is the case worth testing.
- **People and missions.** Crews, aircraft, costs, telemetry, requests and replies are made up. Nothing is sent. Decisions last until the page is reloaded.
- **Driver weights** and consequence scores are judgements.
- **Ask** matches words and a small statement language to the readings. It uses no language model and shows the statement it ran.

## Links

The address holds the place and the page: `site`, `asset`, `condition`, `page` (`risk`, `missions`, `weather`, `ask`, `ground`, `vegetation`, `session`) and `mode=simulate`. Examples: [the fire](/dev/corridor?condition=fire-5l072), [a session about the dig](/dev/corridor?condition=digging-dpr2021-243&page=session), [the risk page](/dev/corridor?page=risk).

## Rebuild the data

```sh
python -m venv "$work/venv" && "$work/venv/bin/pip" install -r scripts/corridor/requirements-twin.txt
"$work/venv/bin/python" scripts/corridor/twin.py fetch "$work/cache"
"$work/venv/bin/python" scripts/corridor/twin.py build "$work/cache"
"$work/venv/bin/python" scripts/corridor/twin.py images "$work/cache"
```

The script writes the JSON and the satellite pairs in `src/pages/dev-corridor/twin/data`. [The tests](../src/pages/dev-corridor/twin/twin.test.ts) hold the models to the record, so run them after a rebuild.

## Where things are

- `twin/sites.ts` builds the replays, `twin/models.ts` holds the small models and `twin/store.tsx` the page's state.
- `twin/TwinMap.tsx` and `GroundLayers.tsx` draw the map. The other files are one page or panel each.
- [Watching an asset](../packages/geo-toolkit/API.md#watching-an-asset) in the toolkit has the parts another page can use: the thresholds, fire growth, mission clock, statements, charts, timeline and moving map drawings.

To add a place, extract its records in `twin.py`, add a `TwinSite` in `sites.ts` with its sources, and test its outlook against what happened next.

## Sources

Hotspots: Canadian Wildland Fire Information System. Weather and river flow: Environment and Climate Change Canada. Incidents and digging reports: Canada Energy Regulator. Fire perimeter, transmission lines and river: Province of British Columbia (Open Government Licence – British Columbia). Pipelines and buildings: © OpenStreetMap contributors, ODbL. Satellite pairs contain modified Copernicus Sentinel data. Terrain tiles: Mapzen on AWS. The help button on the page links to each one.
