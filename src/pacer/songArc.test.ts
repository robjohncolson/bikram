import { describe, expect, it } from 'vitest';
import {
  applySongArcEvent,
  createSongArcState,
  songStageForClearBreaths,
  songStageLabel,
} from './songArc';

function clearTimes(n: number) {
  let state = createSongArcState();
  for (let i = 0; i < n; i++) state = applySongArcEvent(state, { type: 'clear-breath' });
  return state;
}

describe('Ujjayi 4-stage song arc', () => {
  it('climbs Stage 1 to Stage 4 from consecutive clear synced breaths', () => {
    expect(songStageForClearBreaths(0)).toBe(1);
    expect(clearTimes(3).stage).toBe(1);
    expect(clearTimes(4).stage).toBe(2);
    expect(clearTimes(8).stage).toBe(3);
    const peak = clearTimes(12);
    expect(peak.stage).toBe(4);
    expect(peak.peakStage).toBe(4);
    expect(songStageLabel(peak.peakStage)).toBe('Stage 4');
  });

  it('steps down one stage after two missed breaths and re-drops when rhythm returns', () => {
    let state = clearTimes(12);
    expect(state.stage).toBe(4);
    state = applySongArcEvent(state, { type: 'missed-breath' });
    expect(state.stage).toBe(4);
    state = applySongArcEvent(state, { type: 'missed-breath' });
    expect(state.stage).toBe(3);
    expect(state.brokenDown).toBe(true);
    expect(state.peakStage).toBe(4);

    state = applySongArcEvent(state, { type: 'clear-breath' });
    state = applySongArcEvent(state, { type: 'clear-breath' });
    state = applySongArcEvent(state, { type: 'clear-breath' });
    state = applySongArcEvent(state, { type: 'clear-breath' });
    expect(state.stage).toBe(4);
    expect(state.brokenDown).toBe(false);
  });

  it('breaks down on pause without resetting to Stage 1, then recovers after resume', () => {
    let state = clearTimes(8);
    expect(state.stage).toBe(3);
    state = applySongArcEvent(state, { type: 'pause' });
    expect(state.stage).toBe(2);
    expect(state.paused).toBe(true);
    state = applySongArcEvent(state, { type: 'clear-breath' });
    expect(state.stage).toBe(2);
    state = applySongArcEvent(state, { type: 'resume' });
    for (let i = 0; i < 4; i++) state = applySongArcEvent(state, { type: 'clear-breath' });
    expect(state.stage).toBe(3);
  });

  it('treats a sharp confidence drop like a missed breath', () => {
    let state = clearTimes(4);
    state = applySongArcEvent(state, { type: 'confidence-drop' });
    state = applySongArcEvent(state, { type: 'confidence-drop' });
    expect(state.stage).toBe(1);
  });
});
