//! What starts BorgDock at login on Linux. The autostart plugin writes the
//! path of the executable, which skips the launcher script a menu entry may
//! point at, and with it the software compositing that keeps WebKitGTK from
//! crashing in some graphics drivers. The login entry starts the same command
//! as the menu entry instead.

#[cfg(target_os = "linux")]
const MENU_ENTRY: &str = "applications/com.borgdock.app.desktop";
/// The autostart plugin always writes below `~/.config`, whatever
/// `XDG_CONFIG_HOME` says.
#[cfg(target_os = "linux")]
const LOGIN_ENTRY: &str = ".config/autostart/BorgDock.desktop";

/// Called after the autostart plugin wrote or found its entry.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn autostart_use_launcher() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if crate::app_data::may_change_desktop_integration() {
        return tokio::task::spawn_blocking(use_launcher)
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn use_launcher() -> Result<(), String> {
    let (Some(home), Some(data)) = (dirs::home_dir(), dirs::data_dir()) else {
        return Ok(());
    };
    let login_entry = home.join(LOGIN_ENTRY);
    let (Ok(login), Ok(menu)) = (
        std::fs::read_to_string(&login_entry),
        std::fs::read_to_string(data.join(MENU_ENTRY)),
    ) else {
        // Not started at login, or not installed with a menu entry.
        return Ok(());
    };
    if let Some(updated) = with_menu_command(&login, &menu) {
        std::fs::write(&login_entry, updated)
            .map_err(|e| format!("Could not update {}: {e}", login_entry.display()))?;
        log::info!("autostart: login now starts BorgDock through its menu entry's command");
    }
    Ok(())
}

/// The login entry with the menu entry's command, or `None` when it has it.
#[cfg(any(target_os = "linux", test))]
fn with_menu_command(login: &str, menu: &str) -> Option<String> {
    let command = exec_of(menu)?
        .split(' ')
        // `%u` and its kind stand for what the user opened; at login that is nothing.
        .filter(|word| !matches!(word.as_bytes(), [b'%', code] if code.is_ascii_alphabetic()))
        .collect::<Vec<_>>()
        .join(" ");
    let command = command.trim();
    if command.is_empty() || exec_of(login)?.trim() == command {
        return None;
    }
    let lines: Vec<String> = login
        .lines()
        .map(|line| match line.strip_prefix("Exec=") {
            Some(_) => format!("Exec={command}"),
            None => line.to_string(),
        })
        .collect();
    Some(format!("{}\n", lines.join("\n")))
}

#[cfg(any(target_os = "linux", test))]
fn exec_of(entry: &str) -> Option<&str> {
    entry
        .lines()
        .take_while(|line| !line.starts_with("[Desktop Action"))
        .find_map(|line| line.strip_prefix("Exec="))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What auto-launch 0.5 writes.
    const LOGIN: &str = "[Desktop Entry]\nType=Application\nVersion=1.0\nName=BorgDock\n\
        Comment=BorgDockstartup script\nExec=/opt/borgdock/borgdock.bin \n\
        StartupNotify=false\nTerminal=false";

    #[test]
    fn login_starts_the_menu_entrys_launcher() {
        let menu = "[Desktop Entry]\nName=BorgDock\nExec=\"/home/me/.local/bin/borgdock\" %u\n";
        let updated = with_menu_command(LOGIN, menu).expect("a new entry");
        assert_eq!(
            updated,
            format!("{LOGIN}\n").replace(
                "Exec=/opt/borgdock/borgdock.bin ",
                "Exec=\"/home/me/.local/bin/borgdock\""
            )
        );
        assert_eq!(with_menu_command(&updated, menu), None, "written once");
    }

    #[test]
    fn the_gnome_installers_escaped_command_survives() {
        let command = r#"sh -c "exec \\"\\${XDG_DATA_HOME:-\\$HOME/.local/share}/borgdock/borgdock\\" \\"\\$@\\"" borgdock"#;
        let menu = format!("[Desktop Entry]\nExec={command} %u\nIcon=com.borgdock.app\n");
        let updated = with_menu_command(LOGIN, &menu).expect("a new entry");
        assert_eq!(exec_of(&updated), Some(command));
    }

    #[test]
    fn an_entry_without_a_command_changes_nothing() {
        assert_eq!(
            with_menu_command(LOGIN, "[Desktop Entry]\nName=BorgDock\n"),
            None
        );
        assert_eq!(with_menu_command(LOGIN, "[Desktop Entry]\nExec=%u\n"), None);
        assert_eq!(
            with_menu_command("[Desktop Entry]\n", "Exec=borgdock\n"),
            None
        );
    }
}
