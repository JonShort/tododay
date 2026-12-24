#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use chrono::{Local, NaiveDate};
use sql::DbError;
use tauri::Manager;
mod sql;

fn today() -> NaiveDate {
    Local::now().date_naive()
}

#[tauri::command]
async fn get_todos(db: tauri::State<'_, sql::DB>) -> Result<String, DbError> {
    db.get_todos(today()).await
}

#[tauri::command]
async fn get_ordering(db: tauri::State<'_, sql::DB>) -> Result<String, DbError> {
    db.get_ordering().await
}

#[tauri::command]
async fn add_todo(
    db: tauri::State<'_, sql::DB>,
    id: String,
    content: String,
) -> Result<(), DbError> {
    db.add_todo(today(), &id, &content).await
}

#[tauri::command]
async fn complete_todo(db: tauri::State<'_, sql::DB>, id: String) -> Result<(), DbError> {
    db.complete_todo(&id).await
}

#[tauri::command]
async fn uncomplete_todo(db: tauri::State<'_, sql::DB>, id: String) -> Result<(), DbError> {
    db.uncomplete_todo(&id).await
}

#[tauri::command]
async fn remove_todo(db: tauri::State<'_, sql::DB>, id: String) -> Result<(), DbError> {
    db.remove_todo(&id).await
}

#[tauri::command]
async fn unremove_todo(db: tauri::State<'_, sql::DB>, id: String) -> Result<(), DbError> {
    db.unremove_todo(&id).await
}

#[tauri::command]
async fn set_ordering(db: tauri::State<'_, sql::DB>, order: String) -> Result<(), DbError> {
    db.set_ordering(&order).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            tauri::async_runtime::block_on(async {
                let db = sql::DB::new(app).await.unwrap();
                db.run_migrations().await.unwrap();

                app.manage(db);
            });
            Ok(())
        })
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            add_todo,
            complete_todo,
            get_ordering,
            get_todos,
            remove_todo,
            set_ordering,
            uncomplete_todo,
            unremove_todo,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// The rules are tested in `sql.rs`. These are for what the commands add
#[cfg(test)]
mod tests {
    use super::*;
    use sql::tests::{break_tables, date, with_db};

    #[test]
    fn commands_use_the_current_date() {
        with_db(|db| async move {
            db.add_todo(date("2020-01-01"), "old", "old").await.unwrap();
            db.complete_todo("old").await.unwrap();
            let app = tauri::test::mock_app();
            app.manage(db);

            add_todo(app.state(), "new".into(), "new".into())
                .await
                .unwrap();
            let todos = get_todos(app.state()).await.unwrap();
            assert!(todos.contains("new") && !todos.contains("old"), "{todos}");
        });
    }

    #[test]
    fn commands_pass_on_database_errors() {
        with_db(|db| async move {
            break_tables(&db).await;
            let app = tauri::test::mock_app();
            app.manage(db);
            let id = || String::from("a");

            assert!(get_todos(app.state()).await.is_err());
            assert!(get_ordering(app.state()).await.is_err());
            assert!(set_ordering(app.state(), id()).await.is_err());
            assert!(add_todo(app.state(), id(), id()).await.is_err());
            assert!(complete_todo(app.state(), id()).await.is_err());
            assert!(uncomplete_todo(app.state(), id()).await.is_err());
            assert!(remove_todo(app.state(), id()).await.is_err());
            assert!(unremove_todo(app.state(), id()).await.is_err());
        });
    }
}
