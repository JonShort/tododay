# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

tododay is a Tauri 2 desktop app: a React/TypeScript frontend (`src/`) driving a Rust backend
(`src-tauri/`) that persists todos in a local SQLite database via SQLx.

## Commands

Run all commands from the repo root unless noted.

```bash
npm run dev       # vite dev server only (frontend, no Tauri window)
cargo tauri dev    # full app with hot reload (requires Rust + tauri-cli, see below)
npm run build      # tsc typecheck + vite build
cargo tauri build   # package the full desktop app
npm run lint       # oxlint
npm test           # UI tests (Playwright, WebKit) against a fake backend
cd src-tauri && cargo test  # database tests, each against its own temporary file
```

UI tests live in `tests/`. `tests/fakeBackend.ts` stands in for the Rust commands, so a new or changed
command needs a case there too. Rules about days and todos belong in the Rust tests in `sql.rs`: pass
the date in, as the commands do. CI (`.github/workflows/test-on-pr.yml`) runs both suites, the
linters and the app builds on pull requests.

One-time setup for Rust/Tauri work:

```bash
cargo install tauri-cli
```

### Editing SQL queries (`src-tauri/src/sql.rs`)

Queries use `sqlx::query!`, which is checked at compile time against cached query data in
`src-tauri/.sqlx`. After changing a query or a migration, regenerate it or the build will fail in
CI. Use a scratch database made from the migrations, never the user's own:

```bash
cd src-tauri
export DATABASE_URL=sqlite:///tmp/tododay-prepare.db
cargo sqlx database reset -y && cargo sqlx prepare
```

New schema changes go in `src-tauri/migrations/` as timestamped `.sql` files; SQLx runs them
automatically on app startup (`DB::run_migrations`).

To run the real app without touching the user's todos, give it another identifier, e.g.
`cargo tauri dev --config '{"identifier":"com.tododay.scratch"}'`.

## Architecture

### Data flow: optimistic local state, Rust as source of truth

The frontend keeps its own copy of today's todos in a React reducer and treats the SQLite DB as
a mirror to update, not the primary read path for interactions:

1. On mount, `App.tsx` calls `loadTodos` (`src/loadTodos.ts`), which invokes `get_todos` and
   `get_ordering`, merges them (todos not present in the saved ordering are appended), and hands the
   result to `Form` as `initialTodos`. If either fails, the error is shown and `Form` is not rendered,
   so nothing gets saved over the data that couldn't be read.
2. `useOptimisticReducer` (`src/hooks/useOptimisticReducer.ts`) wraps a plain `useReducer` with an
   "intercepting" dispatch: every dispatched `Action` (see `src/types.ts`) first updates local
   state synchronously via `appStateReducer`, then persists it in the background with
   `save("add_todo" | ...)`. The UI never awaits the Rust round-trip. All writes go through `save`
   (`src/saves.ts`), which tracks whether they worked.
3. Reordering (drag-and-drop or Alt+Arrow keys) only ever changes local state via a `MOVE` action;
   the current order is persisted separately by `Syncer.tsx`, which saves `set_ordering` on every
   state change. Positions (`destinationIndex`, `data-n`) count the todos shown, not removed ones.
4. Deletes are soft: `REMOVE`/`UNREMOVE` just flip an `isRemoved` flag (both locally and in the
   `todos.is_removed` column). `useUndo` listens for a `TODO_REMOVED` DOM `CustomEvent` (raised by
   the reducer's `raiseUndoEvent`) and dispatches `UNREMOVE` on Cmd/Ctrl+Z. The hint shows for 2s, but undo keeps working after that.
   Rows actually flagged `is_removed` are hard-deleted when the next day starts
   (`DB::ensure_day_started`), not immediately.

Commands return `Result<_, DbError>`, which rejects the `invoke` promise with a message. Don't turn
an error into an empty value: the frontend would show an empty list and save over the real order. A
failed write isn't retried; `Syncer` says so for the rest of the session.

### Day rollover (`src-tauri/src/sql.rs::ensure_day_started`)

The app can stay open for days, so nothing caches today's date. `get_todos` and `add_todo` are given
the date and call this first, inside a transaction:

- If a `dates` row for today's ISO date already exists, this is a no-op (day already initialized).
- Otherwise: insert today into `dates`, bump `modify_date` to today for every incomplete todo
  (carrying yesterday's unfinished todos forward into today's list), and hard-delete any todo
  rows still flagged `is_removed`.

`get_todos` returns every unfinished todo, plus those completed whose `modify_date` is today's ISO
date, which is what makes "today's list" mean anything — completed-and-carried-over vs. genuinely new todos are not
distinguished beyond that date column. Completed todos are never deleted; they stay under the day
they were completed.

In the frontend, `hooks/useNewDay.ts` notices the date change (every 30s, and when the window gets
focus) and replaces the list with a `LOAD` action. It holds off if a save has failed, because loading
would throw that change away.

### Rust/Tauri command surface

`src-tauri/src/lib.rs` defines the full IPC surface as `#[tauri::command]` async functions
(`get_todos`, `get_ordering`, `add_todo`, `complete_todo`, `uncomplete_todo`, `remove_todo`,
`unremove_todo`, `set_ordering`), registered in `tauri::generate_handler!`. All of them delegate to
`sql::DB`, which owns the single `sqlx::Pool<Sqlite>` (stored as Tauri managed state). `get_todos`/`get_ordering` return pre-serialized JSON strings (not typed
objects) that the frontend parses directly into `AppState/string[]` — keep the Rust `GetTodo`
struct's field names (`content`, `isComplete`) in sync with `src/types.ts::StateItem` if you touch
either side.

### Frontend structure

- `App.tsx` — initial load/merge of todos + ordering, then hands off to `Form`.
- `Form.tsx` — owns the reducer, renders the input + todo list, wires up drag-and-drop reordering.
- `Syncer.tsx` — fire-and-forget persistence of ordering; also renders the "last synced" indicator and
  save/load errors.
- `UndoHandler.tsx` / `hooks/useUndo.ts` — soft-delete undo banner + Cmd/Ctrl+Z handling.
- `hooks/useKeyboardNavigation.ts` — Up/Down to move focus between todos, Alt+Up/Down to reorder
  (with wraparound at list ends).
- `types.ts` — the `Action` union is the single place that defines what state transitions exist;
  extending behavior almost always starts with a new variant here, mirrored by a case in
  `appStateReducer` and, if it should persist, a case in `mirrorInDb` plus a matching Rust command.
