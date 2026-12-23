use std::io::ErrorKind;
use std::path::PathBuf;

use anyhow::{Context, Result};
use clap::Parser;
use navmd::{Options, Server};

/// Browse and read a folder of markdown files in the web browser.
#[derive(Parser)]
#[command(version)]
struct Args {
    /// The folder to serve
    #[arg(default_value = ".")]
    folder: PathBuf,

    /// Listen on this port instead of the first free one from 5000 up
    #[arg(long, value_parser = clap::value_parser!(u16).range(1..))]
    port: Option<u16>,

    /// Do not open the browser
    #[arg(long)]
    no_open: bool,

    /// Also list hidden files and those matched by .gitignore
    #[arg(long)]
    all: bool,
}

// Ctrl+C is left to its default, which ends the process at once.
#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    let server = Server::new(Options {
        root: args.folder.clone(),
        show_all: args.all,
    })
    .with_context(|| format!("cannot serve {}", args.folder.display()))?;

    let listener = navmd::listen(args.port).map_err(|error| match (args.port, error.kind()) {
        (Some(port), ErrorKind::AddrInUse) => anyhow::anyhow!("port {port} is already in use"),
        _ => anyhow::Error::new(error).context("cannot listen"),
    })?;
    let url = format!("http://{}/", listener.local_addr()?);
    println!("Serving {}", server.root().display());
    println!("{url}  (Ctrl+C to stop)");

    if !args.no_open
        && let Err(error) = open::that_detached(&url)
    {
        eprintln!("Could not open the browser: {error}");
    }

    listener.set_nonblocking(true)?;
    server
        .run(tokio::net::TcpListener::from_std(listener)?)
        .await?;
    Ok(())
}
