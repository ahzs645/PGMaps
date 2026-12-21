// The cable-layout TypeScript tests, run with `record.setup.ts` so the parity check can replay
// their requests through the native library. `npm run native:cable-parity` runs it.
import { defineConfig } from 'vitest/config'
import base from '../../vitest.config'

export const CABLE_TESTS = [
  'src/pages/dev-forestry-roads/cableLayout/*.test.ts',
  'src/pages/dev-forestry-roads/cableCoverage.test.ts',
  'src/pages/dev-forestry-roads/SkidReachPanel.cable.test.tsx',
  'src/pages/dev-forestry-roads/SkidReachPanel.landings.test.tsx',
]

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: CABLE_TESTS,
    setupFiles: [...(base.test?.setupFiles ?? []), 'scripts/cable-native/record.setup.ts'],
  },
})
