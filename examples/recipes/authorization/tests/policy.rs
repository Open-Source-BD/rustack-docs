use recipe_authorization::{CurrentUser, Role, policy, post};

fn user(id: i32, role: Role) -> CurrentUser {
    CurrentUser { id, role }
}

fn post(author_id: i32, published: bool) -> post::Model {
    post::Model {
        id: 1,
        author_id,
        title: "t".into(),
        published,
    }
}

const ROLES: [Role; 3] = [Role::Member, Role::Editor, Role::Admin];

/// Every combination of role x owner x published, checked against the rules in the table.
#[test]
fn view_matrix() {
    for role in ROLES {
        for owner in [true, false] {
            for published in [true, false] {
                let author = if owner { 7 } else { 8 };
                let expected = published || owner || matches!(role, Role::Editor | Role::Admin);
                assert_eq!(
                    policy::can_view(&user(7, role), &post(author, published)),
                    expected,
                    "{role:?} owner={owner} published={published}"
                );
            }
        }
    }
}

#[test]
fn edit_matrix() {
    for role in ROLES {
        for owner in [true, false] {
            for published in [true, false] {
                let author = if owner { 7 } else { 8 };
                let expected = owner || matches!(role, Role::Editor | Role::Admin);
                assert_eq!(
                    policy::can_edit(&user(7, role), &post(author, published)),
                    expected,
                    "{role:?} owner={owner} published={published}"
                );
            }
        }
    }
}

#[test]
fn delete_matrix() {
    for role in ROLES {
        for owner in [true, false] {
            for published in [true, false] {
                let author = if owner { 7 } else { 8 };
                let expected = owner || matches!(role, Role::Admin);
                assert_eq!(
                    policy::can_delete(&user(7, role), &post(author, published)),
                    expected,
                    "{role:?} owner={owner} published={published}"
                );
            }
        }
    }
}

#[test]
fn authorize_maps_false_to_forbidden() {
    assert!(recipe_authorization::authorize(true).is_ok());
    assert!(matches!(
        recipe_authorization::authorize(false),
        Err(recipes_core::AppError::Forbidden)
    ));
}
