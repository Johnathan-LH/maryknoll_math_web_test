import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleCheck, KeyRound } from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { Plane, snap, type Tone } from "@/components/course/plane";
import {
  ChoiceQuestion,
  NumericQuestion,
  SliderField,
  StandardEq,
  Sup2,
  Var,
  fmt,
  fmtSigned,
  hHits,
  relation,
  relationLabel,
  unordered,
  vHits,
} from "@/components/course/bits";
import { Solutions } from "@/components/course/solutions";
import { StationDse } from "@/components/course/dse";
import {
  ACTIVITY_ID,
  ACTIVITY_VERSION,
  CHECKPOINT_MAP,
  QUESTION_TO_INTERNAL,
  SECTIONS,
  SECTION_QUESTIONS,
  STATION_SECTION,
  isTeacherSolutionUnlocked,
  translateConnStatus,
  translateRejectReason,
  type ClassroomIdentity,
  type ClassroomStateEvent,
  type SectionId,
} from "@/classroom-bridge";

const IDS = {
  s1: [],
  s2: ["s2r1", "s2r2", "s2r3", "s2r4", "s2a", "s2b", "s2c", "s2d", "s2e", "s2f"],
  s3: ["s3a", "s3b", "s3c", "s3d", "s3e"],
  s4: ["s4center"],
  q: ["q2012"],
  dse: ["dseA", "dseB"],
  refs: [],
};

const ALL = Object.values(IDS).flat();

const PAGES = [
  { id: "lines", label: "水平線與鉛垂線" },
  { id: "standard", label: "標準式" },
  { id: "tangent", label: "相切" },
  { id: "general", label: "一般式與圓心公式" },
  { id: "quiz", label: "DSE 簡易短題目" },
  { id: "dse", label: "DSE 進階題目" },
  { id: "refs", label: "參考資料" },
] as const;

const PAGE_IDS = [IDS.s1, IDS.s2, IDS.s3, IDS.s4, IDS.q, IDS.dse, IDS.refs];

const SECTION_TO_PAGE: Record<SectionId, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  E: 5,
};

function readHashPage(): number | null {
  const h = (window.location.hash || "").replace(/^#/, "");
  if (h.startsWith("section-")) {
    const sec = h.slice(8) as SectionId;
    if (sec in SECTION_TO_PAGE) return SECTION_TO_PAGE[sec];
  }
  return null;
}

function SdkSectionGate({
  sectionId,
  sessionKey,
  children,
}: {
  sectionId: SectionId;
  sessionKey: number;
  children: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hostRef.current && window.Classroom) {
      window.Classroom.bindSection(sectionId, hostRef.current);
    }
  }, [sectionId]);

  return (
    <div id={`section-body-${sectionId}`} ref={hostRef}>
      <div>
        <div key={sessionKey}>{children}</div>
      </div>
    </div>
  );
}

function done(grades: Record<string, boolean>, ids: string[]) {
  return ids.length > 0 && ids.every((id) => grades[id]);
}

function lineTone(kind: "intersect" | "tangent" | "separate"): Tone {
  if (kind === "tangent") return "ok";
  if (kind === "intersect") return "accent";
  return "muted";
}

function radiusPoint(h: number, k: number, r: number, ang: number) {
  const live = r > 0.4 ? r : 1.6;
  return { x: h + live * Math.cos(ang), y: k + live * Math.sin(ang) };
}

