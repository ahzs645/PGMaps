# A server for a project's photos

The campus photo map keeps its photos in one browser. A photo library server keeps them for everyone on its network, and
fills as photos are added. The UNBC indoor maps are the first project on it.

It holds the photos and all that is known of them: where each was taken, its height, the way it looks, its tilt, roll and
lens, how that was found and how sure it is, what the phone itself recorded, notes, and the to-do list. A match made in one
browser is there for all.

**Any browser can join it.** The page and the server are separate: the page comes from the public site, or from a copy run on
your own computer, and new features come with the page. The matching runs in the browser. The server only keeps things.

## Join it

On the photo map, choose **Join a photo server** and type its address, or open a link from **Copy link to join**. The browser
remembers it. From then on **Add photos**, places and matches go to the server. **Leave server** goes back to the photos that this
browser kept itself, which stay as they were.

- The device must be on a network that reaches the server.
- Chrome asks once whether the site may reach devices on your local network. Allow it.
- A link only fills in the address. Nobody joins without pressing **Join**.

The server also has the page itself, at `https://<address>/dev/indoor-maps?view=photos`. Nothing has to be joined there.

| Part | Where |
| --- | --- |
| The server: one file, Node only | `scripts/photo-library-server/server.mjs` |
| Putting it on a cluster, and updating it | `scripts/photo-library-server/deploy.mjs` (`npm run photo-server`) |
| The page's side of it | `src/pages/dev-indoor-maps/photos/photoServer.ts`, used by `libraryStore.ts`, and `JoinServer.tsx` |

## Bring in new features

**Browsers that joined from the public site get them with every release to `main`.** Nothing is done on the server.

To try a feature with the real photos before that, run `npm run dev` and join the server from there. Changes you make to photos
are real ones.

The page that the server itself shows is the public one as well, unless you send it another:

| Command | What it does |
| --- | --- |
| `npm run photo-server` | builds the page as it is in your checkout, committed or not, and sends it with `server.mjs` |
| `npm run photo-server -- --public` | sends `server.mjs` alone, and shows the public page from then on |

Use the first to let others try something that is not on `main` yet. Such a page stays as it was sent, so go back with
`--public` when it is released. Only files the server does not have are sent. Run either one when `server.mjs` itself
changes. The photos, places and matches are not touched. `https://<address>/photo-library/` says which page is shown:
`"page":"public"`, or the branch, commit and time of the build, with `edited` when it had changes that were not committed.

A page sent from a checkout still takes the site's data (`/data/…`) from the public site. New data has to be published before it
shows there.

## Set it up

It needs a Kubernetes cluster with a `local-path` storage class and Traefik, a machine whose `kubectl` may change it, and a
name that leads to the cluster with a certificate. A page on `https` cannot load photos from a plain `http` address.

```bash
npm run photo-server -- --ssh <host> --name <photos.example.org>
```

Both are remembered in `.env.local`, which git leaves out. **Never write the address, a photo, or a record of where one was
taken into this repository**: it is public. `--print` shows what would be applied. `--storage` sets the room for photos (20 GiB).
Everything is in the namespace `pgmaps-photos`.

Without a cluster: `DATA_DIR=<folder> node scripts/photo-library-server/server.mjs`, then open
`http://localhost:8080/dev/indoor-maps?view=photos`.

## What it keeps

```
<project>/records.json         places, matches, notes and the to-do list
<project>/earlier/             the records as they were, one a day, 30 days
<project>/pictures/<id>        the small picture of each photo
<project>/files/<id>           the photo: a JPEG, 1800 pixels long, or 4096 for one of all round
<project>/removed/             pictures of photos that were removed
<project>/views/<view>/        pages of 3D views
```

**The originals are not kept.** The browser makes the copy, without the place and time that the phone wrote in the file. Those go
in the record. Keep your own files.

Two people can work at once. Only the records that changed are sent, and the later change to a photo is the one kept. A page shows
the others' changes when it is loaded again.

## Who can see it

There is no password. **Anyone on the network that reaches the address can see, change and remove photos.** Removed photos are put
aside, not deleted. Only a PGMaps page may ask it for anything: one from the public site, from the server itself, or run on the
person's own computer. `ORIGINS` adds other sites. Do not give it a name that leads to it from the internet without
putting a sign-in in front.

The photos are on one disk. Back up the `pgmaps-photos` volume, or use **Save**, **Everything, with the photos** on the page.

## Move photos to it

Before you join: **Save**, **Everything, with the photos**. Then join, and **Add photos** with that file. Matches come with them.

## 3D views beside the photos

A page of a 3D view made elsewhere, such as a walk through Gaussian splats, can be kept beside a project's photos. The photo map
then has a button for it.

```bash
npm run photo-server -- --view <folder> --page <page.html> --title "Campus walk in 3D"
```

The folder holds the page and all it needs. The same title again replaces it. A view comes this way only, never from a
browser: it runs as the server's own page.

[Making splats on the server](photo-library-server-splats.md) is a proposal, not built yet.

## Another project

The server takes any project name of letters, digits and dashes, and makes its folder with the first photo. A page gets a library of
its own with `photoServer(root, '<project>')`.
