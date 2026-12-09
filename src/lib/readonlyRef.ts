/**
 * A ref a component reads but never assigns. Structural, so it takes both React 18's
 * `RefObject<T>` and React 19's `RefObject<T | null>` (what `useRef<T>(null)` returns in each) and
 * still passes as a JSX `ref` under either version's types. It is the toolkit's `DomRef`.
 */
export type { DomRef as ReadonlyRef } from '@pgmaps/geo-toolkit/ui/dom-ref'
