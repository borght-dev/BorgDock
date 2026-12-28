use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use tauri::{
    Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

// ---------------------------------------------------------------------------
// Flyout window (replaces the old floating badge)
// ---------------------------------------------------------------------------

const FLYOUT_GLANCE_W: f64 = 460.0;
const FLYOUT_GLANCE_H: f64 = 512.0;
const FLYOUT_TITLE: &str = if cfg!(target_os = "linux") {
    "BorgDock — Flyout"
} else {
    "BorgDock"
};

const CHROME_OFFSET_WIN: i32 = 52;
const CHROME_OFFSET_MAC: i32 = 32;
const CHROME_OFFSET_LINUX: i32 = 36;

fn chrome_offset_for_os() -> i32 {
    if cfg!(target_os = "windows") {
        CHROME_OFFSET_WIN
    } else if cfg!(target_os = "macos") {
        CHROME_OFFSET_MAC
    } else {
        CHROME_OFFSET_LINUX
    }
}

/// Build the flyout window invisibly on its first explicit use.
/// Position is computed from the current primary monitor.
pub(crate) fn build_flyout_window(app: &tauri::AppHandle) -> Result<WebviewWindow, String> {
    app.state::<crate::flyout::readiness::FlyoutReadiness>()
        .reset();
    let win = WebviewWindowBuilder::new(app, "flyout", WebviewUrl::App("flyout.html".into()))
        .title(FLYOUT_TITLE)
        .inner_size(FLYOUT_GLANCE_W, FLYOUT_GLANCE_H)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .focused(false)
        .focusable(false)
        .build()
        .map_err(|e| e.to_string())?;

    #[cfg(target_os = "linux")]
    super::linux_tray::use_xwayland_for_flyout(&win);

    if let Err(e) = position_flyout_near_tray(&win, FLYOUT_GLANCE_W, FLYOUT_GLANCE_H) {
        log::warn!("initial flyout positioning failed: {e}");
    }

    Ok(win)
}

/// Position the flyout's bottom-right (Windows) or top-right (macOS/Linux)
/// corner near the tray/indicator area.
pub(crate) fn position_flyout_near_tray(
    win: &WebviewWindow,
    inner_w: f64,
    inner_h: f64,
) -> Result<(), String> {
    use crate::flyout::position::{compute_flyout_position, default_anchor_for_os};

    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| win.primary_monitor().ok().flatten())
        .or_else(|| win.available_monitors().ok()?.into_iter().next());
    let Some(monitor) = monitor else {
        // A hidden window can lack a monitor until the compositor maps it.
        return win
            .set_size(LogicalSize::new(inner_w, inner_h))
            .map_err(|error| error.to_string());
    };
    let scale = monitor.scale_factor();

    let w = (inner_w * scale) as i32;
    let h = (inner_h * scale) as i32;
    let ws = monitor.size();
    let wp = monitor.position();

    let chrome = (chrome_offset_for_os() as f64 * scale) as i32;
    let (x, y) = compute_flyout_position(
        wp.x,
        wp.y,
        ws.width as i32,
        ws.height as i32,
        w,
        h,
        default_anchor_for_os(),
        chrome,
    );

    win.set_position(tauri::Position::Physical(PhysicalPosition::new(x, y)))
        .map_err(|e| e.to_string())?;
    win.set_size(tauri::Size::Physical(PhysicalSize::new(w as u32, h as u32)))
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) enum FlyoutMode {
    Toast,
    Glance,
}

/// Set the focus policy before every show. The same window is reused for
/// passive notifications and the interactive tray panel.
pub(crate) fn show_flyout(win: &WebviewWindow, mode: FlyoutMode) -> tauri::Result<()> {
    let interactive = matches!(mode, FlyoutMode::Glance);
    win.set_focusable(interactive)?;
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::GtkWindowExt;
        let window = win.gtk_window()?;
        window.set_focus_on_map(interactive);
        // GNOME Wayland ignores GTK's focus hints. The shell extension
        // identifies notifications by this title before Mutter maps them.
        window.set_title(if interactive {
            FLYOUT_TITLE
        } else {
            "BorgDock — Notification"
        });
    }
    win.show()?;
    let _ = win.set_always_on_top(true);
    Ok(())
}

