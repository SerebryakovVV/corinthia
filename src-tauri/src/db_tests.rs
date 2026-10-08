use super::*;

fn database() -> rusqlite::Connection {
    let connection = rusqlite::Connection::open_in_memory().unwrap();
    connection.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
             parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE, position INTEGER NOT NULL);
         CREATE TABLE paths (id INTEGER PRIMARY KEY, value TEXT UNIQUE NOT NULL);
         INSERT INTO tasks (id, name, parent_id, position) VALUES
             (1, 'First root', NULL, 0), (2, 'Second root', NULL, 1), (3, 'Third root', NULL, 2),
             (4, 'First child', 1, 0), (5, 'Second child', 1, 1), (6, 'Leaf', 4, 0),
             (7, 'Other child', 2, 0);"
    ).unwrap();
    connection
}

fn column(connection: &rusqlite::Connection, parent_id: Option<i64>) -> Vec<(i64, i64)> {
    let mut statement = connection.prepare(
        "select id, position from tasks where parent_id is ?1 order by position"
    ).unwrap();
    statement.query_map([parent_id], |row| Ok((row.get(0)?, row.get(1)?)))
        .unwrap().collect::<rusqlite::Result<_>>().unwrap()
}

#[test]
fn reorders_tasks_in_both_directions_and_preserves_dense_positions() {
    let mut connection = database();
    move_task_in_connection(&mut connection, 1, None, None, 2, 0).unwrap();
    assert_eq!(column(&connection, None), vec![(2, 0), (3, 1), (1, 2)]);
    move_task_in_connection(&mut connection, 1, None, None, 0, 2).unwrap();
    assert_eq!(column(&connection, None), vec![(1, 0), (2, 1), (3, 2)]);
    move_task_in_connection(&mut connection, 2, None, None, 1, 1).unwrap();
    assert_eq!(column(&connection, None), vec![(1, 0), (2, 1), (3, 2)]);
    assert_eq!(column(&connection, Some(1)), vec![(4, 0), (5, 1)]);
}

#[test]
fn moves_tasks_between_parents_at_start_and_end_with_their_subtree() {
    let mut connection = database();
    move_task_in_connection(&mut connection, 4, Some(2), Some(1), 0, 0).unwrap();
    assert_eq!(column(&connection, Some(1)), vec![(5, 0)]);
    assert_eq!(column(&connection, Some(2)), vec![(4, 0), (7, 1)]);
    assert_eq!(column(&connection, Some(4)), vec![(6, 0)]);
    move_task_in_connection(&mut connection, 5, Some(2), Some(1), 2, 0).unwrap();
    assert!(column(&connection, Some(1)).is_empty());
    assert_eq!(column(&connection, Some(2)), vec![(4, 0), (7, 1), (5, 2)]);
    move_task_in_connection(&mut connection, 5, None, Some(2), 3, 2).unwrap();
    assert_eq!(column(&connection, None), vec![(1, 0), (2, 1), (3, 2), (5, 3)]);
    move_task_in_connection(&mut connection, 5, Some(3), None, 0, 3).unwrap();
    assert_eq!(column(&connection, Some(3)), vec![(5, 0)]);
}

#[test]
fn rejects_cycles_missing_tasks_stale_sources_and_invalid_destinations_without_writes() {
    let mut connection = database();
    let invalid_moves = [
        (1, Some(1), None, 0, 0),
        (1, Some(6), None, 0, 0),
        (1, Some(99), None, 0, 0),
        (99, None, None, 0, 0),
        (4, Some(2), Some(2), 0, 0),
        (4, Some(2), Some(1), 0, 1),
        (4, Some(2), Some(1), -1, 0),
        (4, Some(2), Some(1), 2, 0),
        (1, None, None, 3, 0),
    ];
    for (task_id, new_parent, old_parent, new_position, old_position) in invalid_moves {
        assert!(move_task_in_connection(
            &mut connection, task_id, new_parent, old_parent, new_position, old_position
        ).is_err());
        assert_eq!(column(&connection, None), vec![(1, 0), (2, 1), (3, 2)]);
        assert_eq!(column(&connection, Some(1)), vec![(4, 0), (5, 1)]);
        assert_eq!(column(&connection, Some(2)), vec![(7, 0)]);
    }
}

