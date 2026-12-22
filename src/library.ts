export type Tags = { type: string; categories: string[] };
export type Sample = Tags &
  Tonality & {
    path: string;
    name: string;
    folder: string;
    stamp: string;
    seconds: number;
    bpm?: number;
  };
export const types = ["One-shot", "Loop", "Unclassified"];
const rules: Record<string, string> = {
  "Hi-hat": "hi hats?|hihats?|hats?|hh|oh|ch",
  Kick: "kicks?|bd|kickdrums?",
  Snare: "snares?|sd",
  Clap: "claps?",
  Cymbal: "crash(es)?|cymbals?|rides?|splash",
  Shaker: "shakers?|tambourines?",
  Tom: "toms?",
  Percussion: "percs?|percussion|rimshots?|rims?|congas?|bongos?|foley",
  "808": "808s?",
  Growl: "growls?|wubs?|wobbles?",
  Bass: "bass(es)?|subbass|subs?|reese",
  Guitar: "guitars?|gtr",
  Piano: "pianos?|keys|rhodes|organ",
  Vocal: "vocals?|vox|voice|chants?|acapella",
  Strings: "strings?|violins?|cellos?",
  Brass: "brass|trumpets?|horns?|sax",
  Woodwind: "flutes?|woodwinds?",
  Pluck: "plucks?",
  Lead: "leads?",
  Pad: "pads?|atmos(phere)?s?",
  Arp: "arps?|arpeggios?",
  Synth: "synths?|synthesizers?|chords?|stabs?",
  FX: "fx|sfx|effects?|risers?|impacts?|sweeps?|noise|uplifters?|downlifters?|transitions?",
  Drums: "drums?|breaks?|fills?|grooves?|tops?",
};
export const drumTags = [
  "Kick",
  "Snare",
  "Clap",
  "Hi-hat",
  "Cymbal",
  "Tom",
  "Shaker",
  "Percussion",
];
export const categories = [
  "Drums",
  ...drumTags,
  ...Object.keys(rules)
    .filter((t) => t !== "Drums" && !drumTags.includes(t))
    .sort(),
  "Other",
];
export function normalizeTags(labels: string[]) {
  const unique = [...new Set(labels)];
  const specific = unique.filter(
    (t) =>
      t !== "Other" &&
      (t !== "Drums" || !unique.some((v) => drumTags.includes(v))),
  );
  return specific.length ? specific : ["Other"];
}
export function effectiveTags(labels: string[]) {
  return labels.some((t) => drumTags.includes(t))
    ? [...labels, "Drums"]
    : labels;
}
export function upgradeTags(
  entry: Tags | { type: string; category: string },
): Tags {
  return {
    type: entry.type,
    categories: normalizeTags(
      "categories" in entry ? entry.categories : [entry.category],
    ),
  };
}
const patterns = Object.entries(rules).map(
  ([label, re]) => [label, new RegExp("(?:^| )(?:" + re + ")(?: |$)")] as const,
);
export const parts = (path: string) => path.split(/[\\/]/);
function markedTempo(text: string) {
  const match = text.match(
    /(?:^|[^a-z0-9])(?:(\d{2,3}(?:\.\d+)?)[ _-]*bpm|bpm[ _-]*(\d{2,3}(?:\.\d+)?))(?=$|[^a-z0-9])/i,
  );
  const n = Number(match?.[1] ?? match?.[2]);
  return n >= 30 && n <= 400 ? n : undefined;
}

function fitsBeats(seconds: number, bpm: number) {
  const beats = (seconds * bpm) / 60;
  return [2, 4, 8, 16, 32, 64, 128].some((n) => Math.abs(beats - n) < 0.06);
}