export function Course() {
  const [grades, setGrades] = useState<Record<string, boolean>>({});
  const [initialAnswers, setInitialAnswers] = useState<Record<string, string>>({});
  const [sdkEvent, setSdkEvent] = useState<ClassroomStateEvent | null>(null);
  const [identity, setIdentity] = useState<ClassroomIdentity | null>(null);
  const [sessionKey, setSessionKey] = useState(0);

  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search || "");
    return (params.get("code") || "").trim();
  });
  const [className, setClassName] = useState("2A");
  const [studentNo, setStudentNo] = useState("");
  const [joinError, setJoinError] = useState("");
  const [canTakeover, setCanTakeover] = useState(false);
  const [remainingTakeovers, setRemainingTakeovers] = useState<number | null>(null);
  const [resumeCandidate, setResumeCandidate] = useState<{
    joinCode: string;
    studentIdentifier: string;
    className: string;
    studentNo: string;
  } | null>(null);
  const [joining, setJoining] = useState(false);
  const [finishMsg, setFinishMsg] = useState("");
  const [offlineSim, setOfflineSim] = useState(false);
  const [serverErrSim, setServerErrSim] = useState(false);

  const solved = ALL.filter((id) => grades[id]).length;
  const [page, setPage] = useState<number>(() => readHashPage() ?? 0);

  const [gate, setGate] = useState<"closed" | "confirm" | "password">("closed");
  const [unlocked, setUnlocked] = useState(false);
  const [pw, setPw] = useState("");
  const [pwBad, setPwBad] = useState(false);
  const solRef = useRef<HTMLElement>(null);

  const isDemoMode = !window.CLT_CONFIG?.mode || window.CLT_CONFIG.mode === "demo";

  function hydrateFromSdk() {
    const sdk = window.Classroom;
    if (!sdk) return;
    const snapProg = sdk.getProgress().progress || {};
    const nextGrades: Record<string, boolean> = {};
    const nextAnswers: Record<string, string> = {};
    for (const [qid, rec] of Object.entries(snapProg)) {
      const internalId = QUESTION_TO_INTERNAL[qid];
      if (!internalId) continue;
      if (rec.finalCorrect) {
        nextGrades[internalId] = true;
      }
      if (rec.answer) {
        nextAnswers[internalId] = rec.answer;
      }
    }
    setGrades(nextGrades);
    setInitialAnswers(nextAnswers);
    setIdentity(sdk.getIdentity());
    setSessionKey((k) => k + 1);
  }

  useEffect(() => {
    const sdk = window.Classroom;
    if (!sdk) return;

    const unsub = sdk.onStateChange((ev) => {
      setSdkEvent(ev);
      setIdentity(sdk.getIdentity());
    });

    sdk
      .init({
        activityId: ACTIVITY_ID,
        activityVersion: ACTIVITY_VERSION,
        sections: SECTIONS,
        controlPollInterval: 5000,
        answerSyncInterval: 10000,
      })
      .then((ev) => {
        setSdkEvent(ev);
        hydrateFromSdk();
        const urlCode = (new URLSearchParams(window.location.search || "").get("code") || "").trim();
        if (urlCode && !sdk.getIdentity() && typeof sdk.getSavedResumeCandidate === "function") {
          setResumeCandidate(sdk.getSavedResumeCandidate(urlCode));
        }
      });

    const onHash = () => {
      const next = readHashPage();
      if (next !== null) setPage(next);
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      unsub();
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  function canInteractSection(secId: SectionId | null): boolean {
    if (!identity || !sdkEvent) return false;
    if (!secId) return sdkEvent.canInteract;
    return Boolean(window.Classroom?.canInteract(secId));
  }

  const canInteractE = canInteractSection("E");
  const teacherUnlockedSolutions = isTeacherSolutionUnlocked(sdkEvent?.announcement || "");
  const solutionsUnlocked = unlocked || teacherUnlockedSolutions;

  useEffect(() => {
    if (!canInteractE && gate !== "closed") {
      setGate("closed");
    }
  }, [canInteractE, gate]);

  useEffect(() => {
    if (!identity || !sdkEvent) return;
    const secId = STATION_SECTION[page];
    if (secId && window.Classroom?.canInteract(secId)) {
      for (const qid of SECTION_QUESTIONS[secId]) {
        const internalId = QUESTION_TO_INTERNAL[qid];
        if (!internalId || !grades[internalId]) {
          window.Classroom.timer.start(qid);
        }
      }
    }
  }, [page, identity, sdkEvent, grades]);

  const onGrade = (internalId: string, ok: boolean, answerStr: string) => {
    const sdk = window.Classroom;
    const ref = CHECKPOINT_MAP[internalId];
    if (!sdk || !ref) return;
    if (!sdk.canInteract(ref.sectionId)) return;

    const prevProg = sdk.getProgress().progress[ref.questionId];
    const attempt = (prevProg?.attemptCount || 0) + 1;
    const durationMs = sdk.timer.stop(ref.questionId);
    if (!ok) {
      sdk.timer.start(ref.questionId);
    }

    sdk.recordAnswer({
      sectionId: ref.sectionId,
      questionId: ref.questionId,
      answer: answerStr,
      correct: ok,
      attempt,
      durationMs,
    });

    setInitialAnswers((prev) => ({ ...prev, [internalId]: answerStr }));
    if (ok) {
      setGrades((g) => (g[internalId] ? g : { ...g, [internalId]: true }));
    }
  };

  function getDraft(internalId: string): string {
    const qid = CHECKPOINT_MAP[internalId]?.questionId || internalId;
    return window.Classroom?.getDraft(qid) || "";
  }

  function onDraftChange(internalId: string, raw: string) {
    const qid = CHECKPOINT_MAP[internalId]?.questionId || internalId;
    window.Classroom?.saveDraft(qid, raw);
  }

  function submitJoin(codeVal: string, clsVal: string, noVal: string, forceTakeover = false) {
    const sdk = window.Classroom;
    if (!sdk) return;
    setJoinError("");
    setCanTakeover(false);
    setRemainingTakeovers(null);
    if (!noVal) {
      setJoinError("請先選擇學號（01–40）");
      return;
    }
    setJoining(true);
    sdk
      .joinSession({
        joinCode: codeVal.trim(),
        className: clsVal.trim(),
        studentNo: noVal,
        forceTakeover,
      })
      .then(() => {
        setFinishMsg("");
        setUnlocked(false);
        setGate("closed");
        setResumeCandidate(null);
        hydrateFromSdk();
        const hashPage = readHashPage();
        setPage(hashPage ?? 0);
      })
      .catch((err: Error & { canTakeover?: boolean; remainingTakeovers?: number }) => {
        setJoinError(err?.message || "加入課堂失敗");
        if (err?.canTakeover) {
          setCanTakeover(true);
          setRemainingTakeovers(typeof err.remainingTakeovers === "number" ? err.remainingTakeovers : null);
        }
      })
      .finally(() => {
        setJoining(false);
      });
  }

  function handleJoinSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    submitJoin(joinCode, className, studentNo, false);
  }

  function acceptPassword() {
    if (!canInteractE) return;
    if (pw.trim() === "1966") {
      setUnlocked(true);
      setGate("closed");
      setPwBad(false);
    } else {
      setPwBad(true);
    }
  }

  function go(next: number) {
    setPage(next);
    const secId = STATION_SECTION[next];
    if (secId) {
      window.location.hash = `section-${secId}`;
    } else if (window.location.hash) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    if (solutionsUnlocked) solRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [solutionsUnlocked]);

  const connInfo = translateConnStatus(sdkEvent?.connection);
  const syncBadgeToneClass =
    connInfo.tone === "ok"
      ? "bg-ok-soft text-ok"
      : connInfo.tone === "danger"
        ? "bg-soft text-accent"
        : connInfo.tone === "warn"
          ? "bg-amber-100 text-amber-900"
          : connInfo.tone === "primary"
            ? "bg-blue-100 text-blue-900"
            : "bg-paper text-muted";

  const rejectedItems = sdkEvent?.connection?.rejected || [];
  const rejectedReasons = Array.from(new Set(rejectedItems.map((r) => translateRejectReason(r.reason))));

  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-6 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3">
        <div>
          <p className="text-sm font-medium text-ink">圓方程探究 — 課堂互動連線</p>
          <p id="student-badge" className="text-xs text-muted">
            {identity ? `學生：${identity.studentIdentifier}（代碼 ${identity.joinCode}）` : "尚未加入課堂"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span id="sync-badge" className={`rounded-full px-3 py-1 ${syncBadgeToneClass}`}>
            {identity ? connInfo.text : "準備就緒"}
          </span>
          <span id="version-badge" className="rounded-full border border-line bg-paper px-3 py-1 text-muted">
            控制版本 v{sdkEvent?.stateVersion || 0}
          </span>
        </div>
      </div>

      <div
        id="demo-bar"
        data-demo-only="true"
        data-clt-overlay-exempt="true"
        hidden={!isDemoMode}
        className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line bg-card px-4 py-2.5 text-xs text-muted"
      >
        <strong className="text-ink">本機 Demo Mode</strong>
        <span>（僅同瀏覽器本機模擬，非跨裝置遠端控制）</span>
        <label className="inline-flex items-center gap-1.5 text-ink">
          <input
            id="toggle-offline"
            type="checkbox"
            checked={offlineSim}
            onChange={(ev) => {
              const checked = ev.target.checked;
              setOfflineSim(checked);
              window.Classroom?.setSimulatedFault({ offline: checked });
            }}
          />
          模擬網絡中斷
        </label>
        <label className="inline-flex items-center gap-1.5 text-ink">
          <input
            id="toggle-server-error"
            type="checkbox"
            checked={serverErrSim}
            onChange={(ev) => {
              const checked = ev.target.checked;
              setServerErrSim(checked);
              window.Classroom?.setSimulatedFault({ serverError: checked });
            }}
          />
          模擬伺服器錯誤
        </label>
      </div>

      <section id="join-card" hidden={Boolean(identity)} className="rounded-2xl border border-line bg-card p-6">
        <p className="text-sm font-medium tracking-wide text-accent">瑪利諾中學 電子學習組 X 數學科</p>
        <h2 className="mt-1 font-serif text-2xl text-ink">加入課堂 — 圓方程探究</h2>
        <p className="mt-1 text-sm text-muted">請輸入老師提供的 6 位數課堂代碼、班別及學號。</p>
        {resumeCandidate ? (
          <div
            id="resume-banner"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm text-blue-900"
          >
            <span>偵測到你剛才曾在此裝置使用「{resumeCandidate.studentIdentifier}」進入課堂。</span>
            <button
              id="resume-btn"
              type="button"
              onClick={() => {
                setJoinCode(resumeCandidate.joinCode);
                setClassName(resumeCandidate.className);
                setStudentNo(resumeCandidate.studentNo);
                submitJoin(resumeCandidate.joinCode, resumeCandidate.className, resumeCandidate.studentNo, false);
              }}
              className="rounded-full bg-blue-700 px-3 py-1 text-xs font-medium text-white"
            >
              繼續此身份
            </button>
          </div>
        ) : null}
        <form id="join-form" onSubmit={handleJoinSubmit} className="mt-4 grid max-w-md gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            六位數課堂代碼
            <input
              id="join-code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="例如 123456"
              required
              value={joinCode}
              onChange={(ev) => {
                setJoinCode(ev.target.value);
                setJoinError("");
                setCanTakeover(false);
              }}
              className="h-11 rounded-lg border border-line bg-paper px-3 font-serif text-base text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            班別
            <input
              id="class-name"
              type="text"
              maxLength={16}
              required
              value={className}
              onChange={(ev) => {
                setClassName(ev.target.value);
                setJoinError("");
                setCanTakeover(false);
              }}
              className="h-11 rounded-lg border border-line bg-paper px-3 font-serif text-base text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-ink">
            學號（01–40）
            <select
              id="student-no"
              required
              value={studentNo}
              onChange={(ev) => {
                setStudentNo(ev.target.value);
                setJoinError("");
                setCanTakeover(false);
              }}
              className="h-11 rounded-lg border border-line bg-paper px-3 font-serif text-base text-ink"
            >
              <option value="" disabled>
                請選擇學號
              </option>
              {Array.from({ length: 40 }, (_, i) => {
                const pad = i + 1 < 10 ? `0${i + 1}` : String(i + 1);
                return (
                  <option key={pad} value={pad}>
                    {pad}
                  </option>
                );
              })}
            </select>
          </label>
          <div id="join-error" hidden={!joinError} className="rounded-xl border border-accent bg-soft px-3 py-2 text-sm text-accent">
            {joinError}
          </div>
          <div id="takeover-box" hidden={!canTakeover} className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
            <p className="font-semibold">
              確認要接管「{className.trim().toUpperCase()}
              {studentNo}」嗎？原裝置將被自動登出。
              {remainingTakeovers !== null ? `（短時間內尚餘 ${remainingTakeovers} 次自助接管機會）` : ""}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                id="confirm-takeover-btn"
                type="button"
                disabled={joining}
                onClick={() => submitJoin(joinCode, className, studentNo, true)}
                className="inline-flex h-9 items-center rounded-full bg-amber-600 px-4 text-xs font-medium text-white disabled:opacity-50"
              >
                確認這是我的學號，立即接管
              </button>
              <button
                id="cancel-takeover-btn"
                type="button"
                onClick={() => {
                  setJoinError("");
                  setCanTakeover(false);
                }}
                className="inline-flex h-9 items-center rounded-full border border-line bg-card px-4 text-xs font-medium text-ink"
              >
                重新選擇學號
              </button>
            </div>
          </div>
          <button
            id="join-submit-btn"
            type="submit"
            disabled={joining}
            className="mt-1 inline-flex h-11 items-center justify-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent disabled:opacity-50"
          >
            {joining ? "加入中…" : "加入課堂"}
          </button>
        </form>
      </section>

      <div id="work-area" hidden={!identity}>
        <div
          id="announcement-box"
          hidden={!sdkEvent?.announcement}
          className="mb-3 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2.5 text-sm text-blue-900"
        >
          {sdkEvent?.announcement ? `老師公告：${sdkEvent.announcement}` : ""}
        </div>
        <div
          id="rejected-box"
          hidden={rejectedItems.length === 0}
          className="mb-3 rounded-xl border border-accent bg-soft px-4 py-2.5 text-sm text-accent"
        >
          {rejectedItems.length > 0
            ? `有 ${rejectedItems.length} 個答案未被伺服器接受（${rejectedReasons.join("、")}），請於開放後重新提交。`
            : ""}
        </div>
        <div
          id="auth-error-box"
          hidden={sdkEvent?.connection?.status !== "AUTH_ERROR"}
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-soft px-4 py-2.5 text-sm text-accent"
        >
          <span>此學號已在另一裝置登入或已被老師重設。若你選錯了學號，請返回加入頁面重新選擇。</span>
          <button
            id="rejoin-btn"
            type="button"
            onClick={() => window.Classroom?.leave({ skipServerRelease: true })}
            className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-on-accent"
          >
            返回加入頁面
          </button>
        </div>

        <header>
          <p className="text-sm font-medium tracking-wide text-accent">瑪利諾中學 電子學習組 X 數學科</p>
          <p className="mt-2 text-sm font-medium tracking-wide text-accent">中學數學探究</p>
          <h1 className="mt-2 font-serif text-4xl text-ink sm:text-5xl">圓方程</h1>
          <p className="mt-4 font-serif text-sm tabular-nums text-ink">
            檢查點 {solved} / {ALL.length}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
            <div className="h-full bg-accent" style={{ width: `${(solved / ALL.length) * 100}%` }} />
          </div>
        </header>

        <nav
          aria-label="探究站"
          className="sticky top-0 z-20 -mx-4 mt-6 flex gap-2 overflow-x-auto border-b border-line bg-paper/95 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6"
        >
          {PAGES.map((item, i) => {
            const current = page === i;
            const complete = done(grades, PAGE_IDS[i]);
            const secId = STATION_SECTION[i];
            const secOpen = secId ? sdkEvent?.sections?.[secId] === "OPEN" : null;
            return (
              <button
                key={item.id}
                type="button"
                data-section-id={secId || undefined}
                aria-current={current ? "page" : undefined}
                onClick={() => go(i)}
                className={
                  "sec-tab inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm " +
                  (current ? "active border-accent bg-soft text-ink" : "border-line bg-card text-ink")
                }
              >
                {i + 1}. {item.label}
                {secId ? (
                  <span
                    className={
                      "ml-2 rounded-full px-2 py-0.5 text-xs font-semibold " +
                      (secOpen ? "bg-ok-soft text-ok" : "bg-amber-100 text-amber-900")
                    }
                  >
                    {secOpen ? "開放" : "鎖定"}
                  </span>
                ) : null}
                {complete ? <span className="ml-2 text-ok">完成</span> : null}
              </button>
            );
          })}
        </nav>

        {page === 0 ? (
          <p className="mt-6 text-pretty text-muted">
            一次只看一站。圖可以拖、係數可以拉。檢查只告訴你對或不對；完整講解在第 6 站，需密碼或老師開放。
          </p>
        ) : null}

        <div className={page === 0 ? undefined : "hidden"}>
          <StationLines grades={grades} disabled={!canInteractSection(null)} />
        </div>
        <div className={page === 1 ? undefined : "hidden"}>
          <SdkSectionGate sectionId="A" sessionKey={sessionKey}>
            <StationStandard
              grades={grades}
              onGrade={onGrade}
              disabled={!canInteractSection("A")}
              initialAnswers={initialAnswers}
              getDraft={getDraft}
              onDraftChange={onDraftChange}
            />
          </SdkSectionGate>
        </div>
        <div className={page === 2 ? undefined : "hidden"}>
          <SdkSectionGate sectionId="B" sessionKey={sessionKey}>
            <StationTangent
              grades={grades}
              onGrade={onGrade}
              disabled={!canInteractSection("B")}
              initialAnswers={initialAnswers}
              getDraft={getDraft}
              onDraftChange={onDraftChange}
            />
          </SdkSectionGate>
        </div>
        <div className={page === 3 ? undefined : "hidden"}>
          <SdkSectionGate sectionId="C" sessionKey={sessionKey}>
            <StationGeneral
              grades={grades}
              onGrade={onGrade}
              disabled={!canInteractSection("C")}
              initialAnswers={initialAnswers}
            />
          </SdkSectionGate>
        </div>
        <div className={page === 4 ? undefined : "hidden"}>
          <SdkSectionGate sectionId="D" sessionKey={sessionKey}>
            <StationQuiz
              grades={grades}
              onGrade={onGrade}
              disabled={!canInteractSection("D")}
              initialAnswers={initialAnswers}
              getDraft={getDraft}
              onDraftChange={onDraftChange}
            />
          </SdkSectionGate>
        </div>
        <div className={page === 5 ? undefined : "hidden"}>
          <SdkSectionGate sectionId="E" sessionKey={sessionKey}>
            <StationDse
              grades={grades}
              onGrade={onGrade}
              disabled={!canInteractE}
              initialAnswers={initialAnswers}
              getDraft={getDraft}
              onDraftChange={onDraftChange}
            />
            <section className="border-t border-line py-10">
              <h2 className="font-serif text-3xl">完整解答</h2>
              <p className="mt-2 max-w-2xl text-muted">
                建議先把各站的空格做完。確定要對答案時再打開，或等待老師於課堂公告開放解答。
              </p>
              {!solutionsUnlocked ? (
                <button
                  type="button"
                  disabled={!canInteractE}
                  onClick={() => {
                    setPw("");
                    setPwBad(false);
                    setGate("confirm");
                  }}
                  className="mt-5 inline-flex h-11 items-center gap-2 rounded-full border border-line bg-card px-5 text-sm font-medium text-ink disabled:opacity-50"
                >
                  <KeyRound className="size-4" aria-hidden />
                  顯示完整解答
                </button>
              ) : (
                <article ref={solRef} id="solutions" className="mt-6 rounded-2xl border border-line bg-card p-5 sm:p-8">
                  {teacherUnlockedSolutions && !unlocked ? (
                    <p className="mb-4 rounded-xl bg-ok-soft px-3 py-2 text-sm text-ok">
                      老師已透過課堂公告開放完整解答。
                    </p>
                  ) : null}
                  <Solutions />
                </article>
              )}
            </section>
          </SdkSectionGate>
        </div>
        <div className={page === 6 ? undefined : "hidden"}>
          <StationRefs />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line pt-6">
          <button
            type="button"
            onClick={() => go(page - 1)}
            disabled={page === 0}
            className="inline-flex h-11 items-center rounded-full border border-line bg-card px-5 text-sm font-medium text-ink disabled:opacity-40"
          >
            上一站
          </button>
          <p className="font-serif text-sm tabular-nums text-muted">
            第 {page + 1} / {PAGES.length} 站
          </p>
          <button
            type="button"
            onClick={() => go(page + 1)}
            disabled={page === PAGES.length - 1}
            className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent disabled:opacity-40"
          >
            下一站
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              id="finish-btn"
              type="button"
              disabled={!sdkEvent?.canInteract}
              onClick={() => {
                window.Classroom?.finish().then((summary) => {
                  if (summary) {
                    setFinishMsg(`已提交進度：作答 ${summary.answered} 題，答對 ${summary.correct} 題。`);
                  }
                });
              }}
              className="inline-flex h-11 items-center rounded-full bg-ok px-5 text-sm font-medium text-white disabled:opacity-50"
            >
              完成並提交總結
            </button>
            <span id="finish-result" hidden={!finishMsg} className="text-sm font-semibold text-ok">
              {finishMsg}
            </span>
          </div>
          <button
            id="leave-btn"
            type="button"
            onClick={() => {
              setFinishMsg("");
              setUnlocked(false);
              setGate("closed");
              window.Classroom?.leave();
            }}
            className="inline-flex h-11 items-center rounded-full border border-line bg-paper px-4 text-sm font-medium text-ink"
          >
            離開並釋放學號／換學號
          </button>
        </div>
      </div>

      {gate !== "closed" ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            aria-label="關閉"
            className="absolute inset-0 bg-ink/40"
            onClick={() => setGate("closed")}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gate-title"
            className="relative z-10 w-full max-w-md rounded-2xl border border-line bg-card p-6"
          >
            {gate === "confirm" ? (
              <>
                <h2 id="gate-title" className="font-serif text-2xl text-balance">
                  再按一次，確定顯示完整解答？
                </h2>
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setGate("closed")}
                    className="inline-flex h-11 items-center rounded-full border border-line px-5 text-sm"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPw("");
                      setPwBad(false);
                      setGate("password");
                    }}
                    className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
                  >
                    確定
                  </button>
                </div>
              </>
            ) : (
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  acceptPassword();
                }}
              >
                <h2 id="gate-title" className="font-serif text-2xl">
                  請輸入密碼
                </h2>
                <p className="mt-1 text-xs text-muted">輸入教師密碼，或等待老師透過課堂公告「開放解答」。</p>
                <label className="mt-4 block text-sm text-muted" htmlFor="pw">
                  密碼
                </label>
                <input
                  id="pw"
                  type="password"
                  autoComplete="off"
                  value={pw}
                  onChange={(ev) => {
                    setPw(ev.target.value);
                    setPwBad(false);
                  }}
                  className="mt-1 h-11 w-full rounded-lg border border-line bg-paper px-3 font-serif text-lg"
                />
                {pwBad ? (
                  <p className="mt-2 text-sm text-accent" role="status">
                    密碼不正確
                  </p>
                ) : null}
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setGate("closed")}
                    className="inline-flex h-11 items-center rounded-full border border-line px-5 text-sm"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
                  >
                    確認
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Badge({ on }: { on: boolean }) {
  if (!on) return null;
  return <span className="shrink-0 rounded-full bg-ok-soft px-3 py-1 text-sm text-ok">本站完成</span>;
}

