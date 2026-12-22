use keyring::Entry;

pub(crate) fn entry(service: &str) -> Result<Entry, String> {
    Entry::new("borgdock", &crate::app_data::credential_service(service))
        .map_err(|e| format!("Keychain error: {e}"))
}

// Every command here talks to the OS credential store (Windows Credential
// Manager / Keychain / Secret Service), which is a blocking round-trip. They
// are async + `spawn_blocking` so they never run inline on the GUI thread.

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn get_credential(service: String) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || get_credential_blocking(&service))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

/// Why the credential store gave no answer.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum ReadError {
    /// The keyring is locked, or the user dismissed the prompt to unlock it.
    NoAccess,
    Other(String),
}

impl std::fmt::Display for ReadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoAccess => write!(
                f,
                "The system keyring is locked. Unlock it, and BorgDock reads it again."
            ),
            Self::Other(error) => write!(f, "Failed to read credential: {error}"),
        }
    }
}

pub(crate) fn get_credential_blocking(service: &str) -> Result<Option<String>, String> {
    read_credential_blocking(service).map_err(|e| e.to_string())
}

pub(crate) fn read_credential_blocking(service: &str) -> Result<Option<String>, ReadError> {
    match entry(service).map_err(ReadError::Other)?.get_password() {
        Ok(pw) => {
            log::info!(
                "keychain: get_credential '{service}' → hit ({} chars)",
                pw.len()
            );
            Ok(Some(pw))
        }
        Err(keyring::Error::NoEntry) => {
            log::info!("keychain: get_credential '{service}' → no entry");
            Ok(None)
        }
        Err(e) => {
            log::error!("keychain: get_credential '{service}' → error: {e}");
            Err(match e {
                keyring::Error::NoStorageAccess(_) => ReadError::NoAccess,
                e => ReadError::Other(e.to_string()),
            })
        }
    }
}

/// Whether the default keyring is locked. Reading this property raises no
/// unlock prompt. `None` when the Secret Service doesn't answer.
#[cfg(target_os = "linux")]
pub(crate) fn is_locked() -> Option<bool> {
    use gtk::{gio, glib, prelude::*};

    const TIMEOUT_MS: i32 = 2_000;
    let connection = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
    let answer = connection
        .call_sync(
            Some("org.freedesktop.secrets"),
            "/org/freedesktop/secrets/aliases/default",
            "org.freedesktop.DBus.Properties",
            "Get",
            Some(&("org.freedesktop.Secret.Collection", "Locked").to_variant()),
            None,
            gio::DBusCallFlags::NO_AUTO_START,
            TIMEOUT_MS,
            gio::Cancellable::NONE,
        )
        .ok()?;
    answer.get::<(glib::Variant,)>()?.0.get::<bool>()
}

/// Only the Secret Service can be asked without raising a prompt.
#[cfg(not(target_os = "linux"))]
pub(crate) fn is_locked() -> Option<bool> {
    None
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn set_credential(service: String, secret: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_credential_blocking(&service, &secret))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

pub(crate) fn set_credential_blocking(service: &str, secret: &str) -> Result<(), String> {
    let result = entry(service)?
        .set_password(secret)
        .map_err(|e| format!("Failed to store credential: {e}"));
    match &result {
        Ok(()) => log::info!(
            "keychain: set_credential '{service}' ← stored ({} chars)",
            secret.len()
        ),
        Err(e) => log::error!("keychain: set_credential '{service}' ← failed: {e}"),
    }
    result
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn delete_credential(service: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || delete_credential_blocking(&service))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

pub(crate) fn delete_credential_blocking(service: &str) -> Result<(), String> {
    match entry(service)?.delete_credential() {
        Ok(()) => {
            log::info!("keychain: delete_credential '{service}' → deleted");
            Ok(())
        }
        Err(keyring::Error::NoEntry) => {
            log::info!("keychain: delete_credential '{service}' → no entry");
            Ok(())
        }
        Err(e) => {
            log::error!("keychain: delete_credential '{service}' → error: {e}");
            Err(format!("Failed to delete credential: {e}"))
        }
    }
}
