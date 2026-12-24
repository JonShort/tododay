import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Sheet } from "../Pad";

/** A little longer than the animation in Pad.css */
const TEAR_TIME_IN_MS = 900;

/** The previous day's sheet, for as long as it takes to tear it off */
export const useTornSheet = (sheet: Sheet) => {
  const previous = useRef(sheet);
  const [torn, setTorn] = useState<Sheet | null>(null);

  useLayoutEffect(() => {
    const isNewDay = previous.current.day !== sheet.day;

    if (
      isNewDay &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setTorn(previous.current);
    }
    previous.current = sheet;
  }, [sheet]);

  useEffect(() => {
    if (!torn) {
      return;
    }

    const t = setTimeout(() => setTorn(null), TEAR_TIME_IN_MS);

    return () => {
      clearTimeout(t);
    };
  }, [torn]);

  return torn;
};
