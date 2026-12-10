use gtk::{gdk, gio, glib, prelude::*};

const SCHEMA: &str = "com.borgdock.shortcuts";
const EXTENSION: &str = "borgdock-placement@borgdock.dev";

pub(super) fn is_active() -> bool {
    std::env::var("XDG_SESSION_TYPE").as_deref() == Ok("wayland")
        && super::linux_tray::gnome_service_is_active("com.borgdock.GnomeHotkeys")
}

pub(super) fn update_user_shortcuts(main: &str, flyout: &str) -> Result<(), String> {
    let main = accelerator(main)?;
    let flyout = accelerator(flyout)?;
    let dir = glib::user_data_dir()
        .join("gnome-shell/extensions")
        .join(EXTENSION)
        .join("schemas");
    let source = gio::SettingsSchemaSource::from_directory(
        dir,
        gio::SettingsSchemaSource::default().as_ref(),
        false,
    )
    .map_err(|error| error.to_string())?;
    let schema = source
        .lookup(SCHEMA, false)
        .ok_or("BorgDock shortcut schema is missing")?;
    let settings = gio::Settings::new_full(&schema, None::<&gio::SettingsBackend>, None);
    settings.delay();
    for (name, value) in [("borgdock-main", main), ("borgdock-flyout", flyout)] {
        let bindings: Vec<_> = value.into_iter().collect();
        settings
            .set_strv(name, bindings.as_slice())
            .map_err(|error| error.to_string())?;
    }
    settings.apply();
    Ok(())
}

fn accelerator(shortcut: &str) -> Result<Option<String>, String> {
    if shortcut.is_empty() {
        return Ok(None);
    }
    let (modifiers, key) = shortcut
        .rsplit_once('+')
        .ok_or("Shortcut needs a modifier and a key")?;
    let mut result = String::new();
    for modifier in modifiers.split('+') {
        result.push_str(match modifier.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => "<Control>",
            "alt" => "<Alt>",
            "shift" => "<Shift>",
            "super" | "win" | "meta" | "cmd" => "<Super>",
            _ => return Err(format!("Unsupported shortcut modifier: {modifier}")),
        });
    }
    let keyval = match key {
        "ArrowUp" => gdk::keys::constants::Up,
        "ArrowDown" => gdk::keys::constants::Down,
        "ArrowLeft" => gdk::keys::constants::Left,
        "ArrowRight" => gdk::keys::constants::Right,
        "Enter" => gdk::keys::constants::Return,
        "PageUp" => gdk::keys::constants::Page_Up,
        "PageDown" => gdk::keys::constants::Page_Down,
        "Backspace" => gdk::keys::constants::BackSpace,
        _ => match key.chars().collect::<Vec<_>>().as_slice() {
            [character] => gdk::keys::Key::from_unicode(*character).to_lower(),
            _ => gdk::keys::Key::from_name(key),
        },
    };
    if keyval == gdk::keys::constants::VoidSymbol {
        return Err(format!("Unsupported shortcut key: {key}"));
    }
    let name = keyval
        .name()
        .ok_or_else(|| format!("Unsupported shortcut key: {key}"))?;
    result.push_str(&name);
    Ok(Some(result))
}
