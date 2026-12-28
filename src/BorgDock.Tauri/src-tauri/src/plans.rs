//! Implementation plans a pull request links to. They live on a hub behind
//! single sign-on; the `vera` command reads them with the sign-in it already
//! has, so BorgDock never sees a token.
//!
//! The link comes from a pull request's text, which anyone can write. Only the
//! plan's name and version from it reach `vera`, never its address: `--hub`
//! would send the sign-in to whatever server the link names. The address is
//! compared with the hub `vera` is signed in to instead.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::process::{Output, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const VERA: &str = "vera";
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_PLAN_BYTES: usize = 4 * 1024 * 1024;
const KEPT_PLANS: usize = 24;
const MAX_SLUG: usize = 200;

/// `vera schema`'s exit codes for no sign-in and for a plan the hub does not have.
const EXIT_SIGNED_OUT: i32 = 78;
const EXIT_NOT_FOUND: i32 = 66;

/// Which plan: where the link points, its name there and its version (the current one without).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PlanRef {
    pub origin: String,
    pub slug: String,
    pub version: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "lowercase")]
pub enum PlanFormat {
    Md,
    Html,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PlanText {
    pub text: String,
    /// How long ago the hub sent it: 0 for one read just now.
    pub age_seconds: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PlanProblemKind {
    SignedOut,
    NotInstalled,
    OtherHub,
    NotFound,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PlanProblem {
    pub kind: PlanProblemKind,
    pub message: String,
}

impl PlanProblem {
    fn new(kind: PlanProblemKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

type Key = (PlanRef, PlanFormat);

/// The plans read this session, oldest first, so a second window or a second
/// look at a plan does not wait for `vera` again.
#[derive(Default)]
struct Shelf {
    texts: HashMap<Key, (String, Instant)>,
    order: VecDeque<Key>,
}

impl Shelf {
    fn put(&mut self, key: Key, text: String) {
        self.order.retain(|kept| *kept != key);
        self.order.push_back(key.clone());
        self.texts.insert(key, (text, Instant::now()));
        while self.order.len() > KEPT_PLANS {
            if let Some(oldest) = self.order.pop_front() {
                self.texts.remove(&oldest);
            }
        }
    }

    fn get(&self, key: &Key) -> Option<PlanText> {
        let (text, read_at) = self.texts.get(key)?;
        Some(PlanText {
            text: text.clone(),
            age_seconds: u32::try_from(read_at.elapsed().as_secs()).unwrap_or(u32::MAX),
        })
    }
}

#[derive(Default)]
pub struct Plans {
    shelf: Mutex<Shelf>,
    /// The hub `vera` is signed in to, once known. Also the turn to run `vera`:
    /// two at a time fight over its sign-in cache and one answers "signed out".
    hub: tokio::sync::Mutex<Option<String>>,
}

impl Plans {
    fn kept(&self, key: &Key) -> Option<PlanText> {
        self.shelf.lock().ok()?.get(key)
    }
}

/// A plan's name goes to a command line (on Windows a `.cmd`), so only the
/// characters names are made of pass, and never a leading dash.
fn valid_slug(slug: &str) -> bool {
    slug.len() <= MAX_SLUG
        && slug.starts_with(|c: char| c.is_ascii_alphanumeric())
        && slug
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn same_origin(link: &str, hub: &str) -> bool {
    match (reqwest::Url::parse(link), reqwest::Url::parse(hub)) {
        (Ok(link), Ok(hub)) => link.scheme() == "https" && link.origin() == hub.origin(),
        _ => false,
    }
}

fn read_args(plan: &PlanRef, format: PlanFormat) -> Vec<String> {
    let format = match format {
        PlanFormat::Md => "md",
        PlanFormat::Html => "html",
    };
    let mut args: Vec<String> = ["plan", "read", &plan.slug, "--format", format]
        .map(str::to_owned)
        .into();
    if let Some(version) = plan.version {
        args.extend(["--version".to_owned(), version.to_string()]);
    }
    args
}

/// `vera` reports a failure as JSON on stderr, sometimes after a library's own warning.
fn error_text(stderr: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(stderr);
    let json = &text[text.find("{\"")?..];
    let mut values = serde_json::Deserializer::from_str(json).into_iter::<serde_json::Value>();
    let value = values.next()?.ok()?;
    value["error"].as_str().map(str::to_owned)
}

fn answer(output: &Output) -> Result<String, PlanProblem> {
    if output.status.success() {
        if output.stdout.len() > MAX_PLAN_BYTES {
            return Err(PlanProblem::new(
                PlanProblemKind::Failed,
                "This plan is over 4 MB, too large to show here.",
            ));
        }
        let text = String::from_utf8_lossy(&output.stdout);
        return Ok(text.trim_start_matches('\u{feff}').to_owned());
    }
    let kind = match output.status.code() {
        Some(EXIT_SIGNED_OUT) => PlanProblemKind::SignedOut,
        Some(EXIT_NOT_FOUND) => PlanProblemKind::NotFound,
        _ => PlanProblemKind::Failed,
    };
    let message =
        error_text(&output.stderr).unwrap_or_else(|| "The plan could not be read.".to_owned());
    Err(PlanProblem::new(kind, message))
}

async fn run_vera(args: &[String]) -> Result<String, PlanProblem> {
    let mut command = crate::agents::hidden_tokio_command(VERA);
    command.args(args).stdin(Stdio::null()).kill_on_drop(true);
    match tokio::time::timeout(TIMEOUT, command.output()).await {
        Ok(Ok(output)) => answer(&output),
        Ok(Err(error)) if error.kind() == std::io::ErrorKind::NotFound => Err(PlanProblem::new(
            PlanProblemKind::NotInstalled,
            "The vera command is not on this computer.",
        )),
        Ok(Err(error)) => Err(PlanProblem::new(PlanProblemKind::Failed, error.to_string())),
        Err(_) => Err(PlanProblem::new(
            PlanProblemKind::Failed,
            "The plan's server did not answer within 30 seconds.",
        )),
    }
}

/// Without `--no-remote`, `whoami` also asks GitHub, Azure DevOps and the proof
/// store who you are: seconds of waiting on a busy machine for nothing used here.
async fn signed_in_hub() -> Result<String, PlanProblem> {
    let identity = run_vera(&["whoami".to_owned(), "--no-remote".to_owned()]).await?;
    serde_json::from_str::<serde_json::Value>(&identity)
        .ok()
        .and_then(|identity| identity["hub"].as_str().map(str::to_owned))
        .ok_or_else(|| {
            PlanProblem::new(
                PlanProblemKind::Failed,
                "vera did not say which plan server it is signed in to.",
            )
        })
}

/// A plan as Markdown or HTML. One read earlier this session comes back at
/// once with its age; `fresh` asks the hub again.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plan_read(
    state: tauri::State<'_, Plans>,
    plan: PlanRef,
    format: PlanFormat,
    fresh: bool,
) -> Result<PlanText, PlanProblem> {
    if !valid_slug(&plan.slug) {
        return Err(PlanProblem::new(
            PlanProblemKind::NotFound,
            "This link does not name a plan.",
        ));
    }
    let key = (plan, format);
    if !fresh {
        if let Some(kept) = state.kept(&key) {
            return Ok(kept);
        }
    }
    let mut hub = state.hub.lock().await;
    // Another window may have read it while this one waited for its turn.
    if !fresh {
        if let Some(kept) = state.kept(&key) {
            return Ok(kept);
        }
    }
    if hub.is_none() {
        *hub = Some(signed_in_hub().await?);
    }
    if !hub
        .as_deref()
        .is_some_and(|hub| same_origin(&key.0.origin, hub))
    {
        return Err(PlanProblem::new(
            PlanProblemKind::OtherHub,
            "This link is not on the plan server you are signed in to.",
        ));
    }
    let started = Instant::now();
    let text = run_vera(&read_args(&key.0, format)).await?;
    log::info!("plan read as {format:?} in {:?}", started.elapsed());
    if let Ok(mut shelf) = state.shelf.lock() {
        shelf.put(key, text.clone());
    }
    Ok(PlanText {
        text,
        age_seconds: 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(slug: &str) -> PlanRef {
        PlanRef {
            origin: "https://plans.example.com".into(),
            slug: slug.into(),
            version: None,
        }
    }

    #[cfg(unix)]
    fn output(code: i32, stdout: &str, stderr: &str) -> Output {
        use std::os::unix::process::ExitStatusExt;
        Output {
            status: std::process::ExitStatus::from_raw(code << 8),
            stdout: stdout.into(),
            stderr: stderr.into(),
        }
    }

    #[cfg(windows)]
    fn output(code: i32, stdout: &str, stderr: &str) -> Output {
        use std::os::windows::process::ExitStatusExt;
        Output {
            status: std::process::ExitStatus::from_raw(code as u32),
            stdout: stdout.into(),
            stderr: stderr.into(),
        }
    }

    #[test]
    fn a_name_that_could_be_an_option_or_a_path_never_reaches_the_command() {
        for slug in ["AB12-discount-refusals-plan", "a.b_c"] {
            assert!(valid_slug(slug), "{slug}");
        }
        for slug in [
            "", "--hub", "-x", "..", "a/b", "a b", "a&calc", "a%PATH%", "é",
        ] {
            assert!(!valid_slug(slug), "{slug}");
        }
        assert!(!valid_slug(&"a".repeat(MAX_SLUG + 1)));
    }

    #[test]
    fn only_the_signed_in_hub_counts_as_the_same_server() {
        let hub = "https://plans.example.com/";
        assert!(same_origin("https://plans.example.com", hub));
        assert!(same_origin("https://PLANS.example.com:443", hub));
        for link in [
            "http://plans.example.com",
            "https://plans.example.com.evil.test",
            "https://plans.example.com:8443",
            "https://plans.example.com@evil.test",
            "nonsense",
        ] {
            assert!(!same_origin(link, hub), "{link}");
        }
    }

    #[test]
    fn the_link_decides_the_name_and_version_but_never_the_server() {
        let mut wanted = plan("discount-plan");
        assert_eq!(
            read_args(&wanted, PlanFormat::Md),
            ["plan", "read", "discount-plan", "--format", "md"]
        );
        wanted.version = Some(3);
        let args = read_args(&wanted, PlanFormat::Html);
        assert_eq!(args[3..], ["--format", "html", "--version", "3"]);
        assert!(!args
            .iter()
            .any(|arg| arg.contains("hub") || arg.contains("example")));
    }

    #[test]
    fn an_exit_code_becomes_the_problem_the_reader_explains() {
        let warning = "\n(process:1): GLib-GIO-CRITICAL **: assertion failed\n";
        let signed_out = answer(&output(
            78,
            "",
            &format!("{warning}{{\"error\":\"No signed-in account.\",\"code\":\"x\"}}\n"),
        ))
        .unwrap_err();
        assert_eq!(signed_out.kind, PlanProblemKind::SignedOut);
        assert_eq!(signed_out.message, "No signed-in account.");
        let missing = answer(&output(66, "", "{\"error\":\"No such plan.\"}")).unwrap_err();
        assert_eq!(missing.kind, PlanProblemKind::NotFound);
        let broken = answer(&output(1, "", "Segmentation fault")).unwrap_err();
        assert_eq!(broken.kind, PlanProblemKind::Failed);
        assert_eq!(broken.message, "The plan could not be read.");
        assert_eq!(answer(&output(0, "\u{feff}# Plan", "")).unwrap(), "# Plan");
    }

    #[test]
    fn the_shelf_keeps_the_latest_read_of_a_bounded_number_of_plans() {
        let mut shelf = Shelf::default();
        let first = (plan("plan-0"), PlanFormat::Md);
        shelf.put(first.clone(), "old".into());
        for n in 1..KEPT_PLANS {
            shelf.put((plan(&format!("plan-{n}")), PlanFormat::Md), "text".into());
        }
        shelf.put(first.clone(), "new".into());
        assert_eq!(shelf.get(&first).unwrap().text, "new");
        shelf.put((plan("one-more"), PlanFormat::Md), "text".into());
        assert_eq!(shelf.texts.len(), KEPT_PLANS);
        assert!(shelf.get(&(plan("plan-1"), PlanFormat::Md)).is_none());
        assert!(shelf.get(&first).is_some());
        assert!(shelf.get(&(plan("plan-0"), PlanFormat::Html)).is_none());
    }

    /// Reads one plan from the real hub with this machine's sign-in. Read-only.
    /// `BORGDOCK_PLAN_TEST_SLUG=<slug> cargo test --lib plans::tests::live -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "needs a vera sign-in"]
    async fn live() {
        let slug = std::env::var("BORGDOCK_PLAN_TEST_SLUG").expect("BORGDOCK_PLAN_TEST_SLUG");
        let hub = signed_in_hub().await.expect("hub");
        assert!(same_origin(&hub, &hub));
        for format in [PlanFormat::Md, PlanFormat::Html] {
            let started = Instant::now();
            let text = run_vera(&read_args(&plan(&slug), format))
                .await
                .expect("plan");
            println!(
                "{format:?}: {} bytes in {:?}",
                text.len(),
                started.elapsed()
            );
            assert!(!text.is_empty());
        }
    }
}
