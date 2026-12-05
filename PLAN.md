# PLAN.md — Qigong & Subtle-Body State-Transfer Platform (Multi-Agent Execution Spec)

> **Orchestrator:** Grok Build (supervising OpenCode v2.4.2 + DeepSeek 4.1 Flash)  
> **Default Worker Model:** `opencode/deepseek-v4.1-flash-free` (configured in `~/.config/opencode/opencode.json`; fallback `deepseek/deepseek-flash` with `$env:DEEPSEEK_API_KEY`)  
> **Wave Runner:** `scripts/run-opencode-wave.ps1`

---

## 1. Vision & Core Goal
Transform this repository so that **Qigong** is the default landing experience (`/`), while preserving all existing `26&2` (`/bikram`) and `Library` (`/library`) functionality intact.

The core practice loop is **Weekly State-Transfer**:
1. **Sacramental Anchor (1×/week):** A 45–60 min ceremonial Qigong session (designed for a 10–30 µg microdose arc) that leverages heightened interoception to discover subtle-body sensations (*Dan Tian* gravity, *Lao Gong* palm warmth, fascial flow, Microcosmic Orbit).
2. **Baseline Integration (Daily, Days 2–7):** Shorter 15–35 min sober Qigong (and optional Yoga) sessions aimed at *recalling and stabilizing* those exact somatic cues in ordinary waking consciousness.
3. **Weekly Revisit:** Returning to the same forms the following week to deepen alignment and compare local journal notes across states.

---

## 2. Multi-Agent Execution Model (OpenCode v2.4.2 + DeepSeek 4.1 Flash)

OpenCode (`v2.4.2`) supports **two complementary multi-agent mechanisms** that Grok Build can combine:

1. **Mode A — Parallel Wave Dispatch (Recommended for Waves 1–3):**
   Grok Build runs `scripts/run-opencode-wave.ps1 -Tasks <comma-list>` from the repo root. The wrapper launches one `opencode run --auto -m opencode/deepseek-v4.1-flash-free` process per task in parallel (`Start-Job`), logging each worker to `.opencode-logs/<task>-<timestamp>.log`. Because every task in a wave has a **strictly disjoint Owned Files list**, workers never collide on edits.
   - Optional `-Worktree` flag passes `--worktree <task>` to isolate each worker into its own git worktree (note: on Windows, remember `node_modules` is not automatically present in fresh worktrees; unlink any `node_modules` junction with `cmd /c rmdir` before `git worktree remove`).
2. **Mode B — Native OpenCode In-Session Subagents:**
   OpenCode's primary `build` agent has `subagent: allow` and built-in subagents `general` (parallel multi-step implementation, no `question`/`subagent`) and `explore` (read-only codebase search). Passing `-UseSubagents` to `scripts/run-opencode-wave.ps1` instructs the DeepSeek worker to delegate codebase reconnaissance to `@explore` or independent sub-tasks to `@general` via OpenCode's `task` tool.

### Strict Worker Rules (Applies to Every Task ID)
- **File Ownership:** Edit or create **ONLY** the files listed under your task's `Owned Files` in Section 9. Never modify shared files owned by another task.
- **Read-Only Reference:** You may read `PLAN.md`, `CLAUDE.md`, `src/rig/`, `src/components/FigureRig.tsx`, `src/pacer/wakelock.ts`, and `src/qigong/types.ts` as needed.
- **Stop & Report:** Once your task's files compile and pass your task's tests, stop immediately and summarize changed files + test output. Do **not** run `git commit` or `git push` (Grok Build owns verification and commits).

---

## 3. Architectural & Codebase Guardrails

1. **TypeScript Compiler Strictness (`tsconfig.app.json`):**
   - `verbatimModuleSyntax` is ON: always use `import type { ... }` for type-only imports.
   - `noUnusedLocals` is ON: zero unused imports, variables, or parameters.
   - `erasableSyntaxOnly` is ON: **never** use TypeScript `enum` or parameter properties; use union types and `as const` objects instead.
