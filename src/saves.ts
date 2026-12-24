import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

/**
 * Every write to the database goes through `save`. The UI never waits for one,
 * so this is what knows whether they worked.
 */
type SaveStatus = {
  /** A change to a todo is on screen but isn't in the database, and won't be */
  hasFailed: boolean;
  /** The same for the order, until the next time it saves */
  hasOrderFailed: boolean;
  /** A new day has started but its list couldn't be read. Tried again later */
  isStale: boolean;
  /** A save is taking long enough to be worth mentioning */
  isSaving: boolean;
  lastSaveTime: string;
};

const getCurrentTime = () => new Date().toLocaleTimeString(navigator.language);

let status: SaveStatus = {
  hasFailed: false,
  hasOrderFailed: false,
  isStale: false,
  isSaving: false,
  lastSaveTime: getCurrentTime(),
};
const SLOW_SAVE_IN_MS = 300;

let count = 0;
let slowSaveTimer: ReturnType<typeof setTimeout> | undefined;
const pending = new Set<Promise<void>>();
const listeners = new Set<() => void>();

const update = (changes: Partial<SaveStatus>) => {
  status = { ...status, ...changes };
  listeners.forEach((listener) => listener());
};

export const save = (command: string, args: Record<string, unknown>) => {
  count += 1;

  // Each save of the order replaces the whole of it, so it makes up for an
  // earlier one that failed. Nothing does that for the other commands
  const isOrder = command === "set_ordering";

  const write = invoke(command, args)
    .then(
      () =>
        update({
          lastSaveTime: getCurrentTime(),
          ...(isOrder && { hasOrderFailed: false }),
        }),
      (error: unknown) => {
        console.error(`${command} failed:`, error);
        update(isOrder ? { hasOrderFailed: true } : { hasFailed: true });
      }
    )
    .finally(() => {
      pending.delete(write);

      if (pending.size === 0) {
        clearTimeout(slowSaveTimer);
        slowSaveTimer = undefined;
        update({ isSaving: false });
      }
    });

  pending.add(write);
  slowSaveTimer ??= setTimeout(
    () => update({ isSaving: true }),
    SLOW_SAVE_IN_MS
  );
};

export const setIsStale = (isStale: boolean) => update({ isStale });

export const hasFailedSaves = () => status.hasFailed;

/** Runs `read` so that its result includes every change made so far */
export const readAfterSaves = async <T>(read: () => Promise<T>): Promise<T> => {
  for (;;) {
    // More can be added while waiting
    while (pending.size > 0) {
      await Promise.all(pending);
    }

    const countBefore = count;
    const result = await read();

    if (count === countBefore) {
      return result;
    }
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useSaveStatus = () => useSyncExternalStore(subscribe, () => status);
