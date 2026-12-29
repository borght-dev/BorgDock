//! Brings a window back after the process that draws it died. The native window
//! stays: WebView2 fills it with Edge's "This page is having a problem",
//! WebKitGTK leaves the last frame. (On macOS Tauri reloads it by itself.)
//!
//! A lost renderer takes one window along: that window reloads. WebView2's
//! browser process takes all of them, and none can be used again: BorgDock
//! restarts. Every failure lands in borgdock.log under `responsiveness:`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, Runtime};

/// A page that keeps killing its renderer is left alone after this many reloads
/// within `RELOAD_WINDOW`, instead of reloading for ever.
const RELOADS_KEPT: usize = 3;
const RELOAD_WINDOW: Duration = Duration::from_secs(10 * 60);
/// A browser process that dies this soon after launch would die again after a
/// restart.
const RESTART_AFTER: Duration = Duration::from_secs(2 * 60);
/// Reloading from inside the failure callback is not allowed on WebView2. The
/// pause also outlasts a shutdown that takes the web processes down first.
const RECOVERY_DELAY: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Copy, PartialEq)]
#[cfg_attr(target_os = "linux", allow(dead_code))]
enum Loss {
    Renderer,
    Browser,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Recovery {
    ReloadWindow,
    RestartApp,
    /// Another window already asked for the restart.
    Underway,
    GiveUp,
}

/// The decisions, with time passed in so tests can drive them.
struct Recoveries {
    started: Instant,
    reloads: HashMap<String, Vec<Instant>>,
    restarting: bool,
}

impl Recoveries {
    fn new(started: Instant) -> Self {
        Self {
            started,
            reloads: HashMap::new(),
            restarting: false,
        }
    }

    fn after(&mut self, loss: Loss, label: &str, now: Instant) -> Recovery {
        if self.restarting {
            return Recovery::Underway;
        }
        match loss {
            Loss::Renderer => {
                let reloads = self.reloads.entry(label.to_string()).or_default();
                reloads.retain(|at| now - *at < RELOAD_WINDOW);
                if reloads.len() >= RELOADS_KEPT {
                    return Recovery::GiveUp;
                }
                reloads.push(now);
                Recovery::ReloadWindow
            }
            Loss::Browser if now - self.started < RESTART_AFTER => Recovery::GiveUp,
            Loss::Browser => {
                self.restarting = true;
                Recovery::RestartApp
            }
        }
    }
}

type SharedRecoveries = Arc<Mutex<Recoveries>>;

pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let recoveries: SharedRecoveries = Arc::new(Mutex::new(Recoveries::new(Instant::now())));
    tauri::plugin::Builder::new("process-failures")
        .on_webview_ready(move |webview| {
            if let Err(error) = watch(&webview, recoveries.clone()) {
                log::warn!(
                    "responsiveness: no process-failure handler for '{}': {error}",
                    webview.label()
                );
            }
        })
        .build()
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
fn recover<R: Runtime>(webview: &tauri::Webview<R>, recoveries: &SharedRecoveries, loss: Loss) {
    let recovery = recoveries
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .after(loss, webview.label(), Instant::now());
    let webview = webview.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(RECOVERY_DELAY).await;
        let label = webview.label();
        match recovery {
            Recovery::ReloadWindow => match webview.reload() {
                Ok(()) => log::warn!("responsiveness: window '{label}': reloaded"),
                Err(error) => {
                    log::error!("responsiveness: window '{label}': reload failed: {error}")
                }
            },
            Recovery::RestartApp => {
                log::warn!("responsiveness: every window lost its browser process, restarting");
                webview.app_handle().request_restart();
            }
            Recovery::Underway => {}
            Recovery::GiveUp => {
                log::error!("responsiveness: window '{label}': not recovered, it keeps failing")
            }
        }
    });
}

#[cfg(not(any(windows, target_os = "linux")))]
fn watch<R: Runtime>(_: &tauri::Webview<R>, _: SharedRecoveries) -> tauri::Result<()> {
    Ok(())
}

#[cfg(target_os = "linux")]
fn watch<R: Runtime>(
    webview: &tauri::Webview<R>,
    recoveries: SharedRecoveries,
) -> tauri::Result<()> {
    use gtk::glib::{object::ObjectExt, EnumValue};

    let window = webview.clone();
    webview.with_webview(move |platform| {
        platform
            .inner()
            .connect("web-process-terminated", false, move |values| {
                let reason = values
                    .get(1)
                    .and_then(EnumValue::from_value)
                    .map_or("unknown reason", |(_, reason)| reason.nick());
                log::error!(
                    "responsiveness: window '{}': renderer process exited ({reason})",
                    window.label()
                );
                recover(&window, &recoveries, Loss::Renderer);
                None
            });
    })
}

#[cfg(windows)]
fn watch<R: Runtime>(
    webview: &tauri::Webview<R>,
    recoveries: SharedRecoveries,
) -> tauri::Result<()> {
    let window = webview.clone();
    webview.with_webview(move |platform| {
        let label = window.label().to_string();
        if let Err(error) = add_process_failed_handler(&platform.controller(), window, recoveries) {
            log::warn!("responsiveness: no process-failure handler for '{label}': {error}");
        }
    })
}

