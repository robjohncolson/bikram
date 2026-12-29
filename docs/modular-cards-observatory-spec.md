# Spec — Modular 26-Card Deck & Observatory Telemetry (2026-12-29)

Shift the primary practice experience from a monolithic 90-minute class sequencer (and mid-pose "hard pose" flagging) to a **modular deck of 26 posture cards** built for low-executive-function, piecewise practice — paired with **strictly observatory** heart-rate (Powerbeats Pro 2 via Web Bluetooth) and acoustic breath tracking stored offline in IndexedDB.

## Context & Core Motivation

Real-world practice (especially on weekends) often follows a **grease-the-groove / ladder accumulation** rhythm:

1. Do card `#1` → check out and do real life.
2. Come back → do `#1`, `#2` → check out.
3. Come back → do `#1`, `#2`, `#3` → check out.
4. On any given day, some cards get hit multiple times while others are never reached.

The existing engine (`src/pacer/programs.ts`, `src/pacer/timeline.ts`, `src/pacer/grid.ts`) already compiles arbitrary subsets of poses with exact breath-grid quantization. Only the outer UI and session lifecycle assume an all-or-nothing class flow or mid-effort self-evaluation.

### Non-Negotiable Design Principles

- **Zero upfront commitment:** Tap one card and start immediately. Never require assembling a playlist or committing to 90 minutes before moving.
- **Zero guilt, zero streaks:** Track what was touched (tally dots and gentle recency patina), never "incomplete classes" or broken streaks.
- **Observatory, never prescriptive:** Heart rate and breath counts are recorded as calm field notes tied to each card hit — never targets ("get HR to X"), alerts, or red/green pass-fail grades.
- **100% offline-first PWA:** All hit logs, biometric traces, and acoustic processing stay on-device in IndexedDB with zero required backend. Sensors degrade silently when unavailable or unpaired.
- **Low executive function:** Walking away or locking the phone after a card is a valid, completed practice session — not an aborted class.

---

## 1. Architectural Shift & What Retires

| Current Piece | Role Today | New Role |
| --- | --- | --- |
| `src/views/Practice.tsx` | Threshold screen for `FULL_CLASS` / `SHORT_CLASS`, owns flagging & remedial state | Refactored into **Today's Deck** (`01`–`26` cards) + card/ladder launcher, still reusing `ClassAudioEngine`, `StudioStage`, and `PoseMotion` |
| `src/views/StudioStage.tsx` | Active playback UI with pose ring, captions, 3D rig, and flag button | Remove mid-pose flag affordance; keep clean stage with subtle optional sensor status dots (HR BPM / mic signal indicator) and post-card fork |
| `src/pacer/programs.ts` | Defines `FULL_CLASS` and `SHORT_CLASS` (`ClassProgram`) | Add tiny pure builders (`sequenceFromProgram(startOrder, sets)` and `ladderProgram(upToOrder, sets)`); demote `FULL_CLASS` / `SHORT_CLASS` to secondary "Play all" actions |
| `src/pacer/timeline.ts` | Compiles `ClassProgram` → `ClassTimeline` with `TimelineSegment[]` and `TimelineEvent[]` | Unchanged core; reused directly for continuous-from-card and `1..N` ladder runs, and serves as the authoritative timestamp reference for HR sampling and breath comparison |
| `src/pacer/grid.ts` | Quantizes segments into exact whole breaths (`breathBeats`, `quantizeBeats`, `poseBarBeats`) | Unchanged core; provides the "recommended" breath counts paired against observed acoustic breath events |
| `src/remedial/`, `src/data/remedial/`, `src/data/rig/remedial/`, & `api/remedial.ts` | Mid-pose hard-pose flagging → AI remedial prescription loop | **Removed** completely (clean deletion across UI, state, types, rig vault, and serverless endpoint) |
| `src/navigation.ts` | Tracks `program` & `from` query params; blocks navigation while active | Extend query handling for `?card=N` / `?ladder=N` / `?sets=1\|2`; relax `shouldBlockClassNavigation` so completed cards and quick exits never feel trapped |
| `src/App.tsx` | Routes `/`, `/sequence`, `/pose/:id`, lazy `/editor` | Add lazy, unlisted `/sensors` diagnostic workbench route (same pattern as `/editor`) |

