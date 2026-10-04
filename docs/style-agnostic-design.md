# A style-agnostic practice app

Design assessment, 2026-10-03. Reviewed checkout: `a7590ec`.

This is a proposal, not an implemented replacement. “Bikram agnostic” is
interpreted as a yoga practice app that does not require the 26 & 2 order,
teaching, timing, or environment. It can still offer that practice. Broadening
into a general exercise platform is outside the proposed first release.

## Recommendation

Build a new domain model and session player around authored practices. Reuse
the existing rig, audio work, content, and regression evidence through adapters.
Keep React, TypeScript, Vite, plain CSS, and the static PWA deployment for the
first release. The main constraint is the domain model, not the UI framework.

The product promise should be: choose a practice that fits your time, space,
and preferences; see what it contains; follow clear instructions; remember
what you actually did. The journal already records space constraints and a
desire for shorter practices. Those are concrete inputs to product design;
the journal's physiological interpretations are not validated requirements.

Make 26 & 2 one versioned content pack and program. Make the existing Iyengar
material another explicitly attributed collection. Support multiple forms of
a posture without declaring one universal form.

## What is here today

The repo has considerably more reusable infrastructure than its branding
suggests:

- A complete 26-item class collection, authored segments, spoken cues, and
  synchronized movement.
- A separate 56-entry library, six presentation families, source references,
  explicit links from teaching steps to rig stages, and 56 library rig sheets.
  These are 82 content entries across two collections, not 82 unique asanas.
- A pure TypeScript rig separated from the Three.js renderer, with Python/
  TypeScript parity fixtures, clearance checks, and authored transitions.
- Audio lookahead scheduling, gesture-based audio initialization, speech
  fallback, wake lock handling, pause/resume behavior, and stall recovery.
- A service worker with shell generations, media caching, and range support.
- Versioned local practice history, a coach proposal validator, and an optional
  memory trainer. The trainer is currently hidden by `STUDY = false`.

The broader library is currently a reference experience. Having an animated
library entry does not make it executable as a class step: it lacks the
practice engine's structured segment, speech, and duration contracts.

## Where Bikram assumptions enter the architecture

| Evidence | Current assumption | Required replacement |
| --- | --- | --- |
| `src/data/types.ts`: `Pose` | A posture owns its class number, sets, timing, mnemonic, and sequence explanation | Separate posture identity, teaching variant, and use within a program |
| `src/data/index.ts`: `getNeighbors`, `classOffsetSeconds` | One global sequence determines neighbors and offsets | Compute neighbors and timing for a particular program occurrence |
| `src/pacer/programs.ts`: `ProgramItem`, `programPoses` | Programs refer to `order`; unknown orders are silently skipped | Stable content references, unique step IDs, explicit validation errors |
| `src/pacer/programs.ts`: `firstSetOnly` | English “Second set” labels define program structure | Structured repetitions and set IDs |
| `src/pacer/grid.ts` | Every segment is quantized to whole breaths; equal alternating phases except pulse mode | Explicit timing modes and optional breath synchronization |
| `src/pacer/cues.ts`, `stagematch.ts`, `tempo.ts`, `figure.ts` | Text matching determines segment relevance, movement target, speed, and teaching layers | Authored semantic cue and movement references |
| `src/coach/proposal.ts` | Increasing 1–26 numbers, no repeats, mandatory opening 1 and closing 26 | Generic structural validation plus program-specific policies |
| `src/views/Pacer.tsx` | React coordinates much of the session lifecycle; closing rest is special handling | A session controller independent of views; rest is a normal step |
| `src/trainer/journal.ts`, `views/pacerLifecycle.ts` | History retains a min/max posture span and program label | Actual occurrence-level progress plus a versioned program snapshot |
| `src/trainer/graph.ts` | One graph, fixed numbered arcs, transition IDs such as `tr:16` | Optional study decks scoped to a sequence and version |
| `src/data/library/index.ts` | Every library entry joins to one book's index and inherits its order | Collections and sources reference content; they do not define global identity |
| `src/data/rig/index.ts`, `components/LiveFigure.tsx` | Separate library loading convention; library has no sprite fallback | Explicit asset capabilities, skeleton references, and fallback policy |
| `src/coach/prompt.ts`, `server/coach.mjs` | One lineage, one provider, local filesystem transcripts | Optional provider adapter and user-owned journal storage |

