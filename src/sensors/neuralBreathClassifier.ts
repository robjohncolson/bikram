export type NeuralClassifierStatus = 'off' | 'loading' | 'ready' | 'error';

export interface NeuralAudioCategory {
  categoryName: string;
  score: number;
}

export interface NeuralAudioVerdict {
  label: 'breath' | 'non-breath' | 'uncertain';
  breathScore: number;
  nonBreathScore: number;
  topLabel: string;
  confidence: number;
  atMs: number;
}

export interface NeuralBreathClassifier {
  start(): Promise<void>;
  getStatus(): NeuralClassifierStatus;
  pushPcm(samples: Float32Array, sampleRate: number, nowMs?: number): void;
  getLatestVerdict(nowMs?: number): NeuralAudioVerdict | null;
  dispose(): void;
}

const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@1.5.0/wasm';
const YAMNET_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';

export const NEURAL_NONBREATH_CONFIDENCE = 0.35;

const BREATH_TERMS = [
  'breathing',
  'sigh',
  'pant',
  'gasp',
  'snort',
  'wheeze',
  'snoring',
] as const;

const NON_BREATH_TERMS = [
  'speech',
  'conversation',
  'narration',
  'babbling',
  'chatter',
  'crowd',
  'laughter',
  'music',
  'singing',
  'musical instrument',
  'guitar',
  'piano',
  'drum',
  'dishes',
  'cutlery',
  'silverware',
  'clinking',
  'glass',
  'applause',
  'television',
  'radio',
  'traffic',
  'motor vehicle',
  'vehicle',
  'car',
  'truck',
  'bus',
  'motorcycle',
  'rail',
  'train',
  'aircraft',
  'airplane',
  'engine',
  'idling',
  'accelerating',
  'vroom',
  'siren',
  'horn',
  'air brake',
  'road',
  'tire',
  'skidding',
  'wind',
  'howl',
  'air conditioning',
  'mechanical fan',
  'ventilation',
  'hum',
  'rumble',
  'noise',
  'static',
  'hiss',
  'whoosh',
  'swoosh',
  'vibration',
  'outside, urban',
  'environmental noise',
  'typing',
  'telephone',
  'cough',
  'throat clearing',
  'door',
  'footsteps',
  'dog',
  'bark',
] as const;

function matchesAny(name: string, terms: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return terms.some((t) => lower.includes(t));
}

/**
 * Maps raw YAMNet AudioSet categories into a simple breath / non-breath verdict.
 * Pure helper so tests cover café speech, music, clatter, and breath classification
 * without downloading the WASM runtime.
 */
export function mapYamnetCategoriesToVerdict(
  categories: readonly NeuralAudioCategory[],
  nowMs: number = performance.now(),
): NeuralAudioVerdict {
  let breathScore = 0;
  let nonBreathMax = 0;
  let nonBreathSum = 0;
  let topLabel = '';
  let topScore = 0;

  for (const cat of categories) {
    const score = Number.isFinite(cat.score) ? Math.max(0, Math.min(1, cat.score)) : 0;
    if (score > topScore) {
      topScore = score;
      topLabel = cat.categoryName;
    }
    if (matchesAny(cat.categoryName, BREATH_TERMS)) {
      breathScore = Math.max(breathScore, score);
    } else if (matchesAny(cat.categoryName, NON_BREATH_TERMS)) {
      nonBreathMax = Math.max(nonBreathMax, score);
      nonBreathSum += score;
    }
  }

  // Combine split probability mass across co-occurring car/highway labels
  const nonBreathScore = Math.max(nonBreathMax, Math.min(1, nonBreathSum * 0.72));

  let label: NeuralAudioVerdict['label'];
  let confidence: number;
  if (breathScore >= 0.25 && breathScore >= nonBreathScore * 0.85) {
    label = 'breath';
    confidence = breathScore;
  } else if (nonBreathScore >= NEURAL_NONBREATH_CONFIDENCE && nonBreathScore > breathScore * 1.4) {
    label = 'non-breath';
    confidence = nonBreathScore;
  } else {
    label = 'uncertain';
    confidence = Math.max(breathScore, nonBreathScore);
  }

  return {
    label,
    breathScore: Math.round(breathScore * 1000) / 1000,
    nonBreathScore: Math.round(nonBreathScore * 1000) / 1000,
    topLabel,
    confidence: Math.round(confidence * 1000) / 1000,
    atMs: nowMs,
  };
}

interface MediaPipeClassifierLike {
  classify(
    audioData: Float32Array,
    sampleRate: number,
  ): Array<{ classifications?: Array<{ categories?: Array<{ categoryName?: string; score?: number }> }> }>;
  close(): void;
}

