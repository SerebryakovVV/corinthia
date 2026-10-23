

// !!!!!!!!!!!
// columns - clear, just columns, hover adds add button at the bottom of the column and buttons on a task, tasks have is_done value
// sidebar - bottom is for saved tasks, top has two tabs - current tasks and deadlined tasks
// think of adding names to the main path array elements, the saved paths will need to have them(?)





use rusqlite;
use std::sync::Mutex;
use tauri;
use serde::{Deserialize, Serialize};


pub struct DbConnection(pub Mutex<rusqlite::Connection>);


#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    pub parent_id: Option<i64>,
    pub deadline: Option<i64>,
    pub is_done: bool,
    pub created_at: i64,
    pub position: i64,
    pub has_children: bool
}


#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Path {
    pub id: i64,
    pub value: Vec<i64>
}


#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: i64,
    pub name: String,
    pub path: String,
    pub total_pages: i64,
    pub current_pages: i64,
    pub task_id: i64
}


#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewBook {
    pub name: String,
    pub path: String,
    pub total_pages: i64
}









// Connection
// query_row — execute SQL and return one row.
// query_one — execute SQL and require exactly one row.
// query_row_and_then — query_row with a custom error type.
// execute — execute SQL without returning rows.
// prepare — create a Statement.
// prepare_cached — create/reuse a cached Statement.
// last_insert_rowid — get the last inserted row ID.

// Statement
// query_row — return one row; ignores additional rows.
// query_one — return exactly one row.
// query_row_and_then — one row with custom error handling.
// query_map — iterate over rows and map each to a Rust type.
// query_and_then — iterate over rows with custom error handling.
// query — manually iterate over returned rows.
// exists — check whether the query returns any rows.
// execute — execute INSERT/UPDATE/DELETE; return affected-row count.
// insert — execute a single INSERT and return its ROWID.



















#[tauri::command]
pub fn move_task(
    db: tauri::State<DbConnection>,
    task_id: i64,
    new_parent_id: Option<i64>,
    old_parent_id: Option<i64>,
    new_position: i64,
    old_position: i64
) -> Result<(), String>
{
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    move_task_in_connection(&mut connection, task_id, new_parent_id, old_parent_id, new_position, old_position)
}


fn move_task_in_connection(
    connection: &mut rusqlite::Connection,
    task_id: i64,
    new_parent_id: Option<i64>,
    old_parent_id: Option<i64>,
    new_position: i64,
    old_position: i64
) -> Result<(), String>
{
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let (current_parent_id, current_position): (Option<i64>, i64) = tx.query_row(
        "select parent_id, position from tasks where id = ?1",
        [task_id],
        |row| Ok((row.get(0)?, row.get(1)?)))
    .map_err(|e| e.to_string())?;
    if current_parent_id != old_parent_id || current_position != old_position {
        return Err("The task moved already. Refresh the column and try again".to_string());
    }
    if let Some(parent_id) = new_parent_id {
        // Walking the destination's ancestors also rejects moving under one's own descendants.
        let parent_path = crate::task_details::task_path(&tx, parent_id)?;
        if parent_path.contains(&task_id) {
            return Err("A task cannot be moved into itself or one of its descendants".to_string());
        }
    }
    let destination_count: i64 = tx.query_row(
        "select count(*) from tasks where parent_id is ?1",
        [new_parent_id],
        |row| row.get(0))
    .map_err(|e| e.to_string())?;
    let maximum_position = destination_count - i64::from(old_parent_id == new_parent_id);
    if new_position < 0 || new_position > maximum_position {
        return Err("The destination position is outside the column".to_string());
    }
    if old_parent_id == new_parent_id {
        if new_position > old_position {
            tx.execute(
                "update tasks 
                 set position = position - 1 
                 where parent_id is ?1 and position > ?2 and position <= ?3",
                rusqlite::params![old_parent_id, old_position, new_position])
            .map_err(|e| e.to_string())?;
        } else {
            tx.execute(
                "update tasks 
                 set position = position + 1 
                 where parent_id is ?1 and position < ?2 and position >= ?3",
                rusqlite::params![old_parent_id, old_position, new_position])
            .map_err(|e| e.to_string())?;
        }
    } else {
        tx.execute(
            "update tasks
             set position = position - 1
             where parent_id is ?1 and position > ?2", 
            rusqlite::params![old_parent_id, old_position])
        .map_err(|e| e.to_string())?;
        tx.execute(
            "update tasks
             set position = position + 1
             where parent_id is ?1 and position >= ?2", 
            rusqlite::params![new_parent_id, new_position])
        .map_err(|e| e.to_string())?;
    }
    tx.execute(
        "update tasks 
         set parent_id = ?1, position = ?2 
         where id = ?3",
        rusqlite::params![new_parent_id, new_position, task_id])
    .map_err(|e| e.to_string())?;
    refresh_paths(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}


#[tauri::command]
pub fn move_tasks(
    db: tauri::State<DbConnection>,
    task_ids: Vec<i64>,
    new_parent_id: Option<i64>,
    new_position: i64,
) -> Result<(), String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    move_tasks_in_connection(&mut connection, &task_ids, new_parent_id, new_position)
}


