# Run a PGMaps tool on its own site

A server can use the published PGMaps build and give it a shorter navigation bar and a limited set of pages. The main PGMaps site keeps its usual navigation. The standalone header has the site's name, Share and a light or dark mode switch. Tools can add their own controls with `StandaloneActions` from `src/components/layout/StandaloneHeader.tsx`.

## Campus

The [photo server and public gateway](photo-library-server.md) already mark the HTML they serve. They need no additional configuration.

| Server marker | Starting page | What can open |
| --- | --- | --- |
| `pgmaps-public-photos` set to `1` | Campus photo map | Photos, panoramas, model comparisons, proposal links and the two levels of key access |
| `pgmaps-photo-library` present | Campus map | All campus views, including the editor, building plans, walks, photo matching, private library, workplace, Immich, walking distances and live building simulation |

On the private site, use the **UNBC Campus Map** menu for shortcuts. The campus map and photo library retain their own tools. The public site keeps the photo ID and proposal fragment. A link to a private view opens the public photo map. Matching the public marker takes precedence over any other marker.

## Serve another tool

Serve the current PGMaps HTML on your own origin. Add this tag once in the head of every app entry page, including the fallback for direct links. For example, to open Air Quality and keep the food map one click away, use this configuration.

```html
<meta name="pgmaps-standalone" content='{
  "title": "Community maps",
  "home": "/airquality",
  "routes": ["/foodmap"],
  "menu": [
    {"label": "Air quality", "to": "/airquality"},
    {"label": "Food map", "to": "/foodmap"}
  ]
}' />
```

- A single tool needs only a title and home. Use an existing PGMaps path for home. It may include a query such as `?view=photos`. Keep paths local and absolute.
- The home path is included automatically. List each additional path in `routes`. A path does not include its subpages.
- To limit views, add `"allowedViews": ["photos"]`. Include an empty string to allow the default view. Omit this setting when a tool needs all its views.
- To restrict query parameters as well, add `"parameters": ["photo"]`. The router keeps `view` and the fragment. These rules apply to every path in the configuration.
- The optional menu must point to permitted destinations. A malformed configuration shows an error. The URL cannot change the site configuration.
- Use a dedicated hostname and serve the same app assets and required data files. For each new PGMaps release, keep adding the tag to the current HTML. No fork of the map code is needed.

The router replaces an out-of-scope address with the home address before mounting a page. A server may reject a request before PGMaps loads. Route restrictions govern navigation only. Enforce API and data access separately on the server. Keep private photo library endpoints off public hosts.

## Verify a site

Open the home URL and a direct link. Try an unrelated path and use the browser back button. Check the menu on a narrow screen. Confirm that a normal PGMaps deployment still opens with full navigation. The profile tests are in `src/lib/standalone.test.ts`.
