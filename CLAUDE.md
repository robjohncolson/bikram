# 26 & 2 — hot yoga sequence guide

A web guide + memory trainer for the classic Bikram hot yoga sequence
(26 numbered items = 24 postures + 2 breathing exercises), with per-posture
chakra links and muscle-group work.

## Stack

Vite + React 19 + TypeScript + react-router-dom v7. Plain CSS with design
tokens — no CSS framework, no other runtime deps. `npm run dev` / `npm run build`
(build runs `tsc -b` first).

## Architecture

- `src/practice/` — guided practice for ALL 56 library postures, separate from
  the 26 & 2 pacer. Public surface `index.ts`; `profiles.ts` explicitly binds
  hold durations to rig stages, including sides/crossings, entry preparations,
  and the non-looping finish of lotus sheets. `compiler.ts` preserves every
  library instruction and intermediate stage; unanimated exits are manual
  checkpoints. `player.ts` is the pure progression reducer, with natural
  breathing, manual/automatic steps, pause on background/stalls, and exact
  occurrence progress. Great Seal holds are always self-paced. `speech.ts`
  waits for device narration to finish and cancels on interruption. Drafts
  and history have separate versioned keys; practice days join the existing
  journal without invented numbered spans. `views/LibraryPractice.tsx` at
  `/practice/library` is a lazy builder/player; `?pose=<library-id>` selects
  one posture. All library cards/pages and the idle Practice home link there.
  See `docs/library-practice.md` for the authoring and playback contract.
- `src/data/` is the source of truth; views import ONLY from `src/data/index.ts`
  (the access layer), never from pose files directly.
  - `types.ts` — the `Pose`/`Chakra`/`MuscleGroup` contracts, fully documented.
  - `poses/NN-<id>.ts` — one file per sequence item, assembled in class order by
    `poses/index.ts`. To match a studio variant, edit that index (keep `order`
    fields in sync).
  - `figures/` — line-art SVG strings (pose id → inner SVG, 0 0 100 100 viewBox,
    `currentColor` strokes), merged onto poses by `poses/index.ts`. Authored
    separately from content on purpose.
  - `chakras.ts` / `muscles.ts` — reference data; their `id` unions in `types.ts`
    are the contract used by pose data and the BodyMap regions.
- `src/views/` — one file pair per route. PRACTICE-FIRST (Robert,
  2026-09-30; nav `src/navigation.ts`): Pacer is Practice (`/`; `/pace`
  redirects keeping its query; one stable instance, selection queries
  apply only while idle), Timeline is Sequence (`/sequence`), Library
  (`/library`) and LibraryPose (`/library/:id`) — both lazy routes (see
  `src/data/library/`), and More▾ holds Explore
  (`/explore?lens=chakra|muscle&id=…`) and Today (`/today`, the opt-in
  Moon-days lens). PoseDetail (`/pose/:id`) shows ONE live figure beside
  its steps, then In class / Your body / Chakras / Cautions, the classical
  form in a closed `<details>`. STUDY (`src/features.ts`, false): the
  memory trainer — Trainer (`/train`), KnowledgeMap (`/train/map`),
  drills, rehearsal and its recall debrief — is hidden, not deleted; with
  it off nothing links there and nothing reads or migrates the trainer
  store (the coach prompt drops its memory section). Flip it to restore.
