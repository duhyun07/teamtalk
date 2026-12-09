import type { ReactNode } from "react";
import type { DetectionType } from "../masking/mask";
import { STATUS_LABEL, type TaskStatus } from "../domain/types";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-navy-100 bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

export function Button({
  children,
  onClick,
  variant = "primary",
  disabled,
  className = "",
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  disabled?: boolean;
  className?: string;
  type?: "button" | "submit";
}) {
  const styles = {
    primary: "bg-navy-900 text-white hover:bg-navy-800",
    secondary: "bg-mint-500 text-navy-950 hover:bg-mint-600",
    ghost: "border border-navy-100 bg-white text-navy-900 hover:bg-navy-50",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${styles} ${className}`}
    >
      {children}
    </button>
  );
}

export function DemoBadge() {
  return (
    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800" title="가상 인물로 만든 데모 대화입니다">
      데모 데이터
    </span>
  );
}

/** 상태: 색 + 글자 + 기호로 구분 */
const STATUS_STYLE: Record<TaskStatus, { cls: string; mark: string }> = {
  unassigned: { cls: "bg-gray-100 text-gray-800 border-gray-300", mark: "?" },
  not_started: { cls: "bg-navy-100 text-navy-800 border-navy-700/30", mark: "○" },
  in_progress: { cls: "bg-sky-100 text-sky-900 border-sky-300", mark: "◐" },
  done: { cls: "bg-mint-100 text-mint-700 border-mint-500", mark: "●" },
  needs_check: { cls: "bg-amber-100 text-amber-900 border-amber-300", mark: "!" },
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${s.cls}`}>
      <span aria-hidden>{s.mark}</span>
      {STATUS_LABEL[status]}
    </span>
  );
}

export const DETECTION_LABEL: Record<DetectionType, string> = {
  name: "팀원 이름",
  other_name: "다른 사람 이름",
  phone: "전화번호",
  email: "이메일",
  studentId: "학번",
  account: "계좌번호",
  custom: "사용자 지정",
};

export const DETECTION_STYLE: Record<DetectionType, string> = {
  name: "bg-mint-100 text-mint-700 underline decoration-mint-500",
  other_name: "bg-violet-100 text-violet-800 underline decoration-violet-400",
  phone: "bg-rose-100 text-rose-800 underline decoration-rose-400",
  email: "bg-orange-100 text-orange-800 underline decoration-orange-400",
  studentId: "bg-sky-100 text-sky-800 underline decoration-sky-400",
  account: "bg-red-100 text-red-800 underline decoration-red-400",
  custom: "bg-navy-100 text-navy-800 underline decoration-navy-700",
};

export function fmtDateTime(d: Date | number): string {
  const x = typeof d === "number" ? new Date(d) : d;
  return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`;
}

export function fmtYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const wd = ["일", "월", "화", "수", "목", "금", "토"][new Date(y!, m! - 1, d!).getDay()];
  return `${m}월 ${d}일 (${wd})`;
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
  return (
    <div>
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-navy-100"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full bg-mint-500" style={{ width: `${pct}%` }} />
      </div>
      {label && <p className="mt-1 text-xs text-navy-700">{label}</p>}
    </div>
  );
}
