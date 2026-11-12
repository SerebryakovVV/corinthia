use crate::db::DbConnection;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

pub mod timer;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RepeatFrequency {
    Daily,
    Weekdays,
    Weekly,
    MonthDates,
    Monthly,
    Interval,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct RepeatSchedule {
    pub frequency: RepeatFrequency,
    pub days: Vec<i64>,
    pub month_days: Vec<i64>,
    pub target: i64,
    pub interval: i64,
    pub times_per_day: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_minutes: Option<i64>,
}

impl Default for RepeatSchedule {
    fn default() -> Self {
        Self {
            frequency: RepeatFrequency::Daily,
            days: vec![1, 2, 3, 4, 5],
            month_days: vec![1, 15],
            target: 3,
            interval: 1,
            times_per_day: 1,
            duration_minutes: None,
        }
    }
}

impl RepeatSchedule {
    fn from_legacy_days(days: i64) -> Result<Self, String> {
        validate_days(days)?;
        Ok(Self {
            frequency: RepeatFrequency::Weekdays,
            days: days
                .to_string()
                .chars()
                .map(|day| day.to_digit(10).unwrap() as i64)
                .collect(),
            ..Self::default()
        })
    }

    fn validate(&self) -> Result<(), String> {
        if let Some(minutes) = self.duration_minutes {
            let maximum = match self.frequency {
                RepeatFrequency::Weekly => 7 * 1440,
                RepeatFrequency::Monthly => 31 * 1440,
                _ => 1440,
            };
            if !(1..=maximum).contains(&minutes) {
                return Err(format!("Time goal must be between 1 and {maximum} minutes"));
            }
        }
        if !(1..=365).contains(&self.interval) {
            return Err("Repeat interval must be between 1 and 365".into());
        }
        if !(1..=100).contains(&self.times_per_day) {
            return Err("Daily repetitions must be between 1 and 100".into());
        }
        if !(1..=31).contains(&self.target)
            || (self.frequency == RepeatFrequency::Weekly && self.target > 7)
        {
            return Err("Choose a target within the number of days in the period".into());
        }
        for (values, maximum, required) in [
            (&self.days, 7, self.frequency == RepeatFrequency::Weekdays),
            (
                &self.month_days,
                32,
                self.frequency == RepeatFrequency::MonthDates,
            ),
        ] {
            let mut distinct = values.clone();
            distinct.sort_unstable();
            distinct.dedup();
            if (required && values.is_empty())
                || values.iter().any(|day| !(1..=maximum).contains(day))
                || distinct.len() != values.len()
            {
                return Err("Choose distinct valid calendar days".into());
            }
        }
        Ok(())
    }

