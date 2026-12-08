use crate::platform::window::open_pr_detail_window;
use tauri::{AppHandle, Url};
use tauri_plugin_deep_link::DeepLinkExt;

#[derive(Debug, PartialEq, Eq)]
struct PrLink<'a> {
    owner: &'a str,
    repo: &'a str,
    number: u32,
}

fn parse(url: &Url) -> Option<PrLink<'_>> {
    if url.scheme() != "borgdock"
        || url.host_str() != Some("pr")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }

    let segments: Vec<_> = url.path_segments()?.collect();
    let [owner, repo, number] = segments.as_slice() else {
        return None;
    };
    if owner.is_empty()
        || !owner
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        || repo.is_empty()
        || !repo
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
        || !number.bytes().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let number = number.parse().ok().filter(|&value| value > 0)?;
    Some(PrLink {
        owner,
        repo,
        number,
    })
}

fn open(app: &AppHandle, url: &Url) -> bool {
    let Some(PrLink {
        owner,
        repo,
        number,
    }) = parse(url)
    else {
        return false;
    };
    let (app, owner, repo) = (app.clone(), owner.to_owned(), repo.to_owned());
    tauri::async_runtime::spawn(async move {
        if let Err(error) = open_pr_detail_window(app, owner, repo, number).await {
            log::error!("Could not open linked pull request: {error}");
        }
    });
    true
}

/// The single-instance plugin forwards link launches before the focus callback.
pub fn is_pr_link_launch(args: &[String]) -> bool {
    let [_, link] = args else {
        return false;
    };
    Url::parse(link).is_ok_and(|url| parse(&url).is_some())
}

pub fn listen(app: &AppHandle) {
    // On Windows and Linux, get_current reads the first process's arguments.
    // macOS delivers URLs as an event, including when a link starts the app.
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            open(&handle, &url);
        }
    });
    match app.deep_link().get_current() {
        Ok(Some(urls)) => {
            for url in urls {
                open(app, &url);
            }
        }
        Ok(None) => {}
        Err(error) => log::warn!("Could not read the startup link: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_repository_and_pull_request_number() {
        let url = Url::parse("borgdock://pr/acme-team/Plugin.Core_2/42").unwrap();
        assert_eq!(
            parse(&url),
            Some(PrLink {
                owner: "acme-team",
                repo: "Plugin.Core_2",
                number: 42
            })
        );
    }

    #[test]
    fn accepts_only_pr_routes_with_safe_path_segments() {
        for link in [
            "https://pr/acme/shop/42",
            "borgdock://merge/acme/shop/42",
            "borgdock://fix/acme/shop/42",
            "borgdock://pr/acme/shop",
            "borgdock://pr/acme/shop/0",
            "borgdock://pr/acme/shop/4294967296",
            "borgdock://pr/acme/shop/+42",
            "borgdock://pr/acme/shop/42/extra",
            "borgdock://pr/acme//42",
            "borgdock://pr/acme/shop%2Fother/42",
            "borgdock://pr/acme/shop/42?ref=main",
            "borgdock://pr/acme/shop/42#checks",
            "borgdock://name@pr/acme/shop/42",
            "borgdock://pr:123/acme/shop/42",
        ] {
            let url = Url::parse(link).unwrap();
            assert!(parse(&url).is_none(), "{link}");
        }
    }
}
