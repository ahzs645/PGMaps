import type { AnalysisProps } from './Frame'
import { RushHour } from './RushHour'
import { Intersections } from './Intersections'
import { VehicleMix } from './VehicleMix'
import { ActiveTravel } from './ActiveTravel'
import { Safety } from './Safety'

export function Analysis(props: AnalysisProps) {
  switch (props.view) {
    case 'rush':
      return <RushHour {...props} />
    case 'turns':
      return <Intersections {...props} />
    case 'active':
      return <ActiveTravel {...props} />
    case 'vehicles':
      return <VehicleMix {...props} />
    case 'safety':
      return <Safety {...props} />
  }
}
