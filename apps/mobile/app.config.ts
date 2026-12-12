import type { ConfigContext, ExpoConfig } from 'expo/config'
import { easProjectId, updatesSettings } from './src/updates/updatesConfig.ts'

/**
 * One app, three variants that install side by side (as T3 Code's mobile app does): a development
 * client, an internal preview and the release. `APP_VARIANT` picks one; it defaults to production.
 * The identifiers are placeholders until the owner registers the app (the desktop app is
 * `com.pgmaps.desktop`).
 */
type AppVariant = 'development' | 'preview' | 'production'

/**
 * The EAS project that serves this app's over-the-air updates (README, "Updates"). Empty until the
 * owner runs `eas init`: then paste the id it prints here (or set `PGMAPS_FIELD_EAS_PROJECT_ID`).
 * With none, updates are off and the app asks no update server anything.
 */
const EAS_PROJECT_ID = ''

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

const variantName = appVariant(process.env.APP_VARIANT)
const variant = VARIANTS[variantName]

// Shown by the system when the app first asks. Each says what the access is for and that nothing
// leaves the phone until the crew shares an export.
const LOCATION =
  'PGMaps Field shows your position on the issued road and places the observations you record there. Your position stays on this phone unless you share an export.'
const CAMERA =
  'PGMaps Field uses the camera to take a photo you attach to a field observation. Photos stay on this phone unless you share an export.'
const PHOTOS =
  'PGMaps Field lets you attach a photo from your library to a field observation. Only the photo you choose is copied, and it stays on this phone unless you share an export.'

export default function config({ config: given }: ConfigContext): ExpoConfig {
  const projectId = easProjectId(
    process.env.PGMAPS_FIELD_EAS_PROJECT_ID,
    (given.extra?.eas as { projectId?: string } | undefined)?.projectId,
    EAS_PROJECT_ID,
  )
  const { updates, eas } = updatesSettings(projectId, variantName)
  return {
    name: variant.name,
    slug: 'pgmaps-field',
    version: '0.1.0',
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
      bundleIdentifier: variant.id,
      supportsTablet: true,
      infoPlist: {
        NSLocationWhenInUseUsageDescription: LOCATION,
        NSCameraUsageDescription: CAMERA,
        NSPhotoLibraryUsageDescription: PHOTOS,
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      package: variant.id,
      // The same mark inside the adaptive icon's safe zone, on its own blue.
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#0ea5e9' },
      permissions: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
      // The image picker would otherwise ask for the microphone; the app records no video or sound.
      blockedPermissions: ['android.permission.RECORD_AUDIO'],
    },
    plugins: [
      // Expo applies the dev launcher's plugin whenever expo-dev-client is installed, so every variant's
      // Info.plist carries its local-network string (README, "Before a store release").
      // `toolsButton: false`: the dev menu's floating gear sat on the pack bar and on a sheet's Save.
      // The menu still opens with a shake (in a simulator, Device → Shake).
      ['expo-dev-client', { toolsButton: false, skipOnboarding: true }],
      '@maplibre/maplibre-react-native',
      [
        'expo-location',
        {
          locationWhenInUsePermission: LOCATION,
          locationAlwaysAndWhenInUsePermission:
            'A background track you start records your route while the screen is locked. Return to Measurements to stop. Tracks stay on this device until you share them.',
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
    extra: { appVariant: variantName, ...(eas ? { eas } : {}) },
  }
}