function StationShell({
  id,
  index,
  title,
  lead,
  complete,
  singleLine = false,
  children,
}: {
  id: string;
  index: string;
  title: string;
  lead: string;
  complete: boolean;
  singleLine?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="py-8">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className={singleLine ? "min-w-0" : undefined}>
          <p className="text-sm font-medium text-accent">探究 {index}</p>
          <h2 className="font-serif text-3xl">{title}</h2>
          <p className={"mt-2 text-muted " + (singleLine ? "whitespace-nowrap" : "max-w-2xl")}>{lead}</p>
        </div>
        <Badge on={complete} />
      </div>
      {children}
    </section>
  );
}

const LINE_SIZE = 660;
const LINE_PAD = 40;
const LINE_SPAN = 40;
const LINE_UNIT = (LINE_SIZE - LINE_PAD * 2) / LINE_SPAN;
const ORANGE = "#e07a2f";
const GREEN = "#1f8a4c";

function signedInt(n: number) {
  if (n === 0) return "0";
  return n < 0 ? `−${-n}` : String(n);
}

function coordText(x: number, y: number) {
  return `(${signedInt(x)}, ${signedInt(y)})`;
}

function buttonCenter(alongEnd: number, cross: number, axis: "h" | "v") {
  const halfW = 124 / 2 / LINE_UNIT;
  const halfH = 30 / 2 / LINE_UNIT;
  if (axis === "h") return { x: alongEnd - halfW - 0.35, y: cross };
  const room = alongEnd - halfW - 0.35;
  return { x: Math.min(room, Math.max(-room, cross)), y: alongEnd - halfH - 0.35 };
}

function StationLines({
  grades,
  disabled = false,
}: {
  grades: Record<string, boolean>;
  disabled?: boolean;
}) {
  const [k, setK] = useState(3);
  const [px, setPx] = useState(-4);
  const [h, setH] = useState(-6);
  const [py, setPy] = useState(8);
  const [showH, setShowH] = useState(false);
  const [showV, setShowV] = useState(false);
  const hButton = buttonCenter(20, k, "h");
  const vButton = buttonCenter(20, h, "v");

  return (
    <StationShell
      id="lines"
      index="1"
      title="水平線與鉛垂線"
      lead="先不要背方程。拖橙色虛線和綠色虛線，再沿線移動點，看坐標裡哪一個數字始終不變。線的末端可以核對方程。"
      singleLine
      complete={done(grades, IDS.s1)}
    >
      <div className="mx-auto w-full max-w-[692px]">
        <div className="rounded-2xl border border-line bg-card p-4">
          <Plane
            size={LINE_SIZE}
            disabled={disabled}
            view={{ xMin: -20, xMax: 20, yMin: -20, yMax: 20 }}
            gridStep={1}
            labelStep={5}
            ariaLabel="可拖動的水平線與鉛垂線，坐標由 −20 至 20"
            segments={[
              { x1: -20, y1: k, x2: 20, y2: k, color: ORANGE, dashed: true, dragId: "hy" },
              { x1: h, y1: -20, x2: h, y2: 20, color: GREEN, dashed: true, dragId: "vx" },
            ]}
            handles={[
              { id: "hy", x: -18, y: k, label: "上下", color: ORANGE },
              { id: "hp", x: px, y: k, label: coordText(px, k), color: ORANGE, filled: true },
              { id: "vx", x: h, y: -18, label: "左右", color: GREEN },
              { id: "vp", x: h, y: py, label: coordText(h, py), color: GREEN, filled: true },
            ]}
            notes={[
              ...(showH
                ? [{ x: -8, y: k > 15 ? k - 2.2 : k + 2.4, text: `y = ${signedInt(k)}`, color: ORANGE, size: 18 }]
                : []),
              ...(showV
                ? [
                    {
                      x: h > 12 ? h - 5.5 : h + 1.4,
                      y: -2,
                      text: `x = ${signedInt(h)}`,
                      color: GREEN,
                      size: 18,
                    },
                  ]
                : []),
            ]}
            buttons={[
              {
                id: "eq-h",
                x: hButton.x,
                y: hButton.y,
                text: showH ? "隱藏直線方程" : "顯示直線方程",
                color: ORANGE,
                onClick: () => setShowH((v) => !v),
              },
              {
                id: "eq-v",
                x: vButton.x,
                y: vButton.y,
                text: showV ? "隱藏直線方程" : "顯示直線方程",
                color: GREEN,
                onClick: () => setShowV((v) => !v),
              },
            ]}
            onHandle={(id, x, y) => {
              if (id === "hy") setK(snap(y, 1, -20, 20));
              else if (id === "hp") setPx(snap(x, 1, -20, 20));
              else if (id === "vx") setH(snap(x, 1, -20, 20));
              else if (id === "vp") setPy(snap(y, 1, -20, 20));
            }}
          />
          <p className="mt-3 text-center text-sm text-muted">
            一格是 1。橙色虛線只能上下，綠色虛線只能左右，而且只停在整數。
          </p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <p className="rounded-xl bg-card px-4 py-3 text-sm leading-relaxed">
            水平線上的點現在是 <span className="font-serif">{coordText(px, k)}</span>
            。沿線左右移動時，哪一個坐標沒有變？
          </p>
          <p className="rounded-xl bg-card px-4 py-3 text-sm leading-relaxed">
            鉛垂線上的點現在是 <span className="font-serif">{coordText(h, py)}</span>
            。沿線上下移動時，哪一個坐標沒有變？
          </p>
        </div>
      </div>
    </StationShell>
  );
}

