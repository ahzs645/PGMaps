# Library study rooms, live

Answers `GET /study-rooms` with the free times of the UNBC Library's bookable study rooms for two weeks,
for the campus map (`docs/indoor-maps.md`, **Library study rooms**).

The library's booking site shows these times to anyone, but it does not let another website's page read
them. This Worker asks for them and passes them on. It has no key and keeps no account. It holds one answer for five
minutes, so the library gets at most one request in that time from each Cloudflare location. The site's
`robots.txt` asks for ten seconds between requests. The answer has free times only: nothing about bookings.

Only `https://pgmaps.ahmadjalil.com` may read it. A caller cannot change what is asked.

## Put it online

It is not online yet. It needs the Cloudflare account that has the other PGMaps Workers.

```sh
node --test scripts/library-worker/worker.test.mjs
npx wrangler deploy --config scripts/library-worker/wrangler.jsonc
```

Then set `VITE_LIBRARY_URL` to its address with `/study-rooms` where `.github/workflows/deploy.yml` builds
the site. Without it the page lists the rooms, their details and the hours, and links to the booking page
for free times. While developing, `npm run dev` answers at `__dev_library` with the same code.
