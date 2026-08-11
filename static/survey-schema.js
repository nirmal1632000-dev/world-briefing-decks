/*
 * Survey schema — single source of truth for the questionnaire.
 *
 * Question text is transcribed verbatim from the linked Google Form responses
 * sheet ("... (Responses)"), so column headers here match the original export.
 *
 * To point this UI at a Google Form, fill in `entry` for each question with the
 * form's `entry.NNNNNNNNN` field name (View source of the live form ->
 * search for "entry."). Questions without an `entry` are stored locally only.
 */

const SCALES = {
  // Cyberbullying Victimization scale: 1..5
  cbv: [
    { v: 1, short: '1', label: 'Never' },
    { v: 2, short: '2', label: 'Rarely' },
    { v: 3, short: '3', label: 'Sometimes' },
    { v: 4, short: '4', label: 'Often' },
    { v: 5, short: '5', label: 'Always' },
  ],
  // DASS-21: 0..3, official anchors
  dass: [
    { v: 0, short: '0', label: 'Never', help: 'Did not apply to me at all' },
    { v: 1, short: '1', label: 'Sometimes', help: 'Applied to me to some degree, or some of the time' },
    { v: 2, short: '2', label: 'Often', help: 'Applied to me to a considerable degree, or a good part of the time' },
    { v: 3, short: '3', label: 'Almost always', help: 'Applied to me very much, or most of the time' },
  ],
  // PSQI frequency: 0..3
  psqiFreq: [
    { v: 0, short: '0', label: 'Not at all', help: 'Not during the past month' },
    { v: 1, short: '1', label: '<1×/week', help: 'Less than once a week' },
    { v: 2, short: '2', label: '1–2×/week', help: 'Once or twice a week' },
    { v: 3, short: '3', label: '3+×/week', help: 'Three or more times a week' },
  ],
  // Internet-use rating scale: 0..4
  internet: [
    { v: 0, short: '0', label: 'Never' },
    { v: 1, short: '1', label: 'Rarely' },
    { v: 2, short: '2', label: 'Sometimes' },
    { v: 3, short: '3', label: 'Often' },
    { v: 4, short: '4', label: 'Very often' },
  ],
};

const opt = (arr) => arr.map((o) => (typeof o === 'string' ? { v: o, label: o } : o));

