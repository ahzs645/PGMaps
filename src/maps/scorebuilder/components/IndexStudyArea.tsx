import { LevelPicker } from '@/components/LevelPicker'
import { StudyAreaSelector } from '@/components/StudyAreaSelector'
import { getLevelOptionsForSource } from '@/lib/studyArea'
import type { BoundarySource, RegionLevel } from '@/maps/airquality'
import { SCORE_BUILDER_BOUNDARY_SOURCE_OPTIONS } from '../constants'

/**
 * The study area of every Lab: which boundaries, and which of their levels. The levels are the boundary explorer's
 * ladder, without counts: a Lab may score only the part of a level its data covers.
 */
export function IndexStudyArea({
  source,
  level,
  onSourceChange,
  onSourceClick,
  onLevelChange,
  title,
  sectionClassName,
  dataPrefix = 'score-builder',
}: {
  /** Left out while another surface stands in for the boundaries. */
  source?: BoundarySource
  level: RegionLevel
  onSourceChange: (source: BoundarySource) => void
  onSourceClick?: () => void
  onLevelChange: (level: RegionLevel) => void
  title?: string
  sectionClassName?: string
  dataPrefix?: string
}) {
  const label = SCORE_BUILDER_BOUNDARY_SOURCE_OPTIONS.find((option) => option.value === source)?.label ?? 'Boundary'
  return (
    <StudyAreaSelector<BoundarySource, RegionLevel>
      source={source}
      sourceOptions={SCORE_BUILDER_BOUNDARY_SOURCE_OPTIONS}
      level={level}
      levelOptions={source ? getLevelOptionsForSource(source) : []}
      levelOptionsForSource={getLevelOptionsForSource}
      onSourceChange={onSourceChange}
      onSelectedSourceClick={onSourceClick}
      onLevelChange={onLevelChange}
      levelControl={
        source && (
          <div data-score-builder-level-select="true">
            <LevelPicker source={source} sourceLabel={label} level={level} onChange={onLevelChange} />
          </div>
        )
      }
      title={title}
      sectionClassName={sectionClassName}
      dataPrefix={dataPrefix}
    />
  )
}