2. **CSS Guardrails (`src/styles/android.test.ts` & `src/styles/contrast.test.ts`):**
   - **Never** write hardcoded hex (`#...`), `rgb(...)`, or `rgba(...)` literals inside `src/views/*.css` or `src/components/*.css` — tests assert zero literals there.
   - **Never** use `font-size` below `12px` in CSS.
   - **Scope Sanctuary Styles Cleanly:** Keep Qigong Sanctuary tokens (`--sanctuary-bg`, `--sanctuary-surface`, `--sanctuary-amber`, `--sanctuary-text`, etc.) scoped inside `src/qigong/qigong.css` (e.g. `.sanctuary-root { ... }`) rather than mutating `:root` in `src/styles/global.css`, so existing `contrast.test.ts` and `android.test.ts` assertions remain 100% untouched.
   - Honor `@media (prefers-reduced-motion: reduce)` and `min-height: 48px` touch targets on coarse pointers.
3. **Real 3D Rig Contract (`src/rig/skeleton.ts`, `src/data/types.ts`, `src/components/FigureRig.tsx`):**
   - **Do NOT** add Blender scripts or external `.png`/`.glb` assets.
   - **CRITICAL:** `src/rig/` does **NOT** use Euler `[x, y, z]` joint rotations! It uses **world-space bone directions** (`RigStagePose` in `src/data/types.ts`):
     - `RigVec3 = [number, number, number]` where `+X` is mannequin's left, `-Y` is forward (face points toward `-Y`), `+Z` is up.
     - `RigBoneEntry = RigVec3 | { dir: RigVec3; roll?: number }`.
     - `RigStagePose = Record<string, RigBoneEntry>` (plus optional `'pelvis.location': RigVec3`).
     - Valid bone keys from `src/rig/skeleton.ts`: `pelvis`, `spine.lower`, `spine.upper`, `neck`, `head`, `clavicle.L`, `clavicle.R`, `upperarm.L`, `upperarm.R`, `forearm.L`, `forearm.R`, `hand.L`, `hand.R`, `hipbone.L`, `hipbone.R`, `thigh.L`, `thigh.R`, `shin.L`, `shin.R`, `foot.L`, `foot.R`.
     - `<FigureRig />` (`src/components/FigureRig.tsx`) takes `data: RigData` (`{ id, view, frame: { center_z, scale }, position: { start, end }, transition, stages }`), `size: number`, `pose: RigPoseProp` (`{ from, to, t }`), `layers: { guides: false, ghost: false }`, and optional `breath: { phase: 'inhale' | 'exhale', progress: number }`.
     - `rigBridge.ts` compiles each `QigongForm` into a `RigData` object and maps continuous `breathPhase ∈ [0, 1]` to `{ from, to, t }`.
4. **Routing & Existing Tests Impact (Handled in Wave 4 Only):**
   - Today, `/` renders `<Pacer />`, `/pose/:id` links `"Practise from here →"` to `/?from=<order>`, and `src/App.navigation.test.tsx`, `src/navigation.test.ts`, and `src/views/PoseDetail.test.tsx` assert `/`.
   - Note also `src/styles/android.test.ts` asserts `public/manifest.webmanifest` `shortcuts` URLs equal `['/', '/today']` — keep `manifest.webmanifest` shortcuts as `['/', '/today']` unless updating that test intentionally.
   - In Wave 4 (`W4-routing`), move `<Pacer />` to `/bikram`, mount `<QigongHome />` at `/`, mount `<QigongPlayer />` at `/qigong/practice/:moduleId`, keep `/pace` redirecting cleanly to `/bikram` (preserving query/hash), update `navigationSection` in `src/navigation.ts`, update `PoseDetail.tsx`'s `"Practise from here →"` link to `/bikram?from=${pose.order}`, and update the route expectations in `src/App.navigation.test.tsx`, `src/navigation.test.ts`, and `src/views/PoseDetail.test.tsx`.
