use std::sync::Mutex;
use tauri::webview::WebviewWindowBuilder;
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Static description of a window opened by a global hotkey. All windows that
/// fit this shape (the palettes + SQL workbench) go through one
/// `open_or_toggle_palette` code path. Agent Overview is excluded — it has
/// settings-driven geometry that doesn't fit a const spec.
struct PaletteSpec {
    /// Stable label used by Tauri to look up the window.
    label: &'static str,
    /// Title shown in Alt+Tab and in OS chrome (when `decorations` is true).
    title: &'static str,
    /// Frontend HTML asset path, e.g. "sql.html". Resolved by Tauri's bundler.
    url: &'static str,
    /// Initial size in DIPs.
    inner_size: (f64, f64),
    /// Optional minimum size in DIPs.
    min_inner_size: Option<(f64, f64)>,
    /// Show OS chrome? Palettes and SQL run chromeless and render their own
    /// title bar via WindowTitleBar.
    decorations: bool,
    /// Hide from taskbar / Alt+Tab. True for HUD-style palettes; SQL stays in
    /// the taskbar so users can app-switch back to it.
    skip_taskbar: bool,
    /// User-resizable.
    resizable: bool,
}

pub(crate) fn is_reusable_tool_window(label: &str) -> bool {
    matches!(
        label,
        "worktree-palette" | "note-capture" | "work-item-palette" | "sql"
    )
}

const SQL_SPEC: PaletteSpec = PaletteSpec {
    label: "sql",
    title: "BorgDock SQL",
    url: "sql.html",
    inner_size: (900.0, 650.0),
    min_inner_size: None,
    decorations: false,
    skip_taskbar: false,
    resizable: true,
};

const NOTE_CAPTURE_SPEC: PaletteSpec = PaletteSpec {
    label: "note-capture",
    title: "BorgDock Quick Note",
    url: "note-capture.html",
    inner_size: (560.0, 230.0),
    min_inner_size: Some((420.0, 200.0)),
    decorations: false,
    skip_taskbar: true,
    resizable: true,
};

const WORK_ITEM_PALETTE_SPEC: PaletteSpec = PaletteSpec {
    label: "work-item-palette",
    title: "BorgDock Work Item Palette",
    url: "work-item-palette.html",
    inner_size: (720.0, 640.0),
    min_inner_size: Some((480.0, 400.0)),
    decorations: false,
    skip_taskbar: true,
    resizable: true,
};

const WORKTREE_PALETTE_SPEC: PaletteSpec = PaletteSpec {
    label: "worktree-palette",
    title: "BorgDock Worktrees",
    url: "worktree.html",
    inner_size: (520.0, 420.0),
    min_inner_size: Some((400.0, 300.0)),
    decorations: false,
    skip_taskbar: true,
    resizable: true,
};

/// Hotkey → spec table. Used to build every fixed hotkey callback
/// identically in `register_fixed_hotkeys`.
const PALETTE_HOTKEYS: &[(&str, &PaletteSpec)] = &[
    ("Ctrl+F7", &WORKTREE_PALETTE_SPEC),
    ("Ctrl+F8", &NOTE_CAPTURE_SPEC),
    ("Ctrl+F9", &WORK_ITEM_PALETTE_SPEC),
    ("Ctrl+F10", &SQL_SPEC),
];

