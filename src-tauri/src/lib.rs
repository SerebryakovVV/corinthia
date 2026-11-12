pub mod db;
pub mod repeating_tasks;
pub mod task_details;
pub mod task_groups;
use std::sync;
use rusqlite;


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db_path = if cfg!(debug_assertions) {
        "C:\\Users\\sereb\\main_files\\coding\\corinthia\\db.db"
    } else {
        "C:\\Users\\sereb\\AppData\\Local\\corinthia\\db.db"
    };
    let connection = rusqlite::Connection::open(db_path).expect("Failed to open db");
    connection.execute("PRAGMA foreign_keys = ON", []).unwrap();
    connection.execute("create index if not exists idx_tasks_parent_id on tasks(parent_id)", []).unwrap();
    repeating_tasks::migrate_repeating_tasks(&connection).expect("Failed to migrate repeating schedules");
    task_groups::migrate_task_groups(&connection).expect("Failed to migrate task groups and inbox");
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(db::DbConnection(sync::Mutex::new(connection)))
        .invoke_handler(tauri::generate_handler![
            crate::db::move_task,
            crate::db::move_tasks,
            crate::db::delete_task,
            crate::db::delete_tasks,
            crate::db::get_tasks_by_parent_id,
            crate::db::get_task_subtree,
            crate::db::get_tasks_with_deadlines,
            crate::db::search_tasks,
            crate::db::add_task,
            crate::task_groups::get_unsorted_tasks,
            crate::task_groups::add_unsorted_tasks,
            crate::task_groups::rename_unsorted_task,
            crate::task_groups::delete_unsorted_task,
            crate::task_groups::file_unsorted_task,
            crate::task_groups::get_task_groups,
            crate::task_groups::create_task_group,
            crate::task_groups::rename_task_group,
            crate::task_groups::delete_task_group,
            crate::task_groups::set_task_group_collapsed,
            crate::task_groups::get_task_group_ids,
            crate::task_groups::set_task_group_membership,
            crate::db::get_books,
            crate::task_details::add_book,
            crate::task_details::rename_book,
            crate::task_details::delete_book,
            crate::task_details::remove_task_deadline,
            crate::task_details::get_task_path,
            crate::repeating_tasks::get_repeating_tasks,
            crate::repeating_tasks::add_repeating_task,
            crate::repeating_tasks::delete_repeating_task,
            crate::repeating_tasks::set_repeating_task_days,
            crate::repeating_tasks::set_repeating_task_completed,
            crate::repeating_tasks::set_repeating_task_schedule,
            crate::repeating_tasks::set_repeating_task_count,
            crate::repeating_tasks::set_repeating_task_minutes,
            crate::repeating_tasks::timer::get_repeating_timer_state,
            crate::repeating_tasks::timer::start_repeating_task_timer,
            crate::repeating_tasks::timer::pause_repeating_task_timer,
            crate::db::get_books_by_task_id,
            crate::db::set_book_current_pages,
            crate::db::get_task,
            crate::db::set_is_done_value,
            crate::db::rename_task,
            crate::db::set_task_description,
            crate::db::set_task_deadline,
            crate::db::get_paths,
            crate::db::add_path,
            crate::db::delete_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
