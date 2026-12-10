/**
 * Mounts a tool's atom registry (`docs/state-atoms.md`, **Registries**). Each tool's lazy entry wraps
 * its page in one, so its state starts afresh on every visit and goes (fibers interrupted, workers
 * stopped) when the page does, as `useState` did. It is never mounted in the shell: Effect stays out
 * of the shell's bundle.
 */
import { RegistryContext, RegistryProvider } from '@effect/atom-react'
import type * as Layer from 'effect/Layer'
import type { Atom, AtomRegistry } from 'effect/reactivity'
import { useContext, type ReactNode } from 'react'
import { servicesAtom } from '../runtime'
import type { ToolServices } from '../services'
import { webServices } from './services'

/** How long an atom nobody reads keeps its value (ms), so a remount (StrictMode, a pane moving) finds it. */
export const IDLE_TTL_MS = 400

export function ToolState({
  initialValues = [],
  services,
  children,
}: {
  /** Atoms that start with a value the page already has (a plan read before the page mounted). */
  initialValues?: ReadonlyArray<readonly [Atom.Atom<unknown>, unknown]>
  /** Only for a harness: the browser's services (`webServices`) otherwise. */
  services?: Layer.Layer<ToolServices>
  children: ReactNode
}) {
  return (
    <RegistryProvider
      defaultIdleTTL={IDLE_TTL_MS}
      initialValues={[...initialValues, [servicesAtom, services ?? webServices] as const]}
    >
      {children}
    </RegistryProvider>
  )
}

/** The tool's registry, for a handler or a client outside React that reads or writes atoms. */
export const useToolRegistry = (): AtomRegistry.AtomRegistry => useContext(RegistryContext)