---

## 2. Phase 1 — Modular 26-Card Deck & Ladder Flow

### 2.1 Serene Threshold & Quiet 26-Pip Stamp Bar (`/` home screen)

Keep `/` as the calm, centered breathing disc with the live 3D figure, **defaulting always to Pose #1 (`Pranayama`)**, zero wall of cards, and zero sensory overload:

- **One prominent `Begin` button:** Always starts from `#1` by default (or the chosen pose/ladder when explicitly selected via `Jump to pose` or URL query), flowing naturally in canonical order and auto-logging every completed card to IndexedDB.
- **Quiet 26-pip sequence stamp bar:** A single minimalist row of 26 pips showing which cards were touched and how often (`0`, `1`, `2`, `3+` hits) over the active window (`Today` or `Rolling 7 days`), without text clutter or broken-streak guilt.
- **Collapsed-by-default drawers:**
  - **`Jump to pose`** — compact list of `#01`–`#26` to start from any pose, launch a `1 → N` ladder, open its `Guide` (`/pose/:id`), or run `Short class`.
  - **`Audio & pace`** — holds `2 sets` (default) / `1 set`, `Today` / `7 days` stamp window, breath pace (`6 · 6` / `4 · 4`), breath sound, narration, volume, and JSON backup export/import.
- *(Removed: "Deal me one" wildcard button and expanded 26-card landing grid — both added unnecessary cognitive load.)*

### 2.2 Low-Executive-Function Actions

- **Tap any card → continuous flow from `#K`:** Compiles `sequenceFromProgram(K, sets)` and launches straight into `StudioStage` with the existing `ClassAudioEngine`, `PoseMotion`/3D rig, and breath pacer. As soon as `#K` finishes, its `CardHit` record is **auto-saved immediately** to IndexedDB and — **without any tap** — playback **proceeds automatically into `#K+1`, `#K+2`, ... in canonical Bikram order**.
- **"Check out" anytime (zero guilt):** Tapping **Check out** immediately stops playback and returns to Today's Deck with zero confirmation dialog. Locking the screen or leaving after a card finishes keeps every completed card hit saved.
- **"Run 1 → N" ladder shortcut:** A subtle secondary control on each card (`1 → N` for `#2`–`#26`). Compiles `ladderProgram(N, sets)` (respecting the chosen `2`/`1` set toggle), auto-logs each pose as it completes, and ends cleanly after card `N` (skipping closing savasana for partial ladders) with **`Back to deck`** and **`Continue to #N+1`**.

### 2.3 Untouched Cards (Non-Nagging Affordances)

- **Coverage window toggle (inside `Audio & pace`):** Switch the 26-pip stamp bar between **Today** and **Rolling 7 Days**, so piecemeal weekend sessions feel cumulative rather than resetting every midnight.
- **Subtle pip contrast:** Hit pips rise and warm in ember; untouched pips remain quiet until reached.
- **Default `#1` with optional skip:** Always starts cleanly at `#1` (`Pranayama`), with `Jump to pose` (collapsed by default) to start at any pose or run a `1 → N` ladder.

### 2.4 Route & Query Design

- `/` — Today's Deck (and active stage when a card/ladder is running).
- `/sequence` — Existing full sequence overview (unchanged).
- `/pose/:id` — Existing posture detail page (unchanged; link to launch that single card directly).
- Deep links (parsed by `practiceQuery` in `src/navigation.ts`):
  - `/?card=3` — Launch/focus card `3` (e.g., `?card=3&sets=1`).
  - `/?ladder=3` — Launch `1 → 3` ladder run (e.g., `?ladder=3&sets=1`).
  - Existing `?program=short` / `?from=N` remain supported for backward compatibility.
- `/sensors` — Unlisted, lazy-loaded hardware & audio diagnostic workbench (§3).

---

## 3. Phase 2 — Hardware & Audio Diagnostic Spike (`/sensors`)

