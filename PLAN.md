# Execution Plan: Bikram 26+2 Proprioceptive Alignment, Breath Pacing, Check-In & Authentic Pacing

> **Purpose:** Complete implementation blueprint and handoff spec for upgrading the 26 & 2 Bikram hot yoga codebase. Structured so any model or contributor can execute or resume from any phase with zero ambiguity.

---

## Architecture Overview

- **Posture Data (`src/data/`)**: 26 pose files (`src/data/poses/01-pranayama.ts` – `26-kapalbhati.ts`) merged in `src/data/poses/index.ts` with independently authored layers (`figures/`, `motion/`, `segments/`, `classical/`, and the new `alignment/`). Views import **only** from `src/data/index.ts`.
- **Breath Grid & Sequencer (`src/pacer/`)**:
  - `timing.ts` & `grid.ts`: Beat-addressed breath grid (default 60 BPM, 6 beats/bar = 12s breath). Each segment quantizes to whole breaths, and working sets prepend `entryBeats` for spoken walk-ins before the hold proper.
  - `cues.ts`: Compiles `PoseTrack` timelines (`announce`, `guide`, `set`, `segment`, `warn`).
  - `metronome.ts`: Web Audio lookahead scheduler (`start`, `stop`, `pause`, `resume`, `cue`, `setPhaseSource`).
  - `clips.ts` & `voiceclips.ts`: 384 pre-synthesized Opus voice clips in `public/voice/` with browser TTS fallback. `src/pacer/clips.test.ts` enforces 100% clip coverage for every string returned by `collectCueTexts()` in `src/pacer/cue-script.ts`.
- **Journal & Coach (`src/trainer/journal.ts`, `src/coach/prompt.ts`)**: `yoga-journal-v1` (version 1) stores `ClassRecord` history and supports post-class patching via `amendLastClass`.
- **Views (`src/views/`)**: `Pacer.tsx` (idle picker, settings `yoga-pacer-v1`, active posture card, done screen), `PacerClassMode.tsx` (dim-room full-screen breath ring + live 3D rig/sprite), `PoseDetail.tsx`, and `CoachDebrief.tsx`.

---

## Critical Invariants & Pitfalls

1. **Studio Voice Clips (`src/pacer/clips.test.ts`)**: Never modify existing spoken strings in `pose.setup`, `pose.cues`, `pose.breath`, or existing `seg.cue` texts. Reuse exact already-recorded strings `"Twenty-second savasana."` and `"Sit-up."` when adding `#24` Set 2's Savasana and Sit-up.
2. **Metronome Oscillator Counts (`src/pacer/metronome.test.ts`)**: Keep `createMetronome` engine default `breathAudio: 'ticks'` and keep `cue('end')` creating 3 oscillators total (1 per note).
3. **`clampSettings` Shape (`src/pacer/timing.test.ts`)**: Do NOT add extra keys to `PacerSettings` or `clampSettings`. Persist new pacer preferences inside `CuePrefs` in `yoga-pacer-v1`.
4. **Bridge Pairs (`src/pacer/figure.test.ts`, `figure-bridges.test.ts`)**: Keep `#25 spine-twisting` ending seated so `seated-kneeling` into `#26 kapalbhati` remains used.
5. **CSS Rules (`src/styles/android.test.ts`, `src/styles/contrast.test.ts`)**:
   - Zero hex (`#...`), `rgb(...)`, or `rgba(...)` literals in `src/views/*.css` or `src/components/*.css`. Use ONLY `var(--...)` from `src/styles/global.css` and `color-mix(in srgb, var(--...) ..., ...)`.
   - All `font-size` values `>= 12px`.
   - Respect `@media (prefers-reduced-motion: reduce)` and `48px` coarse-pointer targets.
6. **TypeScript Flags**: `verbatimModuleSyntax` (use `import type`), `noUnusedLocals`, `erasableSyntaxOnly` (union types, no `enum`).
7. **Content Voice**: Calm second-person teacher, original wording only (never reproduce copyrighted Bikram dialogue verbatim).

---

## Phase 1: Proprioceptive Alignment Schema & Data

### Files
- `src/data/types.ts`
- `src/data/alignment/poses-01-13.ts` (new)
- `src/data/alignment/poses-14-26.ts` (new)
- `src/data/alignment/index.ts` (new)
- `src/data/alignment/alignment.test.ts` (new)
- `src/data/poses/index.ts`