const SECTIONS = [
  /* ------------------------------------------------------------------ */
  {
    id: 'consent',
    title: 'Before we start',
    kicker: 'Consent',
    intro:
      'This survey is part of a study on cyberbullying victimization and its ' +
      'correlation with depression, anxiety, stress and sleep quality among ' +
      'medical college students in Ahmedabad, Gujarat.',
    questions: [
      {
        id: 'consent',
        header: 'Informed Consent Form',
        type: 'consent',
        required: true,
        text:
          'Your participation is voluntary. Your responses are confidential and ' +
          'will only be used, in aggregate, for research purposes. You may stop ' +
          'at any point — nothing is submitted until you tap Submit on the last screen.',
        agreeLabel: 'I agree — start the survey',
        value: 'Yes',
      },
      {
        id: 'email',
        header: 'Email address',
        type: 'email',
        required: true,
        hint: 'Used only to link your responses. Never shared.',
        placeholder: 'you@example.com',
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: 'about',
    title: 'About you',
    kicker: 'Section 1 of 5',
    questions: [
      { id: 'age', header: 'Age', type: 'number', required: true, min: 15, max: 60, unit: 'years', autoAdvanceAt: 2 },
      {
        id: 'gender',
        header: 'Gender',
        type: 'single',
        required: true,
        options: opt(['Male', 'Female', 'Other', 'Prefer not to say']),
      },
      {
        id: 'religion',
        header: 'Religion',
        type: 'single',
        required: true,
        options: opt(['Hindu', 'Muslim', 'Christian', 'Jain', 'Sikh', 'Buddhist', 'Other', 'Prefer not to say']),
      },
      {
        id: 'domicile',
        header: 'Area of Domicile',
        type: 'single',
        required: true,
        options: opt(['Urban', 'Semi-urban', 'Rural']),
      },
      {
        id: 'college',
        header: 'College of Study',
        type: 'single',
        required: true,
        columns: 1,
        options: opt([
          'B. J. Medical College ,Ahmedabad (BJMC)',
          'Smt N.H.L. Medical College, Ahmedabad (NHLMMC)',
          'GMERS Medical College and Hospital, Sola (SOLAMED)',
          'GCS Medical College, Hospital and Research Centre, Ahmedabad (GCSMC)',
          'AMC MET Medical College, Ahmedabad (AMCMET)',
          'Other',
        ]),
      },
      {
        id: 'year',
        header: 'Year of Study',
        type: 'single',
        required: true,
        options: opt([
          '1st Year',
          '2nd Year',
          '3rd Year (Third First)',
          '4th Year (Third Final)',
          'Internship',
        ]),
      },
      {
        id: 'residence',
        header: 'Current Place of Residence',
        type: 'single',
        required: true,
        options: opt(['Localite', 'Hostel/PG']),
      },
      {
        id: 'income',
        header: 'Yearly Household Income',
        type: 'single',
        required: true,
        columns: 1,
        options: opt([
          '< 1,20,000₹',
          '1,20,000₹ to 3,00,000₹',
          '3,00,000₹ to 6,00,000₹',
          '6,00,000₹ to 12,00,000₹',
          '>12,00,000₹',
        ]),
      },
      {
        id: 'father_education',
        header: 'Father’s Education',
        type: 'single',
        required: true,
        columns: 1,
        options: opt([
          'No formal education',
          'Primary education',
          'Secondary education',
          'Diploma',
          'Bachelor’s degree',
          'Master’s degree',
          'Doctoral degree',
        ]),
      },
      {
        id: 'father_employment',
        header: 'Father’s Employment Status',
        type: 'single',
        required: true,
        options: opt(['Employed', 'Self-Employed/Bussiness', 'Unemployed', 'Retired', 'Home-Maker']),
      },
      {
        id: 'mother_education',
        header: 'Mother’s Education',
        type: 'single',
        required: true,
        columns: 1,
        options: opt([
          'No formal education',
          'Primary education',
          'Secondary education',
          'Diploma',
          'Bachelor’s degree',
          'Master’s degree',
          'Doctoral degree',
        ]),
      },
      {
        id: 'mother_employment',
        header: 'Mother’s Employment Status',
        type: 'single',
        required: true,
        options: opt(['Employed', 'Self-Employed', 'Unemployed', 'Retired', 'Home-Maker']),
      },
      {
        id: 'internet_hours',
        header: 'Average Internet Usage per day',
        type: 'single',
        required: true,
        hint: 'Tap the closest value.',
        options: opt([
          { v: '1:00:00', label: '≤ 1 hr' },
          { v: '2:00:00', label: '2 hr' },
          { v: '3:00:00', label: '3 hr' },
          { v: '4:00:00', label: '4 hr' },
          { v: '5:00:00', label: '5 hr' },
          { v: '6:00:00', label: '6 hr' },
          { v: '8:00:00', label: '8 hr' },
          { v: '10:00:00', label: '10 hr' },
          { v: '12:00:00', label: '12 hr +' },
        ]),
      },
      {
        id: 'brain_disease',
        header: 'Do you have any diagnosed organic brain disease?',
        type: 'single',
        required: true,
        options: opt(['No', 'Yes']),
      },
      {
        id: 'substance_use',
        header: 'Substance Use',
        type: 'multi',
        required: true,
        hint: 'Select all that apply.',
        exclusive: 'None',
        options: opt(['None', 'Tea', 'Coffee', 'Tobacco', 'Alcohol', 'Cannabis', 'Opioid', 'Other']),
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: 'cbv',
    title: 'Online experiences',
    kicker: 'Section 2 of 5',
    intro:
      'Cyberbullying Victimization (CBV) Scale. For each statement, choose how ' +
      'often it has happened to you.',
    scale: 'cbv',
    prefix: 'Cyberbullying Victimization (CBV) Scale',
    questions: [
      'I have received mean text messages on the mobile phone which made me uncomfortable.',
      'Someone has said mean things about me on instant messengers or in chat rooms to upset me.',
      'Someone has posted hurtful messages about me on Facebook or Twitter to damage my reputation.',
      'I have been sent threatening statements via e-mail or text message which made me insecure.',
      'Someone has said mean things about me to my friends on instant messengers or in chat rooms to damage my relationship.',
      'People have spread rumors about me online to damage my reputation.',
      'I have received insulting online messages from someone repeatedly.',
      'I have continued to receive mean text messages or e-mails even after I have asked the sender to stop.',
      'People have said mean things about me on websites repeatedly to embarrass me.',
      'I have received intentional messages from someone which made me upset.',
      'Someone has posted embarrassing pictures or videos of me online without my permission to damage my reputation.',
      'Someone has sent private pictures or videos of mine on websites without my permission to upset me.',
      'People have posted humiliating pictures or videos of mine on websites to embarrass me.',
      'I have received sexually explicit things from someone via e-mail or text message which embarrassed me.',
      'I have received unwanted sexual suggestions from someone in chat rooms which embarrassed me.',
      'People have made sexual jokes about me online to damage my reputation.',
      'People have attempted to humiliate me by posting sexual comments or photos on Facebook or Twitter.',
      'People have spread sexual rumors about me online to damage my reputation.',
      'I have been sent sexually explicit things from someone via e-mail or text message repeatedly which made me uncomfortable.',
      'Someone has teased me about my appearance online repeatedly to upset me.',
      'I have been blocked in a chat room by other people who want to make me angry.',
      'Someone has blocked me on an instant messenger to upset me.',
      'I have been excluded from online community groups which made me feel left out.',
      'I have been excluded from online group activities which made me feel left out.',
      'People have cooperatively excluded me from online community groups to make me feel left out.',
      'Someone has led members of the online community in excluding me to make me feel left out.',
      'I have been excluded from online group activity or social community online repeatedly which made me feel left out.',
    ].map((text, i) => ({ id: `cbv_${i + 1}`, type: 'likert', scale: 'cbv', required: true, text })),
  },

  /* ------------------------------------------------------------------ */
  {
    id: 'dass',
    title: 'How you’ve been feeling',
    kicker: 'Section 3 of 5',
    intro:
      'DASS-21. Please read each statement and choose how much it applied to you ' +
      'over the past week. There are no right or wrong answers.',
    scale: 'dass',
    prefix: 'DASS-21',
    questions: [
      'I found it hard to wind down.',
      'I was aware of dryness of my mouth.',
      'I couldn’t seem to experience any positive feeling at all.',
      'I experienced breathing difficulty (e.g. excessively rapid breathing, breathlessness in the absence of physical exertion).',
      'I found it difficult to work up the initiative to do things.',
      'I tended to over-react to situations.',
      'I experienced trembling (e.g. in the hands).',
      'I felt that I was using a lot of nervous energy.',
      'I was worried about situations in which I might panic and make a fool of myself.',
      'I felt that I had nothing to look forward to.',
      'I found myself getting agitated.',
      'I found it difficult to relax.',
      'I felt down-hearted and blue.',
      'I was intolerant of anything that kept me from getting on with what I was doing.',
      'I felt I was close to panic.',
      'I was unable to become enthusiastic about anything.',
      'I felt I wasn’t worth much as a person.',
      'I felt that I was rather touchy.',
      'I was aware of the action of my heart in the absence of physical exertion (e.g. sense of heart rate increase, heart missing a beat).',
      'I felt scared without any good reason.',
      'I felt that life was meaningless.',
    ].map((text, i) => ({ id: `dass_${i + 1}`, type: 'likert', scale: 'dass', required: true, text })),
  },

  /* ------------------------------------------------------------------ */
  {
    id: 'sleep',
    title: 'Your sleep',
    kicker: 'Section 4 of 5',
    intro:
      'Pittsburgh Sleep Quality Index. The following questions relate to your ' +
      'usual sleep habits during the past month only.',
    questions: [
      {
        id: 'psqi_bedtime',
        header: 'During the past month, what time have you usually gone to bed at night?',
        type: 'time',
        required: true,
        quick: ['21:00', '22:00', '23:00', '00:00', '01:00', '02:00'],
      },
      {
        id: 'psqi_latency',
        header: 'During the past month, how long has it usually taken you to fall asleep each night?',
        type: 'single',
        required: true,
        options: opt([
          { v: 0, label: '< 15 minutes' },
          { v: 1, label: '15–30 minutes' },
          { v: 2, label: '30–60 minutes' },
          { v: 3, label: '> 60 minutes' },
        ]),
      },
      {
        id: 'psqi_waketime',
        header: 'During the past month, what time have you usually gotten up in the morning?',
        type: 'time',
        required: true,
        quick: ['05:00', '06:00', '06:30', '07:00', '08:00', '09:00'],
      },
      {
        id: 'psqi_duration',
        header: 'During the past month, how many hours of actual sleep did you get at night?',
        hint: 'This may be different than the number of hours you spent in bed.',
        type: 'single',
        required: true,
        options: opt([
          { v: '3:00:00', label: '≤ 3 hr' },
          { v: '4:00:00', label: '4 hr' },
          { v: '5:00:00', label: '5 hr' },
          { v: '6:00:00', label: '6 hr' },
          { v: '7:00:00', label: '7 hr' },
          { v: '8:00:00', label: '8 hr' },
          { v: '9:00:00', label: '9 hr' },
          { v: '10:00:00', label: '10 hr +' },
        ]),
      },
      {
        id: 'psqi_disturb',
        type: 'group',
        scale: 'psqiFreq',
        header: 'During the past month, how often have you had trouble sleeping because you…',
        items: [
          'Cannot get to sleep within 30 minutes',
          'Wake up in the middle of the night or early morning',
          'Have to get up to use the bathroom',
          'Cannot breathe comfortably',
          'Cough or snore loudly',
          'Feel too cold',
          'Feel too hot',
          'Have bad dreams',
          'Have pain',
        ].map((text, i) => ({ id: `psqi_5${'abcdefghi'[i]}`, type: 'likert', scale: 'psqiFreq', required: true, text })),
      },
      {
        id: 'psqi_meds',
        header:
          'During the past month, how often have you taken medicine to help you sleep (prescribed or “over the counter”)?',
        type: 'single',
        required: true,
        options: opt(SCALES.psqiFreq.map((s) => ({ v: s.v, label: s.help }))),
      },
      {
        id: 'psqi_daydys',
        header:
          'During the past month, how often have you had trouble staying awake while driving, eating meals, or engaging in social activity?',
        type: 'single',
        required: true,
        options: opt(SCALES.psqiFreq.map((s) => ({ v: s.v, label: s.help }))),
      },
      {
        id: 'psqi_enthusiasm',
        header:
          'During the past month, how much of a problem has it been for you to keep up enough enthusiasm to get things done?',
        type: 'single',
        required: true,
        options: opt([
          { v: 0, label: 'No problem at all' },
          { v: 1, label: 'Only a very slight problem' },
          { v: 2, label: 'Somewhat of a problem' },
          { v: 3, label: 'A very big problem' },
        ]),
      },
      {
        id: 'psqi_quality',
        header: 'During the past month, how would you rate your sleep quality overall?',
        type: 'single',
        required: true,
        options: opt([
          { v: 0, label: 'Very good' },
          { v: 1, label: 'Fairly good' },
          { v: 2, label: 'Fairly bad' },
          { v: 3, label: 'Very bad' },
        ]),
      },
    ],
  },

  /* ------------------------------------------------------------------ */
  {
    id: 'internet',
    title: 'Internet use',
    kicker: 'Section 5 of 5',
    questions: [
      {
        id: 'cbv_prevalence',
        header: 'In the past couple of months, have you personally experienced cyberbullying victimization?',
        type: 'single',
        required: true,
        options: opt(['No', 'Yes']),
      },
      {
        id: 'internet_group',
        type: 'group',
        scale: 'internet',
        header: 'Rating Scale',
        note: 'Over the past few months…',
        items: [
          'Do you choose to socialize online instead of in-person?',
          'Do you have problems with face-to-face communication due to your internet use?',
          'Do you experience increased social anxiety due to your internet use?',
          'Do you fail to create real-life relationships because of the internet?',
          'Do you skip out on social events to spend time online?',
          'Do your offline relationships suffer due to your internet use?',
          'Do you feel irritated when you’re not able to use the internet?',
          'Do you feel angry because you are away from the internet?',
          'Do you feel anxious because you are away from the internet?',
          "Do you feel vulnerable when the internet isn't available?",
          'Do you experience feelings of withdrawal from not using the internet?',
          'Do you put internet use in front of important, everyday activities?',
          'Do you avoid other activities in order to stay online?',
          'Do you neglect your responsibilities because of the internet?',
          'Do you lose motivation to do other things that need to get done because of the internet?',
          'Do you lose sleep due to nighttime internet use?',
          'Does time on the internet negatively affect your school performance?',
          'Do you feel you use the internet excessively?',
        ].map((text, i) => ({ id: `net_${i + 1}`, type: 'likert', scale: 'internet', required: true, text })),
      },
    ],
  },
];

/* Flatten group containers into the question list the engine walks. */
function flattenQuestions(section) {
  const out = [];
  for (const q of section.questions) {
    if (q.type === 'group') {
      out.push({ ...q, isGroupHeader: true });
      out.push(...q.items);
    } else {
      out.push(q);
    }
  }
  return out;
}

/* ---------------------------- scoring ---------------------------- */

// DASS-21 item numbers (1-indexed) per subscale.
const DASS_KEYS = {
  Depression: [3, 5, 10, 13, 16, 17, 21],
  Anxiety: [2, 4, 7, 9, 15, 19, 20],
  Stress: [1, 6, 8, 11, 12, 14, 18],
};

const DASS_BANDS = {
  Depression: [[0, 9, 'Normal'], [10, 13, 'Mild'], [14, 20, 'Moderate'], [21, 27, 'Severe'], [28, Infinity, 'Extremely severe']],
  Anxiety: [[0, 7, 'Normal'], [8, 9, 'Mild'], [10, 14, 'Moderate'], [15, 19, 'Severe'], [20, Infinity, 'Extremely severe']],
  Stress: [[0, 14, 'Normal'], [15, 18, 'Mild'], [19, 25, 'Moderate'], [26, 33, 'Severe'], [34, Infinity, 'Extremely severe']],
};

function band(scale, score) {
  for (const [lo, hi, name] of DASS_BANDS[scale]) if (score >= lo && score <= hi) return name;
  return '—';
}

function hoursFromDuration(v) {
  if (v == null) return null;
  const [h, m] = String(v).split(':').map(Number);
  return h + (m || 0) / 60;
}

function hoursInBed(bed, wake) {
  if (!bed || !wake) return null;
  const [bh, bm] = bed.split(':').map(Number);
  const [wh, wm] = wake.split(':').map(Number);
  let mins = wh * 60 + wm - (bh * 60 + bm);
  if (mins <= 0) mins += 24 * 60;
  return mins / 60;
}

function bucket(sum, cuts) {
  // cuts: array of upper bounds for scores 0,1,2 (anything above -> 3)
  for (let i = 0; i < cuts.length; i++) if (sum <= cuts[i]) return i;
  return cuts.length;
}

function scoreAll(a) {
  const num = (k) => {
    const v = a[k];
    return v === undefined || v === null || v === '' ? null : Number(v);
  };

  /* CBV: 27 items, 1..5 */
  const cbvItems = Array.from({ length: 27 }, (_, i) => num(`cbv_${i + 1}`));
  const cbvDone = cbvItems.every((v) => v !== null);
  const cbvTotal = cbvItems.reduce((s, v) => s + (v || 0), 0);
  const cbvEndorsed = cbvItems.filter((v) => v && v > 1).length;

  /* DASS-21: 0..3, subscale sums doubled */
  const dass = {};
  let dassDone = true;
  for (const [name, keys] of Object.entries(DASS_KEYS)) {
    let sum = 0;
    for (const k of keys) {
      const v = num(`dass_${k}`);
      if (v === null) dassDone = false;
      sum += v || 0;
    }
    dass[name] = { score: sum * 2, band: band(name, sum * 2) };
  }
  const dassTotal = Object.values(dass).reduce((s, d) => s + d.score, 0);

  /* PSQI: 7 components, global 0..21 */
  const c1 = num('psqi_quality');
  const latency = num('psqi_latency');
  const d5a = num('psqi_5a');
  const c2 = latency === null || d5a === null ? null : bucket(latency + d5a, [0, 2, 4]);
  const slept = hoursFromDuration(a.psqi_duration);
  const c3 = slept === null ? null : slept > 7 ? 0 : slept >= 6 ? 1 : slept >= 5 ? 2 : 3;
  const inBed = hoursInBed(a.psqi_bedtime, a.psqi_waketime);
  const eff = inBed && slept ? (slept / inBed) * 100 : null;
  const c4 = eff === null ? null : eff >= 85 ? 0 : eff >= 75 ? 1 : eff >= 65 ? 2 : 3;
  const disturbKeys = 'bcdefghi'.split('').map((s) => `psqi_5${s}`);
  let disturbSum = d5a === null ? null : 0;
  if (disturbSum !== null) {
    for (const k of disturbKeys) {
      const v = num(k);
      if (v === null) { disturbSum = null; break; }
      disturbSum += v;
    }
  }
  const c5 = disturbSum === null ? null : bucket(disturbSum, [0, 9, 18]);
  const c6 = num('psqi_meds');
  const dayA = num('psqi_daydys');
  const dayB = num('psqi_enthusiasm');
  const c7 = dayA === null || dayB === null ? null : bucket(dayA + dayB, [0, 2, 4]);

  const comps = [c1, c2, c3, c4, c5, c6, c7];
  const psqiDone = comps.every((c) => c !== null);
  const psqiGlobal = comps.reduce((s, c) => s + (c || 0), 0);

  /* Internet use: 18 items, 0..4 */
  const netItems = Array.from({ length: 18 }, (_, i) => num(`net_${i + 1}`));
  const netDone = netItems.every((v) => v !== null);
  const netTotal = netItems.reduce((s, v) => s + (v || 0), 0);

  return {
    cbv: { total: cbvTotal, endorsed: cbvEndorsed, max: 135, complete: cbvDone },
    dass: { ...dass, total: dassTotal, complete: dassDone },
    psqi: {
      components: {
        'Subjective quality': c1,
        'Sleep latency': c2,
        'Sleep duration': c3,
        'Sleep efficiency': c4,
        'Disturbances': c5,
        'Sleep medication': c6,
        'Daytime dysfunction': c7,
      },
      efficiency: eff,
      hoursSlept: slept,
      hoursInBed: inBed,
      global: psqiGlobal,
      poorSleeper: psqiGlobal > 5,
      complete: psqiDone,
    },
    internet: { total: netTotal, max: 72, complete: netDone },
  };
}

window.SURVEY = { SCALES, SECTIONS, flattenQuestions, scoreAll };
