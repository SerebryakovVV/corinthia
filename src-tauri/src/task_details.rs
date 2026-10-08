use crate::db::{Book, DbConnection, NewBook};
use rusqlite::{params, Connection};
use std::collections::HashSet;

pub fn insert_book(connection: &Connection, task_id: i64, book: &NewBook) -> Result<Book, String> {
    if book.name.trim().is_empty() || book.path.trim().is_empty() {
        return Err("Book name and file path are required".to_string());
    }
    if book.total_pages <= 0 {
        return Err("Total pages must be greater than zero".to_string());
    }
    connection
        .execute(
            "insert into books (name, path, total_pages, task_id) values (?1, ?2, ?3, ?4)",
            params![book.name.trim(), book.path, book.total_pages, task_id],
        )
        .map_err(|e| e.to_string())?;
    Ok(Book {
        id: connection.last_insert_rowid(),
        name: book.name.trim().to_string(),
        path: book.path.clone(),
        total_pages: book.total_pages,
        current_pages: 0,
        task_id,
    })
}

#[tauri::command]
pub fn add_book(
    db: tauri::State<DbConnection>,
    task_id: i64,
    book: NewBook,
) -> Result<Book, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    insert_book(&connection, task_id, &book)
}

fn update_book_name(connection: &Connection, book_id: i64, name: &str) -> Result<usize, String> {
    if name.trim().is_empty() {
        return Err("Book name is required".to_string());
    }
    require_book(connection.execute(
        "update books set name = ?1 where id = ?2",
        params![name.trim(), book_id],
    ))
}

#[tauri::command]
pub fn rename_book(
    db: tauri::State<DbConnection>,
    book_id: i64,
    new_name: String,
) -> Result<usize, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_book_name(&connection, book_id, &new_name)
}

fn remove_book(connection: &Connection, book_id: i64) -> Result<usize, String> {
    // Remove only the attachment record; the book's file remains on disk.
    require_book(connection.execute("delete from books where id = ?1", [book_id]))
}

#[tauri::command]
pub fn delete_book(db: tauri::State<DbConnection>, book_id: i64) -> Result<usize, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    remove_book(&connection, book_id)
}

fn require_book(result: rusqlite::Result<usize>) -> Result<usize, String> {
    let changed = result.map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Book no longer exists".to_string());
    }
    Ok(changed)
}

pub fn update_name(connection: &Connection, task_id: i64, name: &str) -> Result<usize, String> {
    if name.trim().is_empty() {
        return Err("Task name is required".to_string());
    }
    require_task(connection.execute(
        "update tasks set name = ?1 where id = ?2",
        params![name.trim(), task_id],
    ))
}

pub fn update_deadline(
    connection: &Connection,
    task_id: i64,
    deadline: i64,
) -> Result<usize, String> {
    let valid: bool = connection
        .query_row(
            "select datetime(?1, 'unixepoch') is not null",
            [deadline],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !valid {
        return Err("Invalid deadline date and time".to_string());
    }
    require_task(connection.execute(
        "update tasks set deadline = ?1 where id = ?2",
        params![deadline, task_id],
    ))
}

fn clear_deadline(connection: &Connection, task_id: i64) -> Result<usize, String> {
    require_task(connection.execute("update tasks set deadline = null where id = ?1", [task_id]))
}

#[tauri::command]
pub fn remove_task_deadline(db: tauri::State<DbConnection>, task_id: i64) -> Result<usize, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    clear_deadline(&connection, task_id)
}

fn require_task(result: rusqlite::Result<usize>) -> Result<usize, String> {
    let changed = result.map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Task no longer exists".to_string());
    }
    Ok(changed)
}

pub(crate) fn task_path(connection: &Connection, task_id: i64) -> Result<Vec<i64>, String> {
    let mut path = Vec::new();
    let mut visited = HashSet::new();
    let mut current = Some(task_id);
    while let Some(id) = current {
        if !visited.insert(id) {
            return Err("Task hierarchy contains a cycle".to_string());
        }
        current = connection
            .query_row("select parent_id from tasks where id = ?1", [id], |row| {
                row.get(0)
            })
            .map_err(|e| e.to_string())?;
        path.push(id);
    }
    path.reverse();
    Ok(path)
}

