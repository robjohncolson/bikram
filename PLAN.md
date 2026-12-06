# PLAN.md — v2: Saturday Ritual Arc, Bikram Handoff & Dawn Solar Grounding

## 1. Context & Goal (Additive Upgrade on v1)

v1 (`src/qigong/`) is already implemented and working. **Do not rewrite or break v1 or existing `/bikram` and `/library` routes.**

v2 aligns the app with the actual weekly practice architecture:

1. **Weekday Muscle-Memory Rehearsal (Mon–Fri):** Short sober Qigong sessions in **Rehearsal Mode** so forms are learned by muscle memory before Saturday.
2. **Saturday 3:00 AM Sacramental Stack:**
   * **3:00 AM:** Threshold, hydration, and a ~35-min **Qigong Onset Warmup** in ultra-low-glare **Familiar Flow Mode**.
   * **3:45 AM:** Seamless handoff straight into the existing **80-min Bikram 26 & 2** routine (`/bikram`).
   * **5:15 AM:** Refuel, shower, and guitar bridge.
   * **Sunrise (auto-computed offline):** **Dawn Solar Grounding** — a 5–10 min eyes-free, singing-bowl-paced breathing session pairing retinal mitochondrial bioenergetics with sky-to-earth solar current grounding.
   * **Mid-Morning:** Walk & exploratory cognitive flow.
3. **Weekly State-Transfer Tracking:** Unified 7-day strip combining Qigong, Bikram, and Dawn Grounding alongside an optional emotional-tone tag to track post-divorce nervous-system shifts over time.

---

## 2. Domain & Storage Extensions (`src/qigong/types.ts`, `src/qigong/storage.ts`)

Extend existing types backwards-compatibly (all new fields optional so existing `localStorage` data loads cleanly):

```ts
export type PracticeStyleMode = 'rehearsal' | 'familiar-flow';

export type EmotionalTone =
  | 'processing'       // Heavy / grief-present
  | 'clearing'         // Releasing / shifting
  | 'open-steady'      // Grounded & permeable
  | 'autonomous-clear'; // Solar / self-directed clarity

export type SessionKind = 'qigong' | 'dawn-grounding';

// Add optional fields to QigongSessionLog:
// sessionKind?: SessionKind;       // default 'qigong'
// styleMode?: PracticeStyleMode;
// emotionalTone?: EmotionalTone;

export interface GeoCoords {
  lat: number;
  lon: number;
  label?: string;
}
```

* Persist user coordinates in `localStorage` under `qigong.location.v1`, defaulting to `{ lat: 42.5039, lon: -71.0723, label: 'Wakefield, MA' }`.
* Add a helper in `src/qigong/storage.ts` to read completed Bikram sessions from the existing local trainer journal (`src/trainer/journal.ts` storage key) so the 7-day strip can display Qigong + Bikram + Dawn markers together without duplicating data.

---

## 3. Feature 1: 3:00 AM Onset Preset & Seamless Bikram Handoff

### 3.1 New Course Preset (`src/qigong/course.ts`)
Add a dedicated preset module (or quick-launch sequence):
* **`m0-onset-warmup` — "3:00 AM Onset Warmup" (~35 min)**
  * **Forms:** `wuji-stance` (90s) → `shaking-nine-gates` → `knocking-door-of-life` → `hold-up-heavens` → `drawing-the-bow` → `separating-heaven-earth` → `wise-owl-gazes` → `swaying-head-tail` → `pulling-down-heavens` → `zhan-zhuang` (3m) → `sealing-the-qi`.
  * **Framing:** Designed to warm the spine, open the joints, and settle onset energy before transitioning into Bikram 26 & 2. Keep early stances slightly higher/softer and breathing smooth and unforced.

