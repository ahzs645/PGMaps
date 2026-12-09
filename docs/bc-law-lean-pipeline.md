# BC law in Lean: what the Lexifina method would add to PGMaps

Draft, 9 December 2026. This note compares the published Lean law projects with the PGMaps legal-rules
pipeline. It proposes a pipeline for British Columbia law and records two spikes run on real data. Nothing here
is a legal opinion.

## Short answer

Lean suits three of the jobs and not the fourth.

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

Three Lean layers are missing: proofs that the packs' own logic is sound, a corpus-wide reference check, and a
tax model.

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
A script exports each pack release (`packs/*.json`) to Lean, and the following are proved for every release:
* threshold families partition their range, with no gap and no overlap at the printed boundaries;
* every rule's and exception's provision exists and is in force across the release's whole date window, in the
  stored consolidation for that window;
* `sameAs` facts agree in type, unit, bounds and choices (the installer already checks this; the proof makes it
  a record);
* each dated release differs from the one before only where a consolidation changed.

These are found where the law's copies meet. Two candidates are already in the packs' own sources:
* The 2004 Prince George biodiversity order's Table 7 prints "<50, 51–100, 101–1,000, >1,000 ha", and
  `2004-biodiversity-order.json` notes that boundaries are unresolved. A 50.5 ha patch falls in no class.
* The Omineca OGMA orders cover "an OGMA under 50 ha" and "one over 50 ha". An OGMA of exactly 50 ha is in
  neither tier (`rules/bc/omineca/old-growth.json`). The Québec project counts this kind of gap as an L2 fault
  (`N-1.1, a. 82`).

**L3. BC tax and benefits model.** `BcTax` on Lexifina's TaxKernel, alongside their `CaGlobal`, which already
models the BC Property Transfer Tax, the Speculation and Vacancy Tax and the T4127 BC payroll formula. Add the
Income Tax Act (BC) ss. 4.1–4.84 (rates, indexing, credits, the BC tax reduction), the BC family benefit
and the climate action credit history. Theorems: marginal rate bounded except where a benefit withdraws, and no
cliff that is not a benefit ending.

**L4. Referees and rounds.** Register the datasets first (CRA T4127, BC428 worked examples, the OECD
Taxing Wages Canada lines, PolicyEngine-Canada grids), freeze, score, and fix only from the statute.

**L5. Findings out.** Each verified finding becomes a `legalkit-findings/v1` record with its Lean declaration
name. PGMaps and Societyer can then show it beside the provision.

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
in Lexifina's `CaGlobal/Cover.lean` (`srcProvince26`). Before this is reported upstream, confirm the 2025 and 2026
thresholds against the Income Tax Act (BC) s. 4.1 and its indexing provision. T4127 is a payroll publication.

Two more candidates turned up in the same files, both unconfirmed:
* `bccatc/amount.yaml` pays the climate action tax credit at its July 2022 amounts with no end date. Check
  Income Tax Act (BC) s. 8.1 as amended for when the credit stopped.
* `bc_taxable_income.py` cites a Pennsylvania PA-40 instruction PDF as its reference.

## Spike: the L1 reference layer on a2aj

`scripts/legal-rules/lean-spike/bc_refs.py` over 564 BC Acts (Python only, no Lean yet):

* 34,684 internal "section N" citations: 33,249 resolve, 1,280 name no section and 155 name a repealed section.
* 3,710 citations of another BC Act by name: 3,582 resolve, 88 name no section and 40 name a repealed section.
  A further 622 name an Act outside the BC corpus (mostly federal) and 1,385 depend on context ("of that Act").

These are **candidates, not faults**. A hand reading of the forestry ones shows why triage is needed:
* FRPA s. 140.2 "sections 47.1 and 47.2" and "section 59.1" refer to the Administrative Tribunals Act named in
  the chapeau. That is a misreading by the finder.
* Forest Act ss. 1, 109 and 280 cite sections "as they read immediately before their repeal". Those citations
  are intended (transitional).
* Treaty Acts (Nisg̱a'a, Tsawwassen, Maa-nulth) cite the agreement's own numbering.

Context resolution in the Québec style (chapeau, "that Act", enabling Act, "as it read before") is the next
piece of the generator. The precision goal is the ≥95% bar that `lean-canadian-law` set.

## Phased plan

1. **Pack soundness (L2)**. Export the packs to Lean, add the partition and in-force theorems, and
   triage the 50 ha and Table 7 boundaries with a reviewer. This needs no new data and gives findings the planner
   can use directly.
2. **Corpus references (L1)** on a2aj: generator, triage and Lean shards. Switch to CiviX if bulk access is
   granted.
3. **BC tax (L3/L4)** on TaxKernel with the PolicyEngine harness. Open the PolicyEngine issues once each is
   confirmed against the statute.
4. **Dated history.** A BC git history from the stored consolidations, so "what did FPPR say on date X" becomes a
   lookup shared by the packs and the proofs.

## Limits

A proof is only as good as its statement. A model of a law is one reading of it. The a2aj text is unofficial,
and every finding must be checked against the official consolidation for its date. The L1 counts above are an
untriaged first pass. This repository is not an official consolidation.