Documentation is useful but not fully current. For example, `CLAUDE.md`
describes a 75-minute coach ceiling and a mandatory floor-opening savasana;
the current validator uses 95 minutes and does not enforce that savasana rule.
The README foregrounds the trainer even though the current navigation hides
it. Source behavior and tests should define the compatibility baseline.

## The new domain

Use these separate concepts:

1. **Posture**: a stable identity and searchable names. It has no class order
   or default universal technique. Related identities can be linked without
   declaring them equivalent.
2. **Variant**: one attributed execution, including supported sides, entry,
   hold, exit, equipment and space requirements, teaching, source references,
   and available visual assets.
3. **Program**: an ordered, versioned composition of steps. The same variant
   may appear multiple times. Blocks can describe authored repetitions and
   bilateral runs; the compiler expands them to distinct occurrences.
4. **Step**: an occurrence of posture work, movement, breathing, rest, or
   quiet practice. It owns duration, side, selected variation, and cues.
5. **Session**: the frozen compiled program plus what actually happened.
   Editing tomorrow's program must not rewrite yesterday's session.
6. **Collection/source**: provenance, browsing order, aliases, and optional
   lineage-specific rules. Sources include edition and locator information;
   a page number alone is insufficient across books.

For example, the existing `cobra` and `bhujangasana-i` entries give materially
different instructions about hand support and lift. Preserve both as named,
attributed variants after editorial mapping. Do not merge their instructions
because both use “Cobra.” Half Moon is a compound class item; it should map
to a block of movements rather than be forced into one indivisible hold.

An illustrative contract, not production-ready code:

```ts
type Timing =
  | { mode: 'seconds'; seconds: number }
  | { mode: 'breaths'; cycles: number; patternId: string }
  | { mode: 'repetitions'; count: number; cycleId: string }
  | { mode: 'manual'; estimateSeconds?: number };

type ProgramStep = {
  id: string; // occurrence identity, unique within the program
  kind: 'posture' | 'movement' | 'breathing' | 'rest' | 'quiet';
  variantId?: string; // required for posture by the full discriminated schema
  side?: 'left' | 'right' | 'bilateral' | 'none';
  timing: Timing;
  cueTrackId?: string;
  movementTrackId?: string;
};
```

The full schema must discriminate step kinds, require resolvable references,
bound numeric values and repeat expansion, and distinguish required teaching
from optional coaching. Use runtime validation at import and storage boundaries;
TypeScript alone does not validate JSON or model output.

Keep breath patterns separate: unequal inhale/exhale phases and optional
pauses should be representable, even if the initial content uses simple
patterns. Natural breathing is valid and must not require a metronome.
An authored seconds-based hold stays the same length when a breath preference
changes. A breath-counted hold can change duration with its pattern. A manual
step produces an estimate, not a promise of exact class duration.

Traditional associations, anatomical descriptions, and user observations
need separate fields and provenance. Preserve chakra and sutra material as
optional reading lenses. Do not require them on every posture or use them as
an implicit physiological selection algorithm. Treat space/equipment limits
as concrete constraints. Unknown compatibility should stay unknown.

## Compiler and player

```mermaid
flowchart TD
  A[Authored content and variants] --> C[Validate and compile]
  B[Program and user settings] --> C
  C --> D[Immutable execution plan]
  D --> E[Session controller]
  E --> F[Audio adapter]
  E --> G[Figure adapter]
  E --> H[React views]
  E --> I[Session repository]
  J[Optional coach proposal] --> C
```

Compilation resolves content versions, expands repetitions, plans explicit
transitions, assigns stable occurrence IDs, budgets entry/hold/exit/rest time,
checks cue duration, and produces an asset manifest. Show duration from that
same plan in the picker and player. Label estimates where manual pacing or
unmeasured speech prevents exact timing.

Author cues with a stable cue ID, locale, semantic anchor, movement/stage ID,
layer, and speech asset reference. “Move on the next exhale” is structured
data; editing or translating its wording must not alter motion. If essential
entry speech does not fit, extend the entry or reject compilation. Drop only
optional coaching. Keep the current text-matching machinery inside the legacy
adapter until equivalent explicit tracks exist.