    fn legacy_days(&self) -> i64 {
        if self.frequency == RepeatFrequency::Weekdays {
            let mut days = self.days.clone();
            days.sort_unstable();
            days.iter().fold(0, |number, day| number * 10 + day)
        } else {
            1234567
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleVersion {
    pub from: i64,
    pub schedule: RepeatSchedule,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionCount {
    pub date: i64,
    pub count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeEntry {
    pub date: i64,
    pub minutes: i64,
    pub seconds: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepeatingTask {
    pub id: i64,
    pub name: String,
    pub task_id: i64,
    pub start_date: i64,
    pub days: i64,
    pub completed_dates: Vec<i64>,
    pub schedule: RepeatSchedule,
    pub schedule_versions: Vec<ScheduleVersion>,
    pub completion_counts: Vec<CompletionCount>,
    pub time_entries: Vec<TimeEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewRepeatingTask {
    pub name: String,
    pub start_date: i64,
    #[serde(default = "default_legacy_days")]
    pub days: i64,
    #[serde(default)]
    pub schedule: Option<RepeatSchedule>,
}

fn default_legacy_days() -> i64 {
    1234567
}

/// Extend existing databases without changing or discarding legacy history rows.
pub fn migrate_repeating_tasks(connection: &Connection) -> Result<(), String> {
    let tx = connection
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS repeating_task_schedule_versions (
             repeating_task_id INTEGER NOT NULL REFERENCES repeating_tasks(id) ON DELETE CASCADE,
             from_date INTEGER NOT NULL,
             schedule_json TEXT NOT NULL,
             PRIMARY KEY (repeating_task_id, from_date)
         );
         CREATE TABLE IF NOT EXISTS repeating_task_completion_counts (
             repeating_task_id INTEGER NOT NULL REFERENCES repeating_tasks(id) ON DELETE CASCADE,
             date INTEGER NOT NULL,
             count INTEGER NOT NULL CHECK (count BETWEEN 1 AND 100),
             PRIMARY KEY (repeating_task_id, date)
         );
         CREATE TABLE IF NOT EXISTS repeating_task_time_entries (
             repeating_task_id INTEGER NOT NULL REFERENCES repeating_tasks(id) ON DELETE CASCADE,
             date INTEGER NOT NULL,
             minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
             PRIMARY KEY (repeating_task_id, date)
         );
         CREATE TABLE IF NOT EXISTS repeating_task_time_seconds (
             repeating_task_id INTEGER NOT NULL REFERENCES repeating_tasks(id) ON DELETE CASCADE,
             date INTEGER NOT NULL,
             seconds INTEGER NOT NULL CHECK (seconds BETWEEN 1 AND 86400),
             PRIMARY KEY (repeating_task_id, date)
         );
         INSERT OR IGNORE INTO repeating_task_time_seconds (repeating_task_id, date, seconds)
             SELECT repeating_task_id, date, minutes * 60 FROM repeating_task_time_entries;
         CREATE TABLE IF NOT EXISTS repeating_task_running_timer (
             singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
             repeating_task_id INTEGER NOT NULL REFERENCES repeating_tasks(id) ON DELETE CASCADE,
             started_at INTEGER NOT NULL,
             checkpoint_at INTEGER NOT NULL
         );",
    )
    .map_err(|e| e.to_string())?;
    let legacy = {
        let mut statement = tx
            .prepare("select id, start_date, days from repeating_tasks")
            .map_err(|e| e.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?
    };
    for (id, start, days) in legacy {
        ensure_initial_version(&tx, id, start, days)?;
    }
    // Legacy duplicate check-ins represent one completed day, not multiple repetitions.
    tx.execute(
        "insert or ignore into repeating_task_completion_counts (repeating_task_id, date, count)
         select repeating_tast_id,
                cast(strftime('%s', date, 'unixepoch', 'localtime', 'start of day', 'utc') as integer), 1
         from repeating_tasks_history
         where strftime('%s', date, 'unixepoch', 'localtime', 'start of day', 'utc') is not null
         group by repeating_tast_id, date(date, 'unixepoch', 'localtime')", []
    ).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

fn ensure_initial_version(
    connection: &Connection,
    id: i64,
    start: i64,
    days: i64,
) -> Result<(), String> {
    let exists: bool = connection.query_row(
        "select exists(select 1 from repeating_task_schedule_versions where repeating_task_id = ?1)",
        [id], |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    if !exists {
        let schedule = RepeatSchedule::from_legacy_days(days)?;
        save_version(connection, id, local_day(connection, start)?, &schedule)?;
    }
    Ok(())
}

fn save_version(
    connection: &Connection,
    id: i64,
    from: i64,
    schedule: &RepeatSchedule,
) -> Result<(), String> {
    let json = serde_json::to_string(schedule).map_err(|e| e.to_string())?;
    connection.execute(
        "insert into repeating_task_schedule_versions (repeating_task_id, from_date, schedule_json)
         values (?1, ?2, ?3) on conflict(repeating_task_id, from_date)
         do update set schedule_json = excluded.schedule_json",
        params![id, from, json],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

fn load_versions(
    connection: &Connection,
    id: i64,
    start: i64,
    days: i64,
) -> Result<Vec<ScheduleVersion>, String> {
    ensure_initial_version(connection, id, start, days)?;
    let mut statement = connection
        .prepare(
            "select from_date, schedule_json from repeating_task_schedule_versions
         where repeating_task_id = ?1 order by from_date",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    rows.map(|row| {
        let (from, json) = row.map_err(|e| e.to_string())?;
        Ok(ScheduleVersion {
            from,
            schedule: serde_json::from_str(&json).map_err(|e| e.to_string())?,
        })
    })
    .collect()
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
    let schedule = match &repeating.schedule {
        Some(schedule) => schedule.clone(),
        None => RepeatSchedule::from_legacy_days(repeating.days)?,
    };
    schedule.validate()?;
    let start_date = local_day(connection, repeating.start_date)?;
    // Keep the existing schema and reject an additional schedule atomically.
    let inserted = connection
        .execute(
            "insert into repeating_tasks (name, task_id, start_date, days)
             select ?1, ?2, ?3, ?4 where not exists (
                 select 1 from repeating_tasks where task_id = ?2
             )",
            params![name, task_id, start_date, schedule.legacy_days()],
        )
        .map_err(|e| e.to_string())?;
    if inserted == 0 {
        return Err("This task already has a repeating schedule".to_string());
    }
    let id = connection.last_insert_rowid();
    save_version(connection, id, start_date, &schedule)?;
    Ok(id)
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
    update_schedule(
        connection,
        repeating_task_id,
        &RepeatSchedule::from_legacy_days(days)?,
        current_timestamp(connection)?,
    )
}

fn current_timestamp(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row("select unixepoch('now')", [], |row| row.get(0))
        .map_err(|e| e.to_string())
}

fn update_schedule(
    connection: &Connection,
    id: i64,
    schedule: &RepeatSchedule,
    now: i64,
) -> Result<usize, String> {
    schedule.validate()?;
    let (start, days) = schedule_record(connection, id)?;
    let versions = load_versions(connection, id, start, days)?;
    let tomorrow: i64 = connection.query_row(
        "select cast(strftime('%s', ?1, 'unixepoch', 'localtime', 'start of day', '+1 day', 'utc') as integer)",
        [now], |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    let from = tomorrow.max(local_day(connection, start)?);
    let active = versions.iter().rev().find(|version| version.from < from);
    if active.map(|version| &version.schedule) == Some(schedule) {
        // Cancelling a pending edit keeps the active recurrence anchor and quota period intact.
        connection
            .execute(
                "delete from repeating_task_schedule_versions where repeating_task_id = ?1 and from_date >= ?2",
                params![id, from],
            )
            .map_err(|e| e.to_string())?;
    } else if versions.last().map(|version| &version.schedule) == Some(schedule) {
        return Ok(1);
    } else {
        save_version(connection, id, from, schedule)?;
    }
    require_schedule(connection.execute(
        "update repeating_tasks set days = ?1 where id = ?2",
        params![schedule.legacy_days(), id],
    ))
}

#[tauri::command]
pub fn set_repeating_task_schedule(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    schedule: RepeatSchedule,
) -> Result<usize, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let result = update_schedule(&tx, repeating_task_id, &schedule, current_timestamp(&tx)?)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub fn set_repeating_task_days(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    days: i64,
) -> Result<usize, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let result = update_days(&tx, repeating_task_id, days)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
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
    let mut statement = connection
        .prepare(
            "select id, name, task_id, start_date, days from repeating_tasks
             order by name collate nocase, id",
        )
        .map_err(|e| e.to_string())?;
    let mut rows = statement.query([]).map_err(|e| e.to_string())?;
    let mut tasks: Vec<RepeatingTask> = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let id: i64 = row.get(0).map_err(|e| e.to_string())?;
        let start: i64 = row.get(3).map_err(|e| e.to_string())?;
        let days: i64 = row.get(4).map_err(|e| e.to_string())?;
        let versions = load_versions(connection, id, start, days)?;
        let mut count_statement = connection.prepare(
            "select date, count from repeating_task_completion_counts where repeating_task_id = ?1 order by date"
        ).map_err(|e| e.to_string())?;
        let counts = count_statement
            .query_map([id], |row| {
                Ok(CompletionCount {
                    date: row.get(0)?,
                    count: row.get(1)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
        let mut completed_dates = Vec::new();
        for count in &counts {
            if let Some(version) = versions
                .iter()
                .rev()
                .find(|version| version.from <= count.date)
            {
                if version.schedule.duration_minutes.is_none()
                    && count.count >= version.schedule.times_per_day
                {
                    completed_dates.push(count.date);
                }
            }
        }
        let mut time_statement = connection.prepare(
            "select date, seconds from repeating_task_time_seconds where repeating_task_id = ?1
             union all select date, minutes * 60 from repeating_task_time_entries legacy
             where repeating_task_id = ?1 and not exists (
                 select 1 from repeating_task_time_seconds precise
                 where precise.repeating_task_id = legacy.repeating_task_id and precise.date = legacy.date
             ) order by date"
        ).map_err(|e| e.to_string())?;
        let time_entries = time_statement
            .query_map([id], |row| {
                Ok(TimeEntry {
                    date: row.get(0)?,
                    minutes: row.get::<_, i64>(1)? / 60,
                    seconds: row.get(1)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;
        for entry in &time_entries {
            if let Some(version) = versions
                .iter()
                .rev()
                .find(|version| version.from <= entry.date)
            {
                if !matches!(
                    version.schedule.frequency,
                    RepeatFrequency::Weekly | RepeatFrequency::Monthly
                ) && version
                    .schedule
                    .duration_minutes
                    .is_some_and(|target| entry.minutes >= target)
                {
                    completed_dates.push(entry.date);
                }
            }
        }
        completed_dates.sort_unstable();
        tasks.push(RepeatingTask {
            id,
            name: row.get(1).map_err(|e| e.to_string())?,
            task_id: row.get(2).map_err(|e| e.to_string())?,
            start_date: start,
            days,
            completed_dates,
            schedule: versions.last().unwrap().schedule.clone(),
            schedule_versions: versions,
            completion_counts: counts,
            time_entries,
        });
    }
    Ok(tasks)
}

#[tauri::command]
pub fn get_repeating_tasks(db: tauri::State<DbConnection>) -> Result<Vec<RepeatingTask>, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    timer::checkpoint(&tx, current_timestamp(&tx)?)?;
    let tasks = load_repeating_tasks(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(tasks)
}

#[tauri::command]
pub fn add_repeating_task(
    db: tauri::State<DbConnection>,
    task_id: i64,
    repeating: NewRepeatingTask,
) -> Result<i64, String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    let id = insert_repeating_task(&tx, task_id, &repeating)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(id)
}

fn set_completion(
    connection: &Connection,
    repeating_task_id: i64,
    timestamp: i64,
    completed: bool,
    now: i64,
) -> Result<(), String> {
    let (start, days) = schedule_record(connection, repeating_task_id)?;
    let date = local_day(connection, timestamp)?;
    let versions = load_versions(connection, repeating_task_id, start, days)?;
    let count = if completed {
        versions
            .iter()
            .rev()
            .find(|version| version.from <= date)
            .map(|version| version.schedule.times_per_day)
            .unwrap_or(1)
    } else {
        0
    };
    set_count(connection, repeating_task_id, date, count, now)
}

fn schedule_record(connection: &Connection, id: i64) -> Result<(i64, i64), String> {
    connection
        .query_row(
            "select start_date, days from repeating_tasks where id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Repeating schedule no longer exists".into())
}

struct CalendarDay {
    ordinal: i64,
    year: i64,
    month: i64,
    day: i64,
    weekday: i64,
    last_day: i64,
}

fn calendar_day(connection: &Connection, timestamp: i64) -> Result<CalendarDay, String> {
    connection.query_row(
        "select cast(julianday(date(?1, 'unixepoch', 'localtime')) as integer),
                cast(strftime('%Y', ?1, 'unixepoch', 'localtime') as integer),
                cast(strftime('%m', ?1, 'unixepoch', 'localtime') as integer),
                cast(strftime('%d', ?1, 'unixepoch', 'localtime') as integer),
                cast(strftime('%w', ?1, 'unixepoch', 'localtime') as integer),
                cast(strftime('%d', ?1, 'unixepoch', 'localtime', 'start of month', '+1 month', '-1 day') as integer)",
        [timestamp], |row| {
            let weekday: i64 = row.get(4)?;
            Ok(CalendarDay { ordinal: row.get(0)?, year: row.get(1)?, month: row.get(2)?, day: row.get(3)?,
                weekday: if weekday == 0 { 7 } else { weekday }, last_day: row.get(5)? })
        },
    ).map_err(|e| e.to_string())
}

fn includes(
    connection: &Connection,
    schedule: &RepeatSchedule,
    anchor: i64,
    date: i64,
) -> Result<bool, String> {
    if date < anchor {
        return Ok(false);
    }
    let anchor = calendar_day(connection, anchor)?;
    let date = calendar_day(connection, date)?;
    let weeks = ((date.ordinal - date.weekday) - (anchor.ordinal - anchor.weekday)) / 7;
    let months = (date.year - anchor.year) * 12 + date.month - anchor.month;
    Ok(match schedule.frequency {
        RepeatFrequency::Daily => true,
        RepeatFrequency::Weekdays => {
            weeks % schedule.interval == 0 && schedule.days.contains(&date.weekday)
        }
        RepeatFrequency::Weekly => weeks % schedule.interval == 0,
        RepeatFrequency::MonthDates => {
            months % schedule.interval == 0
                && (schedule.month_days.contains(&date.day)
                    || (schedule.month_days.contains(&32) && date.day == date.last_day))
        }
        RepeatFrequency::Monthly => months % schedule.interval == 0,
        RepeatFrequency::Interval => (date.ordinal - anchor.ordinal) % schedule.interval == 0,
    })
}

fn set_count(
    connection: &Connection,
    id: i64,
    timestamp: i64,
    count: i64,
    now: i64,
) -> Result<(), String> {
    let (start, days) = schedule_record(connection, id)?;
    let date = local_day(connection, timestamp)?;
    if date > local_day(connection, now)? {
        return Err("Future dates cannot be completed".into());
    }
    let versions = load_versions(connection, id, start, days)?;
    let version = versions.iter().rev().find(|version| version.from <= date);
    if version.is_some_and(|version| version.schedule.duration_minutes.is_some()) {
        return Err("Log time for this schedule instead of check-ins".into());
    }
    let scheduled = match version {
        Some(version) => {
            date >= local_day(connection, start)?
                && includes(connection, &version.schedule, version.from, date)?
        }
        None => false,
    };
    if scheduled {
        if !(0..=version.unwrap().schedule.times_per_day).contains(&count) {
            return Err("Completion count must be within the daily repetition target".into());
        }
    } else {
        let existing: i64 = connection
            .query_row(
                "select count from repeating_task_completion_counts where repeating_task_id = ?1 and date = ?2",
                params![id, date],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(0);
        // Legacy history may predate the start or fall outside the migrated weekdays.
        // Let users undo that progress without creating or increasing unscheduled entries.
        if existing == 0 || !(0..=existing).contains(&count) {
            return Err("This task is not scheduled for that date".into());
        }
    }
    // Keep legacy history usable while the new table stores a single count per local day.
    connection
        .execute(
            "delete from repeating_tasks_history where repeating_tast_id = ?1
         and date(date, 'unixepoch', 'localtime') = date(?2, 'unixepoch', 'localtime')",
            params![id, date],
        )
        .map_err(|e| e.to_string())?;
    if count > 0 {
        connection.execute(
            "insert into repeating_task_completion_counts (repeating_task_id, date, count) values (?1, ?2, ?3)
             on conflict(repeating_task_id, date) do update set count = excluded.count",
            params![id, date, count],
        ).map_err(|e| e.to_string())?;
        connection
            .execute(
                "insert into repeating_tasks_history (repeating_tast_id, date) values (?1, ?2)",
                params![id, date],
            )
            .map_err(|e| e.to_string())?;
    } else {
        connection.execute("delete from repeating_task_completion_counts where repeating_task_id = ?1 and date = ?2",
            params![id, date]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn set_minutes(
    connection: &Connection,
    id: i64,
    timestamp: i64,
    minutes: i64,
    now: i64,
) -> Result<(), String> {
    if !(0..=1440).contains(&minutes) {
        return Err("Logged time must be between 0 and 1440 minutes per day".into());
    }
    if timer::running(connection)?.is_some_and(|timer| timer.repeating_task_id == id) {
        return Err("Pause the timer before adjusting logged time".into());
    }
    let (start, days) = schedule_record(connection, id)?;
    let date = local_day(connection, timestamp)?;
    if date > local_day(connection, now)? {
        return Err("Time cannot be logged for future dates".into());
    }
    let versions = load_versions(connection, id, start, days)?;
    let version = versions.iter().rev().find(|version| version.from <= date);
    let scheduled = match version {
        Some(version) => {
            version.schedule.duration_minutes.is_some()
                && date >= local_day(connection, start)?
                && includes(connection, &version.schedule, version.from, date)?
        }
        None => false,
    };
    if !scheduled {
        let existing = timer::logged_seconds(connection, id, date)?;
        // A pending revision can leave entries on dates which are no longer scheduled.
        // Preserve those entries while allowing their total to be reduced or cleared.
        if existing == 0 || minutes * 60 > existing {
            return Err("This task has no time goal scheduled for that date".into());
        }
    }
    timer::write_seconds(connection, id, date, minutes * 60)
}

#[tauri::command]
pub fn set_repeating_task_minutes(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    date: i64,
    minutes: i64,
) -> Result<(), String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    set_minutes(
        &tx,
        repeating_task_id,
        date,
        minutes,
        current_timestamp(&tx)?,
    )?;
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_repeating_task_count(
    db: tauri::State<DbConnection>,
    repeating_task_id: i64,
    date: i64,
    count: i64,
) -> Result<(), String> {
    let mut connection = db.0.lock().map_err(|e| e.to_string())?;
    let tx = connection.transaction().map_err(|e| e.to_string())?;
    set_count(&tx, repeating_task_id, date, count, current_timestamp(&tx)?)?;
    tx.commit().map_err(|e| e.to_string())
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

    fn legacy_database() -> Connection {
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

    fn database() -> Connection {
        let connection = legacy_database();
        migrate_repeating_tasks(&connection).unwrap();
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
            schedule: None,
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

    #[test]
    fn migration_preserves_legacy_history_collapses_duplicates_and_is_idempotent() {
        let connection = legacy_database();
        let start = date(&connection, "2026-10-07");
        let noon = date(&connection, "2026-10-07 12:00:00");
        connection.execute("insert into repeating_tasks (id, name, task_id, start_date, days) values (1, 'Exercise', 1, ?1, 356)", [start]).unwrap();
        for timestamp in [start, noon] {
            connection
                .execute(
                    "insert into repeating_tasks_history (repeating_tast_id, date) values (1, ?1)",
                    [timestamp],
                )
                .unwrap();
        }
        migrate_repeating_tasks(&connection).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].schedule.days, vec![3, 5, 6]);
        assert_eq!(tasks[0].schedule_versions.len(), 1);
        assert_eq!(tasks[0].schedule_versions[0].from, start);
        assert_eq!(tasks[0].completion_counts.len(), 1);
        assert_eq!(tasks[0].completion_counts[0].count, 1);
        assert_eq!(tasks[0].completed_dates, vec![start]);
        assert_eq!(
            connection
                .query_row("select count(*) from repeating_tasks_history", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            2
        );
        set_count(&connection, 1, start, 0, start).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completion_counts
            .is_empty());
    }

    #[test]
    fn schedule_revisions_preserve_today_and_past_and_replace_only_the_pending_revision() {
        let connection = database();
        let start = date(&connection, "2026-10-07");
        let tomorrow = date(&connection, "2026-10-08");
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        set_count(&connection, id, start, 1, start).unwrap();
        let changed = RepeatSchedule {
            frequency: RepeatFrequency::Daily,
            times_per_day: 3,
            ..RepeatSchedule::default()
        };
        update_schedule(&connection, id, &changed, start).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].schedule, changed);
        assert_eq!(tasks[0].schedule_versions.len(), 2);
        assert_eq!(tasks[0].schedule_versions[1].from, tomorrow);
        assert_eq!(tasks[0].completed_dates, vec![start]);
        // A revision cannot retroactively raise today's repetition target.
        assert!(set_count(&connection, id, start, 2, tomorrow).is_err());
        set_count(&connection, id, tomorrow, 2, tomorrow).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![start]
        );
        set_count(&connection, id, tomorrow, 3, tomorrow).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![start, tomorrow]
        );
        let replacement = RepeatSchedule {
            frequency: RepeatFrequency::Interval,
            interval: 2,
            times_per_day: 2,
            ..RepeatSchedule::default()
        };
        update_schedule(&connection, id, &replacement, start).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].schedule_versions.len(), 2);
        assert_eq!(tasks[0].schedule_versions[1].schedule, replacement);
        // Existing counts are preserved even when editing a pending revision.
        assert_eq!(tasks[0].completion_counts[1].count, 3);
    }

    #[test]
    fn revision_before_a_future_start_applies_from_the_start_date() {
        let connection = database();
        let mut repeating = schedule(&connection, "Exercise", 356);
        repeating.start_date = date(&connection, "2026-11-01");
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        update_schedule(
            &connection,
            id,
            &RepeatSchedule::default(),
            date(&connection, "2026-10-07"),
        )
        .unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].schedule_versions.len(), 1);
        assert_eq!(tasks[0].schedule_versions[0].from, repeating.start_date);
    }

    #[test]
    fn calendar_schedules_handle_week_boundaries_short_months_last_day_and_intervals() {
        let connection = database();
        let anchor = date(&connection, "2026-12-30"); // Wednesday.
        let weekdays = RepeatSchedule {
            frequency: RepeatFrequency::Weekdays,
            days: vec![1, 3],
            interval: 2,
            ..RepeatSchedule::default()
        };
        assert!(includes(&connection, &weekdays, anchor, anchor).unwrap());
        assert!(!includes(
            &connection,
            &weekdays,
            anchor,
            date(&connection, "2027-01-04")
        )
        .unwrap());
        assert!(includes(
            &connection,
            &weekdays,
            anchor,
            date(&connection, "2027-01-11")
        )
        .unwrap());
        let mut month_dates = RepeatSchedule {
            frequency: RepeatFrequency::MonthDates,
            month_days: vec![31, 32],
            ..RepeatSchedule::default()
        };
        let january = date(&connection, "2028-01-01");
        assert!(includes(
            &connection,
            &month_dates,
            january,
            date(&connection, "2028-02-29")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &month_dates,
            january,
            date(&connection, "2028-02-28")
        )
        .unwrap());
        month_dates.month_days = vec![31];
        assert!(!includes(
            &connection,
            &month_dates,
            january,
            date(&connection, "2028-02-29")
        )
        .unwrap());
        month_dates.interval = 2;
        assert!(includes(
            &connection,
            &month_dates,
            january,
            date(&connection, "2028-03-31")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &month_dates,
            january,
            date(&connection, "2028-04-30")
        )
        .unwrap());
        let interval = RepeatSchedule {
            frequency: RepeatFrequency::Interval,
            interval: 3,
            ..RepeatSchedule::default()
        };
        assert!(includes(
            &connection,
            &interval,
            anchor,
            date(&connection, "2027-01-02")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &interval,
            anchor,
            date(&connection, "2027-01-01")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &interval,
            anchor,
            date(&connection, "2026-12-29")
        )
        .unwrap());
    }

    #[test]
    fn quotas_allow_any_day_in_active_calendar_periods() {
        let connection = database();
        let anchor = date(&connection, "2026-10-07");
        let weekly = RepeatSchedule {
            frequency: RepeatFrequency::Weekly,
            target: 7,
            interval: 2,
            ..RepeatSchedule::default()
        };
        assert!(includes(
            &connection,
            &weekly,
            anchor,
            date(&connection, "2026-10-11")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &weekly,
            anchor,
            date(&connection, "2026-10-12")
        )
        .unwrap());
        assert!(includes(
            &connection,
            &weekly,
            anchor,
            date(&connection, "2026-10-19")
        )
        .unwrap());
        let monthly = RepeatSchedule {
            frequency: RepeatFrequency::Monthly,
            target: 31,
            interval: 2,
            ..RepeatSchedule::default()
        };
        assert!(includes(
            &connection,
            &monthly,
            anchor,
            date(&connection, "2026-10-31")
        )
        .unwrap());
        assert!(!includes(
            &connection,
            &monthly,
            anchor,
            date(&connection, "2026-11-01")
        )
        .unwrap());
        assert!(includes(
            &connection,
            &monthly,
            anchor,
            date(&connection, "2026-12-01")
        )
        .unwrap());
    }

    #[test]
    fn daily_counts_are_durable_idempotent_bounded_and_boolean_completion_remains_compatible() {
        let connection = database();
        let mut repeating = schedule(&connection, "Exercise", 1234567);
        repeating.schedule = Some(RepeatSchedule {
            times_per_day: 3,
            ..RepeatSchedule::default()
        });
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        let today = date(&connection, "2026-10-07");
        let noon = date(&connection, "2026-10-07 12:00:00");
        set_count(&connection, id, noon, 2, today).unwrap();
        set_count(&connection, id, today, 2, today).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].completion_counts.len(), 1);
        assert_eq!(tasks[0].completion_counts[0].count, 2);
        assert!(tasks[0].completed_dates.is_empty());
        for count in [-1, 4, 101] {
            assert!(set_count(&connection, id, today, count, today).is_err());
        }
        assert!(set_count(&connection, id, date(&connection, "2026-10-08"), 1, today).is_err());
        set_completion(&connection, id, today, true, today).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completion_counts[0].count,
            3
        );
        set_completion(&connection, id, today, false, today).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completion_counts
            .is_empty());
    }

    #[test]
    fn invalid_rich_schedules_are_rejected_without_creating_rows() {
        let connection = database();
        let invalid = vec![
            RepeatSchedule {
                interval: 0,
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                interval: 366,
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                times_per_day: 0,
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                times_per_day: 101,
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                frequency: RepeatFrequency::Weekly,
                target: 8,
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                frequency: RepeatFrequency::Weekdays,
                days: vec![],
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                frequency: RepeatFrequency::Weekdays,
                days: vec![2, 2],
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                frequency: RepeatFrequency::MonthDates,
                month_days: vec![33],
                ..RepeatSchedule::default()
            },
            RepeatSchedule {
                frequency: RepeatFrequency::MonthDates,
                month_days: vec![],
                ..RepeatSchedule::default()
            },
        ];
        for invalid_schedule in invalid {
            let mut repeating = schedule(&connection, "Exercise", 1234567);
            repeating.schedule = Some(invalid_schedule);
            assert!(insert_repeating_task(&connection, 1, &repeating).is_err());
        }
        assert!(load_repeating_tasks(&connection).unwrap().is_empty());
    }

    #[test]
    fn new_tables_cascade_when_a_repeating_task_is_removed() {
        let connection = database();
        let id =
            insert_repeating_task(&connection, 1, &schedule(&connection, "Exercise", 356)).unwrap();
        let today = date(&connection, "2026-10-07");
        set_count(&connection, id, today, 1, today).unwrap();
        update_schedule(&connection, id, &RepeatSchedule::default(), today).unwrap();
        remove_schedule(&connection, id).unwrap();
        for table in [
            "repeating_task_schedule_versions",
            "repeating_task_completion_counts",
            "repeating_task_time_entries",
        ] {
            assert_eq!(
                connection
                    .query_row(&format!("select count(*) from {table}"), [], |row| row
                        .get::<_, i64>(0))
                    .unwrap(),
                0
            );
        }
    }

    #[test]
    fn schedule_wire_format_matches_the_frontend_contract() {
        let repeating: NewRepeatingTask = serde_json::from_str(r#"{
            "name":"Exercise", "startDate":1791306000,
            "schedule":{"frequency":"month_dates","days":[],"monthDays":[1,32],"target":3,"interval":2,"timesPerDay":4}
        }"#).unwrap();
        let rich = repeating.schedule.unwrap();
        rich.validate().unwrap();
        assert_eq!(rich.frequency, RepeatFrequency::MonthDates);
        assert_eq!(rich.times_per_day, 4);
        let json = serde_json::to_value(rich).unwrap();
        assert_eq!(json["monthDays"], serde_json::json!([1, 32]));
        assert_eq!(json["timesPerDay"], 4);
        assert_eq!(json["frequency"], "month_dates");
    }

    #[test]
    fn undo_can_reduce_imported_unscheduled_history_without_adding_new_progress() {
        let connection = legacy_database();
        let start = date(&connection, "2026-10-07");
        let before_start = date(&connection, "2026-10-06");
        let unscheduled = date(&connection, "2026-10-08");
        connection.execute("insert into repeating_tasks (id, name, task_id, start_date, days) values (1, 'Exercise', 1, ?1, 3)", [start]).unwrap();
        for day in [before_start, unscheduled] {
            connection
                .execute(
                    "insert into repeating_tasks_history (repeating_tast_id, date) values (1, ?1)",
                    [day],
                )
                .unwrap();
        }
        migrate_repeating_tasks(&connection).unwrap();
        for day in [before_start, unscheduled] {
            assert!(set_count(&connection, 1, day, 2, unscheduled).is_err());
            assert!(set_count(&connection, 1, day, -1, unscheduled).is_err());
            set_count(&connection, 1, day, 1, unscheduled).unwrap();
            set_completion(&connection, 1, day, false, unscheduled).unwrap();
            assert!(set_count(&connection, 1, day, 1, unscheduled).is_err());
        }
        migrate_repeating_tasks(&connection).unwrap();
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completion_counts
            .is_empty());
        // Rich counts on an unscheduled historical date can also be reduced in steps.
        connection.execute("insert into repeating_task_completion_counts (repeating_task_id, date, count) values (1, ?1, 3)", [unscheduled]).unwrap();
        set_count(&connection, 1, unscheduled, 2, unscheduled).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completion_counts[0].count,
            2
        );
        assert!(set_count(&connection, 1, unscheduled, 3, unscheduled).is_err());
        set_count(&connection, 1, unscheduled, 0, unscheduled).unwrap();
    }

    #[test]
    fn reverting_a_pending_revision_keeps_the_original_interval_and_quota_anchors() {
        for frequency in [
            RepeatFrequency::Interval,
            RepeatFrequency::Weekly,
            RepeatFrequency::Monthly,
        ] {
            let connection = database();
            let mut repeating = schedule(&connection, "Exercise", 1234567);
            let original = RepeatSchedule {
                frequency,
                interval: 3,
                target: 3,
                ..RepeatSchedule::default()
            };
            repeating.schedule = Some(original.clone());
            let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
            let today = date(&connection, "2026-10-08");
            let start = date(&connection, "2026-10-07");
            update_schedule(&connection, id, &RepeatSchedule::default(), today).unwrap();
            assert_eq!(
                load_repeating_tasks(&connection).unwrap()[0]
                    .schedule_versions
                    .len(),
                2
            );
            update_schedule(&connection, id, &original, today).unwrap();
            let tasks = load_repeating_tasks(&connection).unwrap();
            assert_eq!(tasks[0].schedule_versions.len(), 1);
            assert_eq!(tasks[0].schedule_versions[0].from, start);
            assert_eq!(tasks[0].schedule, original);
            assert_eq!(tasks[0].days, original.legacy_days());
            if original.frequency == RepeatFrequency::Interval {
                assert!(includes(
                    &connection,
                    &tasks[0].schedule,
                    start,
                    date(&connection, "2026-10-10")
                )
                .unwrap());
            }
        }
    }

    #[test]
    fn time_goals_persist_daily_totals_without_creating_check_ins() {
        let connection = database();
        let mut repeating = schedule(&connection, "Exercise", 57);
        repeating.schedule = Some(RepeatSchedule {
            frequency: RepeatFrequency::Weekdays,
            days: vec![5, 7],
            duration_minutes: Some(40),
            ..RepeatSchedule::default()
        });
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        let friday = date(&connection, "2026-10-09");
        let sunday = date(&connection, "2026-10-11");
        let saturday = date(&connection, "2026-10-10");
        set_minutes(&connection, id, friday + 3600, 25, sunday).unwrap();
        set_minutes(&connection, id, friday, 25, sunday).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].time_entries.len(), 1);
        assert_eq!(tasks[0].time_entries[0].date, friday);
        assert_eq!(tasks[0].time_entries[0].minutes, 25);
        assert!(tasks[0].completed_dates.is_empty());
        assert!(tasks[0].completion_counts.is_empty());
        assert!(set_minutes(&connection, id, saturday, 10, sunday).is_err());
        assert!(set_minutes(&connection, id, sunday, 10, friday).is_err());
        assert!(set_count(&connection, id, friday, 1, sunday).is_err());
        assert!(set_completion(&connection, id, friday, true, sunday).is_err());
        for invalid in [-1, 1441] {
            assert!(set_minutes(&connection, id, friday, invalid, sunday).is_err());
        }
        set_minutes(&connection, id, friday, 45, sunday).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![friday]
        );
        set_minutes(&connection, id, sunday, 40, sunday).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![friday, sunday]
        );
        set_minutes(&connection, id, friday, 0, sunday).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0]
                .time_entries
                .len(),
            1
        );
        assert_eq!(
            connection
                .query_row("select count(*) from repeating_tasks_history", [], |row| {
                    row.get::<_, i64>(0)
                })
                .unwrap(),
            0
        );
        remove_schedule(&connection, id).unwrap();
        assert_eq!(
            connection
                .query_row(
                    "select count(*) from repeating_task_time_entries",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            0
        );
    }

    #[test]
    fn period_time_goals_keep_each_days_time_and_do_not_count_check_ins() {
        let connection = database();
        let mut repeating = schedule(&connection, "Study", 1234567);
        repeating.schedule = Some(RepeatSchedule {
            frequency: RepeatFrequency::Weekly,
            duration_minutes: Some(360),
            ..RepeatSchedule::default()
        });
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        let start = date(&connection, "2026-10-07");
        let next = date(&connection, "2026-10-08");
        set_minutes(&connection, id, start, 120, next).unwrap();
        set_minutes(&connection, id, next, 240, next).unwrap();
        // Imported check-in rows on a time goal must not mark dates complete.
        connection.execute("insert into repeating_task_completion_counts (repeating_task_id, date, count) values (?1, ?2, 1)", params![id, start]).unwrap();
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(
            tasks[0]
                .time_entries
                .iter()
                .map(|entry| entry.minutes)
                .sum::<i64>(),
            360
        );
        assert!(tasks[0].completed_dates.is_empty());
    }

    #[test]
    fn changing_goal_kind_preserves_previous_check_ins_and_time_entries() {
        let connection = database();
        let repeating = schedule(&connection, "Exercise", 1234567);
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        let start = date(&connection, "2026-10-07");
        let next = date(&connection, "2026-10-08");
        let third = date(&connection, "2026-10-09");
        set_count(&connection, id, start, 1, start).unwrap();
        let timed = RepeatSchedule {
            duration_minutes: Some(40),
            ..RepeatSchedule::default()
        };
        update_schedule(&connection, id, &timed, start).unwrap();
        assert!(set_minutes(&connection, id, start, 10, next).is_err());
        set_minutes(&connection, id, next, 40, next).unwrap();
        update_schedule(&connection, id, &RepeatSchedule::default(), next).unwrap();
        set_count(&connection, id, third, 1, third).unwrap();
        assert!(set_minutes(&connection, id, third, 10, third).is_err());
        let tasks = load_repeating_tasks(&connection).unwrap();
        assert_eq!(tasks[0].completed_dates, vec![start, next, third]);
        assert_eq!(tasks[0].completion_counts.len(), 2);
        assert_eq!(tasks[0].time_entries.len(), 1);
        assert_eq!(tasks[0].time_entries[0].minutes, 40);
        // Old days still use their own goal kind when correcting history.
        set_minutes(&connection, id, next, 20, third).unwrap();
        set_count(&connection, id, start, 0, third).unwrap();
        assert_eq!(
            load_repeating_tasks(&connection).unwrap()[0].completed_dates,
            vec![third]
        );
    }

    #[test]
    fn time_goal_validation_and_wire_format_are_backward_compatible() {
        let old: RepeatSchedule = serde_json::from_str(r#"{"frequency":"daily"}"#).unwrap();
        assert_eq!(old.duration_minutes, None);
        assert!(serde_json::to_value(&old)
            .unwrap()
            .get("durationMinutes")
            .is_none());
        for (frequency, maximum) in [
            (RepeatFrequency::Daily, 1440),
            (RepeatFrequency::Weekly, 10080),
            (RepeatFrequency::Monthly, 44640),
        ] {
            let valid = RepeatSchedule {
                frequency,
                duration_minutes: Some(maximum),
                ..RepeatSchedule::default()
            };
            valid.validate().unwrap();
            assert_eq!(
                serde_json::to_value(&valid).unwrap()["durationMinutes"],
                maximum
            );
            let decoded: RepeatSchedule =
                serde_json::from_value(serde_json::to_value(&valid).unwrap()).unwrap();
            assert_eq!(decoded, valid);
            for minutes in [-1, 0, maximum + 1] {
                assert!(RepeatSchedule {
                    duration_minutes: Some(minutes),
                    ..valid.clone()
                }
                .validate()
                .is_err());
            }
        }
        assert!(serde_json::from_str::<RepeatSchedule>(r#"{"durationMinutes":1.5}"#).is_err());
    }

    #[test]
    fn obsolete_time_entries_can_only_be_reduced() {
        let connection = database();
        let repeating = schedule(&connection, "Exercise", 1234567);
        let id = insert_repeating_task(&connection, 1, &repeating).unwrap();
        let start = date(&connection, "2026-10-07");
        connection.execute("insert into repeating_task_time_entries (repeating_task_id, date, minutes) values (?1, ?2, 45)", params![id, start]).unwrap();
        assert!(set_minutes(&connection, id, start, 50, start).is_err());
        set_minutes(&connection, id, start, 30, start).unwrap();
        set_minutes(&connection, id, start, 0, start).unwrap();
        assert!(set_minutes(&connection, id, start, 30, start).is_err());
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .time_entries
            .is_empty());
    }

    fn timed_schedule(
        connection: &Connection,
        task_id: i64,
        name: &str,
        schedule: RepeatSchedule,
    ) -> i64 {
        let mut repeating = self::schedule(connection, name, 1234567);
        repeating.start_date = date(connection, "2026-10-01");
        repeating.schedule = Some(RepeatSchedule {
            duration_minutes: Some(40),
            ..schedule
        });
        insert_repeating_task(connection, task_id, &repeating).unwrap()
    }

    #[test]
    fn timer_preserves_subminute_sessions_and_idempotent_retries() {
        let connection = database();
        let id = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let now = date(&connection, "2026-10-07 12:00:00");
        let first = timer::start_at(&connection, id, now).unwrap();
        assert_eq!(first.timer.unwrap().started_at, now);
        let retried = timer::start_at(&connection, id, now + 23).unwrap();
        assert_eq!(retried.timer.unwrap().started_at, now);
        let paused = timer::pause_at(&connection, id, now + 35).unwrap();
        assert!(paused.timer.is_none());
        assert_eq!(paused.tasks[0].time_entries[0].seconds, 35);
        assert_eq!(paused.tasks[0].time_entries[0].minutes, 0);
        timer::start_at(&connection, id, now + 55).unwrap();
        let paused = timer::pause_at(&connection, id, now + 80).unwrap();
        assert_eq!(paused.tasks[0].time_entries[0].seconds, 60);
        timer::pause_at(&connection, id, now + 80).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        let entry = load_repeating_tasks(&connection)
            .unwrap()
            .remove(0)
            .time_entries
            .remove(0);
        assert_eq!(entry.seconds, 60);
        assert_eq!(entry.minutes, 1);
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .completion_counts
            .is_empty());
    }

    #[test]
    fn switching_timers_saves_old_time_and_stale_pause_does_not_stop_new_timer() {
        let connection = database();
        let first = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let second = timed_schedule(&connection, 2, "Read", RepeatSchedule::default());
        let now = date(&connection, "2026-10-07 12:00:00");
        timer::start_at(&connection, first, now).unwrap();
        assert!(timer::start_at(&connection, 9999, now + 15).is_err());
        assert_eq!(
            timer::running(&connection)
                .unwrap()
                .unwrap()
                .repeating_task_id,
            first
        );
        timer::start_at(&connection, second, now + 30).unwrap();
        let state = timer::pause_at(&connection, first, now + 40).unwrap();
        assert_eq!(state.timer.unwrap().repeating_task_id, second);
        let date = local_day(&connection, now).unwrap();
        assert_eq!(timer::logged_seconds(&connection, first, date).unwrap(), 30);
        assert_eq!(
            timer::logged_seconds(&connection, second, date).unwrap(),
            10
        );
        timer::state_at(&connection, now + 40).unwrap();
        assert_eq!(
            timer::logged_seconds(&connection, second, date).unwrap(),
            10
        );
        timer::pause_at(&connection, second, now + 50).unwrap();
        assert_eq!(
            timer::logged_seconds(&connection, second, date).unwrap(),
            20
        );
    }

    #[test]
    fn timers_split_elapsed_time_at_local_midnight_and_calendar_period_boundaries() {
        let connection = database();
        let id = timed_schedule(
            &connection,
            1,
            "Exercise",
            RepeatSchedule {
                frequency: RepeatFrequency::Weekly,
                ..RepeatSchedule::default()
            },
        );
        let start = date(&connection, "2026-10-11 23:59:45");
        let end = date(&connection, "2026-10-12 00:00:25");
        timer::start_at(&connection, id, start).unwrap();
        let state = timer::pause_at(&connection, id, end).unwrap();
        let entries = &state.tasks[0].time_entries;
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].date, date(&connection, "2026-10-11"));
        assert_eq!(entries[0].seconds, 15);
        assert_eq!(entries[1].date, date(&connection, "2026-10-12"));
        assert_eq!(entries[1].seconds, 25);
    }

