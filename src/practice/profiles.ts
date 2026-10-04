/** Practice timing is authored separately from the book's descriptive prose.
 * Tuples address held rig stages, never guessed from an English pose name.
 * Seconds choose the short end of the cited range. Untimed forms use an
 * explicitly labelled practice timer, not a claim about the source.
 */
export interface PracticeProfile {
  holds: readonly (readonly [stage: number, seconds: number])[];
  timer?: boolean;
  repeats?: number;
  /** A breath technique is self-paced, never a timed breath retention. */
  manualHolds?: boolean;
  /** Announce a grouped instruction before its first held position. */
  instructionStages?: Readonly<Record<number, number>>;
  /** Stop before a demonstration loops back into its opening crossing. */
  end?: number;
  preparation?: { id: string; through: number };
  /** Sheets that end in a demanding starting position need an explicit exit. */
  exit?: string;
}

export const PRACTICE_PROFILES: Record<string, PracticeProfile> = {
  'adho-mukha-svanasana': { holds: [[3, 60]] },
  'ardha-baddha-padma-paschimottanasana': { holds: [[3, 30], [9, 30]] },
  'ardha-matsyendrasana': { holds: [[3, 30], [9, 30]] },
  'ardha-navasana': { holds: [[2, 20]] },
  'baddha-konasana': { holds: [[5, 30], [6, 30]], timer: true },
  'baddha-padmasana': { holds: [[4, 30], [19, 30]], timer: true, end: 26, preparation: { id: 'padmasana', through: 3 } },
  'bharadvajasana': { holds: [[3, 30], [9, 30]] },
  'bhujangasana-i': { holds: [[2, 20]], repeats: 2 },
  'chaturanga-dandasana': { holds: [[1, 15], [2, 30]], timer: true },
  'dandasana': { holds: [[2, 30]], timer: true },
  'dhanurasana': { holds: [[3, 20]] },
  'eka-pada-sarvangasana': { holds: [[2, 20], [4, 20]] },
  'halasana': { holds: [[5, 60]] },
  'janu-sirsasana': { holds: [[2, 30], [6, 30]] },
  'jatara-parivartanasana': { holds: [[3, 20], [5, 20]] },
  'karnapidasana': { holds: [[4, 30]] },
  'maha-mudra': { holds: [[3, 60], [6, 60]], manualHolds: true },
  'marichyasana-i': { holds: [[3, 30], [9, 30]] },
  'marichyasana-ii': { holds: [[3, 30], [9, 30]] },
  'matsyasana': { holds: [[4, 30], [20, 30]], end: 28, preparation: { id: 'padmasana', through: 3 } },
  'padahastasana': { holds: [[4, 20]] },
  'padangusthasana': { holds: [[4, 20]] },
  'padmasana': { holds: [[3, 30], [9, 30]], timer: true },
  'paripurna-navasana': { holds: [[2, 30]] },
  'parsva-halasana': { holds: [[3, 30], [5, 30]] },
  'parsva-pindasana-in-sarvangasana': {
    holds: [[4, 20], [6, 20], [14, 20], [16, 20]],
    instructionStages: { 16: 14 },
    preparation: { id: 'salamba-sarvangasana-i', through: 5 },
    exit: 'Release the shoulderstand at your own pace. Continue only after you have lowered and settled.',
  },
  'parsvaika-pada-sarvangasana': { holds: [[2, 20], [4, 20]] },
  'parsvottanasana': { holds: [[4, 20], [9, 20]] },
  'parvatasana': { holds: [[3, 60], [18, 60]], end: 26, preparation: { id: 'padmasana', through: 3 } },
  'paschimottanasana': { holds: [[3, 60]] },
  'pindasana-in-sarvangasana': {
    holds: [[3, 20], [9, 20]], preparation: { id: 'salamba-sarvangasana-i', through: 5 },
    exit: 'Release the remaining foot and return to shoulderstand, then lower at your own pace. Continue when you have settled.',
  },
  'prasarita-padottanasana': { holds: [[6, 30]] },
  'purvottanasana': { holds: [[2, 60]] },
  'salabhasana': { holds: [[1, 20], [4, 20]], timer: true },
  'salamba-sarvangasana-i': { holds: [[5, 300]] },
  'salamba-sirsasana-i': { holds: [[4, 120]] },
  'setu-bandha-sarvangasana': { holds: [[5, 30]] },
  'siddhasana': { holds: [[3, 30], [9, 30]], timer: true },
  'supta-konasana': { holds: [[5, 20]] },
  'supta-padangusthasana': { holds: [[3, 20], [9, 20]] },
  'supta-virasana': { holds: [[3, 30]], timer: true, preparation: { id: 'virasana', through: 1 },
    exit: 'Release the seated position at your own pace before moving on.' },
  'tadasana': { holds: [[2, 20], [3, 20]], timer: true },
  'trianga-mukhaikapada-paschimottanasana': { holds: [[4, 30], [9, 30]] },
  'upavistha-konasana': { holds: [[4, 30]] },
  'urdhva-dandasana': { holds: [[4, 10]] },
  'urdhva-dhanurasana': { holds: [[6, 30]] },
  'urdhva-mukha-svanasana': { holds: [[2, 30]] },
  'urdhva-padmasana-in-sarvangasana': { holds: [[3, 20], [7, 20]] },
  'ustrasana': { holds: [[4, 30]] },
  'uttanasana': { holds: [[2, 60]] },
  'utthita-parsvakonasana': { holds: [[3, 30], [5, 30]] },
  'utthita-trikonasana': { holds: [[3, 30], [5, 30]] },
  'virabhadrasana-i': { holds: [[4, 20], [7, 20]] },
  'virabhadrasana-ii': { holds: [[3, 20], [5, 20]] },
  'virasana': { holds: [[1, 30], [2, 60], [4, 60]], timer: true,
    exit: 'Release the seated position at your own pace before moving on.' },
  'yoga-mudrasana': { holds: [[4, 30], [20, 30]], timer: true, end: 28, preparation: { id: 'padmasana', through: 3 } },
};
