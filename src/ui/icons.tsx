import type { ReactNode } from 'react';

function Icon({ children, size = 18, ...rest }: { children: ReactNode; size?: number } & React.SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...rest}>
      {children}
    </svg>
  );
}

export const I = {
  select: () => (
    <Icon>
      <path d="M5 3.5l13 7.2-5.6 1.4L9.6 18z" />
    </Icon>
  ),
  hand: () => (
    <Icon>
      <path d="M8 13V5.5a1.5 1.5 0 013 0V12M11 11.5V4.5a1.5 1.5 0 013 0V12M14 12V6.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-.6a6 6 0 01-4.9-2.6L3.8 14.6a1.5 1.5 0 012.4-1.8L8 15" />
    </Icon>
  ),
  text: () => (
    <Icon>
      <path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />
    </Icon>
  ),
  rectangle: () => (
    <Icon>
      <rect x="4" y="5.5" width="16" height="13" rx="2.5" />
    </Icon>
  ),
  ellipse: () => (
    <Icon>
      <ellipse cx="12" cy="12" rx="8.5" ry="7" />
    </Icon>
  ),
  arrow: () => (
    <Icon>
      <path d="M5 19L19 5M10 5h9v9" />
    </Icon>
  ),
  line: () => (
    <Icon>
      <path d="M5 19L19 5" />
    </Icon>
  ),
  // A pen: the welcome hint says "pick the pen", so Draw must be the one that looks like a pen.
  draw: () => (
    <Icon>
      <path d="M4.5 19.5l1-4.2L16.2 4.6a2 2 0 0 1 2.9 0l.3.3a2 2 0 0 1 0 2.9L8.7 18.5z" />
      <path d="M14.5 6.3l3.2 3.2" />
    </Icon>
  ),
  // A chunky marker over a bright stripe, so it can't be mistaken for the pen.
  highlighter: () => (
    <Icon>
      <path d="M3 20.5h9" stroke="#f2c230" strokeWidth={4} opacity={0.85} />
      <path d="M8.5 16.5 6.5 18.5h3.2l1.3-1.3" />
      <path d="M8 13.5l7.8-7.8a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L11.5 17z" />
      <path d="M12.5 9l3.5 3.5" />
    </Icon>
  ),
  group: () => (
    <Icon>
      <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" />
      <rect x="7" y="7" width="5" height="5" rx="1" />
      <rect x="12" y="12" width="5" height="5" rx="1" />
    </Icon>
  ),
  ungroup: () => (
    <Icon>
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" />
    </Icon>
  ),
  boards: () => (
    <Icon>
      <rect x="4" y="7" width="13" height="13" rx="2" />
      <path d="M8 4h10a2 2 0 0 1 2 2v10" />
    </Icon>
  ),
  eraser: () => (
    <Icon>
      <path d="M8.5 19.5h11M4.9 14.6l8.5-8.5a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L13 18.5a3 3 0 01-4.2 0l-3.9-3.9z" />
      <path d="M9 10.5l5.5 5.5" />
    </Icon>
  ),
  lock: ({ open }: { open?: boolean }) => (
    <Icon size={16}>
      <rect x="5" y="11" width="14" height="9.5" rx="2" />
      <path d={open ? 'M8 11V7.5a4 4 0 017.6-1.7' : 'M8 11V7.5a4 4 0 018 0V11'} />
    </Icon>
  ),
  undo: () => (
    <Icon>
      <path d="M9 14L4.5 9.5 9 5" />
      <path d="M4.5 9.5H15a5 5 0 010 10h-3" />
    </Icon>
  ),
  redo: () => (
    <Icon>
      <path d="M15 14l4.5-4.5L15 5" />
      <path d="M19.5 9.5H9a5 5 0 000 10h3" />
    </Icon>
  ),
  plus: () => (
    <Icon size={16}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  ),
  minus: () => (
    <Icon size={16}>
      <path d="M5 12h14" />
    </Icon>
  ),
  fit: () => (
    <Icon size={16}>
      <path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15" />
    </Icon>
  ),
  menu: () => (
    <Icon>
      <path d="M4 7h16M4 12h16M4 17h10" />
    </Icon>
  ),
  sun: () => (
    <Icon>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </Icon>
  ),
  moon: () => (
    <Icon>
      <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
    </Icon>
  ),
  help: () => (
    <Icon>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.3a2.5 2.5 0 014.8.9c0 1.7-2.4 2.2-2.4 3.8M12 17.2v.1" />
    </Icon>
  ),
  trash: () => (
    <Icon size={16}>
      <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2a1.5 1.5 0 001.5 1.3h6.4a1.5 1.5 0 001.5-1.3L17.5 7" />
    </Icon>
  ),
  copy: () => (
    <Icon size={16}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5" />
    </Icon>
  ),
  front: () => (
    <Icon size={16}>
      <rect x="9" y="9" width="10.5" height="10.5" rx="1.5" fill="currentColor" fillOpacity={0.25} />
      <path d="M15 5.5V5A1.5 1.5 0 0013.5 3.5H5A1.5 1.5 0 003.5 5v8.5A1.5 1.5 0 005 15h.5" />
    </Icon>
  ),
  back: () => (
    <Icon size={16}>
      <rect x="3.5" y="3.5" width="10.5" height="10.5" rx="1.5" fill="currentColor" fillOpacity={0.25} />
      <path d="M18 9h.5A1.5 1.5 0 0120 10.5v8.5a1.5 1.5 0 01-1.5 1.5H10A1.5 1.5 0 018.5 19v-.5" />
    </Icon>
  ),
  forward: () => (
    <Icon size={16}>
      <path d="M12 19V5M6.5 10.5L12 5l5.5 5.5" />
    </Icon>
  ),
  backward: () => (
    <Icon size={16}>
      <path d="M12 5v14M6.5 13.5L12 19l5.5-5.5" />
    </Icon>
  ),
  alignLeft: () => (
    <Icon size={16}>
      <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />
    </Icon>
  ),
  alignCenter: () => (
    <Icon size={16}>
      <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />
    </Icon>
  ),
  alignRight: () => (
    <Icon size={16}>
      <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />
    </Icon>
  ),
  flask: () => (
    <Icon size={16}>
      <path d="M9.5 3.5h5M10.5 3.5v5.2L5.3 17.6A2 2 0 007 20.5h10a2 2 0 001.7-2.9l-5.2-8.9V3.5" />
      <path d="M7.5 14.5h9" />
    </Icon>
  ),
  eraseFormat: () => (
    <Icon size={16}>
      <path d="M6 5h12M12 5l-3 14M4 20l16-16" />
    </Icon>
  ),
  download: () => (
    <Icon size={16}>
      <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />
    </Icon>
  ),
  upload: () => (
    <Icon size={16}>
      <path d="M12 15.5v-11M7 9l5-5 5 5M5 19.5h14" />
    </Icon>
  ),
  image: () => (
    <Icon size={16}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M20.5 16l-5-5-8.5 8.5" />
    </Icon>
  ),
  grid: () => (
    <Icon size={16}>
      <path d="M4 9h16M4 15h16M9 4v16M15 4v16" />
    </Icon>
  ),
  mouse: () => (
    <Icon size={16}>
      <rect x="6.5" y="3.5" width="11" height="17" rx="5.5" />
      <path d="M12 7v3" />
    </Icon>
  ),
  plusDoc: () => (
    <Icon size={16}>
      <path d="M13.5 3.5H7A1.5 1.5 0 005.5 5v14A1.5 1.5 0 007 20.5h10a1.5 1.5 0 001.5-1.5V8.5z" />
      <path d="M12 11v6M9 14h6" />
    </Icon>
  ),
  keyboard: () => (
    <Icon size={16}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" />
    </Icon>
  ),
  close: () => (
    <Icon size={16}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  ),
  omega: () => (
    <Icon size={16}>
      <path d="M5 19.5h4v-2.2a7 7 0 116 0v2.2h4" />
    </Icon>
  ),
  settings: () => (
    <Icon size={16}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z" />
    </Icon>
  ),
  pin: () => (
    <Icon size={16}>
      <path d="M9 4.5h6M10 4.5v5l-3 3.5h10l-3-3.5v-5M12 13v6.5" />
    </Icon>
  ),
  scissors: () => (
    <Icon size={16}>
      <circle cx="6.5" cy="17" r="2.5" />
      <circle cx="17.5" cy="17" r="2.5" />
      <path d="M8.3 15.2L18 4.5M15.7 15.2L6 4.5" />
    </Icon>
  ),
  clipboard: () => (
    <Icon size={16}>
      <rect x="5.5" y="5" width="13" height="15.5" rx="2" />
      <path d="M9 5V4a1 1 0 011-1h4a1 1 0 011 1v1M9 3.8h6" />
    </Icon>
  ),
  duplicate: () => (
    <Icon size={16}>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 00-1.5-1.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5M14 11.5v5M11.5 14h5" />
    </Icon>
  ),
  selectAll: () => (
    <Icon size={16}>
      <path d="M4.5 8V6a1.5 1.5 0 011.5-1.5h2M16 4.5h2A1.5 1.5 0 0119.5 6v2M19.5 16v2a1.5 1.5 0 01-1.5 1.5h-2M8 19.5H6A1.5 1.5 0 014.5 18v-2" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="1" />
    </Icon>
  ),
  pencil: () => (
    <Icon size={16}>
      <path d="M4.5 19.5l1-4L15.8 5.2a2 2 0 012.9 0l.1.1a2 2 0 010 2.9L8.5 18.5z" />
      <path d="M13.5 7.5l3 3" />
    </Icon>
  ),
  wand: () => (
    <Icon size={16}>
      <path d="M4.5 19.5L15 9M13 7l4 4" />
      <path d="M18 3.5v3M16.5 5h3M20 10.5v2M19 11.5h2M9 3.5v2M8 4.5h2" />
    </Icon>
  ),
  focus: () => (
    <Icon size={16}>
      <path d="M4.5 8.5v-3a1 1 0 011-1h3M15.5 4.5h3a1 1 0 011 1v3M19.5 15.5v3a1 1 0 01-1 1h-3M8.5 19.5h-3a1 1 0 01-1-1v-3" />
      <circle cx="12" cy="12" r="2.5" />
    </Icon>
  ),
  chevron: () => (
    <Icon size={12} strokeWidth={2}>
      <path d="M6 9l6 6 6-6" />
    </Icon>
  ),
  people: () => (
    <Icon>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.5 19.5a5.5 5.5 0 0111 0" />
      <circle cx="16.8" cy="9.5" r="2.5" />
      <path d="M15.6 14.2a4.6 4.6 0 015.4 4.6" />
    </Icon>
  ),
  link: () => (
    <Icon size={16}>
      <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1.2 1.2M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1.2-1.2" />
    </Icon>
  ),
  eye: () => (
    <Icon size={16}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </Icon>
  ),
};
