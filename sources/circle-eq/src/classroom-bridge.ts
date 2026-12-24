export type SectionId = "A" | "B" | "C" | "D" | "E";

export interface ClassroomConnectionStatus {
  status: "OK" | "SYNCING" | "PENDING" | "OFFLINE" | "STALE" | "BUSY" | "QUOTA" | "AUTH_ERROR" | "ENDED";
  lastSyncAt: string | null;
  pending: number;
  rejected: Array<{
    eventId: string;
    questionId: string;
    sectionId: string;
    answer: string;
    reason: string;
  }>;
  errorMessage: string;
}

export interface ClassroomStateEvent {
  sessionId: string;
  sessionStatus: "ACTIVE" | "ENDED" | "UNKNOWN";
  globalPaused: boolean;
  sections: Record<string, "OPEN" | "LOCKED">;
  announcement: string;
  stateVersion: number;
  updatedAt: string;
  pollMs: number;
  connection: ClassroomConnectionStatus;
  canInteract: boolean;
}

export interface ClassroomIdentity {
  token: string;
  participantId: string;
  sessionId: string;
  studentIdentifier: string;
  joinCode: string;
}

export interface ClassroomQuestionProgress {
  answer: string;
  correct: boolean;
  attemptCount: number;
  firstCorrect: boolean;
  acceptedCorrect: boolean;
  finalCorrect: boolean;
  syncStatus: "PENDING" | "SYNCED" | "REJECTED";
  rejectedReason?: string;
}

export interface ClassroomProgressSnapshot {
  progress: Record<string, ClassroomQuestionProgress>;
  pendingCount: number;
  syncedCount: number;
  rejected: ClassroomConnectionStatus["rejected"];
}

export interface ClassroomSdk {
  init: (config: {
    activityId: string;
    activityVersion: string;
    sections: Array<{ id: string; title: string }>;
    controlPollInterval?: number;
    answerSyncInterval?: number;
    controlStaleMs?: number;
    storage?: "local" | "memory";
    ui?: boolean;
  }) => Promise<ClassroomStateEvent>;
  joinSession: (params: {
    joinCode: string;
    className: string;
    studentNo: number | string;
    forceTakeover?: boolean;
  }) => Promise<unknown>;
  recordAnswer: (rec: {
    sectionId: SectionId;
    questionId: string;
    answer: string;
    correct: boolean;
    attempt: number;
    durationMs: number;
  }) => Promise<{ ok: boolean; eventId?: string; status?: string; reason?: string }>;
  sync: () => Promise<unknown>;
  getProgress: () => ClassroomProgressSnapshot;
  getSectionState: (sectionId?: string) => string | Record<string, string>;
  onStateChange: (cb: (ev: ClassroomStateEvent) => void) => () => void;
  canInteract: (sectionId?: SectionId) => boolean;
  finish: () => Promise<{ answered: number; correct: number } | null>;
  getConnectionStatus: () => ClassroomConnectionStatus;
  saveDraft: (qid: string, val: string) => void;
  getDraft: (qid: string) => string;
  timer: {
    start: (qid: string) => void;
    stop: (qid: string) => number;
    elapsed: (qid: string) => number;
  };
  bindSection: (sectionId: SectionId, el: HTMLElement) => void;
  getIdentity: () => ClassroomIdentity | null;
  getSavedResumeCandidate?: (joinCode: string) => {
    joinCode: string;
    studentIdentifier: string;
    className: string;
    studentNo: string;
  } | null;
  leave: (opts?: { skipServerRelease?: boolean }) => Promise<unknown> | void;
  setSimulatedFault: (opts: { offline?: boolean; serverError?: boolean }) => void;
}

declare global {
  interface Window {
    Classroom?: ClassroomSdk;
    CLT_CONFIG?: {
      mode?: string;
      studentEndpoint?: string;
      studentSiteBase?: string;
    };
  }
}

export const ACTIVITY_ID = "MATH-CIRCLE-001";
export const ACTIVITY_VERSION = "0.1.0";

export const SECTIONS: Array<{ id: SectionId; title: string }> = [
  { id: "A", title: "Section A：標準式" },
  { id: "B", title: "Section B：相切" },
  { id: "C", title: "Section C：一般式與圓心公式" },
  { id: "D", title: "Section D：DSE 簡易短題目" },
  { id: "E", title: "Section E：DSE 進階題目" },
];

