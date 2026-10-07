use crate::db::DbConnection;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepeatingTask {
    pub id: i64,
    pub name: String,
    pub task_id: i64,
    pub start_date: i64,
    pub days: i64,
    pub completed_dates: Vec<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewRepeatingTask {
    pub name: String,
    pub start_date: i64,
    pub days: i64,
}

fn local_day(connection: &Connection, timestamp: i64) -> Result<i64, String> {
    let day: Option<i64> = connection
        .query_row(
            "select cast(strftime('%s', ?1, 'unixepoch', 'localtime', 'start of day', 'utc') as integer)",
            [timestamp],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    day.ok_or_else(|| "Invalid calendar date".to_string())
}

pub fn insert_repeating_task(
    connection: &Connection,
    task_id: i64,
    repeating: &NewRepeatingTask,
) -> Result<i64, String> {
    let name = repeating.name.trim();
    if name.is_empty() {
        return Err("Repeating task name is required".to_string());
    }
    validate_days(repeating.days)?;
    let start_date = local_day(connection, repeating.start_date)?;
    // Keep the existing schema and reject an additional schedule atomically.
    let inserted = connection
        .execute(
            "insert into repeating_tasks (name, task_id, start_date, days)
             select ?1, ?2, ?3, ?4 where not exists (
                 select 1 from repeating_tasks where task_id = ?2
             )",
            params![name, task_id, start_date, repeating.days],
        )
        .map_err(|e| e.to_string())?;
    if inserted == 0 {
        return Err("This task already has a repeating schedule".to_string());
    }
    Ok(connection.last_insert_rowid())
}

fn validate_days(days: i64) -> Result<(), String> {
    let mut weekdays = Vec::new();
    for day in days.to_string().chars() {
        if !('1'..='7').contains(&day) || weekdays.contains(&day) {
            return Err("Choose distinct weekdays from Monday (1) to Sunday (7)".to_string());
        }
        weekdays.push(day);
    }
    Ok(())
}

fn update_days(
    connection: &Connection,
    repeating_task_id: i64,
    days: i64,
) -> Result<usize, String> {
    validate_days(days)?;
    require_schedule(connection.execute(
        "update repeating_tasks set days = ?1 where id = ?2",
        params![days, repeating_task_id],
    ))
}

#[tauri::command]
pub fn set_repeating_task_days(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    days: i64,
) -> Result<usize, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    update_days(&connection, repeating_task_id, days)
}

fn remove_schedule(connection: &Connection, repeating_task_id: i64) -> Result<usize, String> {
    // The existing foreign key also removes the schedule's completion history.
    require_schedule(connection.execute(
        "delete from repeating_tasks where id = ?1",
        [repeating_task_id],
    ))
}

#[tauri::command]
pub fn delete_repeating_task(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
) -> Result<usize, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    remove_schedule(&connection, repeating_task_id)
}

fn require_schedule(result: rusqlite::Result<usize>) -> Result<usize, String> {
    let changed = result.map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("Repeating schedule no longer exists".to_string());
    }
    Ok(changed)
}

fn load_repeating_tasks(connection: &Connection) -> Result<Vec<RepeatingTask>, String> {
    // Keep the existing schema's repeating_tast_id spelling.
    let mut statement = connection
        .prepare(
            "select r.id, r.name, r.task_id, r.start_date, r.days, h.date
             from repeating_tasks as r
             left join repeating_tasks_history as h on h.repeating_tast_id = r.id
             order by r.name collate nocase, r.id, h.date",
        )
        .map_err(|e| e.to_string())?;
    let mut rows = statement.query([]).map_err(|e| e.to_string())?;
    let mut tasks: Vec<RepeatingTask> = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let id: i64 = row.get(0).map_err(|e| e.to_string())?;
        if tasks.last().map(|task| task.id) != Some(id) {
            tasks.push(RepeatingTask {
                id,
                name: row.get(1).map_err(|e| e.to_string())?,
                task_id: row.get(2).map_err(|e| e.to_string())?,
                start_date: row.get(3).map_err(|e| e.to_string())?,
                days: row.get(4).map_err(|e| e.to_string())?,
                completed_dates: Vec::new(),
            });
        }
        let date: Option<i64> = row.get(5).map_err(|e| e.to_string())?;
        if let Some(date) = date {
            if let Some(task) = tasks.last_mut() {
                task.completed_dates.push(date);
            }
        }
    }
    Ok(tasks)
}

#[tauri::command]
pub fn get_repeating_tasks(db: tauri::State<DbConnection>) -> Result<Vec<RepeatingTask>, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    load_repeating_tasks(&connection)
}

#[tauri::command]
pub fn add_repeating_task(
    db: tauri::State<DbConnection>,
    task_id: i64,
    repeating: NewRepeatingTask,
) -> Result<i64, String> {
    let connection = db.0.lock().map_err(|e| e.to_string())?;
    insert_repeating_task(&connection, task_id, &repeating)
}