### 3.2 Qigong → Bikram Handoff (`src/qigong/SomaticDebrief.tsx`)
* Add a secondary primary CTA on `SomaticDebrief.tsx`: **"Save & Continue into 26 & 2"** which persists the Qigong log and navigates directly to `/bikram`.
* Add a subtle **"Skip Debrief → Start 26 & 2"** link at the top of the debrief for mornings when you want zero screen friction between Qigong and Bikram.

---

## 4. Feature 2: Offline Sunrise Calculator & Dawn Solar Grounding

### 4.1 Pure-Math Sunrise Calculator (`src/qigong/sunrise.ts`)
Implement a zero-dependency NOAA solar sunrise calculation:
* `getSunriseTime(date: Date, lat: number, lon: number): Date`
* `formatLocalTime(date: Date): string` (e.g., `"7:05 AM"`)
* Add unit tests in `src/qigong/__tests__/sunrise.test.ts` verifying reasonable December/June sunrise times for `42.5039, -71.0723`.

### 4.2 Dawn Solar Grounding View (`src/qigong/DawnGrounding.tsx`, route `/qigong/dawn`)
A 5–10 minute **eyes-free, audio-first** contemplative timer designed for standing outside at sunrise:
* **Duration Selector:** `5 min` | `8 min` | `10 min` (default `8 min`).
* **Audio Pacing:** Uses `QigongAudioEngine` singing bowls & soft breath chimes (default 5.5s inhale / 6.5s exhale):
  * *Inhale cue:* Draw warm dawn light through the visual field and crown.
  * *Exhale cue:* Descend warmth through throat → heart → **Lower Dan Tian** → root through **Yong Quan** (soles) into the earth.
* **Screen-Off / Low-Glare Friendly:** Uses `wakelock.ts`, huge soft amber breath halo, and minimal controls so you can pocket the phone or glance without harsh glare.
* **Collapsible Dual-Lens Card** (read before stepping outside):
  * **Bioenergetic Lens:** Low-angle dawn light is enriched in deep red (600–750 nm) and near-infrared (750–1100 nm) wavelengths. Retinal mitochondria absorb these photons at cytochrome c oxidase (Complex IV), dissociating inhibitory nitric oxide (NO), restoring electron flow, boosting ATP synthesis, and anchoring circadian signaling.
  * **Esoteric / Alchemical Lens:** Dawn (*sandhya*) delivers clean Solar Current (*Yang Qi* / *Surya*). Pairing soft eastern gaze with grounded barefoot/rooted breath closes the sky-to-earth polarity circuit—anchoring solar fire in the Lower Dan Tian and embodying Hermetic *Citrinitas* (dawning into autonomous clarity).
* **Completion:** Logs a `sessionKind: 'dawn-grounding'` entry to `localStorage` with a 1-tap Emotional Tone check-in and returns to `/`.

---

## 5. Feature 3: Saturday Ritual Arc Card (`src/qigong/SaturdayArcCard.tsx`)

Render a calm, collapsible **Saturday Ritual Arc** card on `QigongHome.tsx` directly beneath the 7-day state-transfer strip:

* **Timeline Rows (with 1-click launchers):**
  1. `3:00 AM` — **Threshold, Hydration & Qigong Onset** → Launches `m0-onset-warmup` in `familiar-flow` mode.
  2. `3:45 AM` — **80-min Bikram 26 & 2** → Navigates to `/bikram`.
  3. `5:15 AM` — **Refuel, Shower & Guitar Bridge** *(informational milestone)*.
  4. `{computedSunrise}` (e.g., `7:05 AM`) — **Dawn Solar Grounding** → Navigates to `/qigong/dawn`. *(Includes a small gear/edit toggle to update Lat/Lon offline).*
  5. `Mid-Morning` — **Walk & Exploratory Flow** *(informational milestone)*.
* **Collapsible 3 AM Prep Checklist** (stored in session/local state, resettable):
  * Water + electrolytes upon waking
  * Diluted OJ + dissolved gelatin + vitamin C
  * Buffer aspirin & TTFD (B1) with light food (avoid on raw empty stomach)
  * Warm layers ready for sunrise walk

