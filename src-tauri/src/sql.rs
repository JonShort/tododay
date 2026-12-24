use chrono::NaiveDate;
use sqlx::{Pool, Sqlite};
use std::collections::HashMap;
use std::path::Path;
use std::{error, fmt, fs};
use tauri::{App, Manager};

use chrono::Datelike;

/// Development builds have a database of their own, so that they can't harm the
/// real todos. A new migration would stop the installed app from opening them
const DB_FILE_NAME: &str = if cfg!(debug_assertions) || tauri::is_dev() {
    "tododay-dev.db"
} else {
    "tododay.db"
};

#[derive(Debug)]
pub struct DB {
    connection_pool: Pool<Sqlite>,
}

impl DB {
    pub async fn new(app: &App) -> Result<Self, DbError> {
        let data_dir = app.path().data_dir()?;
        let app_data_dir = app.path().app_data_dir()?;

        // In some cases (e.g. iOS) the $APPDATA directory doesn't exist
        if !data_dir.exists() {
            fs::create_dir(&data_dir)?;
        }

        // Tauri doesn't create the $APPDATA/[app] directory for applications
        // automatically, so here we create it if it doesn't already exist
        if !app_data_dir.exists() {
            fs::create_dir(&app_data_dir)?;
        }

        Ok(Self::open(&app_data_dir.join(DB_FILE_NAME)))
    }

    fn open(sqlite_db_path: &Path) -> Self {
        let connect_options = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(sqlite_db_path)
            .create_if_missing(true);

        let connection_pool = sqlx::sqlite::SqlitePoolOptions::new()
            .acquire_timeout(std::time::Duration::from_secs(2))
            .connect_lazy_with(connect_options);

        Self { connection_pool }
    }

    pub async fn run_migrations(&self) -> Result<(), DbError> {
        sqlx::migrate!("./migrations")
            .run(&self.connection_pool)
            .await?;

        Ok(())
    }

    /// Starts `today` if it hasn't been started yet: unfinished todos are carried
    /// over, and removed ones are deleted.
    ///
    /// The app can stay open for days, so this runs before anything that depends
    /// on the day rather than once at startup. Calls can overlap: only the one
    /// that inserts the date does the work.
    async fn ensure_day_started(&self, today: NaiveDate) -> Result<(), DbError> {
        let mut tx = self.connection_pool.begin().await?;
        let iso = today.to_string();
        let day = today.day();
        let month = today.month();
        let year = today.year();

        let inserted = sqlx::query!(
            "
            INSERT INTO dates (iso_date, day, month, year)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (iso_date) DO NOTHING
            ",
            iso,
            day,
            month,
            year
        )
        .execute(&mut *tx)
        .await?;

        if inserted.rows_affected() == 0 {
            return Ok(());
        }

        sqlx::query!(
            "
            UPDATE todos SET modify_date = $1 WHERE is_complete = 0
            ",
            iso
        )
        .execute(&mut *tx)
        .await?;

        sqlx::query!(
            "
            DELETE FROM todos WHERE is_removed = 1
            ",
        )
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;

        Ok(())
    }

