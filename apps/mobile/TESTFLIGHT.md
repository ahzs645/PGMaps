# PGMaps Field on TestFlight

Start with an internal group and non-sensitive sample data. The beta uses the same bundle ID
and link scheme as production. Installing it can replace the App Store copy. Export important
projects first. The development and preview apps keep their own identifiers.

## Check a candidate without an Apple or Expo login

From the repository root on macOS with Node 22 or later, npm and Xcode installed, run

```sh
git submodule update --init packages/geo-toolkit vendor/spinnerwheel vendor/bcdatamapper vendor/pgmaps-story-prague
npm --prefix apps/mobile ci
npm --prefix apps/mobile run testflight:check
```

This checks mobile types and tests. The script copies the files included by the root
[`.easignore`](../../.easignore) and the standalone mobile dependencies to a temporary directory.
It runs Expo Doctor, generates a fresh iOS project and checks the icon, splash screen,
permissions, app version and update policy. It then exports Hermes bytecode and checks the
embedded photo, terrain, story and spinner views. It uses the registered PGMaps Field identifiers. Signing is a separate step.

With CocoaPods and space for a fresh build, run `npm --prefix apps/mobile run testflight:native`.
Alternatively, select **Actions → Field iOS release → Run workflow → check** on the candidate
branch once that workflow is on the default branch. The workflow has read-only repository
access. It runs the mobile tests and builds for a generic iOS device with signing disabled,
then inspects the compiled app. Neither check uploads a binary or changes the local development
project. The temporary app is removed at the end.

## Apple and Expo setup

| Setting | PGMaps Field |
| --- | --- |
| Apple team | `6347A46LMY` |
| iOS bundle | `com.ahmadjalil.pgmaps` |
| App Store Connect | [6846574919](https://appstoreconnect.apple.com/apps/6846574919/testflight) |
| Expo | [@firstform/pgmaps](https://expo.dev/accounts/firstform/projects/pgmaps) |

1. Run `npx eas-cli@28.3.1 project:info` in `apps/mobile` and confirm the project above.
   Use a build-capable Expo login. The TestFlight profile checks the bundle and Expo project IDs
   before a build. The development client and preview keep their own IDs.
2. For the first signed build, run `npm run testflight:signing` in that directory. Sign in to
   Apple directly at Expo's prompts. Check the team, use an existing valid distribution
   certificate if available and let Expo set up a provisioning profile for this app. Keep private
   keys, passwords and signing files out of Git. Stop and check which apps use a certificate
   before considering revocation.
3. If this app already has builds on Apple, check the last build number and initialize the
   [remote version](https://docs.expo.dev/build-reference/app-versions/) with
   `npx eas-cli@28.3.1 build:version:set --platform ios --profile testflight` before the first build.
   EAS increments the iOS build number. The marketing version in `app.config.ts` and `package.json`
   stays the same until deliberately bumped.
4. Review the privacy and encryption answers for this build. Online map and data providers can
   infer the area being viewed. Location can place notes and order results. Background location
   continues a GPS track the user starts. Camera and photo access attach pictures. Exports may
   contain exact positions and original photo metadata. Drawing over a picture does not redact
   it. Check permissions on a real device and review the archived privacy manifest. TestFlight
   builds in this profile do not query Expo for JavaScript updates.

## Build, inspect and upload

Run the following from `apps/mobile` with a clean candidate checkout. The build command sends
the filtered working tree to EAS, including any uncommitted files the filter allows. It requests
a signed Release build for the App Store. Confirm the intended Apple team if prompted for a
distribution certificate and provisioning profile.

```sh
npm run testflight:check
npm run testflight:build
```

Check the resulting build's ID, app identifier, version and build number in Expo. To send that
specific build to Apple, replace `BUILD_UUID` in the separate command below with its Expo build ID.

```sh
npm run testflight:submit -- --id BUILD_UUID
```

After [Expo Submit](https://docs.expo.dev/submit/ios/) finishes, wait for processing in
App Store Connect. Resolve any compliance prompts, add the beta description and a monitored
feedback address, then assign the build to an [internal group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/).

## Manual GitHub releases

Once the workflow is on the default branch, open **Actions → Field iOS release**.
The default **check** runs an unsigned build on the selected branch with no Expo secrets.
**Build** and **submit** require `main` and a GitHub Actions `EXPO_TOKEN` secret with build
access to this Expo project. Set up [Expo credentials](https://docs.expo.dev/build/building-on-ci/)
first. For unattended submission, assign an [App Store Connect API key](https://docs.expo.dev/submit/ios/)
to this app in Expo. Keep the Apple signing material in the credential manager.

- **build** runs the mobile checks and requests one signed EAS build. Inspect the commit,
  bundle ID and build number on Expo.
- **submit** requires a specific Expo build UUID. The workflow checks its project, bundle,
  profile, platform, distribution and completion status before sending that build to Apple.

Pushing to a branch never initiates either operation. This workflow never publishes an update,
invites testers or sends an app for App Store review.

## Suggested tester notes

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
