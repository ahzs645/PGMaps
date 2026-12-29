/**
 * Arimo is document-kit's open stand-in for Arial. The VIA report and report designer use the same layout fonts.
 * Vite emits each file as a hashed asset and gives its URL under the deploy's base, independent of data hosts.
 * Only this module names the files. Word layout loads them on demand.
 */
import arimoBold from 'document-kit/fonts/Arimo-Bold.ttf?url'
import arimoBoldItalic from 'document-kit/fonts/Arimo-BoldItalic.ttf?url'
import arimoItalic from 'document-kit/fonts/Arimo-Italic.ttf?url'
import arimoRegular from 'document-kit/fonts/Arimo-Regular.ttf?url'

/** Each bundled file the layout may ask for, by the kit's file name (`STAND_IN_FILES`). */
export const WORD_FONT_URLS: Readonly<Record<string, string>> = {
  'Arimo-Regular.ttf': arimoRegular,
  'Arimo-Bold.ttf': arimoBold,
  'Arimo-Italic.ttf': arimoItalic,
  'Arimo-BoldItalic.ttf': arimoBoldItalic,
}
