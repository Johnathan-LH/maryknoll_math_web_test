import { useState } from "react";
import { Plane, type Segment, type Tone } from "@/components/course/plane";
import { ChoiceQuestion, Eq, NumericQuestion, Sup2, Var } from "@/components/course/bits";

const P = { x: 7, y: 8 };
const Q = { x: -13, y: 20 };
const R = { x: 1, y: -2 };
const O = { x: -6, y: 9 };
const H = { x: 6.5, y: 1.5 };

const HINTS: string[][] = [
  ["P 在第一象限，Q 在第二象限。兩點的 x 不同、y 也不同，連線不是水平，也不是鉛垂。"],
  [
    "垂直平分線上的每一點，到 P 和到 R 的距離都相等。通過 P、Q、R 的圓，圓心也必須在這條線上。",
    "直線 3x + 5y − 27 = 0 的法線方向是 (3, 5)，所以弦 PR 平行於 (3, 5)。可設 R = (7 + 3t, 8 + 5t)。",
    "P 和 R 的中點要落在這條直線上。代入後得到 t = −2，所以 R = (1, −2)。圖在下一階段會把 R 和圓畫出來。",
  ],
  [
    "圓心到 P、Q、R 的距離相等，所以圓心是兩條弦的垂直平分線的交點。PR 那條題目已經給了。",
    "PQ 的中點是 (−3, 14)。PQ 的斜率是 (20 − 8) / (−13 − 7) = −3/5，垂直平分線的斜率就是 5/3。",
    "過 (−3, 14)、斜率 5/3 的直線是 5x − 3y + 57 = 0。把它和 3x + 5y − 27 = 0 聯立。",
    "解得圓心 (−6, 9)。圓心到 P 的距離平方是 13² + (−1)² = 170。方程先不要急著寫成一般式，標準式就夠交卷。",
  ],
  [
    "過切點的半徑垂直於切線。若圓心是 O，則 ∠OPH 和 ∠ORH 都是直角。注意 OP、OR 不是 ΔHPR 的邊。",
    "從圓外一點引兩條切線，切線段一樣長，所以 HP = HR。ΔHPR 是等腰三角形，兩個底角相等。",
    "底角相等，直角就不可能在 P，也不可能在 R：不然兩個底角都是 90°。如果它是直角三角形，直角只能在 H。",
    "四邊形 OPHR 在 P、R 已經各有一個直角，內角和 360°，所以 ∠POR + ∠PHR = 180°。∠PHR 要是 90°，OP 就必須垂直 OR。OP = (13, −1)，OR = (7, −11)，點積是 102，不是 0。",
  ],
];

function extend(
  from: { x: number; y: number },
  to: { x: number; y: number },
  before: number,
  after: number,
): Segment {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return {
    x1: from.x - before * dx,
    y1: from.y - before * dy,
    x2: to.x + after * dx,
    y2: to.y + after * dy,
    tone: "ink",
  };
}

