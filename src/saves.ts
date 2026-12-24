import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

/**
 * Every write to the database goes through `save`. The UI never waits for one,
 * so this is what knows whether they worked.
 */
type SaveStatus = {
  /** Something on screen isn't in the database, and won't be */
  hasFailed: boolean;
  /** A new day has started but its list couldn't be read. Tried again later */
  isStale: boolean;
  isSaving: boolean;
  lastSaveTime: string;
};

const getCurrentTime = () => new Date().toLocaleTimeString(navigator.language);

let status: SaveStatus = {
  hasFailed: false,
  isStale: false,
  isSaving: false,
  lastSaveTime: getCurrentTime(),
};
let count = 0;
const pending = new Set<Promise<void>>();
const listeners = new Set<() => void>();

const update = (changes: Partial<SaveStatus>) => {
  status = { ...status, ...changes };
  listeners.forEach((listener) => listener());
};

export const save = (command: string, args: Record<string, unknown>) => {
  count += 1;

  const write = invoke(command, args)
    .then(
      () => update({ lastSaveTime: getCurrentTime() }),
      (error: unknown) => {
        console.error(`${command} failed:`, error);
        update({ hasFailed: true });
      }
    )
    .finally(() => {
      pending.delete(write);
      update({ isSaving: pending.size > 0 });
    });

  pending.add(write);
  update({ isSaving: true });
};

export const setIsStale = (isStale: boolean) => update({ isStale });

export const hasFailedSaves = () => status.hasFailed;

/** Runs `read` so that its result includes every change made so far */
export const readAfterSaves = async <T>(read: () => Promise<T>): Promise<T> => {
  for (;;) {
    await Promise.all(pending);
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
