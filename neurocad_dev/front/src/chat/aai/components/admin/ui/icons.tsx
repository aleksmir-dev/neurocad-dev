// src/components/admin/ui/icons.tsx — иконки админ-панели (inline SVG, без зависимостей)

type IconProps = { size?: number; className?: string }

const base = (size = 20) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
})

export const IconDashboard = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>
)
export const IconUsers = ({ size }: IconProps) => (
  <svg {...base(size)}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 4.5a3.2 3.2 0 0 1 0 6.2" /><path d="M18 14.2c2 .7 3 2.6 3 5.8" /></svg>
)
export const IconChart = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
)
export const IconMegaphone = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M3 11v2a1 1 0 0 0 1 1h2l4 4V6L6 10H4a1 1 0 0 0-1 1Z" /><path d="M14 7c1.5 1.2 1.5 8.8 0 10" /><path d="M17.5 4.5c3 2.7 3 12.3 0 15" /></svg>
)
export const IconArticle = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M5 3h9l5 5v13H5z" /><path d="M14 3v5h5" /><path d="M8 13h8M8 17h5" /></svg>
)
export const IconRobot = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="4" y="7" width="16" height="12" rx="3" /><path d="M12 3v4" /><circle cx="9" cy="13" r="1" /><circle cx="15" cy="13" r="1" /><path d="M9 17h6" /></svg>
)
export const IconSearch = ({ size }: IconProps) => (
  <svg {...base(size)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
)
export const IconArrowUp = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 19V5M6 11l6-6 6 6" /></svg>
)
export const IconArrowDown = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 5v14M6 13l6 6 6-6" /></svg>
)
export const IconCheck = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="m4 12 5 5L20 6" /></svg>
)
export const IconX = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M6 6l12 12M18 6 6 18" /></svg>
)
export const IconPlus = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 5v14M5 12h14" /></svg>
)
export const IconLogout = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M15 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3" /><path d="M10 17l-5-5 5-5" /><path d="M5 12h11" /></svg>
)
export const IconGlobe = ({ size }: IconProps) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18" /></svg>
)
export const IconDevice = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="7" y="2" width="10" height="20" rx="2.5" /><path d="M11 18h2" /></svg>
)
export const IconPlay = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M7 4v16l13-8z" /></svg>
)
export const IconRefresh = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v5h-5" /></svg>
)
export const IconMail = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
)
export const IconTrash = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" /></svg>
)
export const IconEdit = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m14 6 4 4" /></svg>
)
export const IconChevron = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="m9 6 6 6-6 6" /></svg>
)
export const IconMenu = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
)
export const IconSpark = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /><circle cx="12" cy="12" r="3" /></svg>
)
export const IconLink = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" /></svg>
)
export const IconEye = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
)
export const IconLightning = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M13 2 4 14h6l-1 8 9-12h-6z" /></svg>
)
export const IconVoice = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
)
export const IconImage = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.6" /><path d="m4 18 5.5-5.5a2 2 0 0 1 2.8 0L20 20" /></svg>
)
export const IconShield = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 3l8 3v6c0 5-3.4 8.2-8 9-4.6-.8-8-4-8-9V6z" /><path d="m9 12 2 2 4-4" /></svg>
)
export const IconWallet = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10h18M16 15h2" /></svg>
)
export const IconFlame = ({ size }: IconProps) => (
  <svg {...base(size)}><path d="M12 3c1 3 4 4.5 4 8a4 4 0 0 1-8 0c0-1.6.6-2.6 1.5-3.5C10 9 12 8 12 3Z" /><path d="M12 21a6 6 0 0 0 6-6c0-1.6-.6-3-1.5-4.3" /></svg>
)

export const IconLock = ({ size }: IconProps) => (
  <svg {...base(size)}><rect x="4" y="10" width="16" height="11" rx="2.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><path d="M12 14v3" /></svg>
)

export const IconSettings = ({ size }: IconProps) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></svg>
)
