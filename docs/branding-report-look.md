# Report look

A brand imported in **Branding** can dress PGMaps' long reports in its own report style: the cover, the running
head and foot of every page, numbered section headings and tables set in its document table design. It is used by the VIA report PDF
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

## Tables

A brand's tables follow its document table design, as brandkit's own Word and HTML documents set them
(`src/export/table-styles.js` there): `documentation.tables.style` in `brand.json`, else the table its publication
style implies (`page.table`, else `sheet`, `banded` or `card` for a `ruled`, `solid` or `card` page), else `grid`,
brandkit's default. `lookTable` keeps the style and its colours (brandkit's document roles: ink, muted, accent,
paper, light, line, reverse, and `tableHeader`/`tableHeaderText` for a grid's head) and the labels' tracking;
`tableDesign` turns them into rules, fills and type, and `tableCell` gives each cell its fill and edges:

| Style    | Head                                      | Rows                       | Frame                     |
| -------- | ----------------------------------------- | -------------------------- | ------------------------- |
| `grid`   | ink fill, reverse bold                    | banded light, 0.5 pt lines | boxed                     |
| `ruled`  | muted small capitals over a 1 pt ink rule | 0.5 pt line under each row | none; text flush to edges |
| `ledger` | ink small capitals over a 0.5 pt ink rule | 0.5 pt line; labels muted  | 1.5 pt ink above, below   |
| `panel`  | on a light ground, parted by paper        | same ground, paper lines   | none                      |
| `accent` | accent fill                               | 0.5 pt line                | 1 pt accent under         |
| `sheet`  | muted small capitals                      | 0.75 pt line               | 0.75 pt ink above, below  |
| `banded` | primary fill, reverse small capitals      | banded light, no rules     | none                      |
| `card`   | on paper, muted small capitals            | 0.75 pt line               | 0.75 pt line outline      |

Small capitals are set at 8 pt at most, tracked as the brand's labels (at least 0.06 em); the first column (and a
form's label column) is set bold in ink (`ledger`'s in muted small capitals), except `grid`, which keeps PGMaps' bold
labels on the light band. Each
report keeps its own row spacing, so a long station schedule takes as many pages as before. A VIA matrix keeps its
class strips, tints and marked cells; only its head, rules and labels follow the design. A look stored before tables
were read has no `table` and prints PGMaps' own tables. First Form's is `ruled`.

## HTML reports

`brandedHtml` (`presentation.ts`) adds `lookCss(look)` (`reportLookCss.ts`) to every HTML report it dresses: tables in
the same `tableDesign`, headings in the look's heading colour, notes and captions muted, and a section number over each
level-2 heading when the look's report page carries one, as the PDFs number theirs. The rules come after the report's
own stylesheet and are marked `!important`, so they restyle any report's tables; a table marked `data-brand-skip`, the
VIA's forms (`form-grid`, `answer-box`), its class poster (`class-grid`) and drawing sheets (`.sheet`) keep their own,
and a matrix keeps its class tints. A brand without a template look gets `coloursLook`'s. **Report look** off leaves
tables as the report drew them. `brandedHtml` also gives a report without `<head>` or `<body>` one (`withShell`).

Every HTML report PGMaps downloads goes through it: the road design's reports, the VIA report and evidence package,
the legal review summary, CCISS's five printable reports, the block planning summary (preview and file) and Castor's
`report.html` (the worker dresses it; `castorReportBundle(..., { decorateHtml })`). A page that does not hold the
branding state downloads with `downloadBrandedHtml(html, name)`, which reads the saved brand (`brandForExport`).

## Word files