/// Smart-toggle entry point used by every palette/SQL hotkey.
///
/// Behavior table:
/// - window doesn't exist            → build it (invisible; React reveals via window_ready)
/// - window exists, focused+visible  → hide it (user is dismissing)
/// - window exists, visible, !focused → unminimize + show + focus (raise to front).
///   Don't emit `palette-shown` — the user expects existing input/state to
///   be preserved when raising from the background.
/// - window exists, hidden            → unminimize + show + focus + emit
///   `palette-shown` so the React side resets transient state (clears query,
///   refocuses input).
///
/// Replaces the previous `is_visible`-only toggle, which conflated "occluded"
/// with "hidden" and made hotkey-from-other-app require two presses to focus.
/// SQL previously had no toggle at all (re-press always raised), which fixed
/// the focus issue but broke press-twice-to-dismiss. This unifies both.
///
/// MUST run on the main GUI thread — does WebviewWindowBuilder work and Win32
/// focus APIs that have thread affinity.
fn open_palette_window(
    app: &tauri::AppHandle,
    spec: &PaletteSpec,
    toggle_if_focused: bool,
) -> Result<(), String> {
    let label = spec.label;
    if let Some(win) = app.get_webview_window(label) {
        let is_focused = win.is_focused().unwrap_or(false);
        let is_visible = win.is_visible().unwrap_or(false);
        log::info!("palette[{label}]: existing (visible={is_visible}, focused={is_focused})");
        if toggle_if_focused && is_focused && is_visible {
            log::info!("palette[{label}]: focused → hide");
            super::window::hide_window(&win)?;
        } else {
            log::info!("palette[{label}]: not focused → raise + focus");
            win.unminimize().map_err(|e| e.to_string())?;
            win.show().map_err(|e| e.to_string())?;
            super::window::focus_window(&win, false)?;
            if !is_visible {
                let _ = win.emit("palette-shown", ());
            }
        }
        return Ok(());
    }

    log::info!("palette[{label}]: building new window");
    let t0 = std::time::Instant::now();
    let mut builder =
        WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App(spec.url.into()))
            .title(spec.title)
            .inner_size(spec.inner_size.0, spec.inner_size.1)
            .decorations(spec.decorations)
            .resizable(spec.resizable)
            .center()
            .visible(false)
            .focused(true);
    if label == "note-capture" {
        builder = builder.disable_drag_drop_handler();
    }
    if spec.skip_taskbar {
        builder = builder.skip_taskbar(true);
    }
    if let Some((w, h)) = spec.min_inner_size {
        builder = builder.min_inner_size(w, h);
    }
    let win = builder.build().map_err(|e| {
        let message = format!("palette[{label}]: build failed in {:?}: {e}", t0.elapsed());
        log::error!("{message}");
        message
    })?;
    log::info!("palette[{label}]: build succeeded in {:?}", t0.elapsed());
    crate::platform::window_geometry::persist_window_geometry(app, &win, spec.label);
    Ok(())
}

fn spec_for_tool(tool: &str) -> Option<&'static PaletteSpec> {
    match tool {
        "worktrees" => Some(&WORKTREE_PALETTE_SPEC),
        "note-capture" => Some(&NOTE_CAPTURE_SPEC),
        "work-items" => Some(&WORK_ITEM_PALETTE_SPEC),
        "sql" => Some(&SQL_SPEC),
        _ => None,
    }
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_tool_window(app: tauri::AppHandle, tool: String) -> Result<(), String> {
    let spec = spec_for_tool(&tool).ok_or_else(|| format!("Unknown tool window: {tool}"))?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let _ = tx.send(open_palette_window(&app_for_run, spec, false));
    })
    .map_err(|e| e.to_string())?;
    crate::platform::window::main_thread_result(rx).await
}

/// Currently-registered main-window toggle shortcut (user-configurable via
/// settings). The hotkey calls `show_or_focus_main_sync`, which shows /
/// focuses / hides the main BorgDock window. Tracked so a later
/// `register_user_hotkeys` call can unregister just this one, without
/// touching the fixed palette shortcuts (Ctrl+F7/F8/F9/F10) that are
/// registered once at app setup. Name predates the main-window rewrite
/// (was the dock sidebar) but kept as-is to avoid churning the storage
/// key in user settings.
static SIDEBAR_SHORTCUT: Mutex<Option<String>> = Mutex::new(None);

/// Currently-registered flyout toggle shortcut (user-configurable via
/// settings). Tracked so a later `register_user_hotkeys` call can unregister
/// just this one, without touching the fixed palette shortcuts.
static FLYOUT_SHORTCUT: Mutex<Option<String>> = Mutex::new(None);

/// Registers the fixed palette + SQL hotkeys (Ctrl+F7/F8/F9/F10). These are
/// code-defined, not user-configurable, so they're registered once at setup
/// and never churned. Previously these lived inside `register_hotkey`, which
/// is called on every settings load — each call did `unregister_all()` and
/// re-registered, briefly leaving palette shortcuts unbound and racing
/// against in-flight keypresses.
///
/// Each shortcut is registered independently: one that is already taken by
/// another app (or a zombie BorgDock) is logged and skipped, it never
/// prevents the remaining ones from being bound. Always returns `Ok`.
pub fn register_fixed_hotkeys(app: &tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if super::gnome_hotkeys::is_active() {
        return Ok(());
    }
    for &(shortcut, spec) in PALETTE_HOTKEYS {
        let app_for_cb = app.clone();
        let registered =
            app.global_shortcut()
                .on_shortcut(shortcut, move |_app, _shortcut, event| {
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    log::info!("{shortcut}: shortcut fired");
                    let app_inner = app_for_cb.clone();
                    super::queue_window_action(&app_for_cb, spec.label, move || {
                        if let Err(e) = open_palette_window(&app_inner, spec, true) {
                            log::error!("{shortcut}: open/toggle failed: {e}");
                        }
                    });
                });
        if let Err(e) = registered {
            log::error!("Failed to register {shortcut} hotkey: {e}");
        }
    }

    Ok(())
}

