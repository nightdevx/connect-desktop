import type { CreateTurkiyeScene } from "../contract";
import { TurkiyeStage } from "./stage";

export const createTurkiyeScene: CreateTurkiyeScene = (options) => new TurkiyeStage(options);