/// Toggle the flyout window: show + focus if hidden, hide if visible.
/// Called from the tray icon left-click handler.
pub(crate) fn toggle_flyout(app: &tauri::AppHandle) -> Result<(), String> {
    // If the mouse hook just hid the flyout (e.g. the tray click itself was
    // detected as a click-outside), don't immediately re-show it.
    #[cfg(target_os = "windows")]
    {
        if super::click_outside::millis_since_outside_hide() < 300 {
            log::info!("toggle_flyout: suppressing show (recent click-outside hide)");
            return Ok(());
        }
    }

    let win = match app.get_webview_window("flyout") {
        Some(win) => win,
        None => build_flyout_window(app)?,
    };
    let visible = win.is_visible().unwrap_or(false);
    if visible {
        log::info!("toggle_flyout: hiding");
        #[cfg(target_os = "windows")]
        super::click_outside::uninstall_hook();
        hide_window(&win)?;
    } else {
        log::info!("toggle_flyout: showing");
        if let Err(error) = position_flyout_near_tray(&win, FLYOUT_GLANCE_W, FLYOUT_GLANCE_H) {
            log::warn!("flyout positioning failed: {error}");
        }
        show_flyout(&win, FlyoutMode::Glance).map_err(|e| e.to_string())?;
        #[cfg(target_os = "windows")]
        force_repaint(&win);
        let _ = focus_window(&win, true);
        install_click_outside_hook(app, &win);
        // Nudge the main window to send fresh data to the flyout
        let _ = app.emit_to("main", "flyout-request-data", ());
    }
    Ok(())
}

fn install_click_outside_hook(_app: &tauri::AppHandle, _win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        match _win.hwnd() {
            Ok(hwnd) => {
                let hwnd_val = hwnd.0 as isize;
                if let Err(e) = super::click_outside::install_hook(_app.clone(), hwnd_val) {
                    log::error!("click_outside install_hook failed: {e}");
                }
            }
            Err(e) => log::error!("flyout hwnd() failed: {e}"),
        }
    }
}

/// Force a repaint on transparent WebView2 windows (Windows workaround).
fn force_repaint(win: &WebviewWindow) {
    if let Ok(size) = win.outer_size() {
        if size.width > 1 {
            let shrunk = PhysicalSize::new(size.width - 1, size.height);
            let _ = win.set_size(tauri::Size::Physical(shrunk));
        }
        let _ = win.set_size(tauri::Size::Physical(size));
    }
}

// ---------------------------------------------------------------------------
// First-reveal tracking
// ---------------------------------------------------------------------------

/// Labels whose window has already been revealed once via `window_ready`.
///
/// Pop-out windows are built `.visible(false)` and reveal themselves from a
/// React mount effect that calls `window_ready`. In dev, Vite HMR does
/// full-page reloads that remount the React app and re-fire `window_ready`;
/// without gating, every pop-out the user had dismissed (hidden, not closed —
/// e.g. the palettes and SQL workbench) would re-show and steal focus on each
/// reload. Entries are removed on `WindowEvent::Destroyed` (wired in `lib.rs`)
/// so a genuinely closed-then-reopened window reveals normally.
fn revealed() -> &'static Mutex<HashSet<String>> {
    static REVEALED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    REVEALED.get_or_init(|| Mutex::new(HashSet::new()))
}

/// Record + report whether this is the first reveal for `label`. Returns
/// `true` exactly once per (re)created window; later calls return `false`. A
/// poisoned lock degrades to "reveal" (true) — showing a window is the safe
/// failure mode.
fn claim_first_reveal(label: &str) -> bool {
    revealed()
        .lock()
        .map(|mut set| set.insert(label.to_string()))
        .unwrap_or(true)
}

/// Forget `label` so its next `window_ready` reveals again. Called from the
/// global window-event handler on `Destroyed`.
pub(crate) fn mark_window_destroyed(label: &str) {
    if let Ok(mut set) = revealed().lock() {
        set.remove(label);
    }
}

/// A window built ahead of its first use (Settings) must not show itself when
/// its app reports ready: whoever built it shows it on demand.
pub(crate) fn keep_hidden_when_ready(label: &str) {
    let _ = claim_first_reveal(label);
}

