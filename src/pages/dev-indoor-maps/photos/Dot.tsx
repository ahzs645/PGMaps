/** A colour of the map, beside its name. `ring` is a panorama's, as on the map. */
export const Dot = ({ colour, ring }: { colour: string; ring?: boolean }) =>
  ring ? (
    <span
      aria-hidden
      className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1.5px]"
      style={{ borderColor: colour }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: colour }} />
    </span>
  ) : (
    <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ backgroundColor: colour }} />
  )
