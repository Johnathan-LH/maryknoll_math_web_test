import { useEffect, useId, useRef, type PointerEvent } from "react";

export type Tone = "accent" | "ok" | "ink" | "muted";

export type Handle = {
  id: string;
  x: number;
  y: number;
  label: string;
  tone?: Tone;
  color?: string;
  filled?: boolean;
};

export type CircleSpec = { h: number; k: number; r: number };

export type AxisLine = { at: number; tone?: Tone; label?: string; color?: string };

export type Segment = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  tone?: Tone;
  color?: string;
  dashed?: boolean;
  dragId?: string;
};

export type Mark = { x: number; y: number; label?: string; tone?: Tone; pulse?: boolean };

export type Note = { x: number; y: number; text: string; color?: string; size?: number };

export type PlotButton = {
  id: string;
  x: number;
  y: number;
  text: string;
  color?: string;
  onClick: () => void;
};

export type RightAngle = { x: number; y: number; towardX: number; towardY: number; color?: string };

const SIZE = 440;
const PAD = 40;

const STROKE: Record<Tone, string> = {
  accent: "var(--color-accent)",
  ok: "var(--color-ok)",
  ink: "var(--color-ink)",
  muted: "var(--color-muted)",
};

export function snap(n: number, step: number, min: number, max: number) {
  const s = Math.round(n / step) * step;
  const c = Math.min(max, Math.max(min, s));
  const r = Math.round(c * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}

function clientToMath(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  x0: number,
  y1: number,
  span: number,
  size: number,
) {
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const local = pt.matrixTransform(ctm.inverse());
  const inner = size - PAD * 2;
  const x = x0 + ((local.x - PAD) / inner) * span;
  const y = y1 - ((local.y - PAD) / inner) * span;
  return { x, y };
}

export function Plane({
  range = 8,
  handles = [],
  onHandle,
  circles = [],
  hLines = [],
  vLines = [],
  segments = [],
  marks = [],
  rightAngles = [],
  notes = [],
  gridStep = 1,
  labelStep,
  view,
  size = SIZE,
  buttons = [],
  disabled = false,
  ariaLabel,
}: {
  range?: number;
  handles?: Handle[];
  onHandle?: (id: string, x: number, y: number) => void;
  circles?: CircleSpec[];
  hLines?: AxisLine[];
  vLines?: AxisLine[];
  segments?: Segment[];
  marks?: Mark[];
  rightAngles?: RightAngle[];
  notes?: Note[];
  gridStep?: number;
  labelStep?: number;
  view?: { xMin: number; xMax: number; yMin: number; yMax: number };
  size?: number;
  buttons?: PlotButton[];
  disabled?: boolean;
  ariaLabel: string;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const uid = useId().replace(/:/g, "");

  const half = view ? Math.max(view.xMax - view.xMin, view.yMax - view.yMin) / 2 : range;
  const cx = view ? (view.xMin + view.xMax) / 2 : 0;
  const cy = view ? (view.yMin + view.yMax) / 2 : 0;
  const x0 = cx - half;
  const x1 = cx + half;
  const y0 = cy - half;
  const y1 = cy + half;
  const span = x1 - x0 || 1;

  const inner = size - PAD * 2;
  const toX = (x: number) => PAD + ((x - x0) / span) * inner;
  const toY = (y: number) => PAD + ((y1 - y) / span) * inner;
  const unit = inner / span;

  useEffect(() => {
    if (disabled && cleanupDragRef.current) {
      cleanupDragRef.current();
    }
  }, [disabled]);

  useEffect(() => {
    return () => {
      if (cleanupDragRef.current) {
        cleanupDragRef.current();
      }
    };
  }, []);

  function beginDrag(e: PointerEvent<SVGElement>, id: string) {
    if (disabled || !onHandle) return;
    e.preventDefault();
    if (cleanupDragRef.current) {
      cleanupDragRef.current();
    }
    const move = (ev: globalThis.PointerEvent) => {
      if (!svgRef.current) return;
      const m = clientToMath(svgRef.current, ev.clientX, ev.clientY, x0, y1, span, size);
      if (!m) return;
      onHandle(id, m.x, m.y);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      cleanupDragRef.current = null;
    };
    cleanupDragRef.current = up;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function tickList(min: number, max: number) {
    const out: number[] = [];
    const start = Math.ceil((min - 1e-9) / gridStep) * gridStep;
    for (let t = start; t <= max + 1e-9; t += gridStep) out.push(Math.round(t * 1000) / 1000);
    return out;
  }
  const ticksX = tickList(x0, x1);
  const ticksY = tickList(y0, y1);
  const stepForLabel = labelStep ?? (gridStep > 1 ? gridStep : 2);
  const showTick = (t: number) =>
    t !== 0 && Math.abs(t / stepForLabel - Math.round(t / stepForLabel)) < 1e-6;
  const showXAxis = y0 <= 0 && 0 <= y1;
  const showYAxis = x0 <= 0 && 0 <= x1;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${size} ${size}`}
      className="h-auto w-full select-none"
      role="img"
      aria-label={ariaLabel}
    >
      <rect x="0" y="0" width={size} height={size} rx="16" fill="var(--color-card)" />
      {ticksX.map((t) => (
        <line
          key={`vx${t}`}
          x1={toX(t)}
          y1={PAD}
          x2={toX(t)}
          y2={size - PAD}
          stroke="var(--color-line)"
          strokeWidth={t === 0 ? 0 : 1}
        />
      ))}
      {ticksY.map((t) => (
        <line
          key={`hy${t}`}
          y1={toY(t)}
          x1={PAD}
          y2={toY(t)}
          x2={size - PAD}
          stroke="var(--color-line)"
          strokeWidth={t === 0 ? 0 : 1}
        />
      ))}
      {showXAxis ? (
        <line
          x1={toX(x0)}
          y1={toY(0)}
          x2={toX(x1) + 10}
          y2={toY(0)}
          stroke="var(--color-ink)"
          strokeWidth={1.4}
          markerEnd={`url(#${uid}arrow)`}
        />
      ) : null}
      {showYAxis ? (
        <line
          x1={toX(0)}
          y1={toY(y0)}
          x2={toX(0)}
          y2={toY(y1) - 10}
          stroke="var(--color-ink)"
          strokeWidth={1.4}
          markerEnd={`url(#${uid}arrow)`}
        />
      ) : null}
      <defs>
        <marker id={`${uid}arrow`} markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" fill="var(--color-ink)" />
        </marker>
      </defs>
      {showXAxis
        ? ticksX
            .filter(showTick)
            .map((t) => (
              <text
                key={`lx${t}`}
                x={toX(t)}
                y={toY(0) + 16}
                textAnchor="middle"
                fontSize="12"
                fill="var(--color-muted)"
                fontFamily="var(--font-serif)"
              >
                {t}
              </text>
            ))
        : null}
      {showYAxis
        ? ticksY
            .filter(showTick)
            .map((t) => (
              <text
                key={`ly${t}`}
                x={toX(0) - 10}
                y={toY(t) + 4}
                textAnchor="end"
                fontSize="12"
                fill="var(--color-muted)"
                fontFamily="var(--font-serif)"
              >
                {t}
              </text>
            ))
        : null}
      {showXAxis ? (
        <text x={toX(x1) + 4} y={toY(0) - 8} fontSize="14" fill="var(--color-ink)" fontFamily="var(--font-serif)">
          x
        </text>
      ) : null}
      {showYAxis ? (
        <text x={toX(0) + 8} y={toY(y1) - 12} fontSize="14" fill="var(--color-ink)" fontFamily="var(--font-serif)">
          y
        </text>
      ) : null}

      {circles.map((c, i) =>
        c.r > 0 ? (
          <circle
            key={`c${i}`}
            cx={toX(c.h)}
            cy={toY(c.k)}
            r={c.r * unit}
            fill="var(--color-accent)"
            fillOpacity={0.1}
            stroke="var(--color-accent)"
            strokeWidth={2}
          />
        ) : null,
      )}
      {circles.map((c, i) => (
        <circle key={`cc${i}`} cx={toX(c.h)} cy={toY(c.k)} r={3.5} fill="var(--color-accent)" />
      ))}

      {hLines.map((ln, i) => (
        <g key={`h${i}`}>
          <line
            x1={PAD}
            x2={size - PAD}
            y1={toY(ln.at)}
            y2={toY(ln.at)}
            stroke={ln.color ?? STROKE[ln.tone ?? "ink"]}
            strokeWidth={ln.color ? 2.6 : 2}
          />
          {ln.label ? (
            <text
              x={PAD + 6}
              y={toY(ln.at) - 6}
              fontSize="13"
              fill={ln.color ?? STROKE[ln.tone ?? "ink"]}
              fontFamily="var(--font-serif)"
            >
              {ln.label}
            </text>
          ) : null}
        </g>
      ))}
      {vLines.map((ln, i) => (
        <g key={`v${i}`}>
          <line
            y1={PAD}
            y2={size - PAD}
            x1={toX(ln.at)}
            x2={toX(ln.at)}
            stroke={STROKE[ln.tone ?? "ink"]}
            strokeWidth={2}
          />
          {ln.label ? (
            <text
              x={toX(ln.at) + 6}
              y={PAD + 16}
              fontSize="13"
              fill={STROKE[ln.tone ?? "ink"]}
              fontFamily="var(--font-serif)"
            >
              {ln.label}
            </text>
          ) : null}
        </g>
      ))}

      {segments.map((s, i) => (
        <g key={`s${i}`}>
          {s.dragId && onHandle && !disabled ? (
            <line
              x1={toX(s.x1)}
              y1={toY(s.y1)}
              x2={toX(s.x2)}
              y2={toY(s.y2)}
              stroke="transparent"
              strokeWidth={18}
              className="cursor-grab touch-none"
              onPointerDown={(e) => beginDrag(e, s.dragId!)}
            />
          ) : null}
          <line
            x1={toX(s.x1)}
            y1={toY(s.y1)}
            x2={toX(s.x2)}
            y2={toY(s.y2)}
            stroke={s.color ?? STROKE[s.tone ?? "ink"]}
            strokeWidth={2.2}
            strokeDasharray={s.dashed ? "7 5" : undefined}
            pointerEvents="none"
          />
        </g>
      ))}

      {rightAngles.map((ra, i) => {
        const dx = ra.towardX - ra.x;
        const dy = ra.towardY - ra.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy;
        const py = ux;
        const s = 0.42 * (span / 16);
        const a = { x: ra.x + ux * s, y: ra.y + uy * s };
        const b = { x: ra.x + ux * s + px * s, y: ra.y + uy * s + py * s };
        const c = { x: ra.x + px * s, y: ra.y + py * s };
        return (
          <polyline
            key={`ra${i}`}
            fill="none"
            stroke={ra.color ?? "var(--color-ink)"}
            strokeWidth={1.4}
            points={`${toX(a.x)},${toY(a.y)} ${toX(b.x)},${toY(b.y)} ${toX(c.x)},${toY(c.y)}`}
          />
        );
      })}

      {marks.map((m, i) => (
        <g key={`m${i}`}>
          <circle cx={toX(m.x)} cy={toY(m.y)} r={4.5} fill={STROKE[m.tone ?? "ok"]} />
          {m.pulse ? (
            <circle
              cx={toX(m.x)}
              cy={toY(m.y)}
              r={12}
              fill="none"
              stroke={STROKE[m.tone ?? "ok"]}
              strokeWidth={2}
              className="animate-pulse"
            />
          ) : null}
          {m.label ? (
            <text
              x={toX(m.x) + 8}
              y={toY(m.y) - 8}
              fontSize="13"
              fill="var(--color-ink)"
              fontFamily="var(--font-serif)"
            >
              {m.label}
            </text>
          ) : null}
        </g>
      ))}

      {notes.map((n, i) => (
        <text
          key={`n${i}`}
          x={toX(n.x)}
          y={toY(n.y)}
          fontSize={n.size ?? 13}
          fontWeight={n.size ? 600 : 400}
          fill={n.color ?? "var(--color-ink)"}
          fontFamily="var(--font-serif)"
        >
          {n.text}
        </text>
      ))}

      {handles.map((h) => (
        <g
          key={h.id}
          className={onHandle && !disabled ? "cursor-grab touch-none" : "opacity-80"}
          onPointerDown={(e) => beginDrag(e, h.id)}
        >
          <circle cx={toX(h.x)} cy={toY(h.y)} r={16} fill="transparent" />
          <circle
            cx={toX(h.x)}
            cy={toY(h.y)}
            r={7}
            fill={h.filled ? (h.color ?? STROKE[h.tone ?? "accent"]) : "var(--color-card)"}
            stroke={h.color ?? STROKE[h.tone ?? "accent"]}
            strokeWidth={2.5}
          />
          <text
            x={toX(h.x)}
            y={toY(h.y) - 14}
            textAnchor="middle"
            fontSize="14"
            fill="var(--color-ink)"
            fontFamily="var(--font-serif)"
          >
            {h.label}
          </text>
        </g>
      ))}

      {buttons.map((b) => {
        const w = 124;
        const h = 30;
        const x = toX(b.x) - w / 2;
        const y = toY(b.y) - h / 2;
        return (
          <g
            key={b.id}
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled || undefined}
            className={disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              if (!disabled) b.onClick();
            }}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                b.onClick();
              }
            }}
          >
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={15}
              fill="var(--color-card)"
              stroke={b.color ?? "var(--color-ink)"}
              strokeWidth={1.6}
            />
            <text
              x={x + w / 2}
              y={y + 20}
              textAnchor="middle"
              fontSize="13"
              fill={b.color ?? "var(--color-ink)"}
              fontFamily="var(--font-sans)"
            >
              {b.text}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
