//! T3 Code integration over its orchestration protocol 2.
//!
//! - `hosts`: which T3 server a command talks to, and BorgDock's token for it.
//! - `tokens`: those tokens in memory, and when the credential store is read again.
//! - `client`: the transport (HTTP for read models, WebSocket RPC for commands).
//! - `shell`: what a host reports, reduced to what BorgDock shows.
//! - `desktop`: the T3 Code app on this machine (find it, bring it forward).
//! - `commands`: the Tauri commands built on the parts above.

pub mod client;
pub mod commands;
pub mod desktop;
pub mod hosts;
mod references;
pub mod shell;
mod tokens;
