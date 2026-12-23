//! navmd serves a folder of markdown files so they can be read in the browser.

mod html;
mod live;
mod markdown;
mod page;
mod port;
mod root;
mod server;

pub use port::listen;
pub use server::{Options, Server};