export function detectBpm(
  path: string,
  seconds = 0,
  type = "",
  hasKey = false,
) {
  const segments = parts(path);
  const name = segments.pop()!.replace(/\.(wav|ogg|mp3|flac)$/i, "");
  const label = markedTempo(name);
  if (label) return label;
  const folder = segments
    .reverse()
    .map(markedTempo)
    .find((n) => n !== undefined);

  // Only standalone numbers, never the digits inside a pack code or an 808.
  const candidates = [
    ...new Set(
      [
        ...name.matchAll(
          /(?:^|[^a-z0-9.])(\d{2,3}(?:\.\d+)?)(?=$|[^a-z0-9.])/gi,
        ),
      ]
        .filter(
          (m) =>
            !/(?:^|[^a-z0-9])(?:take|vol|kit|pack|sample|no|version|v)[ _-]*$/i.test(
              name.slice(0, m.index),
            ),
        )
        .map((m) => Number(m[1]))
        .filter((n) => n >= 60 && n <= 220),
    ),
  ];
  if (folder && !candidates.length) return folder;
  if (type === "One-shot")
    return hasKey &&
      candidates.length === 1 &&
      /\d[ _-]+[a-g][#b]?(?:[ _-]*(?:maj(?:or)?|min(?:or)?|m))?(?:$|[ _-])/i.test(
        name,
      )
      ? candidates[0]
      : undefined;
  const aligned = candidates.find((n) => fitsBeats(seconds, n));
  if (aligned) return aligned;
  if (
    candidates.length === 1 &&
    (type === "Loop" ||
      /\b(?:loop|loops|fill|groove)\b/i.test(name.replaceAll("_", " ")) ||
      (hasKey && seconds >= 1))
  )
    return candidates[0];
  return folder;
}

export type TempoRange = [number, number];
const tolerance = 5;
export function similarTempo(bpm?: number): TempoRange | undefined {
  return bpm == null
    ? undefined
    : [Math.max(30, bpm - tolerance), Math.min(400, bpm + tolerance)];
}
export function tempoMatches(bpm: number | undefined, range?: TempoRange) {
  return !range || (bpm != null && bpm >= range[0] && bpm <= range[1]);
}
export function moveBound(
  range: TempoRange,
  end: 0 | 1,
  next: number,
  limits: TempoRange,
): TempoRange {
  const [lo, hi] = range;
  return end === 0
    ? [Math.max(limits[0], Math.min(next, hi)), hi]
    : [lo, Math.min(limits[1], Math.max(next, lo))];
}
export function tempoLimits(files: Sample[]): TempoRange {
  let min = 60,
    max = 200;
  for (const f of files) {
    const range = similarTempo(f.bpm);
    if (range) {
      min = Math.min(min, range[0]);
      max = Math.max(max, range[1]);
    }
  }
  return [Math.floor(min / 10) * 10, Math.ceil(max / 10) * 10];
}
export function infer(
  path: string,
  seconds = 0,
  hasKey = false,
): Tags & { bpm?: number } {
  const labels = new Set<string>();
  let type = "";
  // Splice places the collection title directly under packs. Its genre
  // describes the pack, not necessarily the instruments in a given file.
  const components = parts(path);
  const pack = components.findIndex(
    (part, i) =>
      part.toLowerCase() === "packs" &&
      components[i - 1]?.toLowerCase() === "sounds",
  );
  const originSound = components.some((p) =>
    /origin[ _-]+sound|(?:^|[ _-])loops?(?:$|[ _-])/i.test(p),
  );
  let foundFolder = false;
  for (let i = components.length - 1; i >= 0; i--) {
    const part = components[i];
    const filename = i === components.length - 1;
    if (!filename && pack >= 0 && i <= pack + 1) break;
    const s = (filename && originSound ? part.replace(/^OS_/i, "") : part)
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .replace(/([^0-9])([0-9])/g, "$1 $2")
      .replace(/([0-9])([^0-9])/g, "$1 $2")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (!type)
      type = /\b(one ?shots?|1 shots?|shots?|os)\b/.test(s)
        ? types[0]
        : /\b(loops?|lp|loops?kit)\b/.test(s)
          ? types[1]
          : "";
    if (filename || !foundFolder) {
      const hits = patterns
        .filter(([, re]) => re.test(s))
        .map(([label]) => label);
      if (filename) hits.forEach((t) => labels.add(t));
      else if (hits.length) {
        foundFolder = true;
        // A shared "Brass & Woodwinds" folder is weaker evidence than a
        // filename that already identifies the instrument.
        if (hits.length === 1 || !labels.size)
          hits.forEach((t) => labels.add(t));
      }
    }
  }
  const drum = drumTags.some((t) => labels.has(t));
  const bpm = detectBpm(path, seconds, type, hasKey);
  if (!type) {
    if (bpm) type = "Loop";
    else if (seconds > 0 && (seconds < 0.65 || (drum && seconds < 1.5)))
      type = "One-shot";
    else type = "Unclassified";
  }
  return {
    type,
    categories: normalizeTags([...labels]),
    ...(bpm ? { bpm } : {}),
  };
}
export function inside(folder: string, root: string) {
  return (
    folder === root ||
    folder.startsWith(
      root +
        (root.endsWith("/") || root.endsWith("\\")
          ? ""
          : root.includes("\\")
            ? "\\"
            : "/"),
    )
  );
}

