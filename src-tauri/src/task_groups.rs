use crate::db::{DbConnection, Task};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnsortedTask {
    pub id: i64,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskGroup {
    pub id: i64,
    pub name: String,
    pub is_collapsed: bool,
    pub tasks: Vec<Task>,
}

// These tables are independent of the hierarchy, so migrating existing databases
// neither reparents tasks nor treats existing root tasks as unsorted entries.
pub fn migrate_task_groups(connection: &Connection) -> Result<(), String> {
    let tx = connection
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS unsorted_tasks (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT NOT NULL CHECK(length(trim(name)) > 0)
         );
         CREATE TABLE IF NOT EXISTS task_groups (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT NOT NULL CHECK(length(trim(name)) > 0),
             name_key TEXT NOT NULL UNIQUE,
             is_collapsed INTEGER NOT NULL DEFAULT 0 CHECK(is_collapsed IN (0, 1))
         );
         CREATE TABLE IF NOT EXISTS task_group_memberships (
             group_id INTEGER NOT NULL REFERENCES task_groups(id) ON DELETE CASCADE,
             task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
             PRIMARY KEY (group_id, task_id)
         );
         CREATE INDEX IF NOT EXISTS idx_task_group_memberships_task
             ON task_group_memberships(task_id);",
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

fn required_name(name: &str) -> Result<&str, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A name is required".to_string());
    }
    Ok(name)
}

fn require_changed(changed: usize, message: &str) -> Result<(), String> {
    if changed == 0 {
        return Err(message.to_string());
    }
    Ok(())
}

fn unsorted_tasks(connection: &Connection) -> Result<Vec<UnsortedTask>, String> {
    let mut statement = connection
        .prepare("SELECT id, name FROM unsorted_tasks ORDER BY id")
        .map_err(|e| e.to_string())?;
    let entries = statement
        .query_map([], |row| {
            Ok(UnsortedTask {
                id: row.get(0)?,
                name: row.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(entries)
}

#[tauri::command]
pub fn get_unsorted_tasks(db: tauri::State<DbConnection>) -> Result<Vec<UnsortedTask>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    unsorted_tasks(&connection)
}

fn insert_unsorted_tasks(
    connection: &mut Connection,
    names: &[String],
) -> Result<Vec<UnsortedTask>, String> {
    let names: Vec<_> = names
        .iter()
        .map(|name| name.trim())
        .filter(|name| !name.is_empty())
        .collect();
    if names.is_empty() {
        return Err("Enter at least one task name".to_string());
    }
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let mut entries = Vec::with_capacity(names.len());
    for name in names {
        tx.execute("INSERT INTO unsorted_tasks(name) VALUES (?1)", [name])
            .map_err(|e| e.to_string())?;
        entries.push(UnsortedTask {
            id: tx.last_insert_rowid(),
            name: name.to_string(),
        });
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(entries)
}

#[tauri::command]
pub fn add_unsorted_tasks(
    db: tauri::State<DbConnection>,
    names: Vec<String>,
) -> Result<Vec<UnsortedTask>, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    insert_unsorted_tasks(&mut connection, &names)
}

fn update_unsorted_name(connection: &Connection, id: i64, name: &str) -> Result<(), String> {
    let name = required_name(name)?;
    let changed = connection
        .execute(
            "UPDATE unsorted_tasks SET name = ?1 WHERE id = ?2",
            params![name, id],
        )
        .map_err(|e| e.to_string())?;
    require_changed(changed, "Unsorted task no longer exists")
}

#[tauri::command]
pub fn rename_unsorted_task(
    db: tauri::State<DbConnection>,
    id: i64,
    name: String,
) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_unsorted_name(&connection, id, &name)
}

fn remove_unsorted_task(connection: &Connection, id: i64) -> Result<(), String> {
    let changed = connection
        .execute("DELETE FROM unsorted_tasks WHERE id = ?1", [id])
        .map_err(|e| e.to_string())?;
    require_changed(changed, "Unsorted task no longer exists")
}

#[tauri::command]
pub fn delete_unsorted_task(db: tauri::State<DbConnection>, id: i64) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    remove_unsorted_task(&connection, id)
}

fn task_from_row(row: &Row<'_>) -> rusqlite::Result<Task> {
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
}

fn file_unsorted_in_connection(
    connection: &mut Connection,
    id: i64,
    parent_id: i64,
) -> Result<Task, String> {
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let name: String = tx
        .query_row(
            "SELECT name FROM unsorted_tasks WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Unsorted task no longer exists".to_string())?;
    crate::task_details::task_path(&tx, parent_id)?;
    tx.execute(
        "INSERT INTO tasks(name, parent_id, description, deadline, is_done, created_at, position)
         SELECT ?1, ?2, NULL, NULL, 0, CAST(strftime('%s', 'now') AS INTEGER),
                COALESCE(MAX(position) + 1, 0)
         FROM tasks WHERE parent_id = ?2",
        params![name, parent_id],
    )
    .map_err(|e| e.to_string())?;
    let task_id = tx.last_insert_rowid();
    remove_unsorted_task(&tx, id)?;
    let task = tx
        .query_row(
            "SELECT id, name, description, parent_id, deadline, is_done, created_at, position, 0
         FROM tasks WHERE id = ?1",
            [task_id],
            task_from_row,
        )
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(task)
}

#[tauri::command]
pub fn file_unsorted_task(
    db: tauri::State<DbConnection>,
    id: i64,
    parent_id: i64,
) -> Result<Task, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    file_unsorted_in_connection(&mut connection, id, parent_id)
}

