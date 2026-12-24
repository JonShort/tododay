import { useEffect, useState } from "react";

import { loadTodos } from "../loadTodos";
import { hasFailedSaves, setIsStale } from "../saves";
import type { LOAD, OptimisticDispatch } from "../types";

const CHECK_INTERVAL_IN_MS = 30_000;

/** The local date as YYYY-MM-DD, so that days can be compared as strings */
export const getDay = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const date = String(now.getDate()).padStart(2, "0");

  return `${now.getFullYear()}-${month}-${date}`;
};

/**
 * Loads the new day's list when the date changes while the app is open.
 *
 * This checks the date regularly, rather than setting one timer for midnight,
 * because timers don't run while the computer sleeps.
 *
 * Returns the day that the list is for, which is still the day before when the
 * new day couldn't be loaded.
 */
export const useNewDay = (
  initialDay: string,
  dispatch: OptimisticDispatch<LOAD>
) => {
  const [shownDay, setShownDay] = useState(initialDay);

  useEffect(() => {
    let loadedDay = initialDay;
    let isLoading = false;
    let isUnmounted = false;

    const check = async () => {
      const day = getDay();

      // Loading would throw away changes that couldn't be saved, so in that
      // case leave the list as it is
      if (isLoading || day <= loadedDay || hasFailedSaves()) {
        return;
      }

      isLoading = true;
      try {
        const todos = await loadTodos();

        if (!isUnmounted && !hasFailedSaves()) {
          dispatch({ todos, type: "LOAD" });
          loadedDay = day;
          setShownDay(day);
          setIsStale(false);
        }
      } catch (error) {
        console.error("loading the new day failed:", error);
        setIsStale(true);
      } finally {
        isLoading = false;
      }
    };

    const interval = setInterval(check, CHECK_INTERVAL_IN_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);

    return () => {
      isUnmounted = true;
      clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [dispatch, initialDay]);

  return shownDay;
};
