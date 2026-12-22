//! What a T3 host reports, reduced to what BorgDock shows: the shell snapshot
//! (projects and threads with a status) and a thread's detail (the agent's
//! last message and its open questions).
//!
//! T3's schemas grow between releases, so every field is optional here and a
//! thread that does not parse is skipped instead of failing the snapshot.

use chrono::{Duration, Utc};
use serde::de::{DeserializeOwned, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;
use serde_json::Value;
use std::marker::PhantomData;

/// Settled threads older than this are left out.
const RECENT_DAYS: i64 = 60;
const AGENT_MESSAGE_LIMIT: usize = 1200;
/// A note keeps the whole answer of the thread started from it.
const FULL_MESSAGE_LIMIT: usize = 64_000;
const FIRST_MESSAGE_LIMIT: usize = 4000;

const RUNNING_STATES: [&str; 5] = ["preparing", "queued", "starting", "running", "waiting"];

/// A list without the entries that do not parse. They are read one at a time,
/// so what BorgDock ignores in them is never held for the whole list.
fn readable<'de, D, T>(deserializer: D) -> Result<Vec<T>, D::Error>
where
    D: Deserializer<'de>,
    T: DeserializeOwned,
{
    struct Readable<T>(PhantomData<T>);

    impl<'de, T: DeserializeOwned> Visitor<'de> for Readable<T> {
        type Value = Vec<T>;

        fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
            formatter.write_str("a list or null")
        }

        fn visit_unit<E>(self) -> Result<Self::Value, E> {
            Ok(Vec::new())
        }

        fn visit_seq<A: SeqAccess<'de>>(self, mut entries: A) -> Result<Self::Value, A::Error> {
            let mut read = Vec::new();
            while let Some(entry) = entries.next_element::<Box<RawValue>>()? {
                match serde_json::from_str(entry.get()) {
                    Ok(entry) => read.push(entry),
                    Err(error) => {
                        log::warn!("T3 snapshot: skipped an entry that did not parse: {error}")
                    }
                }
            }
            Ok(read)
        }
    }

    deserializer.deserialize_any(Readable(PhantomData))
}

/// `/api/orchestration/shell`: every project and thread of a host.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shell {
    snapshot_sequence: u64,
    #[serde(deserialize_with = "readable")]
    projects: Vec<ShellProject>,
    #[serde(deserialize_with = "readable")]
    threads: Vec<ShellThread>,
}

impl Shell {
    pub fn sequence(&self) -> u64 {
        self.snapshot_sequence
    }

