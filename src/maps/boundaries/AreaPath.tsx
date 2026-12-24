import { ChevronRight } from 'lucide-react'
import {
  areaMatches,
  areaPath,
  getStudyAreaLevelLabel,
  levelReaches,
  levelsInside,
  type AreaRef,
  type RegionLevel,
  type StudyAreaRegion,
} from '@/lib/studyArea'

type Area = Pick<StudyAreaRegion, 'source' | 'level' | 'code' | 'name'> & { properties: Record<string, unknown> }

/**
 * Where an area sits: the areas it lies inside, largest first, and the levels it can be opened into. Each parent
 * opens that parent; a level below opens only the areas inside this one.
 */
export function AreaPath({
  area,
  nameOf,
  onOpenParent,
  onOpenInside,
  canOpenInside,
}: {
  area: Area
  /** A parent's name where the record holds only its code and its level is loaded. */
  nameOf?: (level: RegionLevel, code: string) => string | null
  onOpenParent?: (parent: AreaRef) => void
  onOpenInside?: (level: RegionLevel, area: AreaRef) => void
  canOpenInside?: (level: RegionLevel) => boolean
}) {
  const path = areaPath(area)
  const matches = areaMatches(area)
  const below = onOpenInside
    ? levelsInside(area.source, area.level).filter(
        (level) => levelReaches(area, level) && (canOpenInside?.(level) ?? true),
      )
    : []
  if (path.length === 0 && matches.length === 0 && below.length === 0) return null
  const label = (ref: AreaRef) => (ref.name === ref.code ? (nameOf?.(ref.level, ref.code) ?? ref.name) : ref.name)
  return (
    <div className="space-y-1.5 text-xs" data-boundary-path>
      {path.length > 0 && (
        <nav aria-label={`Areas ${area.name} lies inside`} className="flex flex-wrap items-center gap-x-0.5 gap-y-1">
          {path.map((ref) => (
            <span key={ref.level} className="inline-flex items-center gap-0.5">
              {onOpenParent && levelReaches(area, ref.level) ? (
                <button
                  type="button"
                  title={`Open this ${getStudyAreaLevelLabel(ref.level)}`}
                  onClick={() => onOpenParent(ref)}
                  className="min-h-11 text-left text-muted-foreground underline-offset-2 hover:text-foreground hover:underline md:min-h-6"
                >
                  {label(ref)}
                </button>
              ) : (
                <span className="text-muted-foreground" title={getStudyAreaLevelLabel(ref.level)}>
                  {label(ref)}
                </span>
              )}
              <ChevronRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            </span>
          ))}
          <span className="font-medium text-foreground" aria-current="location">
            {area.name}
          </span>
        </nav>
      )}
      {matches.length > 0 && (
        <p className="text-muted-foreground">Health area: {matches.map((ref) => ref.name).join(' › ')}</p>
      )}
      {below.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {below.map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => onOpenInside!(level, { level: area.level, code: area.code, name: area.name })}
              className="min-h-11 rounded-md border bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent md:min-h-7"
            >
              Show each {getStudyAreaLevelLabel(level)} inside
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