5. **100% Offline & Local-First:**
   - Synthesize all audio via Web Audio API + optional sparse Web Speech API cues.
   - Persist all intentions, session logs, and recall anchors in `localStorage` (`qigong.sessions.v1`).

---

## 4. Data Model & Domain Types (`src/qigong/types.ts`)

```ts
import type { Position, RigFrame, RigStagePose, RigVec3 } from '../data/types';

export type PracticeContext =
  | 'baseline'
  | 'sacramental-onset'
  | 'sacramental-plateau'
  | 'integration';

export type EnergyPointId =
  | 'yong-quan'       // Soles (Bubbling Spring)
  | 'lower-dan-tian'  // Lower abdomen
  | 'ming-men'        // Lower back / Gate of Life
  | 'middle-dan-tian' // Heart center
  | 'lao-gong'        // Center of palms
  | 'upper-dan-tian'  // Third eye
  | 'baihui';         // Crown

export type QigongAudioMode = 'chimes-only' | 'chimes-and-sparse-voice' | 'silent';

export interface BreathCycleConfig {
  reps: number;
  inhaleSec: number;       // default 5–6s
  topPauseSec: number;     // default 0.5–1s
  exhaleSec: number;       // default 5–6s
  bottomPauseSec: number;  // default 0.5–1s
}

export interface QigongRigKeyframe {
  /** Normalized phase in [0, 1] where 0 = start/bottom, 0.5 = peak inhale, 1 = return */
  phase: number;
  label: string;
  /** World-space bone directions compatible with src/rig/pose.ts (RigStagePose) */
  pose: RigStagePose;
  /** Optional camera view ('front' | 'side' | 'quarter' | 'back') & framing override */
  view?: string;
  frame?: Partial<RigFrame>;
}

export interface QigongForm {
  id: string;
  name: string;
  pinyin: string;
  phase: 'grounding' | 'circulation' | 'stillness';
  mode: 'cycle' | 'stillness';
  defaultCycle?: BreathCycleConfig;
  defaultDurationSec?: number; // for stillness forms like Wuji / Zhan Zhuang / Sealing
  position: { start: Position; end: Position };
  view: string;
  frame: RigFrame;
  meridians: string[];
  activePoints: EnergyPointId[];
  somaticCue: string;          // 1 short sentence shown/spoken on entry
  baselineRecallCue: string;   // Prompt for transferring sensation to sober practice
  keyframes: QigongRigKeyframe[];
  showMicrocosmicOrbit?: boolean;
}

export interface CourseModule {
  id: 'm1-rooting' | 'm2-upper-brocades' | 'm3-full-brocades' | 'm4-sacramental-arc';
  order: number;
  title: string;
  subtitle: string;
  estimatedMinutes: number;
  recommendedContext: PracticeContext[];
  framingText: string;         // Short 2–3 sentence contemplative guide
  somaticCheckpoint: string;
  formIds: string[];
}

export interface QigongSessionLog {
  id: string;
  timestamp: string;           // ISO string
  moduleId: CourseModule['id'];
  context: PracticeContext;
  intention: string;
  durationSec: number;
  metrics: {
    grounding: number;         // 1–5
    palmWarmth: number;        // 1–5
    breathEase: number;        // 1–5
    stillnessDepth: number;    // 1–5
  };
  somaticNotes: string;
  recallAnchor?: string;       // "One physical sensation to recall tomorrow"
}

export interface PointAnchor2D {
  id: EnergyPointId;
  label: string;
  /** Normalized overlay coords in [0, 1] over the figure viewport */
  x: number;
  y: number;
  worldHint?: RigVec3;
}
```

---

## 5. Content: Qigong Forms (`src/qigong/forms.ts`) & 4-Module Course (`src/qigong/course.ts`)

### 5.1 The 16 Core Forms
Implement all 16 forms with smooth, biomechanically sound `RigStagePose` world-direction keyframes (`-Y` forward, `+Z` up, `+X` mannequin left):

