import { KeyValueRows } from '@/components/ui/map-panels'

type Props = {
  /** Written down by someone: a list, a survey, a census. */
  recorded?: string
  /** Read off a measurement, such as LiDAR. */
  measured?: string
  /** Worked out from the others by a model. */
  estimated?: string
  /** Chosen, with nothing here to check it against. */
  assumed?: string
}

/** Says what kind of number each thing on a page is. */
export function NumberKinds({ recorded, measured, estimated, assumed }: Props) {
  return (
    <KeyValueRows
      variant="grid"
      className="grid-cols-[5rem_minmax(0,1fr)]"
      valueClassName="font-normal"
      rows={[
        !!recorded && { label: 'Recorded', value: recorded },
        !!measured && { label: 'Measured', value: measured },
        !!estimated && { label: 'Estimated', value: estimated },
        !!assumed && { label: 'Assumed', value: assumed },
      ]}
    />
  )
}
