export const DROP_LIMIT = 8;
export const FREEZE_BEFORE_STOP_MS = 1500;

export type Mode = "idle" | "starting" | "live" | "frozen" | "off";

export type Display = "plate" | "hold" | "composite";

export type FailState = {
  mode: Mode;
  consecutiveDrops: number;
  freezeStartedMs: number | null;
  hasGoodFrame: boolean;
};

export function initialFailState(): FailState {
  return { mode: "idle", consecutiveDrops: 0, freezeStartedMs: null, hasGoodFrame: false };
}

export function noteStart(_previous: FailState): FailState {
  return { mode: "starting", consecutiveDrops: 0, freezeStartedMs: null, hasGoodFrame: false };
}

export function noteGood(_previous: FailState): FailState {
  return { mode: "live", consecutiveDrops: 0, freezeStartedMs: null, hasGoodFrame: true };
}

export function noteUserStop(): FailState {
  return { mode: "idle", consecutiveDrops: 0, freezeStartedMs: null, hasGoodFrame: false };
}

export function noteFailure(state: FailState): FailState {
  return { mode: "off", consecutiveDrops: state.consecutiveDrops, freezeStartedMs: null, hasGoodFrame: state.hasGoodFrame };
}

/**
 * A drop is a frame that should have produced a matte and did not.
 * Under the limit the last composite stays up. Past the limit the output
 * holds, then the camera turns off onto the plate alone.
 */
export function noteDrop(state: FailState, nowMs: number): FailState {
  if (state.mode === "idle" || state.mode === "off") return state;
  const consecutiveDrops = state.consecutiveDrops + 1;
  if (!state.hasGoodFrame && consecutiveDrops >= DROP_LIMIT) {
    return { mode: "off", consecutiveDrops, freezeStartedMs: null, hasGoodFrame: false };
  }
  if (state.hasGoodFrame && consecutiveDrops >= DROP_LIMIT) {
    const freezeStartedMs = state.freezeStartedMs ?? nowMs;
    if (nowMs - freezeStartedMs >= FREEZE_BEFORE_STOP_MS) {
      return { mode: "off", consecutiveDrops, freezeStartedMs, hasGoodFrame: true };
    }
    return { mode: "frozen", consecutiveDrops, freezeStartedMs, hasGoodFrame: true };
  }
  return { ...state, consecutiveDrops };
}

/** What may be drawn. There is no camera / raw-video display. */
export function displayFor(mode: Mode): Display {
  if (mode === "live") return "composite";
  if (mode === "frozen") return "hold";
  return "plate";
}
