//! The HTML page around a Document or Image.

use std::collections::BTreeMap;
use std::path::Path;

use axum::http::StatusCode;
use unicode_segmentation::UnicodeSegmentation;

use crate::html::{escape, href};
use crate::markdown::Heading;
use crate::root::{Root, is_image};

pub struct Page<'a> {
    pub root: &'a Root,
    pub status: StatusCode,
    /// The open file or folder, relative to the Root.
    pub current: &'a str,
    pub title: &'a str,
    /// Already HTML.
    pub content: &'a str,
    pub outline: &'a [Heading],
}

impl Page<'_> {
    pub fn to_html(&self) -> String {
        format!(
            r#"<!doctype html>
<html lang="en" data-root="{root_path}" data-status="{status}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{title} · {root_name}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/_navmd/app.css">
<script src="/_navmd/boot.js"></script>
<script src="/_navmd/app.js" defer></script>
</head>
<body>
<header data-navmd="bar">
<button type="button" data-toggle="explorer" aria-label="Toggle explorer">☰</button>
<a href="/">{root_name}</a><span data-navmd="path">{current}</span>
<button type="button" data-toggle="outline" aria-label="Toggle outline">≡</button>
</header>
<aside data-navmd="explorer-panel">
<input type="search" data-navmd="filter" placeholder="Filter files" aria-label="Filter files" autocomplete="off" spellcheck="false">
<nav aria-label="Explorer" data-navmd="explorer">{explorer}</nav>
</aside>
<div data-resize="explorer" role="separator" aria-orientation="vertical" aria-label="Resize explorer" tabindex="0"></div>
<div data-navmd="reader">
<p data-navmd="notice" role="status" hidden></p>
<main data-navmd="content">{content}</main>
</div>
<div data-resize="outline" role="separator" aria-orientation="vertical" aria-label="Resize outline" tabindex="0"></div>
<aside data-navmd="outline-panel">
<nav aria-label="Outline" data-navmd="outline">{outline}</nav>
</aside>
</body>
</html>
"#,
            status = self.status.as_u16(),
            // Lets a page left open notice that its port now serves another Root.
            root_path = escape(&self.root.path().to_string_lossy()),
            title = escape(self.title),
            root_name = escape(&self.root.name()),
            current = escape(self.current),
            explorer = Folder::from_files(&self.root.visible_files()).to_html("", self.current),
            content = self.content,
            outline = outline(self.outline),
        )
    }
}

fn outline(headings: &[Heading]) -> String {
    if headings.is_empty() {
        return String::new();
    }
    let mut html = String::from("<ul>");
    for heading in headings {
        html += &format!(
            "<li class=\"level-{}\"><a href=\"#{}\">{}</a></li>",
            heading.level,
            escape(&heading.id),
            escape(&heading.text),
        );
    }
    html + "</ul>"
}

/// Names sorted ignoring case, with the exact name breaking ties.
type Name = (String, String);

#[derive(Default)]
struct Folder {
    folders: BTreeMap<Name, Folder>,
    files: BTreeMap<Name, String>,
}

impl Folder {
    fn from_files(files: &[String]) -> Self {
        let name = |name: &str| (name.to_lowercase(), name.to_owned());
        let mut root = Self::default();
        for path in files {
            let mut parts: Vec<_> = path.split('/').collect();
            let file = parts.pop().unwrap_or_default();
            let mut folder = &mut root;
            for part in parts {
                folder = folder.folders.entry(name(part)).or_default();
            }
            folder.files.insert(name(file), path.clone());
        }
        root
    }

    fn to_html(&self, path: &str, current: &str) -> String {
        let mut html = String::from("<ul>");
        for ((_, name), folder) in &self.folders {
            let path = format!("{path}{name}");
            let inside = format!("{path}/");
            let open = if format!("{current}/").starts_with(&inside) {
                " open"
            } else {
                ""
            };
            html += &format!(
                "<li><details data-folder=\"{}\"{open}><summary>{}</summary>{}</details></li>",
                escape(&path),
                escape(name),
                folder.to_html(&inside, current),
            );
        }
        for ((_, name), path) in &self.files {
            let current = if path == current {
                " aria-current=\"page\""
            } else {
                ""
            };
            let kind = if is_image(Path::new(name)) {
                "image"
            } else {
                "document"
            };
            html += &format!(
                "<li><a href=\"{}\"{current} data-kind=\"{kind}\" title=\"{name}\" aria-label=\"{name}\">{}</a></li>",
                href(path),
                file_name(name),
                name = escape(name),
            );
        }
        html + "</ul>"
    }
}

/// A file name in two parts, so that when space is short the first is cut and
/// the end, with the extension, stays readable.
fn file_name(name: &str) -> String {
    const KEPT: usize = 6;
    let stem = name.rfind('.').unwrap_or(name.len());
    // By grapheme, so an accent is never parted from its letter.
    let starts: Vec<_> = name[..stem]
        .grapheme_indices(true)
        .map(|(at, _)| at)
        .collect();
    // A short name has no middle worth cutting.
    let split = if starts.len() > 2 * KEPT {
        starts[starts.len() - KEPT]
    } else {
        stem
    };
    let (start, end) = name.split_at(split);
    format!("<span>{}</span><span>{}</span>", escape(start), escape(end))
}
