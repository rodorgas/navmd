//! Choosing where to listen.

use std::io;
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream};
use std::time::Duration;

const FIRST: u16 = 5000;

/// Ports browsers refuse to open.
const BLOCKED_BY_BROWSERS: &[u16] = &[
    5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
];

/// Listens on the chosen port, or on the first free one from 5000 up.
pub fn listen(chosen: Option<u16>) -> io::Result<TcpListener> {
    if let Some(port) = chosen {
        return listen_on(port);
    }
    (FIRST..=u16::MAX)
        .filter(|port| !BLOCKED_BY_BROWSERS.contains(port))
        .find_map(|port| listen_on(port).ok())
        .ok_or_else(|| io::Error::new(io::ErrorKind::AddrInUse, "every port is in use"))
}

fn listen_on(port: u16) -> io::Result<TcpListener> {
    // macOS lets us bind 127.0.0.1 while another program holds the port on every
    // interface, which would hide that program. So check that nobody answers first.
    let answers = |ip: std::net::IpAddr| {
        TcpStream::connect_timeout(&SocketAddr::new(ip, port), Duration::from_millis(200)).is_ok()
    };
    if answers(Ipv4Addr::LOCALHOST.into()) || answers(Ipv6Addr::LOCALHOST.into()) {
        return Err(io::ErrorKind::AddrInUse.into());
    }
    TcpListener::bind((Ipv4Addr::LOCALHOST, port))
}