### Schema (`src/data/types.ts`)
```ts
export type BreathCadence = 'pranayama' | 'lengthen-deepen' | '80-20' | 'natural' | 'kapalbhati';

export interface ProprioceptiveAlignment {
  /** Base of support & weight distribution (e.g., four corners of standing foot, pelvic neutrality) */
  groundingAnchor: string;
  /** Spinal lengthening cue before entering a fold, twist, or backbend */
  axialExtension: string;
  /** Active opposing muscle contraction to safely release the target via reciprocal inhibition */
  antagonistEngagement: string;
  /** Clear distinction between productive muscular stretch/work and sharp joint compression */
  jointGuardrail: string;
}
```
Add optional `alignment?: ProprioceptiveAlignment` and `breathCadence?: BreathCadence` on `Pose`.

### `breathCadence` Mapping
- `'pranayama'`: `pranayama`
- `'kapalbhati'`: `kapalbhati`
- `'natural'`: `savasana`
- `'80-20'`: `awkward`, `eagle`, `standing-bow`, `balancing-stick`, `standing-separate-leg-head-to-knee`, `cobra`, `locust`, `full-locust`, `bow`, `camel`, `rabbit`
- `'lengthen-deepen'`: `half-moon`, `standing-head-to-knee`, `standing-separate-leg-stretching`, `triangle`, `tree`, `toe-stand`, `wind-removing`, `situp`, `fixed-firm`, `half-tortoise`, `head-to-knee-stretching`, `spine-twisting`

---

## Phase 2: Authentic Bikram 26+2 Pacing & Narration Alignment

### Files
- `src/data/segments/poses-01-07.ts`, `poses-08-13.ts`, `poses-14-19.ts`, `poses-20-26.ts`
- `src/data/poses/NN-*.ts` (`approxTotalSeconds` synced to exact segment sum)
- `src/pacer/cues.ts`
- `src/data/segments/segments.test.ts`
- `src/pacer/cues.test.ts`

### Authentic Hold Durations (excluding `entryBeats`)
| # | Pose ID | Segments (`seconds`) | `approxTotalSeconds` |
|---|---|---|---|
| 1 | `pranayama` | `120, 120` | `240` |
| 2 | `half-moon` | `60, 60, 36, 60, 36, 36, 24, 36` | `348` |
| 3 | `awkward` | `36, 36, 36, 24, 24, 24` | `180` |
| 4 | `eagle` | `36, 36, 24, 24` | `120` |
| 5 | `standing-head-to-knee` | `60, 60, 36, 36` | `192` |
| 6 | `standing-bow` | `60, 60, 36, 36` | `192` |
| 7 | `balancing-stick` | `12, 12, 12, 12` | `48` |
| 8 | `standing-separate-leg-stretching` | `60, 36` | `96` |
| 9 | `triangle` | `60, 60, 36, 36` | `192` |
| 10 | `standing-separate-leg-head-to-knee` | `48, 48, 36, 36` | `168` |
| 11 | `tree` | `48, 48` | `96` |
| 12 | `toe-stand` | `36, 36` | `72` |
| 13 | `savasana` | `120` | `120` |
| 14 | `wind-removing` | `24, 24, 24, 20, 24, 24, 24` | `164` |
| 15 | `situp` | `20, 15, 15` | `50` |
| 16 | `cobra` | `12, 20, 12, 20` | `64` |
| 17 | `locust` | `12, 12, 12, 20, 12, 12, 12, 20` | `112` |
| 18 | `full-locust` | `12, 20, 12, 20` | `64` |
| 19 | `bow` | `24, 20, 24, 20, 10` | `98` |
| 20 | `fixed-firm` | `48, 20, 10, 48, 20, 10` | `156` |
| 21 | `half-tortoise` | `35, 20, 10, 30, 20, 10` | `125` |
| 22 | `camel` | `40, 20, 10, 35, 20, 10` | `135` |
| 23 | `rabbit` | `35, 20, 10, 30, 20, 10` | `125` |
| 24 | `head-to-knee-stretching` | `40, 40, 40, 20, 10, 25, 25, 25, 20, 10` | `255` |
| 25 | `spine-twisting` | `36, 36` | `72` |
| 26 | `kapalbhati` | `66, 36` | `102` |

### Sequencer Changes (`src/pacer/cues.ts`)
- Add `chime?: 'rest' | 'set'` on `CueEvent`.
- Tag `boundaryCues` with `chime: 'rest'` when `segs[i].kind === 'rest'` and `chime: 'set'` for working transitions (`'set' | 'side' | 'breath'`), and fallback `'set'` events with `chime: 'set'`.
- Guard mid-hold coaching placement: disallow placing a coaching line within `Math.max(gap, barBeats + 4)` beats before an upcoming segment boundary cue (or on the final breath `k === n - 1` when `n - h0 >= 2` and a boundary cue closes `sp`), so coaching lines never talk over transition cues.