#[cfg(windows)]
fn add_process_failed_handler<R: Runtime>(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    window: tauri::Webview<R>,
    recoveries: SharedRecoveries,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PROCESS_FAILED_KIND;
    use webview2_com::ProcessFailedEventHandler;

    let mut token = 0i64;
    unsafe {
        controller.CoreWebView2()?.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                let _ = args.ProcessFailedKind(&mut kind);
                log::error!(
                    "responsiveness: window '{}': {}",
                    window.label(),
                    describe_failure(&args, kind.0)
                );
                if let Some(loss) = loss_of(kind.0) {
                    recover(&window, &recoveries, loss);
                }
                Ok(())
            })),
            &mut token,
        )
    }
}

#[cfg(windows)]
fn describe_failure(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2ProcessFailedEventArgs,
    kind: i32,
) -> String {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_REASON,
    };
    use windows::core::{Interface, PWSTR};

    let mut text = process_failed_kind(kind).to_string();
    if let Ok(details) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
        let mut reason = COREWEBVIEW2_PROCESS_FAILED_REASON::default();
        let mut exit_code = 0;
        let mut description = PWSTR::null();
        unsafe {
            let _ = details.Reason(&mut reason);
            let _ = details.ExitCode(&mut exit_code);
            let _ = details.ProcessDescription(&mut description);
        }
        let description = webview2_com::take_pwstr(description);
        text.push_str(&format!(
            " ({}, exit code {exit_code}{})",
            process_failed_reason(reason.0),
            if description.is_empty() {
                String::new()
            } else {
                format!(", {description}")
            }
        ));
    }
    text
}

/// WebView2 replaces its GPU and helper processes itself, a hung renderer can
/// still answer, and a lost frame is a preview inside a page that still works.
#[cfg(any(windows, test))]
fn loss_of(kind: i32) -> Option<Loss> {
    match kind {
        0 => Some(Loss::Browser),
        1 => Some(Loss::Renderer),
        _ => None,
    }
}

#[cfg(windows)]
fn process_failed_kind(kind: i32) -> &'static str {
    match kind {
        0 => "browser process exited",
        1 => "renderer process exited",
        2 => "renderer process unresponsive",
        3 => "frame renderer process exited",
        4 => "utility process exited",
        5 => "sandbox helper process exited",
        6 => "GPU process exited",
        7 => "PPAPI plugin process exited",
        8 => "PPAPI broker process exited",
        _ => "unknown process exited",
    }
}

#[cfg(windows)]
fn process_failed_reason(reason: i32) -> &'static str {
    match reason {
        0 => "unexpected",
        1 => "unresponsive",
        2 => "terminated",
        3 => "crashed",
        4 => "launch failed",
        5 => "out of memory",
        6 => "profile deleted",
        _ => "unknown reason",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minutes(n: u64) -> Duration {
        Duration::from_secs(n * 60)
    }

    #[test]
    fn a_lost_renderer_reloads_its_own_window() {
        let start = Instant::now();
        let mut recoveries = Recoveries::new(start);
        assert_eq!(
            recoveries.after(Loss::Renderer, "main", start),
            Recovery::ReloadWindow
        );
    }

    #[test]
    fn a_window_that_keeps_losing_its_renderer_is_left_alone_until_it_calms_down() {
        let start = Instant::now();
        let mut recoveries = Recoveries::new(start);
        for second in 0..3 {
            let now = start + Duration::from_secs(second);
            assert_eq!(
                recoveries.after(Loss::Renderer, "main", now),
                Recovery::ReloadWindow
            );
        }
        let now = start + Duration::from_secs(3);
        assert_eq!(
            recoveries.after(Loss::Renderer, "main", now),
            Recovery::GiveUp
        );
        assert_eq!(
            recoveries.after(Loss::Renderer, "settings", now),
            Recovery::ReloadWindow,
            "another window has its own count"
        );
        assert_eq!(
            recoveries.after(Loss::Renderer, "main", start + minutes(11)),
            Recovery::ReloadWindow
        );
    }

    #[test]
    fn a_lost_browser_process_restarts_once_however_many_windows_report_it() {
        let start = Instant::now();
        let mut recoveries = Recoveries::new(start);
        let now = start + minutes(5);
        assert_eq!(
            recoveries.after(Loss::Browser, "main", now),
            Recovery::RestartApp
        );
        assert_eq!(
            recoveries.after(Loss::Browser, "settings", now),
            Recovery::Underway
        );
        assert_eq!(
            recoveries.after(Loss::Renderer, "sql", now),
            Recovery::Underway
        );
    }

    #[test]
    fn a_browser_process_that_dies_at_launch_does_not_start_a_restart_loop() {
        let start = Instant::now();
        let mut recoveries = Recoveries::new(start);
        assert_eq!(
            recoveries.after(Loss::Browser, "main", start + Duration::from_secs(20)),
            Recovery::GiveUp
        );
    }

    #[test]
    fn only_a_lost_renderer_or_browser_process_needs_recovery() {
        assert_eq!(loss_of(0), Some(Loss::Browser));
        assert_eq!(loss_of(1), Some(Loss::Renderer));
        for kind in 2..=8 {
            assert_eq!(loss_of(kind), None, "kind {kind}");
        }
    }
}
