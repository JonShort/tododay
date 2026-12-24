import { useCallback, useEffect, useMemo, useRef } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { nanoid } from "nanoid";

import { useKeyboardNavigation } from "./hooks/useKeyboardNavigation";
import { Pad } from "./Pad";
import { PenBox, PenText } from "./Pen";
import { Syncer } from "./Syncer";
import { UndoHandler } from "./UndoHandler";
import { useNewDay } from "./hooks/useNewDay";
import { useOptimisticReducer } from "./hooks/useOptimisticReducer";
import { useTornSheet } from "./hooks/useTornSheet";
import "./Form.css";

import type { AppState, StateItem } from "./types";
const appWindow = getCurrentWebviewWindow();

/** What the page says when there's nothing left to do */
const Note = ({ todos }: { todos: [string, StateItem][] }) => {
  const doneRef = useRef<HTMLParagraphElement>(null);
  const isAllDone =
    todos.length > 0 && todos.every(([, { isComplete }]) => isComplete);

  // It's below the todos, so in a long list it would be out of sight
  useEffect(() => {
    if (isAllDone) {
      doneRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [isAllDone]);

  if (todos.length === 0) {
    return (
      <p className="note note--below">
        Nothing for today yet.
        <br />
        <span className="note--hint">Type a todo above and press Return.</span>
      </p>
    );
  }

  if (isAllDone) {
    return (
      <p className="note note--below" ref={doneRef}>
        That's everything for today!
        <br />
        <span className="note--hint">Tomorrow starts with a fresh page.</span>
      </p>
    );
  }

  return null;
};

type Props = {
  initialDay: string;
  initialTodos: AppState;
};

export const Form = ({ initialDay, initialTodos = {} }: Props) => {
  const [state, dispatch] = useOptimisticReducer(initialTodos);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useKeyboardNavigation(dispatch);
  const day = useNewDay(initialDay, dispatch);

  useEffect(() => {
    const unlisten = appWindow.onFocusChanged(({ payload: focused }) => {
      if (focused) {
        inputRef.current?.focus();
      }
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const handleSubmit = useCallback(
    (ev: React.FormEvent<HTMLFormElement>) => {
      ev.preventDefault();

      const data = new FormData(ev.currentTarget);
      const content = data.get("todo");

      if (typeof content !== "string" || !content.trim()) {
        return;
      }

      dispatch({
        content: content.trim(),
        id: nanoid(),
        type: "ADD",
      });
      formRef.current?.reset();
    },
    [dispatch]
  );

  const handleCheck = useCallback(
    (id: string, isComplete: boolean) => {
      const type = isComplete ? "UNCOMPLETE" : "COMPLETE";
      dispatch({
        type,
        id,
      });
    },
    [dispatch]
  );

  const handleRemove = useCallback(
    (id: string) => {
      dispatch({
        type: "REMOVE",
        id,
      });
    },
    [dispatch]
  );

  // Keyboard navigation and reordering count positions in this list
  const shownTodos = useMemo(
    () => Object.entries(state).filter(([, { isRemoved }]) => !isRemoved),
    [state]
  );
  const sheet = useMemo(() => ({ day, todos: shownTodos }), [day, shownTodos]);
  const torn = useTornSheet(sheet);

  return (
    <Pad day={day} torn={torn}>
      <form
        className="add"
        method="POST"
        onSubmit={handleSubmit}
        ref={formRef}
      >
        <label className="add__label">
          <svg aria-hidden className="add__plus" viewBox="0 0 24 24">
            <path d="M12 5v14M5 12h14" />
          </svg>
          <input
            aria-label="Add a todo"
            autoComplete="off"
            className="add__input"
            name="todo"
            placeholder="Add a todo"
            ref={inputRef}
          />
          <button className="add__button" type="submit">
            Add
          </button>
        </label>
      </form>

      <div className="page__lines">
        {shownTodos.map(([todoId, { content, isComplete }], idx) => {
          return (
            <label
              className="todo line"
              draggable
              onDragOver={(ev) => ev.preventDefault()}
              onDragStart={(ev) => {
                ev.dataTransfer.setData("id", todoId);
                ev.dataTransfer.effectAllowed = "move";
              }}
              onDrop={(ev) => {
                ev.preventDefault();
                const dropId = ev.dataTransfer.getData("id");

                if (!dropId) {
                  return;
                }

                dispatch({
                  destinationIndex: idx,
                  id: dropId,
                  type: "MOVE",
                });
              }}
              key={todoId}
            >
              <input
                checked={isComplete}
                className="todo__checkbox"
                id={todoId}
                data-n={idx}
                onChange={() => handleCheck(todoId, isComplete)}
                type="checkbox"
              />
              <PenBox id={todoId} isTicked={isComplete} />
              <PenText
                className="todo__content"
                id={todoId}
                isRuledOut={isComplete}
              >
                {content}
              </PenText>
              <button
                aria-label={`Delete ${content}`}
                className="button__del"
                onClick={() => handleRemove(todoId)}
              >
                <svg aria-hidden viewBox="0 0 16 16">
                  <path d="M3 3l10 10M13 3L3 13" />
                </svg>
              </button>
            </label>
          );
        })}

        <Note todos={shownTodos} />
      </div>

      <div className="footer">
        <Syncer appState={state} />
        {/* Deleted todos are gone for good on a new day, so start again */}
        <UndoHandler dispatch={dispatch} key={day} />
      </div>
    </Pad>
  );
};
