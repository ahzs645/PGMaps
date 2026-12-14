import { useContext } from 'react'
import { Host, VStack, NavigationDestination, NavigationStack } from '@expo/ui/swift-ui'
import {
  animation,
  Animation,
  containerBackground,
  frame,
  navigationTitle,
  navigationBarTitleDisplayMode,
} from '@expo/ui/swift-ui/modifiers'
import { FullScreen, PageActive } from './FullScreen'
import { useReduceMotion } from '../useMapMotion'
import type { PageStackProps } from './PageStack.types'

// One native bar owns the full page history. SwiftUI drives the interactive transition and
// changes the path only when Back commits, including a completed edge swipe.
export function PageStack({ children, destinations, onClose, overMap }: PageStackProps) {
  const active = useContext(PageActive)
  const reduced = useReduceMotion()
  const path = destinations.map((page) => page.name)
  return (
    <FullScreen transparent={overMap} onClose={destinations.at(-1)?.onBack ?? onClose}>
      <Host style={{ flex: 1 }}>
        <NavigationStack
          path={path}
          modifiers={reduced ? [] : [animation(Animation.default, path.length)]}
          onPathChange={(next) => {
            // The system Back menu can jump over several levels at once.
            if (active && next.length < path.length && next.every((value, i) => value === path[i]))
              destinations[next.length].onBack()
          }}
        >
          {overMap ? (
            <VStack
              modifiers={[
                frame({ maxWidth: Infinity, maxHeight: Infinity }),
                containerBackground('transparent', 'navigation'),
                navigationTitle('Map'),
                navigationBarTitleDisplayMode('inline'),
              ]}
            >
              {null}
            </VStack>
          ) : (
            children
          )}
          {destinations.map(({ name, content }) => (
            <NavigationDestination key={name} value={name}>
              {content}
            </NavigationDestination>
          ))}
        </NavigationStack>
      </Host>
    </FullScreen>
  )
}
