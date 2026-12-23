# Expanding the acknowledgment builder's data

Researched December 23, 2026. This is a plan: “Done” says what the builder already has.

**Rule for every source below:** only a reviewed statement that names a place can support "this is the territory of X". Polygons, treaty areas, distances and community points are context, and never count as evidence.

## Done in December 2026

- A record for every B.C. municipality and regional district, joined to its legal boundary.
- 240 Nations and peoples in the registry, 198 with a website that was opened and checked. Links that official lists still carry but that now lead to casinos or lenders are left out.
- Guidance or wording from 14 Nations and councils, quoted exactly (row 1 below).
- Treaty 8 lists its eight B.C. Nations, not three ([Province](https://www2.gov.bc.ca/gov/content/environment/natural-resource-stewardship/consulting-with-first-nations/first-nations-negotiations/about-first-nations-treaty-process/history-of-treaties-in-bc)).
- “Unceded” appears only where a source says it.
- The Province's consultation areas can be added from a person's own file. The file is read in the browser and is not part of the site.

Still open: the two rights problems under "Ask permission".

## Add, in this order

| #   | Source                                                                                                                                       | What it adds                                                     | Licence                                        | How                                         | Size                                                          | Effort | Risk                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------- | ------ | -------------------------------------------------------- |
| 1   | Nations' own protocol pages (done)                                                                                                           | Wording and advice from the Nation itself                        | Each Nation's copyright; short quote with link | Hand-reviewed list                          | 14 Nations or councils, 19 quotes                             | Low    | Pages move; most Nations have no page yet                |
| 2   | [Guide to Indigenous Organizations](https://catalogue.data.gov.bc.ca/dataset/260844d8-be60-44bf-8ce4-1f98b522ec27) (CSV)                     | Pronunciations and former names, joined on band number           | OGL-BC                                         | Download; drop e-mail and phone columns     | 1,221 rows; 168 First Nation communities with a pronunciation | Low    | Last changed 2021; its websites are stale                |
| 3   | [Federal First Nations Location](https://open.canada.ca/data/en/dataset/b6567c5c-8339-4055-99fa-63f92114d9e4)                                | Openly licensed community points, to replace the provincial ones | OGL-Canada                                     | ArcGIS REST, by band number                 | 207 of our 208 bands (not Daylu Dena Council)                 | Low    | A point is an office or reserve, not a territory         |
| 4   | [Post-secondary locations](https://catalogue.data.gov.bc.ca/dataset/81558d54-1f96-46c2-94fe-56d26f69c4f5), then each institution's statement | Campus-specific statements                                       | List: OGL-BC. Statements: quote and link       | CSV, then manual review                     | 134 locations                                                 | Medium | One statement may cover several campuses                 |
| 5   | [School districts](https://catalogue.data.gov.bc.ca/dataset/school-districts-of-bc), then each district's statement                          | Coverage where local governments have none                       | Same as 4                                      | WFS `WHSE_TANTALIS.TA_SCHOOL_DISTRICTS_SVW` | 59 districts                                                  | Medium | Large districts name Nations that don't apply everywhere |
| 6   | [Modern Treaties](https://open.canada.ca/data/en/dataset/be54680b-ea62-46f3-aaa9-7644ed970aef) (federal layer)                               | "A modern treaty applies near here"                              | OGL-Canada                                     | ArcGIS REST                                 | 29 polygons nationally                                        | Low    | Reads as a territory map unless labelled                 |
| 7   | [Health authorities](https://catalogue.data.gov.bc.ca/dataset/health-authority-boundaries)                                                   | A regional cross-check for reviewers                             | OGL-BC                                         | WFS                                         | 5 regions                                                     | Low    | Far too broad for a place. Don't show as a result        |

OGL-BC allows you to "[copy, modify, publish, translate, adapt, distribute or otherwise use the Information](https://www2.gov.bc.ca/gov/content/data/policy-standards/open-data/open-government-licence-bc)" with the credit "Contains information licensed under the Open Government Licence – British Columbia."

## Link to, or query live, but don't ship a copy

- **B.C. treaty layers:** [Statement of Intent areas](https://catalogue.data.gov.bc.ca/dataset/first-nation-statement-of-intent-boundaries-bc) (`QSOI_BC_REGIONS`, 59 features), [treaty areas](https://catalogue.data.gov.bc.ca/dataset/first-nations-treaty-areas) (`FNT_TREATY_AREA_SP`, 69) and [treaty lands](https://catalogue.data.gov.bc.ca/dataset/first-nations-treaty-lands) (`FNT_TREATY_LAND_SP`, 148) are all "Access Only". For these, "[reproduction is not permitted without written permission](https://www2.gov.bc.ca/gov/content/home/copyright)". Many treaty areas are fishing or harvest zones. Statement of Intent areas are negotiation claims, overlap, and carry old names.
- **B.C. pronunciation guide:** the [2018 PDF](https://www2.gov.bc.ca/assets/gov/british-columbians-our-governments/indigenous-people/aboriginal-peoples-documents/a_guide_to_pronunciation_of_bc_first_nations_-_oct_29_2018.pdf) falls under the same site copyright. Link to it and take the data from source 2. It says "The final authority on a pronunciation rests with the community."
- **First Peoples' Map:** community pages have stable addresses, `https://maps.fpcc.ca/content/<name>`. A wrong name still returns 200, titled "Community page not found", so check the title.
- **Metro Vancouver's [First Nation Territories](https://services6.arcgis.com/56eqCzQ5SZhBaDST/arcgis/rest/services/First_Nations_Territories/FeatureServer/0):** one layer, 32 polygons, nine marked as in the region. The licence is open, but excludes "third party rights the Information Provider is not authorized to licence", and at least seven polygons cite Native Land. Use it as a reviewer's reference.
- **[Federal First Nation Profiles](https://fnp-ppn.aadnc-aandc.gc.ca/fnp/Main/Search/FNMain.aspx?BAND_NUMBER=550&lang=eng):** link by band number. I couldn't open the terms page.
- **Provincial advice:** I found no provincial how-to for territorial acknowledgments. The [writing guide](https://www2.gov.bc.ca/gov/content/governments/services-for-government/service-experience-digital-delivery/web-content-development-guides/web-style-guide/writing-guide-for-indigenous-content) covers names: "consult the First Nation's website as the Nation may have changed their name, spelling, etc."

## Ask permission

- **First Peoples' Cultural Council.** Its [policy](https://fpcc.ca/privacy-policy/) says material "may not be reproduced or redistributed without the prior written permission of FPCC" or "merged with other data". The project already stores scraped FPCC names, language regions and audio links. Ask at the address on that page, or remove the copy and link. Links need "a prominent notice" that they lead to an FPCC site.
- **The Province.** The 208 community points already in the builder are also "Access Only". Source 3 can replace them.
- **Nations.** Ask before storing full protocol text, audio or anything marked with a Nation's copyright. Songhees Nation states that it [owns its copyrights](https://songheesnation.ca/governance/territory-welcomes).

## Do not add

- **Native Land Digital polygons.** Its terms conflict: one page prohibits you to "[store or distribute API data without explicit permission](https://api-docs.native-land.ca/data-sovereignty-treaty)", another says the work "[can be considered under a CC0 license](https://api-docs.native-land.ca/about-and-disclaimers)". The second also says it isn't meant for academic or legal purposes. Link to the site only.
- **"Nearest Nation" guesses,** or any answer worked out from polygon overlap. They create claims nobody made.
- **Region-wide lists as place answers.** Fraser Health, for example, covers 32 First Nations.
- **Third-party guides as authority** (professional associations, unions, colleges). The Nation's own page outranks them.
- **Contact people's names, e-mails or phone numbers.**
- **K'ómoks, Kitselas or Kitsumkalum as treaties in effect.** None is yet ([Treaty Commission, November 2026](https://bctreaty.ca/wp-content/uploads/2026/11/2026-Annual-Report-News-Release.pdf)).
- **Nuchatlaht title as settled.** News reports say it is under appeal.

## Upkeep

Every three months, re-check website titles, names and treaty status. Show each entry's source and check date, and give Nations a simple way to correct it.
