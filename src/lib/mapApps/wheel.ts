export type WheelChoice = { id: string; name: string }

/** The canvas reports a displayed label. Give branches with the same name distinct labels and keep the row identity. */
export function wheelChoices(labels: readonly string[]): WheelChoice[] {
  const used = new Set<string>()
  return labels.map((label, i) => {
    let name = label,
      suffix = 2
    while (used.has(name)) name = label + ' (' + String(suffix++) + ')'
    used.add(name)
    return { id: String(i), name }
  })
}

export function sampleWheel<T>(items: readonly T[], size: number, random: () => number = Math.random) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return size > 0 ? copy.slice(0, size) : copy
}

export const wheelSizes = [4, 6, 8, 10, 65, 0] as const

/** Both canvases use linear gain. Subtle keeps the winner near the level of the ticks. */
export const wheelSoundOptions = [
  { value: 'off', label: 'Off', tick: 0, winner: 0 },
  { value: 'subtle', label: 'Subtle', tick: 0.1, winner: 0.12 },
  { value: 'standard', label: 'Standard', tick: 0.5, winner: 0.7 },
] as const
export type WheelSound = (typeof wheelSoundOptions)[number]['value']
export function wheelSound(value: unknown) {
  return wheelSoundOptions.find((option) => option.value === value) ?? wheelSoundOptions[1]
}
