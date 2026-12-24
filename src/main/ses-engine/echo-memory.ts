import fs from "node:fs";
import type { EchoPath } from "../../shared/voice-engine-protocol";
import { writeFileAtomic } from "../utils/atomic-write";

const MAX_DEVICES = 32;

/** The engine's latest echo decision for each output device, in a small file. */
export class EchoMemory {
  // Oldest decision first.
  private readonly devices = new Map<string, EchoPath>();

  public constructor(private readonly filePath: string) {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as Record<string, unknown>;
      for (const [device, path] of Object.entries(raw).slice(-MAX_DEVICES)) {
        if (path === "bypass" || path === "cancel") {
          this.devices.set(device, path);
        }
      }
    } catch {
      // No file yet, or a damaged one: the engine decides anew.
    }
  }

  public remember(device: string, path: EchoPath): void {
    this.devices.delete(device);
    this.devices.set(device, path);
    if (this.devices.size > MAX_DEVICES) {
      this.devices.delete(this.devices.keys().next().value as string);
    }
    try {
      writeFileAtomic(this.filePath, JSON.stringify(this.all()));
    } catch {
      // Kept for this run.
    }
  }

  public all(): Record<string, EchoPath> {
    return Object.fromEntries(this.devices);
  }
}
