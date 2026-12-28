# Activity recording

PGMaps Field records GPS tracks (Measurements: **Record a GPS track** in the foreground, **Start background track…** with the screen locked). This page defines the statistics it shows for them, the fix policy that decides which fixes a track keeps, auto-pause, and personal Munter rates. The web shows the same statistics for a GPS track in Explorer's field notes, including an imported GPX.

The maths is one DOM-free module set, `src/lib/activity/` (core-typechecked, Hermes-safe):

| File                | What                                                                                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activities.ts`     | The recording activities (Hike, Ski tour, Snowshoe, Bike, Other) and their speed limits                                                                                                                    |
| `trackStats.ts`     | `activityStats`: distance, elapsed and moving time, speed and pace, climb and descent, splits, grade classes, graph series; `proposePauses` (auto-pause); `samplesFromFixes` for a saved or imported track |
| `fixPolicy.ts`      | The fix policy and its presets; `fixQualifies`                                                                                                                                                             |
| `munterProfiles.ts` | Personal Munter rates: `proposeMunterRates`, `acceptProposal`, `personalRateOptions`                                                                                                                       |
| `settings.ts`       | The settings Field keeps in its state document                                                                                                                                                             |
| `format.ts`         | The numbers as text, metric or imperial, and the rows a card shows                                                                                                                                         |

The chart is `src/components/map/TrackGraph.tsx`, a sibling of the trail sheet's `TrailProfile`: Field draws it through `apps/mobile/src/widgets/TrackGraphDOM.tsx` (an Expo DOM component, as `TrailProfileDOM`), the web directly.

## Statistics

`activityStats(samples, spans, options)` takes the fixes and the recording spans (a paused recording is several spans, as `trackSummary` keeps them). The rules run in this order.

| Rule                                                                              | Threshold                                                                                       | Why                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing is counted across a pause the person made                                 | the spans                                                                                       | A pause can hide a car ride; the gap is not travel (`trackSummary`'s rule).                                                                                                                                         |
| A GPS jump is dropped: a fix reached faster than the activity allows              | Hike 6 m/s, Snowshoe 5, Ski tour 30, Bike 30, Other 70                                          | A person on foot rarely passes a sprint; a skier or cyclist can pass 20 m/s.                                                                                                                                        |
| …or a spike: a fix far out that the next fix comes straight back from             | both legs over 50 m and over five times the gap they bridge                                     | With 5 m between kept fixes, a phone walking slowly sends a fix every 4 to 6 s, so a 400 m jump is "only" 70 m/s; the shape gives it away. After three dropped in a row the fourth is kept: the phone really moved. |
| Standing still is a stay point                                                    | within 15 m of the first fix (widened to its reported accuracy, at most 30 m) for at least 60 s | Stay-point detection (Li et al. 2008). GPS wanders a few metres while a phone lies still; that wander is not distance.                                                                                              |
| A stretch between two fixes slower than the activity's moving speed is not moving | 0.3 m/s on foot and ski, 0.8 m/s by bike                                                        | Walking is 1.2–1.5 m/s on the flat and well under 1 m/s on a steep skin track; 0.3 m/s (about 1 km/h) separates slow travel from standing about.                                                                    |
| A pause is a run of not moving at least 30 s long                                 | 30 s (`minPauseS`)                                                                              | Shorter stops (a junction, a look at the map) are part of travel, as the Munter method counts them. Waiting for the first fix and the time after the last fix of a closed span count as not moving.                 |
| A running recording that hears nothing counts as stopped since its last fix       | 30 s, longer for a sparse policy (`liveGapSeconds`)                                             | A phone sends a fix only after moving the policy's distance, so a still phone falls silent rather than reporting zero speed.                                                                                        |

From these:

- **Elapsed time** is the time inside the spans. **Moving time** is elapsed time less pauses.
- **Distance** is the sum of the stretches between kept fixes, stay wander left out. It is not the line's raw length.
- **Average speed** is distance over moving time; **pace** is its inverse per kilometre or mile, shown only above the moving speed.
- **Top speed** is the highest speed over a 30 s window (at least 15 s of fixes), so one short stretch cannot set it.
- **Speed now** is the median of the receiver's own (Doppler) speed over the last three fixes when it reports one, else the window speed; nothing while paused or without a fresh fix.
- **Splits** are by kilometre, or by mile when Field's scale is imperial; moving time is interpolated inside the stretch that crosses a boundary. The last, shorter split is marked partial.
- **Graph series**: elevation at 120 equal steps of distance; speed at 120 equal steps of elapsed time, zero while paused.
- **Grade classes**: stretches of about 200 m (or 5 minutes moving) classed uphill or downhill when steeper than 5 % (the route tools' touring-descent gradient), else flat, with their moving time, distance and elevation change. They feed personal Munter rates.

### Climb and descent

There is no unfiltered GPS climb anywhere in the result. On a simulated 7.5 km hike with 300 m of climbing (`src/lib/activity/fixtures/noisyTrack.ts`), summing every rise in the raw GPS altitude gives 1,149 m; the filtered climb is 309 m.

- **From a DEM**, when the caller passes `demElevations` (one per fix, the seam to `src/lib/routeTools/elevation.ts`'s samplers): a hysteresis of 3 m, the toolkit's `profileTravelTime` default and the route tools' `ELEVATION_HYSTERESIS_METRES`.
- **From GPS altitude** otherwise:
  1. An altitude whose reported vertical accuracy is worse than 20 m is not used. expo-location reports `coords.altitudeAccuracy` (Core Location's `verticalAccuracy`; Android's `verticalAccuracyMeters`). The background journal keeps it (below); a foreground track and a saved or imported track do not have it, and use every altitude they kept. An altitude with a negative vertical accuracy is never kept, in a foreground fix or a saved background track (`validAltitude`, `apps/mobile/src/location/useLocation.ts`): Core Location reports that, with an altitude of 0, when it has no height, and the 0 used to be saved as a real height, giving a flat 0 m profile and `<ele>0</ele>` in GPX.
  2. Altitudes inside a stay are left out, except where the stay began: altitude wanders while the phone stands still.
  3. A running median of five (Tukey 1977) removes single spikes.
  4. A hysteresis of 10 m: a change counts once it moves more than 10 m from the last value counted. GPS altitude error is two to three times horizontal error and wanders slowly; 10 m keeps that wander out while a real 20 m rise still counts.
- The card names the source: "Climb (GPS, filtered)", "Climb (barometer)" or "Climb (terrain model)".

### Barometer

A background track also keeps the phone's air pressure, where the phone has the sensor (`src/lib/activity/barometer.ts`, `apps/mobile/src/location/pressure.ts`). Pressure follows a metre of climbing that GPS altitude loses in its own wander, but it drifts with the weather and knows nothing of sea level. So the shape of the climb comes from pressure, and its level from the average difference to GPS altitude over an hour round each fix.

- It is used only when pressure covers 90 % of the fixes and at least five GPS altitudes within 20 m can set the level. Otherwise the climb comes from GPS as before.
- Barometric heights take a running median of three and a hysteresis of 2 m, against five and 10 m for GPS. A DEM, when the caller passes one, still comes first.
- A saved track keeps the barometer's heights and says so (`barometric`).
- iOS asks for Motion & Fitness once, at the first background track. Refusing it changes nothing else. `expo-sensors` is a native module: a build from before it records on GPS altitude.

## Auto-pause

`proposePauses` returns the pauses above and whether a running recording is in one now. Auto-pause never deletes a fix, splits a track or stops the GPS: it is a way of reading the clock. With **Auto-pause** on, the card leads with moving time and shows "Auto-paused · not moving" while the person stands still; off, it leads with elapsed time. Moving time is the same either way. The live clock can step back when a stop reaches 30 s, because the 30 s before it become pause.

## Fix policy

Which fixes a track keeps, and how often the phone is asked for one, is a policy (`fixPolicy.ts`), chosen under Measurements → **GPS fixes** and kept in Field's state document (`activity.fixPolicy`; unset is Standard). A recording keeps the policy it started with, resumed or not; a change applies to the next one.

| Preset               | Keeps fixes within | At least apart | At most old | Background updates | Platform accuracy      |
| -------------------- | ------------------ | -------------- | ----------- | ------------------ | ---------------------- |
| Standard (`default`) | 25 m               | 5 m            | 15 s        | every 3 s or 5 m   | `High` (iOS ten-metre) |
| Precise              | 15 m               | 2 m            | 10 s        | every 1 s or 2 m   | `Highest` (iOS best)   |
| Battery saver        | 40 m               | 15 m           | 30 s        | every 10 s or 15 m | `High`                 |

Standard is exactly what Field did before the policy existed: the same 25 m, 5 m, 15 s, 1 s of clock skew, and the same `startLocationUpdatesAsync` options (`apps/mobile/test/activity.test.ts` compares the two rules fix by fix, `recording.test.ts` the options). Precise draws finer lines in the open and drops more fixes under canopy. Battery saver asks for the same accuracy and saves by waking the app less often; on iPhone the GPS radio still runs, so the saving is the app's work, not the receiver's. Expo's `Balanced` (iOS hundred-metre) was not used: its fixes would mostly fail even a 40 m filter.

## The background journal

`field-track.db` keeps a recording until it is saved, up to 50,000 fixes (`recordingLimit`, at least 40 hours on Standard). A full recording stops and asks to be saved. Saving makes one track for each unbroken stretch, and more where a stretch passes the 5,000 points one track may hold (`splitLeg`); the pieces share their end point. A recording the phone ended by itself keeps every fix it had. Four side tables were added, created with `CREATE TABLE IF NOT EXISTS` on open:

- `fix_extra (t, altitudeAccuracy, speed)`: a fix's vertical accuracy and Doppler speed, by the fix's time;
- `route_options (singleton, activity, policy)`: the activity and fix policy the recording started with;
- `fix_pressure (t, hPa)`: the air pressure at a fix, by the fix's time;
- `walk (singleton, route, choice, progress)`: the planned way being followed, the chosen walk alerts and how far they have got, as JSON.

Columns on `route` and `fixes` were not added because an older build writes both tables by position (`INSERT INTO route VALUES(1,?,?,0,NULL)`, `INSERT … INTO fixes SELECT ?,?,?,?,?`), and `expo-updates` can roll a phone back to the build's embedded bundle against the same file: with an extra column those writes fail and recording stops. An older build ignores the side tables; a journal from before them reads with no extras, the default policy and no activity. `apps/mobile/test/recording.test.ts` holds the migration, a positional write after it, and the clean-up.

A saved track (`Survey`) keeps its activity (`activity`, phone only: field-note files do not carry it yet) and its fixes' time, horizontal accuracy and altitude; vertical accuracy and Doppler speed stay in the journal.

## Walk alerts

A background track can buzz (`src/lib/activity/walkAlerts.ts`; `apps/mobile/src/location/walkAlerts.ts` speaks to the phone). They are local notifications, because the app's haptics do not run with the screen locked; nothing goes to a server, and the iOS push entitlement is off (`app.config.ts`).

| Alert | Default | When |
| --- | --- | --- |
| Fork ahead | 50 m before (or 20 m, off) | A planned walk (Mini maps → **Plan a walk** → **Start walk…**): the turn and the trail's name |
| Halfway | on | A planned walk, at half its length |
| Turn back | off (15 to 180 min) | A recording without a plan, after that much recording time, pauses left out |
| Every kilometre or mile | off | Any background track |

- `stepWalk(progress, fix, …)` turns each kept fix into alerts and carries a small state, stored before anything is said, so a restarted app does not repeat itself. A step under 12 m from the last counted place is GPS wander; an impossible jump is dropped unless fixes keep coming from there for a minute.
- On a planned walk a fix within 30 m of the way counts as on it, searched only a little ahead of the last match, so a way that passes the same place twice is not confused. Off the way it says nothing. A loop walked the other way round is recognized in its first half and its forks turned about. Of two forks close together, the second waits until the first is passed.
- An alert comes with the first fix inside the distance, so up to one update interval late (5 m apart on Standard, 15 m on Battery saver).
- The turn-back alert is also scheduled with the phone, 30 s late, for someone standing still; whichever comes first cancels the other. Pausing removes it and resuming sets it again.
- A failed or refused notification never stops the recording. Changing a choice in Measurements reaches the running recording.
- `expo-notifications` is a native module: alerts need a new build, not an update over the air (`runtimeVersion` is the fingerprint). Forks are not announced without a planned walk, and foreground tracks do not buzz.

## Personal Munter rates

The Munter method (Werner Munter, _3×3 Lawinen_, 1997; the toolkit's `calculations/travel-time.ts`) counts a route in units: one per horizontal kilometre, one per 100 m of climbing and one per 200 m of descent, and divides by a rate in units an hour (4 on foot and skinning, 10 descending on skis, 2 in difficult terrain). A completed track gives both sides of that sum.

- **Which tracks**: saved GPS tracks recorded with an activity. A hike feeds the hiking rate, a snowshoe trip the snowshoe rate, a ski tour the touring rate on its uphill and flat stretches and the ski-descent rate on its downhill ones. Bike and Other feed none: Munter has no cycling rate (`src/lib/routeTools/profile.ts` makes the same choice). Legs of one recording count as one trip.
- **Minimums**: half an hour of moving time and two units for an activity's rate; for an uphill or downhill class rate, 15 minutes on the class and 100 m of climbing or descent. A trip's rate outside 0.5 to 30 units an hour is a recording fault (a car ride, a lunch left running) and is left out.
- **The rate** is the pooled ratio of all qualifying trips' units to their moving hours, the ratio estimator of sampling theory (Cochran 1977, ch. 6): a long trip weighs more than a short one. Moving time, not elapsed: Munter's times exclude breaks. Units use the filtered distance, climb and descent above, so a GPS-only trip's climb is the 10 m-hysteresis climb.
- **Uphill, flat and downhill rates** come the same way from the grade classes, shown beside the overall rate. Travel-time estimates take the one rate per activity (`profileTravelTime`'s `rate`).
- **Confidence**: from the spread of the trips' own rates (coefficient of variation). One trip is low; four or more within 15 % is high; within 30 % medium; otherwise low.
- **Never silently**: Measurements → **Personal Munter rates** lists each activity with the standard rate, the accepted one and the measured one with its trip count and confidence. Choosing an activity offers **Use** the measured rate or **Back to standard**. Only accepted rates are stored (`activity.munter`), and `personalRateOptions` hands only those to travel-time estimates, as `routeTravelTime(profile, activity, { rate })` in `src/lib/routeTools/profile.ts` takes them.

On simulated noisy hikes the measured rate came within 8 % of the true one (`munterProfiles.test.ts`).

## In Field

Measurements sheet, in order: the foreground track's card (**This track**) while recording; **Activity** (picker, **Auto-pause**); **GPS fixes** (policy picker and what it means); **Walk alerts** (fork, halfway, turn back, every kilometre); the background track, its one-line summary (moving, elapsed, distance) and **Background track statistics**; a saved track's statistics (Saved on device → a track → **Statistics and graph**) with **Share track as GPX…** (position, time and altitude for each fix); **Personal Munter rates**. Each card has the rows, an Elevation / Speed graph and kilometre or mile splits. While a foreground track records, the bar over the map adds its moving time, and **Stats** beside **Next** opens Measurements at the track's card (the Measurements menu is hidden while a track records).

Every new control has a `testID`: `activity-picker`, `auto-pause-switch`, `fix-policy-picker`, `fix-policy-summary`, `fork-alert-picker`, `halfway-alert-switch`, `turn-back-picker`, `split-alert-switch`, `walk-alert-summary`, `background-summary`, `share-track-gpx`, `close-track-stats`, `saved-<id>`, `munter-<activity>`, and per card (`track-stats`, `background-stats`, `saved-track-stats`) `<card>-<row>` (for example `track-stats-moving-time`, `background-stats-distance`), `<card>-auto-paused`, `<card>-graph-kind`, `<card>-graph`, `<card>-splits`, `<card>-split-<n>`.

The chart sits in the native `PGMapsProfileTouch` view where the dev client has it, as the trail sheet's does, so a drag on it does not move the sheet; an older client falls back to a plain view. Only the walk alerts add a native dependency.

## On the web

Explorer → Field notes → a GPS track → **Track statistics** (folded until opened; `src/components/field-notes/TrackStatsDetails.tsx`): the same rows, the graph and the splits, for a recorded track or an imported GPX with times. A GPX carries no activity, so it is read as Other (70 m/s jump limit, spike rule as above). Metric only: Explorer has no units setting.

## Not done, or not checked

- Field-note files (GeoJSON v2, GPX) do not carry a track's activity or its fixes' vertical accuracy; adding them changes the shared interchange format.
- A foreground track does not keep vertical accuracy (`useLocation`'s fix has none).
- Android has not been built; the screens use the shared `@expo/ui` controls only.
- Checked in unit tests, on the web and on the iOS simulator (19 December 2026: a simulated walk near Prince George with `xcrun simctl location start`, foreground and background tracks, live statistics, auto-pause, the graph, splits, fix policy presets, GPX share and the Munter section). The simulator's location has no height (altitude 0, vertical accuracy -1), so a track there has no climb; GPS vertical accuracy and the filtered climb need a phone outdoors.
- Walk alerts are checked in unit tests only: no phone or simulator build has buzzed yet, locked or not. Try one outdoors before relying on them.

## References

- Li, Q., Zheng, Y., Xie, X., Chen, Y., Liu, W. and Ma, W.-Y. (2008). Mining user similarity based on location history. _Proc. 16th ACM SIGSPATIAL GIS_. (Stay points.)
- Tukey, J. W. (1977). _Exploratory Data Analysis_. Addison-Wesley. (Running medians.)
- Munter, W. (1997). _3×3 Lawinen: Entscheiden in kritischen Situationen_. Agentur Pohl & Schellhammer. (The Munter time rule.)
- Cochran, W. G. (1977). _Sampling Techniques_, 3rd ed., ch. 6. Wiley. (Ratio estimators.)
