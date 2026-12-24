import { useUndo } from "./hooks/useUndo";
import type { OptimisticDispatch, UNREMOVE } from "./types";

type Props = {
  dispatch: OptimisticDispatch<UNREMOVE>;
};

export const UndoHandler = ({ dispatch }: Props) => {
  const { showUndoUI, undo } = useUndo(dispatch);

  if (!showUndoUI) {
    return null;
  }

  return (
    <span className="undo-message">
      Todo deleted
      <button className="undo-button" onClick={undo} title="Cmd or Ctrl + Z">
        Undo
      </button>
    </span>
  );
};