/// Windows that hide when closed and are shown again on their next use,
/// instead of being built again: the main window, the palettes and the SQL
/// workbench, and Settings. Building a WebView2 window blocks the GUI thread
/// for seconds on a busy machine; showing a hidden one does not.
pub(crate) fn hides_when_closed(label: &str) -> bool {
    label == "main"
        || label == crate::settings::window::LABEL
        || super::hotkey::is_reusable_tool_window(label)
}

/// Upper bound on how long a command waits for its `run_on_main_thread`
/// closure to report back. Every such wait used to be unbounded, so a single
/// stalled main thread turned into "every invoke() hangs forever". With a
/// bound, the frontend gets an error it can surface instead.
pub(crate) const MAIN_THREAD_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(8);

/// Await the oneshot that a `run_on_main_thread` closure completes, with the
/// standard timeout. Use this for every `rx.await` in window commands.
pub(crate) async fn main_thread_result<T>(
    rx: tokio::sync::oneshot::Receiver<Result<T, String>>,
) -> Result<T, String> {
    match tokio::time::timeout(MAIN_THREAD_TIMEOUT, rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("main-thread task dropped before replying".to_string()),
        Err(_) => Err(format!(
            "main thread did not respond within {}s (UI thread stalled?)",
            MAIN_THREAD_TIMEOUT.as_secs()
        )),
    }
}

// ---------------------------------------------------------------------------
// Existing commands
// ---------------------------------------------------------------------------

