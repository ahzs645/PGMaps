# Completed new-build permits

The generated file is in the `vendor/bcdatamapper` submodule, under `datascrapers/corridor/output/city/completions`, and loads from `/data/corridor/city/completions/`.

Contains information licensed under the [Open Government License – City of Prince George](https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data). The City publishes [Building Permit Applications](https://www.arcgis.com/home/item.html?id=049db296451a4ec29d3de58858de871a) in [table 3](https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/Building_Permit_Applications/FeatureServer/3).

The 29 December 2026 extract has **2,181 completed new-build permits citywide**. Of these, 190 matched 140 distinct downtown civic labels. Matched completion dates ranged from 24 August 2012 to 21 July 2026. A completion year describes a permit. A civic label can represent multiple structures and permits, including mobile homes. These events cannot establish an outline’s age, occupancy or survival. The live layer separately shows permits issued over 90 local calendar days including today.

## Selection and matching

- Require a non-null `DateCompleted`, `Status = 'COMPLETED'` and a reviewed NEW report code. Some expired, cancelled and denied records also have completion dates. The generator stops for dates outside 1 January 2012 through the day of extraction in Prince George time.
- The matching files cover 72 single-family, 50 multi-family, 23 duplex, 26 commercial, 6 industrial, 10 institutional and 3 mobile home permits. The generator normalizes whitespace in the seven City codes and rejects unfamiliar categories.
- Count the City rows and check for duplicate page IDs. Count distinct trimmed folders, then apply the same unique street number and street name join as the issued-permit layer. Three files lacked usable civic keys. A further 1,988 did not match the frame’s civic labels.
- The asset stores only index, year and broad category per matched file. It keeps all 190 records, including repeated combinations. Twenty-two labels have several files and five have several completion years. No source records are saved.
- Keep `completed.json` in the project for the build. At runtime, `readCompletions(city, raw)` checks the scene date, counts and CRC-32 of the ordered address labels, locations, frame, extract date, citywide count and retained rows. If the file fails to load or validate, the viewer omits the completion timeline. Changes to parcel years or flood overlaps alone do not affect this join.

## Refresh

Compile the downtown sheet first. To check the supplied edition offline, skip the first command. Run it only when replacing the extract with a fresh public query.

```sh
node --import tsx scripts/corridor/city-completions.ts --refresh
node --import tsx scripts/corridor/city-completions.ts --check
npx vitest run --maxWorkers=1 src/pages/dev-corridor/city/completions
```

The City table changes over time. A drop of more than 20% in citywide files or downtown matches requires review before repeating the refresh with `--allow-drop`. Review dates, changed codes, counts and tests with each new edition.
