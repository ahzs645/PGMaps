import { DomWebView, type DomWebViewProps, type DomWebViewRef } from '@expo/dom-webview'
import { forwardRef, useImperativeHandle, useRef } from 'react'

// Native form rows can commit React effects before Fabric has attached their
// web view. Expo injects the initial props into the page and replays the latest
// props when the page reports ready. Do not send commands to a missing tag.
export const WebView = forwardRef<DomWebViewRef, DomWebViewProps>(function EmbeddedWebView(props, ref) {
  const native = useRef<DomWebViewRef>(null)
  const attached = useRef(false)
  useImperativeHandle(
    ref,
    () => ({
      reload() {
        attached.current = false
        native.current?.reload()
      },
      scrollTo(params) {
        native.current?.scrollTo(params)
      },
      injectJavaScript(script) {
        if (attached.current) native.current?.injectJavaScript(script)
      },
    }),
    [],
  )
  return (
    <DomWebView
      {...props}
      ref={native}
      onMessage={(event) => {
        attached.current = true
        props.onMessage?.(event)
      }}
    />
  )
})
