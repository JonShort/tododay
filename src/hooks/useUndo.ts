import { useCallback, useEffect, useRef, useState } from "react";

import { OptimisticDispatch, UNREMOVE } from "../types";

const HINT_TIME_IN_MS = 6000;

const isValidCustomEvent = (ev: Event): ev is CustomEvent<string> => {
  return "detail" in ev && typeof ev.detail === "string";
};

export const useUndo = (dispatch: OptimisticDispatch<UNREMOVE>) => {
  const stack = useRef<string[]>([]);
  // The number of deletes so far, so that each one shows the hint afresh
  const [removals, setRemovals] = useState(0);
  const [hiddenAt, setHiddenAt] = useState(0);
  const showUndoUI = removals > hiddenAt;

  const undo = useCallback(() => {
    const itemToUndo = stack.current.pop();

    if (!itemToUndo) {
      // nothing to undo
      return;
    }

    dispatch({
      id: itemToUndo,
      type: "UNREMOVE",
    });
    setHiddenAt(removals);
  }, [dispatch, removals]);

  useEffect(() => {
    const handleEvent = (ev: Event) => {
      if (!isValidCustomEvent(ev)) {
        return;
      }

      stack.current.push(ev.detail);
      setRemovals((n) => n + 1);
    };

    document.addEventListener("TODO_REMOVED", handleEvent);

    return () => {
      document.removeEventListener("TODO_REMOVED", handleEvent);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (ev: KeyboardEvent) => {
      const isCmdOrCtrlDepressed =
        ev.getModifierState("Meta") || ev.getModifierState("Control");

      if (ev.key === "z" && isCmdOrCtrlDepressed) {
        undo();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [undo]);

  useEffect(() => {
    const t = setTimeout(() => {
      setHiddenAt(removals);
    }, HINT_TIME_IN_MS);

    return () => {
      clearTimeout(t);
    };
  }, [removals]);

  return { showUndoUI, undo };
};
