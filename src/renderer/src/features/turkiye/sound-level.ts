// The game's own sound setting, as it is stored. No React and no DOM, so
// scripts/check-turkiye.cjs runs it as it is.

/** `level` is in percent and never 0: off remembers how loud it was. */
export interface SoundSetting {
  on: boolean;
  level: number;
}

export function readSounds(stored: string | null): SoundSetting {
  try {
    const { on, level } = JSON.parse(stored ?? "") as SoundSetting;
    if (typeof on === "boolean" && Number.isInteger(level) && level >= 1 && level <= 200) return { on, level };
  } catch {
    // Nothing stored, or nothing of ours.
  }
  return { on: true, level: 100 };
}

export const withLevel = (setting: SoundSetting, level: number): SoundSetting =>
  level > 0 ? { on: true, level } : { ...setting, on: false };
