/**
 * Hidden therapeutic remedial vault: 24 accessible classical poses whose
 * verified 3D rig sheets live under `src/data/rig/remedial/`.
 * Never linked in main navigation — used solely as safe context for DeepSeek
 * remedial evaluations and for playing prescribed remedial sessions inside
 * StudioStage.
 */

export type RemedialFamily = 'standing' | 'backbend' | 'seated' | 'twist' | 'restorative';

export interface RemedialVaultPose {
  id: string;
  rigId: string;
  englishName: string;
  sanskritName: string;
  family: RemedialFamily;
  targets: string[];
  helpsWith: string[];
  bilateral: boolean;
  defaultHoldSec: number;
  setup: string[];
  cues: string[];
  caution: string;
}

export const REMEDIAL_VAULT: readonly RemedialVaultPose[] = [
  {
    id: 'remedial:tadasana',
    rigId: 'remedial:tadasana',
    englishName: 'Mountain Pose',
    sanskritName: 'Tadasana',
    family: 'standing',
    targets: ['ankles-feet', 'quadriceps', 'abdominals', 'erector-spinae'],
    helpsWith: ['pranayama', 'half-moon', 'awkward', 'eagle', 'standing-head-to-knee', 'standing-bow', 'tree', 'toe-stand'],
    bilateral: false,
    defaultHoldSec: 36,
    setup: [
      'Stand tall with the big toes touching and heels slightly apart or together.',
      'Lift the kneecaps gently, broaden the chest, and let the arms hang softly beside the thighs.',
    ],
    cues: [
      'Spread your weight evenly across the base of each big toe, little toe, and the center of each heel.',
      'Draw the crown of the head up while letting the shoulders drop away from the ears.',
    ],
    caution: 'Widen the feet slightly if balance feels unsteady.',
  },
  {
    id: 'remedial:uttanasana',
    rigId: 'remedial:uttanasana',
    englishName: 'Standing Forward Fold',
    sanskritName: 'Uttanasana',
    family: 'standing',
    targets: ['hamstrings', 'calves', 'erector-spinae', 'neck'],
    helpsWith: ['half-moon', 'standing-head-to-knee', 'standing-separate-leg-stretching', 'standing-separate-leg-head-to-knee', 'head-to-knee-stretching'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Stand hip-width apart, lengthen up on an inhale, and hinge forward from the hips as you exhale.',
      'Rest the hands on the shins, ankles, or floor and let the head hang softly.',
    ],
    cues: [
      'Soften the knees slightly if the lower back rounds, letting the belly rest toward the thighs.',
      'Shift just a little weight toward the balls of the feet to lengthen the hamstrings evenly.',
    ],
    caution: 'Keep a gentle bend in the knees with low back sensitivity or tight hamstrings.',
  },
  {
    id: 'remedial:padangusthasana',
    rigId: 'remedial:padangusthasana',
    englishName: 'Big Toe Forward Fold',
    sanskritName: 'Padangusthasana',
    family: 'standing',
    targets: ['hamstrings', 'calves', 'erector-spinae', 'biceps'],
    helpsWith: ['half-moon', 'standing-separate-leg-stretching', 'standing-head-to-knee', 'head-to-knee-stretching'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Set the feet hip-width apart, fold forward, and hook the index and middle fingers around the big toes.',
      'Inhale to lengthen the spine forward, then exhale and draw the torso gently down.',
    ],
    cues: [
      'Widen the elbows out to the sides and keep the neck long and relaxed.',
      'Keep the grip light enough that you breathe steadily into the back ribs.',
    ],
    caution: 'Bend the knees as needed to keep the pelvis tipping forward rather than straining the lower back.',
  },
  {
    id: 'remedial:utthita-trikonasana',
    rigId: 'remedial:utthita-trikonasana',
    englishName: 'Extended Triangle',
    sanskritName: 'Utthita Trikonasana',
    family: 'standing',
    targets: ['hamstrings', 'obliques', 'adductors', 'deltoids'],
    helpsWith: ['triangle', 'half-moon', 'standing-separate-leg-stretching'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Step the feet wide, turn the front foot out ninety degrees, and reach the arms wide at shoulder height.',
      'Shift the hips back and extend the torso over the front leg, resting the bottom hand on the shin or ankle.',
    ],
    cues: [
      'Press both feet firmly into the mat and revolve the upper ribs gently toward the ceiling.',
      'Keep the side waist long instead of collapsing down into the bottom shoulder.',
    ],
    caution: 'Look down at the floor or straight ahead if looking up irritates the neck.',
  },
  {
    id: 'remedial:utthita-parsvakonasana',
    rigId: 'remedial:utthita-parsvakonasana',
    englishName: 'Extended Side Angle',
    sanskritName: 'Utthita Parsvakonasana',
    family: 'standing',
    targets: ['quadriceps', 'glutes', 'hip-flexors', 'obliques', 'adductors'],
    helpsWith: ['triangle', 'awkward', 'standing-bow', 'standing-separate-leg-stretching'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'From a wide stance, turn the front foot out and bend the front knee directly over the ankle.',
      'Lower the front forearm to the thigh or hand beside the foot and reach the top arm long past the ear.',
    ],
    cues: [
      'Anchor the outer edge of the back foot while lengthening from the back heel through the top fingertips.',
      'Keep the bent knee tracking straight over the middle toes.',
    ],
    caution: 'Rest the forearm on the thigh rather than reaching to the floor if the hips tighten or collapse.',
  },
  {
    id: 'remedial:virabhadrasana-i',
    rigId: 'remedial:virabhadrasana-i',
    englishName: 'Warrior I',
    sanskritName: 'Virabhadrasana I',
    family: 'standing',
    targets: ['hip-flexors', 'quadriceps', 'calves', 'deltoids', 'glutes'],
    helpsWith: ['standing-bow', 'balancing-stick', 'standing-separate-leg-head-to-knee', 'camel', 'awkward'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Step one foot forward, angle the back foot gently outward, and square the chest toward the front.',
      'Bend the front knee over the ankle and lift the arms tall beside the ears.',
    ],
    cues: [
      'Root through the back heel to stretch the back calf and open the front of the hip.',
      'Draw the lower ribs gently inward so the back stays long and supported.',
    ],
    caution: 'Shorten the stance slightly if you feel pinching in the lower back.',
  },
  {
    id: 'remedial:virabhadrasana-ii',
    rigId: 'remedial:virabhadrasana-ii',
    englishName: 'Warrior II',
    sanskritName: 'Virabhadrasana II',
    family: 'standing',
    targets: ['quadriceps', 'adductors', 'glutes', 'deltoids', 'hip-flexors'],
    helpsWith: ['triangle', 'awkward', 'tree', 'toe-stand', 'standing-separate-leg-stretching'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Take a wide stance, turn the front foot out, and bend the front knee toward ninety degrees.',
      'Open the arms parallel to the floor and rest your gaze softly past the front fingertips.',
    ],
    cues: [
      'Keep the torso stacked upright over the hips instead of leaning forward.',
      'Let the shoulders settle down while reaching evenly through both arms.',
    ],
    caution: 'Ease out of the front-knee bend slightly if the knee drifts inward or aches.',
  },
  {
    id: 'remedial:parsvottanasana',
    rigId: 'remedial:parsvottanasana',
    englishName: 'Pyramid Pose',
    sanskritName: 'Parsvottanasana',
    family: 'standing',
    targets: ['hamstrings', 'calves', 'glutes', 'erector-spinae'],
    helpsWith: ['standing-separate-leg-head-to-knee', 'standing-head-to-knee', 'balancing-stick', 'head-to-knee-stretching'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Step one foot back about three feet with both hips facing forward and the back heel firmly grounded.',
      'Hinge forward over the front leg, resting the hands on the shin, thigh, or floor.',
    ],
    cues: [
      'Draw the front hip gently back and the back hip forward to keep the pelvis level.',
      'Pause halfway down with a long flat spine whenever the lower back wants to round.',
    ],
    caution: 'Avoid locking the front knee harshly; keep the leg engaged and steady.',
  },
  {
    id: 'remedial:prasarita-padottanasana',
    rigId: 'remedial:prasarita-padottanasana',
    englishName: 'Wide-Legged Forward Fold',
    sanskritName: 'Prasarita Padottanasana',
    family: 'standing',
    targets: ['hamstrings', 'adductors', 'calves', 'erector-spinae'],
    helpsWith: ['standing-separate-leg-stretching', 'triangle', 'half-moon', 'head-to-knee-stretching'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Step the feet wide with toes pointing straight ahead and outer edges parallel.',
      'Hinge forward from the hips, bring the hands underneath the shoulders, and let the crown release toward the mat.',
    ],
    cues: [
      'Firm the outer edges of both feet down and lift the inner arches softly.',
      'Lengthen the spine on each inhale before softening slightly deeper on the exhale.',
    ],
    caution: 'Narrow the stance or rise halfway if you feel dizzy or strained behind the knees.',
  },
  {
    id: 'remedial:adho-mukha-svanasana',
    rigId: 'remedial:adho-mukha-svanasana',
    englishName: 'Downward-Facing Dog',
    sanskritName: 'Adho Mukha Svanasana',
    family: 'backbend',
    targets: ['hamstrings', 'calves', 'deltoids', 'lats', 'erector-spinae'],
    helpsWith: ['half-moon', 'standing-head-to-knee', 'balancing-stick', 'standing-separate-leg-stretching', 'half-tortoise', 'rabbit'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Start on hands and knees with palms grounded shoulder-width apart and fingers spread.',
      'Tuck the toes, lift the hips up and back, and press the chest gently toward the thighs.',
    ],
    cues: [
      'Press through the base of the thumbs and index fingers to take weight out of the wrists.',
      'Let the heels reach toward the floor without rounding the spine.',
    ],
    caution: 'Bend the knees generously if the lower back rounds or the hamstrings feel tight.',
  },
  {
    id: 'remedial:urdhva-mukha-svanasana',
    rigId: 'remedial:urdhva-mukha-svanasana',
    englishName: 'Upward-Facing Dog',
    sanskritName: 'Urdhva Mukha Svanasana',
    family: 'backbend',
    targets: ['erector-spinae', 'pectorals', 'hip-flexors', 'triceps', 'abdominals'],
    helpsWith: ['cobra', 'locust', 'full-locust', 'bow', 'camel'],
    bilateral: false,
    defaultHoldSec: 24,
    setup: [
      'Lie face down with the palms beside the lower ribs and the tops of the feet pressing flat.',
      'Inhale, straighten the arms firmly, and lift the chest and thighs gently away from the floor.',
    ],
    cues: [
      'Roll the shoulders back and down, shining the sternum forward between the upper arms.',
      'Keep the glutes soft enough that the lift travels evenly up through the upper back.',
    ],
    caution: 'Lower the thighs down into a gentler Cobra if the lower back compresses.',
  },
  {
    id: 'remedial:bhujangasana-i',
    rigId: 'remedial:bhujangasana-i',
    englishName: 'Gentle Cobra',
    sanskritName: 'Bhujangasana I',
    family: 'backbend',
    targets: ['erector-spinae', 'glutes', 'pectorals', 'abdominals'],
    helpsWith: ['cobra', 'locust', 'full-locust', 'bow', 'camel'],
    bilateral: false,
    defaultHoldSec: 36,
    setup: [
      'Lie on your belly with legs extended back and palms resting softly under the shoulders.',
      'Draw the elbows in beside the ribs and peel the chest up gently on an inhale.',
    ],
    cues: [
      'Press the tops of the feet gently down and let the back muscles carry most of the lift.',
      'Keep the back of the neck long with gaze softly forward.',
    ],
    caution: 'Stay lower whenever you feel pinching at the base of the spine.',
  },
  {
    id: 'remedial:salabhasana',
    rigId: 'remedial:salabhasana',
    englishName: 'Supported Locust',
    sanskritName: 'Salabhasana',
    family: 'backbend',
    targets: ['erector-spinae', 'glutes', 'hamstrings', 'deltoids'],
    helpsWith: ['locust', 'full-locust', 'bow', 'cobra', 'balancing-stick'],
    bilateral: false,
    defaultHoldSec: 36,
    setup: [
      'Lie face down with the arms reaching long beside the body, palms facing down or up.',
      'On an inhale, float the chest, arms, and straight legs lightly off the mat.',
    ],
    cues: [
      'Reach back through the inner thighs and toes rather than forcing maximum height.',
      'Keep the gaze down toward the front edge of the mat so the neck stays neutral.',
    ],
    caution: 'Keep the legs grounded and lift only the chest if the lower back feels tender.',
  },
  {
    id: 'remedial:setu-bandha-sarvangasana',
    rigId: 'remedial:setu-bandha-sarvangasana',
    englishName: 'Bridge Pose',
    sanskritName: 'Setu Bandha Sarvangasana',
    family: 'backbend',
    targets: ['glutes', 'quadriceps', 'hip-flexors', 'pectorals', 'erector-spinae'],
    helpsWith: ['camel', 'bow', 'cobra', 'standing-bow', 'fixed-firm'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Lie on your back with knees bent, feet planted hip-width apart under the knees.',
      'Press down evenly through the heels and lift the hips steadily while keeping the neck relaxed.',
    ],
    cues: [
      'Tuck the shoulders gently underneath the chest to broaden across the collarbones.',
      'Imagine holding a soft block between the inner thighs so the knees stay parallel.',
    ],
    caution: 'Keep the head still looking straight up; avoid turning the neck side to side.',
  },
  {
    id: 'remedial:dandasana',
    rigId: 'remedial:dandasana',
    englishName: 'Staff Pose',
    sanskritName: 'Dandasana',
    family: 'seated',
    targets: ['erector-spinae', 'quadriceps', 'abdominals', 'calves'],
    helpsWith: ['head-to-knee-stretching', 'spine-twisting', 'standing-head-to-knee', 'balancing-stick'],
    bilateral: false,
    defaultHoldSec: 36,
    setup: [
      'Sit upright with both legs extended straight in front of you and the feet flexed gently.',
      'Plant the palms lightly beside the hips and grow tall through the crown of the head.',
    ],
    cues: [
      'Firm the thighs lightly down and stack the ribs directly over the pelvis.',
      'Use a folded blanket under the hips if the lower back rounds behind you.',
    ],
    caution: 'Bend the knees slightly if tight hamstrings pull the pelvis backward.',
  },
  {
    id: 'remedial:baddha-konasana',
    rigId: 'remedial:baddha-konasana',
    englishName: 'Bound Angle Pose',
    sanskritName: 'Baddha Konasana',
    family: 'seated',
    targets: ['adductors', 'hip-flexors', 'glutes', 'erector-spinae'],
    helpsWith: ['tree', 'toe-stand', 'eagle', 'fixed-firm', 'head-to-knee-stretching'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Sit tall and bring the soles of the feet together, letting the knees open wide to the sides.',
      'Hold the ankles or feet and lengthen straight up through the spine.',
    ],
    cues: [
      'Release the inner thighs outward without pushing the knees downward with the hands.',
      'Sit up on a folded towel if the hips roll back.',
    ],
    caution: 'Slide the feet farther forward to soften any pull along the inner knees.',
  },
  {
    id: 'remedial:upavistha-konasana',
    rigId: 'remedial:upavistha-konasana',
    englishName: 'Seated Wide-Angle Pose',
    sanskritName: 'Upavistha Konasana',
    family: 'seated',
    targets: ['adductors', 'hamstrings', 'erector-spinae', 'calves'],
    helpsWith: ['standing-separate-leg-stretching', 'head-to-knee-stretching', 'triangle', 'spine-twisting'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Sit tall and extend both legs wide to a comfortable angle with toes pointing upward.',
      'Walk the hands lightly forward only as far as the spine stays long.',
    ],
    cues: [
      'Keep the kneecaps pointing straight up toward the ceiling rather than rolling inward.',
      'Use steady exhales to soften tension along the inner thighs.',
    ],
    caution: 'Support the backs of the knees or sit upright if the lower back begins to round.',
  },
  {
    id: 'remedial:janu-sirsasana',
    rigId: 'remedial:janu-sirsasana',
    englishName: 'Head-to-Knee Forward Bend',
    sanskritName: 'Janu Sirsasana',
    family: 'seated',
    targets: ['hamstrings', 'erector-spinae', 'obliques', 'adductors'],
    helpsWith: ['head-to-knee-stretching', 'standing-head-to-knee', 'standing-separate-leg-head-to-knee', 'spine-twisting'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Extend one leg straight forward and draw the opposite sole gently against the inner thigh.',
      'Turn the chest slightly toward the straight leg and hinge forward calmly.',
    ],
    cues: [
      'Keep the straight foot flexed softly and breathe into the back of the opposite waist.',
      'Reach for the shin or ankle rather than rounding heavily to grab the foot.',
    ],
    caution: 'Support the bent knee if it hovers uncomfortably or feels strained.',
  },
  {
    id: 'remedial:paschimottanasana',
    rigId: 'remedial:paschimottanasana',
    englishName: 'Seated Forward Bend',
    sanskritName: 'Paschimottanasana',
    family: 'seated',
    targets: ['hamstrings', 'calves', 'erector-spinae', 'lats'],
    helpsWith: ['head-to-knee-stretching', 'half-moon', 'standing-separate-leg-stretching', 'rabbit'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Sit with both legs extended together, lengthen tall on an inhale, and hinge from the hips.',
      'Rest the hands comfortably on the shins, ankles, or outer edges of the feet.',
    ],
    cues: [
      'Lead with the chest and belly rather than dropping the chin toward the knees.',
      'Let each exhale ease tension along the backs of the legs.',
    ],
    caution: 'Keep a slight bend in both knees with sensitive discs or tight hamstrings.',
  },
  {
    id: 'remedial:virasana',
    rigId: 'remedial:virasana',
    englishName: 'Hero Pose',
    sanskritName: 'Virasana',
    family: 'seated',
    targets: ['quadriceps', 'ankles-feet', 'hip-flexors', 'erector-spinae'],
    helpsWith: ['fixed-firm', 'half-tortoise', 'camel', 'rabbit', 'kapalbhati'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Kneel with the knees together and step the feet slightly wider than the hips.',
      'Lower the hips steadily between the heels with the tops of the feet flat on the floor.',
    ],
    cues: [
      'Point the toes straight back rather than turning the feet outward.',
      'Sit tall over the hips, breathing slowly into the front thighs and ankles.',
    ],
    caution: 'Elevate the hips on a block or folded blanket immediately if the knees feel sharp pressure.',
  },
  {
    id: 'remedial:supta-virasana',
    rigId: 'remedial:supta-virasana',
    englishName: 'Reclining Hero Pose',
    sanskritName: 'Supta Virasana',
    family: 'restorative',
    targets: ['quadriceps', 'hip-flexors', 'ankles-feet', 'abdominals', 'pectorals'],
    helpsWith: ['fixed-firm', 'camel', 'bow', 'standing-bow'],
    bilateral: false,
    defaultHoldSec: 48,
    setup: [
      'Begin seated in Hero Pose with the knees resting comfortably on the mat.',
      'Walk the hands back and lower only onto the elbows—or all the way onto the shoulders if easy.',
    ],
    cues: [
      'Allow the tailbone to lengthen forward toward the knees to keep the lower back spacious.',
      'Breathe wide into the ribcage and front hips.',
    ],
    caution: 'Stay upright on the hands or elbows if the knees lift or pinch, or skip to Bridge Pose.',
  },
  {
    id: 'remedial:supta-padangusthasana',
    rigId: 'remedial:supta-padangusthasana',
    englishName: 'Reclining Leg Stretch',
    sanskritName: 'Supta Padangusthasana',
    family: 'restorative',
    targets: ['hamstrings', 'calves', 'hip-flexors', 'glutes'],
    helpsWith: ['standing-head-to-knee', 'standing-separate-leg-stretching', 'standing-separate-leg-head-to-knee', 'half-moon', 'head-to-knee-stretching'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Lie flat on your back with both legs long, then lift one straight leg toward the ceiling.',
      'Hold gently behind the thigh, calf, or big toe while keeping the opposite leg heavy on the mat.',
    ],
    cues: [
      'Keep the head and shoulders relaxed down against the floor.',
      'Reach up evenly through the lifted heel without forcing the knee locked.',
    ],
    caution: 'Hold behind the thigh or bend the grounded knee if the lower back lifts off the mat.',
  },
  {
    id: 'remedial:jatara-parivartanasana',
    rigId: 'remedial:jatara-parivartanasana',
    englishName: 'Reclining Belly Twist',
    sanskritName: 'Jatara Parivartanasana',
    family: 'twist',
    targets: ['obliques', 'erector-spinae', 'glutes', 'pectorals'],
    helpsWith: ['spine-twisting', 'wind-removing', 'half-moon', 'camel', 'bow'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Lie on your back, open the arms out wide like a T, and draw the knees gently toward the chest.',
      'Lower both knees softly to one side while letting the opposite shoulder stay heavy.',
    ],
    cues: [
      'Soften the jaw and let gravity deepen the twist across the side waist.',
      'Use full slow exhales to release tension along the lower back.',
    ],
    caution: 'Keep the knees slightly lower or rest a pillow beneath them if the shoulder lifts sharply.',
  },
  {
    id: 'remedial:bharadvajasana',
    rigId: 'remedial:bharadvajasana',
    englishName: 'Simple Seated Twist',
    sanskritName: 'Bharadvajasana',
    family: 'twist',
    targets: ['obliques', 'erector-spinae', 'deltoids', 'neck', 'glutes'],
    helpsWith: ['spine-twisting', 'half-moon', 'eagle', 'tree'],
    bilateral: true,
    defaultHoldSec: 36,
    setup: [
      'Sit tall with both hips grounded evenly and fold the legs gently to one side.',
      'Place one hand behind you for height and the other lightly against the outer knee.',
    ],
    cues: [
      'Inhale to lift the ribs tall; exhale to rotate gently from the mid-spine up.',
      'Keep both sit bones rooted rather than leaning backward into the back hand.',
    ],
    caution: 'Let the head follow naturally without cranking the chin over the shoulder.',
  },
];

const byId = new Map(REMEDIAL_VAULT.map((p) => [p.id, p]));

export function getRemedialVaultPose(id: string): RemedialVaultPose | undefined {
  return byId.get(id);
}
