import { useEffect } from "react";

import { save, useSaveStatus } from "./saves";
import type { AppState } from "./types";

type Props = {
  appState: AppState;
};

export const Syncer = ({ appState }: Props) => {
  const { hasFailed, hasOrderFailed, isSaving, isStale, lastSaveTime } =
    useSaveStatus();

  useEffect(() => {
    save("set_ordering", { order: JSON.stringify(Object.keys(appState)) });
  }, [appState]);

  if (hasFailed || hasOrderFailed) {
    return (
      <span className="syncer syncer--error">
        Some changes couldn't be saved
      </span>
    );
  }

  if (isStale) {
    return (
      <span className="syncer syncer--error">Couldn't load today's list</span>
    );
  }

  if (isSaving) {
    return <span className="syncer">Saving...</span>;
  }

  // Nothing on the page, so nothing to say about it
  if (Object.values(appState).every(({ isRemoved }) => isRemoved)) {
    return null;
  }

  return (
    <span className="syncer" title={`Last saved at ${lastSaveTime}`}>
      Saved
    </span>
  );
};
