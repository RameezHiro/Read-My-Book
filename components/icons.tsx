// Inline SVG icons (Lucide-style paths, 1.75px stroke) ΓÇö render everywhere,
// unlike emoji/text glyphs which show as blank boxes on some devices/fonts.
export type IconName =
  | 'home' | 'book' | 'trophy' | 'gift' | 'settings' | 'bell' | 'menu' | 'close'
  | 'upload' | 'play' | 'pause' | 'skipBack' | 'skipFwd' | 'rotateBack' | 'rotateFwd'
  | 'lock' | 'flame' | 'star' | 'sparkle' | 'flower' | 'sword' | 'sun' | 'cap'
  | 'music' | 'check' | 'user' | 'landmark' | 'plus' | 'expand' | 'globe' | 'moon';

const PATHS: Record<Exclude<IconName, 'play' | 'pause'>, React.ReactNode> = {
  home: <><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>,
  book: <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>,
  trophy: <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></>,
  gift: <><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13" /><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" /><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" /></>,
  settings: <><line x1="21" x2="14" y1="4" y2="4" /><line x1="10" x2="3" y1="4" y2="4" /><line x1="21" x2="12" y1="12" y2="12" /><line x1="8" x2="3" y1="12" y2="12" /><line x1="21" x2="16" y1="20" y2="20" /><line x1="12" x2="3" y1="20" y2="20" /><line x1="14" x2="14" y1="2" y2="6" /><line x1="8" x2="8" y1="10" y2="14" /><line x1="16" x2="16" y1="18" y2="22" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  menu: <><line x1="4" x2="20" y1="6" y2="6" /><line x1="4" x2="20" y1="12" y2="12" /><line x1="4" x2="20" y1="18" y2="18" /></>,
  close: <><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>,
  upload: <><path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24" /><path d="m16 16-4-4-4 4" /><path d="M12 12v9" /></>,
  skipBack: <><polygon points="19 20 9 12 19 4 19 20" /><line x1="5" x2="5" y1="19" y2="5" /></>,
  skipFwd: <><polygon points="5 4 15 12 5 20 5 4" /><line x1="19" x2="19" y1="5" y2="19" /></>,
  rotateBack: <><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></>,
  rotateFwd: <><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></>,
  lock: <><rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  star: <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />,
  sparkle: <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.2 2.2m8.4 8.4 2.2 2.2m0-12.8-2.2 2.2M7.8 16.2l-2.2 2.2" />,
  flower: <><circle cx="12" cy="12" r="3" /><path d="M12 2a3 3 0 0 1 3 3c0 2-3 4-3 4s-3-2-3-4a3 3 0 0 1 3-3Z" /><path d="M12 22a3 3 0 0 1-3-3c0-2 3-4 3-4s3 2 3 4a3 3 0 0 1-3 3Z" /><path d="M2 12a3 3 0 0 1 3-3c2 0 4 3 4 3s-2 3-4 3a3 3 0 0 1-3-3Z" /><path d="M22 12a3 3 0 0 1-3 3c-2 0-4-3-4-3s2-3 4-3a3 3 0 0 1 3 3Z" /></>,
  sword: <><path d="m14.5 12.5-8 8a2.1 2.1 0 0 1-3-3l8-8" /><path d="m16 16 6-6" /><path d="m8 8 6-6" /><path d="m9 7 8 8" /><path d="m21 11-8-8" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  cap: <><path d="M22 10 12 5 2 10l10 5 10-5z" /><path d="M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5" /><path d="M22 10v6" /></>,
  music: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  user: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  landmark: <><line x1="3" x2="21" y1="22" y2="22" /><line x1="6" x2="6" y1="18" y2="11" /><line x1="10" x2="10" y1="18" y2="11" /><line x1="14" x2="14" y1="18" y2="11" /><line x1="18" x2="18" y1="18" y2="11" /><polygon points="12 2 20 7 4 7" /></>,
  plus: <><path d="M5 12h14" /><path d="M12 5v14" /></>,
  expand: <><path d="m21 21-6-6m6 6v-4.8m0 4.8h-4.8" /><path d="M3 16.2V21m0 0h4.8M3 21l6-6" /><path d="M21 7.8V3m0 0h-4.8M21 3l-6 6" /><path d="M3 7.8V3m0 0h4.8M3 3l6 6" /></>,
  globe: <><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" /></>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
};

// Official multi-colour Google "G" logo (Google brand asset, 18├ù18 viewBox).
// Kept separate from the stroke icon set: this one is fill-based and brand-coloured.
export function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" focusable="false" style={{ display: 'block', flex: 'none' }}>
      <path fill="#4285F4" d="M17.64 9.2045c0-.6381-.0573-1.2518-.1636-1.8409H9v3.4814h4.8436a4.1409 4.1409 0 0 1-1.7966 2.7168v2.2587h2.9084c1.7007-1.5668 2.6842-3.8741 2.6842-6.616z" />
      <path fill="#34A853" d="M9 18c2.4327 0 4.4727-.8059 5.96-2.1913l-2.9084-2.2587c-.8059.54-1.8368.859-3.0516.859-2.344 0-4.3282-1.5832-5.035-3.7104H.9573v2.3318A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.965 10.6986a5.4114 5.4114 0 0 1 0-3.3972V5.0068H.9573a9 9 0 0 0 0 7.9864l3.0077-2.2946z" />
      <path fill="#EA4335" d="M9 3.5773c1.3214 0 2.5077.4545 3.44 1.3459l2.5723-2.5723C13.4632.9585 11.4259 0 9 0A9 9 0 0 0 .9573 5.0068l3.0077 2.2946C4.6718 5.2114 6.656 3.5773 9 3.5773z" />
    </svg>
  );
}

export default function Icon({ name, size = 18, strokeWidth = 1.75 }: { name: IconName; size?: number; strokeWidth?: number }) {
  if (name === 'play')
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-0.2em' }}><polygon points="6 3 20 12 6 21 6 3" /></svg>;
  if (name === 'pause')
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-0.2em' }}><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg>;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: '-0.25em', flex: 'none' }}>
      {PATHS[name]}
    </svg>
  );
}
