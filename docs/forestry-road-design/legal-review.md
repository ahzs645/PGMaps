# Legal review of a designed road

Review → **Legal review** reads the active road against the Forest Planning and Practices Regulation's general road protections, and each mapped stream crossing on it against the crossing rules, through the shared legal review ([Legal review across tools](../legal-review.md)). It is folded and loads the rule library only when opened (`legal/RoadLegalSection.tsx`, `legal/RoadLegalReview.tsx`; rules in `legal/roadLegal.ts`).

Advisory: a raised rule asks for review, never that the road is unlawful, and nothing here decides that an exception applies.

## What it reviews

| Case                 | Release                                                                | Rules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The road             | `bc.fppr-roads` 1.0.0 (profile `roadReleases`)                         | §39 natural surface drainage patterns (with §39(2)'s impracticable-then-compatible route as its exception); §50(1) no road in a riparian management area (with (a) higher sediment risk and (b) no other practicable option as exceptions; (c) the crossing is the crossing's review); §50(3) no gravel or fill from one outside a road prism or crossing (with (c) no other practicable option); §60(2) no road within 100 m upslope of a licensed domestic intake in a community watershed (unless it will not add sediment) |
| Each mapped crossing | `bc.fppr-crossings`, `bc.water-crossings` (profile `crossingReleases`) | The FPPR's crossing, fish passage and bridge rules and the Water Sustainability Act's authority for the change, as in the block planner                                                                                                                                                                                                                                                                                                                                                                                        |

## What the designer hands over

Two figures, read from the same functions as Review's rows, so the legal review and Review cannot disagree (`roadLegal.test.ts` sets them side by side):

| Fact                                                                    | Calculation               | From                                                                                                                                                     | Withheld when                                                            |
| ----------------------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Length of road inside riparian management areas away from crossings (m) | `road-riparian-screen-v1` | `riparianStretches`, Review's _Road kept out of riparian areas except at crossings_; each stretch measured to the midpoints with the stations outside it | No stream lines in the project; no calculated stations                   |
| Cross-drain candidates without a culvert                                | `road-cross-drains-v1`    | The drainage check's summary, Review's _Cross-drain candidates relieved_                                                                                 | No drainage check; out of date; cells coarser than `DITCH_DETAIL_CELL_M` |

The riparian figure is a screen: where a stream's class or channel width is unresolved the area is the 100 m allowance, so classifying the stream may shorten it, and the evidence says how many metres rest on it. A stream not mapped is not tested. A modelled cross-drain candidate is a place to look, never proof that a drainage pattern changes; whether one does otherwise is the reviewer's answer.

Whether the road is constructed is offered (**Use**) for a road designed here, never for one read from a mapped road. Whether the builder is an authorized person, the sediment and option reasons, fill sources, community watersheds and intakes are the reviewer's answers: the designer does not read water licences.

## Where it is kept

`Alignment.legal` (`legal/roadLegalRecord.ts`, read without loading the rules): the road's case, and one case per mapped crossing keyed by its register row (`mapped:<crossing id>`). A case whose crossing is no longer on the road is kept and counted, never moved to another crossing. A modelled-only crossing has no case: its place moves with each drainage run, so map the stream to review it. The record is never read by a calculation, a quantity, an export of the road or a RoadEng file.

## Limits

- §50(2)'s maintenance beyond the clearing width, §37 landslides, §79 maintenance and §82 deactivation are not asked.
- The block planner still asks every road figure: it draws no roads.
- The standalone build carries `packages/legal-rules/` whole (`scripts/road-design/manifest.mjs`, `SHARED` and `EXTRAS`), about 30 MB of source, because its packs and law texts are loaded by `import.meta.glob`.
