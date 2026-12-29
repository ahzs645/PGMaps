# Interior Logging Costs Reporting (ILCR) adaptation

`decimal.ts` and `schedules.ts` adapt parts of
[bcgov/nr-ilcr](https://github.com/bcgov/nr-ilcr), the BC Ministry of Forests' Interior Logging Costs
Reporting application, reviewed at commit `44655b83d941004676f9cd01857200a46a1d5f62` (30 November 2026).
The upstream work is Copyright the Province of British Columbia and licensed under the Apache License,
Version 2.0 (<https://www.apache.org/licenses/LICENSE-2.0>).

What is adapted:

- `decimal.ts`: the money arithmetic of `frontend/src/utils/derivedMath.ts` (which mirrors the Java
  `CoreUtil`): exact decimals, `$/unit` divided at scale 10 HALF_UP then rounded to 2, and the null rules
  per figure (`addN`, `subN`, `sumN`, sum-as-zero).
- `schedules.ts`: the schedule list, Schedule 1's line codes and derived totals
  (`backend/.../schedule1/Schedule1CostDerivation.java`, `frontend/src/components/schedule1/derived.ts`)
  and Schedule 10's sub-grade, stabilizing and material-composition totals
  (`backend/.../schedule10/Schedule10Amounts.java`, the `SubGrade`, `Stabilizing` and
  `MaterialComposition` DTOs).
- `ilcr.test.ts`: the expected figures are those pinned in upstream's `Schedule10AmountsTest.java` and
  `frontend/src/components/schedule1/__tests__/derived.test.ts`.

Changes in this adaptation: TypeScript only, no Java; plain records rather than JPA entities or form
state; no persistence, submission, users or roles; Schedule 10's road-group lookup (TSA, TSB and TFL
to road group) is not ported. `fromRoadEstimate.ts` is PGMaps' own: a proposed mapping from a road
estimate to Schedule 10, not part of ILCR.
