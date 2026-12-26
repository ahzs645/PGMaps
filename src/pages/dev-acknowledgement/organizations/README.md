# Organization acknowledgement database

One JSON file per organization in this folder. Files are **auto-discovered** by
`index.ts` (`import.meta.glob('./*.json')`), so adding an org = dropping a
`<id>.json` here. No index edits, no code changes.

The records do two jobs on `/dev/acknowledgement`:

- **Local governments answer for a place.** `../localGovernments.ts` joins every `municipality` and
  `regional-district` record to its legal boundary by name, reads what its `statement` claims, and
  adds it to the relationship graph. A confirmed address inside the boundary then gets that
  statement, its Nations and its source.
- **Everything else is an example to compare with**, listed under “What others say” and beside
  a location when a site is within 10 km.

Every municipality and regional district in the boundary files has a record. Where no acknowledgment
was found, the record says so (`statementKind: "not_found"`) and `note` says what was read.

## Statement storage

Each organization record can store both the extracted facts used by the
comparison engine and the organization's own acknowledgement wording:

- the **facts** — which Nations they name, where their sites are, how they frame it;
- the **`sourceUrl`** — the official page where the wording was found; and
- the optional **`statement`** — the acknowledgement wording or a short note about
  the wording.

When adding or updating `statement`, keep `sourceUrl` pointed at the official
source so the wording can be checked later. `note` remains a short factual
summary for the UI; use `statement` for the actual acknowledgement text or
wording-specific notes.

## Schema (`OrgRecord`, see `index.ts`)

```jsonc
{
  "id": "kebab-case-id", // filename must be "<id>.json"
  "name": "Full organization name",
  "sector": "university | college | … | municipality | regional-district", // full list in index.ts
  "framing": "single_specific | per_campus | regional | mixed",
  "regionName": "Optional region used when Regional is selected",
  "acknowledges": ["Nation A", "Nation B"], // institution-wide union of Nations named (facts)
  "sourceUrl": "https://…", // official acknowledgement page
  "note": "Short factual summary for the comparison UI.",
  "statement": "Official acknowledgement wording, excerpt, or wording note.",
  "statementKind": "exact_statement", // exact_statement | exact_excerpt | not_found
  "statementBasis": "plan_text", // optional: plan_text | draft | minutes
  "statementCaveat": "From the Official Community Plan, not a formal acknowledgment.",
  "sourceDate": "2026-05", // optional: date on the source
  "retrieved": "2026-12-22", // optional: when it was last read
  "territoryOf": ["Nation A"], // optional: see below
  "pattern": "located_on", // optional: short structural label, see below
  "campuses": [
    {
      "name": "Campus / site name",
      "latitude": 0,
      "longitude": 0,
      "acknowledges": ["Nation A"],
      "sourceUrl": "https://…",
    },
  ],
}
```

### Field guidance

- **`framing`** — pick by how the org words it:
  - `single_specific` — one site, names specific Nation(s).
  - `per_campus` — distinct campus-by-campus acknowledgements (e.g. UBC, SFU).
  - `regional` — broad "First Nations across BC / the region", names no specific Nation (e.g. most Crown agencies). Put `acknowledges: []` (or only people-groups), keep one representative campus point.
  - `mixed` — broad institution-wide wording **plus** campus specifics (e.g. UNBC, VIU).
- **`acknowledges`** (org level) — the union of Nations named across sites. Use the names the org uses; common English names are fine (the engine fuzzy-matches).
- **`campuses[].acknowledges`** — the Nation(s) for that specific site. For `regional` orgs this is usually `[]`.
- **`campuses[].sourceUrl`** — optional official link for a site-specific acknowledgment. Leave the site's name list empty when the available source applies only to the organization or region as a whole.
- **`regionName`** — optional label used in a recognition draft for the organization's region. It defaults to British Columbia.
- **`latitude`/`longitude`** — campus/site or city-hall coordinates (approximate is OK; verify if precision matters). Used to resolve the territory polygon at that point.
- **`statementKind`** — mark whether `statement` is the complete official wording
  found (`exact_statement`), an exact source excerpt from a longer statement
  (`exact_excerpt`), or no official wording was found (`not_found`).
- **`territoryOf`** (local governments) — the names in `acknowledges` the statement places on the
  territory, spelled the same way. Use it when the statement also names a wider people or others it
  only recognizes: “on the territory of the Songhees and Esquimalt Nations of the Lekwungen peoples”
  gives the two Nations. Without it, every name except a Métis one counts as a holder. A name left out
  is only ever recognized, so an empty list means the statement places no one on the territory.
- **`territoryIncludes`** (with one name in `territoryOf`) — `true` when the statement says its other names are
  part of that Nation, as Kelowna's does. The draft then says so instead of dropping them.