    fn project(&self, id: &str) -> Option<&ShellProject> {
        self.projects.iter().find(|project| project.id == id)
    }
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct ShellProject {
    id: String,
    title: String,
    workspace_root: Option<String>,
    default_model_selection: Option<Value>,
    /// Read leniently: a project with an identity we can't read still lists.
    repository_identity: Option<Value>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct ModelSelection {
    instance_id: Option<String>,
    model: Option<String>,
    options: Option<Value>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct LinkedPullRequest {
    number: u64,
    url: String,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct PullRequestSnapshot {
    state: Option<String>,
    title: Option<String>,
    head_branch: Option<String>,
    is_draft: Option<bool>,
    merged_at: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct PullRequestLink {
    number: u64,
    url: String,
    source: Option<String>,
    snapshot: Option<PullRequestSnapshot>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct PendingRuntimeRequest {
    id: String,
    kind: String,
    created_at: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct LimitRecovery {
    request_id: Option<String>,
    run_id: String,
    reset_at: String,
    auto_resume: bool,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct Lineage {
    parent_thread_id: Option<String>,
    root_thread_id: Option<String>,
    relationship_to_parent: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
struct ShellThread {
    id: String,
    project_id: String,
    title: String,
    /// As T3 sent it, because a launch hands it back whole.
    #[cfg_attr(test, specta(type = Option<ModelSelection>))]
    model_selection: Option<Box<RawValue>>,
    runtime_mode: Option<String>,
    interaction_mode: Option<String>,
    branch: Option<String>,
    worktree_path: Option<String>,
    linked_pull_request: Option<LinkedPullRequest>,
    pull_requests: Option<Vec<PullRequestLink>>,
    branch_pull_request: Option<LinkedPullRequest>,
    latest_run_requested_at: Option<String>,
    latest_run_started_at: Option<String>,
    latest_run_completed_at: Option<String>,
    latest_run_id: Option<String>,
    latest_run_stop_requested: Option<bool>,
    last_error: Option<String>,
    last_error_class: Option<String>,
    last_visited_at: Option<String>,
    limit_recovery: Option<LimitRecovery>,
    activity_run_status: Option<String>,
    status: Option<String>,
    pending_runtime_request: Option<PendingRuntimeRequest>,
    latest_user_message_at: Option<String>,
    has_actionable_proposed_plan: Option<bool>,
    pending_background_tasks: Option<Vec<Value>>,
    created_at: String,
    updated_at: String,
    archived_at: Option<String>,
    settled_at: Option<String>,
    deleted_at: Option<String>,
    lineage: Option<Lineage>,
}

impl ShellThread {
    fn selection(&self) -> ModelSelection {
        self.model_selection
            .as_ref()
            .and_then(|selection| serde_json::from_str(selection.get()).ok())
            .unwrap_or_default()
    }

    /// The top-level thread a subagent works for. Subagents never settle, and
    /// their work is their root's.
    fn subagent_of(&self) -> Option<String> {
        let lineage = self.lineage.as_ref()?;
        if lineage.relationship_to_parent.as_deref() != Some("subagent") {
            return None;
        }
        lineage
            .root_thread_id
            .clone()
            .or_else(|| lineage.parent_thread_id.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ProjectDto {
    pub id: String,
    pub title: String,
    pub workspace_root: Option<String>,
    /// The git repository the project checks out; `None` outside one.
    pub repository: Option<RepositoryDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RepositoryDto {
    /// The same for every checkout of the repository, e.g. `github.com/acme/shop`.
    pub key: String,
    /// `owner/name` as the host names it.
    pub display_name: String,
    pub owner: Option<String>,
    pub name: Option<String>,
}

fn repository_of(identity: &Value) -> Option<RepositoryDto> {
    let text = |field: &str| {
        identity[field]
            .as_str()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };
    let key = text("canonicalKey")?;
    let owner = text("owner");
    let name = text("name");
    let display_name = text("displayName")
        .or_else(|| Some(format!("{}/{}", owner.as_deref()?, name.as_deref()?)))
        .unwrap_or_else(|| key.clone());
    Some(RepositoryDto {
        key,
        display_name,
        owner,
        name,
    })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PullRequestDto {
    pub number: u64,
    pub url: String,
    /// `open`, `merged`, `closed` or `unknown`.
    pub state: String,
    pub title: String,
    pub head_branch: Option<String>,
    pub is_draft: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadDto {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub branch: Option<String>,
    pub worktree_path: Option<String>,
    pub created_at: String,
    pub last_activity_at: String,
    pub updated_at: String,
    /// `question`, `plan`, `approval`, `your-turn`, `failed`, `running` or `settled`.
    pub status: String,
    pub interaction_mode: String,
    pub runtime_mode: String,
    pub model: String,
    pub model_instance: Option<String>,
    pub effort: Option<String>,
    pub pull_requests: Vec<PullRequestDto>,
    /// The top-level thread this subagent works for; `None` for every other thread.
    pub subagent_of: Option<String>,
    /// What the activity journal compares between snapshots.
    pub run: RunDto,
}

/// The thread's latest run as T3 reports it, before `status` folds it.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RunDto {
    /// `run:thread:<id>:ordinal:<n>`.
    pub id: Option<String>,
    pub completed_at: Option<String>,
    /// T3's raw status: `completed`, `failed`, `interrupted`, `cancelled`,
    /// `queued`, `running`, `waiting` or `idle`.
    pub status: Option<String>,
    /// I stopped it; an interruption I asked for is not news.
    pub stop_requested: bool,
    pub last_error: Option<String>,
    pub last_error_class: Option<String>,
    pub pending_request: Option<PendingRequestDto>,
    pub has_plan: bool,
    pub limit_recovery: Option<LimitRecoveryDto>,
    /// The last time a client showed the thread (desktop, web or phone via the desktop).
    pub last_visited_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PendingRequestDto {
    pub id: String,
    /// `user_input` for a question; anything else asks for approval.
    pub kind: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LimitRecoveryDto {
    pub request_id: Option<String>,
    pub run_id: String,
    pub reset_at: String,
    pub auto_resume: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// False when the host's sequence equals the one the caller already has;
    /// `projects` and `threads` are then empty.
    pub changed: bool,
    pub sequence: u64,
    pub projects: Vec<ProjectDto>,
    pub threads: Vec<ThreadDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct QuestionOptionDto {
    pub label: String,
    /// What T3 expects back for this option.
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct QuestionDto {
    pub id: String,
    pub question: String,
    pub options: Vec<QuestionOptionDto>,
    /// Index of the option the agent marked "(Recommended)".
    pub recommended: Option<usize>,
    pub allow_custom_answer: bool,
    pub multi_select: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ThreadDetail {
    pub last_agent_message: Option<String>,
    /// Present while the agent waits for answers.
    pub question_request_id: Option<String>,
    pub questions: Vec<QuestionDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ModelChoiceDto {
    pub id: String,
    pub label: String,
    pub is_default: bool,
}

/// One setting a model takes, e.g. its reasoning effort.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ModelOptionDto {
    pub id: String,
    pub label: String,
    /// `select` or `boolean`.
    pub kind: String,
    pub choices: Vec<ModelChoiceDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ModelDto {
    pub slug: String,
    pub name: String,
    pub is_default: bool,
    pub options: Vec<ModelOptionDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ProviderDto {
    pub instance_id: String,
    pub driver: String,
    pub display_name: String,
    pub models: Vec<ModelDto>,
}

/// What a host can start: the providers that are ready, with their models.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Catalogue {
    pub environment_id: String,
    pub providers: Vec<ProviderDto>,
}

fn parse_model_option(descriptor: &Value) -> Option<ModelOptionDto> {
    let id = descriptor["id"].as_str()?.to_string();
    Some(ModelOptionDto {
        label: descriptor["label"].as_str().unwrap_or(&id).to_string(),
        kind: descriptor["type"].as_str().unwrap_or("select").to_string(),
        choices: descriptor["options"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|choice| {
                let choice_id = choice["id"].as_str()?.to_string();
                Some(ModelChoiceDto {
                    label: choice["label"].as_str().unwrap_or(&choice_id).to_string(),
                    is_default: choice["isDefault"].as_bool().unwrap_or(false),
                    id: choice_id,
                })
            })
            .collect(),
        id,
    })
}

fn parse_model(model: &Value) -> Option<ModelDto> {
    let slug = model["slug"].as_str()?.to_string();
    Some(ModelDto {
        name: model["name"].as_str().unwrap_or(&slug).to_string(),
        is_default: model["isDefault"].as_bool().unwrap_or(false),
        options: model["capabilities"]["optionDescriptors"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(parse_model_option)
            .collect(),
        slug,
    })
}

fn is_ready(provider: &Value) -> bool {
    provider["enabled"] == true
        && provider["installed"] == true
        && provider["status"] == "ready"
        && provider["availability"] != "unavailable"
}

/// The providers a thread can start on, from `server.getConfig`.
pub fn read_catalogue(config: &Value) -> Catalogue {
    Catalogue {
        environment_id: config["environment"]["environmentId"]
            .as_str()
            .unwrap_or("")
            .to_string(),
        providers: config["providers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|provider| is_ready(provider))
            .filter_map(|provider| {
                let instance_id = provider["instanceId"].as_str()?.to_string();
                Some(ProviderDto {
                    driver: provider["driver"].as_str().unwrap_or("").to_string(),
                    display_name: provider["displayName"]
                        .as_str()
                        .unwrap_or(&instance_id)
                        .to_string(),
                    models: provider["models"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(parse_model)
                        .collect(),
                    instance_id,
                })
            })
            .collect(),
    }
}

/// The agent needs you only when it waits for input or approval, or has
/// stopped (done, a plan to approve, an error). Anything T3 shows as working
/// counts as working, including background work after a finished turn.
fn status_of(thread: &ShellThread) -> &'static str {
    if thread.archived_at.is_some() || thread.settled_at.is_some() {
        return "settled";
    }
    if let Some(request) = &thread.pending_runtime_request {
        return if request.kind == "user_input" {
            "question"
        } else {
            "approval"
        };
    }
    let run_status = thread.status.as_deref().unwrap_or("idle");
    let activity = thread.activity_run_status.as_deref().unwrap_or("");
    if RUNNING_STATES.contains(&activity) || RUNNING_STATES.contains(&run_status) {
        return "running";
    }
    if run_status == "failed" {
        return "failed";
    }
    if thread
        .pending_background_tasks
        .as_ref()
        .is_some_and(|tasks| !tasks.is_empty())
    {
        return "running";
    }
    if thread.has_actionable_proposed_plan == Some(true) {
        return "plan";
    }
    "your-turn"
}

fn pull_request_state(snapshot: Option<&PullRequestSnapshot>) -> &'static str {
    let Some(snapshot) = snapshot else {
        return "unknown";
    };
    match snapshot.state.as_deref() {
        _ if snapshot.merged_at.is_some() => "merged",
        Some("merged") => "merged",
        Some("open") => "open",
        Some("closed") => "closed",
        _ => "unknown",
    }
}

fn pull_requests_of(thread: &ShellThread) -> Vec<PullRequestDto> {
    let mut found: Vec<PullRequestDto> = thread
        .pull_requests
        .iter()
        .flatten()
        .filter(|link| link.source.as_deref() != Some("stack-dismissed"))
        .map(|link| PullRequestDto {
            number: link.number,
            url: link.url.clone(),
            state: pull_request_state(link.snapshot.as_ref()).to_string(),
            title: link
                .snapshot
                .as_ref()
                .and_then(|s| s.title.clone())
                .unwrap_or_default(),
            head_branch: link.snapshot.as_ref().and_then(|s| s.head_branch.clone()),
            is_draft: link
                .snapshot
                .as_ref()
                .and_then(|s| s.is_draft)
                .unwrap_or(false),
        })
        .collect();
    // A pull request known only through the branch or the legacy link has no snapshot.
    for extra in [&thread.branch_pull_request, &thread.linked_pull_request]
        .into_iter()
        .flatten()
    {
        if extra.url.is_empty() || found.iter().any(|pr| pr.number == extra.number) {
            continue;
        }
        found.push(PullRequestDto {
            number: extra.number,
            url: extra.url.clone(),
            state: "unknown".to_string(),
            title: String::new(),
            head_branch: thread.branch.clone(),
            is_draft: false,
        });
    }
    found
}

fn effort_of(selection: &ModelSelection) -> Option<String> {
    selection
        .options
        .as_ref()?
        .as_array()?
        .iter()
        .find(|option| option["id"] == "reasoningEffort" || option["id"] == "effort")
        .and_then(|option| option["value"].as_str())
        .map(str::to_string)
}

fn run_of(thread: &ShellThread) -> RunDto {
    RunDto {
        id: thread.latest_run_id.clone(),
        completed_at: thread.latest_run_completed_at.clone(),
        status: thread.status.clone(),
        stop_requested: thread.latest_run_stop_requested.unwrap_or(false),
        last_error: thread.last_error.as_deref().map(clip_error),
        last_error_class: thread.last_error_class.clone(),
        pending_request: thread
            .pending_runtime_request
            .as_ref()
            .filter(|request| !request.id.is_empty())
            .map(|request| PendingRequestDto {
                id: request.id.clone(),
                kind: request.kind.clone(),
                created_at: request.created_at.clone(),
            }),
        has_plan: thread.has_actionable_proposed_plan == Some(true),
        limit_recovery: thread
            .limit_recovery
            .as_ref()
            .filter(|limit| !limit.run_id.is_empty())
            .map(|limit| LimitRecoveryDto {
                request_id: limit.request_id.clone(),
                run_id: limit.run_id.clone(),
                reset_at: limit.reset_at.clone(),
                auto_resume: limit.auto_resume,
            }),
        last_visited_at: thread.last_visited_at.clone(),
    }
}

/// An error message can be long; the journal keeps its first line or so.
fn clip_error(text: &str) -> String {
    text.chars().take(600).collect()
}

fn to_thread(thread: ShellThread) -> ThreadDto {
    let status = status_of(&thread).to_string();
    let run = run_of(&thread);
    let pull_requests = pull_requests_of(&thread);
    let subagent_of = thread.subagent_of();
    let last_activity_at = [
        Some(&thread.created_at),
        thread.latest_user_message_at.as_ref(),
        thread.latest_run_requested_at.as_ref(),
        thread.latest_run_started_at.as_ref(),
        thread.latest_run_completed_at.as_ref(),
    ]
    .into_iter()
    .flatten()
    .max()
    .cloned()
    .unwrap_or_default();
    let selection = thread.selection();
    ThreadDto {
        effort: effort_of(&selection),
        model: selection.model.unwrap_or_else(|| "unknown".to_string()),
        model_instance: selection.instance_id,
        id: thread.id,
        project_id: thread.project_id,
        title: thread.title,
        branch: thread.branch,
        worktree_path: thread.worktree_path,
        created_at: thread.created_at,
        last_activity_at,
        updated_at: thread.updated_at,
        status,
        interaction_mode: thread
            .interaction_mode
            .unwrap_or_else(|| "default".to_string()),
        runtime_mode: thread
            .runtime_mode
            .unwrap_or_else(|| "full-access".to_string()),
        pull_requests,
        subagent_of,
        run,
    }
}

fn is_relevant(thread: &ShellThread, cutoff: &str) -> bool {
    if thread.deleted_at.is_some() || thread.id.is_empty() {
        return false;
    }
    let open = thread.archived_at.is_none()
        && thread.settled_at.is_none()
        && thread.subagent_of().is_none();
    open || thread.updated_at.as_str() >= cutoff
}

/// The shell as BorgDock shows it: every project, and the threads that are
/// open or were touched in the last two months.
pub fn read_snapshot(shell: Shell) -> Snapshot {
    let cutoff = (Utc::now() - Duration::days(RECENT_DAYS)).to_rfc3339();
    Snapshot {
        changed: true,
        sequence: shell.snapshot_sequence,
        projects: shell
            .projects
            .into_iter()
            .filter(|project| !project.id.is_empty())
            .map(|project| ProjectDto {
                repository: project.repository_identity.as_ref().and_then(repository_of),
                id: project.id,
                title: project.title,
                workspace_root: project.workspace_root,
            })
            .collect(),
        threads: shell
            .threads
            .into_iter()
            .filter(|thread| is_relevant(thread, &cutoff))
            .map(to_thread)
            .collect(),
    }
}

pub fn unchanged(sequence: u64) -> Snapshot {
    Snapshot {
        changed: false,
        sequence,
        projects: Vec::new(),
        threads: Vec::new(),
    }
}

/// Prefer the server's configured model, then legacy project/thread defaults.
/// The runtime mode follows the thread touched last.
pub fn thread_defaults(
    shell: &Shell,
    project_id: &str,
    server_default: Option<&Value>,
) -> (Option<Value>, Option<String>) {
    let project_default = shell
        .project(project_id)
        .and_then(|project| project.default_model_selection.clone());
    let latest = shell
        .threads
        .iter()
        .filter(|thread| thread.deleted_at.is_none())
        .max_by_key(|thread| thread.updated_at.as_str());
    let latest_selection = latest
        .and_then(|thread| thread.model_selection.as_ref())
        .and_then(|selection| serde_json::from_str(selection.get()).ok());
    let runtime_mode = latest.and_then(|thread| thread.runtime_mode.clone());
    let configured = server_default
        .filter(|selection| selection.is_object())
        .cloned();
    (
        configured.or(project_default).or(latest_selection),
        runtime_mode,
    )
}

/// The checkout `project_id` works in.
pub fn project_root(shell: &Shell, project_id: &str) -> Option<String> {
    shell.project(project_id)?.workspace_root.clone()
}

fn clipped(text: &str, limit: usize) -> String {
    text.trim().chars().take(limit).collect()
}

/// `/api/orchestration/threads/:id`, whole or `/bounded`: what was said and
/// asked. The work in between (tool output, diffs) is most of the answer and
/// is skipped while reading.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct ThreadSnapshot {
    projection: Projection,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Projection {
    #[serde(deserialize_with = "readable")]
    messages: Vec<Message>,
    #[serde(deserialize_with = "readable")]
    runtime_requests: Vec<RuntimeRequest>,
    #[serde(deserialize_with = "readable")]
    turn_items: Vec<TurnItem>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Message {
    pub role: String,
    pub text: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct RuntimeRequest {
    id: String,
    kind: String,
    status: String,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct TurnItem {
    #[serde(rename = "type")]
    kind: String,
    request_id: Option<String>,
    questions: Option<Vec<Value>>,
}

impl ThreadSnapshot {
    pub fn messages(&self) -> &[Message] {
        &self.projection.messages
    }
}

impl Message {
    fn text_from(&self, role: &str) -> Option<&str> {
        self.text
            .as_deref()
            .filter(|text| self.role == role && !text.trim().is_empty())
    }
}

const RECOMMENDED_SUFFIX: &str = "(recommended)";

fn without_recommended_suffix(label: &str) -> Option<String> {
    let trimmed = label.trim_end();
    let cut = trimmed.len().checked_sub(RECOMMENDED_SUFFIX.len())?;
    if !trimmed.is_char_boundary(cut) || !trimmed[cut..].eq_ignore_ascii_case(RECOMMENDED_SUFFIX) {
        return None;
    }
    Some(trimmed[..cut].trim_end().to_string())
}

fn parse_question(question: &Value) -> QuestionDto {
    let mut recommended = None;
    let options = question["options"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(index, option)| {
            let label = option["label"].as_str().unwrap_or("").to_string();
            let value = option["value"].as_str().unwrap_or(&label).to_string();
            let shown = match without_recommended_suffix(&label) {
                Some(stripped) => {
                    recommended.get_or_insert(index);
                    stripped
                }
                None => label,
            };
            QuestionOptionDto {
                label: shown,
                value,
            }
        })
        .collect();
    QuestionDto {
        id: question["id"].as_str().unwrap_or("").to_string(),
        question: question["question"].as_str().unwrap_or("").to_string(),
        options,
        recommended,
        allow_custom_answer: question["allowCustomAnswer"].as_bool().unwrap_or(true),
        multi_select: question["multiSelect"].as_bool().unwrap_or(false),
    }
}

fn last_agent_text(snapshot: &ThreadSnapshot) -> Option<&str> {
    snapshot
        .messages()
        .iter()
        .rev()
        .find_map(|message| message.text_from("assistant"))
}

/// The agent's last message as it wrote it, not the excerpt Dispatch shows.
pub fn read_last_message(snapshot: &ThreadSnapshot) -> Option<String> {
    last_agent_text(snapshot).map(|text| clipped(text, FULL_MESSAGE_LIMIT))
}

/// The agent's last message and its open questions, from a thread snapshot.
pub fn read_detail(snapshot: &ThreadSnapshot) -> ThreadDetail {
    let projection = &snapshot.projection;
    let pending = projection
        .runtime_requests
        .iter()
        .find(|request| request.kind == "user_input" && request.status == "pending")
        .map(|request| request.id.as_str());
    let asked = pending.and_then(|request_id| {
        projection.turn_items.iter().find(|item| {
            item.kind == "user_input_request" && item.request_id.as_deref() == Some(request_id)
        })
    });

    ThreadDetail {
        last_agent_message: last_agent_text(snapshot)
            .map(|text| clipped(text, AGENT_MESSAGE_LIMIT)),
        question_request_id: asked.and(pending).map(str::to_string),
        questions: asked
            .and_then(|item| item.questions.as_ref())
            .into_iter()
            .flatten()
            .map(parse_question)
            .collect(),
    }
}

/// The first thing the user wrote in a thread, from its full snapshot.
pub fn first_user_message(snapshot: &ThreadSnapshot) -> Option<String> {
    snapshot
        .messages()
        .iter()
        .find_map(|message| message.text_from("user"))
        .map(|text| clipped(text, FIRST_MESSAGE_LIMIT))
}

pub fn clip_first_message(text: &str) -> String {
    clipped(text, FIRST_MESSAGE_LIMIT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Through text, the way an answer arrives.
    fn read<T: DeserializeOwned>(answer: &Value) -> T {
        serde_json::from_str(&answer.to_string()).unwrap()
    }

    fn status(extra: Value) -> &'static str {
        let mut thread = json!({ "id": "t", "projectId": "p", "title": "x", "createdAt": "2026-10-01T00:00:00Z", "updatedAt": "2026-10-01T00:00:00Z" });
        for (key, value) in extra.as_object().unwrap() {
            thread[key] = value.clone();
        }
        status_of(&serde_json::from_value::<ShellThread>(thread).unwrap())
    }

    #[test]
    fn only_a_question_an_approval_or_a_stopped_agent_needs_you() {
        let task = json!([{ "taskId": "bg", "kind": "command" }]);
        assert_eq!(
            status(
                json!({ "status": "completed", "hasActionableProposedPlan": true, "pendingBackgroundTasks": task })
            ),
            "running",
            "implementing a plan in the background"
        );
        assert_eq!(
            status(json!({ "status": "completed", "hasActionableProposedPlan": true })),
            "plan"
        );
        assert_eq!(
            status(json!({ "activityRunStatus": "running", "hasActionableProposedPlan": true })),
            "running"
        );
        assert_eq!(
            status(
                json!({ "status": "waiting", "pendingRuntimeRequest": { "id": "r", "kind": "user_input" }, "pendingBackgroundTasks": task })
            ),
            "question",
            "a question always needs you"
        );
        assert_eq!(
            status(json!({ "pendingRuntimeRequest": { "id": "r", "kind": "command" } })),
            "approval"
        );
        assert_eq!(status(json!({ "status": "failed" })), "failed");
        assert_eq!(status(json!({ "status": "completed" })), "your-turn");
        assert_eq!(status(json!({ "status": "queued" })), "running");
        assert_eq!(status(json!({})), "your-turn", "a thread nobody ran yet");
        assert_eq!(
            status(json!({ "status": "running", "settledAt": "2026-10-01T00:00:00Z" })),
            "settled"
        );
    }

    fn shell() -> Value {
        json!({
            "schemaVersion": 2,
            "snapshotSequence": 41,
            "projects": [
                { "id": "p1", "title": "W1", "workspaceRoot": "D:\\Work\\Shop", "defaultModelSelection": null,
                  "repositoryIdentity": { "canonicalKey": "github.com/acme/shop", "displayName": "acme/shop",
                      "owner": "acme", "name": "shop", "locator": { "source": "git-remote" } } },
                { "id": "p2", "title": "W2", "workspaceRoot": "D:\\Work\\Shop\\.worktrees\\two",
                  "defaultModelSelection": { "instanceId": "codex", "model": "default" } }
            ],
            "threads": [
                {
                    "id": "open", "projectId": "p1", "title": "AB#60214 Order list", "branch": "fix/60214-order-list",
                    "worktreePath": null, "runtimeMode": "full-access", "interactionMode": "default",
                    "modelSelection": { "instanceId": "codex", "model": "default",
                        "options": [{ "id": "reasoningEffort", "value": "high" }] },
                    "status": "completed", "createdAt": "2026-10-10T08:00:00Z", "updatedAt": "2026-10-10T09:30:00Z",
                    "latestUserMessageAt": "2026-10-10T08:00:01Z", "latestRunCompletedAt": "2026-10-10T09:30:00Z",
                    "archivedAt": null, "settledAt": null, "deletedAt": null, "hasActionableProposedPlan": false,
                    "pullRequests": [
                        { "host": "github.com", "repository": "acme/shop", "number": 3712,
                          "url": "https://github.com/acme/shop/pull/3712", "source": "created",
                          "snapshot": { "state": "open", "title": "fix: scroll (AB#60214)", "headBranch": "fix/60214-order-list", "isDraft": true } },
                        { "host": "github.com", "repository": "acme/shop", "number": 9,
                          "url": "https://github.com/acme/shop/pull/9", "source": "stack-dismissed", "snapshot": null }
                    ],
                    "branchPullRequest": { "projectId": "p1", "repository": "acme/shop", "number": 3712,
                        "url": "https://github.com/acme/shop/pull/3712" }
                },
                {
                    "id": "old", "projectId": "p1", "title": "Long gone", "status": "completed",
                    "createdAt": "2025-01-01T00:00:00Z", "updatedAt": "2025-01-02T00:00:00Z",
                    "settledAt": "2025-01-02T00:00:00Z", "deletedAt": null
                },
                {
                    "id": "deleted", "projectId": "p1", "title": "Removed", "status": "running",
                    "createdAt": "2026-10-10T08:00:00Z", "updatedAt": "2026-10-10T08:00:00Z",
                    "deletedAt": "2026-10-10T08:05:00Z"
                },
                { "id": 7, "projectId": "p1" }
            ]
        })
    }

    #[test]
    fn the_snapshot_keeps_open_threads_and_drops_old_deleted_and_malformed_ones() {
        let snapshot = read_snapshot(read(&shell()));
        assert!(snapshot.changed);
        assert_eq!(snapshot.sequence, 41);
        assert_eq!(snapshot.projects.len(), 2);
        assert_eq!(
            snapshot.projects[0].workspace_root.as_deref(),
            Some("D:\\Work\\Shop")
        );
        let repository = snapshot.projects[0].repository.as_ref().unwrap();
        assert_eq!(repository.key, "github.com/acme/shop");
        assert_eq!(repository.name.as_deref(), Some("shop"));
        assert_eq!(snapshot.projects[1].repository, None);
        let ids: Vec<&str> = snapshot.threads.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, ["open"]);
    }

    #[test]
    fn missing_and_empty_lists_read_as_empty() {
        for answer in [json!({}), json!({ "projects": null, "threads": null })] {
            let snapshot = read_snapshot(read(&answer));
            assert_eq!(snapshot.sequence, 0);
            assert!(snapshot.projects.is_empty() && snapshot.threads.is_empty());
        }
        let detail = read_detail(&read(&json!({ "projection": { "messages": null } })));
        assert_eq!(detail, ThreadDetail::default());
    }

    #[test]
    fn a_launch_gets_the_latest_threads_model_selection_whole() {
        let mut shell = shell();
        shell["threads"][0]["modelSelection"]["addedByT3"] = json!({ "later": 1 });
        shell["threads"][0]["updatedAt"] = json!("2027-01-01T00:00:00Z");
        let (selection, _) = thread_defaults(&read(&shell), "p1", None);
        assert_eq!(
            selection.as_ref(),
            Some(&shell["threads"][0]["modelSelection"])
        );
    }

    #[test]
    fn an_unreadable_message_or_item_does_not_hide_the_others() {
        let mut answer = detail_snapshot();
        let projection = &mut answer["projection"];
        projection["messages"]
            .as_array_mut()
            .unwrap()
            .insert(0, json!({ "role": 4 }));
        projection["turnItems"]
            .as_array_mut()
            .unwrap()
            .insert(0, json!({ "type": "tool", "questions": "none" }));
        let detail = read_detail(&read(&answer));
        assert_eq!(
            detail.last_agent_message.as_deref(),
            Some("I looked at the grid.")
        );
        assert_eq!(detail.question_request_id.as_deref(), Some("req"));
    }

    #[test]
    fn a_thread_carries_its_model_effort_activity_and_pull_requests() {
        let snapshot = read_snapshot(read(&shell()));
        let thread = &snapshot.threads[0];
        assert_eq!(thread.status, "your-turn");
        assert_eq!(thread.model, "default");
        assert_eq!(thread.model_instance.as_deref(), Some("codex"));
        assert_eq!(thread.effort.as_deref(), Some("high"));
        assert_eq!(thread.last_activity_at, "2026-10-10T09:30:00Z");
        assert_eq!(
            thread.pull_requests.len(),
            1,
            "dismissed and duplicate links are left out"
        );
        assert_eq!(thread.pull_requests[0].state, "open");
        assert!(thread.pull_requests[0].is_draft);
    }

    #[test]
    fn a_thread_reports_its_latest_run_for_the_activity_journal() {
        let mut shell = shell();
        shell["threads"].as_array_mut().unwrap().push(json!({
            "id": "limited", "projectId": "p1", "title": "Hit a limit", "status": "interrupted",
            "createdAt": "2026-10-10T08:00:00Z", "updatedAt": Utc::now().to_rfc3339(),
            "latestRunId": "run:thread:limited:ordinal:4",
            "latestRunCompletedAt": "2026-10-10T09:00:00Z",
            "latestRunStopRequested": true,
            "lastError": "Usage limit reached",
            "lastErrorClass": "usage_limit",
            "lastVisitedAt": "2026-10-10T09:01:00Z",
            "limitRecovery": { "requestId": "limit-arm:1", "runId": "run:thread:limited:ordinal:4",
                               "resetAt": "2026-10-10T12:00:00.000Z", "autoResume": true, "snooze": true },
            "pendingRuntimeRequest": { "id": "req-9", "kind": "user_input", "createdAt": "2026-10-10T09:00:30Z" }
        }));
        let snapshot = read_snapshot(read(&shell));
        let run = &snapshot
            .threads
            .iter()
            .find(|t| t.id == "limited")
            .unwrap()
            .run;
        assert_eq!(run.id.as_deref(), Some("run:thread:limited:ordinal:4"));
        assert_eq!(run.status.as_deref(), Some("interrupted"));
        assert!(run.stop_requested);
        assert_eq!(run.last_error_class.as_deref(), Some("usage_limit"));
        assert_eq!(run.last_visited_at.as_deref(), Some("2026-10-10T09:01:00Z"));
        let limit = run.limit_recovery.as_ref().unwrap();
        assert_eq!(limit.request_id.as_deref(), Some("limit-arm:1"));
        assert!(limit.auto_resume);
        let request = run.pending_request.as_ref().unwrap();
        assert_eq!(
            (request.id.as_str(), request.kind.as_str()),
            ("req-9", "user_input")
        );

        let plain = &snapshot.threads[0].run;
        assert!(plain.limit_recovery.is_none());
        assert!(plain.pending_request.is_none());
        assert!(!plain.stop_requested);
    }

    #[test]
    fn a_subagent_names_its_root_and_ages_out_like_a_settled_thread() {
        let mut shell = shell();
        let subagent = |id: &str, updated_at: &str| {
            json!({
                "id": id, "projectId": "p1", "title": "Research custom quote lines", "status": "idle",
                "createdAt": "2025-01-01T00:00:00Z", "updatedAt": updated_at,
                "lineage": { "parentThreadId": "open", "rootThreadId": "open", "relationshipToParent": "subagent" }
            })
        };
        let recent = Utc::now().to_rfc3339();
        let threads = shell["threads"].as_array_mut().unwrap();
        threads.push(subagent("recent-subagent", &recent));
        threads.push(subagent("old-subagent", "2025-01-02T00:00:00Z"));
        threads.push(json!({
            "id": "fork", "projectId": "p1", "title": "A fork", "status": "completed",
            "createdAt": "2025-01-01T00:00:00Z", "updatedAt": "2025-01-02T00:00:00Z",
            "lineage": { "parentThreadId": "open", "rootThreadId": "open", "relationshipToParent": "fork" }
        }));

        let snapshot = read_snapshot(read(&shell));
        let found: Vec<(&str, Option<&str>)> = snapshot
            .threads
            .iter()
            .map(|t| (t.id.as_str(), t.subagent_of.as_deref()))
            .collect();
        assert_eq!(
            found,
            [
                ("open", None),
                ("recent-subagent", Some("open")),
                ("fork", None)
            ],
            "a fork is a thread of its own; an old subagent is left out"
        );
    }

    #[test]
    fn a_branch_pull_request_without_a_snapshot_is_listed_as_unknown() {
        let mut shell = shell();
        shell["threads"][0]["pullRequests"] = json!([]);
        let thread = &read_snapshot(read(&shell)).threads[0];
        assert_eq!(thread.pull_requests[0].number, 3712);
        assert_eq!(thread.pull_requests[0].state, "unknown");
        assert_eq!(
            thread.pull_requests[0].head_branch.as_deref(),
            Some("fix/60214-order-list")
        );
    }

    #[test]
    fn a_merged_pull_request_is_merged_whatever_its_state_says() {
        let snapshot: PullRequestSnapshot = serde_json::from_value(
            json!({ "state": "closed", "mergedAt": "2026-10-01T00:00:00Z" }),
        )
        .unwrap();
        assert_eq!(pull_request_state(Some(&snapshot)), "merged");
        assert_eq!(pull_request_state(None), "unknown");
    }

    #[test]
    fn new_threads_start_with_the_project_default_or_the_latest_thread() {
        let shell = shell();
        let (selection, runtime_mode) = thread_defaults(&read(&shell), "p2", None);
        assert_eq!(selection.unwrap()["instanceId"], "codex");
        assert_eq!(runtime_mode.as_deref(), Some("full-access"));
        let (fallback, _) = thread_defaults(&read(&shell), "p1", None);
        assert_eq!(fallback.unwrap()["options"][0]["value"], "high");
    }

    #[test]
    fn the_server_default_model_wins_over_stale_project_and_thread_models() {
        let shell = shell();
        let default = json!({
            "instanceId": "codex",
            "model": "preferred-model",
            "options": [
                { "id": "reasoningEffort", "value": "high" },
                { "id": "serviceTier", "value": "priority" }
            ]
        });
        let (selection, _) = thread_defaults(&read(&shell), "p2", Some(&default));
        assert_eq!(selection, Some(default));
        let (fallback, _) = thread_defaults(&read(&shell), "p2", Some(&Value::Null));
        assert_eq!(fallback.unwrap()["instanceId"], "codex");
    }

    #[test]
    fn the_catalogue_lists_ready_providers_with_their_models_and_options() {
        let config = json!({
            "environment": { "environmentId": "env-1" },
            "providers": [
                { "instanceId": "codex", "driver": "codex", "displayName": "Codex", "enabled": true,
                  "installed": true, "status": "ready", "models": [
                    { "slug": "default", "name": "Default", "isDefault": true, "capabilities": { "optionDescriptors": [
                        { "id": "reasoningEffort", "label": "Reasoning", "type": "select", "options": [
                            { "id": "medium", "label": "Medium" }, { "id": "high", "label": "High", "isDefault": true } ] },
                        { "id": "fastMode", "label": "Fast mode", "type": "boolean" }
                    ] } },
                    { "name": "No slug" }
                ] },
                { "instanceId": "claudeAgent", "driver": "claudeAgent", "enabled": true, "installed": false,
                  "status": "error", "models": [] },
                { "instanceId": "off", "driver": "codex", "enabled": false, "installed": true, "status": "ready", "models": [] }
            ]
        });
        let catalogue = read_catalogue(&config);
        assert_eq!(catalogue.environment_id, "env-1");
        assert_eq!(catalogue.providers.len(), 1);
        let provider = &catalogue.providers[0];
        assert_eq!(provider.display_name, "Codex");
        assert_eq!(provider.models.len(), 1);
        let effort = &provider.models[0].options[0];
        assert_eq!(effort.id, "reasoningEffort");
        assert_eq!(effort.choices[1].id, "high");
        assert!(effort.choices[1].is_default);
        assert_eq!(provider.models[0].options[1].kind, "boolean");
    }

    fn detail_snapshot() -> Value {
        json!({ "snapshotSequence": 3, "projection": {
            "messages": [
                { "role": "user", "text": "Pick up AB#60214: Order list loses its scroll position" },
                { "role": "assistant", "text": "  I looked at the grid.  " },
                { "role": "assistant", "text": "" }
            ],
            "runtimeRequests": [
                { "id": "old", "kind": "user_input", "status": "resolved" },
                { "id": "req", "kind": "user_input", "status": "pending" }
            ],
            "turnItems": [
                { "type": "user_input_request", "requestId": "old", "questions": [] },
                { "type": "user_input_request", "requestId": "req", "questions": [{
                    "id": "restore", "header": "Restore", "question": "Row id or pixel offset?",
                    "options": [
                        { "label": "Row id (Recommended)", "description": "Stable" },
                        { "label": "Pixel offset", "description": "", "value": "offset" }
                    ],
                    "multiSelect": false
                }] }
            ]
        } })
    }

    #[test]
    fn the_last_message_is_read_whole() {
        let long = format!(
            "{}
```borgdock-proposal
{{}}
```",
            "x".repeat(5000)
        );
        let snapshot = json!({ "projection": { "messages": [
            { "role": "assistant", "text": long.clone() }
        ] } });
        assert_eq!(
            read_last_message(&read(&snapshot)).as_deref(),
            Some(long.as_str())
        );
        assert_eq!(
            read_detail(&read(&snapshot))
                .last_agent_message
                .map(|m| m.chars().count()),
            Some(AGENT_MESSAGE_LIMIT)
        );
    }

    #[test]
    fn the_detail_has_the_last_agent_message_and_the_pending_question() {
        let detail = read_detail(&read(&detail_snapshot()));
        assert_eq!(
            detail.last_agent_message.as_deref(),
            Some("I looked at the grid.")
        );
        assert_eq!(detail.question_request_id.as_deref(), Some("req"));
        assert_eq!(detail.questions.len(), 1);
        let question = &detail.questions[0];
        assert_eq!(question.recommended, Some(0));
        assert!(question.allow_custom_answer);
        assert_eq!(question.options[0].label, "Row id");
        assert_eq!(
            question.options[0].value, "Row id (Recommended)",
            "T3 expects the label it sent"
        );
        assert_eq!(question.options[1].value, "offset");
    }

    #[test]
    fn a_thread_without_a_pending_request_has_no_questions() {
        let mut snapshot = detail_snapshot();
        snapshot["projection"]["runtimeRequests"][1]["status"] = json!("resolved");
        let detail = read_detail(&read(&snapshot));
        assert_eq!(detail.question_request_id, None);
        assert!(detail.questions.is_empty());
    }

    #[test]
    fn the_first_user_message_is_the_first_one_with_text() {
        assert_eq!(
            first_user_message(&read(&detail_snapshot())).as_deref(),
            Some("Pick up AB#60214: Order list loses its scroll position")
        );
        assert_eq!(first_user_message(&read(&json!({}))), None);
    }
}
