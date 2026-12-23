//! Watches the Root and announces what changed.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::sync::broadcast;

use crate::html::href;
use crate::root::{Root, is_shown};

/// A burst of writes counts as one change once it pauses this long...
const PAUSE: Duration = Duration::from_millis(80);
/// ...or has gone on for this long.
const LONGEST_BURST: Duration = Duration::from_millis(500);

/// URLs of the Documents and Images that changed. Empty if only the Explorer did.
pub type Change = Vec<String>;

pub struct Changes {
    sender: broadcast::Sender<Change>,
    // Watching stops when this is dropped.
    _watcher: RecommendedWatcher,
}

impl Changes {
    pub fn watch(root: Arc<Root>) -> notify::Result<Self> {
        let (events, incoming) = mpsc::channel();
        let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
            if let Ok(event) = event
                && !matches!(event.kind, EventKind::Access(_))
            {
                let _ = events.send(event.paths);
            }
        })?;
        watcher.watch(root.path(), RecursiveMode::Recursive)?;

        let (sender, _) = broadcast::channel(16);
        let announcer = sender.clone();
        thread::spawn(move || announce(&root, &incoming, &announcer));
        Ok(Self {
            sender,
            _watcher: watcher,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Change> {
        self.sender.subscribe()
    }
}

fn announce(root: &Root, incoming: &Receiver<Vec<PathBuf>>, sender: &broadcast::Sender<Change>) {
    let mut known_files = root.visible_files();
    while let Some(paths) = next_burst(incoming) {
        let (shown, others): (Vec<_>, Vec<_>) = paths.into_iter().partition(|path| is_shown(path));
        let change: Change = shown
            .iter()
            .filter_map(|path| root.relative(path))
            .map(|path| href(&path))
            .collect();

        // A folder or .gitignore can change the Explorer without naming a file in it.
        let mut explorer_changed = false;
        if !others.is_empty() || !change.is_empty() {
            let files = root.visible_files();
            explorer_changed = files != known_files;
            known_files = files;
        }
        if !change.is_empty() || explorer_changed {
            // Fails only when no page is open.
            let _ = sender.send(change);
        }
    }
}

/// Waits for changes and gathers those that come close together.
fn next_burst(incoming: &Receiver<Vec<PathBuf>>) -> Option<BTreeSet<PathBuf>> {
    let mut paths: BTreeSet<_> = incoming.recv().ok()?.into_iter().collect();
    let start = Instant::now();
    while start.elapsed() < LONGEST_BURST {
        match incoming.recv_timeout(PAUSE) {
            Ok(more) => paths.extend(more),
            Err(_) => break,
        }
    }
    Some(paths)
}
