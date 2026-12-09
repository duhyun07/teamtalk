import basic from "./demo-basic.txt?raw";

export interface DemoFile {
  id: string;
  label: string;
  description: string;
  content: string;
}

export const DEMOS: DemoFile[] = [
  { id: "demo-basic", label: "기본 데모", description: "가상의 대학생 4명, 팀 프로젝트 일주일 대화", content: basic },
];
