//! Vault attachments and the revision archive for each note.
use super::storage::{resolve, write_atomically};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub(super) fn private_dir(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let path = parent.join(name);
    match fs::create_dir(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e.to_string()),
        _ => {}
    }
    if !path.symlink_metadata().map_err(|e| e.to_string())?.is_dir() {
        return Err("Expected a vault directory.".into());
    }
    Ok(path)
}

fn new_file(dir: &Path, name: &str, data: &[u8]) -> Result<(), String> {
    let path = dir.join(name);
    let mut file = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    if let Err(error) = file.write_all(data).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(path);
        return Err(error.to_string());
    }
    Ok(())
}

const MAX_BYTES: usize = 32 * 1024 * 1024;

pub fn save_attachment(dir: &Path, filename: &str, data: &str) -> Result<String, String> {
    if data.len() > MAX_BYTES.div_ceil(3) * 4 {
        return Err("Attachments must fit within 32 MB.".into());
    }
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("Attachments must fit within 32 MB.".into());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let folder = private_dir(dir, "Attachments")?;
    let name: String = filename
        .chars()
        .take(120)
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let id = format!("{}-{}", uuid::Uuid::new_v4(), name.trim_end_matches('.'));
    new_file(&folder, &id, &bytes)?;
    Ok(id)
}

pub(super) fn managed_attachment(id: &str) -> bool {
    id.as_bytes().get(36) == Some(&b'-')
        && id
            .get(..36)
            .is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".-_".contains(&c))
}

pub fn attachment(dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !managed_attachment(id) {
        return Err("Invalid attachment name.".into());
    }
    let folder = dir.join("Attachments");
    let file = folder.join(id);
    if !folder
        .symlink_metadata()
        .map_err(|e| e.to_string())?
        .is_dir()
        || !file
            .symlink_metadata()
            .map_err(|e| e.to_string())?
            .is_file()
    {
        return Err("Attachment unavailable.".into());
    }
    Ok(file)
}

pub fn image(dir: &Path, id: &str) -> Result<String, String> {
    let file = attachment(dir, id)?;
    let mime = match file
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => return Err("Unsupported image format.".into()),
    };
    if file.metadata().map_err(|e| e.to_string())?.len() > MAX_BYTES as u64 {
        return Err("Image exceeds 32 MB.".into());
    }
    Ok(format!(
        "data:{mime};base64,{}",
        STANDARD.encode(fs::read(file).map_err(|e| e.to_string())?)
    ))
}

// Each note's archive sits beside it, so moving an entire folder carries its history.
fn history_dir(file: &Path, create: bool) -> Result<Option<PathBuf>, String> {
    let parent = file.parent().ok_or("Missing note folder.")?;
    let key = file
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Invalid note name.")?;
    let mut folder = parent.to_owned();
    for part in [".history", key] {
        if create {
            folder = private_dir(&folder, part)?;
        } else {
            folder.push(part);
            match folder.symlink_metadata() {
                Ok(m) if m.is_dir() => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                _ => return Err("Invalid history directory.".into()),
            }
        }
    }
    Ok(Some(folder))
}

fn revision_ids(folder: &Path) -> Result<Vec<String>, String> {
    let mut ids = Vec::new();
    for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let id = entry.file_name().to_string_lossy().into_owned();
        if entry.file_type().map_err(|e| e.to_string())?.is_file() && valid_revision(&id) {
            ids.push(id);
        }
    }
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids)
}

fn valid_revision(id: &str) -> bool {
    id.split_once('-').is_some_and(|(stamp, uuid)| {
        stamp.len() == 20
            && stamp.bytes().all(|c| c.is_ascii_digit())
            && uuid::Uuid::parse_str(uuid).is_ok()
    })
}

pub fn write_with_history(file: &Path, before: &str, contents: &str) -> Result<(), String> {
    let folder = history_dir(file, true)?.ok_or("Missing history directory.")?;
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let existing = revision_ids(&folder)?;
    let previous = existing
        .first()
        .and_then(|id| id[..20].parse::<u128>().ok())
        .unwrap_or(0);
    let stamp = stamp.max(previous + 1);
    let name = format!("{stamp:020}-{}", uuid::Uuid::new_v4());
    let snapshot = folder.join(name);
    write_atomically(&snapshot, before)?;
    if let Err(error) = write_atomically(file, contents) {
        if let Err(cleanup) = fs::remove_file(&snapshot) {
            log::warn!("Could not remove uncommitted note revision: {cleanup}");
        }
        return Err(error);
    }
    for id in existing.iter().skip(99) {
        if let Err(error) = fs::remove_file(folder.join(id)) {
            log::warn!("Could not prune old note revision: {error}");
        }
    }
    Ok(())
}

