export type TaskStatus = "unassigned" | "not_started" | "in_progress" | "done" | "needs_check";

export const STATUS_LABEL: Record<TaskStatus, string> = {
  unassigned: "담당자 미정",
  not_started: "미착수",
  in_progress: "진행 중",
  done: "완료",
  needs_check: "확인 필요",
};

export type HistoryField = "created" | "owner" | "deadline" | "status" | "cancelled" | "edited";

export interface HistoryEntry {
  at: number; // ms
  taskId: string;
  field: HistoryField;
  from?: string;
  to?: string;
  evidence: string[];
  note?: string;
}

export interface Task {
  id: string; // T1
  title: string;
  owner?: string; // 확정 담당자 (가명; 화면에서만 복원)
  proposedOwner?: string; // 제안만 된 담당자
  status: TaskStatus;
  /** 상태 이벤트가 명시적으로 있었는지 */
  explicitStatus: boolean;
  reopened: boolean;
  deadline?: string; // YYYY-MM-DD
  deadlineExpression?: string;
  deadlineNeedsCheck: boolean;
  cancelled: boolean;
  evidence: string[];
  createdAt: number;
  /** 사람이 직접 고친 필드 */
  editedFields: string[];
  /** 사람이 확정했는지 */
  confirmedByUser: boolean;
}

export interface Decision {
  summary: string;
  kind: "proposal" | "confirmed" | "cancelled";
  evidence: string[];
  at: number;
}

export type IssueKind = "no_owner" | "open_question" | "deadline_conflict" | "needs_check" | "validation";

export interface Issue {
  kind: IssueKind;
  text: string;
  taskId?: string;
  evidence: string[];
}

export interface AnalysisResult {
  tasks: Task[];
  history: HistoryEntry[];
  decisions: Decision[];
  issues: Issue[];
}

export const ISSUE_LABEL: Record<IssueKind, string> = {
  no_owner: "담당자 미정",
  open_question: "답 없는 질문",
  deadline_conflict: "마감일 충돌",
  needs_check: "확인 필요",
  validation: "검증 실패 (AI 출력 버림)",
};
