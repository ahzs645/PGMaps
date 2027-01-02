import { createContext, use, useLayoutEffect, useRef, type RefObject } from 'react'

/** Things that lie over the scene and have to follow it. A live map calls each one whenever it has drawn a frame. */
export const Followers = createContext<Set<() => void>>(new Set())

/** Run `place` after every render, whenever `holder` changes size and, on a map, with every frame of it. */
export function useFollowScene(holder: RefObject<Element | null>, place: () => void) {
  const followers = use(Followers)
  const latest = useRef(place)
  useLayoutEffect(() => {
    latest.current = place
    place()
  })
  useLayoutEffect(() => {
    const follow = () => latest.current()
    followers.add(follow)
    const observer = new ResizeObserver(follow)
    if (holder.current) observer.observe(holder.current)
    return () => {
      followers.delete(follow)
      observer.disconnect()
    }
  }, [followers, holder])
}
