import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Palette, Preset } from './palettes'
import { preset } from './palettes'
import type { Diagram } from './useDiagram'

/** The same miniature site in every palette. All the swatches are drawn here, including the roads and the river. */
export function StyleSample({ ink: i, landUse }: { ink: Palette; landUse: boolean }) {
  return (
    <svg viewBox="0 0 120 68" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <rect width="120" height="68" fill={i.ground} />
      <path d="M0 2 37 12 26 35 0 31Z M81 32 120 16 120 68 93 68Z" fill={i.park} />
      <path d="M104 -5 Q84 17 103 32 T96 77" fill="none" stroke={i.water} strokeWidth="12" />
      <g transform="rotate(-18,60,34)" fill="none">
        <path d="M-10 39 H140 M48 -20 V110" stroke={i.road} strokeWidth="6" />
        <path d="M-10 15 H140 M-10 61 H130 M20 -16 V110 M78 -12 V120" stroke={i.secondary} strokeWidth="4" />
        <path d="M-10 28 H76 M35 17 V88 M61 15 V43 M95 41 V125" stroke={i.local} strokeWidth="2" />
        <g fill={i.building} stroke={i.edge} strokeWidth="0.85">
          <path d="M24 1h17v10h-17Z M54 0h15v9h-15Z M81 5h7v6h-7Z M38 18h5v7h-5Z M25 30h16v5h-16Z M53 17h5v15h-5Z M64 18h9v8h-9Z M63 30h11v5H63Z M3 44h12v7H3Z M25 45h7v11h-7Z M39 44h5v9h-5Z M54 64h14v13h-14Z M82 43h8v5h-8Z" />
          <path d="M53 45h20v9h-6v4H53Z" fill={landUse ? i.civic : i.building} />
          <path d="M82 18h13v7h-7v8h-6Z" fill={landUse ? i.education : i.building} />
        </g>
        <g fill={i.tree}>
          {[
            [8, 20],
            [13, 25],
            [9, 31],
            [17, 31],
            [86, 55],
            [96, 61],
            [90, 60],
            [68, 40],
            [102, 52],
            [101, 59],
          ].map(([x, y]) => (
            <circle key={x + '-' + y} cx={x} cy={y} r="2.6" />
          ))}
        </g>
      </g>
      <path d="M18 54Q36 -12 91 13" stroke={i.path} strokeWidth="1.4" fill="none" />
      <circle cx="53" cy="13.7" r="4" fill={i.sun} stroke={i.paper} />
    </svg>
  )
}
export function StyleTile({
  look,
  active,
  onClick,
  disabled,
}: {
  look: Preset
  active: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <Button
      variant="ghost"
      size="field"
      className="sd-tile"
      disabled={disabled}
      aria-pressed={active}
      aria-label={look.name}
      onClick={onClick}
    >
      <StyleSample ink={look.ink} landUse={look.landUse} />
      <span>
        {look.name}
        {active && <Check size={12} />}
      </span>
    </Button>
  )
}
export function QuickStyles({ d }: { d: Diagram }) {
  const ids = [7, 1, 9, 16, 17, 24]
  const active = d.p.style.preset
  if (!ids.includes(active)) ids[5] = active
  return (
    <div className="sd-tiles">
      {ids.map((id) => (
        <StyleTile key={id} look={preset(id)} active={active === id} onClick={() => d.pickPreset(id)} />
      ))}
    </div>
  )
}
