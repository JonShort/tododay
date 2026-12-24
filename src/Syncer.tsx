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
        some changes couldn't be saved
      </span>
    );
  }

  if (isStale) {
    return (
      <span className="syncer syncer--error">couldn't load today's list</span>
    );
  }

  if (isSaving) {
    return <span className="syncer">syncing...</span>;
  }

  return <span className="syncer">last synced at {lastSaveTime}</span>;
};
