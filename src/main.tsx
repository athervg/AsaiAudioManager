import { themes, categoryTone } from "./palette";
import { TempoSlider } from "./TempoSlider";
import { Effect, EffectState } from "@tauri-apps/api/window";
import {
  Cursor,
  Timeline,
  position,
  getPosition,
  setLoopDuration,
} from "./playhead";
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  EllipsisVertical,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Heart,
  Library,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SkipBack,
  SkipForward,
  Square,
  Tags,
  Volume2,
  VolumeX,
  X,
  Repeat2,
  Repeat1,
  Drum,
  SlidersHorizontal,
} from "lucide-react";
import {
  audio,
  choose,
  drag,
  loadWave,
  reveal,
  scan,
  win,
  windowRadius,
  type Wave,
} from "./desktop";
import {
  types,
  keys,
  scales,
  keyLabel,
  type TempoRange,
  tempoLimits,
  categories,
  drumTags,
  effectiveTags,
  normalizeTags,
  upgradeTags,
  folderState,
  toggleFolder,
  type FolderRule,
  parts,
  matches,
  similarFilters,
  inside,
  type Sample,
  type Tags as Labels,
} from "./library";
import "@fontsource-variable/nunito-sans/index.css";
import "./style.css";

function saved<T>(key: string, initial: T) {
  const [v, set] = useState<T>(
    () => JSON.parse(localStorage.getItem(key) ?? "null") ?? initial,
  );
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v]);
  return [v, set] as const;
}
const toggle = (arr: string[], x: string) =>
  arr.includes(x) ? arr.filter((i) => i !== x) : [...arr, x];
const time = (v: number) =>
  Math.floor(v / 60) + ":" + String(Math.floor(v % 60)).padStart(2, "0");