function DistanceBoard() {
  const ax = 120;
  const ay = 188;
  const bx = 300;
  const by = 72;
  return (
    <div className="rounded-2xl border border-line bg-card p-4 sm:p-6">
      <h3 className="font-serif text-2xl">兩點之間的距離</h3>
      <div className="mt-4 grid items-center gap-6 lg:grid-cols-2">
        <div>
          <p className="text-pretty leading-relaxed">
            直角坐標平面上任何兩點 <Var>A</Var>(<Var>x</Var>
            <sub>1</sub>, <Var>y</Var>
            <sub>1</sub>) 與 <Var>B</Var>(<Var>x</Var>
            <sub>2</sub>, <Var>y</Var>
            <sub>2</sub>) 之間的距離 <Var>AB</Var> 可表示成：
          </p>
          <p
            className="mt-4 overflow-x-auto rounded-xl border border-[#b7d7a8] bg-[#eef8e8] px-4 py-4 text-center text-ink [&_.katex]:text-[1.35rem]"
            aria-label="AB 等於開方，(x2 減 x1) 的平方加 (y2 減 y1) 的平方"
            dangerouslySetInnerHTML={{
              __html: katex.renderToString("AB=\\sqrt{(x_{2}-x_{1})^{2}+(y_{2}-y_{1})^{2}}", {
                throwOnError: false,
              }),
            }}
          />
          <p className="mt-3 text-sm text-pretty text-muted">
            圖裡的直角三角形：水平邊是 <Var>x</Var>
            <sub>2</sub> − <Var>x</Var>
            <sub>1</sub>，鉛垂邊是 <Var>y</Var>
            <sub>2</sub> − <Var>y</Var>
            <sub>1</sub>。斜邊就是 <Var>AB</Var>。
          </p>
        </div>
        <svg viewBox="0 0 440 300" className="h-auto w-full" role="img" aria-label="兩點距離的直角三角形">
          <line x1="48" y1="248" x2="400" y2="248" stroke="var(--color-ink)" strokeWidth="1.6" />
          <line x1="48" y1="248" x2="48" y2="28" stroke="var(--color-ink)" strokeWidth="1.6" />
          <path d="M392 242 L406 248 L392 254 Z" fill="var(--color-ink)" />
          <path d="M42 42 L48 22 L54 42 Z" fill="var(--color-ink)" />
          <text x="412" y="252" fontSize="16" fontFamily="var(--font-serif)" fill="var(--color-ink)">
            x
          </text>
          <text x="56" y="20" fontSize="16" fontFamily="var(--font-serif)" fill="var(--color-ink)">
            y
          </text>
          <text x="28" y="266" fontSize="16" fontFamily="var(--font-serif)" fill="var(--color-ink)">
            O
          </text>
          <line
            x1={ax}
            y1={ay}
            x2={bx}
            y2={ay}
            stroke="var(--color-ink)"
            strokeWidth="1.4"
            strokeDasharray="5 4"
          />
          <line
            x1={bx}
            y1={ay}
            x2={bx}
            y2={by}
            stroke="var(--color-ink)"
            strokeWidth="1.4"
            strokeDasharray="5 4"
          />
          <path d={`M ${bx - 16} ${ay} L ${bx - 16} ${ay - 16} L ${bx} ${ay - 16}`} fill="none" stroke="var(--color-ink)" strokeWidth="1.4" />
          <line x1={ax} y1={ay} x2={bx} y2={by} stroke="var(--color-ink)" strokeWidth="2.2" />
          <path
            d={`M ${ax} ${ay + 16} Q ${ax} ${ay + 26} ${ax + 16} ${ay + 26} H ${ax + (bx - ax) / 2 - 12} Q ${(ax + bx) / 2} ${ay + 26} ${(ax + bx) / 2} ${ay + 36} Q ${(ax + bx) / 2} ${ay + 26} ${ax + (bx - ax) / 2 + 12} ${ay + 26} H ${bx - 16} Q ${bx} ${ay + 26} ${bx} ${ay + 16}`}
            fill="none"
            stroke="#e07a2f"
            strokeWidth="1.7"
          />
          <text
            x={(ax + bx) / 2}
            y={ay + 56}
            textAnchor="middle"
            fontSize="16"
            fontFamily="var(--font-serif)"
            fill="#e07a2f"
          >
            x₂ − x₁
          </text>
          <path
            d={`M ${bx + 16} ${ay} Q ${bx + 26} ${ay} ${bx + 26} ${ay - 16} V ${(ay + by) / 2 + 12} Q ${bx + 26} ${(ay + by) / 2} ${bx + 38} ${(ay + by) / 2} Q ${bx + 26} ${(ay + by) / 2} ${bx + 26} ${(ay + by) / 2 - 12} V ${by + 16} Q ${bx + 26} ${by} ${bx + 16} ${by}`}
            fill="none"
            stroke="#e07a2f"
            strokeWidth="1.7"
          />
          <text
            x={bx + 48}
            y={(ay + by) / 2 + 5}
            fontSize="16"
            fontFamily="var(--font-serif)"
            fill="#e07a2f"
          >
            y₂ − y₁
          </text>
          <g stroke="#2a6fdb" strokeWidth="2.4" strokeLinecap="round">
            <line x1={ax - 7} y1={ay - 7} x2={ax + 7} y2={ay + 7} />
            <line x1={ax - 7} y1={ay + 7} x2={ax + 7} y2={ay - 7} />
            <line x1={bx - 7} y1={by - 7} x2={bx + 7} y2={by + 7} />
            <line x1={bx - 7} y1={by + 7} x2={bx + 7} y2={by - 7} />
          </g>
          <text x={ax - 8} y={ay + 28} textAnchor="end" fontSize="16" fontFamily="var(--font-serif)" fill="#2a6fdb">
            A(x₁, y₁)
          </text>
          <text x={bx + 12} y={by - 10} fontSize="16" fontFamily="var(--font-serif)" fill="#2a6fdb">
            B(x₂, y₂)
          </text>
        </svg>
      </div>
    </div>
  );
}

function CircleTriangle({ showH, showV }: { showH: boolean; showV: boolean }) {
  const cx = 206;
  const cy = 178;
  const rad = 90;
  const ang = (40 * Math.PI) / 180;
  const px = cx + rad * Math.cos(ang);
  const py = cy - rad * Math.sin(ang);
  const mx = (cx + px) / 2;
  const my = (cy + py) / 2;
  return (
    <svg viewBox="0 0 460 340" className="h-auto w-full" role="img" aria-label="圓心 G、圓上點 P，以及直角三角形 GPQ">
      <line x1="52" y1="292" x2="430" y2="292" stroke="#2e9b45" strokeWidth="2" />
      <line x1="52" y1="292" x2="52" y2="22" stroke="#2e9b45" strokeWidth="2" />
      <path d="M422 286 L438 292 L422 298 Z" fill="#2e9b45" />
      <path d="M46 36 L52 16 L58 36 Z" fill="#2e9b45" />
      <text x="442" y="296" fontSize="18" fontFamily="var(--font-serif)" fill="#2e9b45">
        x
      </text>
      <text x="60" y="18" fontSize="18" fontFamily="var(--font-serif)" fill="#2e9b45">
        y
      </text>
      <text x="32" y="310" fontSize="18" fontFamily="var(--font-serif)" fill="#2e9b45">
        O
      </text>
      <circle cx={cx} cy={cy} r={rad} fill="none" stroke="var(--color-ink)" strokeWidth="2.2" />
      <line x1={cx} y1={cy} x2={px} y2={cy} stroke="var(--color-ink)" strokeWidth="1.6" />
      <line x1={px} y1={cy} x2={px} y2={py} stroke="var(--color-ink)" strokeWidth="1.6" />
      <path
        d={`M ${px - 14} ${cy} L ${px - 14} ${cy - 14} L ${px} ${cy - 14}`}
        fill="none"
        stroke="var(--color-ink)"
        strokeWidth="1.5"
      />
      <line
        x1={cx}
        y1={cy}
        x2={px}
        y2={py}
        stroke="var(--color-ink)"
        strokeWidth="1.8"
        strokeDasharray="6 5"
      />
      <g stroke="#2a6fdb" strokeWidth="2.4" strokeLinecap="round">
        <line x1={cx - 7} y1={cy - 7} x2={cx + 7} y2={cy + 7} />
        <line x1={cx - 7} y1={cy + 7} x2={cx + 7} y2={cy - 7} />
        <line x1={px - 7} y1={py - 7} x2={px + 7} y2={py + 7} />
        <line x1={px - 7} y1={py + 7} x2={px + 7} y2={py - 7} />
      </g>
      <text x={cx - 10} y={cy + 26} textAnchor="end" fontSize="16" fontFamily="var(--font-serif)" fill="#2a6fdb">
        G(h, k)
      </text>
      <text x={px + 12} y={py - 8} fontSize="16" fontFamily="var(--font-serif)" fill="#2a6fdb">
        P(x, y)
      </text>
      <text x={mx - 16} y={my - 8} fontSize="16" fontFamily="var(--font-serif)" fill="var(--color-ink)">
        r
      </text>
      <text x={px + 8} y={cy + 18} fontSize="15" fontFamily="var(--font-serif)" fill="var(--color-ink)">
        Q
      </text>
      {showH ? (
        <text
          x={(cx + px) / 2}
          y={cy + 22}
          textAnchor="middle"
          fontSize="15"
          fontFamily="var(--font-serif)"
          fill="#e07a2f"
        >
          x − h
        </text>
      ) : null}
      {showV ? (
        <text
          x={px + 10}
          y={(py + cy) / 2 + 4}
          textAnchor="start"
          fontSize="15"
          fontFamily="var(--font-serif)"
          fill="#e07a2f"
        >
          y − k
        </text>
      ) : null}
    </svg>
  );
}

