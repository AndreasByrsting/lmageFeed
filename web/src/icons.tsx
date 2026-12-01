import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

const base = ({ size = 20, ...rest }: P) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  ...rest,
})

export const Sun = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
  </svg>
)

export const Moon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 14.5A8.2 8.2 0 1 1 9.5 4a6.6 6.6 0 0 0 10.5 10.5Z" />
  </svg>
)

export const Auto = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M12 7.6V12l3 1.8" />
  </svg>
)

export const Clock = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.4" />
    <path d="M12 7.4V12l3.2 1.9" />
    <path d="M12 3.6v1.2M20.4 12h-1.2M12 20.4v-1.2M3.6 12h1.2" />
  </svg>
)

export const Gear = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.4-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z" />
  </svg>
)

export const Heart = ({ filled, ...p }: P & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20s-7.2-4.4-7.2-9.4a4.2 4.2 0 0 1 7.2-2.9 4.2 4.2 0 0 1 7.2 2.9C19.2 15.6 12 20 12 20Z" />
  </svg>
)

export const X = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const ArrowLeft = (p: P) => (
  <svg {...base(p)}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
)

export const ChevronDown = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

export const Lock = (p: P) => (
  <svg {...base(p)}>
    <rect x="4.8" y="10.4" width="14.4" height="9.2" rx="2.2" />
    <path d="M8.4 10.4V7.8a3.6 3.6 0 0 1 7.2 0v2.6" />
  </svg>
)

export const FolderIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M3.4 7.6a1.8 1.8 0 0 1 1.8-1.8h3.6l1.8 2h7.8a1.8 1.8 0 0 1 1.8 1.8v7.6a1.8 1.8 0 0 1-1.8 1.8H5.2a1.8 1.8 0 0 1-1.8-1.8Z" />
  </svg>
)

export const Shuffle = (p: P) => (
  <svg {...base(p)}>
    <path d="M17 4l3 3-3 3M17 14l3 3-3 3M4 7h3.5c1.6 0 2.6.9 3.5 2l2 3c.9 1.1 1.9 2 3.5 2H20M4 17h3.5c1.6 0 2.6-.9 3.5-2M20 7h-3" />
  </svg>
)

export const ListSort = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 7h9M4 12h12M4 17h7" />
  </svg>
)

/** Fixed order: a ranked list next to a downward arrow. */
export const SortOrder = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 6h6M4 12h9M4 18h6" />
    <path d="M19 6v12M16 15l3 3 3-3" />
  </svg>
)

export const Refresh = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 11a8 8 0 1 0-1.6 6" />
    <path d="M20 5v6h-6" />
  </svg>
)

export const Check = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 12.5l4.5 4.5L19 7" />
  </svg>
)

export const Panel = (p: P) => (
  <svg {...base(p)}>
    <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.4" />
    <path d="M9.4 4.4v15.2" />
  </svg>
)

export const Key = (p: P) => (
  <svg {...base(p)}>
    <circle cx="8" cy="12" r="3.4" />
    <path d="M11.4 12H20M17 12v3M14.5 12v2.4" />
  </svg>
)

export const Play = (p: P) => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
)

export const Spinner = (p: P) => (
  <svg {...base(p)} className={`spin ${p.className ?? ''}`}>
    <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5" />
  </svg>
)

export const Github = (p: P) => (
  <svg {...base(p)} fill="currentColor" stroke="none">
    <path d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.22.7-.48v-1.7c-2.7.6-3.3-1.3-3.3-1.3-.45-1.14-1.1-1.44-1.1-1.44-.9-.61.07-.6.07-.6 1 .07 1.52 1.02 1.52 1.02.88 1.5 2.3 1.07 2.87.82.09-.64.35-1.07.63-1.32-2.16-.24-4.43-1.08-4.43-4.8 0-1.06.38-1.93 1-2.6-.1-.25-.43-1.24.1-2.58 0 0 .82-.26 2.7 1a9.4 9.4 0 0 1 4.9 0c1.87-1.26 2.69-1 2.69-1 .53 1.34.2 2.33.1 2.58.63.67 1 1.54 1 2.6 0 3.73-2.27 4.56-4.44 4.8.35.3.66.9.66 1.8v2.67c0 .27.18.59.7.48A9.8 9.8 0 0 0 12 2.2Z" />
  </svg>
)

export const Eye = (p: P) => (
  <svg {...base(p)}>
    <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" />
  </svg>
)

export const EyeOff = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 4l16 16M9.5 6.2A9.4 9.4 0 0 1 12 5.8c6 0 9.5 6.2 9.5 6.2a15 15 0 0 1-3 3.7M6.2 8A15 15 0 0 0 2.5 12S6 18.2 12 18.2a9 9 0 0 0 3.2-.6" />
  </svg>
)
