#!/bin/bash
# Prints the Homebrew formula for a published version: formula.sh 0.2.2
set -euo pipefail

version=$1
releases=https://github.com/rodorgas/navmd/releases/download/v$version
mac=$releases/navmd-aarch64-apple-darwin.tar.gz
linux=$releases/navmd-x86_64-unknown-linux-musl.tar.gz
crate=https://static.crates.io/crates/navmd/navmd-$version.crate

sha() {
  curl -fsSL --retry 5 --retry-all-errors "$1" | openssl dgst -sha256 -r | cut -d' ' -f1
}

mac_sha=$(sha "$mac")
linux_sha=$(sha "$linux")
crate_sha=$(sha "$crate")

cat << RUBY
# Written by .github/formula.sh on each release.
class Navmd < Formula
  desc "Browse and read a folder of markdown files in the web browser"
  homepage "https://github.com/rodorgas/navmd"
  version "$version"
  license "MIT"

  if OS.mac? && Hardware::CPU.arm?
    url "$mac"
    sha256 "$mac_sha"
  elsif OS.linux? && Hardware::CPU.intel?
    url "$linux"
    sha256 "$linux_sha"
  else
    # No binary for this computer, so compile it.
    url "$crate"
    sha256 "$crate_sha"
    depends_on "rust" => :build
  end

  def install
    if File.exist?("Cargo.toml")
      system "cargo", "install", *std_cargo_args
    else
      bin.install "navmd"
    end
  end

  test do
    assert_match "navmd", shell_output("#{bin}/navmd --help")
  end
end
RUBY
