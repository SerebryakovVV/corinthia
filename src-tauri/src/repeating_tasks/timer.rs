use super::*;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningTimer {
    pub repeating_task_id: i64,
    pub task_id: i64,
    pub name: String,
    pub started_at: i64,
    pub checkpoint_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerState {
    pub timer: Option<RunningTimer>,
    pub tasks: Vec<RepeatingTask>,
    pub now: i64,
}

pub(super) fn running(connection: &Connection) -> Result<Option<RunningTimer>, String> {
    connection.query_row(
        "select running.repeating_task_id, task.task_id, task.name, running.started_at, running.checkpoint_at
         from repeating_task_running_timer running join repeating_tasks task on task.id = running.repeating_task_id
         where singleton = 1",
        [], |row| Ok(RunningTimer { repeating_task_id: row.get(0)?, task_id: row.get(1)?, name: row.get(2)?,
            started_at: row.get(3)?, checkpoint_at: row.get(4)? }),
    ).optional().map_err(|e| e.to_string())
}

pub(super) fn logged_seconds(connection: &Connection, id: i64, date: i64) -> Result<i64, String> {
    connection.query_row(
        "select coalesce(
             (select seconds from repeating_task_time_seconds where repeating_task_id = ?1 and date = ?2),
             (select minutes * 60 from repeating_task_time_entries where repeating_task_id = ?1 and date = ?2), 0)",
        params![id, date], |row| row.get(0),
    ).map_err(|e| e.to_string())
}

