# PGMaps legal rules & Prince George forestry objectives (draft)

This package is a **source-backed, versioned advisory screening prototype**, not a determination
that any harvesting is permitted or lawful. The [block planner](../../docs/forestry-patch-scenarios.md) runs the [versioned JSON packs](FRAMEWORK.md) from this package.
Design date: 2026-11-22. Before production, have an experienced BC forestry/legal reviewer
validate applicability, amendments, exemptions, mapped orders, and all GIS facts.

## Framework decision

* **Canonical**: PGMaps legal-rule JSON Schema + explicit source/evidence/temporal metadata.
* **Browser runtime**: `engine/evaluate.ts` evaluates typed predicates, scope, unknown evidence and date coverage. The original §64 fixture also has json-rules-engine and ZEN adapters.
* **Use for visual authoring/review**: GoRules ZEN/JDM decision-table graphs (open-source
  engine; integration in a future UI). Never copy legal interpretation solely from a
  decision-table cell: source metadata lives in canonical JSON.
* **Borrow from OpenFisca**: historical parameter timelines, period-sensitive results,
  separate numeric parameters and formulas. Do NOT ship the Python OpenFisca runtime in
  PGMaps. Source-as-of checks are not effective-from dates.
* **GIS**: use PGMaps' existing Turf/JSTS, spatial indexing, BCGW/RESULTS/VRI adapters;
  compute verified facts (NAR, retained area, adjacency, forest age) **before** invoking
  any rule engine. Rule engines should never run arbitrary code from downloaded orders.

## Scope / what is actually complete

| Source | Text stored? | Executable? |
| --- | --- | --- |
| FRPA, FPPR, GAR, RPPR, Forest Act, Land Act, Range Act, IPMA and the other catalogued BC Acts | Every section, from CiviX XML (`catalogue/generated/`) | FPPR §§4.33–92.1, with the §64(2)–(4) exceptions, the §65(3) green-up test, §43.1 and §52(2) (`bc.fppr` 1.3.0, its exceptions listed on each rule; 1.1.0 and 1.2.0 kept for earlier reviews); FRPA §§3, 10, 15.1, 20.22, FPPR §§14, 34.2, 34.5 and Forest Act §§52.02, 52.05, 117, 209, 215 (`bc.forest-permits` 1.2.0; 1.0.0 and 1.1.0 kept); FRPA §§2.35, 2.36, 2.38, 2.44, 2.46, 2.47, 20.21 and FPPR §§4.11, 4.12, 4.33, 4.34, 4.36, 4.59 for a block in a forest landscape area (`bc.forest-operations` 1.0.0); FRPA §29, Land Act §§11–17, Range Act §§1, 3, RPPR §44 and FPPR §46.11 (`bc.crown-grazing` 1.2.0, its §44(3) purposes and §46.11 tolerance listed as exceptions; 1.0.0 and 1.1.0 kept); GAR §7 and FPPR §§1.1, 9.2 (`bc.omineca.visual-quality`); FPPR §§55–57, 72, 73 and the "fish stream" definition limb by limb, per stream crossing, with §56(3), §12.31, §4.51 and §2(3) as exceptions (`bc.fppr-crossings` 1.0.0) |
| Private Managed Forest Land Act, its Regulation, Council Regulation and Council Matters Regulation; Woodlot Licence Planning and Practices Regulation; Mines Act | Every section, from CiviX XML | What land a block is on and which law reaches its harvest: FRPA §§1, 53, WLPPR §2, FPPR §1, PMFLA §§1, 3, 45, Forest Act §§1, 84, 85, 94 (`bc.land-status` 1.1.0; 1.0.0 kept); the Council Regulation's §§3, 13–17, 20, 27–31 and the PMFL Regulation's §§5, 7, 8 on private managed forest land (`bc.private-managed-forest` 1.0.0); Mineral Tenure Act §§14, 16, Mines Act §§1, 10 and Forest Act §§47.5, 48, 49 for a mineral title or a road pit (`bc.mineral-tenure` 1.0.0); WLPPR §§2(4)–(6), (9), 8(3), 11, 13, 24, 25, 36–40, 44, 48, 50, 52, 53, 55, 78(1), 79(1) for a woodlot licence holder's block, each read through the plan's alternative performance requirements (`bc.woodlot-practices` 1.0.0) |
| Water Sustainability Act and Water Sustainability Regulation | Every section, from CiviX XML | Act §11 and Regulation §§37–39, 44: the authority each change in and about a stream rests on, the §39(2) forest route, §39(1)'s culvert, bridge, ford and winter crossing conditions, and the habitat officer's notice and terms, per stream crossing (`bc.water-crossings` 2.0.0; 1.0.0, answered once for the block, kept); whether the block changes a stream and its crossings are listed (`bc.block-crossings` 1.0.0) |
| Prince George TSA biodiversity order, 2004, and its 2005 policy | Transcribed provisions (`catalogue/orders/`) | Objective C's trend of the distribution as a whole, D.1–D.5 and E (`bc.pgtsa.biodiversity` 1.3.0; earlier releases kept); Objectives A and B in the old-forest module |
| 2006 Omineca ADA/SRA order | Transcribed | Parts A–E and II (`bc.crown-grazing`) |
| Dome/Slim, Humbug, Mackenzie 2010 OGMA and Ancient Forest OGMA orders; the three Robson Valley landscape unit orders (2005, 2006); Mugaha Marsh; Obo River and Fox | Transcribed | `bc.omineca.old-growth` 1.3.0 (1.0.0–1.2.0 kept) |
| Provincial non-spatial old growth order, 2004 | Transcribed, with Appendix 1 Table 1 (852 landscape units), Tables 1–4 and Appendix 3 as data (`rules/bc/provincial/`) | `bc.omineca.old-growth` 1.3.0 (`nsog-old-retention`, where no later order sets old forest objectives) |
| Policy and letters: the 2022 district managers' letter of expectations (COFAs), the 2017 CEF old growth assessment protocol, the 2005 Prince George TSA implementation policy, the 2004 grazing policy, the Crown land reserves policy | Transcribed where read (`catalogue/orders/`) | Never a rule's legal basis: read beside a finding as its `context` (`src/lib/legal/sourceKinds.ts`) |
| Mackenzie non-spatial biodiversity order, 2008, amended 2010 | Transcribed | `bc.mackenzie.biodiversity` 1.0.0 (targets read by the reviewer) |
| Prince George and Fort St. James VQO orders, the 2006 Bobtail Lake variance and the scenic area order | Transcribed | `bc.omineca.visual-quality` 1.0.0 (the scenic area order is text only) |

