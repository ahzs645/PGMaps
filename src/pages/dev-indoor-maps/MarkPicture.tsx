import type { CSSProperties } from 'react'
import { MarkIcon } from './campusMarkIcons'
import type { CampusMark } from './campusMarks'
import type { LogoSize } from './logoSizes'
import { isOval, pinWithin } from './logoPins'
import { useLogoUrl } from './state/logoPictures'

/** The side of a logo in a list, in pixels. */
const LIST = 32

/** What stands for a mark: its logo, on white, or its kind's icon. */
export function MarkPicture({
  mark,
  size = 'lists',
  className,
}: {
  mark: Pick<CampusMark, 'kind' | 'logo'>
  size?: LogoSize
  /** For the logo, in place of how it looks in a list. */
  className?: string
}) {
  const url = useLogoUrl()(mark.logo, size)
  if (!url) return <MarkIcon kind={mark.kind} />
  const picture = (look: string, style?: CSSProperties) => (
    <img src={url} alt="" draggable={false} className={'bg-white object-contain ' + look} style={style} />
  )
  if (className) return picture(className)
  if (!isOval(mark.logo)) return picture('size-8 rounded border p-0.5')
  // As wide as the others, so the names beside them line up.
  return <span className="grid size-8 place-items-center">{picture('rounded-[50%]', pinWithin(mark.logo, LIST))}</span>
}
