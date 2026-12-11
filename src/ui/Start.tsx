import type { GpuSupport } from "../llm/webgpu";
import { DEMOS } from "../fixtures";
import { Button, Card } from "./common";

export function Start({
  gpu,
  onUpload,
  onDemo,
}: {
  gpu: GpuSupport | null;
  onUpload: () => void;
  onDemo: (id: string) => void;
}) {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl bg-navy-900 px-8 py-10 text-white">
        <p className="text-sm font-semibold text-mint-500">개인정보 최소화 · 근거 검증 기반 AI 팀 프로젝트 업무관리</p>
        <h1 className="mt-2 text-3xl font-bold">팀톡</h1>
        <p className="mt-2 text-lg text-navy-100">대화는 가볍게, 업무는 확실하게.</p>
        <p className="mt-6 max-w-2xl text-sm leading-relaxed text-navy-100">
          카카오톡 팀 단톡방의 "대화 내보내기" 파일을 올리면, 이름·연락처를 가명으로 바꾼 뒤 내 브라우저 안의 소형 AI가
          사람별 업무, 진행 상태, 마감일, 변경 이력을 근거 메시지와 함께 정리합니다.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={onUpload}>
            내 대화 파일 올리기
          </Button>
          {DEMOS.map((d) => (
            <Button key={d.id} variant="ghost" onClick={() => onDemo(d.id)}>
              데모 대화로 체험하기{DEMOS.length > 1 ? ` · ${d.label}` : ""}
            </Button>
          ))}
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <h2 className="font-bold">① 기기 안에서 가명 처리</h2>
          <p className="mt-2 text-sm text-navy-700">
            규칙 기반 알고리즘이 이름·전화번호·이메일·학번·계좌번호를 기호로 바꿉니다. AI가 볼 내용을 먼저 확인하고 승인합니다.
          </p>
        </Card>
        <Card>
          <h2 className="font-bold">② 브라우저 안의 AI</h2>
          <p className="mt-2 text-sm text-navy-700">
            대화 원문과 분석 과정은 서버로 전송되지 않습니다. 처음 한 번 AI 모델 파일만 내려받고, 이후에는 브라우저 캐시를 씁니다.
          </p>
        </Card>
        <Card>
          <h2 className="font-bold">③ 코드가 검증</h2>
          <p className="mt-2 text-sm text-navy-700">
            AI는 "누가 무엇을 하겠다고 했는지" 같은 사건만 뽑고, 최종 상태·마감일 계산·근거 확인은 코드가 합니다.
          </p>
        </Card>
      </div>

      <Card>
        <h2 className="font-bold">이 기기의 실행 환경</h2>
        {gpu === null ? (
          <p className="mt-2 text-sm text-navy-700">WebGPU 지원 여부 확인 중…</p>
        ) : gpu.supported ? (
          <p className="mt-2 text-sm text-mint-700">
            ✔ WebGPU 사용 가능 — 브라우저 안에서 AI 분석을 실행할 수 있습니다.
            {gpu.shaderF16 === false && " (shader-f16 미지원 GPU: 설정에서 f32 모델을 권장합니다.)"}
            {gpu.adapterName && <span className="mt-1 block text-navy-700">사용 GPU: {gpu.adapterName}</span>}
            {gpu.likelyIntegrated && (
              <span className="mt-1 block text-amber-800">
                내장 GPU로 실행되고 있어 분석이 느릴 수 있습니다. 외장 GPU가 있다면 Windows 설정 → 디스플레이 → 그래픽에서
                Chrome/Edge를 "고성능"으로 지정해 주세요.
              </span>
            )}
          </p>
        ) : (
          <div className="mt-2 text-sm text-red-700">
            <p>✖ {gpu.reason}</p>
            <p className="mt-1 text-navy-700">
              권장 환경: PC의 최신 Chrome 또는 Edge. 가명 처리와 미리보기는 이 환경에서도 사용할 수 있지만 AI 분석은 실행되지 않습니다.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
}
