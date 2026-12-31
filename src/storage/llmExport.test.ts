import { describe, expect, it } from 'vitest';
import { buildLlmContextMarkdown } from './llmExport';
import type { CardHit } from './types';

function makeHit(
  id: string,
  poseId: string,
  poseOrder: number,
  completedAt: number,
  extra: Partial<CardHit> = {},
): CardHit {
  return {
    id,
    runId: id,
    dateKey: '2026-12-30',
    startedAt: completedAt - 60_000,
    completedAt,
    durationSec: 60,
    poseId,
    poseOrder,
    sets: 2,
    pace: 6,
    mode: 'card',
    segments: [],
    ...extra,
  };
}

describe('buildLlmContextMarkdown', () => {
  it('produces valid self-contained Markdown with glossary and empty-scope message when no hits exist', () => {
    const md = buildLlmContextMarkdown([], {
      scopeLabel: 'All sessions',
      exportedAt: '2026-12-31T12:00:00.000Z',
    });
    expect(md).toContain('# Personal Yoga & Breathwork Biomarker Log');
    expect(md).toContain('## 1. App & Recording Context');
    expect(md).toContain('## 2. Biomarker Glossary (Exact App Definitions)');
    expect(md).toContain('firstQuarterMean - lastQuarterMean');
    expect(md).toContain('Positive = heart rate settled lower across the sit');
    expect(md).toContain('Omitted on `variablePace` (heart-paced) sits');
    expect(md).toContain('No sessions match this export scope yet.');
    expect(md).toContain('## 5. Suggested Prompts to Ask Your LLM');
  });

  it('separates Card 0 baselines from per-posture 26 & 2 baselines, omits variablePace RSA, summarizes segment HR, and avoids dumping raw samples', () => {
    const breathHits: CardHit[] = [3, 4, 5, 6].map((delta, i) =>
      makeHit(`ns-${i}`, 'nadi-shodhana', 0, Date.UTC(2026, 11, 27 + i, 14, 0), {
        dateKey: `2026-12-${27 + i}`,
        sets: 1,
        durationSec: 180,
        segments: [
          {
            index: 0,
            label: 'Nadi Shodhana · 6 rounds',
            kind: 'set',
            startSec: 0,
            endSec: 180,
            recommendedBreaths: 12,
            breathSec: 12,
            isPulse: false,
            inhaleSec: 6,
            holdSec: i === 3 ? 0 : 4,
            exhaleSec: 6,
            ...(i === 3 ? { variablePace: true } : {}),
          },
        ],
        hrSummary: {
          startBpm: 74,
          peakBpm: 78,
          minBpm: 66,
          endBpm: 74 - delta,
          settlingDeltaBpm: delta,
          rmssdMs: 42 + i * 3,
          rmssdEarlyMs: 38,
          rmssdLateMs: 48,
          rsaAmplitudeBpm: 4.5 + i * 0.4,
          coherence: 0.42 + i * 0.08,
          sampleCount: 180,
          hasRrIntervals: true,
          contactQuality: 'good',
        },
        breathSummary: {
          heardCount: 11,
          recommendedCount: 12,
          confidence: 'clear',
          micSource: 'earbud',
          cueGated: false,
          breathsPerMin: 4.0,
          leftNostrilSnrDb: 14.2,
          rightNostrilSnrDb: 13.8,
          nostrilBalance: 'balanced',
        },
        ...(i === 0 ? { reflection: 'Calm steady finish\nwith slow exhale.' } : {}),
      }),
    );

    const cobraHits: CardHit[] = [0, 1].map((i) =>
      makeHit(`cobra-${i}`, 'cobra', 16, Date.UTC(2026, 11, 29 + i, 15, 0), {
        dateKey: `2026-12-${29 + i}`,
        durationSec: 64,
        segments: [
          {
            index: 0,
            label: 'First set',
            kind: 'set',
            startSec: 0,
            endSec: 18,
            recommendedBreaths: 3,
            breathSec: 6,
            isPulse: false,
          },
          {
            index: 1,
            label: 'Rest',
            kind: 'rest',
            startSec: 18,
            endSec: 38,
            recommendedBreaths: 3,
            breathSec: 6,
            isPulse: false,
          },
          {
            index: 2,
            label: 'Second set',
            kind: 'set',
            startSec: 38,
            endSec: 56,
            recommendedBreaths: 3,
            breathSec: 6,
            isPulse: false,
          },
        ],
        hrSamples: [
          { tSec: 2, bpm: 84 },
          { tSec: 12, bpm: 102 },
          { tSec: 17, bpm: 98 },
          { tSec: 24, bpm: 90 },
          { tSec: 36, bpm: 82 },
          { tSec: 42, bpm: 88 },
          { tSec: 50, bpm: 108 },
          { tSec: 55, bpm: 104 },
        ],
        hrSummary: {
          startBpm: 84,
          peakBpm: 108,
          minBpm: 82,
          endBpm: 104,
          recoveryDropBpm: 20,
          recoveryRateBpmPerMin: 60,
          sampleCount: 8,
          hasRrIntervals: false,
          contactQuality: 'good',
        },
        breathSummary: {
          heardCount: 7,
          recommendedCount: 9,
          confidence: 'faint',
          micSource: 'built-in',
          cueGated: false,
          longestGapSec: 12,
          holdGapCount: 1,
        },
      }),
    );

    const md = buildLlmContextMarkdown([...breathHits, ...cobraHits], {
      scopeLabel: 'All sessions',
      exportedAt: '2026-12-31T12:00:00.000Z',
      labelForHit: (h) => (h.poseId === 'cobra' ? '#16 Cobra Pose' : 'Card 0 · Nadi Shodhana'),
    });

    // Separate baseline sections + cross-session test for 4 Card 0 sits
    expect(md).toContain('### Seated Card 0 · Breathwork Baselines');
    expect(md).toContain('Cross-session test (Mean settling across sits):');
    expect(md).toContain('### 26 & 2 Per-Posture Baselines');
    expect(md).toContain('| #16 Cobra Pose | 2 |');
    expect(md).toContain('-20 bpm (n=2)');

    // Nostril balance & single-line reflection note preserved
    expect(md).toContain('nostril L 14.2 / R 13.8 dB SNR (balanced)');
    expect(md).toContain('Field note: "Calm steady finish with slow exhale."');

    // variablePace sit prints "variable heart pace" and suppresses its RSA/R² line
    const varPaceIdx = md.indexOf('Protocol: variable heart pace');
    expect(varPaceIdx).toBeGreaterThan(-1);
    const varPaceBlock = md.slice(varPaceIdx, md.indexOf('### ', varPaceIdx + 1) === -1 ? md.length : md.indexOf('### ', varPaceIdx + 1));
    expect(varPaceBlock).not.toContain('RSA ');

    // Multi-segment Cobra HR breakdown included without dumping raw JSON hrSamples array
    expect(md).toContain('- First set (0–18s): 84→102→98 bpm (min 84, n=3)');
    expect(md).toContain('- Rest (18–38s): 90→90→82 bpm (min 82, n=2)');
    expect(md).toContain('- Second set (38–56s): 88→108→104 bpm (min 88, n=3)');
    expect(md).not.toContain('"hrSamples"');
    expect(md).toContain('longest gap 12s (1 holds >=10s)');
  });

  it('keeps Walking Ujjayi baselines out of seated Card 0 numbers and omits raw GPS', () => {
    const breath = makeHit('ns-iso', 'nadi-shodhana', 0, Date.UTC(2026, 11, 30, 14, 0), {
      durationSec: 180,
      hrSummary: {
        startBpm: 70,
        peakBpm: 74,
        minBpm: 64,
        endBpm: 68,
        settlingDeltaBpm: 3,
        sampleCount: 180,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
    });
    const cobra = makeHit('cobra-iso', 'cobra', 16, Date.UTC(2026, 11, 30, 15, 0), {
      durationSec: 64,
      hrSummary: {
        startBpm: 84,
        peakBpm: 108,
        minBpm: 82,
        endBpm: 104,
        sampleCount: 8,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
    });
    const yogaOnly = buildLlmContextMarkdown([breath, cobra], {
      scopeLabel: 'All sessions',
      exportedAt: '2026-12-31T12:00:00.000Z',
      labelForHit: (h) => (h.poseId === 'cobra' ? '#16 Cobra Pose' : 'Card 0 · Nadi Shodhana'),
    });
    const card0 = yogaOnly.slice(
      yogaOnly.indexOf('### Seated Card 0 · Breathwork Baselines'),
      yogaOnly.indexOf('### 26 & 2 Per-Posture Baselines'),
    );
    const poses = yogaOnly.slice(
      yogaOnly.indexOf('### 26 & 2 Per-Posture Baselines'),
      yogaOnly.indexOf('## 4. Chronological Session Log'),
    );

    const walk = makeHit('walk-1', 'nadi-shodhana', 0, Date.UTC(2026, 11, 31, 12, 40), {
      durationSec: 1800,
      activity: 'walking',
      walkDistanceM: 2400,
      walkTurnaround: true,
      walkReturned: true,
      walkTargetMin: 30,
      soundscapeId: 'hypnotic-choir',
      peakStage: 4,
      hrSummary: {
        startBpm: 96,
        peakBpm: 118,
        minBpm: 94,
        endBpm: 110,
        sampleCount: 1800,
        hasRrIntervals: false,
        contactQuality: 'good',
      },
      segments: [
        {
          index: 0,
          label: 'Ujjayi · Walking · 40 rounds',
          kind: 'set',
          startSec: 0,
          endSec: 1800,
          recommendedBreaths: 40,
          breathSec: 6,
          isPulse: false,
        },
      ],
    });

    const mixed = buildLlmContextMarkdown([breath, cobra, walk], {
      scopeLabel: 'All sessions',
      exportedAt: '2026-12-31T12:00:00.000Z',
      labelForHit: (h) =>
        h.activity === 'walking'
          ? 'Walking Ujjayi'
          : h.poseId === 'cobra'
            ? '#16 Cobra Pose'
            : 'Card 0 · Nadi Shodhana',
    });

    expect(mixed).toContain('Walking Ujjayi: 1');
    expect(mixed).toContain('### Walking Ujjayi Baselines');
    expect(mixed).toContain('distance 2400 m');
    expect(mixed).toContain('turnaround reached');
    expect(mixed).toContain('soundscape hypnotic-choir');
    expect(mixed).toContain('peak Stage 4');
    const seatedSlice = mixed.slice(
      mixed.indexOf('### Seated Card 0 · Breathwork Baselines'),
      mixed.indexOf('### Walking Ujjayi Baselines'),
    );
    expect(seatedSlice).not.toContain('soundscape hypnotic-choir');
    expect(mixed).not.toContain('42.36');
    expect(mixed).not.toContain('-71.06');
    expect(mixed).not.toContain('Zone 2');

    const mixedCard0 = mixed.slice(
      mixed.indexOf('### Seated Card 0 · Breathwork Baselines'),
      mixed.indexOf('### Walking Ujjayi Baselines'),
    );
    expect(mixedCard0).toContain('Closing HR:** 68.0 bpm');
    expect(mixedCard0).not.toContain('110');
    const mixedPoses = mixed.slice(
      mixed.indexOf('### 26 & 2 Per-Posture Baselines'),
      mixed.indexOf('### Walking Ujjayi Baselines'),
    );
    expect(mixedPoses).toBe(poses);
    expect(card0).toContain('Closing HR:** 68.0 bpm');
  });
});
