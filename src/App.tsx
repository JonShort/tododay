import { useEffect, useState } from "react";

import { Form } from "./Form";
import { getDay } from "./hooks/useNewDay";
import { loadTodos } from "./loadTodos";
import { Pad } from "./Pad";
import { AppState } from "./types";

type LoadState =
  | { status: "FETCHING" }
  | { status: "DONE"; data: AppState; day: string }
  | { status: "ERROR"; error: Error };

function App() {
  const [loadState, setLoadState] = useState<LoadState>({ status: "FETCHING" });

  useEffect(() => {
    const day = getDay();

    loadTodos()
      .then((data) => {
        setLoadState({ status: "DONE", data, day });
      })
      .catch((err: unknown) => {
        const error = err instanceof Error ? err : new Error(String(err));
        setLoadState({ status: "ERROR", error });
      });
  }, []);

  switch (loadState.status) {
    case "FETCHING":
      return (
        <Pad day={getDay()}>
          <div className="page__lines">
            <p className="note note--loading">Setting up tododay...</p>
          </div>
        </Pad>
      );
    case "ERROR":
      return (
        <Pad day={getDay()}>
          <div className="page__lines">
            <p className="note">
              Error loading tododay: {loadState.error.message}
            </p>
          </div>
        </Pad>
      );
    case "DONE":
      return <Form initialDay={loadState.day} initialTodos={loadState.data} />;
  }
}

export default App;
