//! BorgDock's T3 tokens, kept in memory once the OS credential store gave them.
//!
//! The pollers ask for a token every few seconds. Reading the store each time
//! raises an unlock prompt per poll while the keyring is locked, so after a
//! failed read every host waits: until the keyring is unlocked, or until a
//! pause that doubles with each failure is over.

use crate::keychain::ReadError;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const FIRST_PAUSE: Duration = Duration::from_secs(60);
const LONGEST_PAUSE: Duration = Duration::from_secs(30 * 60);

/// What the tokens need from this machine.
pub trait Machine {
    fn read(&self, service: &str) -> Result<Option<String>, ReadError>;
    fn write(&self, service: &str, token: &str) -> Result<(), String>;
    fn delete(&self, service: &str) -> Result<(), String>;
    /// Whether the keyring is locked, asked without a prompt. `None` where the
    /// platform can't tell.
    fn keyring_locked(&self) -> Option<bool>;
    fn now(&self) -> Instant;
}

pub struct ThisMachine;

impl Machine for ThisMachine {
    fn read(&self, service: &str) -> Result<Option<String>, ReadError> {
        crate::keychain::read_credential_blocking(service)
    }

    fn write(&self, service: &str, token: &str) -> Result<(), String> {
        crate::keychain::set_credential_blocking(service, token)
    }

    fn delete(&self, service: &str) -> Result<(), String> {
        crate::keychain::delete_credential_blocking(service)
    }

    fn keyring_locked(&self) -> Option<bool> {
        crate::keychain::is_locked()
    }

    fn now(&self) -> Instant {
        Instant::now()
    }
}

/// Holds off reads after one failed.
struct Pause {
    length: Duration,
    until: Instant,
    /// The keyring was seen locked, so seeing it unlocked ends the pause.
    ends_on_unlock: bool,
    error: ReadError,
}

pub struct Tokens<M> {
    machine: M,
    held: Mutex<HashMap<String, String>>,
    /// Locked for the length of every call to the credential store: hosts that
    /// ask while an unlock prompt is open wait for its answer instead of
    /// raising their own.
    store_access: Mutex<Option<Pause>>,
}

pub static TOKENS: LazyLock<Tokens<ThisMachine>> = LazyLock::new(|| Tokens::new(ThisMachine));

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|p| p.into_inner())
}

impl<M: Machine> Tokens<M> {
    pub fn new(machine: M) -> Self {
        Self {
            machine,
            held: Mutex::default(),
            store_access: Mutex::default(),
        }
    }

    fn held(&self, service: &str) -> Option<String> {
        lock(&self.held).get(service).cloned()
    }

    /// The token stored under `service`, or `None` when there is none.
    pub fn get(&self, service: &str) -> Result<Option<String>, ReadError> {
        if let Some(token) = self.held(service) {
            return Ok(Some(token));
        }
        let mut pause = lock(&self.store_access);
        // Another caller may have read it while this one waited.
        if let Some(token) = self.held(service) {
            return Ok(Some(token));
        }
        if let Some(pause) = pause.as_ref().filter(|pause| !self.is_over(pause)) {
            return Err(pause.error.clone());
        }
        match self.machine.read(service) {
            Ok(Some(token)) => {
                *pause = None;
                lock(&self.held).insert(service.to_string(), token.clone());
                Ok(Some(token))
            }
            // A locked keyring also answers "no entry", so this ends no pause.
            Ok(None) => Ok(None),
            Err(error) => {
                *pause = Some(self.pause_after(pause.as_ref(), error.clone()));
                Err(error)
            }
        }
    }

    pub fn store(&self, service: &str, token: String) -> Result<(), String> {
        let mut pause = lock(&self.store_access);
        self.machine.write(service, &token)?;
        *pause = None;
        lock(&self.held).insert(service.to_string(), token);
        Ok(())
    }

    /// Drops the token from memory even when the credential store refuses.
    pub fn forget(&self, service: &str) -> Result<(), String> {
        let _access = lock(&self.store_access);
        lock(&self.held).remove(service);
        self.machine.delete(service)
    }

    fn is_over(&self, pause: &Pause) -> bool {
        self.machine.now() >= pause.until
            || (pause.ends_on_unlock && self.machine.keyring_locked() == Some(false))
    }