    #[test]
    fn timers_stop_at_the_first_unscheduled_day_instead_of_skipping_rest_days() {
        let connection = database();
        let id = timed_schedule(
            &connection,
            1,
            "Exercise",
            RepeatSchedule {
                frequency: RepeatFrequency::Weekdays,
                days: vec![5, 7],
                ..RepeatSchedule::default()
            },
        );
        let start = date(&connection, "2026-10-09 23:59:30");
        timer::start_at(&connection, id, start).unwrap();
        let state = timer::state_at(&connection, date(&connection, "2026-10-11 12:00:00")).unwrap();
        assert!(state.timer.is_none());
        assert_eq!(state.tasks[0].time_entries.len(), 1);
        assert_eq!(state.tasks[0].time_entries[0].seconds, 30);
        assert!(
            timer::start_at(&connection, id, date(&connection, "2026-10-10 12:00:00")).is_err()
        );
    }

    #[test]
    fn timers_follow_schedule_revisions_and_reject_manual_overwrites_while_running() {
        let connection = database();
        let id = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let start = date(&connection, "2026-10-07 23:59:40");
        timer::start_at(&connection, id, start).unwrap();
        assert!(set_minutes(&connection, id, start, 45, start).is_err());
        update_schedule(&connection, id, &RepeatSchedule::default(), start).unwrap();
        let state = timer::state_at(&connection, date(&connection, "2026-10-08 00:00:20")).unwrap();
        assert!(state.timer.is_none());
        assert_eq!(state.tasks[0].time_entries[0].seconds, 20);
        set_minutes(&connection, id, start, 1, date(&connection, "2026-10-08")).unwrap();
        assert_eq!(
            timer::logged_seconds(&connection, id, local_day(&connection, start).unwrap()).unwrap(),
            60
        );
        set_minutes(&connection, id, start, 0, date(&connection, "2026-10-08")).unwrap();
        migrate_repeating_tasks(&connection).unwrap();
        assert!(load_repeating_tasks(&connection).unwrap()[0]
            .time_entries
            .is_empty());
    }