#[tauri::command]
pub fn get_task_path(db: tauri::State<DbConnection>, task_id: i64) -> Result<Vec<i64>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    task_path(&connection, task_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn database() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT,
                 parent_id INTEGER REFERENCES tasks(id), deadline INTEGER);
             CREATE TABLE books (id INTEGER PRIMARY KEY UNIQUE NOT NULL, name TEXT UNIQUE NOT NULL,
                 path TEXT UNIQUE NOT NULL, total_pages INTEGER NOT NULL,
                 current_pages INTEGER NOT NULL DEFAULT(0),
                 task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE NOT NULL);
             INSERT INTO tasks (id, name, parent_id) VALUES (1, 'Root', NULL), (2, 'Child', 1), (3, 'Leaf', 2);"
        ).unwrap();
        connection
    }

    fn book() -> NewBook {
        NewBook {
            name: " Reading ".into(),
            path: "C:/Books/reading.pdf".into(),
            total_pages: 300,
        }
    }

    #[test]
    fn adds_book_to_existing_task_and_enforces_constraints() {
        let connection = database();
        let result = insert_book(&connection, 3, &book()).unwrap();
        assert_eq!(result.task_id, 3);
        assert_eq!(result.name, "Reading");
        assert_eq!(result.current_pages, 0);
        let task_id: i64 = connection
            .query_row(
                "select task_id from books where id = ?1",
                [result.id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(task_id, 3);
        assert!(insert_book(&connection, 2, &book()).is_err());
        connection
            .execute("delete from tasks where id = 3", [])
            .unwrap();
        assert_eq!(
            connection
                .query_row("select count(*) from books", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn invalid_book_inputs_do_not_create_attachments() {
        let connection = database();
        for input in [
            NewBook {
                name: " ".into(),
                ..book()
            },
            NewBook {
                path: " ".into(),
                ..book()
            },
            NewBook {
                total_pages: 0,
                ..book()
            },
            NewBook {
                total_pages: -1,
                ..book()
            },
        ] {
            assert!(insert_book(&connection, 1, &input).is_err());
        }
        assert!(insert_book(&connection, 99, &book()).is_err());
        assert_eq!(
            connection
                .query_row("select count(*) from books", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }

    #[test]
    fn deadline_and_name_updates_preserve_other_tasks() {
        let connection = database();
        let deadline = 1791507600;
        update_deadline(&connection, 3, deadline).unwrap();
        update_name(&connection, 3, " Updated name ").unwrap();
        let result: (String, i64) = connection
            .query_row("select name, deadline from tasks where id = 3", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(result, ("Updated name".into(), deadline));
        assert!(update_name(&connection, 3, "  ").is_err());
        assert!(update_name(&connection, 99, "Missing").is_err());
        assert!(update_deadline(&connection, 99, deadline).is_err());
        assert!(update_deadline(&connection, 3, i64::MAX).is_err());
        let other: Option<i64> = connection
            .query_row("select deadline from tasks where id = 1", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(other, None);
    }

    #[test]
    fn removing_deadline_keeps_the_task_and_other_deadlines() {
        let connection = database();
        let deadline = 1791507600;
        update_deadline(&connection, 2, deadline).unwrap();
        update_deadline(&connection, 3, deadline + 86400).unwrap();
        assert_eq!(clear_deadline(&connection, 3).unwrap(), 1);
        let result: (String, Option<i64>) = connection
            .query_row("select name, deadline from tasks where id = 3", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(result, ("Leaf".into(), None));
        assert_eq!(
            connection
                .query_row("select deadline from tasks where id = 2", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            deadline
        );
        assert!(clear_deadline(&connection, 99).is_err());
        update_deadline(&connection, 3, deadline).unwrap();
        update_deadline(&connection, 3, deadline + 1).unwrap();
        assert_eq!(
            connection
                .query_row("select deadline from tasks where id = 3", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            deadline + 1
        );
    }

    #[test]
    fn book_renaming_preserves_progress_and_validates_the_existing_constraints() {
        let connection = database();
        let attached = insert_book(&connection, 3, &book()).unwrap();
        let second = NewBook {
            name: "Other book".into(),
            path: "C:/Books/other.pdf".into(),
            total_pages: 200,
        };
        insert_book(&connection, 3, &second).unwrap();
        connection
            .execute(
                "update books set current_pages = 42 where id = ?1",
                [attached.id],
            )
            .unwrap();
        assert_eq!(
            update_book_name(&connection, attached.id, " New title ").unwrap(),
            1
        );
        assert!(update_book_name(&connection, attached.id, " ").is_err());
        assert!(update_book_name(&connection, attached.id, "Other book").is_err());
        assert!(update_book_name(&connection, 99, "Missing").is_err());
        let result: (String, String, i64, i64, i64) = connection
            .query_row(
                "select name, path, current_pages, total_pages, task_id from books where id = ?1",
                [attached.id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .unwrap();
        assert_eq!(result, ("New title".into(), book().path, 42, 300, 3));
    }

    #[test]
    fn removing_a_book_keeps_other_books_and_its_task() {
        let connection = database();
        let first = insert_book(&connection, 3, &book()).unwrap();
        let second = insert_book(
            &connection,
            3,
            &NewBook {
                name: "Second book".into(),
                path: "C:/Books/second.pdf".into(),
                total_pages: 120,
            },
        )
        .unwrap();
        assert_eq!(remove_book(&connection, first.id).unwrap(), 1);
        assert!(remove_book(&connection, first.id).is_err());
        assert_eq!(
            connection
                .query_row("select id from books", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            second.id
        );
        assert_eq!(
            connection
                .query_row("select count(*) from tasks where id = 3", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            1
        );
    }

    #[test]
    fn paths_include_all_ancestors_and_reject_missing_tasks_and_cycles() {
        let connection = database();
        assert_eq!(task_path(&connection, 3).unwrap(), vec![1, 2, 3]);
        assert_eq!(task_path(&connection, 1).unwrap(), vec![1]);
        assert!(task_path(&connection, 99).is_err());
        connection
            .execute("update tasks set parent_id = 3 where id = 1", [])
            .unwrap();
        assert!(task_path(&connection, 3).is_err());
    }
}