    fn pause_after(&self, previous: Option<&Pause>, error: ReadError) -> Pause {
        let length = previous.map_or(FIRST_PAUSE, |pause| (pause.length * 2).min(LONGEST_PAUSE));
        let ends_on_unlock =
            error == ReadError::NoAccess && self.machine.keyring_locked() == Some(true);
        log::warn!(
            "T3 tokens: next read of the credential store in {} s{}",
            length.as_secs(),
            if ends_on_unlock {
                ", or once the keyring is unlocked"
            } else {
                ""
            }
        );
        Pause {
            length,
            until: self.machine.now() + length,
            ends_on_unlock,
            error,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    const LOCAL: &str = "borgdock:t3";
    const REMOTE: &str = "borgdock:t3:mac-mini";

    struct FakeMachine {
        entries: RefCell<HashMap<String, String>>,
        reads: Cell<usize>,
        refuses: RefCell<Option<ReadError>>,
        locked: Cell<Option<bool>>,
        now: Cell<Instant>,
    }

    impl Machine for FakeMachine {
        fn read(&self, service: &str) -> Result<Option<String>, ReadError> {
            self.reads.set(self.reads.get() + 1);
            match self.entries.borrow().get(service) {
                None => Ok(None),
                Some(token) => match self.refuses.borrow().clone() {
                    Some(error) => Err(error),
                    None => Ok(Some(token.clone())),
                },
            }
        }

        fn write(&self, service: &str, token: &str) -> Result<(), String> {
            self.refusal()?;
            self.entries
                .borrow_mut()
                .insert(service.into(), token.into());
            Ok(())
        }

        fn delete(&self, service: &str) -> Result<(), String> {
            self.refusal()?;
            self.entries.borrow_mut().remove(service);
            Ok(())
        }

        fn keyring_locked(&self) -> Option<bool> {
            self.locked.get()
        }

        fn now(&self) -> Instant {
            self.now.get()
        }
    }

    impl FakeMachine {
        fn refusal(&self) -> Result<(), String> {
            match self.refuses.borrow().as_ref() {
                Some(error) => Err(error.to_string()),
                None => Ok(()),
            }
        }

        fn lock(&self) {
            self.refuses.replace(Some(ReadError::NoAccess));
            self.locked.set(Some(true));
        }

        fn unlock(&self) {
            self.refuses.replace(None);
            self.locked.set(Some(false));
        }
    }

    fn paired() -> Tokens<FakeMachine> {
        let entries = [(LOCAL, "local-token"), (REMOTE, "remote-token")];
        Tokens::new(FakeMachine {
            entries: RefCell::new(
                entries
                    .map(|(service, token)| (service.to_string(), token.to_string()))
                    .into(),
            ),
            reads: Cell::new(0),
            refuses: RefCell::new(None),
            locked: Cell::new(Some(false)),
            now: Cell::new(Instant::now()),
        })
    }

    fn token(value: &str) -> Result<Option<String>, ReadError> {
        Ok(Some(value.to_string()))
    }

    /// Polls every ten seconds for `length`; returns how many reads that took.
    fn poll_for(tokens: &Tokens<FakeMachine>, length: Duration) -> usize {
        const POLL: Duration = Duration::from_secs(10);
        let before = tokens.machine.reads.get();
        let end = tokens.machine.now() + length;
        while tokens.machine.now() < end {
            let _ = tokens.get(LOCAL);
            let _ = tokens.get(REMOTE);
            tokens.machine.now.set(tokens.machine.now() + POLL);
        }
        tokens.machine.reads.get() - before
    }

    #[test]
    fn a_token_is_read_from_the_credential_store_once() {
        let tokens = paired();
        assert_eq!(tokens.get(LOCAL), token("local-token"));
        assert_eq!(tokens.get(REMOTE), token("remote-token"));
        assert_eq!(poll_for(&tokens, Duration::from_secs(3600)), 0);
    }

    #[test]
    fn a_held_token_survives_a_keyring_that_locks_later() {
        let tokens = paired();
        tokens.get(LOCAL).unwrap();
        tokens.machine.lock();
        assert_eq!(tokens.get(LOCAL), token("local-token"));
        assert_eq!(tokens.machine.reads.get(), 1);
    }

    #[test]
    fn a_stored_token_replaces_the_held_one_without_a_read() {
        let tokens = paired();
        tokens.get(LOCAL).unwrap();
        tokens.store(LOCAL, "new-token".into()).unwrap();
        assert_eq!(tokens.get(LOCAL), token("new-token"));
        assert_eq!(tokens.machine.reads.get(), 1);
        assert_eq!(tokens.machine.entries.borrow()[LOCAL], "new-token");
    }

    #[test]
    fn a_token_the_store_refused_is_not_held() {
        let tokens = paired();
        tokens.get(LOCAL).unwrap();
        tokens.machine.lock();
        assert!(tokens.store(LOCAL, "new-token".into()).is_err());
        assert_eq!(tokens.get(LOCAL), token("local-token"));
    }

    #[test]
    fn a_forgotten_token_is_gone_at_once() {
        let tokens = paired();
        tokens.get(LOCAL).unwrap();
        tokens.get(REMOTE).unwrap();
        tokens.forget(LOCAL).unwrap();
        assert_eq!(tokens.get(LOCAL), Ok(None));
        assert_eq!(tokens.get(REMOTE), token("remote-token"));
    }

    #[test]
    fn forgetting_drops_the_held_token_even_when_the_store_refuses() {
        let tokens = paired();
        tokens.get(LOCAL).unwrap();
        tokens.machine.lock();
        assert!(tokens.forget(LOCAL).is_err());
        assert_eq!(tokens.get(LOCAL), Err(ReadError::NoAccess));
    }

    #[test]
    fn a_locked_keyring_is_asked_once_for_all_hosts_then_ever_less_often() {
        let tokens = paired();
        tokens.machine.lock();
        assert_eq!(poll_for(&tokens, Duration::from_secs(60)), 1);
        // Pauses of 1, 2, 4, 8, 16 and then 30 minutes.
        assert_eq!(poll_for(&tokens, Duration::from_secs(60 * 60)), 5);
        assert_eq!(poll_for(&tokens, Duration::from_secs(60 * 60)), 2);
    }

    #[test]
    fn the_first_poll_after_an_unlock_reads_the_token() {
        let tokens = paired();
        tokens.machine.lock();
        poll_for(&tokens, Duration::from_secs(600));
        tokens.machine.unlock();
        assert_eq!(tokens.get(LOCAL), token("local-token"));
        assert_eq!(tokens.get(REMOTE), token("remote-token"));
    }

    #[test]
    fn a_new_lock_after_a_recovery_starts_with_the_short_pause() {
        let tokens = paired();
        tokens.machine.lock();
        poll_for(&tokens, Duration::from_secs(3600));
        tokens.machine.unlock();
        tokens.get(LOCAL).unwrap();
        tokens.machine.lock();
        assert_eq!(poll_for(&tokens, Duration::from_secs(70)), 2);
    }

    #[test]
    fn an_unpaired_host_does_not_reset_the_pause() {
        let tokens = paired();
        tokens.machine.lock();
        let before = tokens.machine.reads.get();
        for _ in 0..360 {
            let _ = tokens.get("borgdock:t3:unpaired");
            let _ = tokens.get(LOCAL);
            tokens
                .machine
                .now
                .set(tokens.machine.now() + Duration::from_secs(10));
        }
        assert!(tokens.machine.reads.get() - before <= 12);
    }

    #[test]
    fn a_failure_with_an_unlocked_keyring_waits_for_the_pause() {
        let tokens = paired();
        let error = ReadError::Other("the message bus is gone".into());
        tokens.machine.refuses.replace(Some(error.clone()));
        assert_eq!(poll_for(&tokens, Duration::from_secs(60)), 1);
        tokens.machine.refuses.replace(None);
        assert_eq!(tokens.get(LOCAL), token("local-token"));
    }

    #[test]
    fn storing_a_token_ends_the_pause() {
        let tokens = paired();
        tokens.machine.lock();
        assert!(tokens.get(LOCAL).is_err());
        // The user answered the prompt that pairing raised.
        tokens.machine.refuses.replace(None);
        tokens.store(LOCAL, "new-token".into()).unwrap();
        assert_eq!(tokens.get(REMOTE), token("remote-token"));
    }
}
