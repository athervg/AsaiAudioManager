import { useRef, useState } from "react";
import { moveBound, type TempoRange } from "./library";

type End = 0 | 1;
const ends = [0, 1] as const;
const names = ["Minimum BPM", "Maximum BPM"];
export function TempoSlider({
  limits,
  value,
  change,
}: {
  limits: TempoRange;
  value?: TempoRange;
  change: (range?: TempoRange) => void;
}) {
  const range = value ?? limits;
  const [min, max] = limits;
  const drag = useRef<{ end: End; offset: number } | null>(null);
  const [edit, setEdit] = useState<{ end: End; text: string } | null>(null);
  const fraction = (n: number) => (n - min) / (max - min);
  // Reserve one handle width between centers so both remain draggable at exact BPM.
  const center = (end: End) =>
    "calc(" + fraction(range[end]) * 100 + "% + " + (end ? 8 : -8) + "px)";
  function update(end: End, n: number) {
    change(moveBound(range, end, n, limits));
  }
  function commit(end: End) {
    if (edit?.end === end && edit.text.trim() && Number.isFinite(+edit.text))
      update(end, +edit.text);
    setEdit(null);
  }
  function pointerValue(
    e: React.PointerEvent<HTMLDivElement>,
    end: End,
    offset: number,
  ) {
    const rect = e.currentTarget.getBoundingClientRect();
    return Math.round(
      min +
        ((max - min) * (e.clientX - rect.left - offset - (end ? 8 : -8))) /
          rect.width,
    );
  }
  return (
    <div className="popover tempoPanel">
      <div className="tempoFields">
        {ends.map((end) => (
          <label key={end}>
            {end ? "Max" : "Min"}
            <input
              type="number"
              aria-label={names[end]}
              step="any"
              min={end ? range[0] : min}
              max={end ? max : range[1]}
              value={edit?.end === end ? edit.text : range[end]}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setEdit({ end, text: e.target.value })}
              onBlur={() => commit(end)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </label>
        ))}
      </div>
      <div
        className="tempoTrack"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const end: End =
            x < ((fraction(range[0]) + fraction(range[1])) * rect.width) / 2
              ? 0
              : 1;
          const distance =
            x - fraction(range[end]) * rect.width - (end ? 8 : -8);
          const onHandle = Math.abs(distance) <= 8;
          drag.current = { end, offset: onHandle ? distance : 0 };
          e.currentTarget.setPointerCapture(e.pointerId);
          if (!onHandle) update(end, pointerValue(e, end, 0));
        }}
        onPointerMove={(e) => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId))
            return;
          const { end, offset } = drag.current;
          update(end, pointerValue(e, end, offset));
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <div
          className="tempoFill"
          style={{
            left: center(0),
            right: "calc(" + (1 - fraction(range[1])) * 100 + "% - 8px)",
          }}
        />
        {ends.map((end) => (
          <span
            key={end}
            role="slider"
            tabIndex={0}
            aria-label={names[end]}
            aria-valuemin={end ? range[0] : min}
            aria-valuemax={end ? max : range[1]}
            aria-valuenow={range[end]}
            style={{ left: center(end) }}
            onKeyDown={(e) => {
              const n = range[end];
              const next: Record<string, number> = {
                ArrowLeft: n - 1,
                ArrowDown: n - 1,
                ArrowRight: n + 1,
                ArrowUp: n + 1,
                Home: min,
                End: max,
                PageUp: n + 10,
                PageDown: n - 10,
              };
              if (Object.hasOwn(next, e.key)) {
                e.preventDefault();
                update(end, next[e.key]);
              }
            }}
          />
        ))}
      </div>
      <div className="tempoLimits">
        <span>{min}</span>
        <button disabled={!value} onClick={() => change()}>
          Reset
        </button>
        <span>{max}</span>
      </div>
    </div>
  );
}
