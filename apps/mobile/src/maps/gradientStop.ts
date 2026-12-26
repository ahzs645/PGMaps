const RGBA = /^rgba\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([\d.]+)\s*\)$/

/** react-native-svg ignores the alpha inside a stop's colour, so it is passed as the stop's opacity. */
export function gradientStop(color: string) {
  const parts = RGBA.exec(color)
  if (!parts) return { stopColor: color, stopOpacity: 1 }
  return { stopColor: `rgb(${parts[1]}, ${parts[2]}, ${parts[3]})`, stopOpacity: Number(parts[4]) }
}
