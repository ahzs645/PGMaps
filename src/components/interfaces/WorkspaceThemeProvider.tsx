import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { PanelPortalProvider, usePanelPortalContainer } from '@pgmaps/geo-toolkit/ui/panel-portal'
import { InterfaceThemeScope, interfaceThemeVariables } from '@/lib/interfaceTheme'
import {
  canOpenThemeLink,
  desktopVariables,
  loadWorkspaceTheme,
  readWorkspaceTheme,
  type LinkedTheme,
} from './workspaceTheme'
import './arcgisPro.css'

const param = 'workspaceTheme'
type Request = { link: string; mode: 'preview' | 'save' | 'refresh' }
interface ThemeState {
  active: LinkedTheme | null
  request: Request | null
  draft: string
  preview: boolean
  error: string
}

function initial(key: string): ThemeState {
  const active = readWorkspaceTheme(key)
  const link = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(param)
  const state = { active, draft: link ?? active?.link ?? '', preview: false, error: '' }
  if (link && link !== active?.link) {
    if (canOpenThemeLink(link)) return { ...state, request: { link, mode: 'preview' } }
    return { ...state, request: null, error: 'Check this shared link and choose Load theme to use it.' }
  }
  return { ...state, request: active && { link: active.link, mode: 'refresh' } }
}

function remember(key: string, active: LinkedTheme | null, mode: 'save' | 'refresh' = 'save') {
  if (mode === 'refresh') {
    // Another tab may have switched themes or removed this one during the download.
    if (readWorkspaceTheme(key)?.link !== active?.link) return ''
  } else {
    // Build on the current address so project, map and interface changes made since opening survive.
    const url = new URL(window.location.href)
    if (url.searchParams.has(param)) {
      url.searchParams.delete(param)
      window.history.replaceState(window.history.state, '', url)
    }
  }
  try {
    if (active) localStorage.setItem(key, JSON.stringify(active))
    else localStorage.removeItem(key)
    return ''
  } catch {
    return 'Storage is unavailable. This choice applies only to this session.'
  }
}

const WorkspaceThemeContext = createContext<{
  state: ThemeState
  load: (link: string) => void
  reset: () => void
} | null>(null)

export function useWorkspaceTheme() {
  const context = useContext(WorkspaceThemeContext)
  if (!context) throw Error('A workspace theme needs a WorkspaceKitProvider.')
  return context
}

/** A view may also be rendered outside a workspace, for example when printing a report. */
export function useWorkspaceStyle() {
  return useContext(WorkspaceThemeContext)?.state.active?.theme.style
}

/** Keep the portal target and token scope local to this tool, including when its layout changes. */
export function WorkspaceThemeProvider({ storage, children }: { storage: string; children: ReactNode }) {
  const key = `pgmaps-${storage}-workspace-theme-v1`
  const [state, setState] = useState(() => initial(key))
  const { request, active } = state
  const parent = usePanelPortalContainer()
  const [scope, setScope] = useState<HTMLDivElement | null>(null)
  const theme = active?.theme
  const style = useMemo(
    () => theme && ({ ...interfaceThemeVariables(theme), ...desktopVariables(theme) } as CSSProperties),
    [theme],
  )

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    let cancelled = false
    void loadWorkspaceTheme(request.link, controller.signal)
      .then(
        (next) => {
          if (cancelled) return
          const error = request.mode === 'preview' ? '' : remember(key, next, request.mode)
          setState({ active: next, request: null, draft: next.link, preview: request.mode === 'preview', error })
        },
        (reason: unknown) => {
          if (cancelled) return
          const error =
            request.mode === 'refresh'
              ? 'Could not update this theme. Using the saved colours.'
              : controller.signal.aborted
                ? 'The theme took too long to load. Try again.'
                : reason instanceof Error
                  ? reason.message
                  : 'Could not load this theme.'
          setState((previous) => ({ ...previous, request: null, error }))
        },
      )
      .finally(() => clearTimeout(timer))
    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, request])

  function load(link: string) {
    if (state.preview && link === active?.link) {
      const error = remember(key, active)
      setState({ ...state, error, preview: false })
      return
    }
    setState({ ...state, draft: link, request: { link, mode: 'save' }, error: '' })
  }
  function reset() {
    setState({ active: null, draft: '', request: null, preview: false, error: remember(key, null) })
  }

  return (
    <WorkspaceThemeContext.Provider value={{ state, load, reset }}>
      <InterfaceThemeScope.Provider value={!!theme}>
        <div
          className="contents"
          ref={setScope}
          data-workspace-theme={theme?.name}
          data-workspace-style={theme?.style}
          data-interface-theme={!!theme || undefined}
          style={style}
        >
          <PanelPortalProvider value={parent ?? (theme ? scope : null)}>{children}</PanelPortalProvider>
        </div>
      </InterfaceThemeScope.Provider>
    </WorkspaceThemeContext.Provider>
  )
}
