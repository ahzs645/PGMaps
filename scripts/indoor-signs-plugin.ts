import path from 'node:path'
import { formatDesigns, readDesigns } from '../src/pages/dev-indoor-maps/signs/signArt.ts'
import { editedListPlugin } from './edited-list-plugin.ts'

/** Saves the drawings of the Signs page (docs/indoor-maps.md, "The signs"). The unit tests check the file too. */
export const indoorSignsPlugin = ({
  file = path.join(process.cwd(), 'src/pages/dev-indoor-maps/signs/sign-designs.json'),
}: { file?: string } = {}) =>
  editedListPlugin({
    name: 'indoor-signs-editor',
    address: '__dev_indoor_signs',
    file,
    list: 'designs',
    words: 'signs',
    read: (designs) => readDesigns({ format: 'sign-designs', version: 1, designs }),
    format: formatDesigns,
  })
