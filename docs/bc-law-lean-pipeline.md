# BC law in Lean: what the Lexifina method would add to PGMaps

Draft, 9 December 2026, updated the same day with the decisions below and the first checks built from it. This
note compares the published Lean law projects with the PGMaps legal-rules pipeline, records what was decided,
and reports the checks and spikes run on real data. Nothing here is a legal opinion.

## Decisions (9 December 2026)

1. **Keep the pack framework.** Rules stay in the JSON packs (`pgmaps-legal-pack/v1`), evaluated by the
   TypeScript engine with its three-valued facts, claims, exceptions and dated releases. No new rule framework
   is adopted (Catala, Legalis, Lean-as-source and the rest were compared), and nothing in the build needs a
   new toolchain.
2. **Checks are TypeScript or Python over the packs and the stored law, with readings recorded beside them.**
   A finding the check cannot settle is written down as a reading, the way exceptions and rule quotes already
   are. The first such check is the threshold check below.
3. **Hold off** on committing the official XML in a repository of its own, and on paragraph-level anchors for
   each rule and exception. Revisit both once King's Printer bulk access is settled (see
   `docs/bc-law-upstream-drafts.md`, item 4).
4. **Catala only for a future tax calculator,** and only if PGMaps needs one. Until then, BC tax and benefit
   errors found in PolicyEngine-Canada are reported upstream with the provision that settles them (the
   owner's call to file). Fixes come from the statute, never from a referee.
5. **Lean stays optional, for research.** The data the checks write (threshold findings, reference
   candidates) is what a Lean layer would prove over. A proof is added only where a checked theorem is worth
   more than a recorded reading.
6. **Axeyum is a re-checker, not the framework** (added 9 December 2026, after building it and running it on
   every pack; see *Solver checks* below). PGMaps writes its own solver questions as plain SMT-LIB, z3 decides
   them in the check, and Axeyum can re-decide the same files and certify the answers. No fork, and no
   dependency in the app or the build.

## Where PGMaps stands on the "compile the law" ladder

Michael Bommarito's [*What it would mean to compile the law*](https://michaelbommarito.com/blog/compiling-the-law/)
(7 December 2026) sorts the work into five levels. Assessed 9 December 2026, after the checks in this note:

| Level | What it asks | PGMaps | Where |
| --- | --- | --- | --- |
| L0 Official source and provenance | The official text, dated, with a record of where each copy came from | **Strong.** CiviX XML per section with SHA-256s, consolidations by in-force window, point-in-time histories, signed order PDFs as the authority (the s. 52 (1) table was settled from the signed OIC, not the web text) | `catalogue/generated/`, `catalogue/orders/` |
| L1 Outline and cross-reference graph | Every citation resolves to a section in force | **Partial.** A corpus reference check over 564 BC Acts on unofficial a2aj text; about half of what it flags is still its own misreading, and 13 real stale references are confirmed against CiviX | *Corpus reference check* below |
| L2 Typed quantities, comparators, definitions | Each number in a rule is the number, comparator and unit the law prints | **Done for thresholds.** The threshold check (his *Literal* gate), the verbatim-quote check (his *Anchor* gate) and the unit check | *Threshold check* below; `ruleQuotes.test.ts` |
| L3 Executable rules and solver checks | Rules run, and whole-rule-set questions are decided for every input | **Done.** Typed packs run in a three-valued engine with traces; the solver checks decide reachability, dead and swallowing exceptions and release-to-release changes over all answered cases | *Solver checks (L3)* below |
| L4 Facts, judgment and legal weight | What a rule cannot decide is left to a person, and the record can be challenged | **Strong.** Findings go to review rather than verdicts; missing evidence, source windows, claims, decisions by a named person and dated readings are all recorded and exported as `legalkit-findings/v1` | `packages/legal-rules/engine/evaluate.ts`, `docs/legal-review.md` |

The weak level is L1, and it waits mostly on official bulk text (the King's Printer request in
`docs/bc-law-upstream-drafts.md`) and on fixing the finder's misread patterns.

## Running the checks

| Command | What it checks | Fails when |
| --- | --- | --- |
| `npm run legal:thresholds` | Each pack threshold against the comparator words its cited text prints; size-class tables for gaps and overlaps | A finding has no entry in `catalogue/threshold-readings.json` (`thresholds.test.ts`) |
| `npm run legal:thresholds:seed` | Adds new threshold findings as `open`; never marks one `read` | — |
| `npm run legal:solver` | Can each rule fire; can each exception hold while its rule fires; does a by-law exception swallow its rule | Any fault (`solverChecks.test.ts`); the command exits 1 on a fault `catalogue/solver-readings.json` does not record |
| `npm run legal:solver -- --changes` | Also, for each rule two consecutive releases word differently, a case whose finding flips | — (a change log, not a fault) |
| `npm run legal:solver -- --emit DIR` / `--axeyum BIN` | Writes every query as `.smt2`; re-decides them with Axeyum's `rules_check` and compares | Axeyum and z3 disagree |
| `npx vitest run src/lib/legal/thresholds.test.ts` | Also every number fact compared with a number has a unit, and every parameter carries its fact's unit | A unit mismatch (`unitProblems`) |
| `python3 -m unittest discover -s scripts/legal-rules -p 'test_import_bclaws*.py'` | The CiviX importers, including an underlined `>`/`<` read as `≥`/`≤` | — |
| `python3 -I scripts/legal-rules/lean-spike/bc_refs.py /path/to/a2aj out.csv --sample 60 sample.csv` | The corpus reference check and a random sample for triage | — (a spike, outside the build) |

To build Axeyum for `--axeyum` (optional, about 15 minutes, outside the repository):
`git clone https://github.com/mjbommar/axeyum && cd axeyum && cargo build --release -p axeyum-solver --features full --example rules_check`,
then pass `target/release/examples/rules_check`.

## Short answer

Lean suits three of the jobs and not the fourth. Under the decisions above, the second job is now done in
TypeScript with recorded readings and a solver (z3, re-checkable by Axeyum), and the others wait.

| Job | Use Lean? | Why |
| --- | --- | --- |
| Check that the law's text is internally consistent: dead references, citations of repealed sections, numbering, enabling authority | Yes, as the proof layer over generated data | Python finds the candidates and Lean records each verdict as a checked theorem. The Lexifina, Canadian and Québec projects all follow this pattern. |
| Check the boundaries in the rule packs: gaps and overlaps at thresholds, exceptions that point at sections not in force | Yes. **This is the best fit for PGMaps.** | These errors sit at the joins between the law and its copies. A pack's numbers are a copy. |
| Model BC taxes and benefits exactly and test them against PolicyEngine, CRA and the statute | Yes, on Lexifina's TaxKernel | Exact arithmetic, cited parameters and proofs over all incomes (no cliffs, bounded marginal rates). |
| Run the screening in the browser (three-valued facts, claims, dated releases) | **No.** Keep the TypeScript engine. | Lean would verify the packs offline. It would not replace the runtime. |

The proof is the smallest part of the work. In every project read, most of the effort went into the generator,
the triage of candidates and honest counting. Those steps do not need Lean. The proof turns each verdict into a
checked record that a reviewer can trust without re-running the Python.

## What the four projects do

| Project | Corpus | Layers | Main lesson |
| --- | --- | --- | --- |
| [lexifina/global-law](https://github.com/lexifina/global-law) and [lean-tax-models](https://github.com/lexifina/lean-tax-models) | The statutes of many countries as a dated git history (one commit per change, dated when it took effect). Tax models for 38, now 202, systems. | A shared TaxKernel (brackets, tapers, credits, rounding), one model per country citing a section for each rule, exact arithmetic, theorems, and harnesses against OECD, government software and open-source calculators | "Fix from the statute, never from the referee." Datasets are registered before use, held-out data is scored at most once per round, and frozen binaries are hashed (`tax/archive/global-tax/TESTING.md`). |
| [richardsondx/lean-canadian-law](https://github.com/richardsondx/lean-canadian-law) | Every federal Act and regulation, English and French (Justice Canada XML) | Structure → reference proofs (`decide` per instrument, exact fault lists) → executable checks (duplicates, EN/FR divergence, plain-text citations) → a pilot rules layer for the Criminal Code and the ITA | The position form of a check lets the kernel finish on the largest Acts. Sampled precision is published for every executable layer (96.7% on 240 citations). |
| [andrewkoumoudjian/lean-qc-law](https://github.com/andrewkoumoudjian/lean-qc-law) | Every Québec statute and regulation (Données Québec XML) | Structure, references, enabling authority, faults, simplification, bill lint, L2 quantity and comparator lift, an L3 executable pilot, and a Catala fiscal layer | Each candidate is triaged into *misread*, *intended* or *fault* before it is counted. L2 boundary faults ("< $5M" and "> $5M" leave exactly $5M undefined) are the cheapest real findings. |
| [hristovassilev/lean-montreal-law](https://github.com/hristovassilev/lean-montreal-law) | The city bylaw catalogue and selected bylaws | Catalogue integrity, article inventories and hand-written rule models (vote thresholds, overlapping fines) | It works from what the publisher really provides. Every proof says what it does not establish. |

## What PGMaps already has

`packages/legal-rules` already covers most of the hard parts of the pipeline for the forestry sources:

* **Sources and dates**: the official CiviX XML, with every section, a SHA-256 of its text, consolidations by
  in-force window (`catalogue/generated/versions/`, 53 files) and BC Laws' point-in-time histories
  (`catalogue/generated/history/`). This is a per-source version of Lexifina's dated git history.
* **Rules**: versioned JSON packs with a citation per rule, exceptions, `sameAs` facts, dated releases and a
  fail-closed five-state evaluator.
* **Readings**: a section-by-section review of 25+ sources (`catalogue/section-review/`) and verified rule quotes.
* **Findings exchange**: LegalKit's `legalkit-findings/v1` format.

When this note was first drafted, three layers were missing: proofs that the packs' own logic is sound, a
corpus-wide reference check, and a tax model. The first is now the threshold, unit and solver checks; the second
is a spike on unofficial text; the third waits until PGMaps needs a calculator.

## Sources for BC, and one constraint

| Source | What it gives | Use |
| --- | --- | --- |
| BC Laws CiviX XML | Official consolidations, point-in-time, tagged structure | The best source. **Its robots.txt disallows every crawler except Googlebot and Bingbot**, and Lexifina's source register marks it "do not fetch with an AI agent". PGMaps' importers are run by a person. For a corpus-wide run, ask the King's Printer for bulk access first and record the rate used, as Lexifina advises. |
| [a2aj/canadian-laws](https://huggingface.co/datasets/a2aj/canadian-laws) (MIT; snapshot 28 Nov 2026) | 572 BC Acts and 1,477 regulations as Markdown, with a `section → text` map | Usable for the corpus-wide structure and reference layers now. It has no tagged cross-references and no history, so citations are found by pattern, as in the Québec project. |
| lexifina/canada-british-columbia-law | A catalogue of bills given Royal Assent, with metadata only and no text (record to 2026-05-28, marked stale) | Change dates for a BC git history |
| CRA T4127 and BC428, BC budget documents, PolicyEngine-Canada | Payroll formulas and tax and benefit calculations | Referees for the tax layer (see below) |

## Proposed pipeline

Each layer writes data first and the Lean shards are generated from that data. Every count in a README comes from
generated files.

**L0. Corpus.** CiviX XML for the PGMaps sources, which you already have. a2aj for everything else until bulk
CiviX access is arranged. Each instrument and version records its hash. Later, one git commit per consolidation,
dated by its in-force start, built from `import_bclaws_versions.py` output.

**L1. Structure and references, corpus-wide.**
Generator (Python) → `BcLaw/Gen/*.lean`, one value per instrument, chunked as `lean-canadian-law` does it.
Each reference carries its target's position. A theorem per instrument states its exact fault list, proved by
`decide`, with no `native_decide`. Classes are `danglingRef`, `refToRepealed` and `authorityInactive` (a
regulation whose enabling sections are all repealed). Triage then sorts every candidate into *misread*,
*intended* (transitional "as it read before its repeal") or *fault*, and measured precision is published.

**L2. Pack soundness (the PGMaps-specific part).**
Each of these is first a check over the packs with recorded readings (decision 2). Exporting each release to Lean
and proving them is the optional research layer (decision 5). For every release:
* threshold families partition their range, with no gap and no overlap at the printed boundaries;
* every rule's and exception's provision exists and is in force across the release's whole date window, in the
  stored consolidation for that window;
* `sameAs` facts agree in type, unit, bounds and choices (the installer already checks this; the proof makes it
  a record);
* each dated release differs from the one before only where a consolidation changed.

The first is built (see **Threshold check** below). The second is next.

**L3. BC tax and benefits model.** Deferred (decision 4). If it is built, it would be written in Catala, or as
`BcTax` on Lexifina's TaxKernel beside their `CaGlobal`, which already models the BC Property Transfer Tax, the
Speculation and Vacancy Tax and the T4127 BC payroll formula. It would cover the
Income Tax Act (BC) ss. 4.1–4.84 (rates, indexing, credits, the BC tax reduction), the BC family benefit
and the climate action credit history. Theorems: marginal rate bounded except where a benefit withdraws, and no
cliff that is not a benefit ending.

**L4. Referees and rounds.** Register the datasets first (CRA T4127, BC428 worked examples, the OECD
Taxing Wages Canada lines, PolicyEngine-Canada grids), freeze, score, and fix only from the statute.

**L5. Findings out.** Each finding becomes a `legalkit-findings/v1` record, which PGMaps and Societyer can show
beside the provision. The threshold check already writes one (`--findings`, below).

## Threshold check

`src/lib/legal/thresholds.ts`, run by `npm run legal:thresholds` (`scripts/legal-rules/check-thresholds.mts`)
and held by `src/lib/legal/thresholds.test.ts`.

For every numeric threshold in every shipped and dated release, it works out which side of the boundary the
rule puts the boundary value itself (`lt`/`gte` put it above, `gt`/`lte` below, mixed operators a gap or an
overlap). It then reads the comparator words the cited provision prints around that number: "less than",
"50 hectares or greater", "at least five years", "≥ 20" in a table cell, "not to exceed the following limits:
… 5%". The cited text is the stored consolidation for the release's window, or the order transcription, and a
list item is read with its chapeau. A threshold agrees when both put the value on the same side. Size-class
tables in `rules/` are checked for gaps and overlaps the same way.

Everything else is one entry per finding in `packages/legal-rules/catalogue/threshold-readings.json`. The test
fails on any finding not recorded. `npm run legal:thresholds:seed` records new findings as `open` and never
marks one `read`, which only a reviewer does, with the reading, who and when. `--findings <file>` writes the
findings as `legalkit-findings/v1`. Each is evaluated at exactly its boundary value, so the trace shows which
comparisons hold there.

**Update, 11 December 2026.** See [Legal release verification](legal-verification.md) for the current
counts and review procedure. Old growth 1.4.0 now raises a separate finding for exactly 50 ha.
The table below describes the original rules.

First run, 9 December 2026: 116 distinct thresholds across 96 releases, 49 agreeing with the printed words.

| Finding | What the law prints | Status |
| --- | --- | --- |
| Robson Valley OGMA orders (Kinbasket 2005, Kiwa-Canoe 2006, North 2006), Objective 1.0(b) | "less than 50 hectares" and "more than 50 hectares", checked against the signed PDFs by Claude (an AI model), not yet by a person. The "more than" lines were missing from the transcriptions and have been added. | An OGMA of exactly 50 ha is on neither side, so the rules return *condition not triggered* at 50 and *review required* at 49.9 and 50.1. Open: which notice applies at 50 ha is a reading of the order, not something the pack can fix. |
| 2004 Prince George biodiversity order, Table 7 (`classLimitsHa`) | "<50, 51–100, 101–1,000, >1,000 ha" | Gaps at [50, 51) and (100, 101). `analysis.ts` reports a patch there as unclassified. Open. |
| FPPR s. 52 (1) minor tenure riparian basal area | B.C. Laws printed the Column 2 cells as ">20" and ">10" until the 2018 consolidations, then "≥ 20" and "≥ 10" | Settled from the sources the owner downloaded on 2026-12-09: the signed OIC 17/2004 (p. 34) prints ≥; the Gazette HTML encodes it as an underlined ">" that plain text loses; B.C. Reg. 580/2004 replaced only s. 52 (2). Releases 1.3.2014063001 and 1.3.20180101 read ≥ and are right; 1.3.20140630 is superseded. A person still marks the reading. |
| FPPR s. 86.1 (3) small-cutblock exception | "a cutblock of less than 1 ha" and "the combined area … exceeds 1 ha" | The exception's own words agree with the rule (`lt`). The proviso is a separate fact. Open, for a reviewer to mark read. |
| Mackenzie OGMA tiers | "less than 50 hectares" / "50 hectares or greater" | Agrees. (An earlier note here said "under 50 / over 50". That was wrong.) |
| 60 thresholds whose cited text does not print the number with comparator words | Mostly table widths (riparian zones) and periods worded "for a period of 60 days" | A work queue. Some point at a citation gap: FPPR s. 65 adjacency cites 65 (2)–(3), but the 40 ha and 60 ha limits are printed in s. 64 (1). Crown-grazing `permanent-grazing-opening` 1.1.0 cites FRPA s. 29, which prints none of its 1 ha, 2 ha or 5% values; they come from FPPR s. 46.11 (2), which 1.2.0 and later already cite in the small-openings exception. |

This is item 2 of the plan as well ("check that each threshold is still printed in the law"): a number the
cited text stops printing becomes an unrecorded finding the next time the law is imported.

## PolicyEngine-Canada support

[PolicyEngine](https://www.policyengine.org/ca) (`policyengine-canada`) would serve in two directions:

1. **As a referee** (L4). A household grid is run through `policyengine_canada.Simulation` and through `BcTax`,
   and every line is compared. A disagreement points at something to check. Reading the statute settles it.
2. **As something to fix upstream.** Its parameters are dated YAML with references, so a `BcTax` parameter with a
   cited section can produce a corrected parameter file and a test for a pull request. The parameter format is
   also the OpenFisca timeline format that `packages/legal-rules/README.md` already plans to borrow.

### Spike results (policyengine-canada 0.99.2, run 9 Dec 2026)

`scripts/legal-rules/lean-spike/pe_bc_referee.py`, with BC taxable income passed directly:

| BC taxable income, 2026 | PE `bc_income_tax_before_credits` | Same income on T4127 Jan-2026 brackets | PE − T4127 |
| ---: | ---: | ---: | ---: |
| 40,000 | 2,024.00 | 2,024.00 | 0 |
| 60,000 | 3,482.95 | 3,290.42 | +192.54 |
| 110,000 | 8,199.68 | 7,400.03 | +799.64 |
| 200,000 | 21,966.94 | 19,997.07 | +1,969.87 |
| 300,000 | 41,464.57 | 38,071.90 | +3,392.67 |

PolicyEngine returns identical figures for 2022, 2025 and 2026. Its `bc/tax/income/rate.yaml` has one entry,
dated 2022-01-01, so the brackets (43,070 to 227,091) are never indexed. The T4127 figures are the table carried
in Lexifina's `CaGlobal/Cover.lean` (`srcProvince26`).

Read against the Act (a2aj snapshot of 28 November 2026; drafts in `docs/bc-law-upstream-drafts.md`):

* **Indexing, confirmed from the statute.** s. 4.52 (2) adjusts every dollar amount in s. 4.1 (1) each year by
  the BC CPI. s. 4.52 (4.25) then freezes them for 2027 to 2030. PolicyEngine indexes neither.
* **Climate action tax credit, confirmed.** s. 8.1 (3) pays only for months specified for taxation years
  before 2024. The Climate Action Tax Credit Regulation, B.C. Reg. 135/2008, prescribes \$447/\$223.50/\$111.50
  for 2022 and \$504/\$252/\$126 for 2023, with thresholds of \$39 115/\$50 170 and \$41 071/\$57 288.
  PolicyEngine holds only the July 2022 values (two of them mistyped as 193.4) and no end date.
* **Pennsylvania reference, confirmed** in `bc_taxable_income.py`. Income Tax Act (BC) s. 1 (1) takes
  *taxable income* from the federal Act.
* **The lowest rate is 5.6% from 2026, confirmed.** S.B.C. 2026, c. 5, s. 37 (2026-5-37) replaced 5.06% in
  s. 4.1 (1) (a), in force 1 January 2026 (Royal Assent 16 April 2026, retroactive). s. 38 raised the s. 4.301
  tax reduction credit from \$436 to \$690. Checked against Bill 2 as passed, the BC Laws point-in-time history
  and table of legislative changes the owner downloaded on 2026-12-09. PolicyEngine and the January T4127 still
  use 5.06%; the July payroll guide withholds a prorated 6.14% for the rest of the year. Added to draft 1.

## Solver checks (L3)

**Update, 11 December.** The [updated legal checks](legal-verification.md) supersede
the original comparison counts below. The solver now checks both outcomes and the effect of each
fact, then replays examples through the evaluator. Run `npm run legal:date -- YYYY-MM-DD` separately
to check the stored dates for a review.

`npm run legal:solver` (`src/lib/legal/solverChecks.ts`, `scripts/legal-rules/check-solver.mts`) compiles
every release to QF_LRA: a boolean fact is a Bool, a number fact a Real within its min and max, a choice fact
one Bool per choice with exactly one true. It asks, for answered cases:

| Question | Expected | A fault means |
| --- | --- | --- |
| `fires`: can scope ∧ when hold? | sat | the rule can never raise a finding |
| Can the trigger stay off (`quiet`)? | sat | every fully answered case raises it |
| Can one answer change the trigger or the standing of a claimed exception (`sensitive`)? | sat for at least one relevant output | changing the input has no effect on either output |
| `supportable`: can an exception's conditions hold while its rule fires? | sat | a claim of it is always "not supported" |
| `swallowed`: can a by-law exception fail while its rule fires? | sat | the exception excuses every finding, so the rule never reaches a reviewer |
| Does a case valid in both releases flip the trigger (`changed`, with `--changes`)? | either | a change log with a concrete example for the reviewer when one exists |

Result on 9 December 2026: 1,620 queries over 96 releases (1,327 rules, 147 exceptions with conditions),
**no faults**. With `--changes`, 52 rules changed between consecutive releases, each with a case that flips.
One shows the method working: between FPPR 1.3.20140630 and 1.3.2014063001 the only basal-retention case that
flips is `basal-pct` = exactly 10 (W3 wetland), the ">" versus "≥" reading the signed order settled. Dated
releases are compared within their own line, in window order. Every number fact compared with a number has a
unit, and every parameter carries its fact's unit (`unitProblems` in `src/lib/legal/thresholds.ts`, tested).

z3 (`z3-solver`, WebAssembly, a dev dependency only) decides the queries. `--emit DIR` writes each as a
`.smt2` file; `--axeyum BIN` runs Axeyum's `rules_check` over them and compares. The check exits 1 on a
fault that `packages/legal-rules/catalogue/solver-readings.json` does not record (none exists yet; a reviewer
adds an entry, keyed `<pack>:<rule>[:<exception>]:<question>`, only for a fault that is the law's own).
`src/lib/legal/solverChecks.test.ts` runs the shipped releases and broken test packs.

### Axeyum: tried, and kept outside

Built from source (commit 5a9a7018, 9 November 2026; `cargo build --release -p axeyum-solver --features full
--example rules_check`, about 15 minutes, a 44 MB binary). On the 1,620 PGMaps queries it agrees with z3 on
every answer and re-checked every model (all are sat). On deliberately broken test packs it certified each
unsat: Farkas certificates for the impossible rule and the dead and swallowing exceptions, a term-level proof
for the contradictory choices, and an LRA proof that two differently written releases raise the same findings.

Why not fork it or make it the framework:

* **What Axeyum is.** A general solver and proof stack: 27 Rust crates, about 2 million lines, a 950 MB
  source tree, version 0.1.0, unreleased, one author. Its law part is about 1,000 lines of Python
  (`uscode_lift.py`, `rules_ir.py`) and one real-statute pack, opened as work in progress on 9 November
  2026. A fork would mean maintaining a research SMT solver to get ideas PGMaps already has.
* **Its rule model is smaller than ours.** `rules.json` is two-valued facts and expressions over one
  section. PGMaps needs what its engine already does: unanswered facts, review rather than verdicts,
  exceptions that wait on a named decision-maker, claims, evidence, and dated releases with source windows.
* **It cannot run in the app.** PGMaps evaluates in the browser in TypeScript. Axeyum's WebAssembly build
  covers scalar bit-vectors (QF_BV); these questions are linear real arithmetic.
* **Its gates map onto checks PGMaps has:** Anchor ≈ the verbatim-quote check, Literal ≈ the threshold check
  (now with units), Reference ≈ the corpus reference check. Dependency (every fact a rule reads is defined) is
  enforced by `parsePack`.

What PGMaps takes from it: an expected answer for every question, unsat answers that carry a certificate,
and an honest `unknown`. Because the queries are plain SMT-LIB, Axeyum (or cvc5) can re-check them at any
time without any coupling. Revisit if Axeyum publishes a crate or an npm/WebAssembly build with linear
arithmetic, or if someone outside the project needs a certificate rather than a test result.

## Corpus reference check (L1) on a2aj

`scripts/legal-rules/lean-spike/bc_refs.py` over 564 BC Acts (Python only, no Lean).

The first pass counted 34,684 internal citations and 3,710 citations of other Acts by name, and left 1,435
candidates. Reading the forestry ones showed why triage is needed: FRPA s. 140.2's "sections 47.1 and 47.2" are
in the Administrative Tribunals Act its chapeau names, and Forest Act ss. 1, 109 and 280 cite sections "as they
read immediately before their repeal".

The check now decides which instrument a citation points into before counting it. It reads, in order: a
named Act; "that Act"; a list's chapeau ("the following provisions of the Administrative Tribunals Act …:");
inline lists; "the X Act except sections …"; the federal Act; and other instruments (agreements, regulations,
appendices printing an agreement's own numbering). Citations inside quotations, "the reference to section …",
repeal powers, earlier revisions ("the Insurance Act, R.S.B.C. 1979") and transitional wording are classed
*intended*. a2aj keys a repealed run ("60-60.95 [Repealed 2021-38-34.]") by its two ends only, so a section
inside a run counts as repealed, not missing.

Result: 163 candidates (98 missing, 65 repealed), from 1,435. A random sample of 60, read by Claude (an AI model) and not yet checked by a person
(`scripts/legal-rules/lean-spike/bc-refs-sample-2026-12-09.csv`):

| Verdict | Count | Examples |
| --- | ---: | --- |
| Misread by the finder | 30 | Unmarked "section 326 ;" lists under another Act's chapeau, "of the Code", "section 51 (2) and (3), of the Security Services Act", revision citations past the tail cut, table cells of federal provisions |
| Intended | 15 | Great Bear Rainforest Act reading repealed Forest Act s. 60.x for old deletions (kept by Forest Act s. 280), licences "entered into under" former sections, spent commencement and validation, Insurance (Vehicle) Act s. 93.1 citing Motor Vehicle Act s. 226 "as it then was" |
| Fault, checked against CiviX | 13 | Motor Vehicle Act ss. 67, 224; Trustee Act s. 15 (University Act, University Foundations Act); Railway Act ss. 29, 31; Land Title Act s. 265; SCBCTA s. 204 (twice); Health Authorities Act s. 19.7; Clean Energy Act s. 31; Agricultural Land Commission Act s. 16; Vancouver Charter s. 562 |
| Plausible fault, unofficial text only | 1 | Logging Tax Act s. 2.1 citing BC Income Tax Act s. 15, "[Repealed 2000-15-15.]" in a2aj; the official BC ITA was not in the download |
| Unknown | 1 | A section absent from a2aj that may not be in force yet |

So **half the remaining candidates are still finder misreads**, well short of the ≥95% precision bar
`lean-canadian-law` set. The sample also measures the finder on the same data it was tuned on, so a fresh
sample (or the regulations as a holdout) is the honest score once the listed patterns are fixed. Every fault but one is now
checked against the official CiviX XML for the 15 Acts the owner downloaded on 2026-12-09: the target is
repealed in CiviX and the citing section is in force and still names it. Checking moved one candidate to
*intended* (Insurance (Vehicle) Act s. 93.1 says "as it then was"). One is odd enough to ask about: CiviX
prints Vancouver Charter "562. [Repealed 1953-55-562 (5).]", a note that cites the Charter itself, while the
Housing Supply Act (2023) lists "section 562 (1) [Council powers respecting official development plan]".
Either the 2023 list is stale or the consolidation mislabels s. 562; the King's Printer email asks. These
checks were made by Claude (an AI model) and still need a person before any finding goes out.

The a2aj text also differs from CiviX in shape. Compared with PGMaps' official copies of 17 Acts, every section
CiviX prints is in a2aj except repealed runs, which a2aj keys by their end points, and the Park Act's schedule.

## Phased plan

1. **Done: pack soundness, as a TypeScript check.** The threshold check above, its readings file and its
   LegalKit export. Next: a reviewer reads the open entries, starting with the Robson Valley 50 ha tier, Table 7
   and FPPR s. 52 (1) (now settled from the signed order; it needs only a person's mark). Add the missing
   citation (FPPR s. 64 for adjacency) and the in-force check: every cited provision exists across its release's window.
2. **Done: solver checks (L3).** Above. Next: run `--changes` when a release is cut and keep the flipping
   cases with the release notes; add Axeyum's re-check to a scheduled job only if a certificate is wanted.
3. **Corpus references (L1).** Fix the misread patterns the sample lists, draw a fresh sample, and publish the
   precision. Move to CiviX if bulk access is granted. A finding goes out as `legalkit-findings/v1` only once it
   is checked against the official text.
4. **PolicyEngine-Canada.** The owner decides whether to file the three drafts in `docs/bc-law-upstream-drafts.md`.
   A calculator of our own (Catala or TaxKernel) only if PGMaps needs one.
5. **Dated history.** A BC git history from the stored consolidations, so "what did FPPR say on date X" becomes a
   lookup shared by the packs and the checks.

## Limits

A proof is only as good as its statement. A model of a law is one reading of it. The a2aj text is unofficial,
and every finding must be checked against the official consolidation for its date. The L1 counts above rest on
a sample of 60 read by Claude (an AI model), with the faults checked against CiviX XML the owner downloaded, and
no person has checked them yet. A solver answer is only about the pack as written: "no faults" means no rule is
impossible and no exception is dead or all-excusing, not that a rule reads the law correctly. This repository is
not an official consolidation.
