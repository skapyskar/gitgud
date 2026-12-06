export const MEANINGFUL_SPEECH_QUIET_MS = 2_000;
export const FILLER_RECOVERY_QUIET_MS = 5_000;

const FILLER_TOKEN = /^(?:a{2,}|u+h*|u+m+|e+r+|h+m+|m+|h+|ah+|eh+|oh+|[bcdfghjklmnpqrstvwxyz])$/i;
const REPEATED_NOISE = /^([a-z])\1{2,}$/i;

/** Filler-only/noise transcripts should extend listening, never become a command. */
export function isFillerOnlyTranscript(text: string): boolean {
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length === 0 || words.every(word => FILLER_TOKEN.test(word) || REPEATED_NOISE.test(word));
}

/** Keep ordinary commands quick while giving hesitation/noise a recovery window. */
export function speechEndpointDelay(hasMeaningfulSpeech: boolean): number {
  return hasMeaningfulSpeech ? MEANINGFUL_SPEECH_QUIET_MS : FILLER_RECOVERY_QUIET_MS;
}
