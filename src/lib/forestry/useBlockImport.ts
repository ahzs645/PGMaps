import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export function useBlockImport(receive: (file: File) => void, ready = true) {
  const { state, pathname, search, hash } = useLocation()
  const navigate = useNavigate()
  const handled = useRef<File | null>(null)
  const file = state?.cutblockFile
  useEffect(() => {
    if (!ready || !(file instanceof File) || handled.current === file) return
    handled.current = file
    navigate({ pathname, search, hash }, { replace: true, state: null })
    receive(file)
  }, [ready, file, receive, navigate, pathname, search, hash])
}
