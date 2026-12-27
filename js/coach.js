// The coach: chooses a line for the situation, says it out loud, and plays the sounds.
// Everything is built into the browser, nothing is downloaded.
import { lang, t } from './lang.js';
import { app } from './native.js';

export const COACHES = {
  rami: { name: t('كوتش رامي'), pitch: 0.85, rate: 1.05 },
  lina: { name: t('كوتش لينا'), pitch: 1.2, rate: 1 },
};
export const LEVELS = { quiet: t('النتيجة بس'), balanced: t('عادي'), hype: t('حماس') };

const LINES = lang === 'en' ? {
  rami: {
    start: ["Let's go, show me what you got.", 'Focus. The first shot sets the tone.'],
    make: ['Good.', "That's how I want it.", 'Do that again.', 'Clean.', "That's work."],
    miss: ['Miss. Next one.', 'Set your feet.', 'Finish the follow-through.', 'No problem, go again.', 'A bit more arc.'],
    streak: ["{n} in a row! Don't stop.", '{n} in a row. Hot hand.'],
    cold: ['{n} misses. One step closer.', 'Stop. Breathe. Go again.'],
    three: ['Three!', 'From deep!'],
    hurry: ['Time!', 'Shoot now!'],
    lead: ['{name} takes the lead.'], tie: ['Tie game! Now it starts.'], point: ['Game point, {name}.'],
  },
  lina: {
    start: ["Let's start. Take your time.", "Ready? Let's have fun."],
    make: ['Nice one!', 'Beautiful!', 'Excellent!', "It's in, great.", 'What a shot!'],
    miss: ['So close! Try again.', 'No worries.', 'The next one is yours.', 'Nice form, keep going.', 'Eyes on the rim and relax.'],
    streak: ['{n} in a row! Amazing!', 'Wow, {n} in a row!'],
    cold: ['It happens. Move closer and get your rhythm back.', 'Take a deep breath and go again.'],
    three: ['Three! Wonderful!', 'From behind the arc!'],
    hurry: ['Quick, quick!', 'Time is running out!'],
    lead: ['{name} is in front now.'], tie: ['Tie game! So exciting.'], point: ['{name} is one shot from winning!'],
  },
} : {
  rami: {
    start: ['يلا، فرجينا شو عندك.', 'ركّز. أول شوت بيحدّد الجو.'],
    make: ['فاتت.', 'هيك بدي ياها.', 'كمّل متلها.', 'نضيفة.', 'هيدا شغل.'],
    miss: ['ضاعت. اللي بعدها.', 'ثبّت رجليك.', 'كمّل الحركة لآخرها.', 'ما في مشكلة، ارجع.', 'علّي القوس شوي.'],
    streak: ['{n} ورا بعض! ما توقّف.', '{n} ورا بعض. إيدك سخنة.'],
    cold: ['{n} ضاعوا. قرّب خطوة.', 'وقاف. خود نفس، وارجع.'],
    three: ['تلاتة!', 'من بعيد!'],
    hurry: ['الوقت!', 'شوت هلّق!'],
    lead: ['{name} قدّام.'], tie: ['تعادل! هلّق بلّشت اللعبة.'], point: ['نقطة الفوز لـ {name}.'],
  },
  lina: {
    start: ['يلا نبلّش. على مهلك.', 'جاهزين؟ خلّينا نستمتع.'],
    make: ['برافو!', 'حلوة كتير!', 'ممتازة!', 'فاتت، عظيم.', 'شو هالشوت!'],
    miss: ['قريبة! جرّب كمان.', 'ولا يهمّك.', 'اللي بعدها إلك.', 'حلوة الحركة، كمّل.', 'اتطلّع عالطارة وارتاح.'],
    streak: ['{n} ورا بعض! رائع!', 'واو، {n} ورا بعض!'],
    cold: ['بتصير. قرّب شوي ورجّع ثقتك.', 'خود نفس عميق، وارجع.'],
    three: ['تلاتة! يا سلام!', 'من برّا القوس!'],
    hurry: ['يلا بسرعة!', 'الوقت عم يخلص!'],
    lead: ['{name} صار قدّام.'], tie: ['تعادل! شو هالحماس.'], point: ['{name} بعيد شوت عن الفوز!'],
  },
};

