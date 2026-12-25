import type { VoicePreset } from './types';

// Character voices = Sarvam preset (pitch/temperature lie) + presentation (plan.md 9.2).
// Candidates are from plan.md 9.1's audition list; freeze after listening tests.
export const VOICES: VoicePreset[] = [
  { id: 'hana', short: 'Hana', name: 'Cute Anime Girl', desc: 'Soft · Warm · Friendly', face: 'flower', cls: 'v-girl', speaker: 'sanchita_en_companion', pitch: 0.15, rate: 1.0, temperature: 0.8, gender: 'female' },
  { id: 'ren', short: 'Ren', name: 'Cool Anime Boy', desc: 'Calm · Deep · Confident', face: 'sword', cls: 'v-boy', speaker: 'shubh_enhi_companion', pitch: -0.1, rate: 0.96, temperature: 0.75, gender: 'male' },
  { id: 'mio', short: 'Mio', name: 'Bright Mio', desc: 'Bright · Energetic', face: 'sparkle', cls: 'v-mio', speaker: 'aparna_en_companion', pitch: 0.2, rate: 1.06, temperature: 0.85, gender: 'female', unlockMin: 15 },
  { id: 'kaito', short: 'Kaito', name: 'Cheerful Kaito', desc: 'Cheerful · Playful', face: 'sun', cls: 'v-kaito', speaker: 'varun_en_suspense', pitch: 0.05, rate: 1.04, temperature: 0.8, gender: 'male', unlockDays: 3 },
  { id: 'sensei', short: 'Sensei', name: 'Sensei', desc: 'Slow · Clear · For study', face: 'book', cls: 'v-mio', speaker: 'ishita_enhi_companion', pitch: 0, rate: 0.88, temperature: 0.7, gender: 'female', minRecall: 10 },
];
export const voiceById = (id: string) => VOICES.find(v => v.id === id) || VOICES[0];
