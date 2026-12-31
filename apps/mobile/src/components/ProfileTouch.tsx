import { requireNativeView, requireOptionalNativeModule } from 'expo'
import type { ComponentProps } from 'react'
import { View } from 'react-native'

/** A phone running an older dev client can still open and scrub the chart. */
export const nativeTouch = !!requireOptionalNativeModule('PGMapsProfileTouch')
/** Keeps a chart's drags from moving the sheet it is in. */
export const ProfileTouch = nativeTouch ? requireNativeView<ComponentProps<typeof View>>('PGMapsProfileTouch') : View