Use a pure reducer/controller with states such as preparing, ready, running,
paused, interrupted, completed, and abandoned. Views send commands and render
snapshots. Side effects execute through audio, wake-lock, asset, and storage
adapters. Cue delivery must be idempotent across resume and checkpoint recovery.

Preserve the existing Web Audio lookahead approach. Do not make React effects
or interval tick counts the authoritative clock. Background timers can be
throttled, as documented by [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout).
For the new player, the proposed default after an interruption is to pause
and ask the practitioner to resume; elapsed wall time should not manufacture
completed practice. Keep legacy catch-up semantics isolated where compatibility
requires them. Real phone testing must settle this behavior.

Transitions need more than a standing/seated/prone tag. Eventually they need
entry and exit stages, support contacts, orientation, and equipment. The existing
13 bridges cover the authored classes, not arbitrary combinations of the new
library. Start with reviewed transition paths for a small repertoire. Reject
unsupported automatic combinations or insert an explicitly authored reset.
A rig interpolation is not evidence that a human transition is suitable.

## Preserve the visual investment

Reuse `src/rig/`, its fixtures, `figureRigScene`, orbit controls, reduced-motion
behavior, and the Python authoring pipeline. Keep current skeleton variants
through the first migration; arbitrary retargeting risks invalidating contact
and clearance work. Replace `skeleton?: 'library'` with an explicit asset
reference when the new format is ready.

Add stable stage IDs rather than relying on array positions or English labels.
Practice tracks select the appropriate stages and sides; they must not simply
play an entire demonstration sheet as if it were a timed class.

New practice content needs a text/static fallback. The current library's
`LiveFigure` explicitly has no sprite fallback. Preserve voice and text when
WebGL fails, and report actual offline asset readiness. Keep pause controls
and keyboard stage selection; the accessibility target includes the moving
content controls described by [W3C](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide).

## Storage, offline use, and the coach

Use IndexedDB for programs, immutable session snapshots, progress events,
preferences that need migrations, and journal entries. Keep small appearance
preferences in localStorage if convenient. IndexedDB supports structured
offline data ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB)).
Provide export/import before making the new version the default.

Download content by selected practice/pack, with completeness, size, and
version information. Pin assets for an active session and avoid deleting them
during a service-worker update. Cache presence is not durable backup; browser
storage has retention and eviction policies ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API)).
The current all-app precache is reasonable at its present scope but should not
grow into downloading every future voice and animation automatically.

The coach should be optional and online. The existing `server/coach.mjs`
listens on localhost; the Vite proxy serves development, while `vercel.json`
contains static SPA rewrites. This checkout does not provide a deployed coach
backend. Static offline practice and online coaching are distinct capabilities.

If a hosted coach is introduced, it needs server-owned prompts and validation,
authenticated user isolation, bounded requests and cost, cancellation, and
user-controlled transcript retention. Keep provider credentials server-side.
The current intentional practice of committing personal transcripts suits this
personal repo but should not become the default for other users.

Let the model propose known variants and program edits. Run proposals through
the same compiler and policy checks as authored programs. Structural validity
does not establish medical suitability; the UI and validator must not imply
that it does. Present rationale and the actual program for adoption. Curated
programs and manual edits should work without the coach.

## Product scope and first release

Use four primary destinations: Practice, Library, Programs, and Journal.
Keep tradition lenses and study optional. Preserve the current calm visual
language and immersive player. Offer a visible way to inspect timing without
forcing a countdown into the default practice view.

The first release should contain a deliberately small executable repertoire
(approximately 8–12 reviewed variants), two clearly non-26 & 2 programs, and
an adapter-backed legacy program. Candidate program briefs are a short seated/
floor practice and a short standing practice with explicit overhead-reach
requirements. These are product briefs, not prescribed exercise sequences.

Library browsing can retain the full existing catalog. Mark which variants
are ready for guided practice. Do not suggest that all 56 library entries are
already ready to sequence automatically.

Defer open-ended AI sequencing, camera-based form grading, a social feed,
multi-provider orchestration, and a universal exercise taxonomy. None is needed
to prove independence from the fixed Bikram sequence.

