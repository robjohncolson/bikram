# Practicing the whole library

All 56 library entries can be practiced at `/practice/library`. The Practice
home, library index, and every posture guide link to it. A posture link selects
that posture; the builder supports any order, repeated entries, one to three
rounds, custom hold times, and an optional closing rest. Export/import uses a
validated, versioned JSON program.

The 26 & 2 programs still use their existing pacer, voice clips, breath grid,
and figure choreography. Library practice has its own natural-breathing player;
it does not assign arbitrary sequence numbers to library postures or change
the legacy coach's program format.

## Content and timing

`src/practice/profiles.ts` explicitly identifies the held stages for every
posture. Default durations generally select the shorter end of the existing
source range. Where the source specifies no clock, the UI identifies the timer
as a practice setting. User overrides apply equally to the authored sides and
crossings. The source's full timing statement and attributed cautions remain
available in the builder and before each posture.

Great Seal's breath technique always requires manual advancement of its holds.
A duration for practicing the technique must not be interpreted as a duration
for retaining one breath.

The compiler preserves every existing teaching step, follows explicit stage
bindings, and includes every intervening rig stage. It does not infer movement
from English keywords. The side-folded shoulderstand's grouped recross instruction
is announced before the first hold of its new crossing. Multi-stage instructions get time for both their speech
and movement; timed mode waits for narration to finish before advancing.
The timer estimate includes instructional movement and holds, but cannot
predict the user's pauses or hand-offs.

The lotus recross demonstrations have a looping tail which starts rebuilding
the first crossing. Practice ends at the authored legs-long finish instead.
Lotus-based postures include the first crossing's preparation from Padmasana;
the two folded-shoulderstand forms include the supported-shoulderstand entry;
reclining Hero includes its seated entry. Those sheet changes include a manual
checkpoint. Unanimated final instructions are spoken at a separate checkpoint,
with no figure falsely claiming to show their endpoint.

## Playback and persistence

The default is self-paced: the figure follows each instruction, then waits for
Next step. Automatic mode advances timed steps but still waits at explicit
checkpoints and before each new posture. These user-controlled hand-offs avoid
pretending the existing transition assets cover every possible library pair.
Pause/resume, previous step, replay instruction, skip posture, and early finish
are available throughout a practice.

The pure reducer in `src/practice/player.ts` owns progression. A browser stall
longer than two seconds pauses; background visibility changes also pause. Time
spent paused, waiting to begin, or at a checkpoint is not credited as active
practice. Speech is cancelled on pause, change of step, and unmount. The existing
wake-lock helper is reused. Route departure is guarded during a session.

Library speech uses device speech synthesis. No paid voice-generation service
or coach request is required. Offline voice availability depends on the chosen
device voice; text and timing remain available. Missing rig data or WebGL
falls back to written instructions. The library route is lazy; the existing
service worker discovers its bundled dependencies for offline caching.

`yoga-library-practice-v1` stores the last draft. `yoga-library-history-v1` holds
up to 200 session records with their program snapshot and actual progress for
each occurrence. Repeated postures have separate occurrence IDs. Sessions are
upserted by ID, so pause/departure/completion cannot create duplicate records.
Unknown future storage versions are never overwritten. Completed library
practice contributes to the existing journal's practice-day tracking without
fabricating old-style `fromOrder`/`toOrder` class records.

The existing library remains the source of technique. This work does not
re-author its medical or lineage claims, make the builder a suitability
assessment, or create arbitrary inter-posture animations.

## Verification

`src/practice/practice.test.ts` checks coverage of all 56 entries, every original
instruction, intended bilateral/crossing hold targets, complete stage paths,
preparation tracks, unanimated exits, and figure-load failure. It also tests
input bounds, repeat identity, manual breath work, speech completion/cancellation,
pause/stall handling, and persistence/version protection.

`src/views/LibraryPractice.test.tsx` checks all 56 practice links, search catalog
coverage, navigation ownership, and direct posture selection. Browser checks
exercise adding/reordering/repeating/importing, actual figure rendering,
timed holds, pause/resume, saved records, navigation guards, narrow light/dark
layouts, speech, and the WebGL fallback. Real phone speech and interruption
behavior still need a device shakedown.

Production browser checks also load the app shell, disconnect before the first
library visit, and exercise a posture from each of the six families. This covers
cached lazy routes, rig sheets, preparation sheets, and the renderer. Asset
discovery accepts the build's literal backtick imports; disposed figure contexts
cannot disable the next figure when a preparation checkpoint unmounts them.

Build, lint, and the focused practice/service-worker/player checks pass. The
full-suite run passed 920 tests and hit the same 180-second library transition
clearance timeout observed before this work (`src/data/library/library.test.ts`).
That geometry check remains unchanged.
