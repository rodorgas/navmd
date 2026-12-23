//! The Root: the only folder a run can see.

use std::ffi::OsStr;
use std::io;
use std::path::{Component, Path, PathBuf};

use ignore::WalkBuilder;

pub struct Root {
    path: PathBuf,
    show_all: bool,
}

/// What a path relative to the Root points at.
pub enum Located {
    Document(PathBuf),
    Image(PathBuf),
    /// A folder, with the relative path of its README if it has one.
    Folder {
        readme: Option<String>,
    },
    /// A file navmd does not show.
    Other,
    /// Nothing, or something outside the Root.
    Missing,
}

impl Root {
    pub fn new(path: &Path, show_all: bool) -> io::Result<Self> {
        let path = path.canonicalize()?;
        if !path.is_dir() {
            return Err(io::Error::new(io::ErrorKind::NotADirectory, "not a folder"));
        }
        Ok(Self { path, show_all })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn name(&self) -> String {
        let name = self.path.file_name().unwrap_or(self.path.as_os_str());
        name.to_string_lossy().into_owned()
    }

    pub fn locate(&self, relative: &str) -> Located {
        let is_plain = Path::new(relative)
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
        if !is_plain {
            return Located::Missing;
        }
        let path = self.path.join(relative);
        // Resolving first means a symlink cannot lead out of the Root.
        match path.canonicalize() {
            Ok(real) if !real.starts_with(&self.path) => Located::Missing,
            Ok(real) if real.is_dir() => Located::Folder {
                readme: self.readme_in(&path).map(|name| {
                    let folder = relative.trim_end_matches('/');
                    if folder.is_empty() {
                        name
                    } else {
                        format!("{folder}/{name}")
                    }
                }),
            },
            Ok(real) if !real.is_file() => Located::Missing,
            Ok(_) if is_document(&path) => Located::Document(path),
            Ok(_) if is_image(&path) => Located::Image(path),
            Ok(_) => Located::Other,
            Err(_) => Located::Missing,
        }
    }

    /// Relative paths of the Documents and Images the Explorer shows.
    pub fn visible_files(&self) -> Vec<String> {
        let root = self.path.clone();
        let in_repository = root.ancestors().any(|folder| folder.join(".git").exists());
        let mut files: Vec<_> = WalkBuilder::new(&self.path)
            .standard_filters(!self.show_all)
            .ignore(false)
            // Outside a repository a .gitignore still counts, but not those above
            // the Root: one in the home folder may well ignore everything.
            .require_git(in_repository)
            .parents(in_repository && !self.show_all)
            .follow_links(true)
            .filter_entry(move |entry| !entry.path_is_symlink() || is_inside(&root, entry.path()))
            .build()
            .flatten()
            .filter(|entry| entry.file_type().is_some_and(|kind| kind.is_file()))
            .filter(|entry| is_shown(entry.path()))
            .filter_map(|entry| self.relative(entry.path()))
            .collect();
        files.sort();
        files
    }

    fn readme_in(&self, folder: &Path) -> Option<String> {
        folder
            .read_dir()
            .ok()?
            .flatten()
            .filter(|entry| entry.path().is_file() && is_inside(&self.path, &entry.path()))
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.eq_ignore_ascii_case("readme.md"))
            // README.md sorts before readme.md.
            .min()
    }

    /// The path of something in the Root as the Explorer and URLs write it.
    pub fn relative(&self, path: &Path) -> Option<String> {
        let relative = path.strip_prefix(&self.path).ok()?;
        Some(relative.to_str()?.replace(std::path::MAIN_SEPARATOR, "/"))
    }
}

/// Whether a path still lies in the Root once symlinks are followed.
fn is_inside(root: &Path, path: &Path) -> bool {
    path.canonicalize().is_ok_and(|real| real.starts_with(root))
}

/// Whether navmd shows this kind of file.
pub fn is_shown(path: &Path) -> bool {
    is_document(path) || is_image(path)
}

fn is_document(path: &Path) -> bool {
    has_extension(path, &["md", "markdown", "mdown", "mkd"])
}

pub fn is_image(path: &Path) -> bool {
    has_extension(
        path,
        &[
            "png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "bmp", "ico", "apng",
        ],
    )
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|found| {
            extensions
                .iter()
                .any(|known| found.eq_ignore_ascii_case(known))
        })
}
