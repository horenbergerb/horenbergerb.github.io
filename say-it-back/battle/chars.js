// Say It Back, freestyle battle: the four MCs. Pure data, so the lab's node scripts can read it too.
//
// voice   the Kokoro voice their phrases are spoken in
// pitch   cents added when they repeat a phrase recorded in somebody else's voice
// skill   how they perform: sd = timing spread in ms on an easy note, sens = how much harder notes widen it,
//         bias = habitual ms late (+) or early (-), miss / wrong = chance per easy note, happy = the score they keep
// style   how they write a flip: hits = syllables in two bars, sync = taste for off-beats, run = longest run of
//         sixteenths, stutter / jump = chance of repeating a syllable or leaping to another word, mirror = chance
//         that bar two copies the rhythm of bar one
// beat    their home drum pattern, by sixteenth step: kick, snare, hat as [step, loudness], bass as [step, length, pitch ratio]

const INK = '#231942';
const MIC = `<g class="c-mic"><rect x="-4" y="0" width="8" height="30" rx="3" fill="#3a3558" stroke="${INK}" stroke-width="4"/><circle cx="0" cy="-6" r="11" fill="#cfd3e6" stroke="${INK}" stroke-width="4"/><path d="M-7 -9h14M-8 -4h16" stroke="${INK}" stroke-width="2" opacity=".45"/></g>`;
// Four mouths at the same spot: resting, EE (a wide grin), AH (jaw open), OO (lips round). The stage shows one at a time.
const mouth = (x, y, s = 1, dark = '#6d1532', tongue = '#ff7d96', teeth = '#fff') => `<g class="c-mouth" transform="translate(${x} ${y}) scale(${s})">
  <path class="m mr" d="M-13 -3Q0 11 13 -3" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
  <g class="m m0"><rect x="-21" y="-8" width="42" height="17" rx="8" fill="${teeth}" stroke="${INK}" stroke-width="4.5"/><path d="M-19 0.5h38M-7 -7v15M7 -7v15" stroke="${INK}" stroke-width="2" opacity=".5"/></g>
  <g class="m m1"><ellipse cx="0" cy="2" rx="14" ry="17" fill="${dark}" stroke="${INK}" stroke-width="4.5"/><ellipse cx="0" cy="11" rx="8.5" ry="5.5" fill="${tongue}"/></g>
  <g class="m m2"><circle cx="0" cy="1" r="9.5" fill="${dark}" stroke="${INK}" stroke-width="4.5"/></g>
</g>`;
const svg = (inner) => `<svg class="char" viewBox="0 0 200 232" data-m="r" aria-hidden="true"><g stroke-linejoin="round" stroke-linecap="round">${inner}</g></svg>`;

const BOO = svg(`
  <path d="M46 212L46 108C46 44 154 44 154 108L154 212L136 197L118 213L100 197L82 213L64 197Z" fill="#f6f2ff" stroke="${INK}" stroke-width="5"/>
  <path d="M58 150C58 170 60 186 60 186" fill="none" stroke="#d9d0ff" stroke-width="7"/>
  <path d="M46 138C26 134 20 158 40 164" fill="#f6f2ff" stroke="${INK}" stroke-width="5"/>
  <path d="M154 150C170 150 178 138 174 126" fill="none" stroke="${INK}" stroke-width="15"/><path d="M154 150C170 150 178 138 174 126" fill="none" stroke="#f6f2ff" stroke-width="6"/>
  <g transform="translate(176 96) rotate(14)">${MIC}</g>
  <path d="M44 106C44 28 156 28 156 106" fill="none" stroke="${INK}" stroke-width="15"/><path d="M44 106C44 28 156 28 156 106" fill="none" stroke="#21d9c3" stroke-width="6"/>
  <rect x="28" y="88" width="24" height="46" rx="10" fill="#21d9c3" stroke="${INK}" stroke-width="5"/><rect x="148" y="88" width="24" height="46" rx="10" fill="#21d9c3" stroke="${INK}" stroke-width="5"/>
  <g class="c-eyes"><ellipse cx="81" cy="112" rx="8" ry="12" fill="${INK}"/><ellipse cx="119" cy="112" rx="8" ry="12" fill="${INK}"/><circle cx="84" cy="107" r="3" fill="#fff"/><circle cx="122" cy="107" r="3" fill="#fff"/></g>
  <circle cx="66" cy="134" r="8" fill="#ff9ecb" opacity=".7"/><circle cx="134" cy="134" r="8" fill="#ff9ecb" opacity=".7"/>
  ${mouth(100, 146)}`);

