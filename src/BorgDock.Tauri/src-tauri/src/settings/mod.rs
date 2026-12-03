pub mod models;
pub mod window;

use models::AppSettings;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static SETTINGS_IO: Mutex<()> = Mutex::new(());
const PR_LINK_REPOS_FILE: &str = "pr-link-repositories.txt";

/// Migrate plaintext credentials from settings.json into the OS keychain.
/// If any credential field is Some, store it in the keychain, clear the field,
/// and re-save settings to strip credentials from disk.
fn migrate_credentials_to_keychain(settings: &mut AppSettings) {
    let mut migrated = false;

    if let Some(ref pat) = settings.git_hub.personal_access_token {
        if let Ok(entry) = crate::keychain::entry("borgdock:github") {
            let _ = entry.set_password(pat);
        }
        settings.git_hub.personal_access_token = None;
        migrated = true;
    }

    if let Some(ref pat) = settings.azure_dev_ops.personal_access_token {
        if let Ok(entry) = crate::keychain::entry("borgdock:azure_devops") {
            let _ = entry.set_password(pat);
        }
        settings.azure_dev_ops.personal_access_token = None;
        migrated = true;
    }

    for conn in &mut settings.sql.connections {
        if let Some(ref pw) = conn.password {
            let service = format!("borgdock:sql:{}", conn.name);
            if let Ok(entry) = crate::keychain::entry(&service) {
                let _ = entry.set_password(pw);
            }
            conn.password = None;
            migrated = true;
        }
    }

    if migrated {
        log::info!("Migrated plaintext credentials to OS keychain");
        let path = settings_path();
        let _guard = SETTINGS_IO.lock().unwrap();
        let _ = update_settings_files(&path, settings, true);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }
    }
}

/// Recursively merge `overlay` into `base`. Objects are deep-merged;
/// scalars and arrays in overlay replace those in base.
pub fn merge_json(base: &mut Value, overlay: &Value) {
    match (base, overlay) {
        (Value::Object(base_map), Value::Object(overlay_map)) => {
            for (key, overlay_val) in overlay_map {
                let entry = base_map.entry(key.clone()).or_insert(Value::Null);
                merge_json(entry, overlay_val);
            }
        }
        (base, overlay) => {
            *base = overlay.clone();
        }
    }
}

fn settings_dir() -> PathBuf {
    crate::app_data::directory()
}

fn settings_path() -> PathBuf {
    settings_dir().join("settings.json")
}

fn backup_path() -> PathBuf {
    settings_dir().join("settings.json.bak")
}

/// Atomically writes JSON to a file (write to .tmp, then rename).
fn atomic_write(path: &Path, settings: &AppSettings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    write_text(path, &json)
}