Before wiring sensor telemetry into the main practice UI, build a small, unlisted lazy-loaded route `/sensors` (mirroring the `/editor` pattern in `src/App.tsx` so it stays out of main navigation and the landing bundle). Its sole job is to verify **two real-world unknowns** on the target Android phone + Powerbeats Pro 2.

### 3.1 BLE Heart Rate Verification (Powerbeats Pro 2 on Android)

- **Platform prerequisite to surface in UI:** On Android, the Powerbeats Pro 2 heart-rate monitor requires a **separate BLE pairing step from Bluetooth audio**:
  1. Enable heart rate monitoring in the Beats app on Android.
  2. Put the HRM sensor into broadcast/pairing mode so third-party BLE clients can discover it.
- **Web Bluetooth API (Chrome on Android):**
  ```ts
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: ['heart_rate'] }], // UUID 0x180D
  });
  ```
  Subscribe to notifications on the **Heart Rate Measurement characteristic (`0x2A37`)**.
- **Packet parser & raw packet log:** Decode the standard Bluetooth GATT `0x2A37` `DataView`:
  - `flags = dv.getUint8(0)`
  - Bit 0 (`flags & 0x01`): `0` = uint8 BPM at byte 1; `1` = uint16 LE BPM at bytes 1–2.
  - Bits 1–2 (`(flags >> 1) & 0x03`): sensor contact status (unsupported / not detected / detected).
  - Bit 3 (`flags & 0x08`): energy expended present (uint16 LE, skip 2 bytes when reading RR).
  - Bit 4 (`flags & 0x10`): **RR-interval values present** (one or more uint16 LE values in `1/1024 s` units).
- **Questions `/sensors` must answer:**
  1. Does Chrome on Android reliably discover and connect to the Powerbeats Pro 2 HRM while A2DP audio is actively playing?
  2. Does the sensor set `flags & 0x10` (emit raw RR intervals, unlocking heart-rate variability / respiratory sinus arrhythmia analysis), or only smoothed BPM?
  3. What is the notification cadence (~1 Hz)?
  4. How does `gattserverdisconnected` behave across Android screen lock / Wake Lock and returning from a real-life checkout?

### 3.2 Acoustic Breath & Bluetooth Audio Routing Verification

- **The Android Bluetooth Mic Trap (A2DP vs. HFP/SCO):** If the browser opens the *earbud* microphone while playing cues through the same Powerbeats Pro 2, Android switches Bluetooth profiles from stereo media (`A2DP`) to hands-free call mode (`HFP/SCO`), which severely degrades audio quality and turns on voice noise-suppression that actively filters out breathing sounds.
- **Required routing test:**
  1. Enumerate audio inputs via `navigator.mediaDevices.enumerateDevices()` (after an initial permission prompt to reveal labels).
  2. Explicitly select the **phone's built-in microphone** (`deviceId: { exact: ... }`) rather than the Bluetooth headset input, with raw DSP flags disabled:
     ```ts
     navigator.mediaDevices.getUserMedia({
       audio: {
         deviceId: { exact: builtInMicId },
         echoCancellation: false,
         noiseSuppression: false,
         autoGainControl: false,
       },
     });
     ```
  3. Play a sample voice cue and breath tick over the Powerbeats Pro 2 while capturing from the phone mic on the floor/mat.
- **Questions `/sensors` must answer:**
  1. Does Android keep Powerbeats Pro 2 in A2DP media mode while capturing from the built-in phone mic?
  2. Confirm near-zero audio cue bleed into the phone mic when wearing earbuds.
  3. Measure ambient room SNR and live bandpass envelope levels during quiet breathing, Pranayama, Ujjayi, and Kapalbhati pulse breath.
  4. Export a short raw diagnostic log (JSON) if threshold tuning is needed later.

---

## 4. Phase 3 — Observatory Heart Rate Engine (`src/sensors/heartRate.ts`)

An optional, standalone module with zero coupling to required practice flows.

### 4.1 Behavior & Lifecycle