const TOSTA = svg(`
  <g class="c-pop"><path d="M58 76V40C58 26 98 26 98 40V76Z" fill="#f6cf8a" stroke="#a8641f" stroke-width="5"/><path d="M104 76V34C104 20 144 20 144 34V76Z" fill="#f6cf8a" stroke="#a8641f" stroke-width="5"/><path d="M68 44h20M114 40h20" stroke="#e0a85a" stroke-width="4"/></g>
  <path d="M76 178L72 206M124 178L128 206" stroke="${INK}" stroke-width="7" fill="none"/>
  <ellipse cx="64" cy="212" rx="18" ry="9" fill="#fff" stroke="${INK}" stroke-width="5"/><ellipse cx="136" cy="212" rx="18" ry="9" fill="#fff" stroke="${INK}" stroke-width="5"/>
  <path d="M40 128L20 146" stroke="${INK}" stroke-width="7" fill="none"/><circle cx="17" cy="149" r="9" fill="#fff" stroke="${INK}" stroke-width="5"/>
  <path d="M160 124L180 108" stroke="${INK}" stroke-width="7" fill="none"/><g transform="translate(183 82) rotate(10)">${MIC}</g>
  <rect x="38" y="64" width="124" height="118" rx="26" fill="#ff5a3c" stroke="${INK}" stroke-width="5"/>
  <rect x="54" y="62" width="92" height="12" rx="6" fill="${INK}"/>
  <path d="M52 92C50 110 50 140 54 158" fill="none" stroke="#fff" stroke-width="7" opacity=".4"/>
  <rect x="158" y="100" width="16" height="9" rx="3" fill="#ffd23f" stroke="${INK}" stroke-width="4"/><circle cx="146" cy="166" r="6" fill="#ffd23f" stroke="${INK}" stroke-width="4"/>
  <g class="c-eyes"><circle cx="80" cy="114" r="13" fill="#fff" stroke="${INK}" stroke-width="4.5"/><circle cx="120" cy="114" r="13" fill="#fff" stroke="${INK}" stroke-width="4.5"/><circle cx="83" cy="116" r="5.5" fill="${INK}"/><circle cx="117" cy="116" r="5.5" fill="${INK}"/></g>
  <path d="M64 94L92 101M136 94L108 101" stroke="${INK}" stroke-width="6" fill="none"/>
  ${mouth(100, 152)}`);

const LOTTIE = svg(`
  <path d="M124 186C158 190 168 156 180 168C178 206 142 220 114 208Z" fill="#ff9cc9" stroke="${INK}" stroke-width="5"/>
  <ellipse cx="82" cy="214" rx="13" ry="8" fill="#ffb3d6" stroke="${INK}" stroke-width="5"/><ellipse cx="118" cy="214" rx="13" ry="8" fill="#ffb3d6" stroke="${INK}" stroke-width="5"/>
  <ellipse cx="100" cy="178" rx="31" ry="36" fill="#ffb3d6" stroke="${INK}" stroke-width="5"/><ellipse cx="100" cy="186" rx="18" ry="22" fill="#ffe0ee"/>
  <path d="M72 168C54 166 44 176 40 160" fill="none" stroke="${INK}" stroke-width="15"/><path d="M72 168C54 166 44 176 40 160" fill="none" stroke="#ffb3d6" stroke-width="6"/>
  <g transform="translate(38 130) rotate(-12)">${MIC}</g>
  <path d="M128 170C142 172 150 180 152 190" fill="none" stroke="${INK}" stroke-width="15"/><path d="M128 170C142 172 150 180 152 190" fill="none" stroke="#ffb3d6" stroke-width="6"/>
  <g class="c-gills" fill="none"><path d="M54 84L22 56M48 102L10 100M54 120L24 144M146 84L178 56M152 102L190 100M146 120L176 144" stroke="${INK}" stroke-width="18"/><path d="M54 84L22 56M48 102L10 100M54 120L24 144M146 84L178 56M152 102L190 100M146 120L176 144" stroke="#ff4fa0" stroke-width="9"/></g>
  <ellipse cx="100" cy="102" rx="60" ry="47" fill="#ffb3d6" stroke="${INK}" stroke-width="5"/>
  <g class="c-eyes"><circle cx="68" cy="96" r="8" fill="${INK}"/><circle cx="132" cy="96" r="8" fill="${INK}"/><circle cx="71" cy="93" r="2.8" fill="#fff"/><circle cx="135" cy="93" r="2.8" fill="#fff"/></g>
  <g fill="#ff6fb1"><circle cx="56" cy="114" r="2.6"/><circle cx="64" cy="120" r="2.6"/><circle cx="52" cy="124" r="2.6"/><circle cx="144" cy="114" r="2.6"/><circle cx="136" cy="120" r="2.6"/><circle cx="148" cy="124" r="2.6"/></g>
  <path d="M74 146Q100 166 126 146" fill="none" stroke="#ffd23f" stroke-width="5"/><circle cx="100" cy="160" r="7" fill="#ffd23f" stroke="${INK}" stroke-width="4"/>
  ${mouth(100, 120, 1.05)}`);

