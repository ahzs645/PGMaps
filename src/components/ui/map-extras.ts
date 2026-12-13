import { createContext, type ReactNode } from 'react'

// MiniMapProvider is in the app shell. Keep its context independent of the
// map components so only routes that render a map load MapLibre and its worker.
export const MapExtras = createContext<{
  mapTheme: 'light' | 'dark'
  streetStyles: { light: string; dark: string }
  tools: ReactNode
} | null>(null)
