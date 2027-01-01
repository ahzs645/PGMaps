import { createContext, useContext } from 'react'

/** Registers the place in the explorer's own bar where the page puts its tool navigation. */
export const ExplorerBarContext = createContext<((node: HTMLElement | null) => void) | null>(null)

/** Empty outside the LiDAR pages, as in the standalone explorer. `plot` is the one the explorer shows now. */
export function ExplorerBarSlot({ plot }: { plot?: string }) {
  const register = useContext(ExplorerBarContext)
  return (
    register && (
      <div
        ref={register}
        data-plot={plot}
        className="lidar-tools flex min-w-0 flex-[1_1_200px] items-center lg:flex-none"
      />
    )
  )
}
