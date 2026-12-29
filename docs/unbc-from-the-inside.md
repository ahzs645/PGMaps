# UNBC from the inside

This PGMaps project follows the indoor street at the University of Northern British Columbia in Prince George. Open `/projects/unbc-from-the-inside` or follow a stop link such as `/projects/unbc-from-the-inside#lecture`. The reader changes floors automatically as the story moves from Student Street to the upper floor and back to the newer buildings.

## Sources

The 58-minute film *UNBC — The First Ten Years* was produced by the UNBC Office of Communications and digitized by the Northern BC Archives. The story uses stills from the supplied recording. Each frame filename gives the time in seconds. The links open the relevant passage using the [video ID in the supplied filename](https://www.youtube.com/watch?v=QAw5yWh65Vk). The full [59-scene guide](../public/data/story-documents/unbc/guide.pdf) also covers events beyond campus. The guide labels each still with its time in the recording. Links open a scene start where known and otherwise open the pictured frame.

[UNBC History](https://www.unbc.ca/about-unbc/history) provides dates and institutional context. The [university's current maps](https://www.unbc.ca/about-unbc/campus-maps) are the reference for wayfinding.

## How the places were matched

The two GeoJSON layers simplify the public UNBC scene in OpenIndoorMaps at revision `b37dee63fea9277a1bffd6919fbbe590b57853df`. Floor names follow the viewer. Room codes are directory identifiers and can differ from the floor number.

| Stop link      | Floor | Present-day reference | What the film shows                                           |
| -------------- | ----- | --------------------- | ------------------------------------------------------------- |
| #dining        | 1     | 07-301                | The upper dining level, one floor above the highlighted room  |
| #bookstore     | 1     | 07-240                | Ceiling openings for daylight in the bookstore                |
| #winter-garden | 1     | 07-216                | The future Winter Garden near this multipurpose hall          |
| #fees          | 1     | 07-204                | The corridor near the cashier's office                        |
| #library       | 1     | 05-136                | The library atrium near the service desk                      |
| #senate        | 2     | 03-1079               | A guide indicating the future Senate from an unfinished deck  |
| #lecture       | 2     | 06-213                | Stepped seating in the future Canfor Lecture Theatre          |
| #rotunda       | 2     | 04-259                | The junction between two wings of the research laboratory     |
| #bentley       | 1     | 07-180                | Plans for an indoor link presented during a speech            |
| #teaching      | 1     | 08-164                | The Teaching Laboratory site before construction was complete |
| #medicine      | 1     | 09-260                | The health sciences building under construction               |

Orange outlines highlight six present-day room footprints. The other five references have a marker only. A reference can locate the subject of a discussion even when the speaker was elsewhere. The sequence is for reading and does not establish a walking route or an accessible path.

## Map data

The source files are `app/campus-map/scene/1.bin` and `2.bin`. The conversion projects the drawing surfaces onto the local east and north axes (X and negative Z), traces boundaries between groups of triangles of the same colour and simplifies the edges where possible with a tolerance of about 0.09 m. The four styles distinguish background, rooms, shared space and stairs or ramps. These are drawing categories. They do not establish room use or access permissions.

The source of the geographic origin is `docs/continuation/unbc-20261018/systemic-pathways/summary.json`, under `alignment.originGeographic`. Local metres are scaled by the cosine of the origin latitude and converted through inverse spherical Mercator to longitude and latitude. The camera faces west so north appears to the right. The room markers use the label coordinates in the same drawings. The six reference polygons contain their respective markers.

The package lives in `public/data/projects/unbc-from-the-inside.json`. Its story document, frames, film guide and floor layers live together under `public/data/story-documents/unbc/`. Regenerate the catalogue with `npm run projects:index` when the project metadata changes. Run `npx vitest run src/maps/project-story/unbcStory.test.ts` to check the local assets, floors, camera positions and room highlights.
