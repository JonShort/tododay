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