const KILO = svg(`
  <path d="M132 58L150 20" stroke="${INK}" stroke-width="5" fill="none"/><circle cx="152" cy="16" r="7" fill="#ff5a3c" stroke="${INK}" stroke-width="4"/>
  <path d="M60 60C60 30 124 30 124 60" fill="none" stroke="${INK}" stroke-width="7"/>
  <rect x="68" y="166" width="16" height="34" fill="#8f93b3" stroke="${INK}" stroke-width="5"/><rect x="116" y="166" width="16" height="34" fill="#8f93b3" stroke="${INK}" stroke-width="5"/>
  <path d="M54 216C54 198 92 198 92 216Z" fill="#3fa7ff" stroke="${INK}" stroke-width="5"/><path d="M108 216C108 198 146 198 146 216Z" fill="#3fa7ff" stroke="${INK}" stroke-width="5"/>
  <path d="M26 122C10 126 6 140 12 152" fill="none" stroke="${INK}" stroke-width="7"/><circle cx="13" cy="156" r="8" fill="#8f93b3" stroke="${INK}" stroke-width="5"/>
  <path d="M174 122C188 118 192 108 190 98" fill="none" stroke="${INK}" stroke-width="7"/><g transform="translate(190 70) rotate(6)">${MIC}</g>
  <rect x="26" y="56" width="148" height="112" rx="14" fill="#ffd23f" stroke="${INK}" stroke-width="5"/>
  <rect x="38" y="64" width="16" height="8" rx="2" fill="#ff5a3c" stroke="${INK}" stroke-width="3"/><rect x="60" y="64" width="16" height="8" rx="2" fill="#3fa7ff" stroke="${INK}" stroke-width="3"/><rect x="82" y="64" width="16" height="8" rx="2" fill="#35d07f" stroke="${INK}" stroke-width="3"/>
  <g class="c-eyes c-cones"><circle cx="64" cy="106" r="25" fill="#2b2350" stroke="${INK}" stroke-width="5"/><circle cx="136" cy="106" r="25" fill="#2b2350" stroke="${INK}" stroke-width="5"/><circle cx="64" cy="106" r="16" fill="none" stroke="#6a6f96" stroke-width="4"/><circle cx="136" cy="106" r="16" fill="none" stroke="#6a6f96" stroke-width="4"/><circle cx="66" cy="104" r="7.5" fill="#fff"/><circle cx="134" cy="104" r="7.5" fill="#fff"/></g>
  <rect x="68" y="134" width="64" height="28" rx="6" fill="#2b2350" stroke="${INK}" stroke-width="4"/>
  ${mouth(100, 147, 0.62, '#0c3b2a', '#35d07f', '#7dffb8')}`);

