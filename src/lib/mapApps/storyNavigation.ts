// The same intent threshold and reading position apply to web cards and native chapters.
export const READING_LINE_FRACTION = 0.35
export function chapterSwipe(dx: number, dy: number) {
  return Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx < 0 ? 1 : -1) : 0
}
export type ChapterBox = { top: number; bottom: number }
export function readingChapter(boxes: readonly (ChapterBox | undefined)[], scrollTop: number, height: number) {
  const line = scrollTop + height * READING_LINE_FRACTION
  let best = -1,
    distance = Infinity
  boxes.forEach((box, i) => {
    if (!box) return
    const gap = Math.max(0, box.top - line, line - box.bottom)
    if (gap < distance) {
      best = i
      distance = gap
    }
  })
  return best
}