---

## 6. Feature 4: Weekday Rehearsal vs. 3 AM Familiar Flow Mode

Add a `PracticeStyleMode` toggle (`'rehearsal' | 'familiar-flow'`) in `ThresholdModal.tsx` and live-toggleable inside `QigongPlayer.tsx`:

* **Weekday Rehearsal (`rehearsal`):**
  * Shows full form title, Pinyin, meridian tags, rep counter, and full `somaticCue` + `baselineRecallCue`.
  * Defaults audio to `chimes-and-sparse-voice`.
* **3 AM Familiar Flow (`familiar-flow`):**
  * Defaults audio to `chimes-only` (no spoken narration).
  * Ultra-minimal HUD: dims chrome to 35% opacity, hides meridian tags/extra text, shows only the 3D rig, soft amber breath halo, and a single quiet line for form name.
  * Displays a gentle pre-session reminder: *"Keep stances softer than usual; keep breath smooth and unforced."*

---

## 7. Feature 5: Unified Weekly Strip & Emotional Tone Tag

1. **Emotional Tone Tag (`SomaticDebrief.tsx`):**
   * Add a 1-tap pill row for `emotionalTone`:
     * `Processing / Heavy`
     * `Clearing`
     * `Open & Steady`
     * `Autonomous & Clear`
2. **Unified 7-Day State-Transfer Strip (`QigongHome.tsx`):**
   * For each of the last 7 days, show compact dot/pill indicators for:
     * **Sacramental Anchor** (amber glow)
     * **Qigong** (gold dot)
     * **Bikram 26 & 2** (sage/teal dot — read from existing trainer journal)
     * **Dawn Grounding** (warm rose/sunrise dot)

---

## 8. Phased Implementation Plan (For DeepSeek 4.1 Flash)

Execute in order, verifying `npm run build` after each phase:

### Phase 1: Types, Storage & Sunrise Math
* Update `src/qigong/types.ts` and `src/qigong/storage.ts` (optional new fields, location persistence, Bikram journal reader helper).
* Create `src/qigong/sunrise.ts` (pure-math NOAA sunrise calculator) and `src/qigong/__tests__/sunrise.test.ts`.

### Phase 2: Onset Warmup Preset & Practice Style Modes
* Add `m0-onset-warmup` to `src/qigong/course.ts`.
* Wire `PracticeStyleMode` (`rehearsal` vs. `familiar-flow`) into `ThresholdModal.tsx` and `QigongPlayer.tsx`.

### Phase 3: Dawn Solar Grounding View & Bikram Handoff
* Create `src/qigong/DawnGrounding.tsx` and register route `/qigong/dawn`.
* Update `SomaticDebrief.tsx` with the 1-tap `EmotionalTone` selector and the **"Save & Continue into 26 & 2"** handoff button.

### Phase 4: Saturday Ritual Arc Card & Unified 7-Day Strip
* Create `src/qigong/SaturdayArcCard.tsx` with auto-computed sunrise, 1-click launchers, and collapsible 3 AM prep checklist.
* Integrate `SaturdayArcCard` and the unified Qigong + Bikram + Dawn indicators into `QigongHome.tsx`.

### Phase 5: Verification
* Run `npm run build` and `npm test` (confirming zero regressions in Bikram, Library, Rig, and v1 Qigong tests, plus passing `sunrise.test.ts`).
* Manually verify:
  1. `/` displays the unified 7-day strip and collapsible Saturday Ritual Arc with today's computed sunrise.
  2. Launching `3:00 AM Onset Warmup` defaults to `familiar-flow` (chimes-only, dimmed minimal HUD) and offers **"Save & Continue into 26 & 2"** on completion.
  3. `/qigong/dawn` plays singing-bowl breath pacing, toggles the Dual-Lens card, and logs a `dawn-grounding` session that appears on the 7-day strip.