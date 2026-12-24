import { useCallback, useMemo, useReducer } from "react";

import { save } from "../saves";
import type { Action, AppState, OptimisticDispatch } from "../types";

export const appStateReducer = (state: AppState, action: Action) => {
  switch (action.type) {
    case "ADD": {
      return {
        ...state,
        [action.id]: {
          addedAt: Date.now(),
          isComplete: false,
          content: action.content,
        },
      };
    }

    case "COMPLETE": {
      return {
        ...state,
        [action.id]: {
          ...state[action.id],
          isComplete: true,
        },
      };
    }

    case "UNCOMPLETE": {
      return {
        ...state,
        [action.id]: {
          ...state[action.id],
          isComplete: false,
        },
      };
    }

    case "MOVE": {
      const { [action.id]: todoToMove, ...otherState } = state;

      // e.g. a new day was loaded while the todo was being dragged
      if (!todoToMove) {
        return state;
      }

      const listOfTodos = Object.entries(otherState);
      const shownTodos = listOfTodos.filter(([, todo]) => !todo.isRemoved);
      const nextTodo = shownTodos[action.destinationIndex];
      const index = nextTodo ? listOfTodos.indexOf(nextTodo) : listOfTodos.length;
      listOfTodos.splice(index, 0, [action.id, todoToMove]);

      const reorderedTodos: AppState = {};
      for (const [id, value] of listOfTodos) {
        reorderedTodos[id] = value;
      }

      return reorderedTodos;
    }

    case "REMOVE": {
      const newState = { ...state };

      if (action.id in newState) {
        newState[action.id] = {
          ...newState[action.id],
          isRemoved: true,
        };
      }

      return newState;
    }

    case "UNREMOVE": {
      const newState = { ...state };

      if (action.id in newState) {
        newState[action.id] = {
          ...newState[action.id],
          isRemoved: false,
        };
      }

      return newState;
    }

    case "LOAD": {
      return action.todos;
    }

    default: {
      return { ...state };
    }
  }
};

const mirrorInDb = (action: Action) => {
  switch (action.type) {
    case "ADD": {
      save("add_todo", { id: action.id, content: action.content });
      break;
    }

    case "COMPLETE": {
      save("complete_todo", { id: action.id });
      break;
    }

    case "UNCOMPLETE": {
      save("uncomplete_todo", { id: action.id });
      break;
    }

    case "REMOVE": {
      save("remove_todo", { id: action.id });
      break;
    }

    case "UNREMOVE": {
      save("unremove_todo", { id: action.id });
      break;
    }

    default: {
      break;
    }
  }
};

const raiseUndoEvent = (action: Action) => {
  if (action.type !== "REMOVE" || typeof CustomEvent !== "function") {
    return;
  }

  const undoEvent = new CustomEvent("TODO_REMOVED", { detail: action.id });
  document.dispatchEvent(undoEvent);
};

const useIntercept = (originalDispatch: React.Dispatch<Action>) => {
  const dispatch: OptimisticDispatch<Action> = useCallback(
    (action: Action) => {
      originalDispatch(action);
      mirrorInDb(action);
      raiseUndoEvent(action);
    },
    [originalDispatch]
  );

  return dispatch;
};

export const useOptimisticReducer = (initialTodos = {}) => {
  const [state, reactDispatch] = useReducer(appStateReducer, initialTodos);
  const dispatch = useIntercept(reactDispatch);

  const ret: [AppState, OptimisticDispatch<Action>] = useMemo(
    () => [state, dispatch],
    [state, dispatch]
  );

  return ret;
};
