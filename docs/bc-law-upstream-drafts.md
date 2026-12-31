# Drafts to send upstream (not sent)

Drafted 9 December 2026 from the work in `docs/bc-law-lean-pipeline.md`. Nothing here has been filed or sent.
Filing an issue or sending an email is the owner's decision. Each draft cites the provision it rests on.
The statute text quoted here is the unofficial a2aj snapshot of 28 November 2026. Check every quotation against
the official BC Laws consolidation before filing.

## 1. PolicyEngine-Canada: BC income tax brackets are never indexed

**Repository:** PolicyEngine/policyengine-canada
**Title:** BC income tax brackets: index each year under Income Tax Act (BC) s. 4.52, and freeze them for 2027–2030

`policyengine_canada/parameters/gov/provinces/bc/tax/income/rate.yaml` has one value per bracket, dated
2022-01-01 (thresholds 43,070 to 227,091). Version 0.99.2 therefore returns the same BC tax for 2022, 2025 and
2026 at every income. At 110,000 of BC taxable income in 2026 it gives 8,199.68, while the CRA's January 2026
payroll brackets (T4127) give 7,400.03.

What the Act says:

* s. 4.1 (1) prints the brackets in 2008 dollars (\$30 004, \$60 009, \$70 000, \$85 000, \$150 000, \$220 000).
* s. 4.52 (1) (a) makes s. 4.1 (1) a "relevant provision". s. 4.52 (2) then adjusts "each amount expressed in
  dollars in a relevant provision" for every taxation year other than 2001, by the change in the BC CPI as
  s. 4.52 (7) defines it. Only the year-specific exceptions in subsections (4.1) to (4.23) are left out.
* s. 4.52 (4.24): for 2026, every dollar amount is adjusted except the \$690 in s. 4.301.
* s. 4.52 (4.25): "For the purpose of computing the tax payable by an individual for the 2027 to 2030 taxation
  years, no amount expressed in dollars in a relevant provision is to be adjusted in accordance with
  subsection (2), except an amount expressed in dollars in section 8.3 (6)."

The fix: add a dated value for each year from 2023 to 2026, taking the indexed amounts the BC Ministry of
Finance publishes. Then leave 2027 to 2030 at the 2026 values, with a reference to s. 4.52 (4.25), rather than
uprating them. The same freeze applies to the other relevant provisions s. 4.52 (1) lists: ss. 4.3 (1), 4.301,
4.31, 4.5 (1) "C" and "F", and 4.51.

**The lowest rate also changed for 2026** (confirmed from the sources the owner downloaded on 2026-12-09).
The *Budget Measures Implementation Act, 2026*, S.B.C. 2026, c. 5 (Bill 2, Royal Assent 16 April 2026), s. 37
strikes "5.06%" and substitutes "5.6%" in s. 4.1 (1) (a). Its commencement table puts ss. 37 to 40 in force on
1 January 2026, and the BC Laws point-in-time history records it as 2026-5-37, retroactive to 1 January 2026.
The same Act changes s. 4.301 (BC tax reduction credit) "A" from \$436 to \$690 (s. 38), s. 4.37 (1) from
\$3 000 to \$6 000 (s. 39), and adds s. 4.52 (4.24) (s. 40) and (4.25) (s. 41). The issue should ask for a
2026-01-01 value of 0.056 for the first bracket and \$690 for the tax reduction credit, citing 2026-5-37 and
2026-5-38. T4127 for January 2026 still shows 5.06% because it predates Royal Assent; the July 2026 payroll
guide applies a prorated 6.14% from the first July payroll so that the year's withholding comes out at 5.6%.
Payroll rates are not the statutory rate, so the parameter should be 5.6% for the whole 2026 year.

## 2. PolicyEngine-Canada: BC climate action tax credit amounts and end date

**Title:** BC climate action tax credit: amounts and thresholds after July 2022, and the end of the credit
under Income Tax Act (BC) s. 8.1

`parameters/gov/provinces/bc/tax/income/credits/bccatc/` holds one set of values, dated 2022-07-01, with no end:
`amount.yaml` HEAD 193.5, SPOUSE 193.4, ELDEST_CHILD_IN_SINGLE_PARENT_HOUSEHOLD 193.4, OTHER_CHILD 56.5;
reduction thresholds 36,901 (single) and 43,051 (family) at 2%.

What the law says (Income Tax Act (BC) s. 8.1, and the Climate Action Tax Credit Regulation, B.C. Reg. 135/2008):

