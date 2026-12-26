// The game's sounds: which file belongs to which moment, and how loud they all are.
import { useCallback, useEffect, useRef, useState } from "react";
import { soundEffectManager } from "@/features/sound-effects";
import type { TurkiyeCue } from "./contract";
import { gameShown, onGameShownChange, useGameWindow } from "./game-window";
import { readSounds, withLevel, type SoundSetting } from "./sound-level";

const FOLDER = "/src/assets/turkiye/sounds/";
const FILES = import.meta.glob<string>("/src/assets/turkiye/sounds/*.wav", { eager: true, query: "?url", import: "default" });
const KEY = "ct.turkiye.sounds";
/** A slider at rest this long is heard at its new level. */
const SAMPLE_MS = 250;

export interface TurkiyeSounds {
  on: boolean;
  /** In percent, 0 while they are off. */
  level: number;
  toggle: () => void;
  setLevel: (level: number) => void;
  /** Keeps its identity: the scene holds on to it. */
  play: (cue: TurkiyeCue) => void;
}

/** Ready before the first of them is due, and silent once nobody sees the game. */
export function useTurkiyeSounds(): TurkiyeSounds {
  const win = useGameWindow();
  const [setting, setSetting] = useState(() => readSounds(localStorage.getItem(KEY)));
  const { on, level } = setting;
  const heard = useRef(on);
  const sample = useRef(0);

  useEffect(() => soundEffectManager.setGameVolumePercent(level), [level]);

  useEffect(() => {
    heard.current = on;
    if (on) Object.values(FILES).forEach((url) => void soundEffectManager.loadGameSound(url));
    else soundEffectManager.hushGameSounds();
  }, [on]);

  useEffect(() => {
    const off = onGameShownChange(win, () => {
      if (!gameShown(win)) soundEffectManager.hushGameSounds();
    });
    return () => {
      off();
      window.clearTimeout(sample.current);
      soundEffectManager.hushGameSounds();
    };
  }, [win]);

  const play = useCallback((cue: TurkiyeCue) => {
    if (heard.current) void soundEffectManager.playGameSound(FILES[`${FOLDER}${cue}.wav`]);
  }, []);
  const change = (next: SoundSetting): void => {
    localStorage.setItem(KEY, JSON.stringify(next));
    setSetting(next);
  };
  return {
    on,
    level: on ? level : 0,
    toggle: () => change({ on: !on, level }),
    setLevel: (next) => {
      change(withLevel(setting, next));
      window.clearTimeout(sample.current);
      sample.current = window.setTimeout(() => play("gain"), SAMPLE_MS);
    },
    play,
  };
}