const basename = (p: string) => parts(p).pop() || p;
function CheckBox({ checked }: { checked: boolean | "mixed" }) {
  return (
    <span className={"box " + (checked ? "on" : "")}>
      {checked === "mixed" ? (
        <Minus size={12} />
      ) : (
        checked && <Check size={12} strokeWidth={3} />
      )}
    </span>
  );
}
function Folders({
  roots,
  files,
  selected,
  set,
}: {
  roots: string[];
  files: Sample[];
  selected: FolderRule[];
  set: (v: FolderRule[]) => void;
}) {
  const [expanded, expand] = useState<string[]>([]);
  const [q, search] = useState("");
  const tree = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const folder of new Set(files.map((f) => f.folder))) {
      let p = folder;
      while (p && !roots.includes(p)) {
        const parent =
          parts(p).length === 2 && p.includes("\\")
            ? p.slice(0, 3)
            : p.slice(0, Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"))) ||
              "/";
        if (!map.has(parent)) map.set(parent, new Set());
        map.get(parent)!.add(p);
        if (parent === p) break;
        p = parent;
      }
    }
    return map;
  }, [files, roots]);
  const target =
    selected.length === 1 && selected[0].exact ? selected[0] : undefined;
  const targetButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!target) return;
    search("");
    expand((previous) => [
      ...new Set([
        ...previous,
        ...[...tree.keys()].filter(
          (path) => path !== target.path && inside(target.path, path),
        ),
      ]),
    ]);
    const frame = requestAnimationFrame(() =>
      targetButton.current?.scrollIntoView({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [target, tree]);
  function branch(p: string, depth = 0): React.ReactNode {
    const children = [...(tree.get(p) || [])].sort();
    const opened = expanded.includes(p);
    const checked = folderState(p, selected);
    return (
      <React.Fragment key={p}>
        <div
          className={"folder " + (checked ? "chosen" : "")}
          style={{ paddingLeft: Math.min(depth, 5) * 12 }}
        >
          <button
            disabled={!children.length || !!q}
            aria-label={"Expand " + basename(p)}
            onClick={() => expand(toggle(expanded, p))}
          >
            {children.length && !q ? (
              opened ? (
                <ChevronDown />
              ) : (
                <ChevronRight />
              )
            ) : null}
          </button>
          <button
            ref={target?.path === p ? targetButton : undefined}
            title={p}
            role="checkbox"
            aria-checked={checked}
            onClick={() => set(toggleFolder(p, selected))}
          >
            <CheckBox checked={checked} />
            <Folder />
            <span>{basename(p)}</span>
          </button>
        </div>
        {opened && !q && children.map((c) => branch(c, depth + 1))}
      </React.Fragment>
    );
  }
  const items = q
    ? [
        ...new Set([...roots, ...[...tree.values()].flatMap((v) => [...v])]),
      ].filter((p) => basename(p).toLowerCase().includes(q.toLowerCase()))
    : roots;
  return (
    <>
      <label className="search small">
        <Search />
        <input
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Find folders"
        />
        {q && (
          <button onClick={() => search("")}>
            <X />
          </button>
        )}
      </label>
      <div className="tree">{items.map((p) => branch(p))}</div>
    </>
  );
}
function Waveform({
  s,
  tone,
  active,
  seek,
  report,
}: {
  s: Sample;
  tone: string;
  active: boolean;
  seek: (seconds: number) => void;
  report: (n: number) => void;
}) {
  const [wave, set] = useState<Wave | null>();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => loadWave(s, set), [s.path, s.stamp]);
  useEffect(() => {
    if (wave) report(wave[1]);
  }, [wave]);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !wave) return;
    const ctx = el.getContext("2d")!,
      peaks = wave[0],
      max = Math.max(0.001, ...peaks);
    function draw() {
      const n = Math.max(1, Math.floor(el!.clientWidth / 3));
      el!.width = n * 6;
      el!.height = 80;
      ctx.fillStyle = tone;
      for (let i = 0; i < n; i++) {
        const start = Math.floor((i * peaks.length) / n);
        const h = Math.max(
          4,
          74 *
            Math.pow(
              Math.max(
                ...peaks.slice(
                  start,
                  Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / n)),
                ),
              ) / max,
              0.7,
            ),
        );
        ctx.beginPath();
        ctx.roundRect(i * 6, 40 - h / 2, 4, h, 2);
        ctx.fill();
      }
    }
    const obs = new ResizeObserver(draw);
    obs.observe(el);
    draw();
    return () => obs.disconnect();
  }, [wave, tone]);
  const [preview, setPreview] = useState<number>();
  if (wave === null) return <small>Unavailable</small>;
  const duration = wave?.[1] || s.seconds;
  const fraction = (e: React.PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(0.999, (e.clientX - rect.left) / rect.width));
  };
  return (
    <div
      className="wave"
      title="Seek"
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setPreview(fraction(e));
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          setPreview(fraction(e));
      }}
      onPointerUp={(e) => {
        setPreview(undefined);
        if (duration && e.button === 0) seek(fraction(e) * duration);
      }}
      onPointerCancel={() => setPreview(undefined)}
    >
      <canvas ref={canvas} draggable={false} />
      {!wave && <hr />}
      {preview !== undefined ? (
        <i
          style={{ transform: "translateX(" + (preview * 100 - 100) + "%)" }}
        />
      ) : (
        active && <Cursor duration={duration} />
      )}
    </div>
  );
}
const rowHeight = 72;
function App() {
  const [roots, setRoots] = saved<string[]>("folders", []);
  const [theme, setTheme] = saved("theme", "Iris");
  const [favorites, star] = saved<string[]>("favorites", []);
  const [stored, edit] = saved<
    Record<string, Labels | { type: string; category: string }>
  >("tags", {});
  const manual = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(stored).map(([key, value]) => [key, upgradeTags(value)]),
      ),
    [stored],
  );
  const allTags = useMemo(
    () => [
      ...new Set([
        ...categories,
        ...Object.values(manual).flatMap((v) => v.categories),
      ]),
    ],
    [manual],
  );
  const [mode, setMode] = saved(
    "mode",
    theme === "Midnight" ? "Dark" : "Light",
  );
  const tones = useMemo(
    () =>
      new Map(allTags.map((name) => [name, categoryTone(theme, mode, name)])),
    [theme, mode, allTags],
  );
  const [blur, setBlur] = saved("windowBlur", true);
  const [opacity, setOpacity] = saved("frameTint", 30);
  const [pitch, setPitch] = useState(0);
  const [tempo, setTempo] = useState<TempoRange>();
  const [notes, setNotes] = useState<string[]>([]);
  const [modes, setModes] = useState<string[]>([]);
  const [glass, setGlass] = saved("glass", true);
  const [newTag, writeTag] = useState("");
  const [volume, volumeSet] = saved("volume", 0.7);
  const [files, setFiles] = useState<Sample[]>([]);
  const limits = useMemo(() => tempoLimits(files), [files]);
  const [folders, filter] = useState<FolderRule[]>([]);
  const [query, search] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [liked, like] = useState(false);
  const [reverse, sort] = useState(false);
  const [busy, loading] = useState(false);
  const [refresh, rescan] = useState(0);
  const [error, notice] = useState("");
  const fail = (e: unknown) => notice(String(e));
  const [radius, setRadius] = useState<number>();
  useLayoutEffect(() => {
    let disposed = false;
    let busy = false;
    let pending = false;
    async function update() {
      if (busy) {
        pending = true;
        return;
      }
      busy = true;
      try {
        const next = await windowRadius();
        if (!disposed) setRadius(next);
      } catch (e) {
        if (!disposed) {
          setRadius(16);
          fail(e);
        }
      } finally {
        busy = false;
        if (pending && !disposed) {
          pending = false;
          void update();
        }
      }
    }
    void update();
    window.addEventListener("resize", update);
    return () => {
      disposed = true;
      window.removeEventListener("resize", update);
    };
  }, []);
  useEffect(() => {
    if (radius === undefined) return;
    const apply =
      glass && blur
        ? win.setEffects({
            effects: [Effect.LiquidGlassClear, Effect.Sidebar, Effect.Acrylic],
            state: EffectState.Active,
            radius,
          })
        : win.clearEffects();
    apply.catch(fail);
  }, [glass, blur, radius]);
  const [pop, popup] = useState("");
  const [needle, find] = useState("");
  const [menu, context] = useState<{ s: Sample; x: number; y: number }>();
  const [draft, tag] = useState<Sample>();
  const [current, select] = useState<Sample>();
  const [looping, setLooping] = useState(false);
  useEffect(() => {
    audio("loop", "", looping ? 1 : 0).catch(fail);
  }, [looping]);
  const [playing, play] = useState(false);

  const [durations] = useState(new Map<string, number>());
  const [exactDuration, setExactDuration] = useState(0);
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  const favoriteCount = useMemo(
    () => files.filter((s) => favoriteSet.has(s.path)).length,
    [files, favoriteSet],
  );
  const [firstRow, scroll] = useState(0);
  const [height, resize] = useState(800);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const pendingTransport = useRef(false);
  function dismiss() {
    popup("");
    context(undefined);
    find("");
  }
  useEffect(() => {
    let alive = true;
    loading(true);
    scan(roots)
      .then(({ files, skipped }) => {
        if (!alive) return;
        const collator = new Intl.Collator(undefined, {
          numeric: true,
          sensitivity: "base",
        });
        setFiles(files.sort((a, b) => collator.compare(a.name, b.name)));
        if (skipped) notice(skipped + " inaccessible files or folders");
      })
      .catch(fail)
      .finally(() => {
        if (alive) loading(false);
      });
    return () => {
      alive = false;
    };
  }, [roots, refresh]);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => notice(""), 5200);
    return () => clearTimeout(timer);
  }, [error]);
  async function add() {
    try {
      const paths = await choose();
      if (paths?.length) {
        const all = [...new Set([...roots, ...paths])];
        setRoots(all.filter((p) => !all.some((r) => r !== p && inside(p, r))));
        reset();
      }
    } catch (e) {
      fail(e);
    }
  }
  function reset() {
    filter([]);
    search("");
    setTags([]);
    setNotes([]);
    setModes([]);
    setTempo(undefined);
    like(false);
    dismiss();
  }
  const results = useMemo(() => {
    const output = files
      .map((s) => (manual[s.path] ? { ...s, ...manual[s.path] } : s))
      .filter(
        (s) =>
          (!liked || favoriteSet.has(s.path)) &&
          matches(s, query, folders, tags, notes, modes, tempo),
      );
    return reverse ? output.reverse() : output;
  }, [
    files,
    manual,
    liked,
    favoriteSet,
    query,
    folders,
    tags,
    notes,
    modes,
    tempo,
    reverse,
  ]);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    scroll(0);
  }, [query, folders, tags, notes, modes, tempo, liked, reverse, roots]);
  useLayoutEffect(() => {
    const el = list.current!;
    const obs = new ResizeObserver(() => resize(el.clientHeight));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  function transport(
    action: string,
    s = current,
    value = 0,
    semitones = pitch,
  ) {
    if (!s) return;
    const id = ++generation.current;
    pendingTransport.current = true;
    if (action === "seek") position(value);
    if (action === "play") {
      select(s);
      position(value);
      setExactDuration(durations.get(s.path + s.stamp) || s.seconds);
    }
    audio(action, s.path, value, volume, semitones)
      .then(([active, at]) => {
        if (id === generation.current) {
          play(active);
          position(
            action === "pause" || action === "pitch" || active ? at : 0,
            active,
            false,
            semitones,
          );
        }
      })
      .catch((e) => {
        if (id === generation.current) {
          play(false);
          position(0);
          void audio("stop");
          fail(e);
        }
      })
      .finally(() => {
        if (id === generation.current) pendingTransport.current = false;
      });
  }
  function audition(s: Sample | undefined = current || results[0]) {
    if (!s) return;
    if (current?.path === s.path && playing) transport("pause");
    else if (current?.path === s.path && getPosition() > 0) transport("resume");
    else transport("play", s);
  }
  function skip(dir: number) {
    const i = results.findIndex((s) => s.path === current?.path);
    if (!results.length) return;
    const j = Math.max(0, Math.min(results.length - 1, i + dir));
    if (results[j]) transport("play", results[j]);
    const el = list.current!;
    if (
      j * rowHeight < el.scrollTop ||
      (j + 1) * rowHeight > el.scrollTop + el.clientHeight
    )
      el.scrollTop = j * rowHeight;
  }
  useEffect(() => {
    if (!playing) return;
    let waiting = false;
    const timer = setInterval(async () => {
      if (waiting || pendingTransport.current) return;
      waiting = true;
      const id = generation.current;
      try {
        const [active, t] = await audio("status");
        if (id !== generation.current) return;
        if (!active) {
          play(false);
          position(0);
        } else position(t, true, true);
      } catch (e) {
        fail(e);
        position(0);
        play(false);
      } finally {
        waiting = false;
      }
    }, 100);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        dismiss();
        tag(undefined);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        field.current?.focus();
        return;
      }
      if (
        (e.target instanceof HTMLInputElement && e.target.type !== "range") ||
        e.target instanceof HTMLSelectElement ||
        draft ||
        pop === "Key" ||
        pop === "BPM" ||
        pop === "settings"
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        audition();
      }
      if (
        e.key === "ArrowLeft" &&
        current &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey
      ) {
        e.preventDefault();
        if (!e.repeat) transport("play", current, 0);
      }
      if (["ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        skip(e.key === "ArrowDown" ? 1 : -1);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const start = Math.max(0, firstRow - 3);
  const duration = current ? exactDuration : 0;
  useLayoutEffect(
    () => setLoopDuration(looping ? duration : 0),
    [looping, duration],
  );
  const changeVolume = (v: number) => {
    volumeSet(v);
    audio("volume", "", 0, v).catch(fail);
  };
  function transpose(next: number) {
    setPitch(next);
    if (current && (playing || getPosition() > 0))
      transport("pitch", current, 0, next);
  }
  function options(
    label: string,
    choices: string[],
    icon: React.ReactNode,
    selected = tags,
    update = setTags,
  ) {
    const chosen = choices.filter((v) => selected.includes(v));
    const visible = choices.filter((t) =>
      t.toLowerCase().includes(needle.toLowerCase()),
    );
    return (
      <div className="relative">
        <button
          className={"pill " + (chosen.length ? "selected" : "")}
          onClick={() => {
            find("");
            popup(pop === label ? "" : label);
          }}
        >
          {icon}
          {label}
          {chosen.length > 0 && <span>{chosen.length}</span>}
          <ChevronDown />
        </button>
        {pop === label && (
          <div className="popover filters">
            <label className="search small">
              <Search />
              <input
                autoFocus
                placeholder={"Find " + label.toLowerCase()}
                value={needle}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            {visible.map((t) => (
              <button
                key={t}
                className={drumTags.includes(t) ? "subtag" : ""}
                role="checkbox"
                aria-checked={selected.includes(t)}
                onClick={() => update(toggle(selected, t))}
              >
                <CheckBox checked={selected.includes(t)} />
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  function showMenu(s: Sample, x: number, y: number) {
    dismiss();
    context({
      s,
      x: Math.min(x, innerWidth - 264),
      y: Math.min(y, innerHeight - 202),
    });
  }
  const criteria = [
    ...(tempo
      ? [
          {
            key: "bpm",
            label:
              (tempo[0] === tempo[1] ? tempo[0] : tempo.join("–")) + " BPM",
            detail: "Tempo",
            remove: () => setTempo(undefined),
          },
        ]
      : []),
    ...notes.map((n) => ({
      key: "key:" + n,
      label: n,
      detail: "Key",
      remove: () => setNotes(toggle(notes, n)),
    })),
    ...modes.map((m) => ({
      key: "scale:" + m,
      label: m,
      detail: "Scale",
      remove: () => setModes(toggle(modes, m)),
    })),
    ...folders.map(({ path, include, exact }) => ({
      key: "folder:" + path,
      label:
        (include ? "" : "Except ") + basename(path) + (exact ? " only" : ""),
      detail: path,
      remove: () => filter(folders.filter((f) => !inside(f.path, path))),
    })),
    ...tags.map((t) => ({
      key: "tag:" + t,
      label: t,
      detail: types.includes(t) ? "Type" : "Tag",
      remove: () => setTags(toggle(tags, t)),
    })),
    ...(query
      ? [
          {
            key: "query",
            label: "“" + query + "”",
            detail: "Filename",
            remove: () => search(""),
          },
        ]
      : []),
    ...(liked
      ? [
          {
            key: "favorites",
            label: "Favorites",
            detail: "Library",
            remove: () => like(false),
          },
        ]
      : []),
  ];
  function addLabel(value: string) {
    if (!draft) return;
    const name = value.trim();
    if (!name || types.some((t) => t.toLowerCase() === name.toLowerCase()))
      return;
    const label =
      [...allTags, ...draft.categories].find(
        (t) => t.toLowerCase() === name.toLowerCase(),
      ) ?? name;
    tag({
      ...draft,
      categories:
        label === "Other"
          ? ["Other"]
          : normalizeTags([...draft.categories, label]),
    });
    writeTag("");
  }
  const icon = playing ? <Pause /> : <Play />;
  return (
    <div
      className="app"
      data-theme={theme}
      data-mode={mode}
      data-glass={glass}
      style={
        {
          "--frame": opacity + "%",
          "--window-radius": (radius ?? 16) + "px",
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        if (!(e.target as Element).closest(".popover,.relative,.modal"))
          dismiss();
      }}
    >
      <header data-tauri-drag-region="">
        <div className="brand" data-tauri-drag-region="">
          <img src="./mark.svg" draggable={false} />
          Asai
        </div>
        <div className="controls">
          <button title="Minimize" onClick={() => win.minimize()}>
            <Minus />
          </button>
          <button title="Maximize" onClick={() => win.toggleMaximize()}>
            <Square />
          </button>
          <button title="Close" onClick={() => win.close()}>
            <X />
          </button>
        </div>
      </header>
      <aside>
        <button
          className={"nav " + (!liked && !folders.length ? "selected" : "")}
          onClick={reset}
        >
          <Library />
          All samples<span>{files.length}</span>
        </button>
        <button
          className={"nav " + (liked ? "selected" : "")}
          onClick={() => {
            reset();
            like(true);
          }}
        >
          <Heart />
          Favorites<span>{favoriteCount}</span>
        </button>
        <h3>
          Folders
          <button title="Add folder" onClick={add} disabled={busy}>
            <Plus />
          </button>
        </h3>
        {roots.length ? (
          <Folders
            roots={roots}
            files={files}
            selected={folders}
            set={(v) => {
              filter(v);
              like(false);
            }}
          />
        ) : (
          <button className="link" onClick={add}>
            <FolderPlus />
            Link folder
          </button>
        )}
        <button className="nav settings" onClick={() => popup("settings")}>
          <Settings2 />
          Settings
        </button>
      </aside>
      <main>
        <div className="headline">
          <h1>{liked ? "Favorites" : "Samples"}</h1>
          <label className="search">
            <Search />
            <input
              ref={field}
              placeholder="Search samples"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query ? (
              <button onClick={() => search("")}>
                <X />
              </button>
            ) : (
              <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} F</kbd>
            )}
          </label>
          <button
            title="Rescan folders"
            disabled={busy}
            onClick={() => rescan(refresh + 1)}
          >
            <RefreshCw className={busy ? "spin" : ""} />
          </button>
        </div>
        <div className="toolbar">
          {options("Type", types, <Repeat2 />)}
          {options("Tags", allTags, <Drum />)}
          <div className="relative">
            <button
              className={
                "pill " + (notes.length || modes.length ? "selected" : "")
              }
              aria-expanded={pop === "Key"}
              onClick={() => popup(pop === "Key" ? "" : "Key")}
            >
              <Music2 />
              Key
              {notes.length + modes.length > 0 && (
                <span>{notes.length + modes.length}</span>
              )}
              <ChevronDown />
            </button>
            {pop === "Key" && (
              <div className="popover keyPicker">
                <div className="scaleChoices" role="group" aria-label="Scale">
                  {scales.map((mode) => (
                    <button
                      key={mode}
                      role="checkbox"
                      aria-checked={modes.includes(mode)}
                      onClick={() => setModes(toggle(modes, mode))}
                    >
                      <CheckBox checked={modes.includes(mode)} />
                      {mode}
                    </button>
                  ))}
                </div>
                <div className="octave" role="group" aria-label="Musical notes">
                  {keys.map((note, index) => {
                    const [natural, flat] = note.split(" / ");
                    // Half-key columns put accidentals between the naturals, skipping E–F.
                    const column = index + 1 + (index >= 5 ? 1 : 0);
                    const checked = notes.includes(note);
                    return (
                      <button
                        key={note}
                        className={flat ? "accidental" : "natural"}
                        role="checkbox"
                        aria-checked={checked}
                        aria-label={note}
                        style={{
                          gridColumn: column + " / span 2",
                          gridRow: flat ? 1 : 2,
                        }}
                        onClick={() => setNotes(toggle(notes, note))}
                      >
                        {natural.replace("#", "♯")}
                        {flat && <span>{flat.replace("b", "♭")}</span>}
                        {checked && (
                          <Check aria-hidden="true" strokeWidth={3} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="relative">
            <button
              className={"pill " + (tempo ? "selected" : "")}
              aria-expanded={pop === "BPM"}
              onClick={() => popup(pop === "BPM" ? "" : "BPM")}
            >
              BPM
              <ChevronDown />
            </button>
            {pop === "BPM" && (
              <TempoSlider limits={limits} value={tempo} change={setTempo} />
            )}
          </div>
          {criteria.length > 0 && (
            <button className="clear" onClick={reset}>
              Clear
            </button>
          )}
          <span>
            {busy
              ? "Scanning…"
              : results.length === 1
                ? "1 sample"
                : results.length.toLocaleString() + " samples"}
          </span>
          <button title="Sort by name" onClick={() => sort(!reverse)}>
            {reverse ? <ArrowUpAZ /> : <ArrowDownAZ />}
          </button>
        </div>
        {criteria.length > 0 && (
          <div className="chips" aria-label="Active filters">
            {criteria.map((c) => (
              <button
                key={c.key}
                title={c.detail}
                aria-label={"Remove " + c.label}
                onClick={c.remove}
              >
                <span>{c.label}</span>
                <X />
              </button>
            ))}
          </div>
        )}
        <div className="grid labels">
          <span>Name</span>
          <span>Waveform</span>
          <span>Type</span>
          <span>Tags</span>
          <Clock3 />
        </div>
        <div
          ref={list}
          className="list"
          onScroll={(e) =>
            scroll(Math.floor(e.currentTarget.scrollTop / rowHeight))
          }
        >
          {!results.length && !busy && (
            <div className="empty">
              <div className="art">
                {Array.from({ length: 49 }, (_, i) => (
                  <b
                    key={i}
                    style={{
                      height:
                        8 +
                        Math.sin((i * Math.PI) / 48) ** 1.5 *
                          (48 +
                            32 * Math.sin(i * 0.5) +
                            21 * Math.cos(i * 1.77)),
                      background: tones.get(categories[Math.floor(i / 10)]),
                    }}
                  />
                ))}
              </div>
              <h2>
                {roots.length ? "No matching samples" : "Your sample library"}
              </h2>
              <button className="primary" onClick={files.length ? reset : add}>
                {files.length ? (
                  <>
                    <SlidersHorizontal />
                    Clear filters
                  </>
                ) : (
                  <>
                    <FolderPlus />
                    Link folder
                  </>
                )}
              </button>
            </div>
          )}
          <div
            style={{
              height: results.length * rowHeight,
              paddingTop: start * rowHeight,
            }}
          >
            {results
              .slice(start, start + Math.ceil(height / rowHeight) + 6)
              .map((s) => {
                const tone = tones.get(s.categories[0]) ?? "currentColor",
                  active = current?.path === s.path,
                  heart = favoriteSet.has(s.path),
                  length = durations.get(s.path + s.stamp) || s.seconds;
                return (
                  <div
                    className={"grid row " + (active ? "active" : "")}
                    key={s.path + s.stamp}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      showMenu(s, e.clientX, e.clientY);
                    }}
                    onDoubleClick={(e) => {
                      if (!(e.target as Element).closest("button,.wave"))
                        transport("play", s);
                    }}
                  >
                    <div
                      className="identity"
                      draggable
                      onDragStart={(e) => {
                        e.preventDefault();
                        if (!(e.target as Element).closest("button"))
                          drag(s.path).catch(fail);
                      }}
                    >
                      <GripVertical />
                      <button
                        className="play"
                        title={active && playing ? "Pause" : "Play"}
                        onClick={() => audition(s)}
                      >
                        {active ? icon : <Play />}
                      </button>
                      <div title={s.path}>
                        <strong>{s.name}</strong>
                        <small>
                          {s.root && <b className="note">{keyLabel(s)}</b>}
                          {s.bpm && <b className="note">{s.bpm} BPM</b>}
                          {basename(s.folder)}
                        </small>
                      </div>
                    </div>
                    <Waveform
                      tone={tone}
                      s={s}
                      active={active}
                      seek={(v) =>
                        transport(active && playing ? "seek" : "play", s, v)
                      }
                      report={(n) => {
                        durations.set(s.path + s.stamp, n);
                        if (active) setExactDuration(n);
                      }}
                    />
                    <span className="type">{s.type}</span>
                    <button
                      className="rowTags"
                      title={effectiveTags(s.categories).join(", ")}
                      onClick={() => {
                        writeTag("");
                        tag(s);
                      }}
                    >
                      <span
                        className="tag"
                        style={{ "--tone": tone } as React.CSSProperties}
                      >
                        {s.categories[0]}
                      </span>
                      {s.categories.length > 1 && (
                        <small>+{s.categories.length - 1}</small>
                      )}
                    </button>
                    <span className="length">
                      {length
                        ? length < 1
                          ? length.toFixed(2) + "s"
                          : time(length)
                        : "—"}
                    </span>
                    <div className="actions">
                      <button
                        className={heart ? "liked" : ""}
                        title="Favorite"
                        onClick={() => star(toggle(favorites, s.path))}
                      >
                        <Heart />
                      </button>
                      <button
                        title="Sample menu"
                        onClick={(e) =>
                          showMenu(s, e.clientX - 185, e.clientY + 12)
                        }
                      >
                        <EllipsisVertical />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </main>
      <footer>
        <div className="identity">
          <div className="cover">
            <AudioLines />
          </div>
          <div>
            <strong>{current?.name || "No sample selected"}</strong>
            {current && (
              <small>
                {current.root && (
                  <b className="note">{keyLabel(current, pitch)}</b>
                )}
                {current.bpm && (
                  <b className="note">
                    {Math.round(current.bpm * 2 ** (pitch / 12) * 100) / 100}{" "}
                    BPM
                  </b>
                )}
                {basename(current.folder)}
              </small>
            )}
          </div>
        </div>
        <div className="transport">
          <button
            title="Previous"
            disabled={!results.length}
            onClick={() => skip(-1)}
          >
            <SkipBack />
          </button>
          <button
            className="play"
            disabled={!current && !results.length}
            onClick={() => audition()}
            title={playing ? "Pause" : "Play"}
          >
            {icon}
          </button>
          <button
            title="Next"
            disabled={!results.length}
            onClick={() => skip(1)}
          >
            <SkipForward />
          </button>
          <button
            className="loopToggle"
            title={looping ? "Turn loop off" : "Loop sample"}
            aria-label="Loop sample"
            aria-pressed={looping}
            onClick={() => setLooping((v) => !v)}
          >
            <Repeat1 />
          </button>
        </div>
        <Timeline
          key={current?.path}
          duration={duration}
          format={time}
          seek={(v) => transport(playing ? "seek" : "play", current, v)}
        />
        <div
          className="pitch"
          role="group"
          aria-label="Audition pitch"
          title="Pitch in semitones · changes playback speed"
        >
          <button
            disabled={pitch <= -12}
            aria-label="Lower pitch"
            onClick={() => transpose(pitch - 1)}
          >
            <Minus />
          </button>
          <button
            title="Reset pitch"
            aria-label={"Reset pitch, " + pitch + " semitones"}
            onClick={() => transpose(0)}
          >
            {pitch > 0 ? "+" : ""}
            {pitch} st
          </button>
          <button
            disabled={pitch >= 12}
            aria-label="Raise pitch"
            onClick={() => transpose(pitch + 1)}
          >
            <Plus />
          </button>
        </div>
        <div className="volume">
          <button title="Mute" onClick={() => changeVolume(volume ? 0 : 0.7)}>
            {volume ? <Volume2 /> : <VolumeX />}
          </button>
          <input
            aria-label="Volume"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={volume}
            onChange={(e) => changeVolume(+e.target.value)}
            style={{ "--fill": volume * 100 + "%" } as React.CSSProperties}
          />
        </div>
      </footer>
      {menu && (
        <div className="popover menu" style={{ top: menu.y, left: menu.x }}>
          <button
            onClick={() => {
              reveal(menu.s.path).catch(fail);
              dismiss();
            }}
          >
            <FolderOpen />
            {navigator.platform.includes("Mac")
              ? "Show in Finder"
              : "Show in Explorer"}
          </button>
          <button
            onClick={() => {
              reset();
              filter([{ path: menu.s.folder, include: true, exact: true }]);
            }}
          >
            <Folder />
            Show samples in this folder
          </button>
          <button
            onClick={() => {
              writeTag("");
              tag(menu.s);
              dismiss();
            }}
          >
            <Tags />
            Tag sample
          </button>
          <button
            onClick={() => {
              reset();
              const filters = similarFilters(menu.s);
              setTags(filters.tags);
              setNotes(filters.notes);
              setModes(filters.modes);
              setTempo(filters.tempo);
            }}
          >
            <Search />
            Find similar samples
          </button>
        </div>
      )}
      {(draft || pop === "settings") && (
        <div
          className="shade"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              dismiss();
              tag(undefined);
            }
          }}
        >
          <section className="modal">
            <button
              className="close"
              onClick={() => {
                dismiss();
                tag(undefined);
              }}
            >
              <X />
            </button>
            {draft ? (
              <>
                <h2>Tag sample</h2>
                <strong>{draft.name}</strong>
                <label>
                  Type
                  <select
                    value={draft.type}
                    onChange={(e) => tag({ ...draft, type: e.target.value })}
                  >
                    {types.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <h3>Tags</h3>
                <div className="chips editTags">
                  {draft.categories.map((t) => (
                    <button
                      key={t}
                      disabled={t === "Other"}
                      aria-label={"Remove " + t}
                      onClick={() =>
                        tag({
                          ...draft,
                          categories: normalizeTags(
                            draft.categories.filter((v) => v !== t),
                          ),
                        })
                      }
                    >
                      <span>{t}</span>
                      {t !== "Other" && <X />}
                    </button>
                  ))}
                  {draft.categories.some((t) => drumTags.includes(t)) && (
                    <small title="Included through a drum tag">Drums</small>
                  )}
                </div>
                <form
                  className="search tagSearch"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addLabel(newTag);
                  }}
                >
                  <input
                    maxLength={40}
                    value={newTag}
                    placeholder="Find or create a tag"
                    onChange={(e) => writeTag(e.target.value)}
                  />
                  <button
                    aria-label="Add tag"
                    disabled={
                      !newTag.trim() ||
                      types.some(
                        (t) => t.toLowerCase() === newTag.trim().toLowerCase(),
                      )
                    }
                  >
                    <Plus />
                  </button>
                </form>
                <div className="suggestions">
                  {allTags
                    .filter(
                      (t) =>
                        t !== "Other" &&
                        !effectiveTags(draft.categories).includes(t) &&
                        t.toLowerCase().includes(newTag.trim().toLowerCase()),
                    )
                    .map((t) => (
                      <button key={t} onClick={() => addLabel(t)}>
                        {t}
                      </button>
                    ))}
                </div>
                <div className="end">
                  <button
                    onClick={() => {
                      const copy = { ...manual };
                      delete copy[draft.path];
                      edit(copy);
                      tag(undefined);
                    }}
                  >
                    Use automatic tags
                  </button>
                  <button
                    className="primary"
                    onClick={() => {
                      edit({
                        ...manual,
                        [draft.path]: {
                          type: draft.type,
                          categories: draft.categories,
                        },
                      });
                      tag(undefined);
                    }}
                  >
                    Save
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>Settings</h2>
                <h3>Appearance</h3>
                <div className="appearance">
                  {["Light", "Dark"].map((m) => (
                    <button
                      key={m}
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                    >
                      {m}
                    </button>
                  ))}
                  <button
                    role="checkbox"
                    aria-checked={glass}
                    onClick={() => setGlass(!glass)}
                  >
                    <CheckBox checked={glass} />
                    Desktop glass
                  </button>
                </div>
                {glass && (
                  <div className="glassOptions">
                    <button
                      role="checkbox"
                      aria-checked={blur}
                      onClick={() => setBlur(!blur)}
                    >
                      <CheckBox checked={blur} />
                      Blur
                    </button>
                    <label>
                      Frame tint
                      <input
                        aria-label="Frame tint"
                        type="range"
                        min="0"
                        max="95"
                        value={opacity}
                        onChange={(e) => setOpacity(+e.target.value)}
                        style={
                          {
                            "--fill": (opacity / 95) * 100 + "%",
                          } as React.CSSProperties
                        }
                      />
                      {opacity}%
                    </label>
                  </div>
                )}
                <h3>Theme</h3>
                <div className="themes">
                  {themes.map((t) => (
                    <button
                      key={t}
                      data-theme={t}
                      aria-pressed={theme === t}
                      onClick={() => setTheme(t)}
                    >
                      <b>{theme === t && <Check />}</b>
                      {t}
                    </button>
                  ))}
                </div>
                <h3>
                  Linked folders
                  <button title="Link folder" onClick={add} disabled={busy}>
                    <Plus />
                  </button>
                </h3>
                {roots.map((r) => (
                  <div className="root" key={r}>
                    <Folder />
                    <span title={r}>{r}</span>
                    <button
                      title="Unlink folder"
                      disabled={busy}
                      onClick={() => {
                        setRoots(roots.filter((p) => p !== r));
                        filter([]);
                        if (current && inside(current.folder, r)) {
                          transport("stop");
                          select(undefined);
                        }
                      }}
                    >
                      <X />
                    </button>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>
      )}
      {error && (
        <button className="toast" onClick={() => notice("")}>
          {error}
          <X />
        </button>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
