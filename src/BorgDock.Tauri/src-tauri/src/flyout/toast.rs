use crate::platform::window::{show_flyout, FlyoutMode};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ToastAction {
    pub label: String,
    /// One of: "open-pr" | "fix-pr" | "monitor-pr" | "open-url" | "merge-pr" | "start-review" | "focus-pane"
    pub action: String,
    /// Optional URL payload for "open-url" / "start-review" actions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ToastPayload {
    /// Stable id so React can dedupe / animate. Use pr-key + event-type.
    pub id: String,
    /// "info" | "success" | "warning" | "error"
    pub severity: String,
    pub title: String,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr_owner: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr_repo: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pr_number: Option<u32>,
    /// Optional external session id for agent-related toasts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    #[serde(default)]
    pub actions: Vec<ToastAction>,
}

/// Show the flyout in toast mode and emit the payload to the flyout webview.
/// Idempotent: if the flyout is already shown (glance or toast), we emit the
/// payload and let the React app decide how to render it (stack, banner).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn show_flyout_toast(app: tauri::AppHandle, payload: ToastPayload) -> Result<(), String> {
    let (built, result) = tokio::sync::oneshot::channel();
    let app_for_build = app.clone();
    app.run_on_main_thread(move || {
        let result = if app_for_build.get_webview_window("flyout").is_some() {
            Ok(())
        } else {
            crate::platform::window::build_flyout_window(&app_for_build).map(|_| ())
        };
        let _ = built.send(result);
    })
    .map_err(|e| e.to_string())?;
    crate::platform::window::main_thread_result(result).await?;
    app.state::<super::readiness::FlyoutReadiness>()
        .wait()
        .await?;

    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let app_for_run = app.clone();

    app.run_on_main_thread(move || {
        let result = (|| -> Result<(), String> {
            let win = app_for_run
                .get_webview_window("flyout")
                .ok_or_else(|| "flyout window not built".to_string())?;
            if !win.is_visible().unwrap_or(false) {
                // Initial size for one card. The frontend re-invokes resize_flyout
                // as soon as React mounts and reads the queue length; this just
                // avoids a clipped first paint. Keep in sync with the per-card
                // budget in FlyoutApp.tsx (170 per card + 48 outer chrome).
                crate::platform::window::position_flyout_near_tray(&win, 440.0, 218.0)?;
                show_flyout(&win, FlyoutMode::Toast).map_err(|e| e.to_string())?;
            }
            app_for_run
                .emit_to("flyout", "flyout-toast", &payload)
                .map_err(|e| e.to_string())?;
            Ok(())
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;

    crate::platform::window::main_thread_result(rx).await
}
