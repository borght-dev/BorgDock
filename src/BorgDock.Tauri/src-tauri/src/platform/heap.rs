//! Gives memory back to Linux once BorgDock is done with it.
//!
//! glibc keeps up to eight heaps ("arenas") per core and returns only the free
//! space at the end of each. BorgDock's polls parse megabytes of JSON on
//! whichever tokio worker picks them up, so a BorgDock with its windows closed
//! held 2.3 GB, 1.5 GB of it in 97 arenas (2026-12-22). Windows and macOS
//! return freed memory by themselves.

/// WebKit's own setting (`JSC_<option>`): the RAM from which it trades memory
/// for speed.
#[cfg(target_os = "linux")]
const AGGRESSIVE_HEAP_THRESHOLD_MB: &str = "JSC_aggressiveHeapThresholdInMB";

/// Call before the first thread starts: arenas that exist already stay, and
/// setting an environment variable is only safe while nothing else reads it.
pub fn limit_retained_memory() {
    // On a machine with 16 GB or more WebKit collects a page's garbage only
    // once its JavaScript heap is four times what is in use, on a smaller one
    // at twice. The hidden main window swung between 190 and 370 MB that way.
    // A terabyte counts every machine as a smaller one. The web processes
    // inherit the variable; WebKitGTK has no call for it.
    #[cfg(target_os = "linux")]
    if std::env::var_os(AGGRESSIVE_HEAP_THRESHOLD_MB).is_none() {
        std::env::set_var(AGGRESSIVE_HEAP_THRESHOLD_MB, "1048576");
    }
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe {
        libc::mallopt(libc::M_ARENA_MAX, 2);
        // Blocks this large are mapped on their own and unmapped when freed.
        // Left alone, glibc raises the limit to the largest block it has seen
        // freed, and a whole response body then stays in an arena.
        libc::mallopt(libc::M_MMAP_THRESHOLD, 256 * 1024);
    }
}

/// Returns the free pages inside the arenas, which glibc never does itself.
pub fn return_free_memory() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe {
        libc::malloc_trim(0);
    }
}