## Build and migration order

1. **Capture compatibility.** Record representative full, short, and coach
   compiled tracks; retain meaningful audio, lifecycle, rig, and content tests.
   Inventory source references, IDs, assets, and storage keys. Keep the existing
   app usable while developing the new core in separate modules.
2. **Build the pure domain and compiler.** Define validated content and program
   schemas, explicit timing, semantic cues, occurrences, and transitions. Add
   legacy adapters. Demonstrate repeated variants and a program that opens and
   closes without the mandated breathing exercises.
3. **Complete one end-to-end practice.** Select, preview, download, begin,
   pause, resume, skip, finish, and record it using the existing renderer.
   Verify failure paths on a phone before expanding the repertoire.
4. **Unify discovery and authoring.** Merge browsing through explicit identity
   mappings and lineage variants. Add constrained program editing and curated
   programs. Require assets and reference validation in the authoring pipeline.
5. **Migrate and cut over.** Import old data idempotently, preserve backups and
   old routes, validate exported/imported records, then make the new practice
   experience the default. Add optional coaching after deterministic practice
   works reliably.

Suggested modules: `domain/`, `content/`, `compiler/`, `player/`, `storage/`,
`adapters/legacy/`, and `features/`. Keep these in one application initially;
there is no demonstrated need for a monorepo, microservices, or graph database.

Migration must be honest about lost information. Old journal records contain
`fromOrder`/`toOrder` and a program label, not an exact occurrence history.
Do not reconstruct every intermediate posture as completed, especially for
short or coach programs. Preserve those as legacy summaries. Scope old recall
evidence to the legacy sequence rather than converting it to physical ability.

Redirect old posture and library routes through explicit mappings. Convert
old build links with their old schema and fixed legacy order map. If the new
app has a different origin, browser storage cannot simply be read from the old
origin; plan export/import or a deliberate transfer flow.

## Acceptance criteria

- A program can repeat a variant, change sides, use natural breathing, and
  finish with rest or quiet practice without importing 26 & 2 into the core.
- Changing cue wording does not change movement, set boundaries, or timing.
- Every automatic transition is supported explicitly; unavailable assets or
  unsupported paths produce actionable validation errors.
- Previewed durations and execution come from the same compiled plan.
- Pause, skip, interruption, resume, and completion produce accurate,
  occurrence-level records without duplicated cues or fabricated completion.
- Selected downloaded practices work offline, with readable fallbacks when
  audio or WebGL is unavailable.
- Import/export and legacy migrations preserve data and tolerate newer schema
  versions without overwriting them.
- Tests cover real invariants: repeated IDs, bilateral expansion, mixed timing,
  invalid references, cue overflow, state transitions, and migration limits.
  Existing fixture parity and meaningful renderer tests remain in place.
- Real iOS/Android sessions cover interruptions, screen state, audio startup,
  slow downloads, offline launch, and an update while a session is active.

## Review boundaries

Baseline verification on this checkout:

- `npm run build`: passed; reports large chunks (entry approximately 857 kB,
  figure renderer approximately 559 kB before gzip). This is build evidence,
  not a measured phone performance result.
- `npm run lint`: passed.
- `npm test -- --reporter=dot`: 892 passed, one failed out of 893 tests.
  The failure is the library transition-clearance test at
  `src/data/library/library.test.ts:492`, exceeding its 180-second timeout.
- An isolated rerun using `-t 'on the way between stages'` also exceeded that
  timeout. Its report contains one passed test, one failed test, and 26 skipped.
  No clearance assertion failure was reported; this does not establish that
  the full clearance check passes. No test or timeout was changed.
- Only this design document was added; application code was unchanged.

This assessment inspected the data contracts, both collections, program and
cue compilation, figure planning, player lifecycle, rig architecture, coach,
journal/trainer, navigation, service worker, deployment configuration, and
development history/docs. It also consulted primary browser/accessibility
documentation. It did not re-audit every teaching claim or visually verify
every authored posture, and it did not exercise a real phone or paid coach API.

The inherited GitNexus index returned unrelated project results and could not
resolve this checkout's `buildClassTrack`; architecture findings above are
grounded in direct source reads rather than an asserted complete call graph.
