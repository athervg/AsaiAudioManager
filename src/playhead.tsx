import { useRef, useState, useSyncExternalStore } from "react";

// One display clock shared only by the active waveform and transport.
// Corrections from the native audio thread never invalidate the library.
const listeners = new Set<() => void>();
let rate = 1;
let loopDuration = 0;
export function setLoopDuration(seconds: number) {
  loopDuration = seconds;
}
let frame = 0,
  anchor = 0,
  timestamp = 0,
  value = 0;
function publish(next: number) {
  if (value === next) return;
  value = next;
  listeners.forEach((fn) => fn());
}
function tick() {
  const next = anchor + ((performance.now() - timestamp) * rate) / 1000;
  publish(loopDuration > 0 ? next % loopDuration : next);
  frame = requestAnimationFrame(tick);
}
export function position(
  seconds: number,
  running = false,
  correction = false,
  pitch = 0,
) {
  if (!correction) rate = 2 ** (pitch / 12);
  cancelAnimationFrame(frame);
  const drift = seconds - value;
  anchor =
    correction && Math.abs(drift) < 0.045 ? value + drift * 0.25 : seconds;
  timestamp = performance.now();
  publish(anchor);
  if (running) frame = requestAnimationFrame(tick);
}
export const getPosition = () => value;
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function usePosition() {
  return useSyncExternalStore(subscribe, getPosition);
}

export function Cursor({ duration }: { duration: number }) {
  const pos = usePosition();
  if (!duration || !pos) return null;
  return (
    <i
      style={{
        transform:
          "translateX(" + (Math.min(1, pos / duration) * 100 - 100) + "%)",
      }}
    />
  );
}

export function Timeline({
  duration,
  seek,
  format,
}: {
  duration: number;
  seek: (v: number) => void;
  format: (v: number) => string;
}) {
  const pos = usePosition();
  const [preview, show] = useState<number>();
  const held = useRef(false);
  const current = Math.min(duration, preview ?? pos);
  const commit = (seconds: number) =>
    seek(Math.min(seconds, duration * 0.99999));
  return (
    <div className="timeline">
      <span>{format(current)}</span>
      <input
        aria-label="Seek"
        type="range"
        min="0"
        step=".001"
        max={duration || 1}
        value={current}
        disabled={!duration}
        onPointerDown={(e) => {
          if (e.button === 0) {
            held.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerUp={(e) => {
          if (held.current) commit(+e.currentTarget.value);
          held.current = false;
          show(undefined);
        }}
        onPointerCancel={() => {
          held.current = false;
          show(undefined);
        }}
        onChange={(e) => {
          const next = +e.currentTarget.value;
          if (held.current) show(next);
          else commit(next);
        }}
        style={
          {
            "--fill": (100 * current) / (duration || 1) + "%",
          } as React.CSSProperties
        }
      />
      <span>{format(duration)}</span>
    </div>
  );
}
