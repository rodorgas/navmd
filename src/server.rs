//! The HTTP face of navmd.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::extract::{FromRef, Request, State};
use axum::http::header::{
    ACCEPT, CACHE_CONTROL, CONTENT_SECURITY_POLICY, CONTENT_TYPE, HOST, VARY,
    X_CONTENT_TYPE_OPTIONS,
};
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{Html, IntoResponse, Redirect, Response};
use axum::routing::get;
use percent_encoding::percent_decode_str;
use tokio::net::TcpListener;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::wrappers::errors::BroadcastStreamRecvError;

use crate::html::{escape, href};
use crate::live::Changes;
use crate::markdown;
use crate::page::Page;
use crate::root::{Located, Root};

/// Only navmd's own scripts run, whatever a Document contains. Mermaid needs inline styles.
const PAGE_POLICY: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
     img-src * data:; media-src *; font-src 'self' data:; object-src 'none'; base-uri 'none'; \
     form-action 'none'; frame-ancestors 'none'";

/// An SVG opened on its own is a page of its own, so it gets no scripts at all.
const IMAGE_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

pub struct Options {
    /// The folder to serve.
    pub root: PathBuf,
    /// Also show Ignored files in the Explorer.
    pub show_all: bool,
}

pub struct Server {
    state: Shared,
}

#[derive(Clone)]
struct Shared {
    root: Arc<Root>,
    /// Missing if the Root cannot be watched. Pages then need reloading by hand.
    changes: Option<Arc<Changes>>,
}

impl FromRef<Shared> for Arc<Root> {
    fn from_ref(state: &Shared) -> Self {
        state.root.clone()
    }
}

impl Server {
    pub fn new(options: Options) -> io::Result<Self> {
        let root = Arc::new(Root::new(&options.root, options.show_all)?);
        let changes = Changes::watch(root.clone())
            .inspect_err(|error| eprintln!("Pages will not update by themselves: {error}"))
            .ok()
            .map(Arc::new);
        Ok(Self {
            state: Shared { root, changes },
        })
    }

    pub fn root(&self) -> &Path {
        self.state.root.path()
    }

    pub async fn run(self, listener: TcpListener) -> io::Result<()> {
        let app = Router::new()
            .route(
                "/_navmd/app.css",
                asset("text/css", include_bytes!("../assets/app.css")),
            )
            .route(
                "/_navmd/app.js",
                asset(JS, include_bytes!("../assets/app.js")),
            )
            .route(
                "/_navmd/boot.js",
                asset(JS, include_bytes!("../assets/boot.js")),
            )
            .route(
                "/_navmd/mermaid.js",
                asset(JS, include_bytes!("../assets/vendor/mermaid.min.js")),
            )
            .route("/_navmd/changes", get(changes))
            .fallback(get(serve_path))
            .layer(middleware::from_fn(guard))
            .with_state(self.state);
        axum::serve(listener, app).await
    }
}

const JS: &str = "text/javascript; charset=utf-8";

fn asset<S: Clone + Send + Sync + 'static>(
    kind: &'static str,
    bytes: &'static [u8],
) -> axum::routing::MethodRouter<S> {
    get(move || async move { ([(CONTENT_TYPE, kind)], bytes) })
}

/// Refuses requests made under another host name, so that a website cannot read
/// the Root by pointing its own domain at this machine (DNS rebinding).
async fn guard(request: Request, next: Next) -> Response {
    let host = request
        .headers()
        .get(HOST)
        .and_then(|host| host.to_str().ok())
        .unwrap_or_default();
    let name = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => host,
    };
    if !["127.0.0.1", "localhost"].contains(&name) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    // Files change under us, and ports are reused by other Roots.
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    response
}

/// Streams each change to an open page as a JSON list of URLs. A page that fell
/// behind gets a `missed-changes` event in place of those it missed.
async fn changes(State(state): State<Shared>) -> Response {
    let Some(changes) = state.changes else {
        // Tells the browser not to retry.
        return StatusCode::NO_CONTENT.into_response();
    };
    let events = BroadcastStream::new(changes.subscribe()).map(|change| match change {
        Ok(change) => Event::default().json_data(change),
        // Browsers drop events without data.
        Err(BroadcastStreamRecvError::Lagged(count)) => {
            Event::default().event("missed-changes").json_data(count)
        }
    });
    Sse::new(events)
        .keep_alive(KeepAlive::default())
        .into_response()
}

