import { useId } from "react";
import { VolumeSlider } from "@/ui/volume-slider";
import type { TurkiyeSounds } from "../sounds";

/** How loud the game is; the app's other sounds keep their own levels. */
export function SoundLevelControl({ sounds: { level, setLevel } }: { sounds: TurkiyeSounds }) {
  const id = useId();
  return (
    <div className="tt-sound-level">
      <label htmlFor={id}>
        Oyun sesi <b>{level === 0 ? "Kapalı" : `%${level}`}</b>
      </label>
      <VolumeSlider id={id} value={level} onChange={setLevel} />
    </div>
  );
}