    pub async fn add_todo(&self, today: NaiveDate, id: &str, content: &str) -> Result<(), DbError> {
        self.ensure_day_started(today).await?;

        let iso = today.to_string();
        sqlx::query!(
            "
            INSERT INTO todos (todo_id, is_complete, content, modify_date, create_date, is_removed)
            VALUES ($1, $2, $3, $4, $5, $6)
            ",
            id,
            0,
            content,
            iso,
            iso,
            0
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    pub async fn complete_todo(&self, id: &str) -> Result<(), DbError> {
        sqlx::query!(
            "
            UPDATE todos SET is_complete = 1 WHERE todo_id = $1
            ",
            id
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    pub async fn uncomplete_todo(&self, id: &str) -> Result<(), DbError> {
        sqlx::query!(
            "
            UPDATE todos SET is_complete = 0 WHERE todo_id = $1
            ",
            id
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    pub async fn remove_todo(&self, id: &str) -> Result<(), DbError> {
        sqlx::query!(
            "
            UPDATE todos SET is_removed = 1 WHERE todo_id = $1
            ",
            id
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    pub async fn unremove_todo(&self, id: &str) -> Result<(), DbError> {
        sqlx::query!(
            "
            UPDATE todos SET is_removed = 0 WHERE todo_id = $1
            ",
            id
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    pub async fn get_ordering(&self) -> Result<String, DbError> {
        let ordering = sqlx::query!(
            "SELECT current FROM ordering WHERE order_id = $1 LIMIT 1",
            1
        )
        .fetch_one(&self.connection_pool)
        .await?;

        Ok(ordering.current)
    }

    pub async fn set_ordering(&self, order: &str) -> Result<(), DbError> {
        sqlx::query!(
            "
            UPDATE ordering SET current = $1 WHERE order_id = 1
            ",
            order
        )
        .execute(&self.connection_pool)
        .await?;

        Ok(())
    }

    /// Everything unfinished, and what was finished today.
    ///
    /// Unfinished todos normally have today's date already, but not if the date
    /// has gone back, or if they were unticked after their day ended.
    pub async fn get_todos(&self, today: NaiveDate) -> Result<String, DbError> {
        self.ensure_day_started(today).await?;

        let iso = today.to_string();
        let todays_todos = sqlx::query!(
            "
            SELECT todo_id,content,is_complete FROM todos
            WHERE is_removed = 0 AND (is_complete = 0 OR modify_date = $1)
            ",
            iso
        )
        .fetch_all(&self.connection_pool)
        .await?;

        let mut hashmap: HashMap<String, GetTodo> = HashMap::new();

        for db_todo in todays_todos {
            hashmap.insert(
                db_todo.todo_id,
                GetTodo {
                    content: db_todo.content,
                    isComplete: db_todo.is_complete != 0,
                },
            );
        }

        Ok(serde_json::to_string(&hashmap)?)
    }
}

#[allow(non_snake_case)]
#[derive(serde::Serialize, Clone, Debug, Eq, PartialEq)]
pub struct GetTodo {
    content: String,
    isComplete: bool,
}

/// Reaches the frontend as its message, by rejecting the `invoke` promise
#[derive(Clone, Debug, Eq, PartialEq, serde::Serialize)]
pub struct DbError(String);

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "error communicating with the SQL database: {}", self.0)
    }
}

impl error::Error for DbError {}

macro_rules! db_error_from {
    ($($source:ty),+ $(,)?) => {
        $(impl From<$source> for DbError {
            fn from(err: $source) -> Self {
                DbError(err.to_string())
            }
        })+
    };
}

db_error_from!(
    serde_json::Error,
    sqlx::Error,
    sqlx::migrate::MigrateError,
    std::io::Error,
    tauri::Error,
);

#[cfg(test)]
pub mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::future::Future;
    use std::sync::atomic::{AtomicU32, Ordering};

    pub fn date(iso: &str) -> NaiveDate {
        iso.parse().unwrap()
    }

    /// Runs `test` against a new, migrated database file of its own
    pub fn with_db<F: Future<Output = ()>>(test: impl FnOnce(DB) -> F) {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "tododay-test-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();

        tauri::async_runtime::block_on(async {
            let db = DB::open(&dir.join("tododay.db"));
            db.run_migrations().await.unwrap();
            let pool = db.connection_pool.clone();
            test(db).await;
            pool.close().await;
        });

        fs::remove_dir_all(&dir).unwrap();
    }

    pub async fn break_tables(db: &DB) {
        for sql in ["DROP TABLE todos", "DROP TABLE ordering"] {
            sqlx::query(sql).execute(&db.connection_pool).await.unwrap();
        }
    }

    async fn todos(db: &DB, today: NaiveDate) -> Value {
        serde_json::from_str(&db.get_todos(today).await.unwrap()).unwrap()
    }

    #[test]
    fn a_day_keeps_its_completed_todos_but_not_its_removed_ones() {
        with_db(|db| async move {
            let day = date("2026-01-31");
            for id in ["open", "done", "gone"] {
                db.add_todo(day, id, id).await.unwrap();
            }
            db.complete_todo("done").await.unwrap();
            db.remove_todo("gone").await.unwrap();

            let expected = json!({
                "open": { "content": "open", "isComplete": false },
                "done": { "content": "done", "isComplete": true },
            });
            assert_eq!(todos(&db, day).await, expected);

            db.unremove_todo("gone").await.unwrap();
            assert_eq!(todos(&db, day).await.as_object().unwrap().len(), 3);
        });
    }

    #[test]
    fn a_new_day_starts_without_reopening_the_database() {
        with_db(|db| async move {
            let (first, second) = (date("2026-01-31"), date("2026-02-01"));
            for id in ["open", "done", "gone"] {
                db.add_todo(first, id, id).await.unwrap();
            }
            db.complete_todo("done").await.unwrap();
            db.remove_todo("gone").await.unwrap();

            let expected = json!({ "open": { "content": "open", "isComplete": false } });
            assert_eq!(todos(&db, second).await, expected);

            // Finished todos stay in the database under the day they were
            // finished; removed ones do not
            let rows: Vec<(String, String)> =
                sqlx::query_as("SELECT todo_id, modify_date FROM todos ORDER BY todo_id")
                    .fetch_all(&db.connection_pool)
                    .await
                    .unwrap();
            let row = |id: &str, day: &str| (id.to_string(), day.to_string());
            assert_eq!(rows, [row("done", "2026-01-31"), row("open", "2026-02-01")]);
        });
    }

    #[test]
    fn adding_a_todo_can_be_what_starts_the_day() {
        with_db(|db| async move {
            let (first, second) = (date("2026-01-31"), date("2026-02-01"));
            db.add_todo(first, "old", "old").await.unwrap();
            db.add_todo(second, "new", "new").await.unwrap();

            let list = todos(&db, second).await;
            assert!(list.get("old").is_some() && list.get("new").is_some());
        });
    }

    #[test]
    fn unfinished_todos_are_never_hidden() {
        with_db(|db| async move {
            let (first, second) = (date("2026-01-31"), date("2026-02-01"));
            db.add_todo(first, "open", "open").await.unwrap();
            db.add_todo(first, "done", "done").await.unwrap();
            db.complete_todo("done").await.unwrap();
            db.get_todos(second).await.unwrap();

            // The date goes back, by flying west or correcting the clock
            assert!(todos(&db, first).await.get("open").is_some());

            // Unticked after its day has ended
            db.uncomplete_todo("done").await.unwrap();
            assert!(todos(&db, second).await.get("done").is_some());
        });
    }

    #[test]
    fn a_day_can_be_started_from_several_places_at_once() {
        with_db(|db| async move {
            let (first, second) = (date("2026-01-31"), date("2026-02-01"));
            db.add_todo(first, "open", "open").await.unwrap();

            let db = std::sync::Arc::new(db);
            let calls: Vec<_> = (0..8)
                .map(|_| {
                    let db = db.clone();
                    tauri::async_runtime::spawn(async move { db.get_todos(second).await })
                })
                .collect();
            for call in calls {
                assert!(call.await.unwrap().unwrap().contains("open"));
            }
        });
    }

    #[test]
    fn a_broken_database_is_an_error_and_not_an_empty_list() {
        with_db(|db| async move {
            let day = date("2026-01-31");
            // Start the day, so that it's the queries below that fail
            db.get_todos(day).await.unwrap();
            break_tables(&db).await;

            let error = db.get_todos(day).await.unwrap_err();
            assert!(error.to_string().contains("no such table"), "{error}");
            // the frontend shows what it gets as text
            assert!(json!(error).is_string());
            assert!(db.get_ordering().await.is_err());
            assert!(db.set_ordering("[]").await.is_err());
            assert!(db.add_todo(day, "a", "a").await.is_err());
        });
    }
}