// Seconds are authoritative; the old table stays synchronized for older readers.
pub(super) fn write_seconds(
    connection: &Connection,
    id: i64,
    date: i64,
    seconds: i64,
) -> Result<(), String> {
    if !(0..=86400).contains(&seconds) {
        return Err("Logged time must be between 0 and 24 hours per day".into());
    }
    if seconds == 0 {
        connection.execute(
            "delete from repeating_task_time_seconds where repeating_task_id = ?1 and date = ?2", params![id, date],
        ).map_err(|e| e.to_string())?;
    } else {
        connection.execute(
            "insert into repeating_task_time_seconds (repeating_task_id, date, seconds) values (?1, ?2, ?3)
             on conflict(repeating_task_id, date) do update set seconds = excluded.seconds", params![id, date, seconds],
        ).map_err(|e| e.to_string())?;
    }
    if seconds < 60 {
        connection.execute(
            "delete from repeating_task_time_entries where repeating_task_id = ?1 and date = ?2", params![id, date],
        ).map_err(|e| e.to_string())?;
    } else {
        connection.execute(
            "insert into repeating_task_time_entries (repeating_task_id, date, minutes) values (?1, ?2, ?3)
             on conflict(repeating_task_id, date) do update set minutes = excluded.minutes", params![id, date, seconds / 60],
        ).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn scheduled(
    versions: &[ScheduleVersion],
    start: i64,
    connection: &Connection,
    date: i64,
) -> Result<bool, String> {
    let Some(version) = versions.iter().rev().find(|version| version.from <= date) else {
        return Ok(false);
    };
    Ok(date >= start
        && version.schedule.duration_minutes.is_some()
        && includes(connection, &version.schedule, version.from, date)?)
}

fn next_day(connection: &Connection, timestamp: i64) -> Result<i64, String> {
    connection.query_row(
        "select cast(strftime('%s', ?1, 'unixepoch', 'localtime', 'start of day', '+1 day', 'utc') as integer)",
        [timestamp], |row| row.get(0),
    ).map_err(|e| e.to_string())
}

fn clear(connection: &Connection) -> Result<(), String> {
    connection
        .execute(
            "delete from repeating_task_running_timer where singleton = 1",
            [],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub(super) fn checkpoint(connection: &Connection, now: i64) -> Result<(), String> {
    let Some(timer) = running(connection)? else {
        return Ok(());
    };
    // A backwards clock must never move the checkpoint backwards and count time twice.
    if now <= timer.checkpoint_at {
        return Ok(());
    }
    let (start, days) = schedule_record(connection, timer.repeating_task_id)?;
    let versions = load_versions(connection, timer.repeating_task_id, start, days)?;
    let mut cursor = timer.checkpoint_at;
    // Bound recovery from a corrupted or wildly changed clock. Normal UI polling
    // handles one day; restoring even a long-running session remains bounded.
    for _ in 0..3660 {
        if cursor >= now {
            break;
        }
        let date = local_day(connection, cursor)?;
        if !scheduled(&versions, start, connection, date)? {
            return clear(connection);
        }
        let boundary = next_day(connection, cursor)?;
        if boundary <= cursor {
            return Err("Invalid timer calendar boundary".into());
        }
        let end = now.min(boundary);
        let previous = logged_seconds(connection, timer.repeating_task_id, date)?;
        let cap_at = cursor + (86400 - previous);
        let seconds = (previous + end - cursor).min(86400);
        write_seconds(connection, timer.repeating_task_id, date, seconds)?;
        cursor = end;
        // A full ordinary day ends exactly at midnight and can continue into
        // another scheduled day. Stop only when the daily cap is reached earlier.
        if seconds >= 86400 && cap_at < boundary {
            return clear(connection);
        }
    }
    if cursor < now || !scheduled(&versions, start, connection, local_day(connection, now)?)? {
        return clear(connection);
    }
    connection
        .execute(
            "update repeating_task_running_timer set checkpoint_at = ?1 where singleton = 1",
            [cursor],
        )
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub(super) fn state_at(connection: &Connection, now: i64) -> Result<TimerState, String> {
    checkpoint(connection, now)?;
    Ok(TimerState {
        timer: running(connection)?,
        tasks: load_repeating_tasks(connection)?,
        now,
    })
}

pub(super) fn start_at(connection: &Connection, id: i64, now: i64) -> Result<TimerState, String> {
    let (start, days) = schedule_record(connection, id)?;
    let versions = load_versions(connection, id, start, days)?;
    if !scheduled(&versions, start, connection, local_day(connection, now)?)? {
        return Err("This task has no time goal scheduled for today".into());
    }
    let today = local_day(connection, now)?;
    if logged_seconds(connection, id, today)? >= 86400 {
        return Err("The 24-hour time limit for today has been reached".into());
    }
    checkpoint(connection, now)?;
    if logged_seconds(connection, id, today)? >= 86400 {
        return Err("The 24-hour time limit for today has been reached".into());
    }
    if running(connection)?.is_none_or(|timer| timer.repeating_task_id != id) {
        connection.execute(
            "insert into repeating_task_running_timer (singleton, repeating_task_id, started_at, checkpoint_at)
             values (1, ?1, ?2, ?2) on conflict(singleton) do update set
             repeating_task_id = excluded.repeating_task_id, started_at = excluded.started_at, checkpoint_at = excluded.checkpoint_at",
            params![id, now],
        ).map_err(|e| e.to_string())?;
    }
    state_at(connection, now)
}

pub(super) fn pause_at(connection: &Connection, id: i64, now: i64) -> Result<TimerState, String> {
    checkpoint(connection, now)?;
    if running(connection)?.is_some_and(|timer| timer.repeating_task_id == id) {
        clear(connection)?;
    }
    state_at(connection, now)
}

#[tauri::command]
pub fn get_repeating_timer_state(db: tauri::State<DbConnection>) -> Result<TimerState, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let state = state_at(&tx, current_timestamp(&tx)?)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(state)
}

#[tauri::command]
pub fn start_repeating_task_timer(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
) -> Result<TimerState, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let state = start_at(&tx, repeating_task_id, current_timestamp(&tx)?)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(state)
}

#[tauri::command]
pub fn pause_repeating_task_timer(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
) -> Result<TimerState, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let state = pause_at(&tx, repeating_task_id, current_timestamp(&tx)?)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(state)
}
