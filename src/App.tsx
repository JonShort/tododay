import { useEffect, useState } from "react";

import { Form } from "./Form";
import { getDay } from "./hooks/useNewDay";
import { loadTodos } from "./loadTodos";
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
      return <div className="container">...Setting up tododay</div>;
    case "ERROR":
      return (
        <div className="container">
          Error loading tododay: {loadState.error.message}
        </div>
      );
    case "DONE":
      return <Form initialDay={loadState.day} initialTodos={loadState.data} />;
  }
}

export default App;
