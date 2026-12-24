import { useEffect, useMemo } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { strFromU8, unzipSync } from 'fflate'
import { downloadBlob, zipBlob } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { plural, type EditorFile } from './EditorChanges'
import {
  editLogo,
  freshLogoName,
  logoProblems,
  logoWords,
  madeOf,
  readDraft,
  redoesLogos,
  savedLists,
  savedPictures,
  undoesLogos,
  type LogoDraft,
} from './logoDraft'
import { findSymbol, cropPicture, PICTURE_FILES, pictureUrl, readPicture } from './logoPictures'
import type { LogoSize, Picture } from './logoSizes'
import { logoNames, ownLogoUrl, type LogoOverlay } from './placeLogos'
import { logoOpenAtom, logosAtom, saveLogosAtom, type LogoEditing } from './state/logos'
import { logoOverlayAtom } from './state/logoPictures'

/** Changed pictures as addresses, for everything that shows a logo. */
export const overlayOf = (draft: LogoDraft): LogoOverlay =>
  Object.fromEntries(
    Object.entries(draft).map(([name, { files }]) => [
      name,
      Object.fromEntries(
        Object.entries(files).map(([size, picture]) => [size as LogoSize, picture ? pictureUrl(picture) : null]),
      ),
    ]),
  )
const layered = (under: LogoOverlay, over: LogoOverlay): LogoOverlay => ({
  ...under,
  ...Object.fromEntries(Object.entries(over).map(([name, urls]) => [name, { ...under[name], ...urls }])),
})

/** A new logo from a picture, with its small size found, and the draft it goes in. */
export async function newLogo(file: File, { draft, done }: Pick<LogoEditing, 'draft' | 'done'>) {
  const { picture, note } = await readPicture(file)
  const name = freshLogoName(file.name, [...logoNames, ...Object.keys(done), ...Object.keys(draft)])
  const { made, files } = await automatic(picture)
  const next: LogoDraft = { ...draft, [name]: { added: true, source: '', made, files: { page: picture, ...files } } }
  return { name, note, next }
}
/** The lists' size, made from the whole logo by itself. */
export async function automatic(whole: Picture) {
  const box = await findSymbol(whole)
  return {
    made: { lists: { how: 'auto' as const, ...(box && { box }) } },
    files: { lists: box ? await cropPicture(whole, box) : null },
  }
}

const CHANGES = 'changes.json'
/** The logos' files and their commands. Undefined until they are read. */
export function useLogoFile(): EditorFile | undefined {
  const { data: desk } = useRead(logosAtom)
  const act = useAtomSet(logosAtom)
  const open = useAtomSet(logoOpenAtom)
  const [result, save] = useOwnedRun(saveLogosAtom)
  const show = useAtomSet(logoOverlayAtom)
  const draft = desk?.draft
  const done = desk?.done
  const overlay = useMemo(() => layered(overlayOf(done ?? {}), overlayOf(draft ?? {})), [draft, done])
  // The map, the lists and the cards show the changes while the editor is open, and after it what was saved.
  useEffect(() => {
    show(overlay)
    return () => show(overlayOf(done ?? {}))
  }, [show, overlay, done])
  if (!desk || !draft) return undefined
  const { history, kept, hash, records, sources } = desk
  return {
    count: Object.keys(draft).length,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undoes: undoesLogos(history),
    redoes: redoesLogos(history),
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'The logos go back to how the project has them.',
    discard: () => act({ edit: () => ({}) }),
    blocked: logoProblems(draft).length > 0,
    save: () => save({ hash, draft, records, sources }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => {
      const lists = savedLists({ records, sources }, draft)
      const gone = savedPictures(draft).flatMap(([file, picture]) => (picture ? [] : [file]))
      const entries = [
        ...savedPictures(draft).flatMap(([file, picture]) =>
          picture
            ? [
                {
                  name: `logos/${file}.${picture.type}`,
                  data:
                    picture.type === 'svg'
                      ? picture.data
                      : Uint8Array.from(atob(picture.data), (letter) => letter.charCodeAt(0)),
                },
              ]
            : [],
        ),
        { name: 'logos/sizes.json', data: lists.records },
        { name: 'logos/sources.json', data: lists.sources },
        // For Import, which goes on from them.
        { name: CHANGES, data: JSON.stringify(draft) },
        ...(gone.length ? [{ name: 'take-away.txt', data: gone.join('\n') + '\n' }] : []),
      ]
      void zipBlob(entries).then((blob) => downloadBlob(blob, 'campus-logos.zip'))
    },
    accept: '.zip,application/zip,' + PICTURE_FILES,
    take: async (file) => {
      if (/\.zip$/i.test(file.name)) {
        let incoming: LogoDraft
        try {
          const bytes = new Uint8Array(await file.arrayBuffer())
          const found = unzipSync(bytes, { filter: ({ name, originalSize }) => name === CHANGES && originalSize < 3e7 })
          incoming = readDraft(JSON.parse(strFromU8(found[CHANGES])))
        } catch {
          throw Error(file.name + ' was not downloaded from the logos here.')
        }
        act({ edit: (now) => ({ ...now, ...incoming }) })
        return plural(Object.keys(incoming).length, 'logo') + ' brought in. Undo goes back.'
      }
      const { name, note, next } = await newLogo(file, desk)
      act({ edit: () => next })
      open(name)
      return logoWords(name) + ' was added.' + (note ? ' ' + note : '')
    },
    kept,
  }
}

/** How each small size of a logo is made now, with the changes here. */
export function madeNow(desk: LogoEditing, name: string) {
  const { lists, map } = desk.draft[name]?.made ?? {}
  const done = overlayOf(desk.done)
  const own = madeOf(name, desk, (size) => !!ownLogoUrl(name, size, done))
  return { lists: lists ?? own.lists, map: map ?? own.map }
}
/** Changes one logo. It starts from how the project has it. */
export const logoChange =
  (desk: LogoEditing, name: string) => (change: Parameters<typeof editLogo>[3], field?: string) => ({
    edit: (now: LogoDraft) =>
      editLogo(now, name, { source: desk.sources[name] ?? '', made: madeNow(desk, name) }, change),
    field,
  })
