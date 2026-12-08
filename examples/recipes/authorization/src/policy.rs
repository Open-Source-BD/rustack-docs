//! Who may do what to a post. Pure functions: no database, no I/O, so each rule is a unit test.

use crate::{CurrentUser, Role, post};

fn is_owner(user: &CurrentUser, post: &post::Model) -> bool {
    post.author_id == user.id
}

fn is_staff(user: &CurrentUser) -> bool {
    matches!(user.role, Role::Editor | Role::Admin)
}

/// Anyone can see a published post; a draft is visible to its author, editors and admins.
pub fn can_view(user: &CurrentUser, post: &post::Model) -> bool {
    post.published || is_owner(user, post) || is_staff(user)
}

/// The author, editors and admins.
pub fn can_edit(user: &CurrentUser, post: &post::Model) -> bool {
    is_owner(user, post) || is_staff(user)
}

/// The author and admins. Editors can fix a post but not remove it.
pub fn can_delete(user: &CurrentUser, post: &post::Model) -> bool {
    is_owner(user, post) || user.role == Role::Admin
}
