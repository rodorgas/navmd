//! A running navmd over a throwaway Root, observed only through HTTP.
#![allow(dead_code)]

use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;

use tempfile::TempDir;

pub struct Site {
    _dir: TempDir,
    pub root: PathBuf,
    pub addr: SocketAddr,
}

pub struct Reply {
    pub status: u16,
    pub headers: reqwest::header::HeaderMap,
    pub body: String,
}

pub async fn site(files: &[(&str, &str)]) -> Site {
    start(files, false).await
}

pub async fn site_showing_all(files: &[(&str, &str)]) -> Site {
    start(files, true).await
}

async fn start(files: &[(&str, &str)], show_all: bool) -> Site {
    let dir = tempfile::tempdir().unwrap();
    // The Root sits one level down so tests can place files outside it.
    let root = dir.path().join("root");
    fs::create_dir(&root).unwrap();
    for (path, contents) in files {
        write(&root, path, contents);
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let options = navmd::Options {
        root: root.clone(),
        show_all,
    };
    let server = navmd::Server::new(options).unwrap();
    tokio::spawn(server.run(listener));
    Site {
        _dir: dir,
        root,
        addr,
    }
}

fn write(root: &std::path::Path, path: &str, contents: &str) {
    let path = root.join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, contents).unwrap();
}

impl Site {
    pub fn write(&self, path: &str, contents: &str) {
        write(&self.root, path, contents);
    }

    pub fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }

    /// Navigates like a browser's address bar or a clicked link.
    pub async fn get(&self, path: &str) -> Reply {
        self.request(path, "text/html,application/xhtml+xml,*/*;q=0.8")
            .await
    }

    /// Loads a subresource like an `<img>` does.
    pub async fn get_embedded(&self, path: &str) -> Reply {
        self.request(path, "image/avif,image/webp,*/*;q=0.8").await
    }

    async fn request(&self, path: &str, accept: &str) -> Reply {
        let response = reqwest::Client::new()
            .get(self.url(path))
            .header("accept", accept)
            .send()
            .await
            .unwrap();
        Reply {
            status: response.status().as_u16(),
            headers: response.headers().clone(),
            body: String::from_utf8_lossy(&response.bytes().await.unwrap()).into_owned(),
        }
    }

    /// Sends a request target byte for byte, without the client normalising `..`.
    pub async fn get_verbatim(&self, target: &str, host: &str) -> String {
        let addr = self.addr;
        let request = format!(
            "GET {target} HTTP/1.1\r\nHost: {host}\r\nAccept: text/html\r\nConnection: close\r\n\r\n"
        );
        tokio::task::spawn_blocking(move || {
            let mut stream = TcpStream::connect(addr).unwrap();
            stream.write_all(request.as_bytes()).unwrap();
            let mut reply = Vec::new();
            stream.read_to_end(&mut reply).unwrap();
            String::from_utf8_lossy(&reply).into_owned()
        })
        .await
        .unwrap()
    }
}

impl Reply {
    /// The rendered Document or Image, without the sidebars.
    pub fn content(&self) -> &str {
        between(&self.body, "data-navmd=\"content\">", "</main>")
    }

    pub fn explorer(&self) -> &str {
        between(&self.body, "data-navmd=\"explorer\">", "</nav>")
    }

    pub fn outline(&self) -> &str {
        between(&self.body, "data-navmd=\"outline\">", "</nav>")
    }

    pub fn title(&self) -> &str {
        between(&self.body, "<title>", "</title>")
    }
}

fn between<'a>(text: &'a str, start: &str, end: &str) -> &'a str {
    let from = text
        .find(start)
        .unwrap_or_else(|| panic!("no {start} in:\n{text}"))
        + start.len();
    let rest = &text[from..];
    &rest[..rest.find(end).unwrap_or_else(|| panic!("no {end}"))]
}