- Feature-detect `navigator.bluetooth`; expose a simple status union: `'unsupported' | 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error'`.
- Remember last-paired device name for UI hints; handle `gattserverdisconnected` with gentle exponential backoff while a card is active (never blocks or pauses the pose timer).
- **1 Hz synchronized sampling:** When a sample arrives (or via a 1 Hz latch while active), stamp it with `elapsedSec` from `ClassAudioEngine.currentSeconds()` so every HR point maps precisely onto `TimelineSegment` boundaries (`entry`, `hold`, `second set`, `rest/savasana`).
- **Conditional RR intervals:** If `flags & 0x10` is present, store raw `rrMs: number[]` per notification so future observatory views can visualize beat-to-beat variation / respiratory sinus arrhythmia (RSA: HR gently rising on inhale, falling on exhale) directly in the trace — without requiring the microphone.

### 4.2 Descriptive Derived Summary (`HeartRateSummary`)

Computed purely descriptively when a `CardHit` finishes:
- `startBpm`: first valid reading in the card (or median of first 3s).
- `peakBpm`: highest BPM recorded during the card.
- `minBpm`: lowest BPM recorded during the card.
- `endBpm`: last valid reading in the card.
- `recoveryDropBpm`: optional drop measured during rest/savasana segments (`peakBeforeRest - minInRest`), when the card includes a rest segment.
- `sampleCount` & `hasRrIntervals`.
- `contactQuality`: `'good' | 'intermittent' | 'poor'` based on sensor contact bits and dropped seconds.

---

## 5. Phase 4 — Acoustic Breath Listener (`src/sensors/breathListener.ts` + `AudioWorklet`)

A fully local Web Audio pipeline that listens for breaths and records them alongside the recommended breath grid. **No audio is ever uploaded or permanently saved** — only lightweight timestamped breath events and summary metadata.

### 5.1 Signal Pipeline (`AudioWorklet`)

1. **Input selection:** Prefer the phone's built-in microphone (same `deviceId` logic proven in `/sensors`) with `echoCancellation: false`, `noiseSuppression: false`, and `autoGainControl: false`.
2. **Noise-floor calibration:** First `2–3 s` of each session/card measures the room's ambient baseline, followed by a slow-moving adaptive floor so a radiator/fan turning on mid-practice does not flood the detector.
3. **Mode-aware filtering:**
   - **Standard breathing (Pranayama, nasal/Ujjayi holds):** Bandpass filter around `300–2500 Hz` (breath turbulence band), smoothed RMS envelope, hysteresis dual-threshold peak detection (enter above `high`, exit below `low`).
   - **Pulse breathing (Kapalbhati):** Short-window transient/burst detector tuned for rapid sharp exhales.
4. **Pose-aware refractory period:** Derived from the active `TimelineSegment` (`breathSec` / `pacer` mode):
   - Normal holds: minimum cycle spacing ~`2.5 s` (or ~`0.45 * segment.breathSec`, whichever is safer against double-counting inhale+exhale as two cycles).
   - Kapalbhati pulse mode: minimum spacing ~`0.45–0.5 s`.
5. **Optional cue-gating (speaker fallback):** When practicing *without* earbuds (voice cues coming out of phone speakers), consult `ClassTimeline.events` (`atSec..endSec`) to softly gate detection during spoken cue windows so the coach voice is not counted as a breath. Earbud sessions skip gating because there is no bleed.

### 5.2 Pairing Against Recommended Grid & Honest Reporting

For each `TimelineSegment`, `src/pacer/grid.ts` and `src/pacer/timeline.ts` already supply:
- `breaths` (recommended whole-breath count for that segment)
- `breathSec` (expected seconds per cycle)
- `phase` (`'inhale' | 'exhale' | 'pulse'`)

Observed events are stored per card and matched per segment using **honest, observational language**:
- Readout format: `~7 breaths heard · grid 8` (never a red X or "missed 1 breath").
- Confidence level: `'clear' | 'faint' | 'noisy'`, derived from SNR margin above the adaptive noise floor and stability of ambient background noise.
- Subtle live indicator in `StudioStage`: a tiny quiet pulsing dot or minimal amplitude bar so the user can tell at a glance whether the mic is actually hearing them — without distracting numbers.

---

## 6. Phase 5 — Offline Storage (IndexedDB) & The "Card Trace" UI

