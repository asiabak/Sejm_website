/**
 * Design tokens — ciemna, nowoczesna paleta „Sejm Wrapped".
 * Kolory spójne z wersją desktopową, rozszerzone o dedykowane gradienty.
 */
export const palette = {
  bg: "#0D0F1A",
  surface: "#161A2C",
  surfaceAlt: "#1D2238",
  surfaceHover: "#242A44",
  border: "#262D48",
  text: "#F4F6FF",
  muted: "#8F98BF",
  pink: "#FF5C8A",
  violet: "#7C6BFF",
  mint: "#2FD6B4",
  amber: "#F6B94E",
  red: "#FF5E6C",
  blue: "#5B9BFF",
  scrollbar: "#2B3252",
} as const;

/** Gradient per accent color — dla kart i akcentów. */
export const gradientOf = (accent: string): string => {
  const g: Record<string, string> = {
    [palette.pink]: "linear-gradient(135deg, rgba(255,92,138,0.22), rgba(255,92,138,0.02))",
    [palette.violet]: "linear-gradient(135deg, rgba(124,107,255,0.22), rgba(124,107,255,0.02))",
    [palette.mint]: "linear-gradient(135deg, rgba(47,214,180,0.20), rgba(47,214,180,0.02))",
    [palette.amber]: "linear-gradient(135deg, rgba(246,185,78,0.20), rgba(246,185,78,0.02))",
    [palette.red]: "linear-gradient(135deg, rgba(255,94,108,0.20), rgba(255,94,108,0.02))",
    [palette.blue]: "linear-gradient(135deg, rgba(91,155,255,0.20), rgba(91,155,255,0.02))",
  };
  return g[accent] ?? "none";
};

/** Punktowa ranka głównego tła — subtelny, współczesny glow. */
export const backgroundStyle = `
  radial-gradient(1100px 520px at 85% -10%, rgba(124,107,255,0.16), transparent 60%),
  radial-gradient(900px 500px at -10% 110%, rgba(255,92,138,0.10), transparent 60%),
  radial-gradient(700px 480px at 110% 60%, rgba(47,214,180,0.08), transparent 55%),
  ${palette.bg}
`;

export interface Accent {
  key: string;
  color: string;
}
