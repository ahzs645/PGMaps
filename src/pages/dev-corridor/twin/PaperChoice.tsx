import { SegmentedControl } from '@/components/ui/segmented-control'
import type { Paper } from './paper'
import { useTwin } from './store'

/** Dark or white pages, one choice for every PDF the page makes. What is shown is what downloads and prints. */
export function PaperChoice() {
  const { paper, setPaper } = useTwin()
  return (
    <SegmentedControl<Paper>
      label="Page colour"
      size="sm"
      fullWidth={false}
      value={paper}
      options={[
        { value: 'dark', label: 'Dark' },
        { value: 'white', label: 'White', title: 'White pages use far less ink to print' },
      ]}
      onChange={setPaper}
    />
  )
}