export const CHARS = [
  { id: 'boo', name: 'Boo Bap', tag: 'The ghost with the most', level: 1, levelName: 'Easy going',
    voice: 'af_heart', pitch: 260, color: '#8a6cff', color2: '#21d9c3', svg: BOO,
    skill: { sd: 68, sens: 0.9, bias: 14, miss: 0.05, wrong: 0.07, happy: 58 },
    style: { hits: [7, 10], sync: 0.1, run: 2, stutter: 0.12, jump: 0.15, mirror: 0.8 },
    beat: { kick: [0, 7, 8], snare: [4, 12], hat: [[0, .16], [2, .09], [4, .16], [6, .09], [8, .16], [10, .09], [12, .16], [14, .09]], bass: [[0, 3, 1], [3, 2, 1], [8, 2, 1], [11, 3, 1.5]], roots: [55, 55, 65.4, 49] },
    phrases: ['Boo to the bap, I haunt this track', 'Floating through the wall, no feet at all', 'Midnight snack and a spooky beat', 'You look pale, did you see a ghost', 'Sheet on my head, I woke up dead'],
    say: { hello: 'Boo! Did I scare you?', write: 'Something spooky…', win: 'You never stood a ghost of a chance.', lose: 'I think I just died. Again.', nice: 'Ooooh. Chilling.', champ: 'Rest in beats.', beaten: 'I am going back to my attic.' } },
  { id: 'tosta', name: 'Tosta', tag: 'Hot out of the slot', level: 2, levelName: 'Warm',
    voice: 'am_michael', pitch: -260, color: '#ff5a3c', color2: '#ffd23f', svg: TOSTA,
    skill: { sd: 50, sens: 0.75, bias: -10, miss: 0.03, wrong: 0.05, happy: 70 },
    style: { hits: [9, 12], sync: 0.3, run: 2, stutter: 0.22, jump: 0.2, mirror: 0.65 },
    beat: { kick: [0, 3, 8, 10], snare: [4, 12], hat: [[0, .14], [2, .1], [4, .14], [6, .1], [8, .14], [10, .1], [12, .14], [14, .2]], bass: [[0, 2, 1], [3, 2, 1], [8, 2, 1], [10, 3, 1.335]], roots: [49, 49, 58.3, 43.7] },
    phrases: ['Pop goes the toast, I am hot, no boast', 'Butter side up, I never drop', 'Crispy on the edge, golden in the middle', 'Two slots loaded, ready to blow', 'You are just crumbs at the bottom of my tray'],
    say: { hello: 'Ready to get burned?', write: 'Let me heat one up…', win: 'You are toast!', lose: 'I am… burnt.', nice: 'Hey. That was crispy.', champ: 'Golden brown. Every time.', beaten: 'Somebody unplug me.' } },
  { id: 'lottie', name: 'Lottie Lotl', tag: 'Queen of the pond', level: 3, levelName: 'Spicy',
    voice: 'af_bella', pitch: 320, color: '#ff4fa0', color2: '#3fd0ff', svg: LOTTIE,
    skill: { sd: 34, sens: 0.55, bias: 0, miss: 0.02, wrong: 0.03, happy: 80 },
    style: { hits: [10, 14], sync: 0.6, run: 3, stutter: 0.25, jump: 0.3, mirror: 0.5 },
    beat: { kick: [0, 6, 10], snare: [4, 12], hat: [[0, .12], [1, .05], [2, .1], [3, .05], [4, .12], [6, .1], [7, .05], [8, .12], [9, .05], [10, .1], [12, .12], [14, .1], [15, .06]], bass: [[0, 2, 1], [6, 2, 1], [10, 2, 1.5], [14, 2, 1.335]], roots: [65.4, 73.4, 82.4, 73.4] },
    phrases: ['Splish splash, I am the queen of the pond', 'Pink gills flapping, bubbles popping', 'Grow it right back if you bite my tail', 'Wiggle to the left, wiggle to the right', 'Smile so wide, got nothing to hide'],
    say: { hello: 'Come on in, the water is fine.', write: 'Ooh, I have got one…', win: 'Splash! You are all wet.', lose: 'Glub. I will grow that back.', nice: 'Cute! Really cute.', champ: 'Long live the queen.', beaten: 'Back under my rock.' } },
  { id: 'kilo', name: 'Kilo Hertz', tag: 'A thousand cycles a second', level: 4, levelName: 'On fire',
    voice: 'bm_george', pitch: -420, color: '#ffc21f', color2: '#3fa7ff', svg: KILO,
    skill: { sd: 23, sens: 0.4, bias: 0, miss: 0.006, wrong: 0.012, happy: 90 },
    style: { hits: [12, 17], sync: 0.75, run: 4, stutter: 0.35, jump: 0.3, mirror: 0.4 },
    beat: { kick: [0, 4, 8, 12, 14], snare: [4, 12], hat: [[2, .16], [6, .16], [10, .16], [14, .16], [3, .05], [11, .05]], bass: [[0, 1, 1], [2, 1, 1], [4, 1, 1], [6, 1, 2], [8, 1, 1], [10, 1, 1], [12, 1, 1.189], [14, 1, 2]], roots: [55, 55, 55, 61.7] },
    phrases: ['Kilo Hertz, never miss a beat', 'Beep boop bop, the bass will not stop', 'Battery full, volume at ten', 'Calculating, you lose again', 'Rewind the tape and press record'],
    say: { hello: 'Signal detected. Prepare to lose.', write: 'Computing a banger…', win: 'Error: opponent not found.', lose: 'Does… not… compute.', nice: 'Acceptable. Barely.', champ: 'Frequency: undefeated.', beaten: 'Low battery. Shutting down.' } },
];
export const charById = (id) => CHARS.find((c) => c.id === id);
