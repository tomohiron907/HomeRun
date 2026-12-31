interface ColorDef {
  twClass: string;   // Tailwind text color for SVG/glyph icons
  imgFilter: string; // CSS filter for OS icon <img> (macOS folder base hue ≈ 210deg)
}

const COLOR_MAP: Record<string, ColorDef> = {
  red:    { twClass: "text-red-400",    imgFilter: "hue-rotate(150deg) saturate(1.3)" },
  orange: { twClass: "text-orange-400", imgFilter: "hue-rotate(175deg) saturate(1.3)" },
  yellow: { twClass: "text-yellow-400", imgFilter: "hue-rotate(210deg) saturate(1.2)" },
  green:  { twClass: "text-green-400",  imgFilter: "hue-rotate(270deg) saturate(1.3)" },
  teal:   { twClass: "text-teal-400",   imgFilter: "hue-rotate(330deg) saturate(1.2)" },
  blue:   { twClass: "text-blue-400",   imgFilter: "" },
  purple: { twClass: "text-purple-400", imgFilter: "hue-rotate(60deg) saturate(1.3)" },
  pink:   { twClass: "text-pink-400",   imgFilter: "hue-rotate(90deg) saturate(1.3)" },
  gray:   { twClass: "text-zinc-400",   imgFilter: "grayscale(1)" },
};

export const FOLDER_COLORS = Object.keys(COLOR_MAP);

export function getFolderColor(label: string): ColorDef | null {
  return COLOR_MAP[label] ?? null;
}
