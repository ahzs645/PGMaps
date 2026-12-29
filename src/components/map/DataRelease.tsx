import { ExternalLink } from '@/components/ui/text-button'
import { withBase } from '@/lib/dataUrl'

const HISTORY = 'https://github.com/ahzs645/PGMaps/commits/main/public'

type Props = {
  release: string
  /** The published file, such as `/data/sidewalks/prince-george.json`. */
  path: string
  /** What the download is called, where a page has more than one. */
  label?: string
}

/** Which release a page shows, with the file itself and the ones before it. */
export function DataRelease({ release, path, label = 'Download' }: Props) {
  return (
    <>
      Release {release}. <ExternalLink href={withBase(path)}>{label}</ExternalLink>.{' '}
      <ExternalLink href={`${HISTORY}${path}`}>Earlier releases</ExternalLink>.
    </>
  )
}