Move session telemetry out of `localStorage` into **IndexedDB** (`src/storage/practiceDb.ts`) so months of 1 Hz heart-rate curves, breath timestamps, and daily card hits stay fast, durable, and 100% offline.

### 6.1 Data Model (`src/storage/practiceDb.ts`)

Uses `import type` and union string literals (no TypeScript `enum`, matching `erasableSyntaxOnly` and `verbatimModuleSyntax`).

```ts
export type ConfidenceLevel = 'clear' | 'faint' | 'noisy';
export type ContactQuality = 'good' | 'intermittent' | 'poor';
export type HrSensorStatus =
  | 'unsupported'
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface SegmentSnapshot {
  index: number;
  label: string;
  kind: 'entry' | 'hold' | 'rest' | 'transition' | string; // aligns with PoseSegment['kind']
  startSec: number; // relative to card start (0)
  endSec: number;
  recommendedBreaths: number;
  breathSec: number;
  isPulse: boolean;
}

export interface HeartRateSample {
  tSec: number; // elapsed seconds relative to card start
  bpm: number;
  contact?: boolean;
  rrMs?: number[]; // present only if sensor emits 0x2A37 RR intervals
}

export interface HeartRateSummary {
  startBpm: number;
  peakBpm: number;
  minBpm: number;
  endBpm: number;
  recoveryDropBpm?: number;
  sampleCount: number;
  hasRrIntervals: boolean;
  contactQuality: ContactQuality;
}

export interface BreathEvent {
  tSec: number; // elapsed seconds relative to card start
  segmentIndex: number;
  kind: 'cycle' | 'pulse';
  confidence: ConfidenceLevel;
  snrDb?: number;
}

export interface BreathSummary {
  heardCount: number;
  recommendedCount: number;
  confidence: ConfidenceLevel;
  micSource: 'built-in' | 'default' | 'unknown';
  cueGated: boolean;
}

export interface CardHit {
  id: string; // UUID or timestamp+poseId
  runId: string; // groups poses completed in one continuous ladder / Next chain
  dateKey: string; // local YYYY-MM-DD for fast deck tallying
  startedAt: number; // epoch ms
  completedAt: number; // epoch ms
  durationSec: number;
  poseId: string;
  poseOrder: number; // 1..26
  sets: 1 | 2;
  pace: 6 | 4;
  mode: 'single' | 'ladder' | 'class';
  segments: SegmentSnapshot[];
  hrSamples?: HeartRateSample[];
  hrSummary?: HeartRateSummary;
  breathEvents?: BreathEvent[];
  breathSummary?: BreathSummary;
}
```

#### IndexedDB Schema
- **Database name:** `bikram-observatory-v1`
- **Object store:** `cardHits` (`keyPath: 'id'`)
  - Index `byDateKey` (`dateKey`) — instant loading of Today's Deck and Rolling 7-Day coverage.
  - Index `byPoseId` (`poseId`) — instant loading of a card's full history stack.
  - Index `byStartedAt` (`startedAt`) — chronological ordering and range queries.
- **Settings store (optional):** Keep lightweight UI prefs (`pace`, `sets`, `breathAudio`, `volume`, `muted`, `coverageWindow`) in `localStorage` as today; keep historical telemetry exclusively in IndexedDB.
- **Export / Import:** One-click JSON export (and validated import) of all `cardHits` for backups or external analysis in notebooks/scripts.

### 6.2 The "Card Trace" Component

A compact, quiet SVG strip rendered on the back/detail drawer of a card (and optionally previewed right on the Post-Card Fork):

- **Background shading:** Subtle vertical bands marking `Set 1`, `Rest / Savasana`, and `Set 2` using `SegmentSnapshot` boundaries.
- **Top trace (HR):** Smooth SVG polyline of `hrSamples` scaled calmly to the card's range (plus faint baseline grid).
- **Bottom ticks (Breath):** Observed `breathEvents` ticks plotted directly above faint reference ticks representing the recommended `TimelineSegment` breath grid.
- **One-line observatory caption:**
  > `Hit #3 · 2:14 PM · ~7/8 breaths · HR 82 → 116 → 89 bpm`
