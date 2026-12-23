//! Telling open pages that something in the Root changed.

mod support;

use std::fs;
use std::time::Duration;

use support::{Site, site};
use tokio::time::timeout;

struct Changes {
    response: reqwest::Response,
    buffer: String,
}

impl Changes {
    async fn of(site: &Site) -> Self {
        let response = reqwest::get(site.url("/_navmd/changes")).await.unwrap();
        assert_eq!(response.headers()["content-type"], "text/event-stream");
        // Let the notifications for creating the fixture files pass.
        let mut changes = Self {
            response,
            buffer: String::new(),
        };
        while changes
            .next_within(Duration::from_millis(700))
            .await
            .is_some()
        {}
        changes
    }

    async fn next_within(&mut self, limit: Duration) -> Option<Vec<String>> {
        timeout(limit, async {
            loop {
                if let Some((event, rest)) = self.buffer.split_once("\n\n") {
                    let data = event.strip_prefix("data: ").map(str::to_owned);
                    self.buffer = rest.to_owned();
                    if let Some(data) = data {
                        return serde_json::from_str(&data).unwrap();
                    }
                    continue;
                }
                let chunk = self.response.chunk().await.unwrap().expect("stream ended");
                self.buffer += std::str::from_utf8(&chunk).unwrap();
            }
        })
        .await
        .ok()
    }

    /// The next event as sent, whatever its kind.
    async fn next_event(&mut self) -> String {
        timeout(Duration::from_secs(5), async {
            loop {
                if let Some((event, rest)) = self.buffer.split_once("\n\n") {
                    let event = event.to_owned();
                    self.buffer = rest.to_owned();
                    return event;
                }
                let chunk = self.response.chunk().await.unwrap().expect("stream ended");
                self.buffer += std::str::from_utf8(&chunk).unwrap();
            }
        })
        .await
        .expect("an event")
    }

    async fn next(&mut self) -> Vec<String> {
        self.next_within(Duration::from_secs(5))
            .await
            .expect("a change to be announced")
    }

    async fn assert_quiet(&mut self) {
        let change = self.next_within(Duration::from_millis(800)).await;
        assert!(change.is_none(), "unexpected change: {change:?}");
    }
}

#[tokio::test]
async fn editing_a_document_or_image_announces_its_url() {
    let site = site(&[("my notes/a.md", "one"), ("pic.svg", "<svg/>")]).await;
    let mut changes = Changes::of(&site).await;
    site.write("my notes/a.md", "two");
    assert!(
        changes
            .next()
            .await
            .contains(&"/my%20notes/a.md".to_owned())
    );
    site.write("pic.svg", "<svg />");
    assert!(changes.next().await.contains(&"/pic.svg".to_owned()));
}

#[tokio::test]
async fn an_ignored_document_is_announced_too() {
    let site = site(&[("a.md", ""), (".scratch/spec.md", "one")]).await;
    let mut changes = Changes::of(&site).await;
    site.write(".scratch/spec.md", "two");
    assert!(
        changes
            .next()
            .await
            .contains(&"/.scratch/spec.md".to_owned())
    );
}

#[tokio::test]
async fn creating_renaming_and_removing_files_and_folders_is_announced() {
    let site = site(&[("a.md", ""), ("docs/b.md", "")]).await;
    let mut changes = Changes::of(&site).await;
    let at = |path: &str| site.root.join(path);

    site.write("new.md", "");
    changes.next().await;
    assert!(site.get("/a.md").await.explorer().contains("/new.md"));

    fs::rename(at("new.md"), at("renamed.md")).unwrap();
    changes.next().await;
    assert!(site.get("/a.md").await.explorer().contains("/renamed.md"));

    fs::rename(at("docs"), at("papers")).unwrap();
    changes.next().await;
    assert!(site.get("/a.md").await.explorer().contains("/papers/b.md"));

    fs::remove_dir_all(at("papers")).unwrap();
    changes.next().await;
    assert!(!site.get("/a.md").await.explorer().contains("papers"));
}

#[tokio::test]
async fn changing_what_is_ignored_is_announced() {
    let site = site(&[("a.md", ""), ("b.md", "")]).await;
    let mut changes = Changes::of(&site).await;
    site.write(".gitignore", "b.md\n");
    changes.next().await;
    assert!(!site.get("/a.md").await.explorer().contains("/b.md"));
}

#[tokio::test]
async fn changes_to_other_files_stay_quiet() {
    let site = site(&[("a.md", ""), ("main.rs", "")]).await;
    let mut changes = Changes::of(&site).await;
    site.write("main.rs", "fn main() {}");
    site.write("target/debug/build.log", "noise");
    changes.assert_quiet().await;
}

#[tokio::test]
async fn a_burst_of_writes_is_announced_together() {
    let site = site(&[("a.md", "")]).await;
    let mut changes = Changes::of(&site).await;
    for i in 0..50 {
        site.write(&format!("many/{i}.md"), "x");
    }
    let mut announcements = 0;
    while changes.next_within(Duration::from_secs(1)).await.is_some() {
        announcements += 1;
    }
    assert!((1..=5).contains(&announcements), "{announcements}");
}

#[tokio::test]
async fn every_open_page_hears_about_a_change() {
    let site = site(&[("a.md", "")]).await;
    let mut first = Changes::of(&site).await;
    let mut second = Changes::of(&site).await;
    site.write("a.md", "new");
    first.next().await;
    second.next().await;
}

#[tokio::test]
async fn a_page_that_falls_behind_hears_that_it_missed_changes() {
    let site = site(&[("a.md", "")]).await;
    let mut changes = Changes::of(&site).await;
    // The server shares this thread, so while it is blocked nothing is sent. Changes
    // pile up, each far enough from the last to be announced by itself.
    for i in 0..25 {
        site.write("a.md", &i.to_string());
        std::thread::sleep(Duration::from_millis(150));
    }
    let event = changes.next_event().await;
    assert!(event.starts_with("event: missed-changes\n"), "{event}");
    // Those still held follow as usual.
    assert!(changes.next().await.contains(&"/a.md".to_owned()));
}
