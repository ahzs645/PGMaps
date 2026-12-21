export type Range = { from: string; to: string }
export function validRange({ from, to }: Range) {
  const day = (s: string) =>
    !s ||
    (/^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s)
  return day(from) && day(to) && (!from || !to || from <= to)
}

export function reportWindow({ from, to }: Range) {
  return { startMs: from ? Date.parse(from) : -Infinity, endMs: to ? Date.parse(to) + 86_400_000 - 1 : Infinity }
}
