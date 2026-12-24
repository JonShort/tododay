# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

tododay is a Tauri 2 desktop app: a React/TypeScript frontend (`src/`) driving a Rust backend
(`src-tauri/`) that persists todos in a local SQLite database via SQLx.

Jon wants it to stay lightweight and local-only: no accounts, no network, and a good reason for each new
dependency. The repo is public, so make up the todos in tests and pictures; never copy real ones.

## Commands

Run all commands from the repo root unless noted.

```bash
npm run dev       # vite dev server only (frontend, no Tauri window)
cargo tauri dev    # full app with hot reload (requires Rust + tauri-cli, see below)
npm run build      # tsc typecheck + vite build
cargo tauri build   # package the full desktop app
npm run lint       # oxlint
npm test           # UI tests (Playwright, WebKit) against a fake backend
npm run icons      # remake every icon file and the README banner from the drawings in assets/
npm run screenshots # retake the README's pictures, with made-up todos, after changing the look
cd src-tauri && cargo test  # database tests, each against its own temporary file
```

UI tests live in `tests/`. `tests/fakeBackend.ts` stands in for the Rust commands, so a new or changed
command needs a case there too. Rules about days and todos belong in the Rust tests in `sql.rs`: pass
the date in, as the commands do. CI (`.github/workflows/test-on-pr.yml`) runs both suites, the
linters and the app builds on pull requests.

CI is where someone else's code is most likely to get in, so in workflows use only GitHub's own actions
(`actions/*`), pinned to a full commit with the version in a comment. For anything else, run a tool that's
in a lockfile or already on GitHub's runners. Keep `permissions` read-only, give pull requests no secrets,
and never use `pull_request_target`. Dependabot proposes new versions of the actions monthly.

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

### Changing the version

Keep it the same in `package.json` (`npm version X --no-git-tag-version` does the lockfile too),
`src-tauri/tauri.conf.json` (the one the app shows), `src-tauri/Cargo.toml` with its lockfile, and
`project.yml` and `tododay_iOS/Info.plist` in `src-tauri/gen/apple`.

### The user's real todos

Development and debug builds use `tododay-dev.db`, so `cargo tauri dev` is safe (`DB_FILE_NAME` in
`sql.rs`). A release build uses `tododay.db`, the same real database as the copy in `/Applications`, even
when it's run from `target/release`. Both files are in the folder for `com.tododay.dev` in
`~/Library/Application Support`. To start again with an empty development database, delete
`tododay-dev.db`.

- To run a release build without touching the real todos, start its binary with `HOME` set to a folder
  that has an empty `Library/Application Support` in it. Without that, it quits at startup.
- Before replacing the installed app with one that has a new migration, copy `tododay.db`. An app refuses a
  database with a migration it doesn't know (`VersionMissing`), and `lib.rs` unwraps that, so an older
  version can't open it again.
- Never change the identifier: it names the folder the data is in, so the app would start out empty.
- Building doesn't update the copy in `/Applications`. Ask before replacing it.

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
   the reducer's `raiseUndoEvent`) and dispatches `UNREMOVE` on Cmd/Ctrl+Z. The hint, with its Undo button, shows for 6s, but Cmd/Ctrl+Z keeps working after that, until the day changes.
   Rows actually flagged `is_removed` are hard-deleted when the next day starts
   (`DB::ensure_day_started`), not immediately.

Commands return `Result<_, DbError>`, which rejects the `invoke` promise with a message. Don't turn
an error into an empty value: the frontend would show an empty list and save over the real order. A
failed write isn't retried; `Syncer` says so for the rest of the session.

Saves are sent without waiting for each other, and can overtake one another if sent within about a
millisecond: ticking a todo straight after adding it was lost in 57 tries of 60, without an error, because
an `UPDATE` that matches no rows succeeds. No one clicks that fast, but code can. Anything that changes
several todos at once (an import, say) needs one command with one transaction.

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

### The look: a wire-bound pad

The window is a notepad: one sheet per day, torn off when the day changes. Jon chose this over plainer
versions for its whimsy, so keep new parts in the same spirit (ink, paper, handwriting), and don't use
the old icon's orange (#FF9100). Mint and yellow sheets alternate by day.

- `style.css` has the colours, light and dark, and `--line`, the gap between ruled lines. Everything on
  the page has to be a multiple of `--line` tall, or the writing comes off the lines.
- `Pen.tsx` draws the boxes, ticks and the strokes that rule a todo out. There is one stroke per line of
  text, so it measures the text, again when its width changes and when the font has loaded.
- Drawing is done with CSS transitions, not animations, because React moves DOM nodes when reordering,
  and that would restart an animation. Only ticking may draw.
- The font is Kalam (SIL Open Font License), bundled from `@fontsource/kalam`, Latin only.
- The icon is the same pad: `assets/icon.svg`, with `icon-small.svg` for 32px and under, except on
  macOS. Don't edit the files in `src-tauri/icons`: change the drawings and run `npm run icons`. macOS 26
  puts an icon on a grey plate if it isn't a rounded square, or has its own 16 or 32px pictures, so the
  pad fills the square and `icon.icns` leaves those out. See how macOS really draws it with
  `scripts/mac-icon.swift`. (`assets/*.afdesign` are the
  originals of the old orange icon and banner.)
- WebKit doesn't send `loadingdone` for fonts (use `document.fonts.ready`), and sometimes draws blurred
  inset shadows wrongly (use gradients).
- Only one vite dev server can run per project: use `vite preview` for a second.

### Frontend structure

- `App.tsx` — initial load/merge of todos + ordering, then hands off to `Form`.
- `Pad.tsx` — the pad around everything: wires, the date, the page, and the sheet being torn off.
- `Pen.tsx` — hand-drawn boxes and text that gets ruled out.
- `Form.tsx` — owns the reducer, renders the input + todo list, wires up drag-and-drop reordering.
- `Syncer.tsx` — fire-and-forget persistence of ordering; also renders "Saved" and
  save/load errors.
- `UndoHandler.tsx` / `hooks/useUndo.ts` — soft-delete Undo button + Cmd/Ctrl+Z handling.
- `hooks/useTornSheet.ts` — keeps yesterday's sheet for as long as it takes to tear it off.
- `hooks/useKeyboardNavigation.ts` — Up/Down to move focus between todos, Alt+Up/Down to reorder
  (with wraparound at list ends).
- `types.ts` — the `Action` union is the single place that defines what state transitions exist;
  extending behavior almost always starts with a new variant here, mirrored by a case in
  `appStateReducer` and, if it should persist, a case in `mirrorInDb` plus a matching Rust command.
