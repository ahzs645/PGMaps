import { Snowflake } from 'lucide-react'
import './snowfall.css'

// Deliberately use decorative icons at the margins so they cannot be mistaken for sensor returns.
// The overlay never enters the picking buffer or exported observations.
export function Snowfall() {
  return (
    <div className="pointer-events-none absolute inset-0 select-none overflow-hidden" aria-hidden>
      {Array.from({ length: 18 }, (_, i) => (
        <Snowflake
          key={i}
          className="lidar-snowflake absolute text-sky-100"
          style={{
            left: (i % 2 ? 89 : 0) + ((i * 37) % 79) / 8 + '%',
            top: ((i * 41) % 100) + '%',
            width: 10 + ((i * 3) % 9),
            height: 10 + ((i * 3) % 9),
            animationDelay: -((i * 9) % 17) + 's',
            animationDuration: 15 + ((i * 5) % 8) + 's',
          }}
        />
      ))}
    </div>
  )
}
