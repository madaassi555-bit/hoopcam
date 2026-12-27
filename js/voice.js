// Hands-free commands. The phone's own speech service is used, and on many phones it sends
// the sound to Google or Apple, so this is off until the player turns it on.
import { lang } from './lang.js';

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
const WORDS = [
  ['undo', /رج+ع|غلط|undo/i], ['stop', /خل+ص|انهي|finish/i], ['pause', /وق+ف|pause|stop/i],
  ['resume', /كم+ل|يلا|ابد|start|go/i], ['score', /نتيج|كم صار|score/i],
];
export const voiceSupported = Boolean(Recognition) && !globalThis.HoopApp;
export const commandIn = (text) => WORDS.find(([, re]) => re.test(text))?.[0] ?? null;

export class Voice {
  constructor(onCommand) { this.onCommand = onCommand; this.active = false; }

  start() {
    if (!Recognition || this.active) return;
    this.active = true;
    const rec = this.rec = new Recognition();
    rec.lang = lang === 'en' ? 'en-US' : 'ar-LB';
    rec.continuous = true;
    rec.onresult = (e) => {
      const command = commandIn(e.results[e.results.length - 1][0].transcript);
      if (command) this.onCommand(command);
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.active = false; };
    rec.onend = () => { if (this.active) setTimeout(() => { try { if (this.active) rec.start(); } catch { /* already on */ } }, 500); };
    try { rec.start(); } catch { this.active = false; }
  }

  stop() { this.active = false; this.rec?.abort(); }
}
