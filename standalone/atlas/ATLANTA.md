# Census data

The local snapshot contains 1,002 tracts with drawable geometry in a
74 × 62 km rectangle centered at 33.765° N, 84.390° W. This is a window on
Atlanta and nearby communities, not the full metropolitan statistical area.
Estimates always refer to the entire tract, including at the edge of the map.

The U.S. Census Bureau files used here are public data.

- [2019–2023 ACS five-year detailed tables](https://www2.census.gov/programs-surveys/acs/summary_file/2023/table-based-SF/data/5YRData/) supply the estimates. The table filenames follow the pattern `acsdt5y2023-b19013.dat`. Select records with `GEO_ID` beginning with `1400000US13` and match the final 11 digits to the tract GEOID.
- [2023 Georgia cartographic tract boundaries, 1:500,000](https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_13_tract_500k.zip) supply the polygons.
- [2023 TIGER/Line primary and secondary roads](https://www2.census.gov/geo/tiger/TIGER2023/PRISECROADS/tl_2023_13_prisecroads.zip) supply the linework. Place names use approximate reference points.

The columns below correspond to `features[].values` in `src/atlanta.json`, in
order. Estimate numbers refer to the E fields in the summary files. All
ratios are multiplied by 100 and rounded to one decimal place.

| Map | ACS table | Estimate or ratio |
| --- | --- | --- |
| Median household income | B19013 | 001 |
| Bachelor’s degree or higher, age 25+ | B15003 | (022 + 023 + 024 + 025) / 001 |
| Median age | B01002 | 001 |
| Median owner-occupied home value | B25077 | 001 |
| Median gross monthly rent | B25064 | 001 |
| Renter share of occupied housing | B25003 | 003 / 001 |
| Public transit to work, excluding taxis | B08301 | 010 / 001 |
| Foreign-born residents | B05002 | 013 / 001 |
| Hispanic or Latino residents of any race | B03003 | 003 / 001 |
| Share below the poverty threshold | B17001 | 002 / 001 |
| Civilian unemployment rate | B23025 | 005 / 003 |
| Work from home | B08301 | 021 / 001 |
| Median year built | B25035 | 001 |
| Households without a vehicle | B08201 | 002 / 001 |
| Vacant share of all housing units | B25002 | 003 / 001 |
| Households with broadband subscriptions | B28002 | 004 / 001 |

Negative Census sentinel codes and undefined ratios are null. Gray indicates
unavailable data. Fixed color domains in `src/model.ts` emphasize local
variation. Lower and upper colors include estimates beyond the labeled
limits. The number readout preserves the estimate or Census reporting bound.
The 2019–2023 data are survey estimates. Sampling errors may be substantial,
especially in small tracts. This exploratory view omits margins of error.

Geometry uses a local approximation with 10-meter units. X is
(longitude + 84.390) × 9250 and Y is (33.765 − latitude) × 11100. The
adjacent polygons were simplified together with GEOS coverage simplification
at 27 meters, clipped to the rectangle, then rounded to whole units. One
edge sliver had no drawable ring after processing and is excluded. Roads
were merged by class and simplified at 30 meters. Use original boundaries
for detailed analysis or geocoding near a tract edge.
