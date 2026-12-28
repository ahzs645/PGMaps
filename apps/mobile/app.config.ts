import type { ConfigContext, ExpoConfig } from 'expo/config'
import pkg from './package.json'
import { launchBackground } from './src/components/launch.ts'
import { easProjectId, updatesSettings } from './src/updates/updatesConfig.ts'
// The public site, configured once for the web and the phone (docs/library-and-sharing.md).
import site from '../../src/config/site.json'

/**
 * One app, three variants that install side by side (as T3 Code's mobile app does): a development
 * client, an internal preview and the release. `APP_VARIANT` picks one; it defaults to production.
 * TestFlight uses the production app's identity, with updates off for a reproducible test.
 */
type AppVariant = 'development' | 'preview' | 'production'

// Public project identity. Keep the variant schemes stable when linking Expo.
const EAS_PROJECT_ID = 'b4cc3fd6-0fc7-4981-a03a-1c0282c5589b'
export const IOS_BUNDLE_ID = 'com.ahmadjalil.pgmaps'
// Also in src/config/site.json's appleAppIds (src/lib/siteConfig.test.ts holds the two together).
export const APPLE_TEAM_ID = '6347A46LMY'

function appVariant(value: string | undefined): AppVariant {
  if (value === undefined || value === '') return 'production'
  if (value === 'development' || value === 'preview' || value === 'production') return value
  throw Error('APP_VARIANT must be development, preview or production.')
}

const VARIANTS = {
  development: { name: 'PGMaps Field Dev', id: 'com.pgmaps.mobile.dev', scheme: 'pgmaps-field-dev' },
  preview: { name: 'PGMaps Field Preview', id: 'com.pgmaps.mobile.preview', scheme: 'pgmaps-field-preview' },
  production: { name: 'PGMaps Field', id: 'com.pgmaps.mobile', scheme: 'pgmaps-field' },
} as const

// Only ask for the permissions used by the selected action. Online maps request the visible area.
const LOCATION =
  'Show your position, find nearby places and locate field notes. Online map providers receive requests for the area you view.'
const CAMERA =
  'Take pictures to attach to your field notes. Shared projects can include the photos and their locations.'
const PHOTOS =
  'Attach selected photos to your observations. PGMaps uses their location when available to align them with the terrain.'
// iOS keeps the barometer behind its Motion & Fitness permission.
const MOTION = 'Read air pressure while you record a GPS track, for a better measure of climb.'
// Without this, Save Image in a share sheet asks for the whole photo library.
const SAVE_PHOTOS = 'Save the map and ride pictures you choose to keep.'