pub fn revisions(dir: &Path, path: &str) -> Result<Vec<String>, String> {
    match history_dir(&resolve(dir, path)?, false)? {
        Some(folder) => revision_ids(&folder),
        None => Ok(Vec::new()),
    }
}

pub fn revision(dir: &Path, path: &str, id: &str) -> Result<String, String> {
    if !valid_revision(id) {
        return Err("Invalid revision.".into());
    }
    let folder = history_dir(&resolve(dir, path)?, false)?.ok_or("Revision unavailable.")?;
    let file = folder.join(id);
    if !file
        .symlink_metadata()
        .map_err(|e| e.to_string())?
        .is_file()
    {
        return Err("Invalid revision file.".into());
    }
    fs::read_to_string(file).map_err(|e| e.to_string())
}

pub fn move_note(source: &Path, target: &Path) -> Result<(), String> {
    let history = history_dir(source, false)?;
    if let Some(old) = history {
        let parent = private_dir(target.parent().ok_or("Missing note folder.")?, ".history")?;
        let new = parent.join(target.file_name().ok_or("Missing note name.")?);
        if new.exists() && old.canonicalize().ok() != new.canonicalize().ok() {
            return Err("The destination already has note history.".into());
        }
        fs::rename(&old, &new).map_err(|e| e.to_string())?;
        if let Err(error) = fs::rename(source, target) {
            fs::rename(new, old)
                .map_err(|e| format!("{error}; moving history back failed: {e}"))?;
            return Err(error.to_string());
        }
        Ok(())
    } else {
        fs::rename(source, target).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::super::storage::{rename, trash, write, NoteWriteOutcome};
    use super::*;

    #[test]
    fn snapshots_guarded_saves_and_moves_the_archive_with_the_note() {
        let vault = tempfile::tempdir().unwrap();
        let dir = vault.path();
        write(dir, "Draft.md", "before", None).unwrap();
        write(dir, "Draft.md", "after", Some("before")).unwrap();
        assert!(matches!(
            write(dir, "Draft.md", "stale", Some("before")).unwrap(),
            NoteWriteOutcome::Conflict { .. }
        ));
        write(dir, "Draft.md", "after", Some("after")).unwrap();
        rename(dir, "Draft.md", "Work/Plan.md").unwrap();
        let ids = revisions(dir, "Work/Plan.md").unwrap();
        assert_eq!(ids.len(), 1);
        assert_eq!(revision(dir, "Work/Plan.md", &ids[0]).unwrap(), "before");
        trash(dir, "Work/Plan.md").unwrap();
        assert!(revisions(dir, "Work/Plan.md").unwrap().is_empty());
    }

    #[test]
    fn failed_note_commit_keeps_all_previous_revisions() {
        let vault = tempfile::tempdir().unwrap();
        let file = vault.path().join("Plan.md");
        fs::create_dir(&file).unwrap();
        let folder = history_dir(&file, true).unwrap().unwrap();
        for stamp in 0..100 {
            let id = format!("{stamp:020}-{}", uuid::Uuid::new_v4());
            fs::write(folder.join(id), "old").unwrap();
        }
        let before = revision_ids(&folder).unwrap();
        assert!(write_with_history(&file, "old", "new").is_err());
        assert_eq!(revision_ids(&folder).unwrap(), before);
    }

    #[test]
    fn stores_duplicate_filenames_separately_and_rejects_nonlocal_references() {
        let vault = tempfile::tempdir().unwrap();
        let dir = vault.path();
        let id = save_attachment(dir, "../photo.png", "YQ==").unwrap();
        assert_ne!(id, save_attachment(dir, "../photo.png", "Yg==").unwrap());
        assert_eq!(image(dir, &id).unwrap(), "data:image/png;base64,YQ==");
        assert!(attachment(dir, "../photo.png").is_err());
        assert!(revision(dir, "Draft.md", "../../file").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_redirected_attachment_and_history_directories() {
        use std::os::unix::fs::symlink;
        let vault = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        symlink(outside.path(), vault.path().join("Attachments")).unwrap();
        symlink(outside.path(), vault.path().join(".history")).unwrap();
        assert!(save_attachment(vault.path(), "test.pdf", "YQ==").is_err());
        write(vault.path(), "Plan.md", "original", None).unwrap();
        assert!(write(vault.path(), "Plan.md", "other", Some("original")).is_err());
        assert_eq!(
            fs::read_to_string(vault.path().join("Plan.md")).unwrap(),
            "original"
        );
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }
}