#[test]
fn saved_paths_follow_moved_ancestors_and_keep_their_ids() {
    let mut connection = database();
    add_path_in_connection(&mut connection, "1 4 6").unwrap();
    let saved_id = refresh_paths(&connection).unwrap()[0].id;
    move_task_in_connection(&mut connection, 4, Some(2), Some(1), 1, 0).unwrap();
    let paths = refresh_paths(&connection).unwrap();
    assert_eq!(paths[0].id, saved_id);
    assert_eq!(paths[0].value, vec![2, 4, 6]);
    assert_eq!(add_path_in_connection(&mut connection, "2 4 6").unwrap(), 0);
}

#[test]
fn failed_saved_path_refresh_rolls_back_task_positions_and_parent() {
    let mut connection = database();
    connection.execute("insert into paths(value) values ('invalid')", []).unwrap();
    assert!(move_task_in_connection(&mut connection, 4, Some(2), Some(1), 0, 0).is_err());
    assert_eq!(column(&connection, Some(1)), vec![(4, 0), (5, 1)]);
    assert_eq!(column(&connection, Some(2)), vec![(7, 0)]);
}

#[test]
fn paths_allow_root_normalize_whitespace_and_reject_invalid_ancestry() {
    let mut connection = database();
    assert_eq!(add_path_in_connection(&mut connection, " ").unwrap(), 1);
    assert_eq!(add_path_in_connection(&mut connection, "").unwrap(), 0);
    assert_eq!(add_path_in_connection(&mut connection, " 1\t4\n6 ").unwrap(), 1);
    assert_eq!(add_path_in_connection(&mut connection, "1 4 6").unwrap(), 0);
    for value in ["6", "1 6", "2 4 6", "1 4 99", "invalid"] {
        assert!(add_path_in_connection(&mut connection, value).is_err());
    }
    let paths = refresh_paths(&connection).unwrap();
    assert_eq!(paths.len(), 2);
    assert!(paths[0].value.is_empty());
    assert_eq!(paths[1].value, vec![1, 4, 6]);
    assert!(paths[0].id < paths[1].id);
}

#[test]
fn paths_limit_saves_to_ten_but_allow_saving_an_existing_path() {
    let mut connection = database();
    for id in 8..=12 {
        connection.execute(
            "insert into tasks(id, name, parent_id, position) values (?1, 'Additional root', null, ?2)",
            rusqlite::params![id, id - 5]
        ).unwrap();
    }
    for path in ["", "1", "2", "3", "1 4", "1 5", "1 4 6", "2 7", "8", "9"] {
        assert_eq!(add_path_in_connection(&mut connection, path).unwrap(), 1);
    }
    assert_eq!(add_path_in_connection(&mut connection, "9").unwrap(), 0);
    assert!(add_path_in_connection(&mut connection, "10").is_err());
    assert_eq!(refresh_paths(&connection).unwrap().len(), 10);
}

#[test]
fn refresh_paths_removes_deleted_endpoints_and_duplicate_legacy_paths() {
    let connection = database();
    connection.execute_batch(
        "insert into paths(id, value) values (1, '1 4 6'), (2, '1  4 6'), (3, ''), (4, '1 5');
         delete from tasks where id = 5;"
    ).unwrap();
    let paths = refresh_paths(&connection).unwrap();
    assert_eq!(paths.iter().map(|path| path.id).collect::<Vec<_>>(), vec![1, 3]);
    assert_eq!(paths[0].value, vec![1, 4, 6]);
    assert!(paths[1].value.is_empty());
}
