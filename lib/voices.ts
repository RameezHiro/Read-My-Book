import type { VoicePreset } from './types';

// Two narrator voices only (29 Dec): Sakura (female) and Arthur (male).
// Character voices = Sarvam preset (pitch/temperature lie) + presentation (plan.md 9.2).
export const VOICES: VoicePreset[] = [
  { id: 'sakura', short: 'Sakura', name: 'Sakura', desc: 'Soft · Warm · Friendly', face: 'flower', cls: 'v-girl', speaker: 'sanchita_en_companion', pitch: 0.15, rate: 1.0, temperature: 0.8, gender: 'female' },
  { id: 'arthur', short: 'Arthur', name: 'Arthur', desc: 'Calm · Deep · Confident', face: 'sword', cls: 'v-boy', speaker: 'shubh_enhi_companion', pitch: -0.1, rate: 0.96, temperature: 0.75, gender: 'male' },
];

/** Legacy ids (hana/mio/sensei → Sakura, ren/kaito → Arthur) keep stored prefs/cache working. */
export const voiceById = (id: string) => {
  const legacy: Record<string, string> = { hana: 'sakura', mio: 'sakura', sensei: 'sakura', ren: 'arthur', kaito: 'arthur' };
  return VOICES.find(v => v.id === (legacy[id] || id)) || VOICES[0];
};
