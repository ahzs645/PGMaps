# Report look

A brand imported in **Branding** can dress PGMaps' long reports in its own report style: the cover, the running
head and foot of every page, numbered section headings and table colours. It is used by the VIA report PDF
(`/dev/forestry/visual-quality`, **Save & export → Report**) and the road designer's report PDF
(`/dev/forestry/road-design`, **File → Report PDF**, and the report package). It is on whenever a brand applies to
**Project reports and drawings**, and turned off with **Report covers, running heads and sections in the brand's
report style**. With no brand, both reports print as before.

## Where the look comes from

`reportLookFromBrand` (`src/branding/reportLook.ts`, DOM-free) reads the pack's `brand.json` once, at import, and
the result is kept with the brand record (`BrandRecord.look`, checked by `parseReportLook` when read back):

1. **The brand's report templates.** Brandkit's `report-cover` and `report-page` templates (else
   `proposal-cover-a4` and `letterhead-continuation`) are what the brand's own reports look like. From the cover:
   its ground, its shapes as artwork (background, filled paths, rectangles, circles; never its text or logo), where
   the logo, date, kicker, title and subtitle sit and how they are set. From the page: the mark, the running title
   (in capitals when the template sets it so), the page number, the header and footer rules, the footer's fixed
   words ("[Contact details] · 1stform.ca" prints "1stform.ca"), the section kicker and the heading colour.
   Positions are fractions of the template's page, so the look fits letter, legal and A4.
2. **The brand's publication style.** A brand with `publications` (brandkit's publication system) and no report
   templates takes its style's cover (`band`: primary ground and reverse type; `field`; `sheet`) and running design
   (`bar`).
3. **The brand's colours.** Any other brand, or a consumer profile imported on its own: the light colour as the cover
   ground, the logo top left, ink headings, the line colour for rules, the light colour for table heads, and the
   brand's tagline in the foot.

The brand's symbol is drawn by brandkit itself (`symbolDocument`, aliased as `brandkit/artwork`); a brand whose logo
policy forbids a standalone symbol prints its whole logo as the mark. Placeholder text never prints, nothing is
fetched, and every SVG the look keeps passes the logo sanitiser (`parseLogo`).

A Brandkit pack whose root holds `brandkit-pack.json` is the brand at its root, as Brandkit opens it; a release that
also carries `source/brand.json` (First Form's) imports as that one brand.

## Drawing it

`prepareReportLook` (`reportLookRaster.ts`, browser) draws the artwork, the cover's logo (the user's own logo when
one was added, as every sheet does) and the mark to PNG. `reportLookPdf.ts` (DOM-free) draws the cover
(`drawLookCover`), the running head and foot (`drawLookRunning`) and the section number (`drawLookKicker`) in any
jsPDF unit: the VIA report in points, the road report in millimetres. Each writer registers the brand's faces on its
own document (`lookOn`, through `configurePdfBrand`) when **Use brand fonts in PDF** is on.

- **VIA report** (`viaReport/pdf.ts`, `reportPdf(..., { look })`): a recipe with a cover gets the brand's cover, with
  the cover part's facts on a paper panel; every page with a header gets the brand's head and foot, and every
  numbered page "n / N"; level-2 headings are numbered and set larger; table heads, label columns, rules and the
  analysis sheets' title bars take the look's colours. The render theme is set for one call and put back after it.
  The forms' own matrices, scales and VQO colours are unchanged.
- **Road report** (`dev-forestry-roads/pdf.ts`, `reportPdfBlob`): the eyebrow, title, alignment line and issue list
  become the cover; the running title carries "Preliminary planning" so the planning status stays on every page.