function StationStandard({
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
  const [h, setH] = useState(2);
  const [k, setK] = useState(-1);
  const [r, setR] = useState(3);
  const [ang, setAng] = useState(0);
  const rp = radiusPoint(h, k, r, ang);

  return (
    <StationShell
      id="standard"
      index="2"
      title="圓的標準式"
      lead="先看兩點距離。再在圓上畫出直角三角形，用畢氏定理證明標準式。證明之後，才打開練習。"
      complete={done(grades, IDS.s2)}
    >
      <DistanceBoard />
      <div className="mt-6 lg:relative lg:left-1/2 lg:w-[min(90rem,calc(100vw-4rem))] lg:-translate-x-1/2">
        <h3 className="font-serif text-2xl">證明標準式</h3>
        <p className="mt-1 text-sm text-muted">
          圓心 <Var>G</Var>(<Var>h</Var>, <Var>k</Var>)，圓上點 <Var>P</Var>(<Var>x</Var>, <Var>y</Var>)，垂足{" "}
          <Var>Q</Var>。
        </p>
        <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.2fr)]">
          <div className="rounded-2xl border border-line bg-card p-2">
            <CircleTriangle showH={grades.s2r2} showV={grades.s2r3} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
        <ChoiceQuestion
          compact
          inlineOptions
          id="s2r1"
          onGrade={onGrade}
          disabled={disabled}
          initialSolved={Boolean(grades.s2r1)}
          initialAnswer={initialAnswers.s2r1}
          initialDraft={getDraft?.("s2r1")}
          onDraftChange={onDraftChange}
          prompt={
            <>
              1. 虛線 <Var>GP</Var> 是？
            </>
          }
          options={[
            { id: "d", label: "直徑" },
            { id: "r", label: <>半徑 <Var>r</Var></> },
            { id: "c", label: "弦" },
          ]}
          answer="r"
          hint="由圓心連到圓上，圖上標了 r。"
          explain="GP 是斜邊，長度是 r。"
        />
        <ChoiceQuestion
            compact
            inlineOptions
            id="s2r2"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s2r2)}
            initialAnswer={initialAnswers.s2r2}
            initialDraft={getDraft?.("s2r2")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                2. 水平邊 <Var>GQ</Var> 的長是？
              </>
            }
            options={[
              { id: "xh", label: <><Var>x</Var> − <Var>h</Var></> },
              { id: "sum", label: <><Var>x</Var> + <Var>h</Var></> },
              { id: "yk", label: <><Var>y</Var> − <Var>k</Var></> },
            ]}
            answer="xh"
            hint="G 與 Q 的 y 都是 k，只比較 x。"
            explain="圖上標出 x − h。"
          />
        <ChoiceQuestion
            compact
            inlineOptions
            id="s2r3"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s2r3)}
            initialAnswer={initialAnswers.s2r3}
            initialDraft={getDraft?.("s2r3")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                3. 鉛垂邊 <Var>QP</Var> 的長是？
              </>
            }
            options={[
              { id: "yk", label: <><Var>y</Var> − <Var>k</Var></> },
              { id: "sum", label: <><Var>y</Var> + <Var>k</Var></> },
              { id: "xh", label: <><Var>x</Var> − <Var>h</Var></> },
            ]}
            answer="yk"
            hint="Q 與 P 的 x 都是 x，只比較 y。"
            explain="圖上標出 y − k。"
          />
        <ChoiceQuestion
            compact
            id="s2r4"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s2r4)}
            initialAnswer={initialAnswers.s2r4}
            initialDraft={getDraft?.("s2r4")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                4. 畢氏定理：<Var>GQ</Var>
                <Sup2 /> + <Var>QP</Var>
                <Sup2 /> = <Var>GP</Var>
                <Sup2 />。標準式是？
              </>
            }
            options={[
              {
                id: "std",
                label: (
                  <>
                    (<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 /> = <Var>r</Var>
                    <Sup2 />
                  </>
                ),
              },
              {
                id: "nor",
                label: (
                  <>
                    (<Var>x</Var> − <Var>h</Var>)<Sup2 /> + (<Var>y</Var> − <Var>k</Var>)<Sup2 /> = <Var>r</Var>
                  </>
                ),
              },
              {
                id: "diff",
                label: (
                  <>
                    (<Var>x</Var> − <Var>h</Var>)<Sup2 /> − (<Var>y</Var> − <Var>k</Var>)<Sup2 /> = <Var>r</Var>
                    <Sup2 />
                  </>
                ),
              },
            ]}
            answer="std"
            hint="斜邊是 r，平方後右邊是 r²。"
            explain="圓心 (h, k)，右邊是半徑的平方。"
          />
        {grades.s2r4 ? (
          <p className="rounded-xl bg-ok-soft px-3 py-2 text-sm text-ok sm:col-span-2">四步都對了。練習已打開。</p>
        ) : null}
          </div>
        </div>
      </div>
      {grades.s2r4 ? (
        <div className="mt-6 lg:relative lg:left-1/2 lg:w-[min(90rem,calc(100vw-4rem))] lg:-translate-x-1/2">
          <h3 className="font-serif text-2xl">練習</h3>
          <p className="mt-1 text-sm text-muted">
            (a) 至 (c) 已給圓心和半徑，按標準式填入核對。(d) 至 (f) 由方程讀出圓心和半徑。答對才出現下一題。
          </p>
          <div className="mt-3 grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(16rem,0.72fr)]">
            <div className="rounded-2xl border border-line bg-card p-4">
              <StandardEq h={h} k={k} r={r} />
              <p className="mb-3 text-center font-serif text-lg">
                ({fmtSigned(h)}, {fmtSigned(k)})，r = {fmt(r)}
              </p>
              <Plane
                disabled={disabled}
                ariaLabel="可拖動圓心與半徑的圓，坐標由 −20 至 20"
                range={20}
                gridStep={1}
                labelStep={5}
                circles={[{ h, k, r }]}
                segments={[{ x1: h, y1: k, x2: rp.x, y2: rp.y, tone: "ink", dashed: true }]}
                handles={[
                  { id: "r", x: rp.x, y: rp.y, label: fmt(r), tone: "ink" },
                  { id: "c", x: h, y: k, label: `(${fmtSigned(h)}, ${fmtSigned(k)})`, tone: "accent" },
                ]}
                onHandle={(id, x, y) => {
                  if (id === "c") {
                    setH(snap(x, 1, -20, 20));
                    setK(snap(y, 1, -20, 20));
                  } else {
                    const dist = Math.hypot(x - h, y - k);
                    setR(snap(dist, 1, 1, 20));
                    if (dist > 0.2) setAng(Math.atan2(y - k, x - h));
                  }
                }}
              />
              <div className="mt-4 flex flex-col gap-2">
                <SliderField label="r" value={r} min={1} max={20} step={1} onChange={setR} disabled={disabled} />
              </div>
              <p className="text-sm text-muted">只停在整數。坐標由 −20 到 20，一格是 1。</p>
            </div>
            <div className="flex flex-col gap-3">
              <NumericQuestion
                id="s2a"
                onGrade={onGrade}
                disabled={disabled}
                initialSolved={Boolean(grades.s2a)}
                initialAnswer={initialAnswers.s2a}
                initialDraft={getDraft?.("s2a")}
                onDraftChange={onDraftChange}
                submitLabel="核對答案"
                markFields
                prompt="(a) 圓心 = (0, 0)，半徑 = 3。"
                fields={[
                  { key: "h", label: "x 減去的數", answer: 0 },
                  { key: "k", label: "y 減去的數", answer: 0 },
                  { key: "r", label: "半徑", answer: 3 },
                ]}
                hint="標準式括號裡填圓心，等號右邊的空格填半徑本身。"
                explain="(x − 0)² + (y − 0)² = 3²，也就是 x² + y² = 9。"
                inlineEquation
              />
              {grades.s2a ? (
                <NumericQuestion
                  id="s2b"
                  onGrade={onGrade}
                  disabled={disabled}
                  initialSolved={Boolean(grades.s2b)}
                  initialAnswer={initialAnswers.s2b}
                  initialDraft={getDraft?.("s2b")}
                  onDraftChange={onDraftChange}
                  submitLabel="核對答案"
                  markFields
                  prompt="(b) 圓心 = (1, 7)，半徑 = 6。"
                  fields={[
                    { key: "h", label: "x 減去的數", answer: 1 },
                    { key: "k", label: "y 減去的數", answer: 7 },
                    { key: "r", label: "半徑", answer: 6 },
                  ]}
                  hint="括號裡填 1 和 7，等號右邊填 6。"
                  explain="(x − 1)² + (y − 7)² = 6² = 36。"
                  inlineEquation
                />
              ) : null}
              {grades.s2b ? (
                <NumericQuestion
                  id="s2c"
                  onGrade={onGrade}
                  disabled={disabled}
                  initialSolved={Boolean(grades.s2c)}
                  initialAnswer={initialAnswers.s2c}
                  initialDraft={getDraft?.("s2c")}
                  onDraftChange={onDraftChange}
                  submitLabel="核對答案"
                  markFields
                  prompt="(c) 圓心 = (−2, 5)，半徑 = 10。"
                  fields={[
                    { key: "h", label: "x 減去的數", answer: -2 },
                    { key: "k", label: "y 減去的數", answer: 5 },
                    { key: "r", label: "半徑", answer: 10 },
                  ]}
                  hint="x 減去的數是 −2，記得打減號。等號右邊填 10。"
                  explain="(x − (−2))² + (y − 5)² = 10²，也就是 (x + 2)² + (y − 5)² = 100。"
                  inlineEquation
                />
              ) : null}
              {grades.s2c ? (
                <NumericQuestion
                  id="s2d"
                  onGrade={onGrade}
                  disabled={disabled}
                  initialSolved={Boolean(grades.s2d)}
                  initialAnswer={initialAnswers.s2d}
                  initialDraft={getDraft?.("s2d")}
                  onDraftChange={onDraftChange}
                  submitLabel="核對答案"
                  markFields
                  prompt={
                    <>
                      (d) (<Var>x</Var> − 4)<Sup2 /> + (<Var>y</Var> − 8)<Sup2 /> = 144
                    </>
                  }
                  fields={[
                    { key: "h", label: "圓心 x", answer: 4 },
                    { key: "k", label: "圓心 y", answer: 8 },
                    { key: "r", label: "半徑", answer: 12 },
                  ]}
                  hint="144 的平方根是 12，不是 144。"
                  explain="圓心 (4, 8)，半徑 12。"
                  centerPair
                />
              ) : null}
              {grades.s2d ? (
                <NumericQuestion
                  id="s2e"
                  onGrade={onGrade}
                  disabled={disabled}
                  initialSolved={Boolean(grades.s2e)}
                  initialAnswer={initialAnswers.s2e}
                  initialDraft={getDraft?.("s2e")}
                  onDraftChange={onDraftChange}
                  submitLabel="核對答案"
                  markFields
                  prompt={
                    <>
                      (e) <Var>x</Var>
                      <Sup2 /> + (<Var>y</Var> + 6)<Sup2 /> = 9
                    </>
                  }
                  fields={[
                    { key: "h", label: "圓心 x", answer: 0 },
                    { key: "k", label: "圓心 y", answer: -6 },
                    { key: "r", label: "半徑", answer: 3 },
                  ]}
                  hint="沒有 (x − h)，圓心的 x 是 0。y + 6 是 y − (−6)。"
                  explain="圓心 (0, −6)，半徑 3。"
                  centerPair
                />
              ) : null}
              {grades.s2e ? (
                <NumericQuestion
                  id="s2f"
                  onGrade={onGrade}
                  disabled={disabled}
                  initialSolved={Boolean(grades.s2f)}
                  initialAnswer={initialAnswers.s2f}
                  initialDraft={getDraft?.("s2f")}
                  onDraftChange={onDraftChange}
                  submitLabel="核對答案"
                  markFields
                  prompt={
                    <>
                      (f) 4(<Var>x</Var> − 2)<Sup2 /> + 4(<Var>y</Var> + 5)<Sup2 /> = 64
                    </>
                  }
                  fields={[
                    { key: "h", label: "圓心 x", answer: 2 },
                    { key: "k", label: "圓心 y", answer: -5 },
                    { key: "r", label: "半徑", answer: 4 },
                  ]}
                  hint="先把整式除以 4，右邊變成 16。半徑是 4。"
                  explain="圓心 (2, −5)，半徑 4。"
                  centerPair
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-6 rounded-2xl border border-line bg-card p-4 text-sm text-muted">
          四步都答對之後，這裡才打開練習。
        </p>
      )}
    </StationShell>
  );
}

function StationTangent({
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
  const [h, setH] = useState(1);
  const [k, setK] = useState(-2);
  const [r, setR] = useState(3);
  const [ang, setAng] = useState(0);
  const [b, setB] = useState(1);
  const [a, setA] = useState(4);
  const rp = radiusPoint(h, k, r, ang);
  const hKind = relation(Math.abs(b - k), r);
  const vKind = relation(Math.abs(a - h), r);
  const hits = [...hHits(h, k, r, b), ...vHits(h, k, r, a)];
  const segments = [
    { x1: h, y1: k, x2: rp.x, y2: rp.y, tone: "ink" as Tone, dashed: true },
    ...(hKind === "tangent" ? [{ x1: h, y1: k, x2: h, y2: b, tone: "ok" as Tone }] : []),
    ...(vKind === "tangent" ? [{ x1: h, y1: k, x2: a, y2: k, tone: "ink" as Tone }] : []),
  ];
  const angles = [
    ...(hKind === "tangent" ? [{ x: h, y: b, towardX: h, towardY: k }] : []),
    ...(vKind === "tangent" ? [{ x: a, y: k, towardX: h, towardY: k }] : []),
  ];

  return (
    <StationShell
      id="tangent"
      index="3"
      title="與水平線、鉛垂線相切"
      lead="拖動圓心、圓周上的半徑點，或拖兩條直線，看交點從兩個變成一個、再變成沒有的瞬間。計算題仍用一開始的圓 (x − 1)² + (y + 2)² = 9。"
      singleLine
      complete={done(grades, IDS.s3)}
    >
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4">
          <Plane
            disabled={disabled}
            ariaLabel="可拖動圓心、半徑、水平線與鉛垂線"
            circles={[{ h, k, r }]}
            hLines={[{ at: b, tone: lineTone(hKind), label: `y = ${fmtSigned(b)}` }]}
            vLines={[{ at: a, tone: lineTone(vKind), label: `x = ${fmtSigned(a)}` }]}
            handles={[
              { id: "r", x: rp.x, y: rp.y, label: "半徑", tone: "ink" },
              { id: "c", x: h, y: k, label: "圓心", tone: "accent" },
              { id: "h", x: 6.2, y: b, label: "水平", tone: lineTone(hKind) },
              { id: "v", x: a, y: 6.2, label: "鉛垂", tone: lineTone(vKind) },
            ]}
            marks={hits.map((pt) => ({ x: pt.x, y: pt.y, tone: "ok" as Tone }))}
            segments={segments}
            rightAngles={angles}
            onHandle={(id, x, y) => {
              if (id === "c") {
                setH(snap(x, 0.5, -6, 6));
                setK(snap(y, 0.5, -6, 6));
              } else if (id === "r") {
                const dist = Math.hypot(x - h, y - k);
                setR(snap(dist, 0.5, 1, 6));
                if (dist > 0.2) setAng(Math.atan2(y - k, x - h));
              } else if (id === "h") setB(snap(y, 1, -7, 7));
              else setA(snap(x, 1, -7, 7));
            }}
          />
          <div className="mt-4 flex flex-col gap-2">
            <SliderField label="水平線 y = b" value={b} min={-7} max={7} step={1} onChange={setB} disabled={disabled} />
            <SliderField label="鉛垂線 x = a" value={a} min={-7} max={7} step={1} onChange={setA} disabled={disabled} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
            <p className="rounded-xl bg-paper px-3 py-2">
              水平線：<span className="font-medium text-ink">{relationLabel(hKind)}</span>
              <span className="mt-1 block text-muted">
                |b − k| = {fmt(Math.abs(b - k))}，r = {r}
              </span>
            </p>
            <p className="rounded-xl bg-paper px-3 py-2">
              鉛垂線：<span className="font-medium text-ink">{relationLabel(vKind)}</span>
              <span className="mt-1 block text-muted">
                |a − h| = {fmt(Math.abs(a - h))}，r = {r}
              </span>
            </p>
          </div>
          <p className="mt-3 text-sm text-muted">
            相切時會畫出半徑，並標一個直角。水平切線的半徑是鉛垂的；鉛垂切線的半徑是水平的。
          </p>
        </div>
        <div className="flex flex-col gap-4">
          <ChoiceQuestion
            id="s3a"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s3a)}
            initialAnswer={initialAnswers.s3a}
            initialDraft={getDraft?.("s3a")}
            onDraftChange={onDraftChange}
            prompt="把直線調到剛好相切。這時圓心到直線的距離與半徑的關係是？"
            options={[
              { id: "lt", label: "距離小於半徑" },
              { id: "eq", label: "距離等於半徑" },
              { id: "gt", label: "距離大於半徑" },
            ]}
            answer="eq"
            hint="看圖旁邊的 |b − k| 與 r。相切時交點只剩一個，兩個數會變成一樣。"
            explain="小於則相交兩點，大於則相離。等於才是相切。"
          />
          <ChoiceQuestion
            id="s3b"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s3b)}
            initialAnswer={initialAnswers.s3b}
            initialDraft={getDraft?.("s3b")}
            onDraftChange={onDraftChange}
            prompt="水平切線的切點，它的 x 坐標等於圓心的哪一個數？"
            options={[
              { id: "h", label: "圓心的 x，也就是 h" },
              { id: "k", label: "圓心的 y，也就是 k" },
              { id: "r", label: "半徑 r" },
            ]}
            answer="h"
            hint="相切時畫出來的半徑是鉛垂的。鉛垂線上的點，x 不變。"
            explain="切點是 (h, k + r) 或 (h, k − r)。"
          />
          <ChoiceQuestion
            id="s3c"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s3c)}
            initialAnswer={initialAnswers.s3c}
            initialDraft={getDraft?.("s3c")}
            onDraftChange={onDraftChange}
            prompt="鉛垂切線的切點，它的 y 坐標等於？"
            options={[
              { id: "h", label: "h" },
              { id: "k", label: "k" },
              { id: "r", label: "r" },
            ]}
            answer="k"
            hint="這次半徑是水平的，所以跟圓心比起來，變的是 x，不變的是 y。"
            explain="切點是 (h + r, k) 或 (h − r, k)。"
          />
          <NumericQuestion
            id="s3d"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s3d)}
            initialAnswer={initialAnswers.s3d}
            initialDraft={getDraft?.("s3d")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                仍是這個圓：(<Var>x</Var> − 1)<Sup2 /> + (<Var>y</Var> + 2)<Sup2 /> = 9。兩條水平切線的{" "}
                <Var>y</Var> 是？（順序不拘）
              </>
            }
            fields={[
              { key: "y1", label: "一條的 y" },
              { key: "y2", label: "另一條的 y" },
            ]}
            validate={(vals) => unordered(vals.y1 ?? "", vals.y2 ?? "", [1, -5])}
            hint="先讀圓心 (1, −2) 與半徑 3。水平切線是 y = k + r 與 y = k − r。"
            explain="y = 1 與 y = −5。切點分別是 (1, 1)、(1, −5)。"
          />
          <NumericQuestion
            id="s3e"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.s3e)}
            initialAnswer={initialAnswers.s3e}
            initialDraft={getDraft?.("s3e")}
            onDraftChange={onDraftChange}
            prompt={
              <>
                鉛垂線 <Var>x</Var> = 4 與這個圓相切。切點坐標是？
              </>
            }
            fields={[
              { key: "x", label: "切點 x", answer: 4 },
              { key: "y", label: "切點 y", answer: -2 },
            ]}
            hint="鉛垂切線的切點與圓心有相同的 y。圓心的 y 是 −2，不是 +2。"
            explain="|4 − 1| = 3 = r，切點 (4, −2)。"
          />
        </div>
      </div>
    </StationShell>
  );
}