fn set_completion(
    connection: &Connection,
    repeating_task_id: i64,
    timestamp: i64,
    completed: bool,
    now: i64,
) -> Result<(), String> {
    let (start_date, days): (i64, i64) = connection
        .query_row(
            "select start_date, days from repeating_tasks where id = ?1",
            [repeating_task_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    let date = local_day(connection, timestamp)?;
    let today = local_day(connection, now)?;
    let weekday: String = connection
        .query_row(
            "select strftime('%w', ?1, 'unixepoch', 'localtime')",
            [date],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    let weekday = if weekday == "0" { "7" } else { &weekday };
    if date < local_day(connection, start_date)? || !days.to_string().contains(weekday) {
        return Err("This task is not scheduled for that date".to_string());
    }
    if date > today {
        return Err("Future dates cannot be completed".to_string());
    }
    if completed {
        // No UNIQUE constraint exists here: serialize writes and make completion idempotent.
        connection
            .execute(
                "insert into repeating_tasks_history (repeating_tast_id, date)
             select ?1, ?2 where not exists (
                 select 1 from repeating_tasks_history where repeating_tast_id = ?1
                 and date(date, 'unixepoch', 'localtime') = date(?2, 'unixepoch', 'localtime')
             )",
                params![repeating_task_id, date],
            )
            .map_err(|e| e.to_string())?;
    } else {
        // Undo also handles existing duplicates or records containing a time of day.
        connection
            .execute(
                "delete from repeating_tasks_history where repeating_tast_id = ?1
             and date(date, 'unixepoch', 'localtime') = date(?2, 'unixepoch', 'localtime')",
                params![repeating_task_id, date],
            )
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_repeating_task_completed(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    date: i64,
    completed: bool,
) -> Result<(), String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let now: i64 = tx
        .query_row("select unixepoch('now')", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    set_completion(&tx, repeating_task_id, date, completed, now)?;
    tx.commit().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn database() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
             CREATE TABLE repeating_tasks (
                 id INTEGER PRIMARY KEY UNIQUE NOT NULL,
                 name TEXT UNIQUE NOT NULL,
                 task_id INTEGER REFERENCES tasks (id) ON DELETE CASCADE NOT NULL,
                 start_date INTEGER NOT NULL,
                 days INTEGER NOT NULL
             );
             CREATE TABLE repeating_tasks_history (
                 id INTEGER PRIMARY KEY UNIQUE NOT NULL,
                 repeating_tast_id INTEGER REFERENCES repeating_tasks (id) ON DELETE CASCADE NOT NULL,
                 date INTEGER NOT NULL
             );
             INSERT INTO tasks (id, name) VALUES (1, 'Exercise'), (2, 'Read');"
        ).unwrap();
        connection
    }

    fn date(connection: &Connection, value: &str) -> i64 {
        // Interpret the fixture as a local date, matching the frontend date picker.
        connection
            .query_row(
                "select cast(strftime('%s', ?1, 'utc') as integer)",
                [value],
                |row| row.get(0),
            )
            .unwrap()
    }

    fn schedule(connection: &Connection, name: &str, days: i64) -> NewRepeatingTask {
        NewRepeatingTask {
            name: name.into(),
            start_date: date(connection, "2026-10-07 12:00:00"),
            days,
        }
    }

    #[test]
    fn loads_each_schedule_with_only_its_own_history() {
        let connection = database();
        assert!(load_repeating_tasks(&connection).unwrap().is_empty());
        let exercise =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let read =
            insert_repeating_task(&connection, 2, &schedule(&connection, "Read", 1234567)).unwrap();
        let wednesday = date(&connection, "2026-10-07");
        let thursday = date(&connection, "2026-10-08");
        set_completion(&connection, exercise, wednesday, true, thursday).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].id, exercise);
        assert_eq!(tasks[0].start_date, wednesday);
        assert_eq!(tasks[0].completed_dates, vec![wednesday]);
        assert_eq!(tasks[1].id, read);
        assert!(tasks[1].completed_dates.is_empty());
    }

    #[test]
    fn rejects_invalid_schedules_and_keeps_existing_constraints() {
        let connection = database();
        for days in [0, -3, 8, 111, 1238] {
            assert!(insert_repeating_task(
                &connection,
                1,
                &schedule(&connection, "Exercise", days)
            )
            .is_err());
        }
        assert!(insert_repeating_task(&connection, 1, &schedule(&connection, "  ", 356)).is_err());
        let mut invalid_date = schedule(&connection, "Exercise", 356);
        invalid_date.start_date = i64::MAX;
        assert!(insert_repeating_task(&connection, 1, &invalid_date).is_err());
        assert!(
            insert_repeating_task(&connection, 99, &schedule(&connection, "Exercise", 356))
                .is_err()
        );
        insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        assert!(
            insert_repeating_task(&connection, 2, &schedule(&connection, "Exercise", 356)).is_err()
        );
    }

    #[test]
    fn each_task_can_only_add_one_schedule_and_can_add_again_after_removal() {
        let connection = database();
        let first =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let error = insert_repeating_task(
            &connection,
            1,
            &schedule(&connection, "Another exercise schedule", 1234567),
        )
        .unwrap_err();
        assert_eq!(error, "This task already has a repeating schedule");
        insert_repeating_task(&connection, 2, &schedule(&connection, "Read", 1234567)).unwrap();
        assert_eq!(load_repeating_tasks(&connection).unwrap().len(), 2);
        remove_schedule(&connection, first).unwrap();
        insert_repeating_task(&connection, 1, &schedule(&connection, "New exercise", 14)).unwrap();
        assert_eq!(load_repeating_tasks(&connection).unwrap().len(), 2);
    }

    #[test]
    fn editing_days_preserves_start_date_and_completion_history_including_legacy_schedules() {
        let connection = database();
        let first =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let wednesday = date(&connection, "2026-10-07");
        set_completion(&connection, first, wednesday, true, wednesday).unwrap();
        // Existing databases may already contain more than one schedule per task.
        connection
            .execute(
                "insert into repeating_tasks (name, task_id, start_date, days) values (?1, 1, ?2, 7)",
                params!["Legacy schedule", wednesday],
            )
            .unwrap();
        let legacy = connection.last_insert_rowid();
        update_days(&connection, first, 15).unwrap();
        update_days(&connection, legacy, 27).unwrap();
        for invalid in [0, -3, 8, 11, 1238] {
            assert!(update_days(&connection, first, invalid).is_err());
        }
        assert!(update_days(&connection, 99, 15).is_err());
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks.len(), 2);
        let edited = tasks.iter().find(|task| task.id == first).unwrap();
        assert_eq!(edited.name, "Exercise");
        assert_eq!(edited.task_id, 1);
        assert_eq!(edited.days, 15);
        assert_eq!(edited.start_date, wednesday);
        assert_eq!(edited.completed_dates, vec![wednesday]);
        assert_eq!(
            tasks.iter().find(|task| task.id == legacy).unwrap().days,
            27
        );
        assert!(insert_repeating_task(&connection, 1, &schedule(&connection, "Third", 1)).is_err());
    }

    #[test]
    fn deleting_schedule_cascades_its_history_and_keeps_other_attachments_and_tasks() {
        let connection = database();
        let first =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let second =
            insert_repeating_task(&connection, 2, &schedule(&connection, "Read", 1234567)).unwrap();
        let wednesday = date(&connection, "2026-10-07");
        set_completion(&connection, first, wednesday, true, wednesday).unwrap();
        set_completion(&connection, second, wednesday, true, wednesday).unwrap();
        assert_eq!(remove_schedule(&connection, first).unwrap(), 1);
        assert!(remove_schedule(&connection, first).is_err());
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].id, second);
        assert_eq!(tasks[0].completed_dates, vec![wednesday]);
        assert_eq!(
            connection
                .query_row("select count(*) from repeating_tasks_history", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            1
        );
        assert_eq!(
            connection
                .query_row("select count(*) from tasks", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
    }

    #[test]
    fn completion_is_idempotent_by_calendar_day_and_undo_removes_old_duplicates() {
        let connection = database();
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let wednesday = date(&connection, "2026-10-07");
        let noon = date(&connection, "2026-10-07 12:00:00");
        let today = date(&connection, "2026-10-08");
        set_completion(&connection, id, noon, true, today).unwrap();
        set_completion(&connection, id, wednesday, true, today).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![wednesday]
        );
        connection
            .execute(
                "insert into repeating_tasks_history (repeating_tast_id, date) values (?1, ?2)",
                params![id, noon],
            )
            .unwrap();
        set_completion(&connection, id, noon, false, today).unwrap();
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completed_dates
            .is_empty());
        set_completion(&connection, id, wednesday, false, today).unwrap();
    }

    #[test]
    fn rejects_dates_before_start_unscheduled_days_and_future_dates() {
        let connection = database();
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let today = date(&connection, "2026-10-08");
        for value in ["2026-10-03", "2026-10-08", "2026-10-09"] {
            assert!(
                set_completion(&connection, id, date(&connection, value), true, today).is_err()
            );
        }
        assert!(set_completion(&connection, 99, today, true, today).is_err());
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completed_dates
            .is_empty());
    }

    #[test]
    fn sunday_is_seven_and_today_can_be_completed() {
        let connection = database();
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 7)).unwrap();
        let sunday = date(&connection, "2026-10-11");
        set_completion(&connection, id, sunday, true, sunday).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![sunday]
        );
    }

    #[test]
    fn deleting_parent_task_cascades_to_schedule_and_history() {
        let connection = database();
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let wednesday = date(&connection, "2026-10-07");
        set_completion(&connection, id, wednesday, true, wednesday).unwrap();
        connection
            .execute("delete from tasks where id = 1", [])
            .unwrap();
        assert!(load_repeating_tasks(&connection).unwrap().is_empty());
        let count: i64 = connection
            .query_row("select count(*) from repeating_tasks_history", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn failed_schedule_insert_rolls_back_a_new_parent_task() {
        let mut connection = database();
        {
            let tx = connection.transaction().unwrap();
            tx.execute("insert into tasks (id, name) values (3, 'New task')", [])
                .unwrap();
            assert!(insert_repeating_task(&tx, 3, &schedule(&tx, "Bad schedule", 0)).is_err());
        }
        let count: i64 = connection
            .query_row("select count(*) from tasks where id = 3", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0);
    }
}