* s. 8.1 (3) pays the credit only "in relation to a month specified for a taxation year before the 2024
  taxation year". s. 8.1 (2) applies the federal s. 122.5 rules "for the 2021, 2022 and 2023 taxation years".
  There is no credit for months specified for the 2024 or later taxation years.
* Reg. s. 2 (1) prescribes **one** amount for paragraphs (a) to (c) of "total credits", so the spouse and the
  eldest child of a single parent get the same amount as the individual. For July 2022 that is \$193.50, so the
  193.4 entries look like a typo.
* Reg. s. 2 (1) (h) and (2) (h): the specified months of October 2022, January 2023 and April 2023 carry
  \$849.50 and \$220.50. These are not in the parameters.
* Reg. s. 3, for the 2022 taxation year (the specified months from July 2023): \$447 for the individual,
  \$223.50 for the spouse or the eldest child of a single parent, \$111.50 for each other child, and
  thresholds of \$39 115 (no spouse or dependant) and \$50 170 (any other case).
* Reg. s. 3, for the 2023 and later taxation years: \$504, \$252, \$126, \$41 071 and \$57 288.
* s. 8.1 (3) deems 25% of the formula amount paid in each specified month. The prescribed amounts are
  therefore annual figures paid in quarters.

The fix: date the values by the specified months each taxation year covers, add the 2022 and 2023 taxation
years, set the spouse and single-parent child amounts equal to the individual's (half the individual's from
2022), and end the credit after the months specified for the 2023 taxation year.

## 3. PolicyEngine-Canada: BC taxable income cites a Pennsylvania form

**Title:** `bc_taxable_income` reference points to the Pennsylvania PA-40 instructions

`variables/gov/provinces/bc/tax/income/bc_taxable_income.py` has
`reference = "https://www.revenue.pa.gov/.../2021_pa-40in.pdf#page=8"`. That is the Pennsylvania personal
income tax return. For BC, Income Tax Act (BC) s. 1 (1) defines *taxable income* as having "the same meaning as in the federal
Act", and s. 4.1 (7) reads it as "taxable income earned in Canada" for a non-resident. Replace
the reference with the BC Act provision.

## 4. Email to the King's Printer: automated access to BC Laws

**To:** BC.Laws@gov.bc.ca (the King's Printer address for BC Laws feedback, from the BC Laws Contact Us page)
**Subject:** Request for permission and limits for automated access to BC Laws (CiviX) for an open-source
legal-reference project

> Hello,
>
> I maintain PGMaps, an open-source mapping and forest planning tool for British Columbia. It includes a set of
> rule packs that screen proposed forestry work against the Forest and Range Practices Act, the Forest Planning
> and Practices Regulation, the Forest Act and other BC statutes, regulations and orders. Every
> rule cites the provision it comes from, and we keep a copy of each cited text, with a SHA-256 hash of each
> section, so that a change in the law flags the rules that need reading again.
>
> BC Laws' robots.txt asks automated agents not to crawl the site, and we have respected that: a person
> downloads each document by hand. I am writing to ask whether you would permit, or already offer, either of
> these:
>
> 1. **Scheduled retrieval through the CiviX API** of the complete consolidated XML, and the point-in-time
>    versions, for a fixed list of about 30 Acts and regulations. This would run at most weekly, one request at a
>    time with at least two seconds between requests, and with a User-Agent naming the project and a contact
>    address.
> 2. **A one-time bulk copy** (or a bulk-export endpoint) of all current BC Acts and regulations as XML, for a
>    cross-reference check. That check looks for citations of sections that are repealed or do not exist. One
>    early example: the Tla'amin Final Agreement Act s. 9 (1) still refers to section 16 of the Agricultural
>    Land Commission Act, which was repealed in 2018 (2018-56-7). We would be glad to send you the full list once
>    it has been checked against the official text.
>
> One question from that check. The consolidated Vancouver Charter shows section 562 as "[Repealed 1953-55-562
> (5).]", a note that cites the Charter itself, while the Housing Supply Act (2023), s. 1, lists "section 562 (1)
> [Council powers respecting official development plan]" as a Vancouver land use provision. Could you confirm
> whether section 562 is repealed, or whether the consolidation labels it in error?
>
> I would also like to confirm that the King's Printer Licence – British Columbia allows us to publish, in a public GitHub
> repository, section-level extracts of the official text that our rules cite, with their hashes and a link to
> the official consolidation. Every copy is marked as not the official consolidation.
>
> If there is a preferred rate, time window or registration process, we will follow it.
>
> Thank you,
> [name]
> [contact address]
> [project URL]

Fill in the bracketed lines before sending. The draft makes no claim about the project's users or funding, so
add those if the King's Printer asks.