const HUE_X = "#1d4ed8";
const HUE_Y = "#c62828";

function Frac({ num, den }: { num: ReactNode; den: ReactNode }) {
  return (
    <span className="mx-0.5 inline-grid justify-items-center align-middle leading-none">
      <span className="px-1">{num}</span>
      <span className="h-px w-full bg-current" aria-hidden />
      <span className="px-1">{den}</span>
    </span>
  );
}

function HueNum({ n, color }: { n: number; color: string }) {
  return (
    <span className="font-semibold" style={{ color }}>
      {n < 0 ? `(−${fmt(-n)})` : fmt(n)}
    </span>
  );
}

function ColoredTerm({ c, color, v }: { c: number; color: string; v: string }) {
  if (c === 0) return null;
  const mag = Math.abs(c);
  return (
    <span className="font-semibold" style={{ color }}>
      {c > 0 ? " + " : " − "}
      {Math.abs(mag - 1) > 1e-9 ? fmt(mag) : null}
      <Var>{v}</Var>
    </span>
  );
}

function ExpandedSquare({ letter, c, color }: { letter: string; c: number; color: string }) {
  return (
    <>
      <Var>{letter}</Var>
      <Sup2 /> − 2·<HueNum n={c} color={color} />·<Var>{letter}</Var> + <HueNum n={c} color={color} />
      <Sup2 />
    </>
  );
}

