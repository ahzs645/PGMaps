import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// App-owned editorial content. The historical geometry and poster provenance
// are maintained beside the document; generating the story never rebuilds them.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const base = '/data/story-documents/bc-rule-of-road'
const artwork = JSON.parse(await readFile(path.join(root, `public${base}/provenance.json`), 'utf8'))
const posterFiles = new Map(artwork.posters.map(({ year, file }) => [year, file.replace(/^media\//, '')]))
const checkOnly = process.argv.includes('--check')
const colors = { left: '#aa4a3a', right: '#236b76', ink: '#243b43', paper: '#fff8eb' }
const source = {
  originalRule: 'https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/125753439#page=4',
  act1920: 'https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/2090836532#page=2',
  act1921: 'https://www.bclaws.gov.bc.ca/civix/document/id/hstats/hstats/981092018#page=2',
  notice1921:
    'https://upload.wikimedia.org/wikipedia/commons/4/48/Victoria_Daily_Times_%281921-12-23%29_%28IA_victoriadailytimes19211223%29.pdf#page=20',
  debate1920:
    'https://upload.wikimedia.org/wikipedia/commons/a/a8/Victoria_Daily_Times_%281920-04-09%29_%28IA_victoriadailytimes19200409%29.pdf#page=5',
  roadRunner: 'https://studylib.net/doc/8760732/the-british-columbia-road-runner--march-1966--volume-3--n...',
  poster1920: 'https://projects.ahmadjalil.com/PofBC/?view=posters&poster=rule-of-road-1920',
  poster1921: 'https://projects.ahmadjalil.com/PofBC/?view=posters&poster=rule-of-road-1921',
  posterProvenance: `https://github.com/ahzs645/PofBC/blob/${artwork.pofbc_commit}/src/posters/rule-of-road/posters.js`,
}
const link = (text, href) => ({ text, href })
const strong = (text) => ({ text, strong: true })
const para = (id, ...text) => ({ id, type: 'paragraph', text })
const heading = (id, text) => ({ id, type: 'heading', text: [text] })
const quote = (id, text) => ({ id, type: 'quote', text: [text] })
const map = (viewId) => ({ type: 'map', mapId: 'traffic', viewId })
const image = (file, alt, caption, credit) => ({
  type: 'image',
  src: `${base}/media/${file}`,
  alt,
  caption,
  credit,
  expandable: true,
})
const poster = (year) =>
  image(
    posterFiles.get(year),
    year === 1920
      ? 'Reconstructed June 1920 Public Works notice: District 1 keeps left and District 2 keeps right from July 15.'
      : 'Reconstructed December 1921 Public Works notice: keep right from 6 a.m. on January 1, 1922.',
    year === 1920
      ? 'Printed June 10, 1920. Effective July 15, 1920. The notice gives the districts opposite instructions.'
      : 'Printed December 1, 1921. Effective January 1, 1922 at 6 a.m. One instruction applies throughout the province.',
    'PofBC vector reconstruction from a supplied scan; modern hatched line arms and substitute lettering. Expand to inspect.',
  )
const boundaryImage = image(
  'boundary-map.svg',
  'Provisional traffic district boundary divided into six numbered segments, following survey lines, the Fraser River and historical electoral district boundaries.',
  'Six mapped segments interpret the 1920 legal description. The numbered locations are reading aids, not surveyed control points.',
  'PGMaps · supplied provisional GIS reconstruction, version 0.1. Line positions and coastline remain approximate.',
)
const districtLayer = (id, left, right, outline = false) => ({
  id,
  data: `${base}/districts.geojson`,
  geometry: 'polygon',
  idProperty: 'id',
  labelProperty: 'name',
  fillColor: left,
  fillOpacity: 0.62,
  lineColor: colors.ink,
  lineOpacity: outline ? 0.8 : 0,
  lineWidth: outline ? 1.3 : 0,
  category: { property: 'district_key', colors: { 1: left, 2: right }, fallback: colors.ink },
  attribution: 'Provisional reconstruction of the districts in the Highway Act Amendment Act, 1920, section 3.',
})
const placesLayer = {
  id: 'places',
  data: `${base}/places.geojson`,
  geometry: 'point',
  idProperty: 'id',
  labelProperty: 'name',
  fillColor: colors.ink,
  fillOpacity: 1,
  lineColor: colors.paper,
  lineOpacity: 1,
  lineWidth: 2,
  circleRadius: 7,
}
const splitLegend = [
  { label: 'District 1 · keep left', color: colors.left },
  { label: 'District 2 · keep right', color: colors.right },
]
// Native camera fitting stops at -1.5 zoom levels. This framing keeps the
// full 48.3–60° province extent above attribution in a ~210px phone map.
const provinceCamera = { center: [-126.54, 53.3], zoom: 4 }
const view = (visibleLayerIds, legend, camera = provinceCamera, extra = {}) => ({
  mapId: 'traffic',
  camera,
  visibleLayerIds,
  legend,
  ...extra,
})
const townHighlight = (values) => ({
  layerId: 'places',
  property: 'id',
  values,
  dimOpacity: 0,
  color: colors.paper,
})
const segments = [
  {
    id: 'S01',
    title: 'The Railway Belt',
    coordinates: [-121.374396, 49.043413],
    camera: { center: [-121.37, 49.12], zoom: 9.2 },
    legal:
      'Begin on the international boundary at the southeast corner of Township 1, Range 27, west of the sixth meridian. Follow the eastern boundary of the Railway Belt to the southeast corner of Township 2, Range 26.',
    meaning:
      'The starting instruction is a land-survey reference. It does not mean following a railway track. The Railway Belt was a defined area of land, and the law uses its eastern edge.',
    model:
      'This reconstruction connects nominal grid corners. The original Railway Belt survey is still needed to place its bends accurately.',
  },
  {
    id: 'S02',
    title: 'North along four townships',
    coordinates: [-121.322868, 49.260474],
    camera: { center: [-121.34, 49.26], zoom: 8.8 },
    legal:
      'Proceed north along the eastern boundaries of Townships 2, 3, 4 and 5, Range 26, west of the sixth meridian.',
    meaning:
      'A township is a survey unit; a range is a column in that survey system. These are not the boundaries of today’s municipalities. The repeated township numbers describe successive portions of the same northward line.',
    model:
      'The map uses a nominal six-mile township grid. Road allowances, correction lines and the original survey have not yet been incorporated.',
  },
  {
    id: 'S03',
    title: 'Turn west to the Fraser',
    coordinates: [-121.379158, 49.434121],
    camera: { center: [-121.38, 49.43], zoom: 9.1 },
    legal:
      'Follow the northern boundary of Township 5, Range 26 westward until it reaches the western bank of the Fraser River.',
    meaning:
      'Here the definition switches from the survey grid to a riverbank. The exact meeting point matters: a general map of the Fraser is not enough to recover the legal corner.',
    model:
      'A calculated township edge meets generalized modern river geometry in this version. That intersection remains approximate.',
  },
  {
    id: 'S04',
    title: 'Follow the western riverbank',
    coordinates: [-121.433157, 49.820331],
    camera: { center: [-121.5, 49.82], zoom: 7.9 },
    legal:
      'Continue north along the western bank of the Fraser River to the northern boundary of Township 14, Range 27.',
    meaning:
      'The law specifies the west bank, not the river’s middle. Recovering this stretch accurately would require historical riverbank geometry and the relevant survey intersections.',
    model:
      'The current line uses a generalized modern river centreline as a proxy. It should not be read as the historical west bank or used to decide which rule applied to a particular riverside property.',
  },
  {
    id: 'S05',
    title: 'West across three ranges',
    coordinates: [-121.756227, 50.215457],
    camera: { center: [-121.76, 50.22], zoom: 8.2 },
    legal:
      'Proceed west along the northern boundaries of Township 14 in Ranges 27, 28 and 29 to the southeast corner of the Lillooet Provincial Electoral District.',
    meaning:
      'The description now joins two systems: the federal township grid and a provincial electoral boundary. Both must be reconstructed for the same historical period.',
    model:
      'Nominal township positions supply this stretch. The precise electoral-district junction is unverified; the map does not settle near-boundary assignments around Lytton or Hope.',
  },
  {
    id: 'S06',
    title: 'Electoral boundaries to the Pacific',
    coordinates: [-125.918008, 51.162473],
    camera: { center: [-125.5, 51.1], zoom: 6.2 },
    legal:
      'Continue west along the southern boundaries of the Lillooet and Prince Rupert Provincial Electoral Districts to the Pacific Ocean.',
    meaning:
      'These are the historical provincial constituencies named by the Act. Modern federal ridings or present-day provincial districts would draw a different line.',
    model:
      'This longest section is an interpretation of the historical map. Recovering the period electoral boundaries is the largest remaining accuracy improvement. An offshore closure used to construct land polygons does not claim an ocean jurisdiction.',
  },
]

const doc = {
  schema: 'pgmaps-editorial-v1',
  title: 'Two rules. One province.',
  cover: {
    title: 'Two rules. One province.',
    summary:
      'British Columbia’s switch from left to right, 1920–1922. Two posters, a dividing line, and Prince George’s place in the change.',
    byline: 'PGMaps × PofBC · a historical map story',
    poster: `${base}/media/cover.svg`,
  },
  categories: [],
  maps: {
    traffic: {
      layers: [
        districtLayer('districts-left', colors.left, colors.left),
        districtLayer('districts-split', colors.left, colors.right, true),
        districtLayer('districts-right', colors.right, colors.right),
        placesLayer,
      ],
      attribution: 'Approximate',
    },
  },
  views: {
    before: view(['districts-left'], [{ label: 'Before July 15, 1920 · general rule: keep left', color: colors.left }]),
    split: view(['districts-split'], splitLegend),
    'prince-george': view(
      ['districts-split', 'places'],
      [...splitLegend, { label: 'Prince George · District 2', color: colors.ink }],
      { center: [-122.7497, 53.9171], zoom: 7.2 },
      { highlights: [townHighlight(['prince-george'])] },
    ),
    coast: view(
      ['districts-split', 'places'],
      [...splitLegend, { label: 'Vancouver and Victoria · District 1', color: colors.ink }],
      { center: [-123.25, 49.05], zoom: 7 },
      { highlights: [townHighlight(['vancouver', 'victoria'])] },
    ),
    uniform: view(
      ['districts-right'],
      [{ label: 'January 1, 1922, 6 a.m. · keep right throughout', color: colors.right }],
    ),
    ...Object.fromEntries(
      segments.map((segment) => [
        `boundary-${segment.id.toLowerCase()}`,
        view(['districts-split'], splitLegend, segment.camera),
      ]),
    ),
  },
  diagrams: {},
  actions: {
    'explore-before': { type: 'set-map-view', targetId: 'explore-timeline', viewId: 'before' },
    'explore-split': { type: 'set-map-view', targetId: 'explore-timeline', viewId: 'split' },
    'explore-right': { type: 'set-map-view', targetId: 'explore-timeline', viewId: 'uniform' },
  },
  chapters: [
    {
      id: 'a-question-in-prince-george',
      title: 'Which side?',
      blocks: [
        quote('opening-question', 'Prince George, July 1920. Which side of the road would you take?'),
        para(
          'opening-answer',
          'The date matters. From ',
          strong('July 15, 1920'),
          ', the legal answer in Prince George was the right. In Vancouver and Victoria it was still the left. For the rest of 1920 and throughout 1921, British Columbia had two traffic districts with opposite rules. ',
          link('The 1920 Act sets out the division.', source.act1920),
        ),
        para(
          'opening-story',
          'Two Public Works notices tell this story unusually well. The first asks people to know their district. The second names a single morning when everyone should keep right. Read their instructions, watch the map change, then follow the line that separated the two rules.',
        ),
        para(
          'opening-accuracy',
          strong('The dates are documented; the drawn boundary is provisional. '),
          'This story maps the legal rules. It cannot establish how every driver behaved. The basemap shows modern geography for orientation, not the road network of 1920.',
        ),
      ],
    },
    {
      id: 'read-the-notices',
      title: 'Two notices',
      blocks: [
        heading('notice-reading-heading', 'A direction, a district, a deadline'),
        para(
          'notice-reading-copy',
          'The June 1920 notice gives two instructions equal weight: District No. 1 keeps left; District No. 2 keeps right. Its shared effective date is July 15. If you did not know your district, the notice directed you to the Act and to Rule of the Road maps posted in public buildings. ',
          link('Inspect the 1920 notice in PofBC.', source.poster1920),
        ),
        { id: 'notice-gallery', type: 'carousel', items: [poster(1920), poster(1921)] },
        para(
          'second-notice-copy',
          'Advance to the second notice. Dated December 1, 1921, it puts KEEP TO THE RIGHT beneath a very specific instruction: six o’clock on Sunday morning, January 1, 1922. The year printed on a poster is not necessarily the year its instruction takes effect. ',
          link('Inspect the 1921 notice in PofBC', source.poster1921),
          ' or ',
          link('read the contemporary newspaper notice, page 20.', source.notice1921),
        ),
        para(
          'notice-reconstruction-copy',
          'These are PofBC’s current vector reconstructions of supplied scans. Their wording and arrangement follow those references; the lettering includes substitutes, and the hatched line arms are a modern redraw made in 2026. PofBC identifies an AI-generated picture as the arms’ main visual reference, not the original notices’ engraving. ',
          link('Artwork provenance and reconstruction notes.', source.posterProvenance),
        ),
      ],
    },
    {
      id: 'follow-the-change',
      title: 'The change',
      blocks: [
        para(
          'timeline-intro',
          'Scroll to change the date and viewpoint. Terracotta means keep left; teal means keep right. The captions carry the same information as the colours.',
        ),
        {
          id: 'timeline-sidecar',
          type: 'sidecar',
          presentation: 'docked',
          side: 'left',
          width: 'medium',
          steps: [
            {
              id: 'before-step',
              content: [
                heading('before-heading', 'Before July 15, 1920 · keep left'),
                para(
                  'before-copy',
                  'The earlier Highway Act instructed people meeting another vehicle to turn left. That is the starting rule shown here. It is a statement about the law, not a claim that every road user followed it consistently. ',
                  link('Highway Act, 1911, sections 17–19.', source.originalRule),
                ),
                para(
                  'before-map-copy',
                  'Both reconstructed districts have the same colour because the split rule has not started. The districts are used here to compare the change over time.',
                ),
              ],
              media: map('before'),
            },
            {
              id: 'split-step',
              content: [
                heading('split-heading', 'July 15, 1920 · two rules begin'),
                para(
                  'split-copy',
                  strong('District 2 changes first. '),
                  'It includes the part of the province outside District 1. District 1—the land and islands west and south of the statutory dividing line—continues to keep left. Vancouver Island belongs to that first district. ',
                  link('1920 Act, section 3.', source.act1920),
                ),
                para(
                  'split-orientation',
                  'This was a particular historical boundary, not a simple division between all coastal and all inland places. The two areas on this map are a provisional reconstruction of its land extent.',
                ),
              ],
              media: map('split'),
            },
            {
              id: 'prince-george-step',
              content: [
                heading('prince-george-heading', 'Prince George · right from July 15'),
                para(
                  'prince-george-copy',
                  'Prince George lies well inside District 2. Its legal change therefore came in July 1920, about seventeen and a half months before Vancouver and Victoria. The dark point marks the present-day city location.',
                ),
                para(
                  'prince-george-evidence',
                  'That date follows from the district definition and the effective date in ',
                  link('section 3 of the 1920 Act', source.act1920),
                  '. It does not rely on inferring driving habits from a photograph, and it does not prove local compliance on the day.',
                ),
              ],
              media: map('prince-george'),
            },
            {
              id: 'coast-step',
              content: [
                heading('coast-heading', 'Vancouver and Victoria · still left'),
                para(
                  'coast-copy',
                  'The southwest and Vancouver Island remained in District 1. During the split period, someone in Vancouver or Victoria received the opposite direction from someone in Prince George. These points locate the cities today; the map is not showing a period route between them. ',
                  link('District definition in the 1920 Act.', source.act1920),
                ),
                para(
                  'coast-period',
                  'The 1920 notice’s two underlined instructions make sense only when read with this geography. “Keep right” was not yet a province-wide direction.',
                ),
              ],
              media: map('coast'),
            },
            {
              id: 'uniform-step',
              content: [
                heading('uniform-heading', 'January 1, 1922 · one rule at 6 a.m.'),
                para(
                  'uniform-copy',
                  'District 1 now changes too. The 1921 amendment expressly sets six o’clock in the morning on January 1, 1922. The whole province can be shown in teal. ',
                  link('1921 Second Session Act, chapter 18, section 3.', source.act1921),
                ),
                para(
                  'uniform-relation',
                  'For Prince George, this is continuity: its right-hand rule was already in place. For Vancouver and Victoria, this is the changeover announced by the December poster.',
                ),
              ],
              media: map('uniform'),
            },
          ],
        },
      ],
    },
    {
      id: 'follow-the-boundary',
      title: 'The dividing line',
      blocks: [
        para(
          'boundary-intro',
          'The Act defines District 1 by describing a line across the province, then taking the land and islands west and south of it. District 2 is the remainder. The description combines the Railway Belt, township survey lines, the Fraser’s western bank and two historical provincial electoral districts. ',
          link('Read the complete definition in section 3(1).', source.act1920),
        ),
        { id: 'boundary-overview', ...boundaryImage },
        para(
          'boundary-tour-instruction',
          'Follow the six numbered stops below. Each explains one mapped portion of the legal description. Use the arrows or the numbered markers to revisit a stop. The polygon edge is provisional; the numbered locations are guides to the narrative, not measured boundary corners.',
        ),
        {
          id: 'boundary-tour',
          type: 'tour',
          mapId: 'traffic',
          stops: segments.map((segment, i) => ({
            id: `boundary-stop-${segment.id.toLowerCase()}`,
            label: `${i + 1} · ${segment.title}`,
            coordinates: segment.coordinates,
            viewId: `boundary-${segment.id.toLowerCase()}`,
            media: image(
              `boundary-${segment.id}.svg`,
              `Boundary segment ${i + 1} highlighted: ${segment.title}. All line positions are provisional.`,
              `${i + 1} · ${segment.title}. Highlighted interpretation of this portion of the statutory boundary.`,
              'PGMaps · supplied provisional GIS reconstruction, version 0.1. The line is not a surveyed boundary.',
            ),
            content: [
              para(`boundary-law-${segment.id.toLowerCase()}`, strong('The legal instruction. '), segment.legal),
              para(`boundary-meaning-${segment.id.toLowerCase()}`, segment.meaning),
              para(`boundary-model-${segment.id.toLowerCase()}`, strong('What this map draws. '), segment.model),
              para(`boundary-source-${segment.id.toLowerCase()}`, link('1920 Act, section 3(1).', source.act1920)),
            ],
          })),
        },
      ],
    },
    {
      id: 'why-the-wait',
      title: 'Why wait?',
      blocks: [
        heading('why-wait-heading', 'Streetcars needed more than a new sign'),
        para(
          'streetcars-copy',
          'Changing the direction of traffic required preparation beyond telling drivers to move over. In April 1920, the Victoria Daily Times reported Public Works minister J. H. King’s explanation that street railway vehicles and tracks needed adaptation. The southwest and Vancouver Island were given longer to prepare. ',
          link('Contemporary report, April 9, 1920, page 5.', source.debate1920),
        ),
        para(
          'geography-copy',
          'Geography helped make a staged change possible. The same report described natural barriers separating the areas, while the historical district map reproduced in the Department of Highways’ Road Runner states there was no road connection within British Columbia between its two coloured areas. That qualifier matters: this was not a claim that all travel or communication between them was impossible. ',
          link('Road Runner, March 1966, printed page 16.', source.roadRunner),
        ),
        para(
          'outside-traffic-copy',
          'The April report also describes visiting motor traffic as pressure for a common rule. Read together, the sources show both a reason to change and practical reasons to stage it. They do not supply a precise account of every local road user’s experience. ',
          link('Read King’s reported explanation.', source.debate1920),
        ),
        quote(
          'why-wait-question',
          'The province could issue a new instruction in a few words. Its transport systems needed time to follow it.',
        ),
      ],
    },
    {
      id: 'one-rule-at-six',
      title: 'One rule at six',
      blocks: [
        para(
          'amendment-copy',
          'An earlier date can cause confusion. The original 1920 Act named December 31, 1921 as District 1’s default change date. The ',
          link('1921 amendment, assented to on December 3', source.act1921),
          ', replaced that provision with ',
          strong('6 a.m. on January 1, 1922'),
          '. The later legal text and the Public Works notice agree. This story uses that amended changeover time.',
        ),
        para(
          'comparison-instruction',
          'Move the divider to compare the split period with the completed change. The map stays geographically aligned while the rule changes. Keyboard users can focus the divider and use the arrow keys, Home or End.',
        ),
        {
          id: 'changeover-comparison',
          type: 'comparison',
          mapId: 'traffic',
          leftViewId: 'split',
          rightViewId: 'uniform',
          leftLabel: 'From July 15, 1920 · split rules',
          rightLabel: 'January 1, 1922, 6 a.m. · keep right',
        },
        heading('explore-heading', 'Choose a moment'),
        para(
          'explore-controls',
          { text: 'Before July 15, 1920', actionId: 'explore-before' },
          ' · ',
          { text: 'July 15, 1920: split rules', actionId: 'explore-split' },
          ' · ',
          { text: 'January 1, 1922, 6 a.m.', actionId: 'explore-right' },
        ),
        { id: 'explore-timeline', ...map('split') },
        para(
          'closing-connection',
          'Return to the posters with that geography in mind. The 1920 notice helps people find their rule. The 1921 notice ends the need for two answers.',
        ),
      ],
    },
    {
      id: 'sources-and-map',
      title: 'Sources & map',
      blocks: [
        heading('evidence-heading', 'What is established—and what remains approximate'),
        {
          id: 'evidence-list',
          type: 'list',
          items: [
            [
              strong('Documented law: '),
              'the district definition, July 15, 1920 for District 2, and the amended January 1, 1922, 6 a.m. time for District 1.',
            ],
            [
              strong('Geographic interpretation: '),
              'the supplied version 0.1 polygons translate the legal description using generalized coastline and river data, nominal township positions and interpretation of a historical map. They are not an official boundary or a survey.',
            ],
            [
              strong('Known positional limits: '),
              'the river segment uses a centreline proxy; the historical electoral boundary remains approximate. Do not use this map to assign near-boundary properties or towns.',
            ],
            [
              strong('Artwork: '),
              'the two PofBC notices are reconstructed vectors. Their substitute typography and modern hatched line arms include interpretation; the arms do not reproduce the original printing blocks.',
            ],
            [
              strong('Time and place: '),
              'dates are historical local civil dates as stated in the sources. Present-day place points and basemap are orientation aids. The map portrays legal rules, not observed driver behaviour.',
            ],
          ],
        },
        heading('primary-sources-heading', 'Read the primary sources'),
        {
          id: 'primary-source-list',
          type: 'list',
          items: [
            [
              link('Highway Act, R.S.B.C. 1911, chapter 99, sections 17–19, printed page 1146.', source.originalRule),
              ' The earlier rule.',
            ],
            [
              link('Highway Act Amendment Act, 1920, chapter 32, section 3, printed page 212.', source.act1920),
              ' The districts and first change.',
            ],
            [
              link(
                'Highway Act Amendment Act, 1921 (Second Session), chapter 18, section 3, printed page 70.',
                source.act1921,
              ),
              ' The final changeover time.',
            ],
            [
              link('Victoria Daily Times, April 9, 1920, page 5.', source.debate1920),
              ' Contemporary reporting of the minister’s explanation.',
            ],
            [
              link('Victoria Daily Times, December 23, 1921, page 20.', source.notice1921),
              ' The Public Works changeover notice.',
            ],
            [
              link(
                'The British Columbia Road Runner, March 1966, volume 3, number 1, printed page 16.',
                source.roadRunner,
              ),
              ' Later departmental reproduction of the historical district map.',
            ],
          ],
        },
        heading('article-heading', 'The day Prince George changed sides'),
        para(
          'article-intro',
          'Read Ahmad Jalil’s student-newspaper article about Prince George’s July 15, 1920 change and the two traffic districts. Download an editable copy or a PDF for the newspaper package.',
        ),
        {
          id: 'article-downloads',
          type: 'list',
          items: [
            [link('Complete newspaper package · ZIP', `${base}/article/bc-rule-of-road-newspaper-package.zip`)],
            [link('Article and source links · Markdown', `${base}/article/prince-george-changed-sides.md`)],
            [link('Editable article · Word', `${base}/article/prince-george-changed-sides.docx`)],
            [link('Article · PDF', `${base}/article/prince-george-changed-sides.pdf`)],
            [link('Image captions and editor notes', `${base}/article/editor-notes.md`)],
          ],
        },
        heading('download-heading', 'Explore the underlying material'),
        {
          id: 'download-list',
          type: 'list',
          items: [
            [link('District polygons · GeoJSON', `${base}/districts.geojson`), ' — two provisional land areas.'],
            [
              link('Boundary segments · GeoJSON', `${base}/boundary-segments.geojson`),
              ' — six separately described reconstruction segments.',
            ],
            [
              link('Boundary guide points · GeoJSON', `${base}/boundary-anchors.geojson`),
              ' — illustrative numbered-stop locations.',
            ],
            [
              link('Reference places · GeoJSON', `${base}/places.geojson`),
              ' — modern location points used in this story.',
            ],
            [
              link('Reconstruction notes', `${base}/data-notes.md`),
              ' — provenance, date correction and remaining work.',
            ],
            [
              link('Source provenance · JSON', `${base}/provenance.json`),
              ' — machine-readable source and reconstruction metadata.',
            ],
            [link('Story document · JSON', `${base}/story.json`), ' — the reusable PGMaps editorial content.'],
            [link('1920 poster in PofBC', source.poster1920), ' · ', link('1921 poster in PofBC', source.poster1921)],
          ],
        },
        {
          id: 'story-credits',
          type: 'credits',
          text: [
            'Historical legislation: Province of British Columbia, BC Laws historical statutes. Contemporary reporting: Victoria Daily Times. Poster reconstructions: PofBC. Story presentation: PGMaps, using the same editorial components as its Prague example. GIS source: the user-supplied British Columbia traffic districts package, version 0.1, with its provisional geometry retained and the 1921 statutory amendment incorporated into the display dates.',
          ],
        },
      ],
    },
  ],
}

const project = {
  version: 1,
  slug: 'bc-rule-of-road',
  title: 'Two rules. One province.',
  kind: 'map-story',
  theme: 'slate',
  owner: 'PGMaps · PofBC artwork',
  created: '2026-12-01',
  updated: 'Posters and newspaper article updated 2026-12-02',
  region: 'British Columbia · Prince George',
  status: 'Historical interpretation · provisional boundary',
  summary: doc.cover.summary,
  sourceNote:
    '1911, 1920 and 1921 Highway Acts; contemporary Public Works notice and newspaper reporting; supplied provisional traffic-district GIS, version 0.1; PofBC vector reconstructions. Modern basemap is for orientation.',
  details: [
    'Follow the July 1920 split and January 1, 1922, 6 a.m. changeover through a scrolling map story.',
    'Explore the two posters, Prince George’s District 2 setting, and six portions of the statutory dividing line.',
    'The final changeover time follows the 1921 amendment. The drawn boundary remains a provisional reconstruction.',
  ],
  image: {
    src: `${base}/media/cover.svg`,
    alt: 'A map of British Columbia introduces the two traffic districts and the province’s 1920–1922 change of driving rule.',
  },
  links: [
    { label: '1920 notice · PofBC', href: source.poster1920 },
    { label: '1921 notice · PofBC', href: source.poster1921 },
    { label: '1920 district definition', href: source.act1920 },
    { label: '1921 changeover amendment', href: source.act1921 },
    { label: 'Student-newspaper article · PDF', href: `${base}/article/prince-george-changed-sides.pdf` },
  ],
  catalogMetrics: [
    { label: 'Traffic districts', value: '2' },
    { label: 'Historical notices', value: '2' },
    { label: 'Boundary segments', value: '6' },
  ],
  layers: [
    { id: 'districts', label: 'Provisional traffic districts, 1920–1921', type: 'boundary', checked: true },
    { id: 'places', label: 'Present-day reference locations', type: 'point', checked: true },
  ],
  legend: splitLegend,
  scenes: doc.chapters.map((chapter) => ({
    label: chapter.title,
    title: chapter.title,
    text: 'British Columbia’s change from left-hand to right-hand traffic, explained with the notices, legislation and provisional geographic reconstruction.',
    focus: 'British Columbia, 1920–1922',
    visibleLayerIds: [],
  })),
  files: [
    {
      label: 'Story document',
      detail: 'Native editorial JSON with maps, chapters and citations; linked in Sources & map',
    },
    { label: 'District polygons', detail: 'Provisional WGS84 GeoJSON; linked in Sources & map' },
    { label: 'Boundary segments', detail: 'Six provisional segments with provenance; linked in Sources & map' },
    { label: 'Reconstruction notes', detail: 'Methods, date amendment and limitations; linked in Sources & map' },
    { label: 'Student-newspaper package', detail: 'Article, poster images, captions, source pages and GIS files; linked in Sources & map' },
  ],
  workspace: {
    type: 'story-map',
    schema: 'story-map-v1',
    accent: colors.right,
    document: { schema: 'pgmaps-editorial-v1', data: `${base}/story.json` },
    map: { ...provinceCamera, minZoom: 0, maxZoom: 14, basemap: 'auto' },
    options: { sectionUrl: true },
    layers: [],
    places: [],
  },
}

const outputs = [
  ['public/data/story-documents/bc-rule-of-road/story.json', doc],
  ['public/data/projects/bc-rule-of-road.json', project],
]
for (const [relativePath, value] of outputs) {
  const file = path.join(root, relativePath)
  const content = JSON.stringify(value, null, 2) + '\n'
  if (checkOnly) {
    const existing = await readFile(file, 'utf8').catch(() => '')
    if (existing !== content)
      throw new Error(`${relativePath} is stale; run node scripts/generate-bc-rule-of-road-story.mjs`)
  } else {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
  }
}
console.log(
  `${checkOnly ? 'Checked' : 'Generated'} BC rule-of-road story and project wrapper (${doc.chapters.length} chapters).`,
)