fn sibling_task_ids(
    connection: &rusqlite::Connection,
    parent_id: Option<i64>,
) -> Result<Vec<i64>, String> {
    let mut statement = connection.prepare(
        "select id from tasks where parent_id is ?1 order by position, id"
    ).map_err(|e| e.to_string())?;
    let task_ids = statement.query_map([parent_id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<i64>>>()
        .map_err(|e| e.to_string())?;
    Ok(task_ids)
}


fn selected_sibling_tasks(
    connection: &rusqlite::Connection,
    task_ids: &[i64],
) -> Result<(Option<i64>, Vec<i64>), String> {
    let first_id = task_ids.first().ok_or_else(|| "Select at least one task".to_string())?;
    let selected: std::collections::HashSet<_> = task_ids.iter().copied().collect();
    if selected.len() != task_ids.len() {
        return Err("Selected task IDs must be unique".to_string());
    }
    let parent_id: Option<i64> = connection.query_row(
        "select parent_id from tasks where id = ?1", [first_id], |row| row.get(0)
    ).map_err(|e| e.to_string())?;
    for task_id in task_ids.iter().skip(1) {
        let current_parent_id: Option<i64> = connection.query_row(
            "select parent_id from tasks where id = ?1", [task_id], |row| row.get(0)
        ).map_err(|e| e.to_string())?;
        if current_parent_id != parent_id {
            return Err("Selected tasks must belong to the same column".to_string());
        }
    }
    // The database's current sibling order wins over the order of IDs sent by the client.
    let ordered_ids = sibling_task_ids(connection, parent_id)?.into_iter()
        .filter(|task_id| selected.contains(task_id))
        .collect();
    Ok((parent_id, ordered_ids))
}


fn write_sibling_order(
    connection: &rusqlite::Connection,
    parent_id: Option<i64>,
    task_ids: &[i64],
) -> Result<(), String> {
    for (position, task_id) in task_ids.iter().enumerate() {
        connection.execute(
            "update tasks set parent_id = ?1, position = ?2 where id = ?3",
            rusqlite::params![parent_id, position as i64, task_id],
        ).map_err(|e| e.to_string())?;
    }
    Ok(())
}


fn move_tasks_in_connection(
    connection: &mut rusqlite::Connection,
    task_ids: &[i64],
    new_parent_id: Option<i64>,
    new_position: i64,
) -> Result<(), String> {
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let (old_parent_id, ordered_ids) = selected_sibling_tasks(&tx, task_ids)?;
    let selected: std::collections::HashSet<_> = ordered_ids.iter().copied().collect();
    if let Some(parent_id) = new_parent_id {
        let parent_path = crate::task_details::task_path(&tx, parent_id)?;
        if parent_path.iter().any(|task_id| selected.contains(task_id)) {
            return Err("Tasks cannot be moved into themselves or their descendants".to_string());
        }
    }
    let remaining_source: Vec<_> = sibling_task_ids(&tx, old_parent_id)?.into_iter()
        .filter(|task_id| !selected.contains(task_id))
        .collect();
    let mut destination = if old_parent_id == new_parent_id {
        remaining_source.clone()
    } else {
        sibling_task_ids(&tx, new_parent_id)?
    };
    // Same-column insertion indices refer to the column after removing the selection.
    let insertion_index = usize::try_from(new_position)
        .map_err(|_| "The destination position is outside the column".to_string())?;
    if insertion_index > destination.len() {
        return Err("The destination position is outside the column".to_string());
    }
    destination.splice(insertion_index..insertion_index, ordered_ids);
    if old_parent_id != new_parent_id {
        write_sibling_order(&tx, old_parent_id, &remaining_source)?;
    }
    write_sibling_order(&tx, new_parent_id, &destination)?;
    refresh_paths(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}


#[tauri::command]
pub fn delete_tasks(
    db: tauri::State<DbConnection>,
    task_ids: Vec<i64>,
) -> Result<(), String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    delete_tasks_in_connection(&mut connection, &task_ids)
}


fn delete_tasks_in_connection(
    connection: &mut rusqlite::Connection,
    task_ids: &[i64],
) -> Result<(), String> {
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let (parent_id, ordered_ids) = selected_sibling_tasks(&tx, task_ids)?;
    for task_id in ordered_ids {
        // Foreign keys cascade to descendants, books, and repeating task records.
        tx.execute("delete from tasks where id = ?1", [task_id])
            .map_err(|e| e.to_string())?;
    }
    let remaining_ids = sibling_task_ids(&tx, parent_id)?;
    write_sibling_order(&tx, parent_id, &remaining_ids)?;
    refresh_paths(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}


#[tauri::command]
pub fn delete_task(
    db: tauri::State<DbConnection>, 
    task_id: i64,
    parent_id: Option<i64>,
    position: i64
) -> Result<(), String> 
{
    let mut connection = db.0.lock().unwrap();
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    tx.execute(
        "update tasks 
         set position = position - 1 
         where parent_id is ?1 and position > ?2",
        rusqlite::params![parent_id, position])
        .map_err(|e| e.to_string())?;
    tx.execute(
        "delete from tasks 
         where id = ?1",
        [task_id])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}


#[tauri::command]
pub fn get_tasks_by_parent_id(
    db: tauri::State<DbConnection>, 
    parent_id: Option<i64>
) -> Result<Vec<Task>, String> 
{
    let connection = db.0.lock().unwrap();
    let sql_string = 
        "select t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done, t.created_at, t.position,
                exists(select 1 from tasks as child where child.parent_id = t.id) as has_children
         from tasks as t
         where t.parent_id is ?1
         order by t.position";
    let mut statement = 
        connection
        .prepare(sql_string)
        .map_err(|e| e.to_string())?;
    let tasks = statement.query_map([parent_id], |row| {
         Ok(Task {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                parent_id: row.get(3)?,
                deadline: row.get(4)?,
                is_done: row.get(5)?,
                created_at: row.get(6)?,
                position: row.get(7)?,
                has_children: row.get(8)?,
            })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Task>>>()
      .map_err(|e| e.to_string())?;
    Ok(tasks)
}


#[tauri::command]
pub fn get_task_subtree(
    db: tauri::State<DbConnection>,
    task_id: i64,
) -> Result<Vec<Task>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    task_subtree(&connection, task_id)
}


fn task_subtree(connection: &rusqlite::Connection, task_id: i64) -> Result<Vec<Task>, String> {
    // UNION deduplicates IDs, so even a corrupt cycle cannot recurse forever.
    let mut statement = connection.prepare(
        "with recursive subtree(id) as (
             select id from tasks where id = ?1
             union
             select child.id from tasks as child
             join subtree as parent on child.parent_id = parent.id
         )
         select t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done,
                t.created_at, t.position,
                exists(select 1 from tasks as child where child.parent_id = t.id)
         from tasks as t join subtree on subtree.id = t.id
         order by (t.id = ?1) desc, t.parent_id, t.position, t.id"
    ).map_err(|e| e.to_string())?;
    let tasks = statement.query_map([task_id], |row| {
        Ok(Task {
            id: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            parent_id: row.get(3)?,
            deadline: row.get(4)?,
            is_done: row.get(5)?,
            created_at: row.get(6)?,
            position: row.get(7)?,
            has_children: row.get(8)?,
        })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Task>>>()
      .map_err(|e| e.to_string())?;
    let root = tasks.first().ok_or_else(|| "Task no longer exists".to_string())?;
    // Every task has one parent, so a reachable cycle must include the subtree root.
    if root.parent_id.is_some_and(|parent_id| tasks.iter().any(|task| task.id == parent_id)) {
        return Err("Task hierarchy contains a cycle".to_string());
    }
    Ok(tasks)
}


#[tauri::command]
pub fn get_tasks_with_deadlines(
    db: tauri::State<DbConnection>
) -> Result<Vec<Task>, String>
{
    let connection = db.0.lock().unwrap();
    let sql_string =
        "select t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done, t.created_at, t.position,
                exists(select 1 from tasks as child where child.parent_id = t.id) as has_children
         from tasks as t
         where t.deadline is not null
         order by t.deadline, t.id";
    let mut statement =
        connection
        .prepare(sql_string)
        .map_err(|e| e.to_string())?;
    let tasks = statement.query_map([], |row| {
         Ok(Task {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                parent_id: row.get(3)?,
                deadline: row.get(4)?,
                is_done: row.get(5)?,
                created_at: row.get(6)?,
                position: row.get(7)?,
                has_children: row.get(8)?,
            })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Task>>>()
      .map_err(|e| e.to_string())?;
    Ok(tasks)
}


#[tauri::command]
pub fn search_tasks(
    db: tauri::State<DbConnection>,
    query: String
) -> Result<Vec<Task>, String>
{
    if query.trim().is_empty() {
        return Ok(Vec::new());
    }
    let connection = db.0.lock().unwrap();
    let search_pattern = format!("%{}%", query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_"));
    let sql_string =
        "select t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done, t.created_at, t.position,
                exists(select 1 from tasks as child where child.parent_id = t.id) as has_children
         from tasks as t
         where t.name like ?1 escape '\\'
         order by t.name, t.id";
    let mut statement =
        connection
        .prepare(sql_string)
        .map_err(|e| e.to_string())?;
    let tasks = statement.query_map([search_pattern], |row| {
         Ok(Task {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                parent_id: row.get(3)?,
                deadline: row.get(4)?,
                is_done: row.get(5)?,
                created_at: row.get(6)?,
                position: row.get(7)?,
                has_children: row.get(8)?,
            })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Task>>>()
      .map_err(|e| e.to_string())?;
    Ok(tasks)
}


#[tauri::command]
pub fn add_task(
    db: tauri::State<DbConnection>, 
    name: String,
    description: Option<String>,
    parent_id: Option<i64>,
    deadline: Option<i64>,
    book: Option<NewBook>,
    repeating: Option<crate::repeating_tasks::NewRepeatingTask>
) -> Result<usize, String>
{
    let mut connection = db.0.lock().unwrap();
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let position = tx.query_row(
        "select count(*) from tasks where parent_id is ?1", 
        [parent_id], 
        |row| {let count: i64 = row.get(0)?; Ok(count)})
    .map_err(|e| e.to_string())?;
    let inserted = tx.execute(
        "insert into tasks (name, description, parent_id, deadline, is_done, position)
         values (?1, ?2, ?3, ?4, ?5, ?6)", 
        rusqlite::params![name, description, parent_id, deadline, 0, position]
    ).map_err(|e| e.to_string())?;
    let task_id = tx.last_insert_rowid();
    if let Some(book) = book {
        crate::task_details::insert_book(&tx, task_id, &book)?;
    }
    if let Some(repeating) = repeating {
        crate::repeating_tasks::insert_repeating_task(&tx, task_id, &repeating)?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(inserted)
}


#[tauri::command]
pub fn get_books(
    db: tauri::State<DbConnection>
) -> Result<Vec<Book>, String>
{
    let connection = db.0.lock().unwrap();
    let sql_string =
        "select id, name, path, total_pages, current_pages, task_id
         from books
         order by name, id";
    let mut statement =
        connection
        .prepare(sql_string)
        .map_err(|e| e.to_string())?;
    let books = statement.query_map([], |row| {
         Ok(Book {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                total_pages: row.get(3)?,
                current_pages: row.get(4)?,
                task_id: row.get(5)?,
            })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Book>>>()
      .map_err(|e| e.to_string())?;
    Ok(books)
}


#[tauri::command]
pub fn get_books_by_task_id(
    db: tauri::State<DbConnection>,
    task_id: i64
) -> Result<Vec<Book>, String>
{
    let connection = db.0.lock().unwrap();
    let sql_string =
        "select id, name, path, total_pages, current_pages, task_id
         from books
         where task_id = ?1
         order by name, id";
    let mut statement =
        connection
        .prepare(sql_string)
        .map_err(|e| e.to_string())?;
    let books = statement.query_map([task_id], |row| {
         Ok(Book {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                total_pages: row.get(3)?,
                current_pages: row.get(4)?,
                task_id: row.get(5)?,
            })
    }).map_err(|e| e.to_string())?
      .collect::<rusqlite::Result<Vec<Book>>>()
      .map_err(|e| e.to_string())?;
    Ok(books)
}


#[tauri::command]
pub fn set_book_current_pages(
    db: tauri::State<DbConnection>,
    book_id: i64,
    current_pages: i64
) -> Result<usize, String>
{
    let connection = db.0.lock().unwrap();
    let total_pages: i64 = connection.query_row(
        "select total_pages from books where id = ?1",
        [book_id],
        |row| row.get(0))
    .map_err(|e| e.to_string())?;
    if current_pages < 0 || current_pages > total_pages {
        return Err("Pages read must be between zero and the total pages".to_string());
    }
    connection
        .execute(
            "update books
             set current_pages = ?1
             where id = ?2",
            rusqlite::params![current_pages, book_id])
        .map_err(|e| e.to_string())
}


#[tauri::command]
pub fn get_task(
    db: tauri::State<DbConnection>,
    id: i64
) -> Result<Task, String> 
{
    let connection = db.0.lock().unwrap();
    let get_task_sql_string = 
        "select t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done, t.created_at, t.position,
                exists(select 1 from tasks as child where child.parent_id = t.id) as has_children
         from tasks as t where t.id = ?1";
    let mut statement = connection.prepare(get_task_sql_string).map_err(|e| e.to_string())?;
    let task = statement
        .query_row([id], |row| {
            Ok(Task {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                parent_id: row.get(3)?,
                deadline: row.get(4)?,
                is_done: row.get(5)?,
                created_at: row.get(6)?,
                position: row.get(7)?,
                has_children: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(task)
}


#[tauri::command]
pub fn set_is_done_value(
    db: tauri::State<DbConnection>,
    task_id: i64,
    is_done: bool
) -> Result<usize, String>
{
    let connection = db.0.lock().unwrap();
    connection
        .execute(
            "update tasks 
             set is_done = ?1 
             where id = ?2",
            [is_done as i64, task_id])
        .map_err(|e| e.to_string())
}


#[tauri::command]
pub fn rename_task(
    db: tauri::State<DbConnection>, 
    new_name: &str, 
    task_id: i64
) -> Result<usize, String> 
{
    let connection = db.0.lock().unwrap();
    crate::task_details::update_name(&connection, task_id, new_name)
}


#[tauri::command]
pub fn set_task_description(
    db: tauri::State<DbConnection>, 
    task_id: i64,
    description: String
) -> Result<usize, String>
{
    let connection = db.0.lock().unwrap();
    connection
        .execute(
            "update tasks 
             set description = ?1 
             where id = ?2", 
            rusqlite::params![description, task_id])
        .map_err(|e| e.to_string())
}


#[tauri::command]
pub fn set_task_deadline(
    db: tauri::State<DbConnection>, 
    task_id: i64,
    deadline: i64
) -> Result<usize, String>
{
    let connection = db.0.lock().unwrap();
    crate::task_details::update_deadline(&connection, task_id, deadline)
}


#[tauri::command]
pub fn get_paths(
    db: tauri::State<DbConnection>
) -> Result<Vec<Path>, String> 
{
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let paths = refresh_paths(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(paths)
}


fn parse_path(value: &str) -> Result<Vec<i64>, String> {
    value.split_whitespace()
        .map(|part| part.parse::<i64>().map_err(|e| e.to_string()))
        .collect()
}


fn path_to_string(value: &[i64]) -> String {
    value.iter().map(i64::to_string).collect::<Vec<_>>().join(" ")
}


fn refresh_paths(connection: &rusqlite::Connection) -> Result<Vec<Path>, String> {
    let mut statement = 
        connection
        .prepare("select id, value from paths order by id")
        .map_err(|e| e.to_string())?;
    let paths_with_string_values: Vec<(i64, String)> = 
        statement
        .query_map([], |row| {
            Ok((row.get(0)?, row.get(1)?))})
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<(i64, String)>>>()
        .map_err(|e| e.to_string())?;
    drop(statement);
    let mut paths: Vec<Path> = Vec::new();
    let mut endpoints = std::collections::HashSet::new();
    let mut removed_ids = Vec::new();
    for (id, value_string) in paths_with_string_values {
        let saved_value = parse_path(&value_string)?;
        let endpoint = saved_value.last().copied();
        let exists: bool = match endpoint {
            Some(task_id) => connection.query_row(
                "select exists(select 1 from tasks where id = ?1)",
                [task_id],
                |row| row.get(0))
            .map_err(|e| e.to_string())?,
            None => true,
        };
        if !exists || !endpoints.insert(endpoint) {
            removed_ids.push(id);
            continue;
        }
        let value = match endpoint {
            Some(task_id) => crate::task_details::task_path(connection, task_id)?,
            None => Vec::new(),
        };
        paths.push(Path { id, value });
    }
    // Remove duplicates before updating so the UNIQUE value constraint stays valid.
    for id in removed_ids {
        connection.execute("delete from paths where id = ?1", [id])
            .map_err(|e| e.to_string())?;
    }
    for path in &paths {
        connection.execute(
            "update paths set value = ?1 where id = ?2 and value != ?1",
            rusqlite::params![path_to_string(&path.value), path.id])
        .map_err(|e| e.to_string())?;
    }
    Ok(paths)
}


#[tauri::command]
pub fn add_path(
    db: tauri::State<DbConnection>, 
    value: String,
) -> Result<usize, String>
{
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    add_path_in_connection(&mut connection, &value)
}


fn add_path_in_connection(connection: &mut rusqlite::Connection, value: &str) -> Result<usize, String> {
    let path = parse_path(value)?;
    if let Some(&task_id) = path.last() {
        if crate::task_details::task_path(connection, task_id)? != path {
            return Err("The saved path must contain the task's complete ancestry".to_string());
        }
    }
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let paths = refresh_paths(&tx)?;
    if paths.iter().any(|saved| saved.value == path) {
        tx.commit().map_err(|e| e.to_string())?;
        return Ok(0);
    }
    if paths.len() >= 10 {
        return Err("You can save up to ten paths".to_string());
    }
    let inserted = tx.execute(
        "insert into paths (value) values (?1)",
        [path_to_string(&path)])
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(inserted)
}


#[tauri::command]
pub fn delete_path(
    db: tauri::State<DbConnection>, 
    path_id: i64
) -> Result<usize, String> 
{
    let connection = db.0.lock().unwrap();
    connection
        .execute(
            "delete from paths 
             where id = ?1", 
            [path_id])
        .map_err(|e| e.to_string())
}


#[cfg(test)]
#[path = "db_tests.rs"]
mod tests;