fn write_text(path: &Path, contents: &str) -> Result<(), String> {
    let tmp = path.with_added_extension("tmp");
    fs::write(&tmp, contents).map_err(|e| format!("Failed to write temp file: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| format!("Failed to rename temp file: {e}"))?;
    Ok(())
}

/// Browser Tamer reads one exact owner/repo per line, even with BorgDock closed.
fn pr_link_repositories(settings: &AppSettings) -> String {
    let mut names = std::collections::BTreeSet::new();
    for repo in settings
        .repos
        .iter()
        .filter(|repo| repo.open_pr_links_in_borg_dock)
    {
        let name = format!("{}/{}", repo.owner, repo.name);
        if crate::pr_link::is_repository(&name) {
            names.insert(name.to_ascii_lowercase());
        }
    }
    names.into_iter().collect::<Vec<_>>().join("\n")
}

/// Drop the old routing list before committing a change to the selection.
/// A stopped or failed save then leaves the router sending links to the browser.
fn update_settings_files(
    path: &Path,
    settings: &AppSettings,
    write_json: bool,
) -> Result<(), String> {
    let list_path = path.with_file_name(PR_LINK_REPOS_FILE);
    let selected = pr_link_repositories(settings);
    let old = match fs::read(&list_path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(format!("Read PR link repositories: {e}")),
    };
    let changed = old != selected.as_bytes();
    if changed && !old.is_empty() {
        fs::remove_file(&list_path).map_err(|e| format!("Clear PR link repositories: {e}"))?;
    }
    if write_json {
        atomic_write(path, settings)?;
    }
    if changed && !selected.is_empty() {
        write_text(&list_path, &selected)?;
    }
    Ok(())
}

#[cfg(debug_assertions)]
fn apply_dev_overlay(settings: AppSettings) -> Result<AppSettings, String> {
    let dev_path = std::env::current_dir()
        .map_err(|e| e.to_string())?
        .join("settings.dev.json");
    if !dev_path.exists() {
        return Ok(settings);
    }
    let dev_content = fs::read_to_string(&dev_path)
        .map_err(|e| format!("Failed to read settings.dev.json: {e}"))?;
    let dev_value: Value = serde_json::from_str(&dev_content)
        .map_err(|e| format!("Failed to parse settings.dev.json: {e}"))?;
    let mut settings_value = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
    merge_json(&mut settings_value, &dev_value);
    serde_json::from_value(settings_value).map_err(|e| format!("Failed to apply dev overlay: {e}"))
}

/// Current settings schema version. Bump together with a new arm in
/// [`migrate`]. Migrations are one-off, in-memory rewrites that run on load
/// and are written straight back so they never run twice.
pub const CURRENT_SCHEMA_VERSION: u32 = 5;

const AGENT_CATEGORIES: &[&str] = &[
    "agent.question",
    "agent.plan",
    "agent.approval",
    "agent.turn",
    "agent.turns-missed",
    "agent.failed",
    "agent.interrupted",
    "agent.limited",
    "agent.report",
];

/// An old toggle that was off turns the popups of the categories that
/// replaced it off. One that was on, or never set, leaves their defaults.
fn seed_popups(
    categories: &mut std::collections::BTreeMap<String, models::ActivityCategoryChannels>,
    names: &[&str],
    old: Option<bool>,
) {
    if old != Some(false) {
        return;
    }
    for name in names {
        categories.entry(name.to_string()).or_default().popup = Some(false);
    }
}

/// The GitHub login in an owner that an older remote parser stored with the
/// SSH host of an alias remote still on it: `git@github-work:acme` → `acme`.
fn owner_without_ssh_host(owner: &str) -> &str {
    owner.rsplit([':', '/']).next().unwrap_or(owner)
}

/// Apply one-off migrations for settings written by older versions. Returns
/// `true` when anything changed (the caller persists in that case).
pub fn migrate(settings: &mut AppSettings) -> bool {
    let from = settings.schema_version;
    if from >= CURRENT_SCHEMA_VERSION {
        return false;
    }
    if from < 1 {
        // v1 (2.1.0): the Agent Overview used to default to enabled +
        // auto-open, and `startMinimizedToTray` was a dead toggle that the
        // reveal path now honours. Reset both so nobody's launch behaviour
        // silently changes: the window keeps appearing at startup, and the
        // Agent Overview stops opening a third WebView2 every boot.
        settings.ui.start_minimized_to_tray = false;
    }
    if from < 2 {
        // Direct Anthropic API access was retired in favour of the user's
        // authenticated Claude/Codex CLI. Remove the obsolete credential.
        // Keep the migration pure in unit tests: keyring access would otherwise
        // mutate the developer's real Windows credential store.
        #[cfg(not(test))]
        {
            if let Ok(entry) = crate::keychain::entry("borgdock:claude_api") {
                let _ = entry.delete_credential();
            }
        }
    }
    if from < 3 {
        // v3 (activity journal, #88): every popup comes from an activity
        // entry. The old per-feature toggles seed the categories that replace
        // them, then go; `skip_serializing` drops them on the next save.
        let dispatch = settings.agents.dispatch_notifications.take();
        let n = &mut settings.notifications;
        let categories = &mut n.activity.categories;
        seed_popups(
            categories,
            &["pr.checks-failed", "pr.checks-passed"],
            n.toast_on_check_status_change.take(),
        );
        seed_popups(
            categories,
            &["pr.review", "pr.review-request", "pr.findings"],
            n.toast_on_review_update.take(),
        );
        seed_popups(categories, &["pr.ready"], n.toast_on_mergeable.take());
        seed_popups(categories, AGENT_CATEGORIES, dispatch);
        seed_popups(
            categories,
            &["ci.group-grew"],
            n.ci_failure_group_grows.take(),
        );
        seed_popups(
            categories,
            &["ci.owner-stale"],
            n.ci_failure_owner_stale.take(),
        );
        seed_popups(
            categories,
            &["ci.fix-merged", "ci.seen-after-fix"],
            n.ci_failure_fix_merged.take(),
        );
        n.channels.tray = None;
        n.channels.system = None;
        n.channels.email_digest = None;
    }
    if from < 4 {
        // v4: repositories added from an SSH alias remote before the remote
        // parser learned aliases carry the host in their owner, and every poll
        // of them answers 404. Settings shows the owner but cannot edit it.
        for repo in &mut settings.repos {
            repo.owner = owner_without_ssh_host(&repo.owner).to_string();
        }
        for repo in &mut settings.remote_worktree_repos {
            repo.owner = owner_without_ssh_host(&repo.owner).to_string();
        }
    }
    if from < 5 {
        // v5 (4.17.0): Workstreams is gone. The notes vault sits in the sync
        // folder it kept, so the folder becomes a Notes setting; the rest of
        // the old object is dropped on the next save (`skip_serializing`).
        let retired = settings.workstreams.take().and_then(|w| w.folder);
        if settings.notes_sync_folder.is_none() {
            settings.notes_sync_folder = retired.filter(|folder| !folder.trim().is_empty());
        }
        settings
            .notifications
            .activity
            .categories
            .retain(|category, _| !category.starts_with("workstream."));
    }
    settings.schema_version = CURRENT_SCHEMA_VERSION;
    log::info!("settings: migrated schema {from} -> {CURRENT_SCHEMA_VERSION}");
    true
}

/// Load settings without the `#[tauri::command]` wrapper — callable from other Rust modules.
pub fn load_settings_internal() -> Result<AppSettings, String> {
    let _guard = SETTINGS_IO.lock().unwrap();
    let dir = settings_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create settings dir: {e}"))?;

    let main_path = settings_path();

    let mut settings = if main_path.exists() {
        match fs::read_to_string(&main_path) {
            Ok(json) => match serde_json::from_str::<AppSettings>(&json) {
                Ok(s) => s,
                Err(_) => load_from_backup(&main_path)?,
            },
            Err(_) => load_from_backup(&main_path)?,
        }
    } else {
        load_from_backup(&main_path)?
    };

    if migrate(&mut settings) {
        if let Err(e) = write_settings(&settings) {
            log::warn!("settings: failed to persist migrated settings: {e}");
        }
    } else if let Err(error) = update_settings_files(&main_path, &settings, false) {
        log::warn!("Could not refresh desktop PR link repositories: {error}");
    }

    #[cfg(debug_assertions)]
    {
        return apply_dev_overlay(settings);
    }

    #[allow(unreachable_code)]
    Ok(settings)
}

/// File read + parse + (on first run) Credential Manager writes — all
/// blocking, so this runs on a blocking thread, never inline on the GUI
/// thread the way a sync command would.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn load_settings() -> Result<AppSettings, String> {
    tokio::task::spawn_blocking(|| {
        let mut settings = load_settings_internal()?;
        migrate_credentials_to_keychain(&mut settings);
        Ok(settings)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::merge_json;
    use serde_json::json;

    #[test]
    fn only_checked_repositories_are_exported_and_removed_on_uncheck() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let list = dir.path().join(super::PR_LINK_REPOS_FILE);
        let mut settings: super::AppSettings = serde_json::from_value(json!({"repos": [
            {"owner": "Example", "name": "First", "openPrLinksInBorgDock": true},
            {"owner": "Example", "name": "Other"},
            {"owner": "bad\nother", "name": "repo", "openPrLinksInBorgDock": true}
        ]}))
        .unwrap();
        super::update_settings_files(&path, &settings, true).unwrap();
        assert_eq!(std::fs::read_to_string(&list).unwrap(), "example/first");
        settings = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert!(settings.repos[0].open_pr_links_in_borg_dock);
        assert!(!settings.repos[1].open_pr_links_in_borg_dock);
        std::fs::remove_file(&list).unwrap();
        super::update_settings_files(&path, &settings, false).unwrap();
        assert_eq!(std::fs::read_to_string(&list).unwrap(), "example/first");
        settings.repos[0].open_pr_links_in_borg_dock = false;
        super::update_settings_files(&path, &settings, true).unwrap();
        assert!(!list.exists());
    }

    #[test]
    fn v3_seeds_activity_popups_from_the_old_toggles_and_drops_them() {
        let mut settings: super::AppSettings = serde_json::from_value(json!({
            "schemaVersion": 2,
            "notifications": {
                "toastOnCheckStatusChange": false,
                "toastOnReviewUpdate": true,
                "ciFailureOwnerStale": false,
                "channels": { "tray": true, "system": false, "sound": false, "emailDigest": true }
            },
            "agents": { "dispatchNotifications": false }
        }))
        .unwrap();
        assert!(super::migrate(&mut settings));
        let categories = &settings.notifications.activity.categories;
        assert_eq!(categories["pr.checks-failed"].popup, Some(false));
        assert_eq!(categories["pr.checks-passed"].popup, Some(false));
        assert_eq!(categories["ci.owner-stale"].popup, Some(false));
        assert_eq!(categories["agent.question"].popup, Some(false));
        assert!(
            !categories.contains_key("pr.review"),
            "a toggle that was on keeps the default"
        );
        assert!(
            !categories.contains_key("ci.group-grew"),
            "an unset toggle keeps the default"
        );

        let saved = serde_json::to_value(&settings).unwrap();
        let notifications = &saved["notifications"];
        for gone in [
            "toastOnCheckStatusChange",
            "toastOnReviewUpdate",
            "ciFailureOwnerStale",
        ] {
            assert!(notifications.get(gone).is_none(), "{gone} is written back");
        }
        assert_eq!(notifications["channels"], json!({ "sound": false }));
        assert!(saved["agents"].get("dispatchNotifications").is_none());
        assert!(!super::migrate(&mut settings), "it runs once");
    }

    #[test]
    fn v4_strips_the_ssh_host_from_repository_owners() {
        let mut settings: super::AppSettings = serde_json::from_value(json!({
            "schemaVersion": 3,
            "repos": [
                { "owner": "git@github-borghtdev:borght-dev", "name": "BorgDock" },
                { "owner": "initech", "name": "atlas-api" }
            ],
            "remoteWorktreeRepos": [
                { "id": "mini", "owner": "ssh://git@github-work/acme", "name": "shop" }
            ]
        }))
        .unwrap();
        assert!(super::migrate(&mut settings));
        assert_eq!(settings.repos[0].owner, "borght-dev");
        assert_eq!(settings.repos[1].owner, "initech");
        assert_eq!(settings.remote_worktree_repos[0].owner, "acme");
    }

    #[test]
    fn v5_moves_the_sync_folder_to_notes_and_drops_what_workstreams_left() {
        let mut settings: super::AppSettings = serde_json::from_value(json!({
            "schemaVersion": 4,
            "workstreams": { "folder": "C:/Sync", "deviceLabel": "Laptop" },
            "notifications": { "activity": { "categories": {
                "workstream.ready": { "popup": false },
                "pr.review": { "popup": false }
            } } },
            "agents": { "dispatchPrompts": { "sync": "Sync them", "workstreamReview": "Review it" } }
        }))
        .unwrap();
        assert!(super::migrate(&mut settings));
        assert_eq!(settings.notes_sync_folder.as_deref(), Some("C:/Sync"));
        let categories = &settings.notifications.activity.categories;
        assert!(!categories.contains_key("workstream.ready"));
        assert_eq!(categories["pr.review"].popup, Some(false));

        let saved = serde_json::to_value(&settings).unwrap();
        assert_eq!(saved["notesSyncFolder"], "C:/Sync");
        assert!(saved.get("workstreams").is_none());
        assert_eq!(
            saved["agents"]["dispatchPrompts"],
            json!({ "sync": "Sync them" })
        );
    }

    #[test]
    fn v5_keeps_a_notes_folder_that_is_already_set_and_ignores_a_blank_one() {
        let mut chosen: super::AppSettings = serde_json::from_value(json!({
            "schemaVersion": 4,
            "notesSyncFolder": "D:/Notes",
            "workstreams": { "folder": "C:/Sync" }
        }))
        .unwrap();
        assert!(super::migrate(&mut chosen));
        assert_eq!(chosen.notes_sync_folder.as_deref(), Some("D:/Notes"));

        let mut blank: super::AppSettings = serde_json::from_value(json!({
            "schemaVersion": 4,
            "workstreams": { "folder": "  " }
        }))
        .unwrap();
        assert!(super::migrate(&mut blank));
        assert_eq!(blank.notes_sync_folder, None);
    }

    #[test]
    fn merge_overrides_scalar_values() {
        let mut base = json!({ "a": 1, "b": 2 });
        let overlay = json!({ "b": 99 });
        merge_json(&mut base, &overlay);
        assert_eq!(base, json!({ "a": 1, "b": 99 }));
    }

    #[test]
    fn merge_deep_merges_objects() {
        let mut base = json!({ "github": { "authMethod": "ghCli", "pollInterval": 60 } });
        let overlay = json!({ "github": { "pollInterval": 30 } });
        merge_json(&mut base, &overlay);
        assert_eq!(base["github"]["authMethod"], "ghCli");
        assert_eq!(base["github"]["pollInterval"], 30);
    }

    #[test]
    fn merge_adds_new_keys() {
        let mut base = json!({ "a": 1 });
        let overlay = json!({ "b": 2 });
        merge_json(&mut base, &overlay);
        assert_eq!(base, json!({ "a": 1, "b": 2 }));
    }

    #[test]
    fn merge_replaces_arrays() {
        let mut base = json!({ "repos": [1, 2] });
        let overlay = json!({ "repos": [3] });
        merge_json(&mut base, &overlay);
        assert_eq!(base["repos"], json!([3]));
    }
}

fn load_from_backup(main_path: &PathBuf) -> Result<AppSettings, String> {
    let bak_path = backup_path();
    if bak_path.exists() {
        if let Ok(json) = fs::read_to_string(&bak_path) {
            if let Ok(settings) = serde_json::from_str::<AppSettings>(&json) {
                update_settings_files(main_path, &settings, true)?;
                return Ok(settings);
            }
        }
    }
    let defaults = AppSettings::default();
    update_settings_files(main_path, &defaults, true)?;
    Ok(defaults)
}

/// Save settings to disk without the `#[tauri::command]` wrapper — callable
/// from other Rust modules (e.g. window close handlers).
pub fn save_settings_internal(settings: &AppSettings) -> Result<(), String> {
    let _guard = SETTINGS_IO.lock().unwrap();
    write_settings(settings)
}

pub(crate) fn remove_settings_files() -> Result<(), String> {
    let _guard = SETTINGS_IO.lock().unwrap();
    for path in [
        settings_dir().join(PR_LINK_REPOS_FILE),
        backup_path(),
        settings_path(),
    ] {
        match fs::remove_file(&path) {
            Ok(()) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(format!("Remove {}: {e}", path.display())),
        }
    }
    Ok(())
}

fn write_settings(settings: &AppSettings) -> Result<(), String> {
    let dir = settings_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create settings dir: {e}"))?;

    atomic_write(&backup_path(), settings)?;
    let path = settings_path();
    update_settings_files(&path, settings, true)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_settings(settings: AppSettings) -> Result<(), String> {
    tokio::task::spawn_blocking(move || save_settings_internal(&settings))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}
