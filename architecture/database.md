# SQLite database

This project uses a [SQLite](https://sqlite.org/index.html) database to store todos and user-defined ordering. SQLite is a good fit for this application because:

- Local, and can easily be created on first run if it doesn't exist
- Supports migrations for future changes without user-intervention
- Relational, simplifying some logic around dates

The database is `tododay.db`, in the app's data folder (`~/Library/Application Support/com.tododay.dev` on macOS). Development builds use `tododay-dev.db` in the same folder instead.

## Schema

There are three tables:

- todos
- dates
- ordering

Todos the user finishes are never deleted. They stop being shown the day after, and stay in `todos` with the day they were finished as their `modify_date`. Todos the user removes are only marked (`is_removed`) so that it can be undone, and are deleted when the next day starts.

The `dates` table has a row for each day the app was used. Adding the row for today is what starts a new day: unfinished todos get today as their `modify_date`, and removed ones are deleted. See `ensure_day_started` in [sql.rs](../src-tauri/src/sql.rs).

This is enough to list what was finished on any past day, but `modify_date` has two meanings: the day a finished todo was finished, or the latest day an unfinished one was carried over to. So the days in between aren't recorded, only the first (`create_date`) and the last. Ticking a todo doesn't set `modify_date`, because it already has the current day's date.

The `ordering` table is special as it's designed to just hold one entry - so the order_id of `1` (integer) is static, and should not change.

![schema](./schema.png)
