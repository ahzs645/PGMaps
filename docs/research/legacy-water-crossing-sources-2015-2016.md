# Legacy water crossings: source receipt and implementation boundary

This is a source comparison, not a water authorization or a new planner rule pack. The November 28 [replay](dated-forestry-followup-2026-11-28.md#the-original-22-cases-rerun) found six previously unassessed 2015–2016 block dates for water crossings. This comparison did not use that private input, so it does not establish how many occurred before the change of law or what their findings would be.

## Whole official documents read

The existing CiviX XML indexer now handles unnumbered layout wrappers inside schedules without numbered provisions. The May 2015 Water Regulation used those wrappers in the schedules for water districts and prescribed forms, causing an import failure. They are indexed under their enclosing schedule, not as invented numbered provisions. Genuine repeated numbered sections still fail closed. No source or rule packs were regenerated.

| Official BC Laws document | Indexed entries | SHA-256 of BC Laws XML |
| --- | ---: | --- |
| [Water Act, December 10, 2014](https://www.bclaws.gov.bc.ca/civix/document/id/consol27/consol27/00_96483_01) | 102 | `1b5bba5812931a484a5302f43f3781ed060b7221e0827d95f445c465f6f350e4` |
| [Water Act, June 17, 2015](https://www.bclaws.gov.bc.ca/civix/document/id/consol28/consol28/00_96483_01) | 102 | `75c9279bd8cfdacb02a3336651b19d2c12dea61bbd5f94d6787187bb64df2b00` |
| [Water Act, January 6, 2016](https://www.bclaws.gov.bc.ca/civix/document/id/consol29/consol29/00_96483_01) | 102 | `2abb9d6c937918a491e092997773b4644240233154d9475943dc9cd254231baf` |
| [Water Regulation, May 5, 2015 archive](https://www.bclaws.gov.bc.ca/civix/document/id/loo96/loo96/12_204_88) | 58 | `c5b80dd57c73ea7895c35c95d14dc2fff55624d2452c5b5eedb3ae559f387983` |
| [Water Regulation, final pre-repeal edition](https://www.bclaws.gov.bc.ca/civix/document/id/defunctreg/defunctreg/12_204_88) | 58 | `33976a863367adae46066abdccebd5a03a920df0afbaad362283204123308630` |

The listed document URLs with `/xml` appended supply the source bytes. To reproduce a section fingerprint, pass those bytes to `import_bclaws_versions.index`, join the section's block texts with one space as in `lawVersions.test.ts`, hash the UTF-8 text using SHA-256 and read the first 16 hex characters.

- **Act §9:** all three archived editions return `bdd5da62c7fc58c5`. The [transition history](https://www.bclaws.gov.bc.ca/civix/document/id/consol30/consol30/E3tlc96483) records changes to other provisions on December 18, 2015 and January 1, 2016. The matching §9 fingerprint is not proof that the entire Act is identical. Keep December 18–31 unconfirmed for any design requiring the exact whole-Act edition on every date.
- **Regulation §§37–44:** §§37, 38, 39 and 41 match between the two editions; §§40, 42, 43 and 44 differ. [B.C. Reg. 178/2015](https://www.bclaws.gov.bc.ca/civix/document/id/lc/bcgaz2/v58n17_178-2015) adds the oil and gas permit route and the associated exceptions on September 22, 2015. Do not move this later text into the earlier release. Use the May archive rather than the ambiguously labelled September archive.
- **February 29, 2016:** the [Water Sustainability Act commencement order](https://www.bclaws.gov.bc.ca/civix/document/id/oic/arc_oic/0109_2016) and [Water Sustainability Regulation as enacted](https://www.bclaws.gov.bc.ca/civix/document/id/lc/bcgaz2/v59n03_036-2016) establish the transition. The later complete Water Sustainability Act edition and unchanged §11 are relevant to research after commencement, not a reason to backdate or relabel the modern pack.

## What a separate legacy pack needs to ask

1. Under Water Act §9 and regulation §37, distinguish an approval, licence or order from a route under the regulation. Keep the former engineer's §37(3) power to require an application separate. Require evidence of the actual instrument and conditions, not just of a footprint overlap.
2. Under regulation §§40, 42 and 44, distinguish the forestry route (§44(2), linked to the applicable FRPA instruments and excepted from §40(1)) from the listed-work route (§44(1), generally using the habitat officer notice and conditions procedure). Track the 45-day notice and no-contact branch separately. Do not transfer a claim or an answer about the modern procedure as evidence of an old authorization.
3. For a listed culvert, split debris handling into two historical answers: whether it can safely pass and, if not, whether entry is prevented. Both verified old editions contain that conditional test at §44(1)(a)(iv). The modern §39(1)(a)(iv) instead requires debris to pass. With other conditions held fixed, verified entry prevention where debris cannot pass should satisfy the old debris check but not the modern one. This checks only that component, not clearance of the culvert or any separate FRPA requirement.
4. Before enabling a release, test September 21/22, December 17/18, December 31/January 1 and February 28/29. If the replay input becomes available, count work dates on either side of commencement and replay the two review passes before reporting newly assessed counts. Keep the June 2016 whole-Act question and the 2024 forest-permit source search separate.
