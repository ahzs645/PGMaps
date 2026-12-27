/** A colour of the map, beside its name. */
export const Dot = ({ colour }: { colour: string }) => (
  <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
)