- **`territoryExcerpt`** (local governments) — the exact words in `statement` about the land of those in
  `territoryOf`. Set it when the statement describes someone else's land differently: Kamloops calls the wider
  Secwépemc lands “unceded” and “ancestral”, and says only “territory” of Tk̓emlúps. The draft reads “unceded”,
  “traditional” and the word for the land from here alone.
- **`alsoTerritoryOf`** (local governments) — others whose land the statement describes in words of its own, each
  with the exact words: Kamloops is also within “the unceded ancestral lands of the Secwépemc Nation”. The draft
  then says both, in the statement's order. Leave it out for a wider people named only through its Nations, as in
  “the territories of the Stó:lō People, particularly …”; that people is recognized.
- **`statementBasis`** — set it when the words are not an adopted acknowledgment: a sentence in a plan
  (`plan_text`), a marked draft (`draft`), or minutes reporting what was said (`minutes`). Such a
  statement is shown, never selects a Nation by itself, and gives recognition only, not a claim about territory.
- **`statementCaveat`** — one sentence for the reader on what to be careful about.
- **Leave out of `acknowledges`:** treaties, languages and general phrases (“all Indigenous peoples”).
  Never add “unceded” or a Nation the source does not name.
- **`pattern`** (optional) — a short structural label for the wording _form_ (never the words), useful for the engine/template comparison. Examples seen so far:
  `located_on`, `situated_on_unceded`, `gathered_today_unceded`,
  `on_whose_land_we_live_work_play`, `operates_on_lands_and_waters`,
  `offers_services_on`, `shared_territories`.

## How to add an org from a source

1. Find the org's **official** acknowledgement page → `sourceUrl`.
2. Read it and extract the Nation(s) named (and per campus if it differs), the
   framing style, and the acknowledgement wording you want stored in `statement`.
3. Get coordinates for each campus/site (campus address or city hall).
4. Choose a kebab-case `id`; write `src/pages/dev-acknowledgement/organizations/<id>.json`.
5. Run `npx vitest run src/pages/dev-acknowledgement`. It fails when a local government's name does not
   match its boundary, a Nation's name is not on file, or `territoryOf` names someone the statement does not.

## Canonical Nation resolution (`nations.ts`)

`acknowledges` stays as the **free text** each org uses. `nations.ts` provides a
resolver (`createNationResolver(graph)`) that maps each free-text name to a
canonical identity:

- `nation` — matches a Nation in the relationship graph (by preferred/alternate name);
- `people-group` — matches a people-group (e.g. "Ts'msyen", "Coast Salish");
- `unlisted` — not in our database yet.

The resolver (`createNationResolver`) references **three** sources:

1. the **relationship graph** (verified Nations + people-groups);
2. the bcdatamapper-owned **`datascrapers/manual/output/acknowledgement/nation-registry.json`**
   list (`nations.ts` only holds the loader + resolver logic); and
3. the **BC First Nation Community Locations GIS dataset**
   (`public/data/indigenous/first_nation_community_locations.geojson`, 208 communities)
   — used to _validate_ a Nation and _enrich_ it with coordinates, website, and
   language group (`resolution.gis`).

To map a Nation an org names, add a record to
`vendor/bcdatamapper/datascrapers/manual/output/acknowledgement/nation-registry.json`:

- **Nation already in the graph, different name** → add an entry with
  `graphNationId` set + the free-text form in `aliases` (e.g. Squamish,
  Tsleil-Waututh, Syilx). It resolves as `inGraph: true`.
- **Nation not in the graph at all** → add an entry _without_ `graphNationId`
  (e.g. Snuneymuxw, Wet'suwet'en). It resolves as a `nation` we recognize, just
  `inGraph: false` (registry-backed). If it later gets added to the relationship
  graph, set `graphNationId` to link them.

A registry entry can also carry the Nation's own `website`, `language` and `guidance`: its exact words
about acknowledging its territory, each with a link. The page quotes them beside the Nation's name.
Open a website before adding it. Several addresses that official lists still link to now belong to
casinos and lenders.

Every entry has a permanent `id`. PofBC's First Nations view reads the same registry and files each
Nation's logo under that `id`; the _Sources_ panel shows it from there. The fields, and how a correction
reaches both sites, are in `vendor/bcdatamapper/datascrapers/manual/README.md`. Correct a Nation there,
never here or in PofBC.

The FPCC language-to-Nation reference is also owned by bcdatamapper at
`vendor/bcdatamapper/datascrapers/manual/output/acknowledgement/fpcc-language-map.json`.

## Notes on accuracy

- Coordinates and Nation lists here are a working dataset seeded from public
  sources; verify against the org's current official statement before relying on
  them.
- `acknowledges` should reflect what the **org** names, not what our engine
  resolves — the whole point is to compare the two.