Every section of every source above, and of the Water Sustainability Act and Regulation, the Agricultural Land Commission Act and its use regulation, the Park Act, the Ecological Reserve Act, the Environment and Land Use Act and the Mineral Tenure Act, was read on 27 November 2026 and recorded in `catalogue/section-review/`: what it bears on, whether a rule really tests it, the gap, and its topics from the shared vocabulary in `catalogue/topics.json`. Each order and policy in `catalogue/sources.json` names the sections it is made under (`enabling`) and the natural resource districts it covers (`areas`). `/dev/legal-rules` shows it as the **Law coverage** map; see [the planner contract](../../docs/forestry-patch-scenarios.md), **The law behind a finding**. That reading supersedes `catalogue/interpretation-backlog.json`, which is kept as it was written.

The CiviX API supports full statute/regulation XML and the King's Printer Licence permits
reuse subject to required attribution, accuracy, currency, and non-endorsement notices.
Always obtain fresh official XML and preserve a content hash. For multi-document legal
texts, do not accept a suspiciously small section count as "complete"; inspect CiviX's
document-specific `_multi` retrieval options. Local forestry orders and their replacements
do NOT come automatically from the BC Laws consolidated regulation index.

## Layout

* `catalogue/sources.json`: canonical sources, URLs, consolidation-as-of markers
* `catalogue/priority-provisions.json`: selected review priorities (not exhaustive)
* `catalogue/generated/*.sections.json`: generated whole-document section index, if run
* `rules/bc/*.json`: reviewed or draft rule definitions
* `rules/bc/prince-george/*.json`: published order tables, scope and alternatives
* `schemas/*.json`: document contracts; add Ajv validation at import/promotion time
* `parameters/bc/*.json`: as-of observations and eventual legal timelines
* `adapters/json-rules-engine/*.json`: native JSON condition/event example
* `adapters/zen/*.jdm.json`: actual GoRules graph format (input, decision table, output)
* `adapters/openfisca/*.yaml`: timeline template, intentionally unpopulated pending historical research
* `src/screen.mjs`: independent, deterministic guard/evaluation logic (not an authorization engine)
* `tests/`: case-based tests; separate optional real-engine adapter test

## Get **every section heading** from BC Laws

Run from the PGMaps repository root using Python 3.10+:

```sh
python3 scripts/legal-rules/import_bclaws.py --source bc.frpa
python3 scripts/legal-rules/import_bclaws.py --source bc.fppr
python3 scripts/legal-rules/import_bclaws.py --source bc.gar
python3 scripts/legal-rules/import_bclaws_versions.py --source bc.fppr --history --cache /path/outside/the/repo
python3 scripts/legal-rules/import_bclaws_versions.py --source bc.fppr --store 2016-12-31 --cache /path/outside/the/repo
python3 -m unittest discover -s scripts/legal-rules -p 'test_*.py'
npx vitest run packages/legal-rules/tests
```

The importer uses official CiviX XML, not HTML scraping, and emits **every section**
(with its section number, title, hierarchy and normalized-text SHA256). This supports
change detection and provision-by-provision extraction queues. It does **not**
automatically turn legislative language into executable obligations.

