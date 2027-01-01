export const HUM_MIN_HZ = 80;
export const HUM_MAX_HZ = 360;
export const HUM_HARMONICITY_MIN = 0.45;
export const HUM_SNR_MIN_DB = 4;

export interface HumDetectInput {
  phase: 'inhale' | 'exhale' | 'hold' | 'rest' | 'pulse';
  centroidHz?: number;
  harmonicity?: number;
  snrDb: number;
  flatness?: number;
  neuralTopLabel?: string;
}

export interface HumDetectResult {
  humming: boolean;
  amplitude: number;
}

export function isYamnetHumLabel(label: string | undefined): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  if (lower.includes('speech') || lower.includes('conversation')) return false;
  return lower.includes('hum');
}

export function isYamnetSpeechLabel(label: string | undefined): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  return (
    lower.includes('speech') ||
    lower.includes('conversation') ||
    lower.includes('narration') ||
    lower.includes('babbling')
  );
}

/** Sustained voiced hum in the Bhramari band. Silent frames return humming false. */
export function detectExhaleHum(input: HumDetectInput): HumDetectResult {
  if (input.phase !== 'exhale') return { humming: false, amplitude: 0 };
  if (!Number.isFinite(input.snrDb) || input.snrDb < HUM_SNR_MIN_DB) {
    return { humming: false, amplitude: 0 };
  }
  if (isYamnetSpeechLabel(input.neuralTopLabel)) {
    return { humming: false, amplitude: 0 };
  }
  const centroid = input.centroidHz;
  const inBand =
    typeof centroid === 'number' &&
    Number.isFinite(centroid) &&
    centroid >= HUM_MIN_HZ &&
    centroid <= HUM_MAX_HZ;
  const harmonic =
    typeof input.harmonicity === 'number' && input.harmonicity >= HUM_HARMONICITY_MIN;
  const tonal = typeof input.flatness === 'number' ? input.flatness < 0.18 : harmonic;
  const neuralHum = isYamnetHumLabel(input.neuralTopLabel);
  const humming = Boolean((inBand && (harmonic || tonal)) || (neuralHum && inBand));
  if (!humming) return { humming: false, amplitude: 0 };
  const amplitude = Math.max(0, Math.min(1, (input.snrDb - HUM_SNR_MIN_DB) / 14));
  return { humming: true, amplitude };
}

export function humCompatibleWithBreath(input: HumDetectInput): boolean {
  return detectExhaleHum(input).humming;
}
