// Keep the full 44-point touch target reachable after a drag, rotation, or VoiceOver adjustment.
export function dividerPosition(width: number, position: number) {
  const inset = Math.min(width / 2, 22)
  return Math.max(inset, Math.min(width - inset, position))
}
