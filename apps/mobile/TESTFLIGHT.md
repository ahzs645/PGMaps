# PGMaps Field on TestFlight

Use non-sensitive sample data. The beta uses the same bundle ID
and link scheme as production. Installing it can replace the App Store copy. Export important
projects first. The development and preview apps keep their own identifiers.

## Xcode Cloud by default

Use [**Release**](https://appstoreconnect.apple.com/teams/6b15de65-b6cd-4a22-bbbe-3070f738256b/xcode-cloud/products/e0d87b9b-82d1-4adc-a4cb-5ef849c41857/workflows/E7B6D5A5-666B-4F4C-A942-2807D1D984E5)
for a requested Field beta. [Push a new `field-testflight-` tag](#release-from-main-with-a-git-tag)
to `ahzs645/PGMaps` or [start the workflow manually](#manual-release) on `main`.
Choose one method per beta.
Successful archives go to **PGMaps Field Internal** and **PGMaps Field External**
in TestFlight. Apple may hold external delivery for beta review. Public App Review is separate.

Ordinary branch pushes, pull requests and other tags leave TestFlight alone.
Use the [unsigned checks](#unsigned-checks) for rehearsals.

The Expo SDK, prebuild and Metro still produce the app. Apple runs Xcode and manages
signing. Do not use EAS Build, including local mode. Leave over-the-air updates off for
TestFlight. When the native app settles, revisit [updates](README.md#updates) separately.
An existing embedded-only beta needs a new native build to start receiving updates.

| Setting | PGMaps Field |
| --- | --- |
| Apple team | `6347A46LMY` |
| iOS bundle | `com.ahmadjalil.pgmaps` |
| App Store Connect | [6846574919](https://appstoreconnect.apple.com/apps/6846574919/testflight) |
| Cloud counter | [Build Number](https://appstoreconnect.apple.com/teams/6b15de65-b6cd-4a22-bbbe-3070f738256b/xcode-cloud/products/e0d87b9b-82d1-4adc-a4cb-5ef849c41857/settings/build-number) |
| Workspace | [PGMapsField.xcworkspace](xcode-cloud/PGMapsField.xcworkspace) |
| Shared scheme | `PGMapsField` |
| Fallback credentials and submission | [@firstform/pgmaps](https://expo.dev/accounts/firstform/projects/pgmaps) |

### Verify the connected workflow

1. In Xcode, open
   `apps/mobile/xcode-cloud/PGMapsField.xcworkspace` and choose **Integrate → Manage Workflows**.
   Select the existing **Release** workflow for PGMapsField. Keep the development
   project under `apps/mobile/ios` untouched.
2. Check the shared scheme, automatic signing, a current stable Xcode
   on Apple silicon and the iOS **Archive** action in Release configuration. Under
   [Start Conditions](https://developer.apple.com/documentation/xcode/configuring-start-conditions),
   keep **Manual Start → Branch** on `main` and **Tag Changes → Custom Tags → Tags beginning with**
   on `field-testflight-`. Leave manual tag selection, branch changes and pull requests off. Check that
   [Distribution Preparation](https://developer.apple.com/documentation/xcode/configuring-your-xcode-cloud-workflow-s-actions)
   is **App Store Connect**. Confirm both TestFlight post-actions use the iOS archive
   and the groups above. Apple restricts edits to the Account Holder, Admins and App Managers
   for external distribution. The workflow needs no Expo login, distribution certificate,
   private key or App Store Connect API key. Apple stores the workflow settings outside Git.
3. At setup and after any fallback upload, open **Xcode Cloud → Settings → Build Number** and check
   [Next Build Number](https://developer.apple.com/documentation/xcode/setting-the-next-build-number-for-xcode-cloud-builds).
   Before delivery, it must exceed every uploaded or processing Field build, including
   any fallback upload. Only raise the counter. A local rehearsal reserves no number.

### Release from main with a Git tag

**Pushing the tag starts the release.** Creating or moving a remote tag beginning
with `field-testflight-` triggers Xcode Cloud. Use a fresh tag for each beta.
You can trigger a beta from Git without signing in to App Store Connect or publishing
a GitHub release.

For example, `field-testflight-1.3.1` is a valid tag. The suffix is a label. The app
version comes from [package.json](package.json), and Apple assigns the build number.
The commands below use a UTC timestamp so you can ship multiple betas of the same version.

For optional [tester notes](https://developer.apple.com/documentation/xcode/including-notes-for-testers-with-a-beta-release-of-your-app),
commit `apps/mobile/xcode-cloud/TestFlight/WhatToTest.en-CA.txt` before tagging.
Xcode Cloud uses the file for **What to Test** in both groups.
Update or remove it for the next beta so testers see current instructions.

From the repository root, switch to a clean `main` checkout and run
`git pull --ff-only origin main`. Refresh the [mobile dependencies and submodules](#unsigned-checks)
at their pins. When ready to distribute, run this block. It stops if the checks fail,
the checkout changes or the tested commit differs from the latest `origin/main`.

```sh
(
  set -eu
  test "$(git branch --show-current)" = main
  commit=$(git rev-parse HEAD)
  test -z "$(git status --porcelain)"
  npm --prefix apps/mobile run testflight:check
  git fetch origin main
  test "$commit" = "$(git rev-parse origin/main)"
  test "$commit" = "$(git rev-parse HEAD)"
  test -z "$(git status --porcelain)"
  tag="field-testflight-$(date -u +%Y%m%d-%H%M%S)"
  git tag "$tag" "$commit"
  git push origin "refs/tags/$tag"
)
```

The `main` check is local. Xcode Cloud builds the tagged commit even if it is off
`main`. If a push fails, check whether the tag reached GitHub before retrying.

### Manual release

Run `npm --prefix apps/mobile run testflight:check` on the current tip of `main`.
Choose **Start Build → Release → main**
in App Store Connect or start **Release** in Xcode's **Report navigator → Cloud → PGMapsField**.

### Verify delivery to both groups

1. In Xcode Cloud, confirm the source commit, pinned MapLibre revision in the post-clone
   log and final archive verification message. Check the version, permissions, embedded bundle and symbols.
2. Check that both **TestFlight Internal Testing** and **TestFlight External Testing**
   show **Succeeded**. Apple can show **Pending Beta Review** for the external group
   while internal testers already have access. Check the review status and automatic
   notifications before taking further action.
3. In [TestFlight](https://appstoreconnect.apple.com/apps/6846574919/testflight), open
   **PGMaps Field Internal → Builds** and **PGMaps Field External → Builds**.
   Confirm the same version and build number show **Testing** in both groups.

Never upload a Cloud build again from the mini. Only submit a tested version and build to
public App Review after a separate decision.

### How the workspace stays current

Xcode Cloud checks out submodules recursively before running any Field scripts.
Keep `vendor/threejs-worldgen` set to `update = none` in `.gitmodules`. Field
doesn't use that web renderer. Web and desktop builds explicitly fetch the pin
with `npm run worldgen:checkout` so the Blender files in Git LFS stay out of the build.

Xcode uses the checked-in project metadata to identify the product and shared scheme.
The [post-clone script](xcode-cloud/ci_scripts/ci_post_clone.sh) requires a fresh checkout,
initializes the shared sources, installs the standalone mobile dependencies, runs Expo
prebuild and installs CocoaPods in the Cloud workspace. Each archive uses the current
production config and Apple's `CI_BUILD_NUMBER`. It resolves the worker's pinned MapLibre
Swift package before Xcode's locked dependency check. A failure to build native terrain
stops the job. The [post-build script](xcode-cloud/ci_scripts/ci_post_xcodebuild.sh)
checks the app identity, version, build number, device platform, embedded bundle,
update settings and privacy manifest. Update the discovery files too if the app's
product, signing team, entitlements or scheme changes. Keep Pods, generated sources
and worker-specific package paths out of Git.

## Mac mini fallback

Use this route if Cloud is unavailable or still being set up. Run the commands below
from the **active MacBook checkout**. Xcode on `ios-mini` archives and signs Field.
Building and inspecting the IPA leave TestFlight unchanged.

1. Start from the intended clean commit with the [mobile dependencies](README.md#run-it)
   and submodules installed. Review `git status --short --branch`. The mini receives the
   **working tree**, including uncommitted files allowed by [`.easignore`](../../.easignore).
   Keep tokens, private keys, signing files and private field data out of the checkout.
2. Check `apps/mobile/package.json` for the marketing version. To change it, run
   `npm version minor --no-git-tag-version` in `apps/mobile` for a minor release and commit
   both package files. In App Store Connect, check TestFlight → Build Uploads, including
   processing builds. Pick the next unused integer. The command sets that number explicitly
   and verifies it in the archive and IPA. A local build does not reserve the number at Apple.
3. Run the checks and build. Replace `N` with the number from step 2.

   ```sh
   npm --prefix apps/mobile run testflight:check
   npm --prefix apps/mobile run testflight:mini:build -- --build-number N
   ```

The build uses the MacBook's existing Expo login for a read-only lookup of the Field App
Store certificate and profile. If needed, use `npx --yes eas-cli@28.3.1 login` in
`apps/mobile` and verify `npx --yes eas-cli@28.3.1 project:info` shows `@firstform/pgmaps`.
The lookup uses internal credentials modules from that pinned CLI. Recheck them before
changing the pin. The build does not create, rotate or revoke credentials.

The script uses the same SSH host and CocoaPods installation as
`~/.local/bin/pgmaps-ios`. It needs the mini awake, a verified SSH host key, Xcode,
Node 22 or later and `~/Developer/iOS/PGMaps-Hybrid/.pgmaps-hybrid` on the mini. It uses
a fresh directory beside the simulator mirror. Expo prebuild generates the production
project with `PGMAPS_FIELD_TESTFLIGHT=1`, which disables over-the-air updates.
The signing pair travels separately over SSH on standard input. The mini installs a temporary
keychain and provisioning profile for the archive and export, then removes both. The
Expo login stays on the MacBook.

Keep the printed IPA path under `~/Downloads` on the MacBook and the matching
`.xcarchive` with symbols under `~/Library/Developer/Xcode/Archives` on the mini.
Record the commit, version, build number and file paths together. Check the privacy
manifest, permissions and encryption answers. Location can place notes and order results.
Online providers can infer the area being viewed. Background location continues a track
the user starts. Photos and exports can include precise locations and original metadata.
Drawing on an image does not redact it.

### Inspect and upload the fallback IPA

Use the exact absolute IPA path printed by the build. A dry run verifies the code signature, app identity,
version, iPhone platform, embedded update policy and distribution profile without an upload.

```sh
npm --prefix apps/mobile run testflight:mini:submit -- --path "/absolute/path/to/PGMapsField.ipa" --dry-run
```

Only when an upload is requested, confirm the printed version and number against the
candidate and recheck Build Uploads. Use the same file with [EAS Submit](https://docs.expo.dev/submit/ios/).

```sh
npm --prefix apps/mobile run testflight:mini:submit -- --path "/absolute/path/to/PGMapsField.ipa"
```

This uses the existing App Store Connect submission credentials and the destination in
[`eas.json`](eas.json). It never selects a cloud build. Wait for processing in App Store
Connect and resolve any compliance prompts. Raise the Cloud counter above the uploaded
number if needed. Cloud post-actions do not run for a mini upload. For a release to all
testers, review the notes and feedback address, add both existing groups to the build
and enable automatic notifications. Submit for TestFlight beta review if prompted,
then check each group's **Builds** tab. Public App Review is separate.

## Unsigned checks

For a fresh checkout, run these commands from the repository root before the checks.
The app needs both the toolkit’s nested GraphKit and the React sources in `vendor/graph-kit`.

```sh
git submodule update --init packages/geo-toolkit vendor/spinnerwheel vendor/bcdatamapper vendor/pgmaps-story-prague vendor/graph-kit vendor/hart-ski-hill
git -C packages/geo-toolkit submodule update --init -- src/graph-kit
npm --prefix apps/mobile ci
```

- `npm --prefix apps/mobile run testflight:check` checks mobile types and tests, Expo Doctor,
  module linking, prebuild, permissions, icons, the splash screen and the embedded Hermes
  bundle and assets in an isolated copy. It needs macOS and no signing credentials.
- `npm --prefix apps/mobile run testflight:cloud:check` sends filtered sources and the
  checked-in Cloud workspace to a fresh directory on the mini. It exercises both Apple
  hooks and a locked, unsigned iOS archive. It cannot test Apple's GitHub permissions,
  a cold worker's tool installation or Apple's managed signing.
- `npm --prefix apps/mobile run testflight:native` runs the packaging checks and archives
  an unsigned Release for a generic iOS device on the mini. An archive catches duplicate
  MapLibre signatures that a simulator build can miss.
- **Actions → Field iOS unsigned check → Run workflow** runs tests and an unsigned archive
  on a GitHub macOS runner. There are no signed releases, uploads, secrets or push triggers.
- If the mini is unavailable, report the connection failure and continue local checks.
  Keep the simulator smoke test (`~/.local/bin/pgmaps-ios verify`) separate from signing.

## Suggested tester notes

### New in 1.3.0

In **Maps**, tap **+** and try importing a PGMaps Mini map ZIP from Files or a
Google Drive link that allows downloads without signing in. Reopen the same link
and check the existing copy before updating. In **Maps → Map options → Settings**,
switch to List, restart Field and check that it remembers your choice.
Try the new Climate Vulnerability, Fallout Sites, MSP Facility Payments and Wait Times
maps in Projects.

### New in 1.2.1

Try **Free ride** on Hart and Revelstoke on an iPhone. Check **Ride options → Renderer**
for SmartImposter online, then start a new ride offline and check for Three.js.
Pause and try **Resume ride**, **Best times** and **Back to trail map**.
In **Maps → UNBC campus**, open Floor 1, switch between 2D and 3D and try each floor
from the basement to Floor 4.

### New in 1.2.0

Open **Maps → Ski Hills** to explore Hart and Revelstoke in native 3D.
Both hills include terrain, trails and rides. Switch between 2D and 3D,
plan a route and try a ride without a separate download. If 3D is unavailable,
the local trails remain usable and you can open the online view inside Field.
Try both hills offline, then reconnect to test satellite imagery and map labels.

### New in 0.6.0

Plan a loop by time or distance, compare routes and pick trail sections to include or avoid.
Open Field to keep the same map and route in view. Try the updated results table and explore
larger project maps as you zoom.

### Upgrade checks

1. Export important work before installing over the previous build. Check saved maps,
   downloaded areas, notes, photos and the default map after the upgrade.
2. On a compatible Mini map, plan a loop, include one trail and exclude another. Change the
   target and confirm the choices survive recalculation. Switch between Explore and Field.
3. Scrub a trail elevation graph and check the marker follows your finger while the sheet
   stays still. Expand and collapse the results table, then search and select a row.
4. Open a species-at-risk project, zoom to individual observations, tap a point and compare
   its details with the same record on the web.

### First install checks

PGMaps Field lets you explore local maps, save an area offline, and collect observations with
photos, drawings and GPS tracks. Use sample locations and pictures you can share.

1. Open Maps and select Food Safety. Search, tap a result, try the spinner and save a small
   area with streets. Deny location once and check that you can still browse.
2. Enable airplane mode, close and reopen the app and find the saved area. Check street
   labels, tap a record and add a point, line and polygon. Attach and mark up a photo.
3. With location allowed, start and stop a short GPS track. Lock and unlock the phone during
   recording. Confirm the route was saved and recording stops when requested.
4. Open a sample georeferenced PDF and a project with terrain. Inspect an alignment, export
   the project to Files, then reopen it in desktop Explorer. Check the shapes, photos and map.
5. Report the version and build number under **Field → Packs and basemaps → About**,
   device model, iOS version, connection status, steps, expected result and actual result.
   Avoid screenshots with private locations. See the [full device checklist](README.md#first-device-run).

## Preparing for the App Store

- Match the Git commit, signed archive, marketing version and Apple build number to the tested IPA.
  Verify both a fresh install and an upgrade on iPhone and iPad. Include background recording,
  denied permissions and relaunching offline. Use public sample data for
  [screenshots](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/).
- Open [support](https://pgmaps.ahmadjalil.com/field/support/) and
  [privacy](https://pgmaps.ahmadjalil.com/field/privacy/) from Maps → Map options → Settings and from About.
  Both pages must also work without the app. Use those URLs in App Store Connect.
  Confirm the mailbox is monitored. Review maps, weather, elevation, package links, exports
  and support practices against the selected build's [privacy disclosures](https://developer.apple.com/app-store/app-privacy-details/).
- The TestFlight build embeds the bundle and disables Expo updates. About shows the installed
  version and build number so the same tested binary can go through App Review. Verify both
  numbers and repeat the checks above on that exact candidate.
- Confirm distribution rights for any bundled or promoted maps. Give reviewers an accessible
  sample and steps to start and stop a track. Check the selected build and metadata in
  [App Store Connect](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/)
  before requesting review.