fn task_groups(connection: &Connection) -> Result<Vec<TaskGroup>, String> {
    let mut statement = connection
        .prepare("SELECT id, name, is_collapsed FROM task_groups ORDER BY id")
        .map_err(|e| e.to_string())?;
    let mut groups = statement
        .query_map([], |row| {
            Ok(TaskGroup {
                id: row.get(0)?,
                name: row.get(1)?,
                is_collapsed: row.get(2)?,
                tasks: Vec::new(),
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    let mut task_statement = connection
        .prepare(
            "SELECT t.id, t.name, t.description, t.parent_id, t.deadline, t.is_done,
                t.created_at, t.position,
                EXISTS(SELECT 1 FROM tasks child WHERE child.parent_id = t.id)
         FROM task_group_memberships membership JOIN tasks t ON t.id = membership.task_id
         WHERE membership.group_id = ?1 ORDER BY t.name COLLATE NOCASE, t.id",
        )
        .map_err(|e| e.to_string())?;
    for group in &mut groups {
        group.tasks = task_statement
            .query_map([group.id], task_from_row)
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
    }
    Ok(groups)
}

#[tauri::command]
pub fn get_task_groups(db: tauri::State<DbConnection>) -> Result<Vec<TaskGroup>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    task_groups(&connection)
}

fn insert_task_group(connection: &Connection, name: &str) -> Result<TaskGroup, String> {
    let name = required_name(name)?;
    connection
        .execute(
            "INSERT INTO task_groups(name, name_key) VALUES (?1, ?2)",
            params![name, name.to_lowercase()],
        )
        .map_err(|e| e.to_string())?;
    Ok(TaskGroup {
        id: connection.last_insert_rowid(),
        name: name.to_string(),
        is_collapsed: false,
        tasks: Vec::new(),
    })
}

#[tauri::command]
pub fn create_task_group(
    db: tauri::State<DbConnection>,
    name: String,
) -> Result<TaskGroup, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    insert_task_group(&connection, &name)
}

fn update_group_name(connection: &Connection, group_id: i64, name: &str) -> Result<(), String> {
    let name = required_name(name)?;
    let changed = connection
        .execute(
            "UPDATE task_groups SET name = ?1, name_key = ?2 WHERE id = ?3",
            params![name, name.to_lowercase(), group_id],
        )
        .map_err(|e| e.to_string())?;
    require_changed(changed, "Group no longer exists")
}

#[tauri::command]
pub fn rename_task_group(
    db: tauri::State<DbConnection>,
    group_id: i64,
    name: String,
) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_group_name(&connection, group_id, &name)
}

fn remove_task_group(connection: &Connection, group_id: i64) -> Result<(), String> {
    let changed = connection
        .execute("DELETE FROM task_groups WHERE id = ?1", [group_id])
        .map_err(|e| e.to_string())?;
    require_changed(changed, "Group no longer exists")
}

#[tauri::command]
pub fn delete_task_group(db: tauri::State<DbConnection>, group_id: i64) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    remove_task_group(&connection, group_id)
}

fn update_collapsed(
    connection: &Connection,
    group_id: i64,
    is_collapsed: bool,
) -> Result<(), String> {
    let changed = connection
        .execute(
            "UPDATE task_groups SET is_collapsed = ?1 WHERE id = ?2",
            params![is_collapsed, group_id],
        )
        .map_err(|e| e.to_string())?;
    require_changed(changed, "Group no longer exists")
}

#[tauri::command]
pub fn set_task_group_collapsed(
    db: tauri::State<DbConnection>,
    group_id: i64,
    is_collapsed: bool,
) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_collapsed(&connection, group_id, is_collapsed)
}

fn require_existing(
    connection: &Connection,
    table: &str,
    id: i64,
    message: &str,
) -> Result<(), String> {
    // The table name is chosen only by the helpers below, never from input.
    let exists: bool = connection
        .query_row(
            &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE id = ?1)"),
            [id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !exists {
        return Err(message.to_string());
    }
    Ok(())
}

fn task_group_ids(connection: &Connection, task_id: i64) -> Result<Vec<i64>, String> {
    require_existing(connection, "tasks", task_id, "Task no longer exists")?;
    let mut statement = connection
        .prepare("SELECT group_id FROM task_group_memberships WHERE task_id = ?1 ORDER BY group_id")
        .map_err(|e| e.to_string())?;
    let ids = statement
        .query_map([task_id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(ids)
}

#[tauri::command]
pub fn get_task_group_ids(
    db: tauri::State<DbConnection>,
    task_id: i64,
) -> Result<Vec<i64>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    task_group_ids(&connection, task_id)
}

fn update_membership(
    connection: &Connection,
    task_id: i64,
    group_id: i64,
    is_member: bool,
) -> Result<(), String> {
    require_existing(connection, "tasks", task_id, "Task no longer exists")?;
    require_existing(
        connection,
        "task_groups",
        group_id,
        "Group no longer exists",
    )?;
    if is_member {
        connection
            .execute(
                "INSERT INTO task_group_memberships(group_id, task_id) VALUES (?1, ?2)
             ON CONFLICT(group_id, task_id) DO NOTHING",
                params![group_id, task_id],
            )
            .map_err(|e| e.to_string())?;
    } else {
        connection
            .execute(
                "DELETE FROM task_group_memberships WHERE group_id = ?1 AND task_id = ?2",
                params![group_id, task_id],
            )
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_task_group_membership(
    db: tauri::State<DbConnection>,
    task_id: i64,
    group_id: i64,
    is_member: bool,
) -> Result<(), String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_membership(&connection, task_id, group_id, is_member)
}

#[cfg(test)]
mod tests;