async fn serve_path(State(root): State<Arc<Root>>, uri: Uri, headers: HeaderMap) -> Response {
    // Browsers ask for HTML when navigating, but not when loading an <img>.
    let navigating = headers
        .get(ACCEPT)
        .and_then(|accept| accept.to_str().ok())
        .is_some_and(|accept| accept.contains("text/html"));
    let path = percent_decode_str(uri.path().trim_start_matches('/'))
        .decode_utf8_lossy()
        .into_owned();
    tokio::task::spawn_blocking(move || respond(&root, &path, navigating))
        .await
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn respond(root: &Root, path: &str, navigating: bool) -> Response {
    let name = path
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(path);
    match root.locate(path) {
        Located::Document(file) => {
            let source = match std::fs::read(file) {
                Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
                Err(error) => return unreadable(root, path, name, &error),
            };
            let rendered = markdown::render(&source);
            let title = match rendered.outline.first() {
                Some(heading) => &heading.text,
                None => name,
            };
            send(Page {
                root,
                status: StatusCode::OK,
                current: path,
                title,
                content: &rendered.html,
                outline: &rendered.outline,
            })
        }
        Located::Image(_) if navigating => {
            let content = format!(
                "<p class=\"image\"><img src=\"{}\" alt=\"{}\"></p>",
                href(path),
                escape(name)
            );
            send(Page {
                root,
                status: StatusCode::OK,
                current: path,
                title: name,
                content: &content,
                outline: &[],
            })
        }
        Located::Image(file) => match std::fs::read(&file) {
            Ok(bytes) => {
                let kind = mime_guess::from_path(&file).first_or_octet_stream();
                let headers = [
                    (CONTENT_TYPE, kind.essence_str()),
                    (CONTENT_SECURITY_POLICY, IMAGE_POLICY),
                    (VARY, "accept"),
                ];
                (headers, bytes).into_response()
            }
            Err(error) => unreadable(root, path, name, &error),
        },
        Located::Folder {
            readme: Some(readme),
        } => Redirect::temporary(&href(&readme)).into_response(),
        Located::Folder { readme: None } => {
            let title = if name.is_empty() { "Start" } else { name };
            let content = message(
                "Pick a document",
                "Choose a file in the explorer to read it here.",
            );
            send(Page {
                root,
                status: StatusCode::OK,
                current: path.trim_end_matches('/'),
                title,
                content: &content,
                outline: &[],
            })
        }
        Located::Other => {
            let text = format!(
                "{} is neither markdown nor an image, so navmd does not show it.",
                escape(name)
            );
            let content = message("Not something navmd shows", &text);
            send(Page {
                root,
                status: StatusCode::UNSUPPORTED_MEDIA_TYPE,
                current: path,
                title: name,
                content: &content,
                outline: &[],
            })
        }
        Located::Missing => {
            let content = message("Not found", &format!("There is no {} here.", escape(path)));
            send(Page {
                root,
                status: StatusCode::NOT_FOUND,
                current: path,
                title: "Not found",
                content: &content,
                outline: &[],
            })
        }
    }
}

fn unreadable(root: &Root, path: &str, name: &str, error: &io::Error) -> Response {
    let content = message("Could not read this file", &escape(&error.to_string()));
    send(Page {
        root,
        status: StatusCode::INTERNAL_SERVER_ERROR,
        current: path,
        title: name,
        content: &content,
        outline: &[],
    })
}

fn message(title: &str, text: &str) -> String {
    format!("<div class=\"message\"><h1>{title}</h1><p>{text}</p></div>")
}

fn send(page: Page) -> Response {
    let headers = [(CONTENT_SECURITY_POLICY, PAGE_POLICY), (VARY, "accept")];
    (page.status, headers, Html(page.to_html())).into_response()
}
