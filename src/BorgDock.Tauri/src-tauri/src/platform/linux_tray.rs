use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use gtk::{gdk, gio, glib, prelude::*};
use tauri::{AppHandle, Manager, WebviewWindow};

const WATCHER: &str = "org.kde.StatusNotifierWatcher";
const ITEM_INTERFACE: &str = "org.kde.StatusNotifierItem";
// tray-icon creates this Ayatana object for the tray named "main".
const ITEM_PATH: &str = "/org/ayatana/NotificationItem/tray_icon_tray_app_main";

const MENU_PATH: &str = "/org/ayatana/NotificationItem/tray_icon_tray_app_main/Menu";
const MENU_INTERFACE: &str = "com.canonical.dbusmenu";
const GNOME_PLACEMENT_SERVICE: &str = "com.borgdock.GnomeIntegration";

#[derive(Default)]
struct Activation {
    token: Option<(String, Instant)>,
    timestamp: Option<(u32, Instant)>,
}

#[derive(Default)]
struct PendingActivation {
    tray: Arc<Mutex<Activation>>,
    shortcuts: Mutex<HashMap<&'static str, (String, Instant)>>,
}

pub(super) fn enable_activation(app: &AppHandle) -> Result<(), gtk::glib::Error> {
    let connection = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE)?;
    let watcher = Arc::new(Mutex::new(None::<String>));
    let appeared = watcher.clone();
    let vanished = watcher.clone();
    gio::bus_watch_name_on_connection(
        &connection,
        WATCHER,
        gio::BusNameWatcherFlags::NONE,
        move |_, _, owner| *appeared.lock().unwrap() = Some(owner.into()),
        move |_, _| *vanished.lock().unwrap() = None,
    );

    let state = PendingActivation::default();
    let pending = state.tray.clone();
    app.manage(state);
    let app = app.clone();
    // Ayatana exports the item and its menu. Handle the two additional
    // StatusNotifier methods on the shared session connection.
    connection.add_filter(move |connection, message, incoming| {
        if !incoming
            || message.message_type() != gio::DBusMessageType::MethodCall
            || !message
                .sender()
                .as_deref()
                .is_some_and(|sender| watcher.lock().unwrap().as_deref() == Some(sender))
        {
            return Some(message.clone());
        }

        let path = message.path();
        let interface = message.interface();
        let member = message.member();
        if path.as_deref() == Some(MENU_PATH)
            && interface.as_deref() == Some(MENU_INTERFACE)
            && member.as_deref() == Some("Event")
        {
            if let Some((_, event, _, timestamp)) = message
                .body()
                .and_then(|body| body.get::<(i32, String, glib::Variant, u32)>())
            {
                if event == "clicked" && timestamp != 0 {
                    pending.lock().unwrap().timestamp = Some((timestamp, Instant::now()));
                }
            }
            return Some(message.clone());
        }
        if path.as_deref() != Some(ITEM_PATH) || interface.as_deref() != Some(ITEM_INTERFACE) {
            return Some(message.clone());
        }

        match member.as_deref() {
            Some("ProvideXdgActivationToken") => {
                let Some((token,)) = message.body().and_then(|body| body.get::<(String,)>()) else {
                    return Some(message.clone());
                };
                pending.lock().unwrap().token = Some((token, Instant::now()));
            }
            Some("XAyatanaSecondaryActivate") => {
                if let Some((timestamp,)) = message.body().and_then(|body| body.get::<(u32,)>()) {
                    if timestamp != 0 {
                        pending.lock().unwrap().timestamp = Some((timestamp, Instant::now()));
                    }
                }
                super::tray::queue_flyout(&app);
            }
            Some("Activate" | "SecondaryActivate") => super::tray::queue_flyout(&app),
            _ => return Some(message.clone()),
        }
        let _ =
            connection.send_message(&message.new_method_reply(), gio::DBusSendMessageFlags::NONE);
        None
    });
    Ok(())
}

pub(super) fn remember_shortcut_activation(app: &AppHandle, label: &'static str, token: String) {
    if let Some(pending) = app.try_state::<PendingActivation>() {
        let mut shortcuts = pending.shortcuts.lock().unwrap();
        if token.is_empty() {
            shortcuts.remove(label);
        } else {
            shortcuts.insert(label, (token, Instant::now()));
        }
    }
}

pub(super) fn discard_shortcut_activation(win: &WebviewWindow) {
    if let Some(pending) = win.try_state::<PendingActivation>() {
        pending.shortcuts.lock().unwrap().remove(win.label());
    }
}

pub(super) fn activate_window(win: &WebviewWindow, use_tray: bool) -> bool {
    let (Some(pending), Ok(window)) = (win.try_state::<PendingActivation>(), win.gtk_window())
    else {
        return false;
    };
    let shortcut = pending.shortcuts.lock().unwrap().remove(win.label());
    let activation = match shortcut {
        Some(token) => Activation {
            token: Some(token),
            timestamp: None,
        },
        None if use_tray => std::mem::take(&mut *pending.tray.lock().unwrap()),
        None => return false,
    };
    if window.display().type_().name() == "GdkX11Display" {
        if let Some((timestamp, received)) = activation.timestamp {
            if received.elapsed() < Duration::from_secs(5) {
                window.present_with_time(timestamp);
                return true;
            }
        }
    }
    if let Some((token, received)) = activation.token {
        if !token.is_empty() && received.elapsed() < Duration::from_secs(5) {
            window.set_startup_id(&token);
            log::info!("GNOME activation requested for {}", win.label());
            return true;
        }
    }
    false
}

pub(super) fn use_xwayland_for_flyout(win: &WebviewWindow) {
    let Ok(window) = win.gtk_window() else {
        return;
    };
    if window.display().type_().name() != "GdkWaylandDisplay"
        || !std::env::var("XDG_CURRENT_DESKTOP")
            .is_ok_and(|desktop| desktop.split(':').any(|name| name == "GNOME"))
        || gnome_places_native_flyout()
        || std::env::var("WEBKIT_DISABLE_COMPOSITING_MODE").as_deref() != Ok("1")
    {
        return;
    }
    let Ok(name) = std::env::var("DISPLAY") else {
        return;
    };
    if name.is_empty() {
        return;
    }
    // GNOME can place an XWayland flyout at an absolute position. Leave
    // the other windows on Wayland so GTK draws them at the native scale.
    let display = gdk::DisplayManager::get()
        .list_displays()
        .into_iter()
        .find(|display| display.name() == name.as_str())
        .or_else(|| gdk::Display::open(&name));
    if let Some(display) = display {
        window.set_screen(&display.default_screen());
    }
}

fn gnome_places_native_flyout() -> bool {
    gnome_service_is_active(GNOME_PLACEMENT_SERVICE)
}

pub(super) fn gnome_service_is_active(service: &str) -> bool {
    let Ok(connection) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) else {
        return false;
    };
    connection
        .call_sync(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            "org.freedesktop.DBus",
            "NameHasOwner",
            Some(&(service,).to_variant()),
            None,
            gio::DBusCallFlags::NONE,
            500,
            gio::Cancellable::NONE,
        )
        .ok()
        .and_then(|response| response.get::<(bool,)>())
        == Some((true,))
}