/// Register (or re-register) both user-configurable hotkeys: the
/// main-window show/focus/hide toggle (via `show_or_focus_main_sync`) and
/// the flyout toggle. Called from the frontend whenever either
/// `settings.ui.globalHotkey` or `settings.ui.flyoutHotkey` changes. Only
/// touches the user shortcuts; the fixed palette/SQL shortcuts are owned by
/// `register_fixed_hotkeys` and live for the process lifetime.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn register_user_hotkeys(
    app: tauri::AppHandle,
    sidebar_shortcut: String,
    flyout_shortcut: String,
) -> Result<(), String> {
    // Unregister only the previous user shortcuts, if any.
    if let Ok(mut guard) = SIDEBAR_SHORTCUT.lock() {
        if let Some(prev) = guard.take() {
            let _ = app.global_shortcut().unregister(prev.as_str());
        }
    }
    if let Ok(mut guard) = FLYOUT_SHORTCUT.lock() {
        if let Some(prev) = guard.take() {
            let _ = app.global_shortcut().unregister(prev.as_str());
        }
    }

    #[cfg(target_os = "linux")]
    if super::gnome_hotkeys::is_active() {
        if !crate::app_data::may_change_desktop_integration() {
            log::info!("GNOME shortcuts left alone: this BorgDock runs on a profile of its own");
            return Ok(());
        }
        return super::gnome_hotkeys::update_user_shortcuts(&sidebar_shortcut, &flyout_shortcut);
    }

    // Main window show/focus/hide toggle
    let app_toggle = app.clone();
    app.global_shortcut()
        .on_shortcut(sidebar_shortcut.as_str(), move |_app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            log::info!("hotkey callback invoked (queuing main window toggle)");
            let app_cb = app_toggle.clone();
            super::queue_window_action(&app_toggle, "main", move || {
                log::info!("hotkey: running show_or_focus_main_sync on main thread");
                super::window::show_or_focus_main_sync(&app_cb);
                log::info!("hotkey toggle main thread work complete");
            });
        })
        .map_err(|e| format!("Failed to register main-window hotkey: {e}"))?;

    if let Ok(mut guard) = SIDEBAR_SHORTCUT.lock() {
        *guard = Some(sidebar_shortcut);
    }

    // Flyout toggle
    let app_flyout = app.clone();
    app.global_shortcut()
        .on_shortcut(flyout_shortcut.as_str(), move |_app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let app_cb = app_flyout.clone();
            super::queue_window_action(&app_flyout, "flyout", move || {
                if let Err(e) = super::window::toggle_flyout(&app_cb) {
                    log::error!("flyout hotkey: toggle_flyout failed: {e}");
                }
            });
        })
        .map_err(|e| format!("Failed to register flyout hotkey: {e}"))?;

    if let Ok(mut guard) = FLYOUT_SHORTCUT.lock() {
        *guard = Some(flyout_shortcut);
    }

    Ok(())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn unregister_hotkey(app: tauri::AppHandle) -> Result<(), String> {
    let prev_sidebar = SIDEBAR_SHORTCUT.lock().ok().and_then(|mut g| g.take());
    if let Some(shortcut) = prev_sidebar {
        app.global_shortcut()
            .unregister(shortcut.as_str())
            .map_err(|e| format!("Failed to unregister main-window hotkey: {e}"))?;
    }
    let prev_flyout = FLYOUT_SHORTCUT.lock().ok().and_then(|mut g| g.take());
    if let Some(shortcut) = prev_flyout {
        app.global_shortcut()
            .unregister(shortcut.as_str())
            .map_err(|e| format!("Failed to unregister flyout hotkey: {e}"))?;
    }
    Ok(())
}

