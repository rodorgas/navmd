//! The navmd command itself, run as a real process.
#![cfg(unix)]

use std::io::{BufRead, BufReader, Read};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Mutex, MutexGuard};

use tempfile::TempDir;

/// Port choices are global to the machine, so these tests take turns.
static PORTS: Mutex<()> = Mutex::new(());

fn take_turn() -> MutexGuard<'static, ()> {
    PORTS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

struct Running {
    child: Child,
    port: u16,
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn navmd(folder: &Path, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_navmd"));
    command.current_dir(folder).arg("--no-open").args(args);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    command
}

fn start(folder: &Path, args: &[&str]) -> Running {
    let mut child = navmd(folder, args).spawn().unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let port = loop {
        let line = lines.next().expect("navmd to print its URL").unwrap();
        if let Some((_, rest)) = line.split_once("http://127.0.0.1:") {
            break rest.split('/').next().unwrap().parse().unwrap();
        }
    };
    Running { child, port }
}

fn run_to_end(folder: &Path, args: &[&str]) -> Output {
    navmd(folder, args).output().unwrap()
}

fn get(port: u16, path: &str) -> String {
    use std::io::Write;
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAccept: text/html\r\nConnection: close\r\n\r\n"
    )
    .unwrap();
    let mut reply = String::new();
    stream.read_to_string(&mut reply).unwrap();
    reply
}

fn folder(files: &[(&str, &str)]) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, contents) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }
    dir
}

#[test]
fn it_serves_the_current_folder_by_default() {
    let _turn = take_turn();
    let dir = folder(&[("a.md", "from here")]);
    let run = start(dir.path(), &[]);
    assert!(get(run.port, "/a.md").contains("from here"));
}

#[test]
fn it_serves_the_folder_it_is_given() {
    let _turn = take_turn();
    let dir = folder(&[("notes/a.md", "from notes")]);
    let run = start(dir.path(), &["notes"]);
    assert!(get(run.port, "/a.md").contains("from notes"));
}

#[test]
fn each_run_takes_the_next_free_port_from_5000_up() {
    let _turn = take_turn();
    let dir = folder(&[]);
    let first = start(dir.path(), &[]);
    let second = start(dir.path(), &[]);
    let third = start(dir.path(), &[]);
    assert!(first.port >= 5000, "{}", first.port);
    assert!(first.port < second.port && second.port < third.port);
    // Nothing free was skipped on the way.
    assert!(third.port < 5100, "{}", third.port);

    let freed = first.port;
    drop(first);
    assert_eq!(start(dir.path(), &[]).port, freed);
}

#[test]
fn a_port_taken_on_every_interface_is_skipped() {
    let _turn = take_turn();
    let dir = folder(&[]);
    let next = start(dir.path(), &[]).port;
    let _dev_server = TcpListener::bind(("0.0.0.0", next)).unwrap();
    assert!(start(dir.path(), &[]).port > next);
}

#[test]
fn a_chosen_port_is_used() {
    let _turn = take_turn();
    let dir = folder(&[]);
    let free = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    assert_eq!(start(dir.path(), &["--port", &free.to_string()]).port, free);
}

#[test]
fn a_chosen_port_that_is_busy_is_an_error() {
    let _turn = take_turn();
    let dir = folder(&[]);
    let busy = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = busy.local_addr().unwrap().port().to_string();
    let output = run_to_end(dir.path(), &["--port", &port]);
    assert!(!output.status.success());
    let message = String::from_utf8(output.stderr).unwrap();
    assert!(
        message.contains(&port) && message.contains("in use"),
        "{message}"
    );
}

#[test]
fn a_root_that_is_not_a_folder_is_an_error() {
    let dir = folder(&[("a.md", "")]);
    for path in ["missing", "a.md"] {
        let output = run_to_end(dir.path(), &[path]);
        assert!(!output.status.success());
        let message = String::from_utf8(output.stderr).unwrap();
        assert!(message.contains(path), "{message}");
    }
}

#[test]
fn all_shows_ignored_files() {
    let _turn = take_turn();
    let dir = folder(&[(".hidden/a.md", ""), ("b.md", "")]);
    let plain = start(dir.path(), &[]);
    assert!(!get(plain.port, "/b.md").contains("/.hidden/a.md"));
    let all = start(dir.path(), &["--all"]);
    assert!(get(all.port, "/b.md").contains("/.hidden/a.md"));
}

#[test]
fn ctrl_c_stops_it_even_with_a_page_open() {
    let _turn = take_turn();
    let dir = folder(&[("a.md", "")]);
    let mut run = start(dir.path(), &[]);
    let mut page = TcpStream::connect(("127.0.0.1", run.port)).unwrap();
    std::io::Write::write_all(
        &mut page,
        format!(
            "GET /_navmd/changes HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n\r\n",
            run.port
        )
        .as_bytes(),
    )
    .unwrap();
    page.read_exact(&mut [0; 16]).unwrap();

    let killed = Command::new("kill")
        .args(["-INT", &run.child.id().to_string()])
        .status()
        .unwrap();
    assert!(killed.success());
    for _ in 0..40 {
        if run.child.try_wait().unwrap().is_some() {
            assert!(TcpStream::connect(("127.0.0.1", run.port)).is_err());
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    panic!("navmd kept running after Ctrl+C");
}

#[test]
fn it_only_listens_on_this_computer() {
    let _turn = take_turn();
    let dir = folder(&[]);
    let run = start(dir.path(), &[]);
    let elsewhere = std::net::UdpSocket::bind("0.0.0.0:0").unwrap();
    if elsewhere.connect("192.0.2.1:9").is_ok() {
        let own_ip = elsewhere.local_addr().unwrap().ip();
        if !own_ip.is_loopback() {
            // A firewall may swallow the attempt, so do not wait for an answer.
            let addr = std::net::SocketAddr::new(own_ip, run.port);
            let limit = std::time::Duration::from_millis(500);
            assert!(TcpStream::connect_timeout(&addr, limit).is_err());
        }
    }
}
