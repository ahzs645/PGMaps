/** Build the app's bundles as the Pages build does, without copying `public/` (hundreds of megabytes). */
import { build } from 'vite'

await build({ logLevel: 'warn', build: { copyPublicDir: false } })
