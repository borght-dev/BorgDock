use regex::Regex;
use std::sync::{LazyLock, Mutex};

#[derive(Debug, PartialEq, serde::Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DesktopPrLink {
    owner: String,
    repo: String,
    number: u32,
}

pub fn is_repository(name: &str) -> bool {
    static REPOSITORY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\z").expect("GitHub repository pattern")
    });
    REPOSITORY.is_match(name) && !name.ends_with("/.") && !name.ends_with("/..")
}

impl DesktopPrLink {
    /// Accept only PR overview links. A file, comment or check link has a
    /// more specific destination that the browser can display.
    pub fn from_args(mut args: impl Iterator<Item = String>) -> Option<Self> {
        if args.next().as_deref() != Some("--open-pr") {
            return None;
        }
        let url = args.next()?;
        if args.next().is_some() {
            return None;
        }
        let (scheme, rest) = url.split_once("://")?;
        let (host, path) = rest.split_once('/')?;
        if !scheme.eq_ignore_ascii_case("https") || !host.eq_ignore_ascii_case("github.com") {
            return None;
        }
        let (repository, number) = path
            .strip_suffix('/')
            .unwrap_or(path)
            .rsplit_once("/pull/")?;
        if !is_repository(repository)
            || !number.bytes().all(|c| c.is_ascii_digit())
            || number.starts_with('0')
        {
            return None;
        }
        let (owner, repo) = repository.split_once('/')?;
        Some(Self {
            owner: owner.to_owned(),
            repo: repo.to_owned(),
            number: number.parse().ok()?,
        })
    }
}

// Keep the most recent click until the main window has a GitHub client and
// is listening. Links can arrive before the first page finishes loading.
pub struct PendingPrLink(pub Mutex<Option<DesktopPrLink>>);

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn take_desktop_pr_link(state: tauri::State<'_, PendingPrLink>) -> Option<DesktopPrLink> {
    state.0.lock().unwrap().take()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(url: &str) -> Option<DesktopPrLink> {
        DesktopPrLink::from_args(["--open-pr", url].map(str::to_owned).into_iter())
    }

    #[test]
    fn reads_the_repository_and_number_without_changing_their_spelling() {
        assert_eq!(
            link("https://GitHub.com/Acme_org/Lib.Core-1/pull/42/"),
            Some(DesktopPrLink {
                owner: "Acme_org".into(),
                repo: "Lib.Core-1".into(),
                number: 42
            })
        );
    }

    #[test]
    fn ignores_other_destinations_and_normal_launches() {
        for url in [
            "https://github.com.evil.example/a/b/pull/1",
            "https://github.com@other.example/a/b/pull/1",
            "https://github.com/a/b/issues/1",
            "https://github.com/a/b/pull/1/files",
            "https://github.com/a/b/pull/1#discussion_r123",
            "https://github.com/a/b/pull/1?view=files",
            "https://github.com/a/../pull/1",
            "https://github.com/a/b/pull/0",
            "https://github.com/a/b/pull/4294967296",
        ] {
            assert!(link(url).is_none(), "{url}");
        }
        assert!(DesktopPrLink::from_args(std::iter::empty()).is_none());
    }
}
