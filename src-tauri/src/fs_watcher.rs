use notify_debouncer_mini::{notify::RecommendedWatcher, Debouncer};
use std::sync::Mutex;

// Wraps the active debouncer as managed State.
// Dropping the inner Option stops the OS-level watch handle immediately.
// (Optionで包むことでNoneにするだけでwatchを停止できる)
pub struct WatcherState(pub Mutex<Option<Debouncer<RecommendedWatcher>>>);

impl WatcherState {
    pub fn new() -> Self {
        Self(Mutex::new(None))
    }
}
