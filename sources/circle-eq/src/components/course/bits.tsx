import { useState, type ReactNode } from "react";
import { Check, Lightbulb } from "lucide-react";
import { formatNumericAnswer } from "@/classroom-bridge";

export function near(a: number, b: number, eps = 0.051) {
  return Math.abs(a - b) <= eps;
}

export function parseNum(raw: string): number | null {
  const t = raw
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30))
    .replace(/[−–—]/g, "-")
    .replace(/＋/g, "+")
    .replace(/\s+/g, "");
  const frac = t.match(/^([+-]?\d+)\/(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    if (!den) return null;
    const n = Number(frac[1]) / den;
    return Number.isFinite(n) ? n : null;
  }
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function fmt(n: number) {
  const r = Math.round(n * 1000) / 1000;
  if (Object.is(r, -0) || r === 0) return "0";
  return String(r);
}

export function fmtSigned(n: number) {
  const r = Math.round(n * 1000) / 1000;
  if (Object.is(r, -0) || r === 0) return "0";
  if (r < 0) return `−${fmt(-r)}`;
  return fmt(r);
}

export function Var({ children }: { children: ReactNode }) {
  return <span className="font-serif italic">{children}</span>;
}

export function Sup2() {
  return <sup className="text-sm not-italic">2</sup>;
}

export function Eq({ children }: { children: ReactNode }) {
  return (
    <p className="my-3 rounded-xl border border-line bg-paper px-4 py-3 text-center font-serif text-xl leading-relaxed text-ink">
      {children}
    </p>
  );
}

export function EqNum({ n }: { n: number }) {
  if (n < 0) return <>(−{fmt(-n)})</>;
  return <>{fmt(n)}</>;
}

export function StandardEq({ h, k, r }: { h: number; k: number; r: number }) {
  const r2 = Math.round(r * r * 1000) / 1000;
  return (
    <div>
      <Eq>
        (<Var>x</Var> − <EqNum n={h} />)
        <Sup2 /> + (<Var>y</Var> − <EqNum n={k} />)
        <Sup2 /> = {fmt(r2)}
      </Eq>
      <p className="text-center text-sm text-muted">
        也就是{" "}
        <span className="font-serif text-base text-ink">
          {h === 0 ? (
            <>
              <Var>x</Var>
              <Sup2 />
            </>
          ) : h > 0 ? (
            <>
              (<Var>x</Var> − {fmt(h)})<Sup2 />
            </>
          ) : (
            <>
              (<Var>x</Var> + {fmt(-h)})<Sup2 />
            </>
          )}
          {" + "}
          {k === 0 ? (
            <>
              <Var>y</Var>
              <Sup2 />
            </>
          ) : k > 0 ? (
            <>
              (<Var>y</Var> − {fmt(k)})<Sup2 />
            </>
          ) : (
            <>
              (<Var>y</Var> + {fmt(-k)})<Sup2 />
            </>
          )}
          {" = "}
          {fmt(r2)}
        </span>
      </p>
    </div>
  );
}

function Term({ c, v }: { c: number; v: string }) {
  if (Math.abs(c) < 1e-9) return null;
  const sign = c > 0 ? " + " : " − ";
  const mag = Math.abs(c);
  const showMag = v === "" || Math.abs(mag - 1) > 1e-9;
  return (
    <>
      {sign}
      {showMag ? fmt(mag) : null}
      {v ? <Var>{v}</Var> : null}
    </>
  );
}

export function GeneralEq({ d, e, f }: { d: number; e: number; f: number }) {
  return (
    <Eq>
      <Var>x</Var>
      <Sup2 /> + <Var>y</Var>
      <Sup2 />
      <Term c={d} v="x" />
      <Term c={e} v="y" />
      <Term c={f} v="" />
      {" = 0"}
    </Eq>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 flex-col gap-1 text-sm">
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-muted">{label}</span>
        <span className="font-serif text-lg tabular-nums text-ink">{fmtSigned(value)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(ev) => onChange(Number(ev.target.value))}
        className="h-11 w-full disabled:opacity-50"
      />
    </label>
  );
}

function Feedback({ state, note }: { state: "idle" | "ok" | "bad"; note?: string }) {
  if (state === "idle") return null;
  const ok = state === "ok";
  return (
    <p className={ok ? "text-sm text-ok" : "text-sm text-accent"} role="status">
      {ok ? "正確。" : note || "還不是。看一下提示，再試一次。"}
    </p>
  );
}

function initNumericVals(
  fields: { key: string; label: string; answer?: number }[],
  initialSolved?: boolean,
  initialAnswer?: string,
  initialDraft?: string,
): Record<string, string> {
  if (initialDraft) {
    try {
      const parsed = JSON.parse(initialDraft);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    } catch {
      // ignore malformed draft
    }
  }
  if (initialSolved) {
    if (fields.every((f) => typeof f.answer === "number")) {
      const out: Record<string, string> = {};
      for (const f of fields) out[f.key] = String(f.answer);
      return out;
    }
    if (initialAnswer && fields.length === 2 && fields[0].key === "y1" && fields[1].key === "y2") {
      const m = initialAnswer.replace(/^y=/, "").split(",");
      if (m.length === 2) return { y1: m[0], y2: m[1] };
    }
  }
  return {};
}

export function NumericQuestion({
  id,
  prompt,
  fields,
  hint,
  explain,
  validate,
  onGrade,
  submitLabel = "檢查",
  markFields = false,
  inlineEquation = false,
  centerPair = false,
  disabled = false,
  initialSolved = false,
  initialAnswer,
  initialDraft,
  onDraftChange,
}: {
  id: string;
  prompt: ReactNode;
  fields: { key: string; label: string; answer?: number }[];
  hint: string;
  explain?: ReactNode;
  validate?: (vals: Record<string, string>) => boolean;
  onGrade: (id: string, ok: boolean, answerStr: string) => void;
  submitLabel?: string;
  markFields?: boolean;
  inlineEquation?: boolean;
  centerPair?: boolean;
  disabled?: boolean;
  initialSolved?: boolean;
  initialAnswer?: string;
  initialDraft?: string;
  onDraftChange?: (id: string, raw: string) => void;
}) {
  const [vals, setVals] = useState<Record<string, string>>(() =>
    initNumericVals(fields, initialSolved, initialAnswer, initialDraft),
  );
  const [state, setState] = useState<"idle" | "ok" | "bad">(initialSolved ? "ok" : "idle");
  const [note, setNote] = useState<string | undefined>();
  const [showHint, setShowHint] = useState(false);
  const [marks, setMarks] = useState<Record<string, "ok" | "bad">>({});

  function submit() {
    if (disabled) return;
    const allBlank = fields.every((f) => (vals[f.key] ?? "").trim() === "");
    const missing = fields.some((f) => (vals[f.key] ?? "").trim() === "");
    if (missing && !markFields) {
      setState("bad");
      setNote("還有空格沒填。");
      return;
    }
    const badNumber = fields.some((f) => parseNum(vals[f.key] ?? "") === null);
    if (badNumber && !markFields) {
      setState("bad");
      setNote("請輸入數字。負數直接打減號，例如 -2。");
      return;
    }
    if (markFields && allBlank) {
      const next: Record<string, "ok" | "bad"> = {};
      for (const f of fields) next[f.key] = "bad";
      setMarks(next);
      setNote("還有空格沒填。");
      setState("bad");
      return;
    }
    const answerStr = formatNumericAnswer(fields, vals);
    if (markFields) {
      const next: Record<string, "ok" | "bad"> = {};
      for (const f of fields) {
        const n = parseNum(vals[f.key] ?? "");
        next[f.key] = n !== null && near(n, f.answer ?? NaN) ? "ok" : "bad";
      }
      setMarks(next);
      const ok = fields.every((f) => next[f.key] === "ok");
      setNote(ok ? undefined : missing ? "還有空格沒填。" : badNumber ? "請輸入數字。負數直接打減號，例如 -2。" : undefined);
      setState(ok ? "ok" : "bad");
      onGrade(id, ok, answerStr);
      return;
    }
    const ok = validate
      ? validate(vals)
      : fields.every((f) => near(parseNum(vals[f.key] ?? "") as number, f.answer ?? NaN));
    setNote(undefined);
    setState(ok ? "ok" : "bad");
    onGrade(id, ok, answerStr);
  }

  function fieldInput(f: { key: string; label: string }, wide: boolean) {
    return (
      <input
        aria-label={f.label}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        value={vals[f.key] ?? ""}
        onChange={(ev) => {
          const nextVals = { ...vals, [f.key]: ev.target.value };
          setVals(nextVals);
          setState("idle");
          setMarks((m) => {
            if (!m[f.key]) return m;
            const copy = { ...m };
            delete copy[f.key];
            return copy;
          });
          onDraftChange?.(id, JSON.stringify(nextVals));
        }}
        className={
          (wide ? "h-11 w-full " : "h-11 w-16 ") +
          "rounded-lg border px-2 text-center font-serif text-lg disabled:opacity-55 " +
          (marks[f.key] === "ok"
            ? "border-ok bg-ok-soft text-ok"
            : marks[f.key] === "bad"
              ? "border-accent bg-soft text-accent"
              : "border-line bg-paper text-ink")
        }
      />
    );
  }

  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <div className="text-pretty leading-relaxed">{prompt}</div>
      {inlineEquation && fields.length >= 3 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-2 font-serif text-xl leading-none">
          <span>
            (<Var>x</Var> −
          </span>
          {fieldInput(fields[0], false)}
          <span>
            )<Sup2 /> + (<Var>y</Var> −
          </span>
          {fieldInput(fields[1], false)}
          <span>
            )<Sup2 /> =
          </span>
          {fieldInput(fields[2], false)}
          <Sup2 />
        </div>
      ) : centerPair && fields.length >= 2 ? (
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 font-serif text-xl leading-none">
            <span>圓心 = (</span>
            {fieldInput(fields[0], false)}
            <span>,</span>
            {fieldInput(fields[1], false)}
            <span>)</span>
          </div>
          {fields[2] ? (
            <label className="flex items-center gap-2 text-sm">
              <span className={marks[fields[2].key] === "ok" ? "text-ok" : marks[fields[2].key] === "bad" ? "text-accent" : "text-muted"}>
                半徑
              </span>
              {fieldInput(fields[2], false)}
            </label>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {fields.map((f) => (
            <label key={f.key} className="flex flex-col gap-1 text-sm">
              <span className={marks[f.key] === "ok" ? "text-ok" : marks[f.key] === "bad" ? "text-accent" : "text-muted"}>
                {f.label}
              </span>
              {fieldInput(f, true)}
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={submit}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-50"
        >
          <Check className="size-4" aria-hidden />
          {submitLabel}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setShowHint((s) => !s)}
          className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-card px-4 text-sm text-ink disabled:opacity-50"
        >
          <Lightbulb className="size-4" aria-hidden />
          提示
        </button>
      </div>
      {showHint ? <p className="mt-3 text-sm text-pretty text-muted">{hint}</p> : null}
      <div className="mt-2">
        <Feedback state={state} note={note} />
        {state === "ok" && explain ? <div className="mt-2 text-sm text-pretty text-ink">{explain}</div> : null}
      </div>
    </div>
  );
}

export function ChoiceQuestion({
  id,
  prompt,
  options,
  answer,
  hint,
  explain,
  onGrade,
  compact = false,
  inlineOptions = false,
  disabled = false,
  initialSolved = false,
  initialAnswer,
  initialDraft,
  onDraftChange,
}: {
  id: string;
  prompt: ReactNode;
  options: { id: string; label: ReactNode }[];
  answer: string;
  hint: string;
  explain?: ReactNode;
  onGrade: (id: string, ok: boolean, answerStr: string) => void;
  compact?: boolean;
  inlineOptions?: boolean;
  disabled?: boolean;
  initialSolved?: boolean;
  initialAnswer?: string;
  initialDraft?: string;
  onDraftChange?: (id: string, raw: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(
    initialDraft || (initialSolved ? initialAnswer || answer : null),
  );
  const [state, setState] = useState<"idle" | "ok" | "bad">(initialSolved ? "ok" : "idle");
  const [showHint, setShowHint] = useState(false);

  function submit() {
    if (disabled) return;
    if (!picked) {
      setState("bad");
      return;
    }
    const ok = picked === answer;
    setState(ok ? "ok" : "bad");
    onGrade(id, ok, picked);
  }

  return (
    <div className={compact ? "rounded-xl border border-line bg-card px-3 py-2" : "rounded-2xl border border-line bg-card p-4"}>
      <div className={compact ? "text-sm leading-snug" : "text-pretty leading-relaxed"}>{prompt}</div>
      <div
        className={
          (compact ? "mt-2 gap-1 " : "mt-3 gap-2 ") +
          (inlineOptions ? "grid grid-cols-3" : "grid")
        }
        role="radiogroup"
      >
        {options.map((op) => {
          const on = picked === op.id;
          return (
            <button
              key={op.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                setPicked(op.id);
                setState("idle");
                onDraftChange?.(id, op.id);
              }}
              className={
                (compact ? "min-h-9 rounded-lg px-2 py-1 text-sm " : "min-h-11 rounded-xl px-3 py-2 ") +
                "border text-left disabled:opacity-55 " +
                (on
                  ? state === "ok"
                    ? "border-ok bg-ok-soft text-ink"
                    : "border-accent bg-soft text-ink"
                  : "border-line bg-paper text-ink")
              }
            >
              {op.label}
            </button>
          );
        })}
      </div>
      <div className={compact ? "mt-2 flex flex-wrap items-center gap-2" : "mt-3 flex flex-wrap items-center gap-2"}>
        <button
          type="button"
          disabled={disabled}
          onClick={submit}
          className={
            "inline-flex items-center gap-1.5 rounded-full bg-accent font-medium text-on-accent disabled:opacity-50 " +
            (compact ? "h-9 px-3 text-sm" : "h-11 gap-2 px-4 text-sm")
          }
        >
          <Check className="size-4" aria-hidden />
          檢查
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setShowHint((s) => !s)}
          className={
            "inline-flex items-center gap-1.5 rounded-full border border-line bg-card text-ink disabled:opacity-50 " +
            (compact ? "h-9 px-3 text-sm" : "h-11 gap-2 px-4 text-sm")
          }
        >
          <Lightbulb className="size-4" aria-hidden />
          提示
        </button>
      </div>
      {showHint ? <p className="mt-2 text-sm text-pretty text-muted">{hint}</p> : null}
      <div className="mt-1">
        <Feedback state={state} note={state === "bad" && !picked ? "先選一個答案。" : undefined} />
        {state === "ok" && explain ? <div className="mt-1 text-sm text-pretty text-ink">{explain}</div> : null}
      </div>
    </div>
  );
}

export function relation(dist: number, r: number): "intersect" | "tangent" | "separate" {
  if (Math.abs(dist - r) < 1e-6) return "tangent";
  if (dist < r) return "intersect";
  return "separate";
}

export function relationLabel(kind: "intersect" | "tangent" | "separate") {
  if (kind === "tangent") return "相切";
  if (kind === "intersect") return "相交";
  return "相離";
}

export function hHits(h: number, k: number, r: number, b: number) {
  const disc = r * r - (b - k) * (b - k);
  if (disc < -1e-8) return [];
  if (disc <= 1e-8) return [{ x: h, y: b }];
  const s = Math.sqrt(disc);
  return [
    { x: h - s, y: b },
    { x: h + s, y: b },
  ];
}

export function vHits(h: number, k: number, r: number, a: number) {
  const disc = r * r - (a - h) * (a - h);
  if (disc < -1e-8) return [];
  if (disc <= 1e-8) return [{ x: a, y: k }];
  const s = Math.sqrt(disc);
  return [
    { x: a, y: k - s },
    { x: a, y: k + s },
  ];
}

export function unordered(a: string, b: string, targets: number[]) {
  const n1 = parseNum(a);
  const n2 = parseNum(b);
  if (n1 === null || n2 === null) return false;
  const left = [...targets];
  for (const n of [n1, n2]) {
    const i = left.findIndex((t) => near(n, t));
    if (i < 0) return false;
    left.splice(i, 1);
  }
  return left.length === 0;
}
