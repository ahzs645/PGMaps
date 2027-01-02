import { serveDetail } from '../detail/serve'
import { openPotree, type PotreeFiles, type PotreeOptions } from './index'

serveDetail(
  self as unknown as Parameters<typeof serveDetail>[0],
  ({ files, options }: { files: PotreeFiles; options: PotreeOptions }) => openPotree(files, options),
  'Unable to read the selected Potree levels.',
)
