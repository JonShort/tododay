import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import "./Pen.css";

/** How fast a todo is ruled out, however long it is, up to a limit */
const PIXELS_PER_MS = 0.6;
const MAX_TIME_IN_MS = 1100;
/** From the end of one line of a todo to the start of the next */
const PEN_LIFT_IN_MS = 60;

/** Numbers from 0 to 1 that look random but are always the same for an id */
const getWobble = (id: string) => {
  let seed = 0;
  for (const char of id) {
    seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  }

  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
};

const BOXES = [
  "M3.5 9.5C9 8.6 16 8.8 21.5 9.2c.4 5.5.2 11.5-.2 17.3C15.5 27 9 27.1 3.2 26.5 2.9 21 3.2 15 3.7 9",
  "M4 8.9c5.8.5 11.5.3 17.2-.1.6 5.9.5 11.8.4 17.8-6 .3-12 .4-18 .1C3.3 20.8 3.4 14.9 3.8 8.5",
  "M3.3 9.2c6-.6 12-.4 18.1.2-.2 5.7.1 11.4.2 17-6.1.6-12.2.4-18.2.2.3-5.9.1-11.7.2-17.7",
];

export const PenBox = ({ id, isTicked }: { id: string; isTicked: boolean }) => (
  <svg aria-hidden className="pen-box" viewBox="0 0 28 36">
    <path d={BOXES[Math.floor(getWobble(id)() * BOXES.length)]} />
    <path
      className={`pen-stroke ${isTicked ? "pen-stroke--drawn" : ""}`}
      d="M6.5 18.5c2 1.6 3.6 3.7 5 6.3C14.5 17.5 19 11.5 27 6"
      pathLength={1}
    />
  </svg>
);

type Stroke = { d: string; delay: number; time: number };

/** A pen stroke through each line of the text, from left to right */
const getStrokes = (text: HTMLElement, id: string): Stroke[] => {
  const origin = text.parentElement!.getBoundingClientRect();
  const lines = Array.from(text.getClientRects()).filter((r) => r.width > 0);

  const total = lines.reduce((sum, { width }) => sum + width, 0);
  const speed = Math.max(PIXELS_PER_MS, total / MAX_TIME_IN_MS);

  const wobble = getWobble(id);
  const around = (value: number, by: number) =>
    (value + (wobble() * 2 - 1) * by).toFixed(1);

  let delay = 0;
  return lines.map(({ bottom, left, right, top, width }) => {
    const x = left - origin.left;
    const y = (top + bottom) / 2 - origin.top;
    const end = right - origin.left;

    const stroke = {
      d: [
        `M${around(x - 4, 2)} ${around(y + 1, 1)}`,
        `C${around(x + width * 0.3, 4)} ${around(y - 0.5, 1.8)}`,
        `${around(x + width * 0.7, 4)} ${around(y + 0.5, 1.8)}`,
        `${around(end + 5, 3)} ${around(y - 1, 1.2)}`,
      ].join(" "),
      delay: Math.round(delay),
      time: Math.round(width / speed),
    };
    delay += stroke.time + PEN_LIFT_IN_MS;

    return stroke;
  });
};

type PenTextProps = {
  children: string;
  className?: string;
  id: string;
  isRuledOut: boolean;
};

/** Handwriting that gets ruled out by hand */
export const PenText = ({
  children,
  className = "",
  id,
  isRuledOut,
}: PenTextProps) => {
  const textRef = useRef<HTMLSpanElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);

  // Where the lines break is only known once the text is on the page, and
  // changes with the width of the window
  useLayoutEffect(() => {
    const text = textRef.current!;
    const measure = () => setStrokes(getStrokes(text, id));
    let isUnmounted = false;

    // Measuring makes the browser ask for the font, if it hasn't already, so
    // `ready` waits for it. (WebKit doesn't send the loadingdone event)
    measure();
    document.fonts.ready.then(() => {
      if (!isUnmounted) {
        measure();
      }
    });

    const observer = new ResizeObserver(measure);
    observer.observe(text.parentElement!);

    return () => {
      observer.disconnect();
      isUnmounted = true;
    };
  }, [children, id]);

  const last = strokes[strokes.length - 1];
  const style = {
    "--rule-out-time": `${last ? last.delay + last.time : 0}ms`,
  } as CSSProperties;

  return (
    <span
      className={`pen-text ${isRuledOut ? "pen-text--ruled-out" : ""} ${className}`}
      style={style}
    >
      <span ref={textRef}>{children}</span>
      <svg aria-hidden className="pen-text__strokes">
        {strokes.map(({ d, delay, time }, idx) => (
          <path
            className={`pen-stroke ${isRuledOut ? "pen-stroke--drawn" : ""}`}
            d={d}
            key={idx}
            pathLength={1}
            style={
              {
                "--stroke-delay": `${delay}ms`,
                "--stroke-time": `${time}ms`,
              } as CSSProperties
            }
          />
        ))}
      </svg>
    </span>
  );
};