export const CHECKPOINT_MAP: Record<string, { sectionId: SectionId; questionId: string }> = {
  s2r1: { sectionId: "A", questionId: "A1" },
  s2r2: { sectionId: "A", questionId: "A2" },
  s2r3: { sectionId: "A", questionId: "A3" },
  s2r4: { sectionId: "A", questionId: "A4" },
  s2a: { sectionId: "A", questionId: "A5" },
  s2b: { sectionId: "A", questionId: "A6" },
  s2c: { sectionId: "A", questionId: "A7" },
  s2d: { sectionId: "A", questionId: "A8" },
  s2e: { sectionId: "A", questionId: "A9" },
  s2f: { sectionId: "A", questionId: "A10" },
  s3a: { sectionId: "B", questionId: "B1" },
  s3b: { sectionId: "B", questionId: "B2" },
  s3c: { sectionId: "B", questionId: "B3" },
  s3d: { sectionId: "B", questionId: "B4" },
  s3e: { sectionId: "B", questionId: "B5" },
  s4center: { sectionId: "C", questionId: "C1" },
  q2012: { sectionId: "D", questionId: "D1" },
  dseA: { sectionId: "E", questionId: "E1" },
  dseB: { sectionId: "E", questionId: "E2" },
};

export const QUESTION_TO_INTERNAL: Record<string, string> = Object.fromEntries(
  Object.entries(CHECKPOINT_MAP).map(([internalId, ref]) => [ref.questionId, internalId]),
);

export const STATION_SECTION: ReadonlyArray<SectionId | null> = [
  null, // Station 1: 水平線與鉛垂線
  "A",  // Station 2: 標準式
  "B",  // Station 3: 相切
  "C",  // Station 4: 一般式與圓心公式
  "D",  // Station 5: DSE 簡易短題目
  "E",  // Station 6: DSE 進階題目
  null, // Station 7: 參考資料
];

export const SECTION_QUESTIONS: Record<SectionId, string[]> = {
  A: ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9", "A10"],
  B: ["B1", "B2", "B3", "B4", "B5"],
  C: ["C1"],
  D: ["D1"],
  E: ["E1", "E2"],
};

export function translateConnStatus(conn?: ClassroomConnectionStatus): { text: string; tone: "ok" | "primary" | "warn" | "danger" | "neutral" } {
  const st = conn?.status || "OK";
  if (st === "OK") return { text: "已連線同步", tone: "ok" };
  if (st === "SYNCING") return { text: "同步中…", tone: "primary" };
  if (st === "PENDING") return { text: `待同步（${conn?.pending ?? 0}）`, tone: "warn" };
  if (st === "OFFLINE") return { text: "網絡異常（待重試）", tone: "danger" };
  if (st === "STALE") return { text: "連線逾時（已暫停作答）", tone: "danger" };
  if (st === "BUSY") return { text: "伺服器繁忙（自動重試中）", tone: "warn" };
  if (st === "QUOTA") return { text: "服務配額受限（降級等待）", tone: "danger" };
  if (st === "AUTH_ERROR") return { text: "身份已失效，請重新加入", tone: "danger" };
  if (st === "ENDED") return { text: "課堂已結束", tone: "neutral" };
  return { text: st, tone: "neutral" };
}

export function translateRejectReason(reason?: string): string {
  if (reason === "PAUSED") return "老師已暫停全班";
  if (reason === "SECTION_LOCKED") return "此部分尚未開放";
  if (reason === "SESSION_ENDED") return "課堂已結束";
  return reason || "伺服器拒絕";
}

export function isTeacherSolutionUnlocked(announcement: string): boolean {
  return /(開放|顯示)(完整)?解答|#解答|\b1966\b/.test(announcement || "");
}

function normalizeToken(raw: string): string {
  const trimmed = (raw ?? "")
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30))
    .replace(/[−–—]/g, "-")
    .replace(/＋/g, "+")
    .replace(/\s+/g, "");
  return trimmed || "_";
}

export function formatNumericAnswer(
  fields: Array<{ key: string; label: string }>,
  vals: Record<string, string>,
): string {
  const keys = fields.map((f) => f.key);
  const v = (k: string) => normalizeToken(vals[k] ?? "");
  let raw = "";
  if (keys.length === 3 && keys[0] === "h" && keys[1] === "k" && keys[2] === "r") {
    raw = `(${v("h")},${v("k")}),r=${v("r")}`;
  } else if (keys.length === 3 && keys[0] === "h" && keys[1] === "k" && keys[2] === "r2") {
    raw = `(${v("h")},${v("k")}),r2=${v("r2")}`;
  } else if (keys.length === 2 && keys[0] === "x" && keys[1] === "y") {
    raw = `(${v("x")},${v("y")})`;
  } else if (keys.length === 2 && keys[0] === "y1" && keys[1] === "y2") {
    raw = `y=${v("y1")},${v("y2")}`;
  } else {
    raw = fields.map((f) => v(f.key)).join(",");
  }
  if (/^[=+\-@]/.test(raw)) {
    raw = `ans:${raw}`;
  }
  return raw.slice(0, 40) || "_";
}
