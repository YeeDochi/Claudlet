// Words and state lists for the lower sections. Labels follow the app's own
// state sheet (core/creature.py LABELS).
const L = (en, ko) => ({ en, ko });

export const POSE_SLIDES = [
  { state: "work_computer", label: L("Editing or running a command", "편집·실행") },
  { state: "work_search", label: L("Reading or searching", "읽기·검색") },
  { state: "work_web", label: L("Web or MCP tool", "웹·MCP") },
  { state: "work_skill", label: L("Running a skill", "스킬 실행") },
  { state: "thinking", label: L("Got your prompt", "프롬프트 받음") },
  { state: "attention", label: L("Asking permission", "권한 요청") },
  { state: "asking", label: L("Waiting on a question or plan", "질문·플랜 대기") },
  { state: "celebrate", label: L("Done", "완료") },
  { state: "error", label: L("Failed", "실패") },
  { state: "autopilot", label: L("Auto mode: visor down", "자동 진행: 바이저 내림") },
  { state: "sleeping", label: L("Nothing to do", "할 일 없음") },
  { state: "sing", label: L("/claudlet sing", "/claudlet sing") },
  { state: "juggle", label: L("/claudlet juggle", "/claudlet juggle") },
  { state: "float", label: L("/claudlet float", "/claudlet float") },
];

export const CREATURES = [
  { name: "claudlet", blurb: L("Claude, working with you", "같이 일하는 클로드") },
  { name: "codex", blurb: L("A slimmer Codex", "날씬해진 코덱스") },
  { name: "astronaut", blurb: L("A floating astronaut", "둥둥 떠다니는 우주비행사") },
  { name: "slime", blurb: L("A bouncy slime", "통통 튀는 슬라임") },
];
// what each creature slide cycles through
export const CREATURE_CYCLE = ["idle", "walk", "work_computer", "celebrate"];

// The chat demo (poses without an in-sprite bubble: the big bubble is the answer). Small talk the creature answers itself; work it hands to the
// session and relays back -- it doesn't do the work, the session does.
export const TALKS = [
  { you: L("I'm bored", "심심해"),
    replies: [{ pose: "wave", text: L("me too~ wanna see a jump?", "나도~ 점프 보여 줄까?") }] },
  { you: L("run the tests", "테스트 돌려줘"),
    replies: [
      { pose: "idle", text: L("I'll pass that to the session!", "세션한테 전해 줄게!") },
      { pose: "work_computer", text: L("it's running them…", "지금 돌리는 중이래…") },
      { pose: "jump", text: L("all passed, it says!", "다 통과했대!") },
    ] },
];
export const TALK_FALLBACK = [
  { pose: "idle", text: L("I'll pass that to the session", "그건 세션한테 전해 볼게") },
];