- `src/pacer/` — the breath-pacer engine (views import only from its
  `index.ts`). `timing.ts` is pure math (settings clamp, phase/beat
  conversions, presets; unit-tested); `metronome.ts` wraps Web Audio with
  lookahead scheduling — bars alternate inhale/exhale (even/odd), 1-beat
  bars are Kapalbhati-style pulse mode. Default 60 BPM × 6-beat bars =
  the Pranayama six-count (5 breaths/min; beats land on seconds). Views
  never touch Web Audio directly. Settings persist in `yoga-pacer-v1`.
  `grid.ts` is the BREATH GRID: a bar is one phase (the user's count, or
  a posture's `pacer` override), a breath is two bars (one beat in pulse
  mode), and every segment is quantised to whole breaths
  (`quantizeBeats`; `poseGridSeconds` is the honest posture length, so
  a class is a fixed number of breaths and every segment opens on an
  inhale). Every SET gets an ENTRY before its hold (`SegSpan.entryBeats`):
  a first set's announce plus its walk-in lines, one line a BAR (a
  teacher's pace), rounded up to whole breaths; a later set one breath;
  rests and sit-ups none. The authored `seconds` are the hold proper, so
  "Twenty-second savasana" never lands the moment you arrive, and the
  full class compiles to ≈87 min + the 2-min closing — the real 90.
  `classMinutes` (from compiled tracks) is the honest length everywhere;
  `programMinutes` is only the grid estimate. `cues.ts` is the class-cue
  sequencer: compiles each posture
  into beat-addressed events (announce / guide / set / segment / warn;
  pure, tested) ON THE GRID — the announce and every guide land on the
  start of an inhale; a segment's change cue lands on the start of the
  LAST EXHALE of the segment it closes (move on that exhale, new hold
  begins with an inhale). Setup steps are bucketed by the segment they
  describe (`walkInBuckets`, via `segmentPhrase`/`mentionsPhrase`: Half
  Moon's backbend step plays in the backbend segment) and coaching lines
  only play in segments they fit (`lineFitsSegment`). `segmentAtBeat`
  locates the live segment and its breath/phase/count; `cueWhen` words
  where the next cue lands, without digits. The metronome's ticks follow
  the class grid through `setPhaseSource` (the pacer anchors each beat's
  serial to its class beat); pause drops the anchor and resume rewinds to
  the start of the interrupted breath. The class's bar count is locked
  at Begin (`classBarRef`); tempo changes mid-class only stretch it.
  The sampler has two voice channels: `clips.ts` plays pre-synthesized
  studio clips (manifest `voiceclips.ts` is GENERATED by
  `scripts/generate-voice.mjs` from `cue-script.ts`'s complete spoken
  script — rerun it after editing any spoken text; `clips.test.ts`
  enforces coverage) and `voice.ts` wraps browser speech synthesis as
  the fallback (Sanskrit names always use it). `metronome.cue()`
  renders the tone events (warn tick, change chime, end bell).
  `wakelock.ts` keeps the screen awake during practice (guarded,
  visibility-aware).
  `programs.ts` defines class programs (`FULL_CLASS`, `SHORT_CLASS`;
  `/pace?program=short`): items by order with optional `sets: 1`, which
  `firstSetOnly` honours by cutting segments from the first "Second set"
  label on (so the voice never cues a set that is not coming);
  `programMinutes` is the honest length. `buildClassTrack` takes an order
  or a program. The home page's Tonight card reads the journal and links
  the short class (or the trainer's due reviews once you have practised).
  Phone-proofing: `clips.ts` reuses ONE `<audio>` element primed inside
  the start gesture (`unlockClips`) and reports load/play failures via
  `fallback` so `sayCue` speaks the line with TTS instead of going silent;
  `metronome.ts` resumes a suspended context on visibility/state changes
  and delivers beats missed during a stall flagged `late` (the class clock
  catches up silently; the first live beat speaks one orientation cue).
  `cues.ts` rotates the coaching material by a day index (`rotation`) so a
  different subset of the authored lines leads each class, coaches in the
  room the walk-in leaves in segment 0, trims over-long walk-ins from the
  middle (`walkInSteps`), and breathes first in floor postures
  (`coachingMaterial`). `announceDelayBeats` implements REHEARSAL: the
  announce (and walk-in) lands N beats after the hand-off and the views
  withhold every identity surface until then; the post-class debrief
  saves unrecalled hand-offs as `recall` evidence through
  `trainer.applyEvidence` (BKT only — never the SRS schedule). After the
  last posture the pacer runs a quiet two-minute final savasana
  (`CLOSING_SECONDS`, one spoken `CLOSING_LINE`, `metronome.setQuiet`),
  then the bell, then stops. `PoseSegment.pacer` lets a breathing
  segment override the metronome's count (Kapalbhati pulses at 1,
  Pranayama at 6) — never the tempo. COACHING LINES LIGHT THE TEACHING
  LAYERS: `cueLayer(text)` sorts a mid-hold coaching line — one that says
  not/never/don't/do not/instead/rather than/mistake/avoid/stop/without
  (whole words) describes the mistake → `'ghost'`, any other → `'guides'`;
  `buildPoseTrack` tags coaching events with `CueEvent.layer` (never
  walk-in steps, announces or segment cues). When `fireCues` speaks one,
  the pacer sets `flash` (layer, posture, `untilBeat` = one breath on),
  put out when the beat passes it, on a hand-off and on pause; class mode
  shows ONLY that layer for that breath (`PoseMotion fadeLayers` keeps the
  cells mounted and toggles `data-on`; `PacerClassMode.css` fades them
  over 400 ms), and nothing while rehearsal withholds the posture.
- `src/data/motion/` — the animated figures. `manifest.ts` is GENERATED by
  `scripts/blender/render_motion.py` (`npm run motion [pose-id …]` fans out
  ONE BLENDER PER POSTURE, up to `MOTION_JOBS` at once (default 3). The
  engine is CYCLES ON THE CPU at one sample: only the Freestyle strokes
  survive, the strokes are identical to EEVEE's, it is ~3× faster than
  EEVEE on an integrated GPU (measured) and it scales across cores;
  `MOTION_ENGINE=EEVEE` brings the GPU path back (then one worker at a
  time — parallel EEVEE instances thrash on shader compilation). Each
  worker writes a JSON sidecar in
  `.motion-tmp/entries/` that a final `--merge` pass folds into the
  manifest, so parallel workers never race on it; Blender
  5.2 lives at `C:/Tools/blender-5.2.1-windows-x64`, override with
  `BLENDER=`). The renderer builds a procedural mannequin (armature +
  skin-modifier tube body, no downloaded assets), poses it from WORLD-SPACE
  bone directions authored per posture in `scripts/blender/postures/<id>.py`
  (stages with holds; each stage may pick a camera `view` and the ortho
  camera orbits between them), poses EVERY in-between frame itself
  (`inbetween`: shortest-arc slerp of sign-compatible quaternions per
  bone, eased, positions lerped; a bone turning more than 150° in world
  space — arms down to overhead — is steered through a midpoint swept
  round the body's forward axis out to the limb's own side, ancestors
  posed at their midpoints first so a whole arm sweeps straight; Blender's
  own quaternion interpolation is per-component and sent limbs spinning
  the long way round), renders Freestyle line art on a transparent
  film, and stitches the frames into one PNG sprite sheet per posture in
  `public/motion/<id>.<sha1:8>.png` (content-addressed so the worker's
  cache-first sprite cache refreshes on re-render; re-encoded by ffmpeg as
  8-bit grayscale, luminance = stroke coverage, ~140 KB). `<PoseMotion/>` draws a cell through
  `mask-image` + `mask-mode: luminance` over `background: currentColor`,
  so one render serves both themes. `manifest.test.ts` pins ids, files, and stage order.
  Optional teaching layers: stage `guides` (lines/planes) and `ghost` (the
  common-mistake pose) render to `<id>.guides.<sha8>.png` / `<id>.ghost.<sha8>.png`
  with the same frame layout (`PoseMotion.guides` / `.ghost`); bone entries may
  be `{dir, roll}` for twists — see `scripts/blender/postures/README.md`.
  `npm run motion:preview <id>` renders just the held stages into a
  contact sheet (`.motion-tmp/preview-<id>.png`) — use it to tune a
  posture before the full render (~2 s/frame). POSITIONS AND BRIDGES:
  every module's `POSTURE` declares `position: {start, end}` (standing |
  supine | prone | kneeling | seated — its first and last stage), carried
  into the manifest (`PoseMotion.position`; refreshed from the modules on
  every manifest write, no render needed). `scripts/blender/bridges/
  <start>_<end>.py` author hand-off sheets, id `bridge:<start>-<end>`,
  files `public/motion/bridge.<start>-<end>.<sha8>.png` (no colons on
  Windows): canonical pose → 1–3 midpoints → canonical pose, the canonical
  poses imported from the posture modules by `bridges/_canon.py` (standing
  `awkward.TADASANA`, supine `wind_removing.FLAT`, prone `cobra.PRONE`,
  kneeling `camel.KNEEL`, seated `spine_twisting.SIT`), per-stage camera
  `frame` keyframed so the zoom travels too. The rig keeps the face/head
  toward -Y everywhere, so a lying-down or sitting hand-off that reverses
  the body rolls through the side and the hands and knees, or sits up and
  swivels on the seat. The full, short and coach classes need thirteen: standing-supine,
  standing-prone, standing-kneeling, standing-seated, supine-prone,
  prone-supine, prone-kneeling, prone-seated, supine-kneeling,
  kneeling-supine, supine-seated, seated-supine, seated-kneeling
  (`figure.test.ts` walks the full class; `figure-bridges.test.ts` also
  walks the short class and coach-valid subsets). `bridgeFor(from, to)` in
  `data/motion` reads them; `motionUrls()` precaches them. The worker precaches
  sprites into `yoga-motion-v1` alongside the voice clips (`main.tsx`
  re-sends the list on `controllerchange` so an upgraded worker learns new
  URLs). The pacer's class mode drives the figure IN STEP WITH THE CLASS:
  `pacer/figure.ts` compiles each posture's segments onto sheet stages by
  label (`figurePlan`, no authoring — `figure.test.ts` checks every segment
  resolves; sides land on their run's deepest stage, bare sets on the
  climax, `rest` segments borrow the savasana sheet, `situp` the sit-up
  sheet, Pranayama scrubs Inhale/Exhale with the metronome's breath,
  Kapalbhati pumps once per PULSE: 60 a set, the second set two pulses a beat (`pacer.pulsesPerBeat`, capped by `pacer.pulses`; the tempo never changes)) and `figureFrameAt` answers the frame
  from seconds into the segment: entry transitions at sheet speed, setup
  stages held briefly, the target held to the segment's end. `PoseMotion`'s
  `frame` prop is the controlled mode; `PacerClassMode` extrapolates
  between beats on rAF (`useClassFigureFrame`) and freezes on pause; the
  figure leads the class by one bar so it moves on the exhale the change
  cue is spoken on. WHAT IS SAID IS WHAT IS SHOWN: with the posture's cue
  track, each spoken walk-in line that names a stage becomes a
  `FigureMove` (`stagematch.ts` scores stage labels against the line's
  words with a small synonym table; `stagematch.test.ts` pins the mapping
  per posture) and the figure travels there as the line ends
  at the TEMPO THE LINE ASKS FOR (`tempo.ts`: "slowly"/"slow motion"
  starts with the line and spans it plus 1.5 s; "in one motion"/"dive"/
  "kick" snaps in 0.35 s after it; "on an inhale, lift" waits for the next
  inhale and rides its first half; a change cue that says "slowly"
  stretches the entry over the bar it is spoken on — `FigureMove.over`,
  `entryOver`; all app-side, no re-render)
  (`clipdurations.ts`, GENERATED from public/voice by ffprobe — rerun
  `scripts/clip-durations` after generate-voice; TTS falls back to a
  reading-pace estimate). Every standing sheet opens AND closes in
  Tadasana (a `Stand` stage, the rig's rest pose), so standing hand-offs
  are Tadasana to Tadasana and an entry always shows neutral becoming
  the posture; `Stand` counts as neutral in the figure plan. The figure is withheld with the name in rehearsal.
  BRIDGES PLAY WHEREVER THE SHEET CHANGES POSITION: `figurePlan` attaches
  `bridge` to a segment whose sheet opens in another position than the
  last one closed in — inside a posture (a prone set's savasana, the next
  set after a sit-up) and into it from `opts.previous` (the previous
  posture's `planEndMotion`; `PacerClassMode` gets `previousPose`, the
  final savasana gets the class's last posture). `segmentTimeline` plays
  the bridge's frames at its fps first and the segment's own steps after
  (a walk-in move that ends mid-bridge waits for it); a posture's first
  bridge starts at `bridgeAt` = the one-bar lead, where that figure clock
  is first shown. `FrameStep`/`figureFrameAt` carry the sheet (`motion`)
  with the frame, so `<PoseMotion>` draws the bridge sheet while it plays.
  The remaining canonical-pose → first-stage cut is one frame, by design.
  Class mode shows NO CLOCK AND NO NUMBERS (deliberate): a breath ring
  around the figure swells over each inhale and settles over each exhale
  (pulse mode snaps once per count), one dot per breath of the segment
  fills as breaths pass, pips count the phase, and one line says where
  the next cue lands. The stage takes the viewport minus header/footer.
- `src/coach/` — the post-class coach (DeepSeek). `prompt.ts` builds the
  system prompt from the app's own data (all 26 postures with chakras,
  muscle work, cautions, timing; the practice journal; trainer mastery;
  tonight's program) and the PROPOSAL_FORMAT the coach must answer in;
  `proposal.ts` reads the fenced json out of a reply and validates it
  (`validateProposal`: sequence order, #1 opens, #26 closes, savasana
  #13 before any of 14–25, first-set flags, 12–75 min) — the model
  proposes, the code decides; an adopted proposal is the "Coach's build"
  program (`yoga-coach-program-v1`, `/pace?program=coach`). Views import
  only from `src/coach/index.ts`. `server/coach.mjs` (`npm run coach`,
  port 8787, Vite proxies `/api`) holds the key (`DEEPSEEK_API_KEY` in
  `.env.local`, gitignored) and appends every exchange to
  `journal/YYYY-MM-DD.md` — COMMITTED ON PURPOSE: it is the record the
  next class is planned from. Read `journal/` before proposing a
  sequence. `CoachDebrief` (the done screen) opens the conversation on
  the practitioner's behalf and sends invalid proposals back with the
  rules they broke. The system prompt ends with the TRADITION brief
  (`src/data/classical/sutras-brief.md`, imported `?raw`): the eight
  limbs, asana, pranayama, the kleshas, practice and non-attachment, in
  original wording, each paragraph citing its sutras by id; the coach may
  cite a sutra and must never present tradition as physiology.
  `sutras-index.json` holds all 196 sutras (id, ASCII transliteration,
  our own topic label, theme, Iyengar's page) — cited, never quoted;
  `docs/sutras-originality-gate.py` checks every committed word against
  a local extraction of the book (`docs/sutras-index.md`).
- `src/data/segments/` — per-posture class-time structure (sides, sets,
  the floor series' savasana/sit-up interludes) in four range files,
  merged onto `Pose.segments` by `poses/index.ts`. Segments partition
  `approxTotalSeconds` exactly — `segments.test.ts` enforces it.
- `src/data/classical/` — the "Go deeper — the classical form" layer:
  one `ClassicalNote` per posture (`NN-<id>.ts`, keyed by pose id in its
  `index.ts`), merged onto `Pose.classical`. It reads each posture against
  the classical repertoire as B.K.S. Iyengar documents it in *Light on
  Yoga*: name roots, nearest classical asana and how the 26 & 2 execution
  differs, refinements that transfer, hold-here stages, a before/beyond
  ladder, and an optional plate/grade `reference` (only when verified —
  omit rather than guess). ORIGINAL WORDING ONLY: the book is cited, never
  quoted; Wikipedia supplies facts, never sentences. Neither lineage
  "corrects" the other. Rendered by PoseDetail's `ClassicalSection`.
- `src/data/library/` — the POSTURE LIBRARY, a second collection beside the
  26 & 2 and never mixed into it (not the class, trainer, coach or
  `RIG_LIVE`). 56 POSTURES — every asana of the illustrated index but
  savasana (a 26 & 2 id) — in six FAMILIES (`LibraryFamily`, shown in this
  order, empty ones left out; `library.test.ts` pins each family's members
  by id in book order): standing (10), backbend (9: "Backbends and arm
  supports" — the dogs, chaturanga and purvottanasana too), seated (12),
  lotus (7: the crossed-leg seats and the lotus variations), inversion (13:
  the headstand and shoulderstand runs, the lotus shoulderstands included,
  as the book groups them), twist (5: "Twists and lying leg stretches" —
  supta padangusthasana too). `/library` opens with an in-page family index
  (links to the section headings). One `LibraryAsana` per file (`<id>.ts`,
  contract in `types.ts`: steps with an optional rig `stage`, hold,
  cautions, links, sutras); `index.ts` DISCOVERS them (`import.meta.glob`
  of `./*.ts` minus index/common/common-*/tests, every `LibraryAsana`
  export) and orders them by the book's `bookNumber` — adding a posture is
  two new files, nothing shared; family lineage notes go in
  `common-<family>.ts`. `index.ts` is the access layer (views import only
  from it) and joins the illustrated index's facts by id (Sanskrit, pages,
  figures, grade, roots, bookNumber — never duplicated). FAITHFUL TO THE LINEAGE, IN OUR WORDS:
  Patanjali gives no technique or cautions, so steps, holds and cautions
  follow Iyengar's book (read for facts, never copied); cautions come from
  the lineage, attributed and page-cited (`LineageNote {text, page}`, shown
  as "What the lineage asks") — no modern additions.
  `scripts/library-originality-gate.py` checks every changed text file (from
  git) plus the spec and these docs against both local extractions (zero
  required, output in `docs/library.md`). Sutras: II.46 + II.47 always,
  II.48 only in its own meaning, never II.49 on a posture.
  Rig data: `scripts/blender/library/<id>.py` (the posture contract plus a
  per-stage `notice` from a fixed vocabulary and `palms: 'back'` where the
  hands carry the back; `_lib.py` = shared solvers and the floor/reach/palm-
  contact/CLEARANCE checks, silent; `_hull.py` = the rendered hull in
  Python; family helpers in `_<family>.py`; the authoring contract is
  `scripts/blender/library/README.md`), exported by `npm run rig:export` to
  `src/data/rig/library/<id>.json` (a subfolder: `RIG_LIVE` and
  `rig-data.test.ts` never see it), loaded as `loadRigData('library:<id>')`.
  Sheets opt into the longer-arm variant with `L.begin(id, skeleton='library')`
  before posing; `L.check` exports `skeleton: 'library'`. Omission keeps the
  original rig. All 56 sheets now use the library skeleton; the fan-out is
  complete. The stage cap is 12, except the five RECROSS sheets
  (`RECROSS_SHEETS`/`libraryStageCap` in `src/data/library/index.ts`:
  parvatasana, baddha-padmasana, yoga-mudrasana, matsyasana,
  parsva-pindasana-in-sarvangasana), which may hold 32 to show the second
  leg-crossing one leg at a time.
  Live figure only — `render_motion.py` renders no sprites for them; the
  preview does: `npm run motion:preview library:halasana` →
  `.motion-tmp/preview-library.halasana.png`. The page draws it with
  `components/LiveFigure.tsx` (PoseMotion's rig path without the sprite)
  driven by `useSheetPlayer`, so the step list follows and scrubs the figure
  (steps never point back to an earlier stage). The library draws
  `groundedSheetPose` (FigureRig `grounded`: shared floor contacts carried
  straight, `liftToFloor` as a guard); the 26 & 2 draws `sheetPose`.
  CLEARANCE (`src/rig/clearance.ts`, ported in `_hull.py`): limbs never pass
  through each other on the RENDERED hull (bodyRecipe tubes + joint
  ellipsoids as FigureRig places them) by more than 1 cm; exempt only by
  named rules — shared joint (swellings count as their bone's joint), trunk
  neighbours (trunk pieces ≤ 2 trunk edges apart: head–chest yes,
  head–pelvis no), hip socket (a thigh against ITS OWN pelvis pieces, only
  beyond `SOCKET_R` = 13 cm of its hip; the opposite hip in full), laced
  hands (the two finger regions only, only in a stage with `hands:
  'laced'`). `library.test.ts` checks every held stage, ghost and 8 samples
  of every transition; the naive two-bone lotus, the head through the
  pelvis, a distal thigh through it and crossed wrists all fail it. The
  Python port is held to the TS one by `src/rig/clearance-fixtures/
  clashes-from-python.json` (`_selftest.py --write`; `scripts/library-helpers.test.mjs` runs
  `_selftest.py`, which also tests `knee_on`). A containment test keeps
  every held stage's hull inside its camera square (4 % margin, the disc's
  rounded corners). LOTUS SOLVERS (`_lib.py`, all in the pelvis's own frame,
  `lap(pose, flex, front)`, so one crossing rides into any trunk — the
  lying/inverted poses are mirror-labelled, pass `front`): `lotus`,
  `half_lotus`, `siddha`, `rest_on`, `knee_on`, `knee_out`, `carry_foot`/
  `lift_shin` (one-leg-at-a-time midpoints), `foot_sole` (aims and ROLLS a
  foot so its heel/ball side faces a direction). On this hull the second
  lotus foot rests on the first shin, not the thigh (both on the thighs
  drives the shins 3–4 cm into each other — measured). Frames:
  `SEATED_FRAME`, `LOTUS_FRAME`, `INVERTED_LOTUS_FRAME`. Parity fixture
  `library.padmasana--lotus`. ROLLED TRUNKS (`_lib.py`, shared since the
  integration pass): ANY bone may roll; an omitted child of a rolled bone
  RIDES it (the renderer's rule), and `fk`/`direction` follow it via the
  roll-aware `_hull.solve` — `pose.test.ts` holds a Python fixture of rolled
  stages (`src/rig/clearance-fixtures/rolled-fk-from-python.json`,
  `_selftest.py --write`) to 1e-4. Helpers: `roll`, `twist` + `shoulders`
  (a wrung spine over square hips), `turn(pose, deg)` (the whole figure
  about the vertical, a pelvis roll: warrior I and parsvottanasana jump
  apart facing the front, then turn to the front foot), `square` (rolls an
  ill-turned trunk bone back to level), `clavicles_follow`, `lying_back` +
  `back` (lying back with the head toward +Y), `mirror`, `reach_short`.
  TRUNK ACROSS (`library.test.ts` + `_lib.check`'s `across warning`): a
  trunk bone's width must stay within 25° of the width its aim implies
  (the parent's width carried square to the new direction) turned by the
  stage's own roll — or of that level width itself (a squaring roll); only
  an exactly-reversed or reversed-and-sideways aim (the shortest arc's
  unasked diagonal) fails. `_lib.check` also warns when the rendered hull
  sinks > 1 cm (ghosts too). PLANTED CONTACTS: between two stages the live
  figure carries a joint straight only when it lies within 3 cm of the
  floor in BOTH stages and moves < 3 cm across (`anchorToContacts`;
  `_lib.PLANT_Z`/`PLANT_XY`/`planted`); a flat palm tips its fingertips to
  `FINGER_Z` (`flat_hand`) to plant, and a stance whose hips turn keeps its
  feet already turned (a turn of the feet with the hips dips the figure
  6–7 cm). `docs/library.md` measures both skeletons' reach; longer arms
  alone do not solve the behind-back binds. The class skeleton never changes.
- Forgetting decay: `trainer/bkt.ts` decays each leaf's P(known) back
  toward its prior between practice sessions. The half-life stretches
  only with SPACED correct answers (`KcState.spaced`: a hit ≥ 6 h after
  the leaf's previous evidence — the first answer never counts), capped
  60 days. `applyEvidence` updates from the DECAYED posterior. `leafP`/
  `nodeP` take an optional `now`; omitting it skips decay
  (pinned-posterior tests rely on that). `meanLeafP` is the honest
  headline (average over the 51 leaves); the root noisy-AND is the
  all-at-once probability and only the map shows it.
- Honest scheduling: `engine.recordAnswer` advances the SM-2 ladder only
  when `schedulesOn` — the card is new, due, or in the 5-minute relearn
  step; a miss always lapses (a second miss while relearning restarts the
  step without another fine). Every answer is still BKT evidence. Queues
  pass through `interleave` (no adjacent cards about the same posture);
  in-session misses re-enter `RELEARN_GAP` cards later via `relearnSlot`
  (nudged past sibling cards, which would show the answer).
- `trainer/journal.ts` — the practice journal (`yoga-journal-v1`):
  every paced class (`ClassRecord`: span, length, tempo, rehearsed,
  debrief counts) plus the local days anything was practiced
  (`touchPracticeDay` from the trainer, `recordClass` from the pacer,
  `amendLastClass` from the debrief). `practiceStreak`, `lastClass`,
  `daysSince` feed the pacer's idle card and the trainer landing.
  PoseDetail's `PracticeRow` links `/train?drill=id:<pose>`,
  `/train?drill=tr:<order>` and `/pace?from=<order>`.
- Focused drills: `/train?drill=<kcId>` (linked from every knowledge-map
  detail card) runs `engine.buildDrillQueue` — the node's cards plus
  immediate context; aggregates drill their weakest leaves. The map SVG
  is one tab stop with arrow-key roving tabindex between layers.
- PWA: hand-rolled (`public/sw.js` runtime caching + offline fallback,
  `public/manifest.webmanifest`, icons in `public/icons/`), registered
  from `main.tsx` in prod only. No build-time plugin on purpose. The
  studio voice lives in its own cache (`yoga-voice-v1`): after
  registration `main.tsx` posts `{type:'precache-voice', urls}` (from
  `clipUrls()`) and the worker fills it in small batches with a
  content-type guard, so a class never fetches a line mid-hold.
- `src/trainer/` — the learning engine (pure TS, unit-tested with vitest,
  `npm test`). Views import ONLY from `src/trainer/index.ts`. Three layers:
  - `graph.ts` — the knowledge DAG: 26 identity KCs + 25 transition KCs
    (prereq edges from their two identities) + 4 arc aggregates + root;
    plus the 77 practice cards (name/pos/next) in introduction order.
  - `bkt.ts` — Bayesian knowledge tracing per leaf KC (guess/slip/learn
    tuned per card kind); aggregates are computed noisy-AND products,
    never stored. `nodeP`/`band` are the only mastery math allowed in UI.
  - `srs.ts` + `store.ts` + `engine.ts` — SM-2-lite scheduling (30m → 1d →
    3d → ×ease, lapses cost ease), versioned localStorage
    (`yoga-trainer-v2`, auto-migrates v1 tallies), and the session facade
    (`buildQueue`/`recordAnswer`/`dueCount`).
- `src/sky/` — the OPT-IN "Moon days" lens (`/today`, off by default,
  `yoga-sky-v1`). `ephemeris.ts` is a dependency-free Meeus low-precision
  Sun/Moon (the same formula Moon Chorus uses — `ephemeris.test.ts` pins
  parity), eight moon-phase buckets, tropical signs, the planetary week.
  `notes.ts` holds hand-written phase and weekday notes (each names 2–4
  postures and one thing to notice; every association is described as
  tradition, never as effect — `lens.test.ts` enforces it). `index.ts`
  builds `todayLens`: a posture of the day walking the sequence in order
  (every posture once per 26 days) plus the two notes; `ofTheDay(list,
  lens.day)` is the shared one-a-day walk, and the page also shows a
  LIBRARY posture of the day (the 56 in book order, once per 56 days; the
  library chunk is imported lazily by `Today.tsx`, never by `src/sky`). Nothing here
  changes the class, the trainer, or a posture's cautions. Views import
  only from `src/sky/index.ts`. `vedic.ts` adds a beside-the-notes Vedic
  card: approximate mean Lahiri sidereal Moon/Sun, nakshatra/pada and tithi;
  Brihat Jataka 1.4 (Aiyar, 1905, pp. 2–3) supplies the Kalapurusha regions.
  Our separately labelled muscle/stage-notice mapping selects links only,
  primary muscle matches first, displayed in class order. The view lazily
  supplies library entries and rig notices to the pure mapping; sky never
  imports the library. `vedic.test.ts` pins sourced ayanamsa references,
  boundaries, all twelve mappings and the shared no-effect-claims guard.
- `src/rig/` — the LIVE FIGURE's rig, pure TS, no three (views import only
  from `src/rig/index.ts`). `variants.ts` selects the library rest joints
  and palm offset from `data/rig/skeletons/library.json`; the original
  `skeleton.ts` is unchanged. `RigPose.skeleton` survives ghosts, blending,
  breathing and grounding; solved poses carry it through geometry and
  clearance. `bodyRecipe(variant)` stretches tubes longitudinally, retaining
  measured `SKIN_FIT` widths; `jointRadii` fits the new rims. FigureRig's
  scene rebuilds its two meshes when the sheet's skeleton changes. Python
  `_selftest.py --write` adds `clearance-fixtures/library-from-python.json`;
  `library-variant.test.ts` checks FK and clash depths to 1e-4. A port of `render_motion.py`'s posing:
  `skeleton.ts` (J/BONES/RADIUS/SKIN_EXTRA/VERTEX_BONE/VIEWS, pinned to the
  exported `skeleton.json` by `skeleton.test.ts`), `pose.ts` (`applyStage`
  = `apply_stage`+`aim_bone`: a posed rig is each bone's WORLD delta
  rotation from rest + `pelvisLocation`; a bone inherits its parent's
  world rotation, then is aimed by shortest arc (`rotationDifference`,
  mathutils semantics incl. the antiparallel `ortho_v3_v3` axis), rolled
  about the target axis; omitted children of a rolled bone ride it;
  `solve` = FK, un-connected children ride the parent's matrix;
  `breathe` = a few degrees of chest/clavicle AFTER the blend, never on
  the data), `inbetween.ts` (`blend`/`midpoints`: slerp of parent-relative
  quats — identical to Blender's local slerp, since conjugation by the rest
  matrix commutes with slerp; big turns through steered midpoints),
  `mirror.ts`, `camera.ts` (`cameraAt`/`stageCamera`/`orbitBetween`,
  smoothstep, short way round), `body.ts` (tube graph + guides; the MESH
  recipe `bodyRecipe` is built from `SKIN_FIT` — the SUBDIVIDED skin's own
  elliptical sections at each joint stem, MEASURED by
  `scripts/blender/measure_skin_fit.py` (runs in Blender; a rule per stem;
  writes `fixtures/skin-fit-from-blender.json`, which `body.test.ts` holds
  `SKIN_FIT` to); the sheets draw that hull, not the skin radii — with
  every leaf (crown, fingertips, toes, heels) pulled back so its round end
  stops AT its vertex, one rigid transform per bone via `placeBone`, and
  hinge joints turned halfway between their two bones (`placeJoint`) and
  sized per pose by `jointRadii` — the fit at rest, grown just enough
  (per axis, then uniformly, whichever grows least; exact, a 2×2
  eigenvalue per rim) to enclose every tube rim under bend AND roll (the
  twisting spine) — `body.test.ts` checks it on the production path over
  Spine Twisting's stages and blends and synthetic rolls/bends), `sheet.ts` (cached stage
  poses/midpoints per sheet; `playAt` = a sheet on its own clock).
  PARITY: `fixtures/*.json` are Blender's own joint positions
  (`blender -b --python scripts/blender/export_fixtures.py`);
  `pose.test.ts` holds held stages to 1e-4 m and in-betweens to 1e-3 (all
  ≈5e-6 = the fixtures' rounding), every bone, on the production path
  (`sheetPose`). `midpoint_dir` and `midpointDir` share a deterministic
  tie rule (`MIDPOINT_TIE` 1e-6: higher way round, then further back) —
  the side term is blind when the sweep axis is X and a tie used to be
  float32 noise; `bridge:supine-prone`'s sheet predates it until re-rendered.
  `export_fixtures.py` also writes `fixtures/skeleton-from-blender.json`
  (render_motion.py's own tables), which `skeleton.test.ts` checks against.
- `src/data/rig/` — GENERATED by `scripts/blender/export_rig.py`
  (`npm run rig:export`, system Python, no bpy): one JSON per posture/bridge
  module (stages exactly as authored: dirs, `{dir, roll}`, `pelvis.location`,
  views, frames, guides, ghosts) + `skeleton.json` and
  `skeletons/library.json` (outside the unchanged class-sheet glob). Rerun after editing any
  posture/bridge module. `index.ts`: `loadRigData(id)` (lazy
  `import.meta.glob` chunk per sheet; bridge ids map to `bridge.<a>-<b>.json`),
  `rigDataIfLoaded`, `rigBridgeIds`, and the ROLLOUT FLAG: `RIG_LIVE`
  (every posture with rig data, derived from the sheets — all 26; the
  class never mixes renderers; checked posture by posture against the
  sprites in `docs/live-figure-rollout.md`) gets the rig in class mode;
  `Pacer` warms the rig chunks (`components/rigPreload.ts`) and starts
  `preloadRigData` (a readiness promise) for every posture + the thirteen
  bridges as the page opens and again on Begin; class mode never moves
  its figure onto a sheet that has not loaded — it HOLDS the current rig
  pose until the sheet arrives (`rigFallback.ts holdUntilLoaded`; a sheet
  that fails is let through to the figure's own fallback); `?figure=rig` forces it
  everywhere (persisted in `yoga-figure-v1`), `?figure=sprite` clears it
  (`applyFigureFlag(search)` owns the storage side effect — views call it
  whatever the posture; `figureRenderer(id, override, 'class'|'page')` is
  pure). `rig-data.test.ts` pins
  labels/positions/frame layout to the sprite manifest.
- `PoseMotion renderer="rig"` draws `components/FigureRig.tsx` (React.lazy;
  it `import()`s `figureRigScene.ts`, the ONLY three.js module — its own
  ~560 kB chunk) in the same stack box, controlled by `pose`
  (`FigurePose`) as the sprite is by `frame`; the sprite shows while
  loading and for good if the rig reports `onUnavailable` (no WebGL,
  context lost, three chunk failed) or `RigBoundary` catches a rejected
  FigureRig chunk (`rigFallback.ts` is the tiny state machine); on its own
  clock the sprite then resumes at `frameForPose` of the rig's pose. The
  rig demonstration keeps its elapsed sheet time across pause (only a chip
  seeks, `stageStartAt`). Line art: normals+depth to a target, a
  full-screen edge pass marks depth jumps (> `DEPTH_JUMP`, measured against
  the depth the surface's own slope predicts, so a grazing surface is not
  a fill of contours) and normal creases only where they are CONTOURS (the
  nearer side edge-on, `GRAZING`, over a surface behind it — concave folds
  draw nothing, as in Freestyle); stroke = `INK_PX/FRAME_PX × px` (the
  sheets' 1.7 px Freestyle line measures ~3.05 px of ink); no
  supersampling (2× cost a class-mode frame past 8 ms at 4× throttle); ghost/figure/guides
  are each copied to their own 2D canvas (`figure-rig-layer--*`, so class
  mode fades them with the same `data-on` CSS); colours come from the
  wrapper's computed `color`, `--ember` (ghost at 55%) and `--stretches`,
  re-read when the colour scheme flips. Renders on demand only (the
  teaching layers only when they change); reduced motion snaps to the
  target stage and drops the breath. `figure.ts` gives the continuous
  pose: `FrameStep.blend` (the travel a hop step belongs to), a
  zero-length `cut` marker the sprite never shows (the rig blends back to
  stage 0 over `TRANSITION_FRAMES/fps`), `poseAt`, `figurePoseAt`.
  `PacerClassMode`'s hook computes frame and pose together and preloads
  every posture's and bridge's rig JSON. `PoseDetail` shows sprite and
  live side by side for `RIG_LIVE` postures (all of them). HAND ORBIT
  (posture pages only): when the rig shows and there is no `layers` prop
  (so never in class mode, which keeps the authored views), the disc is a
  focusable `role="group"` "Figure view" and `components/useOrbit.ts`
  turns pointer drags (π across the disc's width; down = the camera
  rises; no inertia; `touch-action: none` only on that disc) and arrow
  keys (15° / 10°; `0`/Home reset) into a `ViewOffset` that `FigureRig`
  adds to the authored camera (`camera.ts withOffset`; `elevation` is
  optional on `CameraState`, absent = level, clamped ±60°; the scene
  tilts about the pivot's local X after the azimuth). The offset rides
  on the demonstration's own orbits and survives stages and chip scrubs;
  only "Reset view" (shown while off the authored view; smoothstep over
  400 ms, instant under reduced motion) clears it. The sprite never orbits.
  ONE OWNER: every change goes through the pure `orbitReducer` (drag
  session + eased reset in one state); a key or reset during a drag ENDS
  the drag (capture released), a new grab stops a reset where it is, and
  a pointer that cannot be captured never starts a drag. `createOrbit`
  wires events to it outside React (tests mount it on an `EventTarget`).
- `src/components/` — shared `PoseFigure` (figure or numbered-badge fallback)
  and `BodyMap` (front/back silhouettes, tintable muscle regions; its props
  contract is load-bearing for PoseDetail and Explorer).

## Conventions

- Styling: CSS custom properties from `src/styles/global.css` only — never
  hardcode colors (chakra colors come from data and are tuned for both themes).
  Light/dark flips automatically via `prefers-color-scheme`.
- TS: `verbatimModuleSyntax` (use `import type`), `noUnusedLocals`,
  `erasableSyntaxOnly` (no enums) are all on.
- Content voice: second-person, calm teacher. Benefits stay honest — energetic
  or traditional claims are phrased "traditionally said to…". Never reproduce
  the copyrighted Bikram dialogue verbatim; cues are always original wording.
- Muscle actions: `strengthens` = contracting/working, `stretches` = lengthening;
  `primary` emphasis entries come before `secondary`.