**Phase I — Arrival & Grounding**
1. `wuji-stance` — **Wuji Stance** (*Empty Standing*, `stillness`, 120s)
2. `shaking-nine-gates` — **Shaking the Nine Gates** (*Chan Dou*, `cycle`, gentle rhythmic knee/shoulder bounce)
3. `knocking-door-of-life` — **Knocking on the Door of Life** (*Ming Men* Swings, `cycle`, waist-led torso rotation using `{ dir, roll }`)

**Phase II — Dredging & Circulating (Ba Duan Jin + Cloud Hands)**
4. `hold-up-heavens` — **Two Hands Hold Up the Heavens** (*Shuang Shou Tuo Tian*, `cycle`, 6 reps)
5. `drawing-the-bow` — **Drawing the Bow** (*Zuo You Kai Gong*, `cycle`, 6 reps)
6. `separating-heaven-earth` — **Separating Heaven and Earth** (*Tiao Li Pi Wei*, `cycle`, 6 reps)
7. `wise-owl-gazes` — **Wise Owl Gazes Backwards** (*Wu Lao Qi Shang*, `cycle`, 6 reps)
8. `swaying-head-tail` — **Swaying the Head and Shaking the Tail** (*Yao Tou Bai Wei*, `cycle`, 6 reps)
9. `two-hands-hold-feet` — **Two Hands Hold the Feet** (*Liang Shou Pan Zu*, `cycle`, 6 reps)
10. `clenching-fists` — **Clenching the Fists with Focused Gaze** (*Cuan Quan Nu Mu*, `cycle`, 6 reps)
11. `bouncing-on-toes` — **Bouncing Seven Times on the Toes** (*Bei Hou Qi Dian*, `cycle`, 7 reps)
12. `cloud-hands` — **Cloud Hands** (*Yun Shou*, `cycle`, 8 reps, spiraling waist-led flow)

**Phase III — Gathering, Orbiting & Stillness**
13. `zhan-zhuang` — **Zhan Zhuang — Embracing the Tree** (`stillness`, 180–600s)
14. `pulling-down-heavens` — **Pulling Down the Heavens** (`cycle`, 6 reps)
15. `microcosmic-orbit` — **Microcosmic Orbit** (*Xiao Zhou Tian*, `cycle`, breath-paced light tracing spine → crown → front midline → lower Dan Tian, `showMicrocosmicOrbit: true`)
16. `sealing-the-qi` — **Sealing the Qi** (*Shou Gong*, `stillness`, 60s, palms layered over Lower Dan Tian)

### 5.2 The 4-Module Curriculum (`src/qigong/course.ts`)
- **Module 1 (`m1-rooting`): Rooting & Listening (~20 min)** — `wuji-stance`, `shaking-nine-gates`, `knocking-door-of-life`, `pulling-down-heavens`, `zhan-zhuang` (120s override/step), `sealing-the-qi`.
- **Module 2 (`m2-upper-brocades`): Breath-Motion Coupling (~25 min)** — `wuji-stance`, `shaking-nine-gates`, Brocades 1–4 (`hold-up-heavens`, `drawing-the-bow`, `separating-heaven-earth`, `wise-owl-gazes`), `cloud-hands`, `zhan-zhuang`, `sealing-the-qi`.
- **Module 3 (`m3-full-brocades`): Full Circulation — Eight Brocades (~35 min)** — `wuji-stance`, `knocking-door-of-life`, Brocades 1–8 (`hold-up-heavens` through `bouncing-on-toes`), `zhan-zhuang`, `sealing-the-qi`.
- **Module 4 (`m4-sacramental-arc`): The Sacramental Arc & Microcosmic Orbit (~50 min)** — Full 3-phase ceremonial sequence: `wuji-stance`, `shaking-nine-gates`, `knocking-door-of-life`, Brocades 1–8, `cloud-hands`, `zhan-zhuang`, `pulling-down-heavens`, `microcosmic-orbit` (9 breaths), `sealing-the-qi`.

---

## 6. Audio Engine: Web Audio Singing Bowls & Chimes (`src/qigong/audio.ts`)

