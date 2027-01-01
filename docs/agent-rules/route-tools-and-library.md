# Agent rules: Route tools, library and sharing

> Rules for agents working on the shared route tools (`src/lib/routeTools`, `src/components/route-tools`), the personal library (`src/lib/library`, `src/components/ui/library-panel.tsx`, `src/components/ui/map-library-layer.tsx`, `apps/mobile/src/library`) and share links and files (`src/lib/share`, `src/lib/siteConfig.ts`). Added 19 December 2026. The root `AGENTS.md` holds here too.

## Route tools

- Route arithmetic (profiles, gain and loss, travel time, snapping, the fly-along camera) lives in `src/lib/routeTools` and nowhere else; a page or Field imports it and does not reimplement it (`docs/route-tools.md`).
- Never route over terrain by least cost. A route follows mapped lines or is a straight line labelled "Not on a mapped trail" (owner decision, for safety).
- Lines join only at shared vertices, or where a line's end lies on another line, through `lineNetwork.ts`; a crossing in the drawing is not a junction.
- Gain and loss use 3 m hysteresis (`ELEVATION_HYSTERESIS_METRES`), and travel time uses the same threshold, so the two never disagree.
- Moving along the profile chart updates only the cursor marker (the cursor store), never page state. The fly-along driver moves the camera only with `jumpTo`, and reduced motion shows a still overview.
- Driving routes (`src/lib/tripPlanner`, the toolkit's `road-search`) follow the National Road Network. Never commit anything derived from the Digital Road Atlas: it is "Access Only" (`docs/trip-planner.md`).
- While a route is drawn or edited, every other click target on the map ignores the click.

## Library and sharing

- A share is a copy: a link or file never carries a local id, revision, tombstone, folder, device path or photo metadata. A shared list carries one random share id, and items are matched on import by content hash (`src/lib/library/hash.ts`). New share kinds go into the `{ v, kind, data }` envelope (`src/lib/share/envelope.ts`), never a new format; the older outdoors plan, score builder and `#field=v1.` links keep decoding.
- A share link stays under 7,500 characters (Field's inbox refuses over 8,192); past that, the share is a `.pgmaps.json` file with the same envelope.
- A trip (`/trips`, `src/lib/trips/`; doc **Trips**) is the `trip-plan` share kind, the whole trip with its places inside, and `/s` opens each kind on its page (`PAGE_FOR`, `src/pages/SharedLink.tsx`). Other sites write this shape: never change what a field means, and keep the pinned link in `trips.test.ts` opening. `mergeTrips` only adds: never remove, move or overwrite what the person has. A reader of any share takes it through `readShareAsList`, so a kind without a page there still opens.
- The site origin lives only in `src/config/site.json`; new code reads `SITE_CONFIG`, `siteHost()` or `SITE`, never a written-out `https://…` origin. iOS associated domains and `/.well-known/apple-app-site-association` are generated from it.
- Do not move `actions/upload-pages-artifact` to v4: it drops `.well-known`, and universal links stop working with no error.
- A private copy (`src/lib/share/privacy.ts`, doc **A private copy**) is opt-in and off by default. Every new share or export of a plan, list or track applies the one `SharePrivacy` choice to the copy that leaves, never to what the person keeps, and says what was left out. Never add a second privacy setting.
- Visits (`LibraryItem.visits`) are the person's own: never in a share, an export or the content hash.
- The backup format (`src/lib/backup/format.ts`) also seals files sent from a computer. A key is used for one file only, since a frame's number is its nonce: never reuse a code or salt. A restore only adds.
- `scripts/send-to-phone.ts` serves one sealed file, once, on one private address, and the code stays out of the request. `readOffer` accepts private addresses only; never widen it to a public host or a name.
- Opening a shared link previews it and saves on one optional click; it never forces a step before the person can use the map.
