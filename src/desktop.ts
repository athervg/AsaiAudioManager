import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { startDrag } from "@crabnebula/tauri-plugin-drag";
import icon from "../src-tauri/icons/64x64.png?inline";
import { parseKey, infer, type Sample } from "./library";
export const win = getCurrentWindow();
export const windowRadius = () => invoke<number>("window_radius");
export const choose = () => open({ directory: true, multiple: true });
export const reveal = (path: string) => invoke("reveal", { path });
export const drag = (path: string) =>
  startDrag({ item: [path], icon, mode: "copy" });
export const audio = (
  action: string,
  path = "",
  value = 0,
  volume = 0.75,
  pitch = 0,
) => invoke<[boolean, number]>("audio", { action, path, value, volume, pitch });
export async function scan(roots: string[]) {
  const { files, skipped } = await invoke<{ files: Sample[]; skipped: number }>(
    "scan",
    { roots },
  );
  for (const f of files) {
    const root = roots.find((r) => f.path.startsWith(r)) || "";
    const relative = f.path.slice(
      Math.max(0, root.lastIndexOf("/") + 1, root.lastIndexOf("\\") + 1),
    );
    const key = parseKey(f.name);
    Object.assign(f, key, infer(relative, f.seconds, !!key.root));
  }
  return { files, skipped };
}
export type Wave = [number[], number];
const cache = new Map<string, Wave>();
const queue = new Set<() => void>();
let active = 0;
function pump() {
  while (active < 3 && queue.size) {
    const task = queue.values().next().value!;
    queue.delete(task);
    active++;
    task();
  }
}
type Subscriber = (wave: Wave | null) => void;
const pending = new Map<
  string,
  { subscribers: Set<Subscriber>; task: () => void }
>();
export function loadWave(s: Sample, show: Subscriber) {
  const key = s.path + s.stamp;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    show(cached);
    return () => {};
  }
  // Reuse an in-flight decode when a row scrolls out and back into view.
  let job = pending.get(key);
  if (!job) {
    const subscribers = new Set<Subscriber>();
    const task = async () => {
      let wave: Wave | null = null;
      try {
        wave = await invoke<Wave>("waveform", { path: s.path });
        if (cache.size >= 1500) cache.delete(cache.keys().next().value!);
        cache.set(key, wave);
      } catch {
        /* The row displays Unavailable. */
      } finally {
        pending.delete(key);
        active--;
        pump();
      }
      for (const fn of subscribers) fn(wave);
    };
    job = { subscribers, task };
    pending.set(key, job);
    queue.add(task);
  }
  job.subscribers.add(show);
  pump();
  return () => {
    job.subscribers.delete(show);
    if (!job.subscribers.size && queue.delete(job.task)) pending.delete(key);
  };
}