---

## Phase 3: Breath-Cadence Audio & Acoustic Transition Chimes

### Files
- `src/pacer/metronome.ts`
- `src/pacer/index.ts`
- `src/pacer/metronome.test.ts`

### Details
- Export `BreathAudioStyle = 'ticks' | 'swell' | 'off'` and `CueToneKind = 'warn' | 'change' | 'end' | 'rest' | 'set'`.
- Extend `MetronomeSettings` with `breathAudio?: BreathAudioStyle` (default `'ticks'`) and `cadence?: 'even' | 'lengthen-deepen' | '80-20'`.
- `'swell'`: warm low-harmonic breath wave on `b === 0` spanning ~75% of the bar (zero mid-bar ticks; pulse mode falls back to soft pulse blip; `'80-20'` buoyed pitch range).
- `'off'`: silent beat ticks while chimes and voice cues continue.
- `cue(kind)`:
  - `'rest'`: soft descending bowl interval (`329.63 Hz` → `246.94 Hz`, smooth 28ms attack, 0.7s decay, 1 osc/note).
  - `'set'`: soft ascending fifth (`293.66 Hz` → `440 Hz`, smooth 28ms attack, 0.65s decay, 1 osc/note).
  - `'change'` & `'end'`: softened attack (20–25ms), preserving 3 oscillators total on `'end'`.

---

## Phase 4: Post-Session Proprioceptive Check-In Store & Coach Prompt

### Files
- `src/trainer/journal.ts`
- `src/trainer/index.ts`
- `src/trainer/journal.test.ts`
- `src/coach/prompt.ts`
- `src/coach/prompt.test.ts`

### Details
- Add `CheckInTag = 'restricted' | 'unstable'` and `PoseCheckInNote { poseId: string; tag: CheckInTag; note: string }`.
- Extend `ClassRecord` with `checkIn?: PoseCheckInNote[]` (max 2) and `Journal` with `dismissedNotes?: Record<string, number>` (keeping `version: 1`).
- Sanitize both fields in `sanitize()`.
- Export `latestPoseNotes(journal)` and `dismissPoseNote(journal, poseId, now)`.
- Include recent `checkIn` notes in `journalLines()` inside `src/coach/prompt.ts`.

---

## Phase 5: UI Surfaces

### Files
- `src/views/ProprioceptiveCheckIn.tsx` & `src/views/ProprioceptiveCheckIn.css` (new)
- `src/views/Pacer.tsx` & `src/views/Pacer.css`
- `src/views/PacerClassMode.tsx` & `src/views/PacerClassMode.css`
- `src/views/PoseDetail.tsx` & `src/views/PoseDetail.css`
- `src/views/Pacer.lifecycle.test.tsx`

### UI Behaviors
1. **Uncluttered Active Alignment**: Show alignment cues ONLY during active working holds (`!entering && kind !== 'rest' && kind !== 'situp' && !hidden`). In `PacerClassMode`, show one quiet micro-cue at a time cycling across breaths (pinning any saved personal check-in note first).
2. **Breath Cadence Visuals**: `PacerClassMode` adapts ring scale (`data-cadence="80-20"` buoyed `0.91 → 1.0`) and phase guidance (`"80/20 · sip in"` / `"80/20 · steady out"` vs `"Inhale · lengthen"` / `"Exhale · deepen"`). `Pacer.tsx` includes `breathAudio`, `adaptiveCadence`, `transitionChimes`, `alignmentCues`, and `hideTimer` settings persisted in `yoga-pacer-v1`.
3. **Post-Session Check-In**: Rendered on `phase === 'done'` via `<ProprioceptiveCheckIn>`, saving up to 2 tagged poses + notes via `amendLastClass` + `saveJournal`. Active notes surface on the idle Practice card (with dismiss), in active posture holds, and on `PoseDetail`.

---

## Phase 6: Verification Commands

```sh
npx vitest run src/data/alignment/alignment.test.ts src/data/segments/segments.test.ts src/data/index.test.ts src/pacer/clips.test.ts src/pacer/cues.test.ts src/pacer/metronome.test.ts src/pacer/timing.test.ts src/pacer/figure.test.ts src/pacer/figure-bridges.test.ts src/trainer/journal.test.ts src/coach/prompt.test.ts src/views/Pacer.lifecycle.test.tsx src/views/PoseDetail.test.tsx src/styles/contrast.test.ts src/styles/android.test.ts
npm run lint
npm run build
```
