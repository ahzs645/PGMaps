/** Estimates shared with Walking distances. Times are in seconds, distances in metres. */
export const distanceText = (m: number) => (m >= 1000 ? (m / 1000).toFixed(2) + ' km' : m.toFixed(1) + ' m')
export const statPace = { walk: 1.2, stairs: 10, liftWait: 40, liftStorey: 5 } as const

const speed = (slower: boolean) => (slower ? 0.8 : statPace.walk)

export const walkingMinutes = (metres: number, extraSeconds = 0, slower = false) =>
  Math.max(1, Math.round((metres / speed(slower) + extraSeconds) / 60))

/** This choice belongs to the walker and lasts only for the current trip. It does not change the route or link. */
export function timeText(seconds: number) {
  if (seconds <= 0) return '0 s'
  if (seconds < 5) return 'under 5 s'
  const short = Math.round(seconds / 5) * 5
  return short < 60 ? short + ' s' : Math.round(seconds / 60) + ' min'
}

export function estimateWalk(metres: number, transfer = 0, slower = false) {
  const seconds = Math.max(0, metres) / speed(slower) + transfer
  return { metres, transfer, seconds, minutes: walkingMinutes(metres, transfer, slower), time: timeText(seconds) }
}
export type RemainingTime = ReturnType<typeof estimateWalk>
export function guideAtPace<T extends { left: RemainingTime }>(guide: T[], slower: boolean): T[] {
  if (!slower) return guide
  return guide.map((step) => {
    const { metres, transfer } = step.left
    return { ...step, left: estimateWalk(metres, transfer, true) }
  })
}
export function timeBreakdown({ metres, transfer }: RemainingTime, slower: boolean) {
  const seconds = Math.round(metres / speed(slower) / 5) * 5
  const time =
    metres / speed(slower) < 60
      ? timeText(metres / speed(slower))
      : [seconds >= 60 && Math.floor(seconds / 60) + ' min', seconds % 60 && (seconds % 60) + ' s']
          .filter(Boolean)
          .join(' ')
  return (
    time +
    ' walking at ' +
    Math.round(speed(slower) * 60) +
    ' m/min' +
    (transfer ? ' · ' + transfer + ' s for floor changes including waits' : '')
  )
}
export function choiceAtPace<T extends { slower: { minutes: number; detail: string } }>(
  choice: T | undefined,
  slower: boolean,
) {
  return choice && slower ? { ...choice, ...choice.slower } : choice
}

type Transfer = { move: string; storey?: string; to?: string; lift?: string }
const floor = (level: string) => (level === 'B' ? 0 : Number(level.split('-').at(-1)))

/** Consecutive lift steps are a single ride. Count the wait on boarding only. */
export function transferSeconds(steps: readonly Transfer[]) {
  return steps.map(({ move, storey, to, lift }, index) => {
    if (!storey || !to || (move !== 'stairs' && move !== 'lift')) return 0
    const floors = Math.abs(floor(to) - floor(storey))
    if (move === 'stairs') return floors * statPace.stairs
    const previous = steps[index - 1]
    const riding = previous?.move === 'lift' && previous.to === storey && previous.lift === lift
    return (riding ? 0 : statPace.liftWait) + floors * statPace.liftStorey
  })
}
