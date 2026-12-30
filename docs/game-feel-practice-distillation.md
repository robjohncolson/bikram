# Game-feel distillation for this practice app

Analysis, 2026-12-29. Source post: [Gogna (@gognaa), “20 game design tricks”](https://x.com/gognaa/status/2137959034422776174).

This document is the brief. Read it in full before changing code. The tweet’s own pro tip is “give your AI the link to this post for faster implementation.” Do **not** fetch that post and implement the 20 cards. Distill them through this app’s practice contract.

The post is a 20-image carousel titled *Game Mechanics That Make Games Fun*. The tweet text is only:

> Use these 20 game design tricks to make your game dangerously ADDICTIVE.

The cards themselves are ordinary game-feel patterns: visible choice, timing, progress, retry. Those can serve practice. Addiction, loss, jackpots, and score-chasing do not belong here.

---

## 1. Product contract this analysis must obey

Primary spec: [`docs/modular-cards-observatory-spec.md`](./modular-cards-observatory-spec.md).

Non-negotiable, restated for this brief:

- **Zero upfront commitment.** Tap and start. Do not add a playlist ritual before movement.
- **Zero guilt, zero streaks.** Track what was touched. Never incomplete-class shame, broken streaks, or “you lost the combo.”
- **Observatory, never prescriptive.** Heart rate and breath are calm field notes. No targets, alerts, red/green pass-fail, or “get HR to X.”
- **Low executive function.** Checking out after one card is a finished practice.
- **Honest numbers.** Never fake a near-miss, a breath count, or a recovery drop.
- **Calm teacher voice.** Second person. Traditional claims stay “traditionally said to…”. No casino language on the stage.

Live surfaces today:

| Route | Role |
| --- | --- |
| `/` | Today’s Deck + `StudioStage` while a card, ladder, or class is running |
| `/sequence` | Full sequence overview |
| `/pose/:id` | Posture guide |
| `/nadi-shodhana` | Alternate-nostril breath practice with candle, sparkles, optional mic/HR |
| `/sensors` | Unlisted diagnostic workbench |

Default Begin starts card `#1` and flows forward in canonical order. Completed cards auto-save to IndexedDB. Checkout can keep a partial hit. The stamp strip shows hit counts (`0` / `1` / `2` / `3+`) for Today or the last 7 days.

---

## 2. What the 20 cards actually say

Each card has an abstract, a build recipe, a game example, and a common mistake. Summaries below are the mechanics, in our words.

1. **Risk and Reward.** Offer a safe path and a riskier path to the same goal. Put the prize next to the danger. Show both before the choice. Nobody is forced to be brave. Mistake: paying so much for risk that the safe path is worthless.
2. **Press Your Luck.** Let the player bank what they have, or bet it on one more step. The pot grows; a slip takes all of it. Mistake: banking automatically, which removes the decision.
3. **The Combo Meter.** Reward not stopping. A short timer drains; each hit refills it and raises a multiplier. Mistake: letting one repeated move keep the combo alive forever.
4. **Perfect Timing.** The same action is worth more inside a small window. Normal timing still works. Celebrate a perfect hit. Mistake: hiding the cue.
5. **Pick One of Three.** After a beat, offer three upgrades and keep one. Each should change play. Mistake: one option that is always best.
6. **Synergy.** Two weak things together do far more than the sum. Tag items so they react. Mistake: balancing until nothing is ever strong.
7. **Hard Counters.** Every strong thing is weak to something else, so the player keeps adapting. Mistake: counters so strong the fight is decided before it starts.
8. **One Resource, Two Uses.** Spend the same scarce resource on two needed things. Earn it by playing. Mistake: refilling it for free over time.
9. **Telegraphed Danger.** Warn before the hit: wind-up, strike, recover. Mistake: the same wind-up for two different attacks.
10. **The Power Spike.** After pressure, a short window of being unstoppable, then hunted again. Mistake: handing it out so often that strong becomes normal.
11. **The Comeback.** Help whoever is behind, without guaranteeing the win. Fade the help as they catch up. Mistake: slowing the leader for no visible reason.
12. **The Closing Space.** Shrink the safe area over time so the match builds to a finish. Mistake: closing so fast that players die to the zone.
13. **So Close.** On a loss, show how near they were, their best, and the goal. Put retry under that bar. Mistake: faking the near miss.
14. **Instant Retry.** Put the player back in under a second. Same start, no menus. Mistake: a slow fail animation nobody can skip.
15. **The Surprise Reward.** Most rewards small, a few huge, unknown which. Always give something. Mistake: selling the surprise for real money.
16. **Race Your Ghost.** Compete with your own best run. Show the live gap. Mistake: only offering the world record.
17. **The Hidden Shortcut.** Hide a faster path that takes skill to find and use. Mistake: hiding it so well nobody finds it.
18. **Tension and Release.** Follow every intense moment with a quiet one. Save the highest peak for last. Mistake: constant action until it is only noise.
19. **Tools That Open the World.** Show a place that cannot be reached yet. Later, give a tool that opens it and is useful elsewhere. Mistake: a tool that works on one door and is never used again.
20. **Systems That Collide.** Simple rules that affect each other, so players invent outcomes. Mistake: blocking every clever solution so only the designer’s works.

---

## 3. Translation rule

Keep the **feel**: visible choice, readable timing, honest progress, fast return to the mat.

Drop the **casino**: loss of saved work, multipliers, jackpots, pressure clocks, fail states, “addictive” as a goal.

A useful test: if the change would make someone open the app to protect a number, it is the wrong distillation. If it would make the next honest card easier to start, or make attention during the breath easier to notice, it is the right one.

---

## 4. What the app already has

These tweet cards already exist here, in teacher language:

| Already present | Where |
| --- | --- |
| Safe vs fuller path | `1 set` / `2 sets`; one card vs ladder vs short class |
| Auto-save of finished work | Completed cards log as they finish; checkout can keep a partial |
| Coverage without streaks | 26-pip stamp strip, Today / 7 days |
| Readable timing | Breath ring, phase label, Nadi pips, change cues on the grid |
| Quiet timing feedback | Breath sparkles and the Nadi candle shift with aligned vs reversed breath |
| Sensors as optional tools | Mic unlocks sparkles/sync; HR unlocks halo and heart-paced breath |
| Field-note traces | `CardTrace` shows HR curve, breath ticks, recommended grid |
| Retry | Log **Redo**; partial ladder **Continue to #N** |
| Tension and release | Standing work, savasana, floor work, closing rest are the sequence itself |

Helpers already written and unused in the UI:

- `summarizeDeck(...).frontierOrder` in `src/storage/deckStats.ts`
- `summarizeDeck(...).recencyByPoseId` (`today` / `recent` / `fading` / `untouched`)
- `pickWildcardOrder(...)` — the modular-cards spec later **removed** the “Deal me one” button as extra cognitive load. Do not restore that button unless Robert asks.

Current checkout returns straight to the threshold. Partial hits already appear in the rail as `Partial · duration`. `CardTrace` already appends `partial` when `completed === false`.

---

## 5. Card-by-card mapping

### Keep, translated

**1. Risk and Reward → two honest depths, both finish.**  
`1 set` is the shorter path. `2 sets` is the classic path. One card, a `1 → N` ladder, and the short class are all valid finishes. Show time and what will actually be practiced. Never make the shorter path feel like a failed class.

**2. Press Your Luck → keep going is optional; stopping keeps the deck.**  
After a card finishes, playback already continues in order. The live choice is stay, or check out with every finished card kept. Auto-save stays. Do not wipe hits because the practitioner stopped. The tweet’s “take everything on a slip” has no place here. The useful remainder is the decision: one more card, or leave.

**4. Perfect Timing → notice when the breath lands on the count.**  
Nadi already says `Breath in sync` / `Breath reversed`. Studio sparkles already spawn on aligned breath and decay on counter breath. The cue is visible: ring, phase word, candle, sparkles. Normal practice still works with the mic off. Celebrate with warmth and light, never with a score.

**6. Synergy → mic and heart together.**  
Mic alone gives sparkles and sync. HR alone gives the halo and heart pace. Together, heart-paced breath can follow the pulse while the sparkles follow the heard breath. Keep both optional. Sensors degrade silently.

**9. Telegraphed Danger → the class already warns.**  
Walk-in lines, warn ticks, and change cues on the last exhale are the wind-up. Keep them readable. Do not add enemy-style attack tells.

**11. The Comeback → fading cards, without nagging.**  
The spec already asked for a gentle recency patina. `recencyByPoseId` is computed and unused. Quiet pip contrast for `fading` / `untouched` can invite the next card. Help is a chance to practice that card. Never a free stamp, never a guilt banner, never a streak rescue.

**13. So Close → honest partial progress.**  
Partial hits already store `durationSec` and `plannedDurationSec`. Checkout or the rail can say `Card 7 · 2:10 of 3:40` and offer **Redo**. The number must be the real elapsed time. Never inflate a near-finish.

**14. Instant Retry → Redo, already on the log.**  
After checkout, landing on that same card with Begin ready is enough. Keep the existing **Redo** on an expanded hit. Do not add a fail screen.

**16. Race Your Ghost → last honest trace, as a field note.**  
The spec already wants per-card stacks: Hit #1 cold vs Hit #3 warm. Overlay today’s `CardTrace` on the previous hit for that pose. Compare recovery, heard breaths, or time stayed. The opponent is your last run. No world record, no “you lost to yesterday.”

**18. Tension and Release → protect the rests.**  
Savasana, sit-up interludes, and the closing rest stay quiet. Juice belongs on the work. The rest is what makes the work feel like work. Do not add sparkle storms or combo audio to savasana.

**19. Tools That Open the World → sensors reveal a quieter room.**  
Show, on the threshold, what connecting the mic or HR will make visible: sparkles, sync, halo, heart pace. After they connect, those tools stay useful on every card and on Nadi Shodhana. Do not lock postures behind sensors.

**20. Systems That Collide → keep the existing couplings.**  
Breath grid, heard breath, heart pace, figure, and cues already affect each other. Leave room for the practitioner’s own use: one card, a ladder, heart pace, mic off. Do not script a single “correct” way to juice the session.

### Use only with care

**5. Pick One of Three.**  
The threshold already has Begin, Jump to pose, and Audio & pace. Three extra start buttons on the home screen would fight low executive function. If a choice is offered, keep it collapsed or secondary: one card, ladder through today’s frontier, short class. Default Begin stays `#1`.

**8. One Resource, Two Uses.**  
Attention and breath are already the resource. Do not add an energy bar, stamina, or a scarce meter that must be spent.

**10. The Power Spike.**  
A rare warm moment when several breaths land in sync is enough, if it stays quiet. No “unstoppable” window, no countdown, no music sting.

### Leave out

| Card | Why it stays out |
| --- | --- |
| 2, lose-it-all half | Stopping must keep the deck |
| 3. Combo Meter | A draining timer and x4 multiplier turn breath into a score chase and violate zero streaks |
| 7. Hard Counters | Postures are a sequence, not rock-paper-scissors |
| 12. Closing Space | Time pressure on a hold is harsh |
| 15. Surprise Reward | Variable rewards train checking the app; the spec forbids streak/reward loops |
| 17. Hidden Shortcut | Skipping the work is the opposite of the practice |

Also leave out: lives, XP, badges, daily quests, leaderboards, loot, FOMO timers, and any copy that says addictive, combo, jackpot, or fail.

---

## 6. Smallest version worth building

If Robert asks to implement, the tight cut is four pieces. Do not expand it into all 20 cards.

1. **Threshold recency.** Color the existing 26 stamp pips with `recencyByPoseId` as well as hit count. Keep the strip quiet. Do not add a wildcard button.
2. **Quiet aligned-breath warmth.** If several consecutive breaths stay aligned, let sparkles or the candle warm a little more. A miss returns to the current neutral/counter look. No counter, no multiplier, no sound sting. Mic off stays a full practice.
3. **Honest partial line.** On checkout or on the just-logged rail card, show elapsed vs planned for a partial hit, with **Redo**. Use stored `durationSec` / `plannedDurationSec`.
4. **Last-trace overlay.** On an expanded hit, optionally draw the previous hit of the same pose as a faint second trace. Caption it as a field note, same observatory language as `CardTrace`.

Out of this cut unless Robert asks:

- Changing default Begin away from `#1`
- Restoring “Deal me one”
- A three-button start chooser on the home screen
- Combo meters, scores, streaks, jackpots
- Any Nadi change beyond the existing sync note and candle/sparkle response
- Any change to posture content, cautions, or the breath grid

---

## 7. Files a later implementation would touch

Read these before editing:

- `docs/modular-cards-observatory-spec.md` — product contract
- `src/views/Practice.tsx` — threshold, stamp strip, rail, checkout, complete dialog
- `src/views/StudioStage.tsx` — live stage, sparkles, breath sync
- `src/views/NadiShodhana.tsx` — candle, sparkles, sync note
- `src/components/BreathSparkles.tsx` and `src/components/sparklesEngine.ts`
- `src/components/CandleFlame.tsx`
- `src/components/CardTrace.tsx`
- `src/storage/deckStats.ts` and `src/storage/types.ts`
- `src/storage/index.ts` — views import storage only from here

Conventions that still apply:

- Views import data/pacer/sensors/storage only from each module’s `index.ts`
- CSS colors only through `src/styles/global.css` tokens
- `import type`, no enums
- Observatory language: `~7 breaths heard · grid 8`, never a red X
- `npm test`, `npx tsc -b`, `npm run lint`, `npm run build` stay green

---

## 8. One-sentence brief

Make the next honest practice easy to start, make attention visible while the breath is happening, and make stopping safe.