function ExpandPanel({ h, k, r, disabled = false }: { h: number; k: number; r: number; disabled?: boolean }) {
  const [step, setStep] = useState(0);
  const [miss, setMiss] = useState<string | null>(null);
  const xKind = h < 0 ? "plus" : "minus";
  const yKind = k < 0 ? "plus" : "minus";
  const stage = step;

  function choose(kind: "plus" | "minus") {
    if (disabled) return;
    const onX = stage < 1;
    const need = onX ? xKind : yKind;
    const value = onX ? h : k;
    if (kind !== need) {
      const letter = onX ? "x" : "y";
      setMiss(
        value > 0
          ? `括號是 ${letter} 減去正數，要用 (a − b)²。`
          : value < 0
            ? `圓心的 ${letter} 是負數，減去負數等於加上正數，要用 (a + b)²。`
            : `括號是 ${letter} 減去 0，要用 (a − b)²。`,
      );
      return;
    }
    setMiss(null);
    setStep(onX ? 1 : 2);
  }

  const d = -2 * h;
  const e = -2 * k;
  const f = h * h + k * k - r * r;

  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className="text-sm text-muted">標準式。藍色是圓心的 x，紅色是圓心的 y。</p>
      <div className="mt-2 rounded-xl border border-line bg-paper px-3 py-3 text-center font-serif text-lg leading-relaxed">
        (<Var>x</Var> − <HueNum n={h} color={HUE_X} />)<Sup2 /> + (<Var>y</Var> − <HueNum n={k} color={HUE_Y} />)
        <Sup2 /> = {fmt(r * r)}
      </div>

      {stage >= 1 ? (
        <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3 text-center font-serif text-lg leading-relaxed">
          <ExpandedSquare letter="x" c={h} color={HUE_X} /> + (<Var>y</Var> − <HueNum n={k} color={HUE_Y} />)
          <Sup2 /> = {fmt(r * r)}
        </div>
      ) : null}
      {stage >= 2 ? (
        <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3 text-center font-serif text-lg leading-relaxed">
          <ExpandedSquare letter="x" c={h} color={HUE_X} /> + <ExpandedSquare letter="y" c={k} color={HUE_Y} /> ={" "}
          {fmt(r * r)}
        </div>
      ) : null}
      {stage >= 3 ? (
        <>
          <div className="mt-3 rounded-xl border border-line bg-paper px-3 py-3 text-center font-serif text-lg leading-relaxed">
            <Var>x</Var>
            <Sup2 /> + <Var>y</Var>
            <Sup2 />
            <ColoredTerm c={d} color={HUE_X} v="x" />
            <ColoredTerm c={e} color={HUE_Y} v="y" />
            {f === 0 ? null : f > 0 ? ` + ${fmt(f)}` : ` − ${fmt(-f)}`} = 0
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl bg-paper px-3 py-2" style={{ boxShadow: `inset 4px 0 0 ${HUE_X}` }}>
              <p className="text-sm text-muted">D（x 的係數）</p>
              <p className="font-serif text-3xl font-semibold" style={{ color: HUE_X }}>
                {fmtSigned(d)}
              </p>
              <p className="text-sm" style={{ color: HUE_X }}>
                −2 × {h < 0 ? `(−${fmt(-h)})` : fmt(h)}
              </p>
            </div>
            <div className="rounded-xl bg-paper px-3 py-2" style={{ boxShadow: `inset 4px 0 0 ${HUE_Y}` }}>
              <p className="text-sm text-muted">E（y 的係數）</p>
              <p className="font-serif text-3xl font-semibold" style={{ color: HUE_Y }}>
                {fmtSigned(e)}
              </p>
              <p className="text-sm" style={{ color: HUE_Y }}>
                −2 × {k < 0 ? `(−${fmt(-k)})` : fmt(k)}
              </p>
            </div>
          </div>
          <div className="mt-3 rounded-xl bg-paper px-3 py-3 text-center">
            <p className="text-sm text-muted">圖上的圓心坐標 (h, k)</p>
            <p className="font-serif text-3xl">
              ({" "}
              <span className="font-semibold" style={{ color: HUE_X }}>
                {fmtSigned(h)}
              </span>
              {" , "}
              <span className="font-semibold" style={{ color: HUE_Y }}>
                {fmtSigned(k)}
              </span>{" "}
              )
            </p>
          </div>
          <p className="mt-3 text-sm leading-relaxed">
            x 的係數 ÷ (−2) 就是圓心的 x：
            <span className="font-serif" style={{ color: HUE_X }}>
              {" "}
              <Frac num={fmtSigned(d)} den="−2" /> = {fmtSigned(h)}
            </span>
          </p>
          <p className="mt-1 text-sm leading-relaxed">
            y 的係數 ÷ (−2) 就是圓心的 y：
            <span className="font-serif" style={{ color: HUE_Y }}>
              {" "}
              <Frac num={fmtSigned(e)} den="−2" /> = {fmtSigned(k)}
            </span>
          </p>
        </>
      ) : null}

      {stage < 2 ? (
        <div className="mt-4">
          <p className="text-sm text-ink">
            {stage < 1 ? (
              <>
                先展開 (<Var>x</Var> − <HueNum n={h} color={HUE_X} />)<Sup2 />。選一條恆等式。
              </>
            ) : (
              <>
                再展開 (<Var>y</Var> − <HueNum n={k} color={HUE_Y} />)<Sup2 />。選一條恆等式。
              </>
            )}
          </p>
          <div className="mt-2 flex flex-col gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => choose("plus")}
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-line bg-card px-4 py-2 text-left font-serif text-sm disabled:opacity-50"
            >
              (a + b)<Sup2 /> = a<Sup2 /> + 2ab + b<Sup2 />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => choose("minus")}
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-line bg-card px-4 py-2 text-left font-serif text-sm disabled:opacity-50"
            >
              (a − b)<Sup2 /> = a<Sup2 /> − 2ab + b<Sup2 />
            </button>
          </div>
          {miss ? <p className="mt-2 text-sm text-accent">{miss}</p> : null}
        </div>
      ) : null}
      {stage === 2 ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setStep(3)}
          className="mt-4 inline-flex h-11 items-center rounded-full bg-accent px-4 text-sm font-medium text-on-accent disabled:opacity-50"
        >
          移項，寫成一般式
        </button>
      ) : null}
    </div>
  );
}

function CenterFormula({
  onGrade,
  disabled = false,
  initialSolved = false,
  initialAnswer,
}: {
  onGrade: (id: string, ok: boolean, answerStr: string) => void;
  disabled?: boolean;
  initialSolved?: boolean;
  initialAnswer?: string;
}) {
  const answer = "neghalf";
  const [picked, setPicked] = useState<string | null>(initialSolved ? initialAnswer || answer : null);
  const options = [
    { id: "de", hint: "再看展開後的係數。係數要除以 −2，不是相等。", node: <>( D , E )</> },
    {
      id: "half",
      hint: "再看展開後的係數。係數要除以 −2，不是除以 2。",
      node: (
        <>
          ( <Frac num="D" den="2" /> , <Frac num="E" den="2" /> )
        </>
      ),
    },
    {
      id: "neghalf",
      hint: "",
      node: (
        <>
          ( <Frac num="D" den="−2" /> , <Frac num="E" den="−2" /> )
        </>
      ),
    },
    { id: "neg", hint: "再看展開後的係數。係數要除以 −2，不是乘 −1。", node: <>( −D , −E )</> },
  ];

  function pick(id: string) {
    if (disabled) return;
    setPicked(id);
    onGrade("s4center", id === answer, id);
  }

  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-8 sm:px-8">
      <h3 className="text-center font-serif text-3xl">歸納公式</h3>
      <p className="mx-auto mt-3 max-w-xl text-center text-muted">
        根據你剛才拖曳圓心的觀察，我們該如何從以下的方程式直接找出圓心？
      </p>
      <p className="mx-auto mt-5 w-fit rounded-xl bg-paper px-5 py-3 text-center font-serif text-xl">
        <Var>x</Var>
        <Sup2 /> + <Var>y</Var>
        <Sup2 /> + <span style={{ color: HUE_X }}>D</span>
        <Var>x</Var> + <span style={{ color: HUE_Y }}>E</span>
        <Var>y</Var> + <Var>F</Var> = 0
      </p>
      <div className="mx-auto mt-6 grid max-w-3xl gap-3 sm:grid-cols-2">
        {options.map((opt) => {
          const correct = picked === answer && opt.id === answer;
          const wrong = picked === opt.id && opt.id !== answer;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={disabled}
              onClick={() => pick(opt.id)}
              className={
                "min-h-20 rounded-2xl border px-4 py-3 text-center font-serif text-xl disabled:opacity-55 " +
                (correct
                  ? "border-ok bg-ok-soft text-ok"
                  : wrong
                    ? "border-accent bg-soft text-accent"
                    : "border-line bg-card text-ink")
              }
            >
              {opt.node}
            </button>
          );
        })}
      </div>
      {picked === answer ? (
        <div className="mx-auto mt-6 max-w-3xl rounded-2xl border border-ok bg-ok-soft px-5 py-6 text-center">
          <p className="flex items-center justify-center gap-2 text-lg font-medium text-ok">
            <CircleCheck className="size-6" aria-hidden />
            太棒了！完全正確。
          </p>
          <p className="mt-3 text-ink">要找出圓心，只需將 x 的係數 (D) 和 y 的係數 (E) 除以 −2。</p>
          <p className="mx-auto mt-4 w-fit rounded-xl border border-ok/40 bg-card px-5 py-3 font-serif text-xl">
            圓心 = ( <Frac num="D" den="−2" /> , <Frac num="E" den="−2" /> )
          </p>
          <p className="mt-4 text-sm text-ok">注意：常數項 ‘F’ 與決定圓心位置完全無關！</p>
        </div>
      ) : picked ? (
        <p className="mt-4 text-center text-sm text-accent">{options.find((opt) => opt.id === picked)?.hint}</p>
      ) : null}
    </div>
  );
}