`reportLookWord.ts` (DOM-free; document-kit's types only) sets a look on a kit document. `wordTheme` puts the look's
colours over a theme (headings, captions, notes, running heads, links, and the theme's own table look), keeping its
faces, sizes and spacing. `designedTable` restyles a table the writer built in the same `tableDesign`, cell by cell
(`tableCell` as cell fills and borders, the table's own grid off): heads as the design sets them (capitals as Word's
_All caps_, tracked as the brand's labels with the kit's character spacing), labels and the first column, flush edges. A
matrix keeps its tints, colour strips and marked cells. `brandedDocument` does both for a whole document.

- **VIA report** (`viaReport/word.ts`): `WordReportOptions.look` (both routes, `reportDocument` and the recipe
  engine's `recipeRoute.ts`, pinned equal under a look as without one). Its fields, data, signature and calculation
  tables and its matrices take the design; the class poster and the drawing sheets keep their own.
- **Route card** (`DevForestryVisuals.tsx`): its report through `brandedDocument`.

Both take the export brand's look (`exportLook`), so **Report look** off writes them as before. With **Use brand fonts
in PDF and Word** on, `wordFonts` gives the brand's body and heading faces: `fontTheme` sets the theme's body, title and
headings in them and the writer embeds them (`writeDocx`'s `embedFonts`, which takes TrueType faces whose licence
flags allow it and reports the rest), so Word draws them where the face is not installed and the kit's layout (the
Word-layout PDF and the preview) draws them from the file. Embedding and the heads' tracking need document-kit 14aae20
or later, which the submodule is pinned at (`embedsFonts` still checks the kit, so an older checkout writes the files
in Arial, untracked). The VIA PDF also takes the brand's faces with **Report
look** off (`reportPdf`'s `brand`).

## Other PDFs

- **Road report package** (`DevForestryRoads.tsx`): with a look, each file's cover is the brand's: `packageCoverHtml`
  (`reportPackage.ts`) sets the package cover as a report page and `reportPdfBlob` draws it with its contents in the
  table design, as it draws the summary front. A road report inside the package starts on its title
  (`reportPdfBlob(..., { cover: false })`), headed by the look from its first page, so the file has one cover.
  Without a look the package keeps its drawn cover (`assemblePackageFile`). The brand's provenance line
  (`data-brand-notice`) closes the HTML page only; the PDF's foot names the brand.
- **VIA report PDF**: with a look, the title block of a report without a cover, the matrices' heads and the forms'
  section bars take the look's colours.
- **Brand faces**: with **Use brand fonts in PDF and Word** on, the VIA analysis sheet and block sheet set their text in
  the brand's faces (`configurePdfBrand`, as the road design's sheets do), and the field brief, block note and evidence
  package through `brandHelvetica` (`branding/pdf.ts`), which sets a writer's Helvetica in the brand's body face and its
  bold in the heading face.
- **Logos**: the field brief and the block note print the printed logo (the user's own, else the brand's) at the right
  of their title line (`printedPdfLogo` in `branding/raster.ts`, drawn by `drawPdfLogoRight`).

## Excel files

`reportLookExcel.ts` sets a look on a workbook a writer built with exceljs: `excelTable` gives a table's head and rows
the table design (fills, rules, the head's colour and capitals; Excel has no letter spacing), `excelTitle` and
`excelMuted` colour titles and notes. Excel carries no faces, so the brand's fonts stay out. Only PGMaps' own sheets
take it: the block note's Block, Viewpoints, land status and Basis sheets, and the route card's Notes title. A sheet
laid out as someone else's template (the planner's Other Considerations and Visual measures, the route card tool's
two sheets) keeps that template's look, so a row still pastes into it.

## Choosing it

The brand is chosen once, in the Branding dialog (`BrandingDialog.tsx`), and every export reads that saved choice
(`store.ts`, `exportBrand`). The road design opens it from its ribbon; the VIA page's and the block planner's Save &
export open it from a **Brand** row beside **Your details** (`BrandRow.tsx`), which says which brand the files take and
whether its report look and fonts are on. With **Report look** on, the dialog previews a report table in the brand's
design (`lookCss`, in a sandboxed frame).

Also in the design: Score Builder's PDF ranking table (its head and rule; its faces with the brand's fonts on) and the
road plot book's tabulated sheets (`tableSheets`, its head, banding, rules and frame). The Excel workbooks (route card,
block note) keep their own layout: a workbook's tables are worked in, not printed.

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