Build a zero-dependency Web Audio synthesizer (`QigongAudioEngine`) with three modes (`'chimes-only'`, `'chimes-and-sparse-voice'`, `'silent'`):
1. **Singing Bowl (`playBowl(freq = 216, duration = 4.5)`):** Additive synthesis using fundamental + warm inharmonic overtones (`1.0`, `2.76`, `5.40`) with gentle attack, exponential decay, and subtle beating (`1.5 Hz` detune/LFO). Used for session start, form transitions, and sealing.
2. **Breath Turn Chime (`playBreathCue('inhale' | 'exhale')`):** Soft sine/triangle ping (ascending fifth for inhale, descending fourth for exhale) at low gain so it guides without startling.
3. **Repetition Woodblock (`playSoftTick()`):** Subtle, muted percussive pulse for optional rep boundaries.
4. **Lifecycle:** Safe no-op in SSR/Node where `AudioContext` is absent; clean `resume()` on start gesture; `dispose()` closes context cleanly.

---

## 7. Breath-Coupled 3D Rig & Energy Overlay (`src/qigong/rigBridge.ts` & `src/qigong/EnergyOverlay.tsx`)

1. **Breath-Driven Interpolation (`rigBridge.ts`):**
   - Pure helper `breathPhaseAt(elapsedSec, cycle)` returning `{ phaseName: 'inhale' | 'top-pause' | 'exhale' | 'bottom-pause', progress: number, normalizedPhase: number, rep: number }`:
     - Uses smooth cosine ease (`0.5 - 0.5 * Math.cos(Math.PI * t)`) for `0 → 0.5` inhale and `0.5 → 1` exhale.
   - `formToRigData(form: QigongForm): RigData` compiles `form.keyframes` into `RigData` compatible with `src/rig/` and `<FigureRig />`.
   - `rigPoseForPhase(form: QigongForm, normalizedPhase: number): RigPoseProp` interpolates `normalizedPhase` across `form.keyframes` into `{ from, to, t }`.
2. **Subtle-Body Energy Overlay (`EnergyOverlay.tsx`):**
   - Toggleable SVG/DOM overlay aligned directly over the `<FigureRig />` stage box (zero extra WebGL context needed; works reliably even in fallback/reduced-motion modes).
   - Renders soft radial luminous amber/gold nodes at active `EnergyPointId` positions (`yong-quan`, `lower-dan-tian`, `ming-men`, `middle-dan-tian`, `lao-gong`, `upper-dan-tian`, `baihui`).
   - When `showMicrocosmicOrbit` is true, animates a warm golden light orb traveling **up the spine (*Du Mai*)** during inhale (`0 → 0.5`) and **down the front midline (*Ren Mai*)** into the Lower Dan Tian during exhale (`0.5 → 1.0`).

---

## 8. Weekly State-Transfer Tracker & UI Views

### 8.1 Default Landing Page (`/`) — `src/qigong/QigongHome.tsx`
- **Sanctuary Header & Weekly State-Transfer Strip:**
  - Visual 7-day ring/bar showing the current weekly cycle:
    - Highlights the last **Sacramental Anchor** session (e.g., *"Anchor: 3 days ago"*) and displays its saved **Recall Anchor** quote right at the top.
    - Tracks daily **Baseline Integration** checkmarks leading up to the next weekly revisit.
- **Quick Launchers:** *Daily Baseline (~20 min — Module 1)* and *Full Ceremony / Sacramental Arc (~50 min — Module 4)*.
- **4-Module Course Grid:** Cards showing title, duration, somatic checkpoint, completion count, and *"Start Practice"*.
- **Clean Doorways:** Links to `/bikram` (26 & 2 Hot Yoga) and `/library`.

### 8.2 Pre-Session Threshold Card (`src/qigong/ThresholdModal.tsx`)
- Calm, skippable entry modal before practice begins:
  - **Context Selector:** `Baseline` | `Sacramental (Onset)` | `Sacramental (Plateau)` | `Integration`.
  - **Intention Input:** Single-line text field with gentle placeholder suggestions.
  - **Audio Mode & Energy Overlay toggles.**
  - **Previous Anchor Reminder:** When practicing at `Baseline` or `Integration`, displays the `recallAnchor` from the most recent `Sacramental` session.

