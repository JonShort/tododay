import type { ReactNode } from "react";

import { PenBox, PenText } from "./Pen";
import type { StateItem } from "./types";
import "./Pad.css";

/** A sheet of the pad: a day as YYYY-MM-DD, and the todos written on it */
export type Sheet = { day: string; todos: [string, StateItem][] };

const parseDay = (day: string) => day.split("-").map(Number);

const getSheetClass = (day: string) => {
  const [year, month, date] = parseDay(day);
  const dayNumber = Date.UTC(year, month - 1, date) / 86_400_000;

  return dayNumber % 2 === 0 ? "day--yellow" : "day--mint";
};

const PageDate = ({ day }: { day: string }) => {
  const [year, month, dayOfMonth] = parseDay(day);
  const date = new Date(year, month - 1, dayOfMonth);
  const format = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString(navigator.language, options);

  return (
    <h1 className="page__date">
      <span className="page__weekday">{format({ weekday: "long" })}</span>{" "}
      {format({ day: "numeric", month: "long" })}
    </h1>
  );
};

const TornSheet = ({ day, todos }: Sheet) => (
  <div aria-hidden className={`torn ${getSheetClass(day)}`}>
    <div className="page">
      <PageDate day={day} />
      <div className="page__lines">
        {todos.map(([id, { content, isComplete }]) => (
          <div className="line" key={id}>
            <PenBox id={id} isTicked={isComplete} />
            <PenText id={id} isRuledOut={isComplete}>
              {content}
            </PenText>
          </div>
        ))}
      </div>
    </div>
  </div>
);

type Props = {
  children: ReactNode;
  day: string;
  /** The day before's sheet, while it's being torn off */
  torn?: Sheet | null;
};

export const Pad = ({ children, day, torn }: Props) => (
  <div className={`desk ${getSheetClass(day)}`}>
    <div className="pad">
      <div aria-hidden className="pad__stub">
        <div className="pad__wires" />
      </div>
      <main className="page">
        <PageDate day={day} />
        {children}
      </main>
      {torn && <TornSheet {...torn} />}
    </div>
  </div>
);
