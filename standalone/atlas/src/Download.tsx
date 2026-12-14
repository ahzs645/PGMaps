import { colors, font } from './Controls'
export default function Download() {
  if (import.meta.env.VITE_ATLAS_DOWNLOAD !== '1') return null
  return (
    <a
      download
      href="/prince-george-census.zip"
      style={{ fontFamily: font.fontFamily, fontSize: 15, color: colors.teal, padding: '8px 0' }}
    >
      Download the Expo project and offline demo
    </a>
  )
}