// The deepest rule wins. A parent toggle replaces all nested exceptions.
export type FolderRule = { path: string; include: boolean; exact?: boolean };
export function included(path: string, rules: FolderRule[]) {
  let nearest: FolderRule | undefined;
  for (const rule of rules)
    if (
      (rule.exact ? path === rule.path : inside(path, rule.path)) &&
      (!nearest || rule.path.length > nearest.path.length)
    )
      nearest = rule;
  return nearest?.include ?? false;
}
export function folderState(path: string, rules: FolderRule[]) {
  return rules.some((r) => r.path !== path && inside(r.path, path))
    ? "mixed"
    : included(path, rules);
}
export function toggleFolder(path: string, rules: FolderRule[]) {
  const include = folderState(path, rules) !== true;
  const rest = rules.filter((r) => !inside(r.path, path));
  return included(path, rest) === include ? rest : [...rest, { path, include }];
}
export function similarFilters(sample: Sample) {
  return {
    tags: [sample.type, ...sample.categories],
    notes: sample.root ? [sample.root] : [],
    modes: sample.scale ? [sample.scale] : [],
    tempo: similarTempo(sample.bpm),
  };
}

export function matches(
  s: Sample,
  query: string,
  folders: FolderRule[],
  tags: string[],
  roots: string[] = [],
  modes: string[] = [],
  tempo?: TempoRange,
) {
  return (
    tempoMatches(s.bpm, tempo) &&
    (!roots.length || roots.includes(s.root ?? "")) &&
    (!modes.length || modes.includes(s.scale ?? "")) &&
    s.name.toLowerCase().includes(query.toLowerCase()) &&
    (!folders.length || included(s.folder, folders)) &&
    (!tags.some((t) => types.includes(t)) || tags.includes(s.type)) &&
    (!tags.some((t) => !types.includes(t)) ||
      effectiveTags(s.categories).some((t) => tags.includes(t)))
  );
}

export const keys = [
  "C",
  "C# / Db",
  "D",
  "D# / Eb",
  "E",
  "F",
  "F# / Gb",
  "G",
  "G# / Ab",
  "A",
  "A# / Bb",
  "B",
];
export const scales = ["Major", "Minor"];
export type Tonality = { root?: string; scale?: string; note?: string };
export function parseKey(name: string): Tonality {
  const stem = name
    .replace(/\.(wav|ogg|flac|mp3)$/i, "")
    .replaceAll("♯", "#")
    .replaceAll("♭", "b");
  // Prefer an explicit mode over bare notes and avoid matching letters inside pack codes.
  const tokens = stem.matchAll(
    /(?:^|[^a-z0-9#])([a-g])([#b]?)(?:[ _.-]*(major|minor|maj|min|m)|([0-8]))?(?=$|[^a-z0-9#])/gi,
  );
  let best: Tonality = {},
    score = 0;
  for (const match of tokens) {
    const [, letter, alteration, mode, octave] = match;
    const accidental = alteration.toLowerCase();
    const natural = letter.toUpperCase();
    const note = natural + accidental;
    if (
      !mode &&
      !octave &&
      letter === letter.toLowerCase() &&
      ["Fb", "Cb", "B#", "E#"].includes(note)
    )
      continue;
    if (octave && letter === letter.toLowerCase() && !accidental) continue;
    const rank = mode ? 3 : accidental || octave ? 2 : 1;
    if (rank < score) continue;
    // Lower-case articles and the first letter of a phrase are usually words.
    if (
      rank === 1 &&
      natural === "A" &&
      (letter === "a" || /^A\s+[a-z]{2,}/i.test(stem))
    )
      continue;
    const index =
      (keys.indexOf(natural) +
        (accidental === "#" ? 1 : accidental ? -1 : 0) +
        12) %
      12;
    const scale = mode
      ? mode === "M" || mode.toLowerCase().startsWith("maj")
        ? "Major"
        : "Minor"
      : undefined;
    best = { root: keys[index], note, scale };
    score = rank;
  }
  return best;
}
export function keyLabel(s: Tonality, pitch = 0) {
  if (!s.root) return "";
  const note = pitch
    ? keys[(keys.indexOf(s.root) + pitch + 12) % 12].split(" ")[0]
    : s.note;
  return [note, s.scale].filter(Boolean).join(" ");
}