/// Frontend handshake: any pop-out window's React app calls this once its DOM
/// has rendered, to reveal the window without flashing the unstyled default
/// chrome at the wrong size/position. The window-creation paths build with
/// `.visible(false)` and rely on this command to flip visibility.
///
/// Also re-asserts OS-level focus (Windows' foreground-lock rules sometimes
/// leave a newly-created WebView2 window focus-less — this replaces the
/// dedicated `palette_ready` command for that case).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn window_ready(app: tauri::AppHandle, window: tauri::Window) -> Result<(), String> {
    let label = window.label().to_string();
    log::info!("window_ready[{label}]: entry");
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    let label_for_log = label.clone();
    log::info!("window_ready[{label}]: dispatching to main thread");
    app.run_on_main_thread(move || {
        log::info!("window_ready[{label_for_log}]: on main thread");
        let result = (|| -> Result<(), String> {
            if let Some(win) = app_for_run.get_webview_window(&label_for_log) {
                // Reveal only on the first window_ready for this window
                // instance. A Vite HMR full-page reload (dev) remounts React
                // and re-fires window_ready — re-showing would resurrect every
                // dismissed pop-out and fight over focus on each reload.
                if claim_first_reveal(&label_for_log) {
                    log::info!("window_ready[{label_for_log}]: first reveal — show() + set_focus()");
                    win.show().map_err(|e| e.to_string())?;
                    focus_window(&win, false)?;
                    log::info!("window_ready[{label_for_log}]: set_focus ok");
                } else {
                    log::info!("window_ready[{label_for_log}]: not its first reveal (built ahead of use, or an HMR reload) — leaving visibility as-is");
                }
            } else {
                log::warn!("window_ready[{label_for_log}]: window not found");
            }
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    let r = main_thread_result(rx).await;
    log::info!("window_ready[{label}]: returning ok={}", r.is_ok());
    r
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn hide_flyout(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    crate::platform::click_outside::uninstall_hook();
    if let Some(win) = app.get_webview_window("flyout") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Resize the flyout and reposition so the correct corner stays anchored to
/// the tray/indicator area. On Windows (BottomRight anchor) the flyout's
/// bottom edge stays fixed relative to the taskbar; on macOS/Linux
/// (TopRight) the top edge stays fixed relative to the menu bar.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resize_flyout(app: tauri::AppHandle, width: u32, height: u32) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();

    app.run_on_main_thread(move || {
        let result = (|| -> Result<(), String> {
            let win = app_for_run
                .get_webview_window("flyout")
                .ok_or_else(|| "flyout window not built".to_string())?;
            position_flyout_near_tray(&win, width as f64, height as f64)?;
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;

    main_thread_result(rx).await
}

/// Show + focus the main window so it can host the setup wizard. The wizard
/// renders as a centered card inside the normal-sized main window.
///
/// This used to resize main down to ~520×640 physical-ish pixels. Because
/// the frontend fired it before settings had hydrated, every launch went
/// through here and the main window stayed at wizard size until the user
/// dragged an edge (the OS `min_inner_size` then snapped it back up). It no
/// longer touches size or position; geometry restore in `setup()` owns that.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn show_setup_wizard(app: tauri::AppHandle) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let result = (|| -> Result<(), String> {
            let win = get_main_window(&app_for_run)?;
            let first_reveal = claim_first_reveal("main");
            #[cfg(target_os = "linux")]
            if !first_reveal
                && (!win.is_visible().unwrap_or(false) || win.is_minimized().unwrap_or(false))
            {
                return Ok(());
            }
            #[cfg(not(target_os = "linux"))]
            let _ = first_reveal;
            win.show().map_err(|e| e.to_string())?;
            let _ = win.unminimize();
            let _ = win.set_focus();
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    main_thread_result(rx).await
}

fn pr_detail_window_label(owner: &str, repo: &str, number: u32) -> String {
    let target = format!(
        "{}/{}#{number}",
        owner.to_ascii_lowercase(),
        repo.to_ascii_lowercase()
    );
    // Keep distinct names such as pkg.core and pkg_core distinct in Tauri's labels.
    format!("pr-detail-{}", blake3::hash(target.as_bytes()).to_hex())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_pr_detail_window(
    app: tauri::AppHandle,
    owner: String,
    repo: String,
    number: u32,
) -> Result<(), String> {
    let label = pr_detail_window_label(&owner, &repo, number);
    log::info!(
        "open_pr_detail_window: entry label={label}, owner={owner}, repo={repo}, number={number}"
    );

    // If the window already exists, just show and focus it — on the main
    // thread, like every other window op (show/set_focus marshal to the UI
    // thread and can deadlock against it when called from a worker).
    if let Some(existing) = app.get_webview_window(&label) {
        log::info!("open_pr_detail_window: reusing existing window {label}");
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        app.run_on_main_thread(move || {
            let result = (|| -> Result<(), String> {
                existing.show().map_err(|e| {
                    log::error!("open_pr_detail_window: existing.show() failed: {e}");
                    e.to_string()
                })?;
                if existing.is_minimized().unwrap_or(false) {
                    existing.unminimize().map_err(|e| e.to_string())?;
                }
                existing.set_focus().map_err(|e| {
                    log::error!("open_pr_detail_window: existing.set_focus() failed: {e}");
                    e.to_string()
                })?;
                Ok(())
            })();
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        return main_thread_result(rx).await;
    }

    // We avoid putting params in the URL query string because Tauri routes
    // WebviewUrl::App through a PathBuf — on Windows '?' is reserved and gets
    // percent-encoded, so `pr-detail.html?owner=...` becomes
    // `pr-detail.html%3Fowner=...`, which Vite / the asset resolver 404s on.
    // Inject params as a global instead; PRDetailApp.tsx reads them.
    let owner_json = serde_json::to_string(&owner).map_err(|e| e.to_string())?;
    let repo_json = serde_json::to_string(&repo).map_err(|e| e.to_string())?;
    let init_script = format!(
        "window.__BORGDOCK_PR_DETAIL__ = {{ owner: {}, repo: {}, number: {} }};",
        owner_json, repo_json, number
    );
    log::info!("open_pr_detail_window: init_script built, dispatching to main thread");

    // Window creation must happen on the main (GUI) thread. When this command
    // runs on a worker thread (which async tauri commands do), calling
    // WebviewWindowBuilder::build() directly can hang because it dispatches to
    // the main thread synchronously and deadlocks against itself. Using
    // run_on_main_thread + a oneshot channel lets us wait for the real result.
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_build = app.clone();
    let app_for_repaint = app.clone();
    let label_for_build = label.clone();
    let title = format!("PR #{} - {}/{}", number, owner, repo);

    app.run_on_main_thread(move || {
        log::info!("open_pr_detail_window: on main thread, calling WebviewWindowBuilder::build for {label_for_build}");
        let mut builder = WebviewWindowBuilder::new(
            &app_for_build,
            &label_for_build,
            WebviewUrl::App("pr-detail.html".into()),
        )
        .title(title)
        .inner_size(800.0, 900.0)
        .min_inner_size(480.0, 480.0)
        .decorations(false)
        .resizable(true)
        // First-class viewer window: appears in Windows Alt+Tab and taskbar.
        // Pop-out PR detail is content the user reads, copies from, and tabs
        // back to — see feedback memory "Viewer/detail windows behave like
        // first-class windows".
        .skip_taskbar(false)
        // Build invisible so the user never sees the unstyled default chrome
        // at the wrong size/position. The React app calls `window_ready`
        // once mounted to reveal the window.
        .visible(false)
        .focused(true)
        .initialization_script(&init_script);

        builder = builder.center();

        let result = builder.build();

        let send_result = match result {
            Ok(win) => {
                log::info!("open_pr_detail_window: build succeeded for {label_for_build}");

                crate::platform::window_geometry::persist_window_geometry(
                    &app_for_build,
                    &win,
                    &label_for_build,
                );

                // Schedule a delayed repaint so the window doesn't render blank
                // on Windows if another window held focus at creation time.
                // The wait happens on the async runtime and the window ops
                // are marshalled back to the main thread: a detached OS
                // thread calling `set_focus()` / `outer_size()` from off the
                // UI thread is the exact pattern hotkey.rs documents as
                // having saturated WebView2's message queue and crashed.
                let win_repaint = win.clone();
                let label_repaint = label_for_build.clone();
                let app_repaint = app_for_repaint.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    let _ = app_repaint.run_on_main_thread(move || {
                        let _ = win_repaint.set_focus();
                        force_repaint(&win_repaint);
                        log::debug!("open_pr_detail_window: post-show repaint done for {label_repaint}");
                    });
                });
                Ok(())
            }
            Err(e) => {
                log::error!("open_pr_detail_window: build failed for {label_for_build}: {e}");
                Err(e.to_string())
            }
        };

        if tx.send(send_result).is_err() {
            log::warn!("open_pr_detail_window: receiver for {label_for_build} was dropped before result arrived");
        }
    })
    .map_err(|e| {
        log::error!("open_pr_detail_window: run_on_main_thread dispatch failed: {e}");
        e.to_string()
    })?;

    let inner = main_thread_result(rx).await;
    match &inner {
        Ok(()) => log::info!("open_pr_detail_window: command returning for {label}, ok=true"),
        Err(e) => log::error!("open_pr_detail_window: failed for {label}: {e}"),
    }
    inner
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_whats_new_window(
    app: tauri::AppHandle,
    version: Option<String>,
) -> Result<(), String> {
    let label = "whats-new";
    log::info!("open_whats_new_window: entry version={:?}", version);

    if let Some(existing) = app.get_webview_window(label) {
        log::info!("open_whats_new_window: reusing existing window");
        let navigate_js = match &version {
            Some(v) => {
                let v_json = serde_json::to_string(v).map_err(|e| e.to_string())?;
                Some(format!(
                    "window.dispatchEvent(new CustomEvent('whats-new:navigate', {{ detail: {} }}))",
                    v_json
                ))
            }
            None => None,
        };
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        app.run_on_main_thread(move || {
            let result = (|| -> Result<(), String> {
                if let Some(js) = navigate_js {
                    let _ = existing.eval(&js);
                }
                existing.show().map_err(|e| e.to_string())?;
                existing.set_focus().map_err(|e| e.to_string())?;
                Ok(())
            })();
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        return main_thread_result(rx).await;
    }

    let version_json = match &version {
        Some(v) => serde_json::to_string(v).map_err(|e| e.to_string())?,
        None => "null".to_string(),
    };
    let init_script = format!(
        "window.__BORGDOCK_WHATS_NEW__ = {{ version: {} }};",
        version_json
    );

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_build = app.clone();

    app.run_on_main_thread(move || {
        let result = WebviewWindowBuilder::new(
            &app_for_build,
            label,
            WebviewUrl::App("whats-new.html".into()),
        )
        .title("What's new in BorgDock")
        .inner_size(520.0, 640.0)
        .min_inner_size(480.0, 480.0)
        .decorations(false)
        .resizable(true)
        .skip_taskbar(true)
        .center()
        // Build invisible — `window_ready` from React reveals once painted.
        .visible(false)
        .focused(true)
        .initialization_script(&init_script)
        .build();

        let send_result = match result {
            Ok(win) => {
                let _ = win.set_skip_taskbar(true);
                crate::platform::window_geometry::persist_window_geometry(
                    &app_for_build,
                    &win,
                    "whats-new",
                );
                Ok(())
            }
            Err(e) => {
                log::error!("open_whats_new_window: build failed: {e}");
                Err(e.to_string())
            }
        };
        let _ = tx.send(send_result);
    })
    .map_err(|e| e.to_string())?;

    main_thread_result(rx).await
}

pub const ACTIVITY_HISTORY_LABEL: &str = "activity-history";
/// Sent to the history window when it is already open and an entry should be shown.
pub const ACTIVITY_HISTORY_REVEAL_EVENT: &str = "activity-history:reveal";

/// All history: the Activity list in a window of its own. Opens it, or
/// focuses the one that is open, and shows `entry_id` there when given.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_activity_history_window(
    app: tauri::AppHandle,
    entry_id: Option<String>,
) -> Result<(), String> {
    let entry_json = serde_json::to_string(&entry_id).map_err(|e| e.to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let app = app_for_run;
        let result = (|| -> Result<(), String> {
            if let Some(existing) = app.get_webview_window(ACTIVITY_HISTORY_LABEL) {
                existing.unminimize().map_err(|e| e.to_string())?;
                existing.show().map_err(|e| e.to_string())?;
                existing.set_focus().map_err(|e| e.to_string())?;
                if let Some(id) = entry_id {
                    let _ = existing.emit(ACTIVITY_HISTORY_REVEAL_EVENT, id);
                }
                return Ok(());
            }
            let init_script =
                format!("window.__BORGDOCK_ACTIVITY_HISTORY__ = {{ entryId: {entry_json} }};");
            let win = WebviewWindowBuilder::new(
                &app,
                ACTIVITY_HISTORY_LABEL,
                WebviewUrl::App("activity-history.html".into()),
            )
            .title("BorgDock — History")
            .inner_size(980.0, 720.0)
            .min_inner_size(640.0, 420.0)
            .decorations(false)
            .resizable(true)
            .skip_taskbar(false)
            .shadow(true)
            .center()
            // Built invisible: `window_ready` from React reveals it once painted.
            .visible(false)
            .initialization_script(&init_script)
            .build()
            .map_err(|e| e.to_string())?;
            crate::platform::window_geometry::persist_window_geometry(
                &app,
                &win,
                ACTIVITY_HISTORY_LABEL,
            );
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    main_thread_result(rx).await
}

/// What a plan window shows. `url` is the link as the pull request has it, for
/// the browser; `context` names the pull request ("acme/shop #482").
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PlanWindow {
    pub plan: crate::plans::PlanRef,
    pub title: String,
    pub url: String,
    pub context: String,
}

fn plan_window_label(plan: &crate::plans::PlanRef) -> String {
    let version = plan.version.map(|v| v.to_string()).unwrap_or_default();
    let name = format!("{}\n{}\n{version}", plan.origin, plan.slug);
    format!("plan-{}", &blake3::hash(name.as_bytes()).to_hex()[..16])
}

/// A plan in a window of its own. Every plan has its own window, however many
/// are open; asking for one that is open brings it to the front.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_plan_window(app: tauri::AppHandle, shown: PlanWindow) -> Result<(), String> {
    let label = plan_window_label(&shown.plan);
    let shown_json = serde_json::to_string(&shown).map_err(|e| e.to_string())?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let app = app_for_run;
        let result = (|| -> Result<(), String> {
            if let Some(existing) = app.get_webview_window(&label) {
                existing.unminimize().map_err(|e| e.to_string())?;
                existing.show().map_err(|e| e.to_string())?;
                existing.set_focus().map_err(|e| e.to_string())?;
                return Ok(());
            }
            let win =
                WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("plan.html".into()))
                    .title(format!("Plan: {}", shown.title))
                    .inner_size(900.0, 820.0)
                    .min_inner_size(420.0, 360.0)
                    .decorations(false)
                    .resizable(true)
                    .skip_taskbar(false)
                    .shadow(true)
                    .center()
                    // Built invisible: `window_ready` from React reveals it once painted.
                    .visible(false)
                    .initialization_script(format!("window.__BORGDOCK_PLAN__ = {shown_json};"))
                    .build()
                    .map_err(|e| e.to_string())?;
            crate::platform::window_geometry::persist_window_geometry(&app, &win, &label);
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    main_thread_result(rx).await
}

/// Show the main window if hidden, focus it if shown-but-unfocused, or hide it
/// if it's the foreground window. Replaces the old `toggle_sidebar`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn show_or_focus_main(app: tauri::AppHandle) -> Result<(), String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let result = (|| -> Result<(), String> {
            let win = app_for_run
                .get_webview_window("main")
                .ok_or_else(|| "main window not found".to_string())?;
            let visible = win.is_visible().unwrap_or(false);
            let focused = win.is_focused().unwrap_or(false);
            if !visible {
                win.show().map_err(|e| e.to_string())?;
                let _ = win.unminimize();
                win.set_focus().map_err(|e| e.to_string())?;
            } else if !focused {
                win.set_focus().map_err(|e| e.to_string())?;
            } else {
                win.hide().map_err(|e| e.to_string())?;
            }
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    main_thread_result(rx).await
}

/// Show the main window from an explicit tray menu item.
pub(crate) fn show_main_from_tray(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = focus_window(&win, true);
    }
}

pub(super) fn focus_window(win: &WebviewWindow, _use_tray: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    if super::linux_tray::activate_window(win, _use_tray) {
        return Ok(());
    }
    win.set_focus().map_err(|error| error.to_string())
}

pub(super) fn hide_window(win: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    super::linux_tray::discard_shortcut_activation(win);
    win.hide().map_err(|error| error.to_string())
}

/// Synchronous variant for native callbacks already on the main thread.
pub(crate) fn show_or_focus_main_sync(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        if visible && focused {
            let _ = hide_window(&win);
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = focus_window(&win, false);
        }
    }
}

fn get_main_window(app: &tauri::AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        claim_first_reveal, hides_when_closed, keep_hidden_when_ready, mark_window_destroyed,
        plan_window_label, pr_detail_window_label,
    };
    use crate::plans::PlanRef;

    #[test]
    fn every_plan_and_version_has_a_window_of_its_own() {
        let plan = |slug: &str, version| PlanRef {
            origin: "https://plans.example.com".into(),
            slug: slug.into(),
            version,
        };
        let label = plan_window_label(&plan("discounts-plan", None));
        assert_eq!(label, plan_window_label(&plan("discounts-plan", None)));
        assert_ne!(label, plan_window_label(&plan("discounts-plan", Some(2))));
        assert_ne!(label, plan_window_label(&plan("refunds-plan", None)));
        assert!(!hides_when_closed(&label));
    }

    #[test]
    fn pr_windows_share_case_variants_but_keep_distinct_names_separate() {
        let label = pr_detail_window_label("acme", "pkg.core", 9);
        assert_eq!(label, pr_detail_window_label("ACME", "Pkg.Core", 9));
        assert_ne!(label, pr_detail_window_label("acme", "pkg_core", 9));
        assert_ne!(label, pr_detail_window_label("acme", "pkg.core", 10));
        assert_ne!(
            pr_detail_window_label("acme-inc", "pkg", 9),
            pr_detail_window_label("acme", "inc-pkg", 9)
        );
    }

    #[test]
    fn kept_windows_hide_when_closed_and_one_off_windows_close() {
        for label in ["main", "settings", "sql", "worktree-palette", "note-capture"] {
            assert!(hides_when_closed(label), "{label}");
        }
        for label in ["pr-detail-acme-shop-1", "workitem-detail-7", "whats-new", "flyout"] {
            assert!(!hides_when_closed(label), "{label}");
        }
    }

    #[test]
    fn a_window_reveals_itself_once_per_build() {
        let label = "test-reveal-once";
        assert!(claim_first_reveal(label));
        assert!(!claim_first_reveal(label));
        mark_window_destroyed(label);
        assert!(claim_first_reveal(label));
        mark_window_destroyed(label);
    }

    #[test]
    fn a_window_built_ahead_of_its_first_use_stays_hidden_when_ready() {
        let label = "test-built-ahead";
        keep_hidden_when_ready(label);
        assert!(!claim_first_reveal(label));
        mark_window_destroyed(label);
    }
}
