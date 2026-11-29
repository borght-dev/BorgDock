//! Tauri commands for the notes vault. Every one is async and does its file
//! I/O on a blocking thread, never inline on the GUI thread.

use super::storage::{self, NoteContent, NoteListing, NoteWriteOutcome};
use std::path::PathBuf;

/// The sync folder keeps notes in a folder of their own.
const SYNC_SUBFOLDER: &str = "BorgDock Notes";

/// The vault: a folder of its own inside the sync folder when one is set in
/// settings, else the app's own data folder.
fn folder_of(folder: Option<String>) -> PathBuf {
    match folder.filter(|f| !f.trim().is_empty()) {
        Some(folder) => PathBuf::from(folder.trim()).join(SYNC_SUBFOLDER),
        None => crate::app_data::directory().join("notes"),
    }
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

/// The vault folder for `folder` (the sync folder, or none).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_folder_path(folder: Option<String>) -> Result<String, String> {
    Ok(folder_of(folder).to_string_lossy().to_string())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_list(folder: Option<String>) -> Result<NoteListing, String> {
    blocking(move || storage::list(&folder_of(folder))).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_read_many(
    folder: Option<String>,
    paths: Vec<String>,
) -> Result<Vec<NoteContent>, String> {
    blocking(move || Ok(storage::read_many(&folder_of(folder), &paths))).await
}

/// Write a note over `base`, the text last read; `None` creates it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_write(
    folder: Option<String>,
    path: String,
    contents: String,
    base: Option<String>,
) -> Result<NoteWriteOutcome, String> {
    blocking(move || storage::write(&folder_of(folder), &path, &contents, base.as_deref())).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_rename(folder: Option<String>, from: String, to: String) -> Result<(), String> {
    blocking(move || storage::rename(&folder_of(folder), &from, &to)).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_save_folder(
    folder: Option<String>,
    path: String,
    from: Option<String>,
) -> Result<(), String> {
    blocking(move || storage::save_folder(&folder_of(folder), &path, from.as_deref())).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_trash(
    folder: Option<String>,
    path: String,
    is_folder: Option<bool>,
) -> Result<(), String> {
    blocking(move || {
        let vault = folder_of(folder);
        if is_folder == Some(true) {
            storage::trash_folder(&vault, &path)
        } else {
            storage::trash(&vault, &path)
        }
    })
    .await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_save_attachment(
    folder: Option<String>,
    filename: String,
    data: String,
) -> Result<String, String> {
    blocking(move || super::archive::save_attachment(&folder_of(folder), &filename, &data)).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_read_image(folder: Option<String>, id: String) -> Result<String, String> {
    blocking(move || super::archive::image(&folder_of(folder), &id)).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_open_attachment(folder: Option<String>, id: String) -> Result<(), String> {
    blocking(move || {
        let file = super::archive::attachment(&folder_of(folder), &id)?;
        if file
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
        {
            tauri_plugin_opener::open_path(file, None::<&str>).map_err(|e| e.to_string())
        } else {
            tauri_plugin_opener::reveal_item_in_dir(file).map_err(|e| e.to_string())
        }
    })
    .await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_revisions(folder: Option<String>, path: String) -> Result<Vec<String>, String> {
    blocking(move || super::archive::revisions(&folder_of(folder), &path)).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn notes_revision(
    folder: Option<String>,
    path: String,
    id: String,
) -> Result<String, String> {
    blocking(move || super::archive::revision(&folder_of(folder), &path, &id)).await
}