function StationGeneral({
  grades,
  onGrade,
  disabled = false,
  initialAnswers = {},
}: {
  grades: Record<string, boolean>;
  onGrade: (id: string, ok: boolean, answerStr: string) => void;
  disabled?: boolean;
  initialAnswers?: Record<string, string>;
}) {
  const [h, setH] = useState(3);
  const [k, setK] = useState(-2);
  const [r, setR] = useState(4);
  const [ang, setAng] = useState(0.4);
  const rp = radiusPoint(h, k, r, ang);

  return (
    <StationShell
      id="general"
      index="4"
      title="一般式與圓心公式"
      lead="圓心和半徑只停在整數。右邊把標準式用恆等式展開，看看一般式的 x、y 係數和圓心有什麼關係。"
      singleLine
      complete={done(grades, IDS.s4)}
    >
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4">
          <p className="mb-3 text-center font-serif text-lg">
            (
            <span className="font-semibold" style={{ color: HUE_X }}>
              {fmtSigned(h)}
            </span>
            ,{" "}
            <span className="font-semibold" style={{ color: HUE_Y }}>
              {fmtSigned(k)}
            </span>
            )，r = {fmt(r)}
          </p>
          <Plane
            disabled={disabled}
            range={20}
            gridStep={1}
            labelStep={5}
            ariaLabel="可拖動圓心與半徑的一般式圓，坐標由 −20 至 20"
            circles={[{ h, k, r }]}
            segments={[{ x1: h, y1: k, x2: rp.x, y2: rp.y, tone: "ink", dashed: true }]}
            handles={[
              { id: "r", x: rp.x, y: rp.y, label: fmt(r), tone: "ink" },
              { id: "c", x: h, y: k, label: `(${fmtSigned(h)}, ${fmtSigned(k)})`, tone: "accent" },
            ]}
            onHandle={(id, x, y) => {
              if (id === "c") {
                setH(snap(x, 1, -16, 16));
                setK(snap(y, 1, -16, 16));
              } else {
                const dist = Math.hypot(x - h, y - k);
                setR(snap(dist, 1, 1, 16));
                if (dist > 0.2) setAng(Math.atan2(y - k, x - h));
              }
            }}
          />
          <div className="mt-4">
            <SliderField label="r" value={r} min={1} max={16} step={1} onChange={setR} disabled={disabled} />
          </div>
          <p className="mt-3 text-sm text-muted">只停在整數。坐標由 −20 到 20，一格是 1。</p>
        </div>
        <ExpandPanel key={`${h},${k},${r}`} h={h} k={k} r={r} disabled={disabled} />
      </div>
      <div className="mt-6">
        <CenterFormula
          onGrade={onGrade}
          disabled={disabled}
          initialSolved={Boolean(grades.s4center)}
          initialAnswer={initialAnswers.s4center}
        />
      </div>
    </StationShell>
  );
}

function StationRefs() {
  return (
    <StationShell
      id="refs"
      index="7"
      title="參考資料"
      lead="以下是本課件所依據的教育局文件。相片是高中數學科「學習圓方程」的應用場景示例。"
      complete={false}
    >
      <figure className="overflow-hidden rounded-2xl border border-line bg-card">
        <img
          src="./refs/ailf-math-circle.jpeg"
          alt="中小學人工智能素養學習架構應用場景示例，第四學習階段（高中），數學科學習圓方程"
          className="h-auto w-full"
        />
      </figure>
      <div className="mt-6 rounded-2xl border border-line bg-card p-5">
        <h3 className="font-serif text-2xl">中小學數字教育發展藍圖</h3>
        <a
          href="https://www.edb.gov.hk/tc/edu-system/primary-secondary/applicable-to-primary-secondary/it-in-edu/debp.html"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex break-all text-accent underline underline-offset-4"
        >
          https://www.edb.gov.hk/tc/edu-system/primary-secondary/applicable-to-primary-secondary/it-in-edu/debp.html
        </a>
      </div>
      <div className="mt-6 rounded-2xl border border-line bg-card p-5">
        <h3 className="font-serif text-2xl">中小學人工智能素養學習架構 (應用場景示例)</h3>
        <p className="mt-2 text-sm text-muted">教育局，二零二六年六月。</p>
        <a
          href="./refs/AILFexample_TC.pdf"
          download="中小學人工智能素養學習架構-應用場景示例.pdf"
          className="mt-4 inline-flex h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-on-accent"
        >
          下載 PDF
        </a>
        <iframe
          title="中小學人工智能素養學習架構（應用場景示例）"
          src="./refs/AILFexample_TC.pdf"
          className="mt-4 h-[80vh] w-full rounded-xl border border-line bg-paper"
        />
      </div>
    </StationShell>
  );
}

function StationQuiz({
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
  const [h, setH] = useState(3);
  const [k, setK] = useState(7);
  const [r, setR] = useState(4);
  const [ang, setAng] = useState(0.6);
  const tangent = k !== 0 && r === Math.abs(k);
  const red = "#c62828";
  const rp = radiusPoint(h, k, r, tangent ? (k > 0 ? -Math.PI / 2 : Math.PI / 2) : ang);

  return (
    <StationShell
      id="quiz"
      index="5"
      title="第 1 題：2012年 DSE 第17題(a)"
      lead="把圓心拖到 (6, 10)，再調半徑，直到 x 軸變成圓 C 的切線。"
      complete={done(grades, IDS.q)}
    >
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-card p-4">
          <Plane
            disabled={disabled}
            range={20}
            gridStep={1}
            labelStep={5}
            ariaLabel="可拖動圓心與半徑，觀察 x 軸何時成為切線"
            circles={[{ h, k, r }]}
            hLines={tangent ? [{ at: 0, color: red }] : []}
            segments={
              tangent
                ? [{ x1: h, y1: k, x2: h, y2: 0, color: red, dashed: true }]
                : [{ x1: h, y1: k, x2: rp.x, y2: rp.y, tone: "ink", dashed: true }]
            }
            rightAngles={tangent ? [{ x: h, y: 0, towardX: h, towardY: k, color: red }] : []}
            handles={[
              { id: "r", x: tangent ? h : rp.x, y: tangent ? 0 : rp.y, label: fmt(r), tone: "ink" },
              { id: "c", x: h, y: k, label: `(${fmtSigned(h)}, ${fmtSigned(k)})`, tone: "accent" },
            ]}
            onHandle={(id, x, y) => {
              if (id === "c") {
                setH(snap(x, 1, -16, 16));
                setK(snap(y, 1, -16, 16));
              } else {
                const dist = Math.hypot(x - h, y - k);
                setR(snap(dist, 1, 1, 16));
                if (dist > 0.2) setAng(Math.atan2(y - k, x - h));
              }
            }}
          />
          <div className="mt-4">
            <SliderField label="r" value={r} min={1} max={16} step={1} onChange={setR} disabled={disabled} />
          </div>
          <p className="mt-3 text-sm text-muted">
            圓心 ({fmtSigned(h)}, {fmtSigned(k)})，r = {fmt(r)}。
            {tangent ? " x 軸現在是切線：半徑垂直於切線。" : " x 軸還不是切線。"}
          </p>
        </div>
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-card p-4">
            <p className="text-sm text-muted">2012年 DSE 第17題(a)</p>
            <p className="mt-2 text-pretty leading-relaxed">
              圓 <Var>C</Var> 的圓心的坐標爲 (6, 10)。已知 <Var>x</Var> 軸爲 <Var>C</Var> 的切線。
            </p>
            <p className="mt-3 leading-relaxed">
              (a) 求 <Var>C</Var> 的方程。
              <span className="float-right text-sm text-muted">(2 分)</span>
            </p>
          </div>
          <NumericQuestion
            id="q2012"
            onGrade={onGrade}
            disabled={disabled}
            initialSolved={Boolean(grades.q2012)}
            initialAnswer={initialAnswers.q2012}
            initialDraft={getDraft?.("q2012")}
            onDraftChange={onDraftChange}
            submitLabel="核對答案"
            markFields
            inlineEquation
            prompt="把你求得的方程按標準式填入。等號右邊的空格填半徑。"
            fields={[
              { key: "h", label: "x 減去的數", answer: 6 },
              { key: "k", label: "y 減去的數", answer: 10 },
              { key: "r", label: "半徑", answer: 10 },
            ]}
            hint="x 軸是切線時，半徑等於圓心到 x 軸的距離。圓心的 y 是 10，所以半徑是 10。"
            explain="(x − 6)² + (y − 10)² = 100。"
          />
        </div>
      </div>
    </StationShell>
  );
}