export default function config({ config: given }: ConfigContext): ExpoConfig {
  if (process.env.EAS_BUILD === 'true')
    throw Error('Use Xcode Cloud or the ios-mini fallback. See apps/mobile/TESTFLIGHT.md.')
  const variantName = appVariant(process.env.APP_VARIANT)
  const variant = VARIANTS[variantName]
  // Keep the native revision (or an explicit rollback) in the Expo fingerprint.
  const terrainRevision =
    process.env.PGMAPS_FIELD_STABLE_MAPLIBRE === '1' ? null : '48d173f2f73c5247f4d6e4091082aa4a9694fd6a'
  const testflight = process.env.PGMAPS_FIELD_TESTFLIGHT === '1'
  const buildNumber = testflight && process.env.PGMAPS_FIELD_BUILD_NUMBER
  if (buildNumber && !/^[1-9]\d*$/.test(buildNumber)) throw Error('Invalid TestFlight build number.')
  const registeredId = process.env.PGMAPS_FIELD_IOS_BUNDLE_ID?.trim() || IOS_BUNDLE_ID
  const bundleIdentifier = variantName === 'production' ? registeredId : variant.id
  const projectId = easProjectId(
    process.env.PGMAPS_FIELD_EAS_PROJECT_ID,
    (given.extra?.eas as { projectId?: string } | undefined)?.projectId,
    EAS_PROJECT_ID,
  )
  if (testflight) {
    if (variantName !== 'production') throw Error('TestFlight requires APP_VARIANT=production.')
    if (bundleIdentifier !== IOS_BUNDLE_ID)
      throw Error('TestFlight requires the registered iOS bundle ID ' + IOS_BUNDLE_ID)
    if (projectId !== EAS_PROJECT_ID) throw Error('TestFlight requires the linked @firstform/pgmaps Expo project.')
  }
  const { updates, eas } = updatesSettings(projectId, variantName, testflight)
  return {
    name: variant.name,
    owner: 'firstform',
    slug: 'pgmaps',
    version: pkg.version,
    scheme: variant.scheme,
    orientation: 'default',
    // The chrome and the sheets follow the phone's light or dark appearance (`src/components/theme.ts`).
    userInterfaceStyle: 'automatic',
    // An update reaches only a build whose native side hashes the same (`@expo/fingerprint`, with
    // `fingerprint.config.js`): app config, native packages and their config plugins, never the
    // JavaScript, so a fix to the screens or to the shared `../../src` modules keeps it.
    runtimeVersion: { policy: 'fingerprint' },
    updates,
    // PGMaps' own mark (`public/favicon.svg`), full-bleed: iOS and Android cut their own corners.
    icon: './assets/icon.png',
    ios: {
      bundleIdentifier,
      ...(buildNumber ? { buildNumber } : {}),
      ...(bundleIdentifier === IOS_BUNDLE_ID ? { appleTeamId: APPLE_TEAM_ID } : {}),
      // Share links open in the app (universal links). Only the team-signed app can claim the domain:
      // the site's apple-app-site-association lists `<APPLE_TEAM_ID>.<IOS_BUNDLE_ID>` (site.json's
      // appleAppIds). Changing this is native: it takes a new build.
      ...(bundleIdentifier === IOS_BUNDLE_ID
        ? { associatedDomains: ['applinks:' + site.origin.replace(/^https:\/\//, '')] }
        : {}),
      supportsTablet: true,
      infoPlist: {
        // Files hands Field a private Inbox copy. Never edit a provider's original.
        LSSupportsOpeningDocumentsInPlace: false,
        CFBundleDocumentTypes: [
          {
            CFBundleTypeName: 'GPS Exchange Format',
            CFBundleTypeRole: 'Viewer',
            LSHandlerRank: 'Alternate',
            LSItemContentTypes: ['com.topografix.gpx'],
          },
        ],
        UTImportedTypeDeclarations: [
          {
            UTTypeIdentifier: 'com.topografix.gpx',
            UTTypeDescription: 'GPS Exchange Format',
            UTTypeConformsTo: ['public.xml'],
            UTTypeTagSpecification: {
              'public.filename-extension': ['gpx'],
              'public.mime-type': ['application/gpx+xml'],
            },
          },
        ],
        NSLocationWhenInUseUsageDescription: LOCATION,
        NSCameraUsageDescription: CAMERA,
        NSPhotoLibraryUsageDescription: PHOTOS,
        NSPhotoLibraryAddUsageDescription: SAVE_PHOTOS,
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      package: variant.id,
      // The same mark inside the adaptive icon's safe zone, on its own blue.
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: launchBackground.light },
      permissions: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
      // The image picker would otherwise ask for the microphone; the app records no video or sound.
      // expo-sensors asks for step counting; Field reads only the barometer, which needs no permission.
      blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.ACTIVITY_RECOGNITION'],
    },
    plugins: [
      // Info.plist mods run in reverse registration order. Filter after the two plugins below.
      ...(variantName === 'development' ? [] : ['./plugins/withReleasePermissions.js']),
      'expo-task-manager',
      // Walk alerts are the phone's own notifications: no push, so no entitlement and no server.
      ['expo-notifications', { enableRemoteNotifications: false }],
      // The gear covered Save. Only development clients need the extra launcher scheme.
      [
        'expo-dev-client',
        variantName === 'development' ? { toolsButton: false, skipOnboarding: true } : { addGeneratedScheme: false },
      ],
      [
        'expo-splash-screen',
        {
          // The white path from public/favicon.svg floats over either launch colour.
          image: './assets/launch-pin.png',
          imageWidth: 208,
          backgroundColor: launchBackground.light,
          dark: { backgroundColor: launchBackground.dark },
        },
      ],
      // Podfile mods run in reverse order. Extend the binding's own post-install hook.
      ['./plugins/withNativeTerrain.js', { revision: terrainRevision }],
      '@maplibre/maplibre-react-native',
      // Before expo-location, whose `motionUsagePermission: false` would otherwise remove this text.
      ['expo-sensors', { motionPermission: MOTION }],
      [
        'expo-location',
        {
          locationWhenInUsePermission: LOCATION,
          locationAlwaysAndWhenInUsePermission:
            'Keep recording a GPS track you start while the screen is locked or you use another app. Return to Measurements to stop recording.',
          locationAlwaysPermission: false,
          motionUsagePermission: false,
          locationFullAccuracyPermission: false,
          isAndroidMotionActivityEnabled: false,
          isIosBackgroundLocationEnabled: true,
          isAndroidBackgroundLocationEnabled: true,
          isAndroidForegroundServiceEnabled: true,
        },
      ],
      ['expo-image-picker', { cameraPermission: CAMERA, photosPermission: PHOTOS, microphonePermission: false }],
    ],
    extra: { appVariant: variantName, ...(testflight ? { testflight: true } : {}), ...(eas ? { eas } : {}) },
  }
}
