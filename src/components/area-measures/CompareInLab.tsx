import { Link } from 'react-router-dom'
import { compareInLabHref, type AreaMeasureSet } from '@/lib/areaMeasures/areaMeasures'

/** From a page to its own figure in the Correlation Lab, by census area. */
export function CompareInLab({ set, measure }: { set: AreaMeasureSet; measure: string }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      <Link to={compareInLabHref(set, measure)} className="underline underline-offset-2 hover:text-foreground">
        Compare this with deprivation and other data
      </Link>
    </p>
  )
}