    #[test]
    fn persisted_timers_recover_after_reopening_the_database() {
        let connection = database();
        let id = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let now = date(&connection, "2026-10-07 12:00:00");
        timer::start_at(&connection, id, now).unwrap();
        timer::state_at(&connection, now + 12).unwrap();
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("corinthia-timer-{}-{nonce}.db", std::process::id()));
        connection
            .execute("vacuum into ?1", [path.to_str().unwrap()])
            .unwrap();
        {
            let reopened = Connection::open(&path).unwrap();
            reopened.execute("pragma foreign_keys = on", []).unwrap();
            migrate_repeating_tasks(&reopened).unwrap();
            let state = timer::state_at(&reopened, now + 95).unwrap();
            assert_eq!(state.timer.unwrap().started_at, now);
            assert_eq!(state.tasks[0].time_entries[0].seconds, 95);
            let again = timer::state_at(&reopened, now + 95).unwrap();
            assert_eq!(again.tasks[0].time_entries[0].seconds, 95);
        }
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn backwards_clock_and_deleted_tasks_cannot_duplicate_or_recreate_time() {
        let connection = database();
        let id = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let now = date(&connection, "2026-10-07 12:00:00");
        timer::start_at(&connection, id, now).unwrap();
        timer::state_at(&connection, now + 60).unwrap();
        let backwards = timer::state_at(&connection, now + 30).unwrap();
        assert_eq!(backwards.timer.unwrap().checkpoint_at, now + 60);
        assert_eq!(backwards.tasks[0].time_entries[0].seconds, 60);
        let forward = timer::state_at(&connection, now + 75).unwrap();
        assert_eq!(forward.tasks[0].time_entries[0].seconds, 75);
        connection
            .execute("delete from tasks where id = 1", [])
            .unwrap();
        let deleted = timer::state_at(&connection, now + 90).unwrap();
        assert!(deleted.timer.is_none());
        assert!(deleted.tasks.is_empty());
        assert_eq!(
            connection
                .query_row(
                    "select count(*) from repeating_task_time_seconds",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            0
        );
        assert_eq!(
            connection
                .query_row(
                    "select count(*) from repeating_task_running_timer",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            0
        );
    }

    #[test]
    fn a_full_calendar_day_continues_into_the_next_scheduled_day_but_capped_days_cannot_restart() {
        let connection = database();
        let id = timed_schedule(&connection, 1, "Exercise", RepeatSchedule::default());
        let start = date(&connection, "2026-10-07 00:00:00");
        let next = date(&connection, "2026-10-08 00:00:25");
        timer::start_at(&connection, id, start).unwrap();
        let state = timer::state_at(&connection, next).unwrap();
        assert!(state.timer.is_some());
        assert_eq!(state.tasks[0].time_entries[0].seconds, 86400);
        assert_eq!(state.tasks[0].time_entries[1].seconds, 25);
        timer::pause_at(&connection, id, next).unwrap();
        set_minutes(&connection, id, next, 1440, next).unwrap();
        assert!(timer::start_at(&connection, id, next).is_err());
        assert!(timer::running(&connection).unwrap().is_none());
    }
}
