export type ADD = {
  content: string;
  id: string;
  type: "ADD";
};

export type COMPLETE = {
  id: string;
  type: "COMPLETE";
};

export type UNCOMPLETE = {
  id: string;
  type: "UNCOMPLETE";
};

export type REMOVE = {
  id: string;
  type: "REMOVE";
};

export type UNREMOVE = {
  id: string;
  type: "UNREMOVE";
};

export type MOVE = {
  /** Position in the list as shown, so not counting removed todos */
  destinationIndex: number;
  id: string;
  type: "MOVE";
};

/** Replaces the whole list with what's in the database */
export type LOAD = {
  todos: AppState;
  type: "LOAD";
};

export type Action =
  | ADD
  | COMPLETE
  | UNCOMPLETE
  | REMOVE
  | UNREMOVE
  | MOVE
  | LOAD;

export type StateItem = {
  addedAt: number;
  content: string;
  isComplete: boolean;
  isRemoved?: boolean;
};

export type AppState = {
  [key: string]: StateItem;
};

export type FormValues = {
  todo: string;
};

export type OptimisticDispatch<A> = (value: A) => void;
