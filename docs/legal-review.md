# Legal review across tools

One legal review, shown wherever a tool has something to review against the law. The rules are the versioned packs in `packages/legal-rules/` ([the pack framework](../packages/legal-rules/FRAMEWORK.md)); the review that asks their questions and shows their findings is shared; each tool brings only what it reviews and what it measures. This page is the contract for that sharing. What the block planner's review does beyond it is [its own contract](forestry-patch-scenarios.md), **The law behind a finding**.

Every finding is advisory: a raised rule asks for review, never that something is unlawful, and nothing here decides that an exception applies.

## Where it is used

| Tool                                                                    | Scope                            | Releases (forestry profile)                     | What the tool measures                                                                                                              | Where it is kept                                         |
| ----------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Block planner (`/dev/forestry/block-planning`)                          | `block`, `crossing`, `landscape` | `blockReleases`, `crossingReleases`, `releases` | The young-forest trend (`pg-2005-buffer-v1`), landscape only                                                                        | The plan (`plan.reviews`, crossings, `landscape.review`) |
| Visual quality (`/dev/forestry/visual-quality`), step 5's _Legal check_ | `view`                           | `viewReleases`                                  | The run's perspective figure (`via-perspective-v1`)                                                                                 | `ViaReview.legal`                                        |
| Road designer (`/dev/forestry/road-design`), Review → _Legal review_    | `road`, `crossing`               | `roadReleases`, `crossingReleases`              | Road inside riparian screening areas (`road-riparian-screen-v1`), cross-drain candidates without a culvert (`road-cross-drains-v1`) | `Alignment.legal`                                        |
| Legal review (`/dev/forestry/legal-review`)                             | any                              | the scope's                                     | nothing: every figure is asked                                                                                                      | the review file (`pgmaps-legal-review/v1`)               |
| Rules workbench (`/dev/legal-rules`)                                    | packs chosen by hand             | any installed                                   | the patch tool's evidence                                                                                                           | the assessment file                                      |

## The parts

- **The case** (`src/lib/legal/review/reviewCase.ts`): `ReviewCase` is the releases chosen, the assessment date and the answers per release. It is the same shape in every tool, so a case moves between tools by itself. `parseReviewCase` reads a saved one tolerantly.
- **Scopes** (`scopes.ts`): what a case is about, and so which releases it starts with. Each scope is a list in `packages/legal-rules/forestry-profile.json`; `newReviewCase(scope, date, library)` gives each instrument the release whose window holds the date. `releaseHistory.ts` reads every `…Releases` list in the profile, so a new scope needs no change there.
- **Measurements** (`measurements.ts`): a figure a tool computes reaches a release only through a binding the release declares (`spatialBindings`: fact, operation, output) to a calculation described in `packages/legal-rules/spatial/` and listed in `engine/spatialFacts.ts`. A tool builds it with `measured` (type checked against the description) or `withheld` (value null, with the reason). `CaseReview`'s `measures` names the calculations the tool runs: a fact bound to one of them is shown as measured and never asked; a fact bound to another tool's calculation is asked. So one release serves a tool that measures the figure and a tool that does not.
- **The review** (`src/components/legal/CaseReview.tsx`): releases, date, questions from the evaluator's trace, findings under Acts / Regulations / Orders / Policy and letters, exception claims, the decision flowchart and every citation opening the law (`ProvisionPreview`, `DecisionFlowchart`, `RuleFlow`, loaded on open). `enteredIn` names the tool in each answer's evidence ("Entered in the road designer").
- **Offers** (`src/components/legal/OfferHint.tsx`): an answer a tool can suggest beside a question, with its basis, set only on the reviewer's **Use**.
- **The library** (`src/lib/legal/library.ts`): the shipped packs and the ones installed on the workbench (`pgmaps-legal-pack-library-v1`).

## Rules

- A tool never writes an answer from a measurement or an offer without the reviewer's click. Measured figures go in as `Measurement`s and are never stored in the case.
- Withhold a figure the tool would not print as current: a stale, provisional or missing run, a screen on terrain too coarse, a layer not read. Never hand a rule a diagnostic figure, and never turn "not measured" into zero.
- Read a tool's figure from the same function its own surface reads (visual quality's through `runFigures`, the road designer's from Review's own functions), so the review and the tool cannot disagree. Pin that with a test that compares them, as `legalCheck.test.ts` sweeps every objective against `assessObjective` and `roadLegal.test.ts` sets the riparian figure beside Review's row.
- A tool that reviews law loads the rule library only when its review is opened (`lazy` behind a folded section): about 3 MB of packs never ride with the tool's page.
- A case is a review record: out of every calculation's key and input, and editing it stales nothing.
- Keep `src/lib/legal/review/*` free of DOM and network access.

## Add a measured figure

1. Describe the calculation in `packages/legal-rules/spatial/<id>.json`: inputs, outputs (type and unit), method (naming the function), and when it is missing. Add it to `operations` in `engine/spatialFacts.ts`.
2. Bind it in a new release of the pack: copy the current pack file to `packs/<pack>-v<old>.json`, point the instrument's dated spec at that copy (so the dated releases rebuild byte for byte), bump the instrument's version, add `spatialBindings`, and move the profile's lists to the new release. Run `node scripts/legal-rules/build-packs.mjs` and `npm run legal:coverage-book`, and update the cited sections' review entries (`catalogue/section-review/`) to say what the rule now takes from the tool.
3. In the tool, build the measurement with `measured` / `withheld`, pass it to `CaseReview` with the operation in `measures`, and test it against the tool's own surface.

## Add a scope or a tool

1. Add the scope's list to the profile (current release first, dated releases after) and the scope to `REVIEW_SCOPES`.
2. In the tool, keep a `ReviewCase` (or several) in its own project, parsed with `parseReviewCase`; render `CaseReview` with the scope's instruments (`scopeInstruments`), the tool's `enteredIn`, its `measures` and measurements, behind a lazily loaded section.
3. A tool that must build on its own (the road designer) lists `packages/legal-rules/` in its shared code and its export extras (`scripts/road-design/manifest.mjs`).

## The legal review tool

`/dev/forestry/legal-review` reviews cases on their own: blocks, crossings, views, roads and the landscape, each with an optional WGS84 shape for the map. Guided mode and Ribbon arrange one command registry (`src/pages/legal-review/interface/`, `public/legal-review-layouts.json`) through the shared kit ([workspace interfaces](workspace-interfaces.md)). Three steps: **Cases** (add by scope, draw a block, import GeoJSON shapes one case a feature), **Review** (the shared review for the chosen case), **Releases** (each instrument's releases and windows, and whether the case's date is covered). The map colours each case by its standing (a rule raised, rules waiting on an answer, all settled, not assessed on its date), and _Findings by case_ counts each case's rules. It measures nothing, so every figure a release binds is asked.

It keeps the review in this browser (`pgmaps-legal-review`, a `work` store) and saves `pgmaps-legal-review/v1` files; Save & export also writes a reproducible record of every case (`pgmaps-legal-review-record/v1`, each case's `pgmaps-legal-assessment/v1`) and one case as an assessment the workbench reopens. Not built: offline use (`useOfflineTool`), the planner's _On this ground_ and _Records to get_ for a case, and opening another tool's project as cases.