`import_bclaws_versions.py` stores the law as it stood earlier: `--history` indexes BC Laws'
archived consolidations of a source (`consol<N>` for Acts, `loo<N>` for regulations) and the
change dates its point-in-time record lists, and `--store` writes one consolidation whole to
`catalogue/generated/versions/`, named by the dates its text was in force. Dated releases built
from `dated/` read those versions; see [the planner contract](../../docs/forestry-patch-scenarios.md),
**The law as it stood on an earlier date**. Short FPPR versions with no matching XML
consolidation can be stored by `import_bclaws_pdf_versions.py` from a whole official
point-in-time PDF. The captured PDF checksum, complete extracted text and printed
period are kept; separately labelled future amendments are never indexed as active
sections. No importer stitches the point-in-time site's "BEFORE" fragments into law.

For a dated replay of private back-test cases, see **Replay externally held permit
and harvest cases** in [FRAMEWORK.md](FRAMEWORK.md).

For offline testing, pass `--xml /path/to/snapshot.xml --min-sections 1`; never
describe a tiny fixture as an indexed complete statute.

For real GoRules + json-rules-engine execution, use an isolated local install:

```sh
cd packages/legal-rules
npm install
npm run test:engines
```

The parity test runs the actual ZEN and json-rules-engine modules against the original §64 fixture.

## Legal-screen semantics and evidence

The original `src/screen.mjs` adapter fixture tests FPPR §64(1) for a non-minor-tenure agreement
holder **in the Omineca Forest Region**, using **net area to be reforested**, not a
gross cutblock polygon. 60 ha is a screening threshold only. The regulation gives
three materially different pathways in §64(2)–(4); recording a claimed exception
produces `exception_review_required`, not approval. `not_applicable` means THIS
screen is out of scope, not that forestry operations are permitted.

Use a five-state, fail-closed API: `indeterminate`, `not_applicable`,
`within_threshold_only`, `review_required`, `exception_review_required`.
Never output a generic green "compliant" badge. A historic assessment date must
have its own verified legislative consolidation and order snapshot. The present
pilot deliberately accepts only `legalAsOf=2026-11-17`.

The order's Table 3 old-forest percentage is measured over the relevant Crown
Forest Land Base, and Table 6 interior percentage applies to the *required old
forest*, not the whole landscape. Table 7 is an objective to **demonstrate a trend**
in young-forest patch distribution by NDU sub-unit and historic forest district.
It is not a new maximum cutblock-size table. The included patch-distance metric is
only an advisory comparison, not the legal definition of meeting the objective.
Table 7 prints under 50, 51–100, 101–1,000, and over 1,000 ha; treatment of exact
boundary values must be validated before classification.

The order says it ceases to apply in areas superseded by a new old-forest order.
Before any site assessment, spatially resolve and date-check the currently
applicable orders, protected area data, FSP/FOP approvals, tenure, First Nations
requirements and other provincial/federal legislation. The 2005 guidance contains
multi-stage patch buffering. The planner models it from the packaged parameters. See [method and validation limits](../../docs/forestry-patch-scenarios.md).

## Next steps before production

1. Run CiviX importer for every statute/regulation; review retrieval counts,
   document IDs, historical point-in-time amendments, and current applicability.
2. Inventory all Prince George-specific legal orders and their geometry, including
   non-public/sensitive wildlife features; do not copy restricted layers.
3. Legally review FPPR §§64–66 and all parts of the 2004 order; add fixtures for
   exceptions, null fields, spatial false positives and site-specific supersession.
4. Add signed rule releases, evidence provenance and test fixture replays.
5. Validate outputs against historical reporting units and independent GIS runs before operational use.

## Sources and attribution

* [FRPA](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02069_01)
* [FPPR](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004)
* [Government Actions Regulation](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/582_2004)
* [Prince George TSA 2004 order with 2005 policy](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/omineca-region/princegeorge-biodiversity-order/princegeorge_tsa_fpc_20oct2004.pdf)
* [CiviX document API](https://www.bclaws.gov.bc.ca/civix/template/complete/api/API_document.html)
* [King's Printer Licence – British Columbia](https://www.bclaws.gov.bc.ca/standards/Licence.html)
* [GoRules ZEN JDM](https://github.com/gorules/zen/blob/master/test-data/table.json)
* [json-rules-engine](https://github.com/CacheControl/json-rules-engine)
* [OpenFisca effective-dated parameters](https://openfisca.org/doc/coding-the-legislation/legislation_parameters.html)

These materials contain information that has been derived from information originally made
available by the Province of British Columbia at: http://www.bclaws.gov.bc.ca and this
information is being used in accordance with the King's Printer Licence – British Columbia
available at: https://www.bclaws.gov.bc.ca/standards/Licence.html. They have not, however,
been produced in affiliation with, or with the endorsement of, the Province of British
Columbia and THESE MATERIALS ARE NOT AN OFFICIAL VERSION.
