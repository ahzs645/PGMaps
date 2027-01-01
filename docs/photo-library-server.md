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

| Part                                     | Where                                                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The server: one file, Node only          | `scripts/photo-library-server/server.mjs`                                                          |
| Putting it on a cluster, and updating it | `scripts/photo-library-server/deploy.mjs` (`npm run photo-server`)                                 |
| The page's side of it                    | `src/pages/dev-indoor-maps/photos/photoServer.ts`, used by `libraryStore.ts`, and `JoinServer.tsx` |

## Bring in new features

**Browsers that joined from the public site get them with every release to `main`.** Nothing is done on the server.

To try a feature with the real photos before that, run `npm run dev` and join the server from there. Changes you make to photos
are real ones.

The page that the server itself shows is the public one as well, unless you send it another:

| Command                            | What it does                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run photo-server`             | builds the page as it is in your checkout, committed or not, and sends it with `server.mjs` |
| `npm run photo-server -- --public` | sends `server.mjs` alone, and shows the public page from then on                            |

Use the first to let others try something that is not on `main` yet. Such a page stays as it was sent, so go back with
`--public` when it is released: until then the server goes on showing the old page, however many releases follow. Only files the server does not have are sent. Run either one when `server.mjs` itself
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

## Photos from Immich

**Immich** on the photo map, or **From Immich** in the workplace, shows the photos of a person's own [Immich](https://immich.app): those
taken on campus first, by day. The ones that are in the library already are marked, and open there. Choose others singly, by the day (Shift for a
row of them), or all that have a place, and **Bring in** adds a copy, as **Add photos** does. A photo with GPS goes on the map at that place at once.
Immich's own search finds photos by what they show.

A page may not ask Immich directly, since Immich answers its own page only. The photo server passes the question on:

```bash
npm run photo-server -- --public --immich https://<immich address>
```

- **Each person uses their own key**, made in Immich under Account settings, API keys. It needs `asset.read`, `asset.view` and `asset.download`, and
  nothing that changes anything. It stays in that browser and goes along with each question. **Never give the key to the server:** it has no
  sign-in, so everyone on the network would see all of those photos.
- The server only reads: the list of photos, a search, and a photo in three sizes. It leaves out who is in a photo, and photos that were archived or locked.
- `immich-notes.json` beside the projects, if there is one, says what photos show: `[{ "id", "building", "level", "where", "use", "same" }]`. Photos in it count as
  taken on campus, and what it says goes into the record. `use` is `place`, `area` for a crowd or a close-up,
  or `no` for one that shows no place, and `same` names the best of several alike. The list beside the filters goes by both.
- In a page run with `npm run dev`, `IMMICH_URL` in `.env.local` does the same for a browser on that computer, and `IMMICH_NOTES` names the notes.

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

More ways to make splats, and starting one from the map, are [a proposal](photo-library-server-splats.md).

## Making splats on your own Mac

```sh
npm run splats -- here <folder> --title "Courtyard"
```

This costs nothing, and the photos stay on the computer. The first time it fetches [Spirula Studio](https://github.com/harry7557558/spirula-studio)
(89 MB, one version, held to its checksum). It then trains, packs the splat small, and puts it among the project's 3D views. The same
title again replaces it.

- **The folder** has `images/`. With `sparse/0/` as well, as COLMAP leaves it, those cameras are used, and the splat keeps the metres
  they are in. Without it Spirula works out the cameras first, and the splat is then not in campus metres.
- **How long:** the courtyard's 46 photos took about 35 minutes on an M2 with 16 GB, at the settings it starts with. Leave the Mac awake.
- `--steps`, `--splats` and `--shrink` (2 halves the photos' sides) trade time for detail. `--keep` leaves what it worked with in
  `node_modules/.cache/splats`; after a failure that is there anyway.
- Spirula is GPL-3. It stays a program of its own that is run, never copied into this repository or into the page. It runs with its
  network shut off. On another kind of computer install it yourself and put its path in `SPIRULA`.

## Making splats on Colab

```sh
npm run splats -- start <folder> --title "Courtyard" --gpu T4 --minutes 60
npm run colab -- status         # how far it is, and the compute units left
npm run colab -- get <job> <folder>
```

It rents a GPU machine from Google through the [Colab runner](colab-jobs.md), trains with
[gsplat](https://github.com/nerfstudio-project/gsplat) (Apache-2.0), and gives the machine back. The splat then appears among the project's
3D views. The computer that asked for it can be turned off meanwhile.

- The folder is a COLMAP one: `images/` without lens distortion, and `sparse/0/`. The splat keeps the metres its cameras are in.
- The photos of a job are sent to Google while it runs.
- Of the photo server's disk the runner sees the 3D views only.

## Matching on Colab

```sh
npm run photo-matching -- start <folder>       # a folder of photos
npm run photo-matching -- immich --gps         # photos of UNBC in one's own Immich
npm run photo-matching -- immich --panoramas   # those not found that way, once more with street panoramas
```

This finds where photos were taken, all in one go, through the same [Colab runner](colab-jobs.md). It sends them, waits, and brings
home `results.json` and one picture per photo to compare: the photo, the model from the place it found, and the placed photo that helped most.
Nothing is sent to the photo library.

- **How it looks for a place:** near where the phone was, if it knows. It takes the 24 placed photos there that look most like the new one (by MegaLoc), finds the
  points they share, puts those on the campus model, and works out a camera for each floor they are of. The floor that agrees best is the answer.
  Of a floor that was noted there are 12 at least among the 24, but the note does not decide. It then draws the model from there and matches the photo with that.
  Outdoors it also tries pictures of the model by themselves.
- **The graphics card draws the model** (`code/gl.py`, OpenGL without a screen), in about 4 ms a picture instead of 700 ms by casting rays on the
  processor, and the distances are the same to under a millimetre. A Colab T4 machine has only two processor cores, so whatever is left to them decides the
  speed: photos are matched two at a time. Without such a card it casts rays, as before.
- **A photo with GPS needs none of this to be on the map.** It goes to its GPS place as soon as it is added. Matching makes that place finer and gives the direction.
- `photos.json` in the folder may say more of each photo: `[{ "file", "id", "spot": { "lng", "lat" }, "error", "inside", "floor" }]`.
  For a photo without GPS, name the building you see: `spot` in its middle and `error` its size in metres. 115 of 211 photos
  that had no place then found something to look at, and 27 of those held.
- **Which answers are taken** (`sure` in `rows.mjs`): a score of 60, or enough points on both photos and model that agree, and no more than 60 m from the
  phone's place. A camera behind a wall, under the ground or on its side is refused. Look through the pictures all the same: 16 of the first 119 taken were wrong.
- **What to look at first** is in a note's `doubts` (`doubtsOf`): it was found on another floor than was noted, photos of a second floor fit nearly as well,
  or the photos and the model put it more than 10 m apart. These are no reason to refuse an answer. Of 31 taken with the two more than 10 m apart, 26 were
  right (84%, and 87% of all): refusing every one over 5 m apart would have lost 31 right answers to be rid of 7 wrong ones. No single number of an answer tells
  the wrong ones from the right ones. The trials are in [research](research/photo-matching-audit-2026-12-31.md).
- **With `--panoramas`** a photo that may be outdoors is held against the street panoramas near it too: the six nearest within 45 m of the phone's place, from the
  photo library, each looked at in eight directions (`code/around.py`). `start <folder> --panoramas` does it for every photo of the folder. With `immich` it is a second run, for the photos
  that a run without found no place for. The phone's lens is held to where it is known. Look through these pictures with more care: of ten
  answers taken for photos that nothing had placed, six were right. See [the trials](research/photo-matching-audit-2026-12-31.md#street-panoramas).
- **From Immich** it takes the photos of `IMMICH_NOTES` that show a place, one of each group alike, that were not tried yet. The cameras it finds go into the
  notes, so a photo brought into the library later has its place already, marked to be looked at.
- **The kit** has the model, its pictures and the placed photos (0.5 GB). It is kept on the cluster, not here, and is as old as the day it was made.
  Make it again after many photos were placed or the model changed: `npm run photo-matching -- kit <folder>`, with `model/`, `v/`, `rf/` and `data/` as in
  the `model-matching` folder on the cluster's work disk.
- Photos are sent to Google while a job runs. None stays there or on the cluster.

## Corrections people asked for

People mark photos on the page that need correction, with comments and notes on the picture. `npm run photo-corrections -- list`
shows them, `get <folder>` fetches what is needed to work on them, and `answer <id> --text "…" --go` answers in the photo's
talk. An open page shows it within a minute. The server itself has to know of comments: bring it up to date (`npm run photo-server`) with the page. The
address comes from `PHOTO_SERVER_NAME` in `.env.local`. It backs up each record before it changes it, and refuses a folder inside the
repository. See [Corrections](indoor-maps.md#corrections).

## Matching many photos at once on the cluster

A whole walk of indoor photos is matched outside the page, where there is room for the photos and the feature database. That
runs beside the photo library, as the suspended cron job `photo-matching` with a disk of the same name. It was put there by
hand: nothing in this repository makes it. `/work/README.txt` on its disk says what each folder is.

```bash
kubectl -n pgmaps-photos create job --from=cronjob/photo-matching match-1
kubectl -n pgmaps-photos logs -f job/match-1
```

- **The job makes the feature database only**: the marks in each photo, and which photos share them (COLMAP's SIFT, through
  `pycolmap`). Solving the cameras and sending them to the library are scripts in the same folder, run by hand after it.
  [Placing a whole indoor walk](indoor-maps.md#placing-a-whole-indoor-walk) has the rules they keep to.
- **It took 16 minutes and 2 GB of memory** for 630 photos. It may use 2.5 GB and four processors. Do not raise that without looking
  at what the machine has free: the photo library is on the same one.
- **To try it first**, put a number in `/work/limit`: only that many photos are used, and the full database is left alone.
- **For another walk**, add its photos to `indoor/img` and `indoor/man.json`, and its first and last number to `runs` in `/work/feat.py`.
  The numbers there now are those of December 2026.
- It reads the library's photos and cannot change them.

## Another project

The server takes any project name of letters, digits and dashes, and makes its folder with the first photo. A page gets a library of
its own with `photoServer(root, '<project>')`.

## Share the campus photo map publicly

Both server addresses use [standalone mode](standalone-tools.md). The private address keeps the full campus workspace and the public address opens the photo map only. The ordinary PGMaps site keeps its global navigation.

Use a dedicated HTTPS hostname. The optional gateway in `scripts/photo-library-server/share` publishes **all current and future photos** in one UNBC library, including unplaced ones. Anyone can copy the pictures, dimensions, positions, floors, camera settings and whether a place is a good match or a person checked it. Check permission to publish before enabling it. It re-encodes the images and omits embedded metadata, filenames, notes, phone records, credits and other private fields. Text and faces visible in the picture remain visible.

The public address opens `/dev/indoor-maps?view=photos`. It uses the same PGMaps map, filters, placement form and model as the private page. **Suggest perspective** makes a link with the proposed camera in the fragment. Send that link to an editor. Opening it previews the change. There is no submission inbox. **Editor sign in** accepts either key.

| Access | Allowed changes |
| --- | --- |
| Visitor | Preview proposals and copy links |
| Editor | Also save positions, direction, tilt, floor, title and building, and upload a public photo |
| Manager | Also remove one photo after confirmation. Its files move to the private library's `removed/` folder |

### Set up a gateway

1. Keep the normal photo server on the private network. Use its public page mode (see **Bring in new features**). The sharing gateway requests the published shell and static assets through that server. It replaces the private library setting with the public mode switch. A missing switch fails closed. Normal PGMaps deployments leave public mode off.
2. Inside `scripts/photo-library-server/share`, use Node 24, run `npm ci` and `npm test`. The test uses temporary files. To provision new keys once, run `node make-keys.mjs /path/to/new-private-folder` outside any repository or web root. Keep both text files private. Grant each person only the key for their level. Mount only `digests.json` read-only at `/keys/digests.json` or set `KEY_FILE` to its path. For an existing installation, reuse the current digests. Replacing a digest revokes that role's sessions.
3. Set `PUBLIC_HOST` to the external hostname without a scheme. Set `PHOTO_LIBRARY_URL` to one internal project URL such as `http://photo-server/photo-library/unbc/`, including the trailing slash. Start `node server.mjs` as an unprivileged user on a private network. It listens on port 8080. Use one replica. Four-hour sessions are held in memory and expire on restart.
4. Point the tunnel only at this gateway, preserving the public Host header. Restrict ingress to the connector and egress to DNS and the private photo server. Keep the photo server and Immich off the tunnel. Bypass edge caching for the HTML, `/api/*` and `/image/*`. Use the normal HTTPS origin for writes. Check `/ready`, open the map, and verify that `/photo-library/` is unavailable through the public host.
5. Each successful Pages deployment updates the interface on reload. The library refreshes once a minute while visible, preserving an active edit. The gateway checks the saved version before a write. Changes to the gateway program itself require a separate rollout. To withdraw public access, disable the public route.

Uploads are JPEG, PNG or WebP, up to 12 MiB and 45 megapixels. The server stores a re-encoded copy. Test writes using a separate sample library before connecting a live one.