### 8.3 Active Practice Player (`src/qigong/QigongPlayer.tsx`)
- Full-bleed **Sanctuary Dark Mode** stage with `<FigureRig />` (wrapped in `<RigBoundary />` or safe fallback) + optional `<EnergyOverlay />`.
- Minimal luminous **Breath Halo** expanding/contracting with the inhale/exhale phase.
- Sparse HUD: Form name + Pinyin, Rep counter (or stillness countdown), single-line `somaticCue`, and unobtrusive Pause / Skip / Audio / Energy Overlay / Leave controls.
- Keeps screen awake using existing `createWakeLock` from `../pacer`.

### 8.4 Post-Session Somatic Check-In (`src/qigong/SomaticDebrief.tsx`)
- Shown automatically upon completing `sealing-the-qi` (or finishing the sequence).
- 4 quick 1–5 sliders: **Grounding**, **Palm / Dan Tian Warmth**, **Breath Ease**, **Stillness Depth**.
- **Recall Anchor field:** *"One physical sensation to bring into tomorrow's baseline practice."*
- Freeform somatic notes + brief comparison against the most recent prior session.
- Persists to `localStorage` (`qigong.sessions.v1`) via `src/qigong/storage.ts`.

---

## 9. Multi-Agent Wave DAG & Strict File Ownership

> **How Grok Build runs each wave:** Execute Wave `k` only after Wave `k-1`'s verification gate passes. Within each wave, dispatch all tasks in parallel using `scripts/run-opencode-wave.ps1`.