const RING_SEC = 0.975;
const MIN_FILL_SEC = 0.5;
const INFER_INTERVAL_MS = 350;
const VERDICT_TTL_MS = 1200;

/**
 * On-device, opt-in YAMNet audio classifier powered by `@mediapipe/tasks-audio`.
 * Dynamically imports the runtime only when enabled so the default app bundle
 * stays lean, and runs 100% locally in WebAssembly — audio never leaves the device.
 */
export function createNeuralBreathClassifier(opts: {
  onStatus?: (status: NeuralClassifierStatus, detail?: string) => void;
  onVerdict?: (verdict: NeuralAudioVerdict) => void;
} = {}): NeuralBreathClassifier {
  let status: NeuralClassifierStatus = 'off';
  let classifier: MediaPipeClassifierLike | null = null;
  let ring: Float32Array | null = null;
  let ringRate = 0;
  let writeIdx = 0;
  let filled = 0;
  let lastInferMs = -Infinity;
  let latestVerdict: NeuralAudioVerdict | null = null;
  let disposed = false;

  const setStatus = (next: NeuralClassifierStatus, detail?: string) => {
    status = next;
    opts.onStatus?.(next, detail);
  };

  function ensureRing(sampleRate: number) {
    const cap = Math.max(1024, Math.round(sampleRate * RING_SEC));
    if (!ring || ringRate !== sampleRate || ring.length !== cap) {
      ring = new Float32Array(cap);
      ringRate = sampleRate;
      writeIdx = 0;
      filled = 0;
    }
  }

  return {
    async start(): Promise<void> {
      if (status === 'ready' || status === 'loading') return;
      disposed = false;
      setStatus('loading');
      try {
        const mod = await import('@mediapipe/tasks-audio');
        if (disposed) return;
        const fileset = await mod.FilesetResolver.forAudioTasks(WASM_ROOT);
        if (disposed) return;
        const created = await mod.AudioClassifier.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: YAMNET_MODEL_URL,
          },
          maxResults: 8,
          scoreThreshold: 0.08,
        });
        if (disposed) {
          created.close();
          return;
        }
        classifier = created as unknown as MediaPipeClassifierLike;
        setStatus('ready');
      } catch (err) {
        if (disposed) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not load on-device neural audio classifier.';
        classifier = null;
        setStatus('error', msg);
      }
    },

    getStatus(): NeuralClassifierStatus {
      return status;
    },

    pushPcm(samples: Float32Array, sampleRate: number, nowMs: number = performance.now()): void {
      if (status !== 'ready' || !classifier || samples.length === 0 || sampleRate <= 0) return;
      ensureRing(sampleRate);
      if (!ring) return;

      const cap = ring.length;
      for (let i = 0; i < samples.length; i++) {
        ring[writeIdx] = samples[i];
        writeIdx = (writeIdx + 1) % cap;
      }
      filled = Math.min(cap, filled + samples.length);

      if (filled < Math.round(sampleRate * MIN_FILL_SEC)) return;
      if (nowMs - lastInferMs < INFER_INTERVAL_MS) return;
      lastInferMs = nowMs;

      const linear = new Float32Array(filled);
      const start = (writeIdx - filled + cap) % cap;
      for (let i = 0; i < filled; i++) {
        linear[i] = ring[(start + i) % cap];
      }

      try {
        const results = classifier.classify(linear, sampleRate);
        const rawCats = results[0]?.classifications?.[0]?.categories ?? [];
        const cats: NeuralAudioCategory[] = rawCats.map((c) => ({
          categoryName: c.categoryName ?? '',
          score: c.score ?? 0,
        }));
        const verdict = mapYamnetCategoriesToVerdict(cats, nowMs);
        latestVerdict = verdict;
        opts.onVerdict?.(verdict);
      } catch {
        // Keep microphone running even if one classification frame fails
      }
    },

    getLatestVerdict(nowMs: number = performance.now()): NeuralAudioVerdict | null {
      if (!latestVerdict) return null;
      if (nowMs - latestVerdict.atMs > VERDICT_TTL_MS) return null;
      return latestVerdict;
    },

    dispose(): void {
      disposed = true;
      if (classifier) {
        try {
          classifier.close();
        } catch {
          // ignore close errors
        }
        classifier = null;
      }
      ring = null;
      ringRate = 0;
      writeIdx = 0;
      filled = 0;
      lastInferMs = -Infinity;
      latestVerdict = null;
      setStatus('off');
    },
  };
}
