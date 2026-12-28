use std::path::{Path, PathBuf};

pub fn directory() -> PathBuf {
    match std::env::var_os("BORGDOCK_DATA_DIR") {
        Some(path) => {
            let path = PathBuf::from(path);
            if path.is_absolute() {
                path
            } else {
                std::env::current_dir()
                    .expect("current directory unavailable")
                    .join(path)
            }
        }
        None => dirs::config_dir()
            .expect("config directory unavailable")
            .join("BorgDock"),
    }
}

fn scoped_service(profile: Option<&Path>, service: &str) -> String {
    match profile {
        Some(path) => format!(
            "borgdock-profile:{}:{service}",
            &blake3::hash(path.to_string_lossy().as_bytes()).to_hex()[..16]
        ),
        None => service.to_string(),
    }
}

/// The data folder BorgDock was started on, when it is not the normal one.
fn separate_profile() -> Option<PathBuf> {
    std::env::var_os("BORGDOCK_DATA_DIR").map(|_| directory())
}

pub fn credential_service(service: &str) -> String {
    scoped_service(separate_profile().as_deref(), service)
}

/// Run at startup and the GNOME shortcuts exist once per user, whatever profile
/// BorgDock runs on. Only the one on the normal data folder may change them: a
/// test copy's empty settings switched both off for the installed app.
fn owns_desktop_integration(profile: Option<&Path>) -> bool {
    profile.is_none()
}

pub fn may_change_desktop_integration() -> bool {
    owns_desktop_integration(separate_profile().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_profile_on_the_default_folder_owns_the_desktop_integration() {
        assert!(owns_desktop_integration(None));
        assert!(!owns_desktop_integration(Some(Path::new("test-profile"))));
    }

    #[test]
    fn isolated_profiles_keep_the_default_credential_targets_untouched() {
        let name = "borgdock:github";
        assert_eq!(scoped_service(None, name), name);
        let first = scoped_service(Some(Path::new("profile-one")), name);
        let second = scoped_service(Some(Path::new("profile-two")), name);
        assert_ne!(first, second);
        assert_ne!(first, name);
        assert_eq!(first, scoped_service(Some(Path::new("profile-one")), name));
    }
}