export function StationDse({
  grades,
  onGrade,
  disabled = false,
  initialAnswers = {},
  getDraft,
  onDraftChange,
}: {
  grades: Record<string, boolean>;
  onGrade: (id: string, ok: boolean, answerStr: string) => void;
  disabled?: boolean;
  initialAnswers?: Record<string, string>;
  getDraft?: (id: string) => string;
  onDraftChange?: (id: string, raw: string) => void;
}) {
  const [stage, setStage] = useState(1);
  const [hint, setHint] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const shown = Math.min(hint, HINTS[stage - 1].length);
  const seeFigure = showAnswer ? 4 : stage;
  const seeRadii = seeFigure === 4 && (hint > 0 || showAnswer);

  const marks = [
    { ...P, label: "P", tone: "accent" as Tone, pulse: seeFigure === 1 },
    { ...Q, label: "Q", tone: "ink" as Tone, pulse: seeFigure === 1 },
    ...(seeFigure >= 3 ? [{ ...R, label: "R", tone: "ok" as Tone }] : []),
    ...(seeFigure >= 4 ? [{ ...H, label: "H", tone: "accent" as Tone }] : []),
    ...(seeRadii ? [{ ...O, label: "O", tone: "ink" as Tone }] : []),
  ];

  const segments: Segment[] = [
    ...(seeFigure >= 2
      ? [{ x1: -22, y1: 18.6, x2: 10, y2: -0.6, tone: "ink" as Tone }]
      : []),
    ...(seeFigure >= 4
      ? [
          { x1: H.x, y1: H.y, x2: P.x, y2: P.y, tone: "ok" as Tone },
          { x1: H.x, y1: H.y, x2: R.x, y2: R.y, tone: "ok" as Tone },
          { x1: P.x, y1: P.y, x2: R.x, y2: R.y, tone: "ok" as Tone },
          { ...extend(H, P, 0.12, 0.18), dashed: true, tone: "muted" as Tone },
          { ...extend(H, R, 0.12, 0.18), dashed: true, tone: "muted" as Tone },
        ]
      : []),
    ...(seeRadii
      ? [
          { x1: O.x, y1: O.y, x2: P.x, y2: P.y, tone: "ink" as Tone, dashed: true },
          { x1: O.x, y1: O.y, x2: R.x, y2: R.y, tone: "ink" as Tone, dashed: true },
        ]
      : []),
  ];

  const prompts = [
    "階段一：先只看 P 和 Q。確認它們的位置，再按下一步。",
    "階段二：這條就是 PR 的垂直平分線 3x + 5y − 27 = 0。線上的點有什麼共同性質？試著由此找出 R，或說出圓心必須在哪裡。",
    "階段三：圓 C 經過 P、Q、R。求圓心和半徑平方，再寫方程。卡住就按「顯示提示」，一次只多看一步。",
    "階段四：綠色的是 ΔHPR，虛線是切線伸出切點的部分。先別算交點坐標。切線和半徑有什麼關係？這個三角形是不是直角三角形？",
  ];

  return (
    <section id="dse" className="py-8">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent">探究 6</p>
          <h2 className="font-serif text-3xl">2026年 DSE 第16題</h2>
          <p className="mt-2 max-w-2xl text-muted">
            題目先照卷面放著。圖分成四個階段出現，答案要按下去才會展開。
          </p>
        </div>
        {grades.dseA && grades.dseB ? (
          <span className="shrink-0 rounded-full bg-ok-soft px-3 py-1 text-sm text-ok">本站完成</span>
        ) : null}
      </div>

      <div className="rounded-2xl border border-line bg-card p-4 sm:p-6">
        <p className="text-sm text-muted">2026 Question 16</p>
        <p className="mt-2 text-pretty leading-relaxed">
          已知 <Var>P</Var>、<Var>Q</Var> 及 <Var>R</Var> 為直角坐標平面上的三點。<Var>P</Var> 及 <Var>Q</Var>{" "}
          的坐標分別為 (7, 8) 及 (−13, 20)。<Var>PR</Var> 的垂直平分線的方程為 3<Var>x</Var> + 5<Var>y</Var> − 27
          = 0。設 <Var>C</Var> 為通過 <Var>P</Var>、<Var>Q</Var> 及 <Var>R</Var> 的圓。
        </p>
        <p className="mt-3 flex items-baseline justify-between gap-4 text-pretty leading-relaxed">
          <span>
            (a) 求 <Var>C</Var> 的方程。
          </span>
          <span className="shrink-0 text-sm text-muted">(3 分)</span>
        </p>
        <p className="mt-2 flex items-baseline justify-between gap-4 text-pretty leading-relaxed">
          <span>
            (b) <Var>C</Var> 在 <Var>P</Var> 的切線與 <Var>C</Var> 在 <Var>R</Var> 的切線相交於點 <Var>H</Var>。Δ
            <Var>HPR</Var> 是否一直角三角形？試解釋你的答案。
          </span>
          <span className="shrink-0 text-sm text-muted">(3 分)</span>
        </p>
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4">
          <Plane
            view={{ xMin: -22, xMax: 10, yMin: -7, yMax: 25 }}
            gridStep={1}
            ariaLabel="2026 DSE 第16題的坐標圖，一格代表 1 單位，範圍集中在圓附近"
            circles={seeFigure >= 3 ? [{ h: O.x, k: O.y, r: Math.sqrt(170) }] : []}
            segments={segments}
            marks={marks}
            notes={seeFigure >= 2 ? [{ x: -15, y: 16, text: "3x+5y−27=0" }] : []}
            rightAngles={
              seeRadii
                ? [
                    { x: P.x, y: P.y, towardX: O.x, towardY: O.y },
                    { x: R.x, y: R.y, towardX: O.x, towardY: O.y },
                  ]
                : []
            }
          />
          <p className="mt-3 text-sm text-muted">階段 {seeFigure} / 4。格子一格是 1，畫面集中在圓附近。</p>
        </div>

        <div className="flex flex-col gap-4">
          <p className="text-pretty leading-relaxed">{prompts[seeFigure - 1]}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setStage((s) => Math.min(4, s + 1));
                setHint(0);
              }}
              disabled={disabled || stage >= 4}
              className="inline-flex h-11 items-center rounded-full bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-40"
            >
              下一步
            </button>
            <button
              type="button"
              onClick={() => setHint((n) => n + 1)}
              disabled={disabled || shown >= HINTS[stage - 1].length}
              className="inline-flex h-11 items-center rounded-full border border-line bg-card px-4 text-sm text-ink disabled:opacity-40"
            >
              顯示提示
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setShowAnswer(true);
                setHint((n) => (stage >= 4 ? n : 0));
                setStage(4);
              }}
              className="inline-flex h-11 items-center rounded-full border border-line bg-card px-4 text-sm text-ink disabled:opacity-40"
            >
              顯示答案
            </button>
          </div>
          {shown > 0 ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm text-pretty leading-relaxed text-ink">
              {HINTS[stage - 1].slice(0, shown).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">還沒有打開提示。先自己試一步。</p>
          )}
        </div>
      </div>

      {seeFigure >= 3 ? (
        <div className="mt-6">
          <NumericQuestion
            id="dseA"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.dseA)}
            initialAnswer={initialAnswers.dseA}
            initialDraft={getDraft?.("dseA")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                (a) 用標準式 (<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 /> ={" "}
                <Var>r</Var>
                <Sup2 /> 填三個數。
              </>
            }
            fields={[
              { key: "h", label: "圓心 x", answer: -6 },
              { key: "k", label: "圓心 y", answer: 9 },
              { key: "r2", label: "r²", answer: 170 },
            ]}
            hint="圓心是兩條垂直平分線的交點。r² 用圓心到 P 來算，不必開方。"
            explain="(x + 6)² + (y − 9)² = 170。一般式是 x² + y² + 12x − 18y − 53 = 0。"
          />
        </div>
      ) : null}

      {seeFigure >= 4 ? (
        <div className="mt-4">
          <ChoiceQuestion
            id="dseB"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.dseB)}
            initialAnswer={initialAnswers.dseB}
            initialDraft={getDraft?.("dseB")}
            onDraftChange={onDraftChange}
            prompt="(b) ΔHPR 是不是直角三角形？"
            options={[
              { id: "yes-h", label: "是，直角在 H" },
              { id: "yes-p", label: "是，直角在 P 或 R" },
              { id: "no", label: "不是" },
            ]}
            answer="no"
            hint="兩條切線一樣長，所以三角形等腰。等腰時，直角只可能夾在兩條腰中間。再檢查那個角是不是 90°。"
            explain="不是。HP = HR，但 ∠PHR 不是 90°。完整理由在「顯示答案」。"
          />
        </div>
      ) : null}

      {showAnswer ? (
        <article className="mt-6 rounded-2xl border border-line bg-card p-5 sm:p-8">
          <h3 className="font-serif text-2xl">標準答案</h3>
          <h4 className="mt-4 font-medium">(a) 圓 C 的方程</h4>
          <p className="mt-2 text-pretty leading-relaxed">
            垂直平分線 3<Var>x</Var> + 5<Var>y</Var> − 27 = 0 的法線是 (3, 5)，所以 <Var>PR</Var> 平行於 (3, 5)。設{" "}
            <Var>R</Var> = (7 + 3<Var>t</Var>, 8 + 5<Var>t</Var>)。中點
          </p>
          <Eq>
            ((14 + 3<Var>t</Var>) / 2, (16 + 5<Var>t</Var>) / 2)
          </Eq>
          <p className="text-pretty leading-relaxed">代入直線：</p>
          <Eq>
            3(7 + 3<Var>t</Var> / 2) + 5(8 + 5<Var>t</Var> / 2) − 27 = 0
          </Eq>
          <p className="text-pretty leading-relaxed">
            34 + 17<Var>t</Var> = 0，<Var>t</Var> = −2。故 <Var>R</Var> = (1, −2)。
          </p>
          <p className="mt-3 text-pretty leading-relaxed">
            <Var>PQ</Var> 的中點是 (−3, 14)，斜率 = (20 − 8) / (−13 − 7) = −3/5。垂直平分線斜率是 5/3，方程為 5
            <Var>x</Var> − 3<Var>y</Var> + 57 = 0。
          </p>
          <p className="mt-3 text-pretty leading-relaxed">與 3<Var>x</Var> + 5<Var>y</Var> = 27 聯立：</p>
          <Eq>
            9<Var>x</Var> + 15<Var>y</Var> = 81，25<Var>x</Var> − 15<Var>y</Var> = −285
          </Eq>
          <p className="text-pretty leading-relaxed">
            相加得 34<Var>x</Var> = −204，<Var>x</Var> = −6，再代入得 <Var>y</Var> = 9。圓心是 (−6, 9)。
          </p>
          <Eq>
            <Var>r</Var>
            <Sup2 /> = (7 + 6)<Sup2 /> + (8 − 9)<Sup2 /> = 169 + 1 = 170
          </Eq>
          <p className="text-pretty leading-relaxed">所以</p>
          <Eq>
            (<Var>x</Var> + 6)<Sup2 /> + (<Var>y</Var> − 9)<Sup2 /> = 170
          </Eq>
          <p className="text-pretty leading-relaxed">
            也就是 <Var>x</Var>
            <Sup2 /> + <Var>y</Var>
            <Sup2 /> + 12<Var>x</Var> − 18<Var>y</Var> − 53 = 0。
          </p>

          <h4 className="mt-6 font-medium">(b) ΔHPR 不是直角三角形</h4>
          <p className="mt-2 text-pretty leading-relaxed">
            由圓外一點 <Var>H</Var> 所作的兩條切線段相等，所以 <Var>HP</Var> = <Var>HR</Var>。Δ<Var>HPR</Var>{" "}
            是等腰三角形，∠<Var>HPR</Var> = ∠<Var>HRP</Var>。
          </p>
          <p className="mt-2 text-pretty leading-relaxed">
            因此直角不可能在 <Var>P</Var> 或 <Var>R</Var>：否則兩個底角都是 90°，內角和已經超過 180°。若它是直角三角形，直角只能是
            ∠<Var>PHR</Var>。
          </p>
          <p className="mt-2 text-pretty leading-relaxed">
            設圓心為 <Var>O</Var>(−6, 9)。半徑垂直切線，所以 ∠<Var>OPH</Var> = ∠<Var>ORH</Var> = 90°。四邊形{" "}
            <Var>OPHR</Var> 的內角和是 360°，故 ∠<Var>POR</Var> + ∠<Var>PHR</Var> = 180°。於是 ∠<Var>PHR</Var> = 90°
            當且僅當 <Var>OP</Var> 垂直 <Var>OR</Var>。
          </p>
          <Eq>
            <Var>OP</Var> = (13, −1)，<Var>OR</Var> = (7, −11)
          </Eq>
          <p className="text-pretty leading-relaxed">
            點積 = 13×7 + (−1)×(−11) = 102 ≠ 0，所以 <Var>OP</Var> 不垂直 <Var>OR</Var>，∠<Var>PHR</Var> ≠ 90°。
          </p>
          <p className="mt-2 text-pretty leading-relaxed">因此 Δ<Var>HPR</Var> 不是直角三角形。</p>
        </article>
      ) : null}
    </section>
  );
}