| Wave | Task ID | Depends On | Owned Files (Exclusive Write Scope) | Task Goal & Verification Gate |
|---|---|---|---|---|
| **Wave 0** | `W0-types` | — | `src/qigong/types.ts`, `src/qigong/index.ts` | Define all shared domain types (`PracticeContext`, `EnergyPointId`, `QigongAudioMode`, `BreathCycleConfig`, `QigongRigKeyframe`, `QigongForm`, `CourseModule`, `QigongSessionLog`, `PointAnchor2D`) and initial barrel export. **Gate:** `npx tsc -b` |
| **Wave 1** | `W1-audio` | `W0-types` | `src/qigong/audio.ts`, `src/qigong/audio.test.ts` | Implement `QigongAudioEngine` (singing bowl, breath turn chime, soft woodblock tick, optional sparse Web Speech cue, SSR-safe disposal) + unit tests. |
| **Wave 1** | `W1-storage` | `W0-types` | `src/qigong/storage.ts`, `src/qigong/storage.test.ts` | Implement `localStorage` persistence (`qigong.sessions.v1`), sanitized load/save, 7-day state-transfer aggregation, latest sacramental `recallAnchor` lookup + unit tests. |
| **Wave 1** | `W1-content` | `W0-types` | `src/qigong/forms.ts`, `src/qigong/course.ts`, `src/qigong/forms.test.ts` | Author all 16 `QigongForm` definitions using valid `RigStagePose` bone directions + all 4 `CourseModule` entries + validation tests checking bone names, keyframe monotonicity, and course IDs. **Wave 1 Gate:** `npx vitest run src/qigong/ && npx tsc -b` |
| **Wave 2** | `W2-rig-overlay` | `W0-types`, `W1-content` | `src/qigong/rigBridge.ts`, `src/qigong/rigBridge.test.ts`, `src/qigong/EnergyOverlay.tsx` | Implement cosine-eased `breathPhaseAt`, `formToRigData`, `rigPoseForPhase`, unit tests verifying smooth `[0,1]` phase interpolation + `EnergyOverlay` (Dan Tian/Lao Gong/Yong Quan nodes + Microcosmic Orbit animated orb). |
| **Wave 2** | `W2-modals` | `W0-types`, `W1-storage`, `W1-content` | `src/qigong/ThresholdModal.tsx`, `src/qigong/SomaticDebrief.tsx`, `src/qigong/qigong.css` | Implement Sanctuary dark-theme CSS variables/shared primitives (`qigong.css`, zero hex/rgb literals in `src/views/*.css` or `src/components/*.css`, `>=12px` fonts), `ThresholdModal` (with previous `recallAnchor` display), and `SomaticDebrief` (4 sliders, `recallAnchor`, save). **Wave 2 Gate:** `npx vitest run src/qigong/ && npx tsc -b` |
| **Wave 3** | `W3-player` | `W1-audio`, `W1-storage`, `W2-rig-overlay`, `W2-modals` | `src/qigong/QigongPlayer.tsx`, `src/qigong/QigongPlayer.css`, `src/qigong/QigongPlayer.test.tsx` | Build full-bleed Sanctuary player combining `<FigureRig />` (with `<RigBoundary />` / graceful fallback), `<EnergyOverlay />`, luminous Breath Halo, `QigongAudioEngine`, `createWakeLock`, `<ThresholdModal />`, and `<SomaticDebrief />` + SSR/state tests. |
| **Wave 3** | `W3-home` | `W1-storage`, `W1-content`, `W2-modals` | `src/qigong/QigongHome.tsx`, `src/qigong/QigongHome.css`, `src/qigong/QigongHome.test.tsx` | Build `QigongHome` (`/`) with Weekly State-Transfer 7-day strip, latest `recallAnchor` banner, Daily Baseline & Sacramental Arc quick launchers, 4-module course grid, and links to `/bikram` + `/library` + SSR tests. **Wave 3 Gate:** `npx vitest run src/qigong/ && npx tsc -b` |
| **Wave 4** | `W4-routing` | `W3-player`, `W3-home` | `src/qigong/index.ts`, `src/App.tsx`, `src/navigation.ts`, `src/views/PoseDetail.tsx`, `src/App.navigation.test.tsx`, `src/navigation.test.ts`, `src/views/PoseDetail.test.tsx` | Wire lazy/direct routes: `/` → `QigongHome`, `/qigong/practice/:moduleId` → `QigongPlayer`, `/bikram` → `Pacer`, `/pace` → redirect to `/bikram`; update top nav (`Qigong`, `26&2`, `Sequence`, `Library`, `More`); update `PoseDetail` `"Practise from here →"` link to `/bikram?from=...` and update the affected navigation/route tests. **Wave 4 Gate:** `npm run lint && npm run build` |
| **Wave 5** | `W5-verify` | `W4-routing` | *(Read-only audit + fix any regressions)* | Run full verification suite, inspect `git status` & `git diff`, verify `/` Qigong Home, `/qigong/practice/m1-rooting`, `/bikram`, and `/library` with zero regressions. |

---

## 10. Verification Checklist

Run after Wave 4 / in Wave 5:
```powershell
npm run lint
npm run build
npx vitest run src/qigong/ src/App.test.tsx src/App.navigation.test.tsx src/navigation.test.ts src/views/PoseDetail.test.tsx src/views/Pacer.lifecycle.test.tsx src/styles/contrast.test.ts src/styles/android.test.ts src/data/alignment/alignment.test.ts src/data/segments/segments.test.ts src/pacer/cues.test.ts src/pacer/clips.test.ts
```
Manual browser checks (via `npm run dev`):
1. `/` loads `QigongHome` cleanly with Sanctuary styling and Weekly State-Transfer strip.
2. Launching Module 1 (`/qigong/practice/m1-rooting`) opens `ThresholdModal`, plays singing bowl on start, animates the 3D `FigureRig` in sync with the Breath Halo + optional `EnergyOverlay`, and completes into `SomaticDebrief`.
3. Saving a `Sacramental` session with a `recallAnchor` displays that anchor on `QigongHome` (`/`) and inside the next `Baseline` `ThresholdModal`.
4. Navigating to `/bikram` and `/library` works with zero regressions.
