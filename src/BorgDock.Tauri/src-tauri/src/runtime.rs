use tauri::Manager;

/// Windows may recognize a hotspot itself, or the user can mark that Wi-Fi
/// profile as metered. Read the current profile so reconnects need no restart.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn background_downloads_allowed() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Networking::Connectivity::{NetworkCostType, NetworkInformation};

        if let Ok(cost) = NetworkInformation::GetInternetConnectionProfile()
            .and_then(|profile| profile.GetConnectionCost())
        {
            return !matches!(
                cost.NetworkCostType(),
                Ok(NetworkCostType::Fixed | NetworkCostType::Variable)
            ) && !cost.BackgroundDataUsageRestricted().unwrap_or(false)
                && !cost.OverDataLimit().unwrap_or(false)
                && !cost.Roaming().unwrap_or(false);
        }
    }
    true
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn runtime_visibility(app: tauri::AppHandle) -> bool {
    app.webview_windows().values().any(|window| {
        window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false)
    })
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[cfg_attr(test, derive(specta::Type, tauri_specta::Event))]
#[serde(transparent)]
pub struct RuntimeVisibility(pub bool);
