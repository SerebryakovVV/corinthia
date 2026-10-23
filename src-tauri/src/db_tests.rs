use super::*;

fn database() -> rusqlite::Connection {
    let connection = rusqlite::Connection::open_in_memory().unwrap();
    connection.execute_batch(
        "PRAGMA foreign_keys = ON;
         CREATE TABLE tasks (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
             parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE, position INTEGER NOT NULL,
             description TEXT, deadline INTEGER, is_done INTEGER NOT NULL DEFAULT 0,
             created_at INTEGER NOT NULL DEFAULT 0);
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
fn subtree_includes_root_and_all_descendants_with_task_details() {
    let connection = database();
    connection.execute(
        "update tasks set description = 'Details', deadline = 123, is_done = 1, created_at = 42 where id = 4",
        [],
    ).unwrap();
    let tasks = task_subtree(&connection, 1).unwrap();
    assert_eq!(tasks.iter().map(|task| task.id).collect::<Vec<_>>(), vec![1, 4, 5, 6]);
    assert!(tasks[0].has_children);
    let child = &tasks[1];
    assert_eq!(child.name, "First child");
    assert_eq!(child.description.as_deref(), Some("Details"));
    assert_eq!(child.parent_id, Some(1));
    assert_eq!(child.deadline, Some(123));
    assert!(child.is_done);
    assert_eq!(child.created_at, 42);
    assert_eq!(child.position, 0);
    assert!(child.has_children);
    assert!(!tasks[2].has_children);
    assert!(!tasks[3].has_children);
    assert_eq!(task_subtree(&connection, 4).unwrap().iter().map(|task| task.id).collect::<Vec<_>>(), vec![4, 6]);
    assert_eq!(task_subtree(&connection, 3).unwrap().len(), 1);
}

#[test]
fn subtree_keeps_root_first_and_orders_siblings_by_position_then_id() {
    let connection = database();
    connection.execute_batch(
        "insert into tasks(id, name, parent_id, position) values
             (8, 'Later sibling', 4, 1), (9, 'Same position', 4, 0);
         update tasks set position = 10 where id = 4;"
    ).unwrap();
    let tasks = task_subtree(&connection, 4).unwrap();
    assert_eq!(tasks.iter().map(|task| task.id).collect::<Vec<_>>(), vec![4, 6, 9, 8]);
}

#[test]
fn subtree_traverses_deep_hierarchies_without_a_depth_limit() {
    let mut connection = database();
    let transaction = connection.transaction().unwrap();
    let mut parent_id = 6;
    for id in 8..=1507 {
        transaction.execute(
            "insert into tasks(id, name, parent_id, position) values (?1, 'Deep child', ?2, 0)",
            rusqlite::params![id, parent_id],
        ).unwrap();
        parent_id = id;
    }
    transaction.commit().unwrap();
    let tasks = task_subtree(&connection, 1).unwrap();
    assert_eq!(tasks.len(), 1504);
    let leaf = tasks.iter().find(|task| task.id == 1507).unwrap();
    assert_eq!(leaf.parent_id, Some(1506));
    assert!(!leaf.has_children);
}

#[test]
fn subtree_rejects_missing_roots_and_cycles_without_affecting_other_subtrees() {
    let connection = database();
    assert!(matches!(task_subtree(&connection, 99), Err(message) if message == "Task no longer exists"));
    connection.execute("update tasks set parent_id = 6 where id = 1", []).unwrap();
    assert!(matches!(task_subtree(&connection, 1), Err(message) if message == "Task hierarchy contains a cycle"));
    assert!(task_subtree(&connection, 4).is_err());
    assert_eq!(task_subtree(&connection, 2).unwrap().len(), 2);
    connection.execute("update tasks set parent_id = 5 where id = 5", []).unwrap();
    assert!(task_subtree(&connection, 5).is_err());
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

fn task_snapshot(connection: &rusqlite::Connection) -> Vec<(i64, Option<i64>, i64)> {
    let mut statement = connection.prepare(
        "select id, parent_id, position from tasks order by id"
    ).unwrap();
    statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .unwrap().collect::<rusqlite::Result<_>>().unwrap()
}

#[test]
fn batch_moves_nonadjacent_siblings_as_one_ordered_block_in_both_directions() {
    let mut connection = database();
    connection.execute_batch(
        "insert into tasks(id, name, parent_id, position) values
             (8, 'Fourth root', null, 3), (9, 'Fifth root', null, 4),
             (10, 'Sixth root', null, 5);"
    ).unwrap();
    move_tasks_in_connection(&mut connection, &[9, 2], None, 4).unwrap();
    assert_eq!(column(&connection, None), vec![(1, 0), (3, 1), (8, 2), (10, 3), (2, 4), (9, 5)]);
    move_tasks_in_connection(&mut connection, &[9, 2], None, 0).unwrap();
    assert_eq!(column(&connection, None), vec![(2, 0), (9, 1), (1, 2), (3, 3), (8, 4), (10, 5)]);
    move_tasks_in_connection(&mut connection, &[10, 8, 3, 1, 9, 2], None, 0).unwrap();
    assert_eq!(column(&connection, None), vec![(2, 0), (9, 1), (1, 2), (3, 3), (8, 4), (10, 5)]);
    assert_eq!(column(&connection, Some(1)), vec![(4, 0), (5, 1)]);
}

#[test]
fn batch_reparenting_preserves_subtrees_and_refreshes_all_saved_paths() {
    let mut connection = database();
    for path in ["1 4 6", "1 5", "2 7", "1"] {
        add_path_in_connection(&mut connection, path).unwrap();
    }
    let path_ids: Vec<_> = refresh_paths(&connection).unwrap().iter().map(|path| path.id).collect();
    move_tasks_in_connection(&mut connection, &[5, 4], Some(2), 0).unwrap();
    assert!(column(&connection, Some(1)).is_empty());
    assert_eq!(column(&connection, Some(2)), vec![(4, 0), (5, 1), (7, 2)]);
    assert_eq!(column(&connection, Some(4)), vec![(6, 0)]);
    let paths = refresh_paths(&connection).unwrap();
    assert_eq!(paths.iter().map(|path| path.id).collect::<Vec<_>>(), path_ids);
    assert_eq!(paths.iter().map(|path| path.value.clone()).collect::<Vec<_>>(),
        vec![vec![2, 4, 6], vec![2, 5], vec![2, 7], vec![1]]);

    move_tasks_in_connection(&mut connection, &[5, 4], None, 1).unwrap();
    assert_eq!(column(&connection, None), vec![(1, 0), (4, 1), (5, 2), (2, 3), (3, 4)]);
    assert_eq!(column(&connection, Some(2)), vec![(7, 0)]);
    assert_eq!(refresh_paths(&connection).unwrap()[0].value, vec![4, 6]);
}

#[test]
fn batch_moves_read_current_positions_and_compact_existing_gaps() {
    let mut connection = database();
    connection.execute_batch(
        "update tasks set position = 30 where id = 4;
         update tasks set position = 10 where id = 5;
         update tasks set position = 12 where id = 7;"
    ).unwrap();
    move_tasks_in_connection(&mut connection, &[4, 5], Some(2), 1).unwrap();
    assert!(column(&connection, Some(1)).is_empty());
    assert_eq!(column(&connection, Some(2)), vec![(7, 0), (5, 1), (4, 2)]);
}

#[test]
fn batch_operations_reject_invalid_selections_and_destinations_without_writes() {
    let mut connection = database();
    let before = task_snapshot(&connection);
    for ids in [vec![], vec![4, 4], vec![99], vec![4, 99], vec![4, 7], vec![1, 4]] {
        assert!(move_tasks_in_connection(&mut connection, &ids, Some(3), 0).is_err());
        assert_eq!(task_snapshot(&connection), before);
        assert!(delete_tasks_in_connection(&mut connection, &ids).is_err());
        assert_eq!(task_snapshot(&connection), before);
    }
    for (ids, parent_id, position) in [
        (vec![1, 2], Some(1), 0),
        (vec![1, 2], Some(6), 0),
        (vec![4, 5], Some(5), 0),
        (vec![4, 5], Some(6), 0),
        (vec![4, 5], Some(99), 0),
        (vec![4, 5], Some(2), -1),
        (vec![4, 5], Some(2), 2),
        (vec![1, 3], None, 2),
    ] {
        assert!(move_tasks_in_connection(&mut connection, &ids, parent_id, position).is_err());
        assert_eq!(task_snapshot(&connection), before);
    }
}

#[test]
fn batch_deletion_cascades_all_selected_subtrees_and_removes_deleted_saved_paths() {
    let mut connection = database();
    connection.execute_batch(
        "create table books (id integer primary key,
             task_id integer not null references tasks(id) on delete cascade);
         create table repeating_tasks (id integer primary key,
             task_id integer not null references tasks(id) on delete cascade);
         create table repeating_tasks_history (id integer primary key,
             repeating_task_id integer not null references repeating_tasks(id) on delete cascade);
         insert into books values (1, 6), (2, 3), (3, 7);
         insert into repeating_tasks values (1, 5), (2, 7);
         insert into repeating_tasks_history values (1, 1), (2, 2);"
    ).unwrap();
    for path in ["", "1", "1 4 6", "1 5", "3", "2 7"] {
        add_path_in_connection(&mut connection, path).unwrap();
    }
    let surviving_path_id = refresh_paths(&connection).unwrap()[5].id;
    delete_tasks_in_connection(&mut connection, &[3, 1]).unwrap();
    assert_eq!(task_snapshot(&connection), vec![(2, None, 0), (7, Some(2), 0)]);
    assert_eq!(connection.query_row("select task_id from books", [], |row| row.get::<_, i64>(0)).unwrap(), 7);
    assert_eq!(connection.query_row("select task_id from repeating_tasks", [], |row| row.get::<_, i64>(0)).unwrap(), 7);
    assert_eq!(connection.query_row("select repeating_task_id from repeating_tasks_history", [], |row| row.get::<_, i64>(0)).unwrap(), 2);
    let paths = refresh_paths(&connection).unwrap();
    assert_eq!(paths.len(), 2);
    assert!(paths[0].value.is_empty());
    assert_eq!(paths[1].id, surviving_path_id);
    assert_eq!(paths[1].value, vec![2, 7]);

    delete_tasks_in_connection(&mut connection, &[2]).unwrap();
    assert!(task_snapshot(&connection).is_empty());
    assert_eq!(refresh_paths(&connection).unwrap().len(), 1);
}

#[test]
fn batch_database_failures_roll_back_every_move_and_delete() {
    let mut connection = database();
    add_path_in_connection(&mut connection, "1 4 6").unwrap();
    let before = task_snapshot(&connection);
    connection.execute_batch(
        "create trigger reject_selected_move before update on tasks when old.id = 5
             begin select raise(abort, 'Cannot move second selected task'); end;"
    ).unwrap();
    assert!(move_tasks_in_connection(&mut connection, &[4, 5], Some(2), 1).is_err());
    assert_eq!(task_snapshot(&connection), before);
    assert_eq!(refresh_paths(&connection).unwrap()[0].value, vec![1, 4, 6]);
    connection.execute_batch(
        "drop trigger reject_selected_move;
         create trigger reject_selected_delete before delete on tasks when old.id = 5
             begin select raise(abort, 'Cannot delete second selected task'); end;"
    ).unwrap();
    assert!(delete_tasks_in_connection(&mut connection, &[4, 5]).is_err());
    assert_eq!(task_snapshot(&connection), before);
    assert_eq!(refresh_paths(&connection).unwrap()[0].value, vec![1, 4, 6]);
}

#[test]
fn failed_batch_path_refresh_rolls_back_moves_deletions_and_position_compaction() {
    let mut connection = database();
    connection.execute("insert into paths(value) values ('invalid')", []).unwrap();
    let before = task_snapshot(&connection);
    assert!(move_tasks_in_connection(&mut connection, &[4, 5], Some(2), 0).is_err());
    assert_eq!(task_snapshot(&connection), before);
    assert!(delete_tasks_in_connection(&mut connection, &[1, 3]).is_err());
    assert_eq!(task_snapshot(&connection), before);
    assert_eq!(connection.query_row("select value from paths", [], |row| row.get::<_, String>(0)).unwrap(), "invalid");
}