export class Coach {
  constructor() {
    this.id = 'rami'; this.level = 'balanced'; this.muted = false; this.used = {};
    this.onLine = null;
    this.pickVoice();
    globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => this.pickVoice());
  }

  pickVoice() {
    const voices = globalThis.speechSynthesis?.getVoices() ?? [];
    const mine = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
    this.voice = mine.find((v) => v.localService) ?? mine[0] ?? null;
    this.english = lang === 'ar' && !this.voice && voices.length > 0;
  }

  // Phones only allow sound after a tap: call this from a button.
  unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    this.audio ??= Audio ? new Audio() : null;
    this.audio?.resume?.();
    if (globalThis.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  }

  line(kind, data = {}) {
    const list = LINES[this.id][kind];
    const key = `${this.id}.${kind}`;
    this.used[key] = ((this.used[key] ?? Math.floor(Math.random() * list.length)) + 1) % list.length;
    return list[this.used[key]].replace(/\{(\w+)\}/g, (_, k) => data[k]);
  }

  // english: said instead when the phone has no Arabic voice.
  say(text, { urgent = false, english = '' } = {}) {
    if (!text) return;
    this.onLine?.(text);
    if (app) {
      if (this.muted || (app.speaking() && !urgent)) return;
      const other = lang === 'ar' && english && !app.hasVoice('ar');
      app.speak(other ? english : text, other ? 'en' : lang, COACHES[this.id].pitch, COACHES[this.id].rate);
      return;
    }
    const synth = globalThis.speechSynthesis;
    if (this.muted || !synth) return;
    if (synth.speaking && !urgent) return; // never build a queue of old news
    synth.cancel();
    const u = new SpeechSynthesisUtterance(this.english && english ? english : text);
    u.lang = this.english && english ? 'en-US' : this.voice?.lang ?? lang;
    if (this.voice) u.voice = this.voice;
    u.pitch = COACHES[this.id].pitch;
    u.rate = COACHES[this.id].rate;
    synth.speak(u);
  }

  tone(freq, start, length, { type = 'sine', gain = 0.2, to = freq } = {}) {
    const a = this.audio;
    if (!a || this.muted) return;
    const t = a.currentTime + start;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + length);
  }

  sound(kind) {
    const a = this.audio;
    if (!a || this.muted) return;
    if (kind === 'make') { // net swish
      const n = a.createBufferSource(), b = a.createBuffer(1, a.sampleRate * 0.35, a.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
      const f = a.createBiquadFilter(), g = a.createGain();
      f.type = 'bandpass'; f.frequency.value = 3200; g.gain.value = 0.6;
      n.buffer = b;
      n.connect(f).connect(g).connect(a.destination);
      n.start();
      this.tone(880, 0.05, 0.25, { gain: 0.12, to: 1320 });
    }
    if (kind === 'miss') this.tone(190, 0, 0.18, { type: 'triangle', to: 120 });
    if (kind === 'unsure') { this.tone(660, 0, 0.1); this.tone(660, 0.16, 0.1); }
    if (kind === 'beat') { this.tone(65, 0, 0.14, { gain: 0.6, to: 45 }); this.tone(60, 0.2, 0.14, { gain: 0.4, to: 42 }); }
    if (kind === 'tick') this.tone(1000, 0, 0.05, { gain: 0.1 });
    if (kind === 'buzzer') { this.tone(155, 0, 0.9, { type: 'sawtooth', gain: 0.25 }); this.tone(208, 0, 0.9, { type: 'square', gain: 0.12 }); }
  }
}
