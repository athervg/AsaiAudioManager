// Each column shares a hue family. Keep common neighbors like kick, snare,
// clap and hi-hat in separate columns, even when the library is filtered.
const groups = [
  ["Kick", "Synth", "Tom"],
  ["Snare", "Vocal", "Strings"],
  ["Hi-hat", "Pad", "Woodwind"],
  ["Clap", "Guitar", "Brass"],
  ["Bass", "Piano", "Cymbal"],
  ["Percussion", "Pluck", "Arp"],
  ["808", "Shaker", "FX"],
  ["Drums", "Lead", "Growl"],
];

const palettes = {
  Iris: { chroma: 0.135, hues: [289, 343, 196, 54, 252, 159, 319, 18] },
  Mint: { chroma: 0.115, hues: [170, 19, 219, 78, 264, 132, 309, 191] },
  Peach: { chroma: 0.13, hues: [37, 352, 173, 77, 301, 218, 322, 56] },
  Midnight: { chroma: 0.12, hues: [264, 334, 203, 38, 298, 166, 235, 10] },
  Voltage: { chroma: 0.17, hues: [125, 49, 180, 89, 255, 149, 213, 8] },
  Ember: { chroma: 0.16, hues: [50, 13, 187, 84, 326, 142, 284, 357] },
  Lagoon: { chroma: 0.14, hues: [199, 310, 155, 65, 255, 111, 227, 346] },
  Laser: { chroma: 0.185, hues: [338, 12, 209, 58, 280, 165, 246, 311] },
  Mono: { chroma: 0, hues: [] },
};
export const themes = Object.keys(palettes);
const slots = new Map(
  groups.flatMap((group, column) =>
    group.map((name, row) => [name.toLowerCase(), column * 3 + row] as const),
  ),
);

function slotFor(name: string) {
  const key = name.toLowerCase();
  const known = slots.get(key);
  if (known !== undefined) return known;
  // Keep custom tags stable regardless of the order in which they were added.
  let hash = 0;
  for (const c of key) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  return hash % slots.size;
}

export function categoryTone(theme: string, mode: string, name: string) {
  const palette = Object.hasOwn(palettes, theme)
    ? palettes[theme as keyof typeof palettes]
    : palettes.Iris;
  const dark = mode === "Dark";
  const slot = slotFor(name);
  if (!palette.chroma) {
    if (name === "Other") return dark ? "oklch(66% 0 0)" : "oklch(40% 0 0)";
    // Spread adjacent slots across the grayscale range.
    const level = (slot * 7) % slots.size;
    return `oklch(${(dark ? 67 : 41) + level}% 0 0)`;
  }
  if (name === "Other")
    return dark ? "oklch(76% 0.02 255)" : "oklch(54% 0.02 255)";
  const row = slot % 3;
  const lightness = (dark ? [78, 86, 70] : [54, 61, 47])[row];
  const hue =
    (palette.hues[Math.floor(slot / 3)] + [0, 9, -9][row] + 360) % 360;
  return `oklch(${lightness}% ${palette.chroma} ${hue})`;
}
