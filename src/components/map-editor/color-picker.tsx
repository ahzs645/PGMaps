import { ColorField } from '@/components/ui/color-field'

type MapColorPickerProps = {
  value: string
  onChange: (value: string) => void
  title?: string
  /** Quick-pick swatches (e.g. current theme colors) */
  swatches?: string[]
  /** The side of the swatch the picker prefers; it still flips to stay on screen (default below). */
  placement?: 'top' | 'bottom'
  className?: string
}

/**
 * The map editor's round colour swatch. It opens the shared colour picker (`ColorField`): the
 * colour follows a drag live, since a marker or path draft is cheap to redraw.
 */
export function MapColorPicker({
  value,
  onChange,
  title,
  swatches = [],
  placement = 'bottom',
  className,
}: MapColorPickerProps) {
  const alpha = value.slice(7)
  const changeColor = (color: string) => onChange(color.slice(0, 7) + alpha)
  return (
    <ColorField
      label={title ?? 'Color'}
      value={value.slice(0, 7)}
      resettable={false}
      presets={swatches.map((color) => color.slice(0, 7))}
      presetDisplay="picker"
      side={placement}
      opacity={alpha ? parseInt(alpha, 16) / 255 : 1}
      onOpacityChange={(amount) => {
        const byte = Math.round(amount * 255)
        onChange(value.slice(0, 7) + (byte === 255 ? '' : byte.toString(16).padStart(2, '0')))
      }}
      onChange={(color) => color && changeColor(color)}
      onPreview={changeColor}
      swatchClassName="size-7 rounded-full border-0 ring-1 ring-border transition-transform hover:scale-110"
      className={className}
    />
  )
}
