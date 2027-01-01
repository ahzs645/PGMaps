# Library study rooms, live

**Status: not online.** Nothing is set up on Cloudflare, and the site is built without its address. Until
then the map links to the library's booking page for free times. Everything else about the study rooms works
without it, the opening hours included.

Answers `GET /study-rooms` with the free times of the UNBC Library's bookable study rooms for two weeks,
for the campus map (`docs/indoor-maps.md`, **Library study rooms**).

## Why it is needed

The library's booking site shows these times to anyone, but it does not let another website's page read
them. This Worker asks for them and passes them on. It has no key and stores no accounts or people.

- It keeps one answer for five minutes, so the library gets about one request in that time from each
  Cloudflare location. The site's `robots.txt` asks for ten seconds between requests.
- The answer has free times only: nothing about who booked, and none of LibCal's booking codes.
- Only `https://pgmaps.ahmadjalil.com` may read it, and a caller cannot change what is asked.
- When the library does not answer it says so, and the page shows its link instead.

## Put it online

It needs the Cloudflare account that has the other PGMaps Workers, signed in with `npx wrangler login`.

1. Test it, then publish it:

   ```sh
   node --test scripts/library-worker/worker.test.mjs
   npx wrangler deploy --config scripts/library-worker/wrangler.jsonc
   ```

2. Wrangler prints the address. Add it with `/study-rooms` beside `VITE_NECHAKO_GATEWAY_URL` in
   `.github/workflows/deploy.yml`:

   ```yaml
   VITE_LIBRARY_URL: https://pgmaps-library.<account>.workers.dev/study-rooms
   ```

3. After the site is built again, open `/dev/indoor-maps?view=study`. It should say when the times were checked.

To turn it off, take `VITE_LIBRARY_URL` out and build the site again, then
`npx wrangler delete --config scripts/library-worker/wrangler.jsonc`.

## Try it without Cloudflare

`npm run dev` answers at `__dev_library` with the same code, so the live times work on a local copy.

## Still to check

- Whether LibCal lists the half hour now running. The page is worded for either (`docs/indoor-maps.md`).
- LibCal also has an official API, which library staff can give access to. It would be steadier than the
  booking page's own request, which can change without notice.
