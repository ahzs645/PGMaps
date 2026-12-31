export function Compass() {
  return (
    <svg className="compass" viewBox="0 0 90 90" aria-hidden="true" stroke="currentColor" fill="none">
      <defs>
        <g id="corner">
          <path d="M1 35V1H36L40 8H11Q7 8 7 12V39M4 36V4H37M8 16Q9 7 20 18Q17 7 12 9" />
          <path fill="currentColor" d="M2 2H5V5H2Z" />
        </g>
        <g id="point">
          <path d="M45 12L40 23L45 20L50 23Z M45 20V36L36 45L45 41Z" />
          <path fill="currentColor" d="M45 12V20L40 23Z M45 36L49 44L45 41Z" />
        </g>
      </defs>
      {[0, 90, 180, 270].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 45 45)`}>
          <use href="#corner" />
          <use href="#point" />
        </g>
      ))}
      <path d="M1 36V54M89 36V54M36 89H54" />
      <circle cx="45" cy="45" r="2" />
      <text x="45" y="11" textAnchor="middle" fontSize="13" stroke="none" fill="currentColor">
        N
      </text>
    </svg>
  )
}
