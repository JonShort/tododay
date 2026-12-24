# tododay

<img src="assets/banner.png" alt="tododay" />

## What is tododay?

tododay is designed with the following principles in mind:

- Checking off a todo is satisfying
- Completing a list of todos is satisfying
- Starting each day with a clear plan is productive

<img src="assets/usage-diagram.svg" alt="usage" />

## Version 2

Your list is now a wire-bound pad. Finished todos are ruled out by hand, each day gets a fresh sheet, and it follows your computer's light or dark mode.

<p>
  <img src="assets/screenshot-ticking.jpg" width="32%" alt="A todo list on a mint notepad for Thursday 11 June. Two todos are ticked and ruled out in ink, and a third is being ruled out." />
  <img src="assets/screenshot-new-day.jpg" width="32%" alt="Thursday's sheet being torn off the pad, with Friday's yellow sheet underneath. The unfinished todo is carried over." />
  <img src="assets/screenshot-dark.jpg" width="32%" alt="The same notepad in dark mode, with white ink on dark paper." />
</p>

- **Tick a todo** and the pen rules it out, line by line
- **A new day** tears off the old sheet. Unfinished todos move to the new one, and finished ones go
- **Drag todos** to reorder them, or use <kbd>Alt</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd>
- **Removed something by mistake?** <kbd>Cmd</kbd> / <kbd>Ctrl</kbd> + <kbd>Z</kbd> brings it back
- **Everything stays on your computer**, in a SQLite database. There are no accounts, and it doesn't use the network

## Installation

At the moment this project is compile-from-source only :raised_hands:

For installation instructions, see the "Development" section below

## Architecture

Documentation around the architecture of this application can be found in the [architecture directory](./architecture/)

## Development

You need:

- [Node.js](https://nodejs.org/) (LTS)
- [Rust](https://www.rust-lang.org/tools/install)
- Tauri's [system dependencies](https://v2.tauri.app/start/prerequisites/) for your platform
- The [Tauri CLI](https://crates.io/crates/tauri-cli): `cargo install tauri-cli`

Install the frontend dependencies before anything else:

```bash
npm install
```

To run the development server (includes hot reloading on file changes):

```bash
cargo tauri dev
```

This has its own database, `tododay-dev.db`, so it doesn't show or change the todos in an installed tododay.

To package the application:

```bash
cargo tauri build
```

The result is in `src-tauri/target/release/bundle`. On macOS this can end with "Failed to run bundle_dmg". That is only the `.dmg` installer, and the app itself is still in `bundle/macos`. To build just the app, use `cargo tauri build --bundles app`.

### Tests

```bash
npm run lint
npm test                   # the UI in WebKit, against a fake backend
cd src-tauri && cargo test # the database rules, against temporary databases
```

The UI tests need Playwright's WebKit, once: `npx playwright install webkit`

`cargo test` needs the built frontend to exist, so run `npm run build` first in a new checkout.

### Changing SQL queries

This project uses [SQLx](https://crates.io/crates/sqlx), which checks queries against the database when compiling. So that a database isn't needed to build the app, what it learnt about each query is saved in [`src-tauri/.sqlx`](./src-tauri/.sqlx/). After changing a query or adding a migration, update those files and commit them.

Install the [SQLx CLI](https://crates.io/crates/sqlx-cli), once:

```bash
cargo install sqlx-cli --no-default-features --features sqlite
```

Then, from `src-tauri`, make an empty database from the migrations and check the queries against it:

```bash
export DATABASE_URL=sqlite:///tmp/tododay-prepare.db
cargo sqlx database reset -y
cargo sqlx prepare
```