- **Graceful partial states:** Renders cleanly with *only* a timestamp (no sensors), *only* HR, *only* breaths, or both.

### 6.3 Two Observatory Views

1. **Per-Card Stack:** Tap a card's history/trace affordance to see all hits of that posture stacked vertically — either for today (comparing Hit #1 cold at 9 AM vs. Hit #3 warm at 2 PM) or over recent weeks.
2. **Day / 7-Day Coverage:** The Today's Deck view itself doubles as a calm heatmap (toggleable `Today` / `7 days`) showing which cards were touched and how often, with zero streak counters or warnings.

---

## 7. Engineering Ground Rules & Phased Delivery

### Repo Conventions to Preserve
- Strict TypeScript rules in `tsconfig.app.json`: `verbatimModuleSyntax`, `noUnusedLocals`, `erasableSyntaxOnly` (use `import type`, no `enum`s).
- Colors exclusively through CSS custom properties in `src/styles/global.css` (respecting both themes and existing contrast tests in `src/styles/contrast.test.ts`).
- Views import only from module barrels (`src/data/index.ts`, `src/pacer/index.ts`, `src/rig/index.ts`, plus new `src/sensors/index.ts` and `src/storage/index.ts`).
- Existing Android/mobile styling expectations (`src/styles/android.test.ts`) and Wake Lock lifecycle stay intact.
- Keep verification green at every phase: `npm test`, `npx tsc -b`, `npm run lint`, and `npm run build`.

### Recommended Phased Order

1. **Phase 1 — Modular 26-Card Deck & IndexedDB Hit Logging** *(starting point)*
   - Remove `src/remedial/`, `src/data/remedial/`, `src/data/rig/remedial/`, and `api/remedial.ts` completely, and strip flagging/remedial UI from `Practice.tsx` and `StudioStage.tsx`.
   - Build `src/storage/practiceDb.ts` (even before sensors attach), `sequenceFromProgram` / `ladderProgram` in `src/pacer/programs.ts`, Today's Deck in `src/views/Practice.tsx` (defaulting to **2 sets**, auto-advancing without a tap, instant `Check out`), `Run 1 → N`, `Deal me one`, and JSON export/import.
2. **Phase 2 — `/sensors` Diagnostic Spike**
   - Verify Powerbeats Pro 2 Web Bluetooth discovery, `0x2A37` packet format (especially RR-interval availability), and built-in phone mic capture alongside A2DP earbud playback on real Android hardware.
3. **Phase 3 — Heart Rate Observatory Integration**
   - Implement `src/sensors/heartRate.ts`, optional Connect HR toggle on the deck/stage, 1 Hz timeline-synced sampling, and `HeartRateSummary` persistence into `CardHit`.
4. **Phase 4 — Acoustic Breath Listener Integration**
   - Implement `src/sensors/breathListener.ts` + `AudioWorklet`, noise-floor calibration, mode-aware detection (standard vs. Kapalbhati), optional cue-gating for speaker mode, and `BreathSummary` persistence into `CardHit`.
5. **Phase 5 — Card Trace & Observatory History Views**
   - Build the SVG Card Trace component, Per-Card Stack view (overlay/stack repeat hits), and Day / 7-Day coverage patina refinement.

*(Note: Phase 1 and Phase 2 have zero dependency on each other and can be tackled in either order or in parallel.)*

---

## 8. Settled Decisions (2026-12-29)

1. **Retiring `src/remedial/` and `api/remedial.ts`:** **Settled — Remove completely** (including `src/data/remedial/`, `src/data/rig/remedial/`, and all flagging/remedial UI and types).
2. **Default set count per card:** **Settled — 2 sets** (studio default), with a quick `1 set` toggle on Today's Deck.
3. **Post-Card progression without a tap:** **Settled — Auto-advance in canonical Bikram sequence.** Finishing a card immediately saves its `CardHit` and proceeds to `#N+1` without requiring a tap; tapping **Check out** returns straight to Today's Deck with no confirmation dialog.
4. **Starting point:** **Settled — Phase 1 (26-Card Deck + IndexedDB logging) first**, followed by the `/sensors` Android hardware spike.