/// Frontend handshake: a palette window calls this once its DOM is mounted
/// and the input is reachable. We re-assert OS-level focus on the main
/// thread so Windows' foreground-lock rules don't leave the new window
/// focus-less. Replaces the old `std::thread::spawn` + `sleep(200ms)` +
/// `set_focus()` pattern, which called Win32 focus APIs from a non-UI
/// thread and, combined with a JS-side 50ms focus retry loop, saturated
/// WebView2's PostMessage queue and hard-crashed the process.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn palette_ready(app: tauri::AppHandle, window: tauri::Window) -> Result<(), String> {
    let label = window.label().to_string();
    log::info!("palette_ready[{label}]: entry");
    if !matches!(
        label.as_str(),
        "work-item-palette" | "worktree-palette" | "note-capture"
    ) {
        log::warn!("palette_ready[{label}]: rejecting — not a palette window");
        return Err(format!("palette_ready: not a palette window: {label}"));
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    let label_for_log = label.clone();
    log::info!("palette_ready[{label}]: dispatching to main thread");
    app.run_on_main_thread(move || {
        log::info!("palette_ready[{label_for_log}]: on main thread");
        let result = (|| -> Result<(), String> {
            let win = app_for_run
                .get_webview_window(&label_for_log)
                .ok_or_else(|| format!("palette window '{label_for_log}' vanished"))?;
            super::window::focus_window(&win, false)
        })();
        match &result {
            Ok(_) => log::info!("palette_ready[{label_for_log}]: set_focus ok"),
            Err(e) => log::error!("palette_ready[{label_for_log}]: set_focus failed: {e}"),
        }
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;

    let r = crate::platform::window::main_thread_result(rx).await;
    log::info!("palette_ready[{label}]: returning ok={}", r.is_ok());
    r
}

#[cfg(target_os = "linux")]
pub(crate) fn dispatch_gnome_shortcut(app: &tauri::AppHandle, args: &[String], cold: bool) -> bool {
    let [_, flag, action, rest @ ..] = args else {
        return false;
    };
    if flag != "--gnome-shortcut" {
        return false;
    }
    let (label, palette) = match action.as_str() {
        "main" | "hide-main" => ("main", None),
        "flyout" => ("flyout", None),
        tool => match spec_for_tool(tool) {
            Some(spec) => (spec.label, Some(spec)),
            None => return false,
        },
    };
    if cold && label != "main" {
        super::window::keep_hidden_when_ready("main");
    }
    let hide_main = !cold && action == "hide-main";
    let token = rest.first().cloned().unwrap_or_default();
    let app = app.clone();
    let handle = app.clone();
    if let Err(error) = app.run_on_main_thread(move || {
        super::linux_tray::remember_shortcut_activation(&handle, label, token);
        let result = match palette {
            Some(spec) => open_palette_window(&handle, spec, true),
            None if label == "flyout" => super::window::toggle_flyout(&handle),
            None if hide_main => {
                super::window::keep_hidden_when_ready("main");
                handle
                    .get_webview_window("main")
                    .map_or(Ok(()), |window| super::window::hide_window(&window))
            }
            None => {
                super::window::show_main_from_tray(&handle);
                Ok(())
            }
        };
        if let Err(error) = result {
            log::error!("GNOME shortcut {label}: {error}");
        } else {
            log::info!("GNOME shortcut handled: {label}");
        }
    }) {
        log::error!("GNOME shortcut {label}: main-thread dispatch failed: {error}");
    }
    true
}

#[cfg(test)]
mod tests {
    use super::{is_reusable_tool_window, spec_for_tool, WORKTREE_PALETTE_SPEC};

    #[test]
    fn worktree_palette_is_resizable() {
        assert!(WORKTREE_PALETTE_SPEC.resizable);
    }

    #[test]
    fn fixed_tool_windows_are_reused_instead_of_destroyed() {
        for label in ["worktree-palette", "note-capture", "work-item-palette", "sql"] {
            assert!(is_reusable_tool_window(label), "{label}");
        }
        assert!(!is_reusable_tool_window("settings"));
        assert!(!is_reusable_tool_window("pr-detail-owner-repo-1"));
    }

    #[test]
    fn launcher_ids_resolve_to_every_fixed_tool_window() {
        for tool in ["worktrees", "note-capture", "work-items", "sql"] {
            assert!(spec_for_tool(tool).is_some(), "{tool}");
        }
        assert!(spec_for_tool("unknown").is_none());
    }
}
