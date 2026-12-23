//! Moving around the Root: the Explorer, links, and what lies out of reach.

mod support;
use support::{site, site_showing_all};

#[tokio::test]
async fn the_start_page_is_the_readme() {
    let site = site(&[("README.md", "# Welcome"), ("a.md", "a")]).await;
    assert!(site.get("/").await.content().contains("Welcome</h1>"));
}

#[tokio::test]
async fn the_readme_is_found_whatever_its_case() {
    let site = site(&[("readme.md", "# Welcome")]).await;
    assert!(site.get("/").await.content().contains("Welcome</h1>"));
}

#[tokio::test]
async fn without_a_readme_the_start_page_asks_to_pick_a_document() {
    let site = site(&[("a.md", "a")]).await;
    let page = site.get("/").await;
    assert_eq!(page.status, 200);
    assert!(page.content().contains("Pick a document"));
    assert!(page.explorer().contains("href=\"/a.md\""));
}

#[tokio::test]
async fn the_explorer_lists_only_documents_images_and_folders_leading_to_them() {
    let site = site(&[
        ("a.md", ""),
        ("b.markdown", ""),
        ("pic.PNG", ""),
        ("main.rs", ""),
        ("src/lib.rs", ""),
        ("docs/deep/c.md", ""),
    ])
    .await;
    let page = site.get("/a.md").await;
    let explorer = page.explorer();
    for shown in ["/a.md", "/b.markdown", "/pic.PNG", "/docs/deep/c.md"] {
        assert!(
            explorer.contains(&format!("href=\"{shown}\"")),
            "{shown}: {explorer}"
        );
    }
    for hidden in ["title=\"main.rs\"", ">src<", "title=\"lib.rs\""] {
        assert!(!explorer.contains(hidden), "{hidden}: {explorer}");
    }
}

#[tokio::test]
async fn the_explorer_puts_folders_first_then_sorts_ignoring_case() {
    let site = site(&[
        ("b.md", ""),
        ("A.md", ""),
        ("c.md", ""),
        ("Zoo/x.md", ""),
        ("bar/x.md", ""),
    ])
    .await;
    let page = site.get("/b.md").await;
    let positions: Vec<_> = [
        ">bar<",
        ">Zoo<",
        "title=\"A.md\"",
        "title=\"b.md\"",
        "title=\"c.md\"",
    ]
    .iter()
    .map(|name| {
        page.explorer()
            .find(name)
            .unwrap_or_else(|| panic!("{name}"))
    })
    .collect();
    assert!(positions.is_sorted(), "{}", page.explorer());
}

#[tokio::test]
async fn the_explorer_opens_only_the_folders_around_the_current_file() {
    let site = site(&[
        ("docs/deep/c.md", ""),
        ("docs/side/d.md", ""),
        ("other/e.md", ""),
    ])
    .await;
    let page = site.get("/docs/deep/c.md").await;
    let explorer = page.explorer();
    for open in ["docs", "docs/deep"] {
        assert!(
            explorer.contains(&format!("<details data-folder=\"{open}\" open>")),
            "{explorer}"
        );
    }
    for closed in ["docs/side", "other"] {
        assert!(
            explorer.contains(&format!("<details data-folder=\"{closed}\">")),
            "{explorer}"
        );
    }
    assert!(explorer.contains("href=\"/docs/deep/c.md\" aria-current=\"page\""));
    assert_eq!(explorer.matches("aria-current").count(), 1);
}

#[tokio::test]
async fn awkward_file_names_can_be_opened_from_the_explorer() {
    let name = "50% off? #1 <é> & \"co\".md";
    let site = site(&[(name, "# Found it")]).await;
    let start = site.get("/").await;
    let href = start
        .explorer()
        .split("href=\"")
        .nth(1)
        .unwrap()
        .split('"')
        .next()
        .unwrap();
    assert!(
        site.get(href).await.content().contains("Found it</h1>"),
        "{href}"
    );
}

#[tokio::test]
async fn ignored_files_are_left_out_of_the_explorer_but_open_by_link() {
    let site = site(&[
        (".gitignore", "build/\nsecret.md\n"),
        ("a.md", ""),
        ("build/out.md", "built"),
        ("secret.md", "secret"),
        (".scratch/spec.md", "spec"),
        ("sub/.gitignore", "local.md"),
        ("sub/local.md", "local"),
        ("sub/seen.md", ""),
    ])
    .await;
    let page = site.get("/a.md").await;
    for (path, text) in [
        ("/build/out.md", "built"),
        ("/secret.md", "secret"),
        ("/.scratch/spec.md", "spec"),
        ("/sub/local.md", "local"),
    ] {
        assert!(
            !page.explorer().contains(path),
            "{path}: {}",
            page.explorer()
        );
        assert!(site.get(path).await.content().contains(text), "{path}");
    }
    assert!(page.explorer().contains("/sub/seen.md"));
}

#[tokio::test]
async fn showing_all_brings_ignored_files_into_the_explorer() {
    let site = site_showing_all(&[
        (".gitignore", "build/"),
        ("a.md", ""),
        ("build/out.md", ""),
        (".scratch/spec.md", ""),
    ])
    .await;
    let page = site.get("/a.md").await;
    assert!(page.explorer().contains("/build/out.md"));
    assert!(page.explorer().contains("/.scratch/spec.md"));
}

#[tokio::test]
async fn an_image_opens_in_the_content_area_and_embeds_as_itself() {
    let site = site(&[("img/dot.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>")]).await;
    let page = site.get("/img/dot.svg").await;
    assert!(
        page.content().contains("<img src=\"/img/dot.svg\""),
        "{}",
        page.content()
    );
    assert!(page.explorer().contains("aria-current=\"page\""));
    assert!(page.title().starts_with("dot.svg"));

    let raw = site.get_embedded("/img/dot.svg").await;
    assert_eq!(raw.headers["content-type"], "image/svg+xml");
    assert!(raw.body.starts_with("<svg"));
    // A hostile SVG must not run scripts if opened on its own.
    let policy = raw.headers["content-security-policy"].to_str().unwrap();
    assert!(policy.contains("sandbox"), "{policy}");
}

#[tokio::test]
async fn other_files_are_explained_rather_than_served() {
    let site = site(&[("main.rs", "fn secret_sauce() {}")]).await;
    let page = site.get("/main.rs").await;
    assert_eq!(page.status, 415);
    assert!(page.content().contains("main.rs"));
    assert!(!page.body.contains("secret_sauce"));
    assert!(
        !site
            .get_embedded("/main.rs")
            .await
            .body
            .contains("secret_sauce")
    );
}

#[tokio::test]
async fn a_missing_file_is_a_404_that_keeps_the_explorer() {
    let site = site(&[("a.md", "")]).await;
    let page = site.get("/nope.md").await;
    assert_eq!(page.status, 404);
    assert!(page.content().contains("nope.md"));
    assert!(page.explorer().contains("/a.md"));
}

#[tokio::test]
async fn a_link_to_a_folder_opens_its_readme() {
    let site = site(&[
        ("docs/README.md", "# Docs [x](x.md)"),
        ("docs/x.md", ""),
        ("plain/y.md", ""),
    ])
    .await;
    for path in ["/docs", "/docs/"] {
        let page = site.get(path).await;
        assert!(page.content().contains("Docs "), "{path}");
        assert!(
            page.explorer()
                .contains("href=\"/docs/README.md\" aria-current"),
            "{path}"
        );
    }
    let page = site.get("/plain/").await;
    assert_eq!(page.status, 200);
    assert!(page.explorer().contains("data-folder=\"plain\" open"));
}

#[tokio::test]
async fn nothing_outside_the_root_is_reachable() {
    let site = site(&[("a.md", "")]).await;
    std::fs::write(site.root.join("../outside.md"), "TOPSECRET").unwrap();
    let host = site.addr.to_string();
    let absolute = format!("/{}", site.root.join("../outside.md").display());
    for target in [
        "/../outside.md",
        "/%2e%2e/outside.md",
        "/..%2foutside.md",
        "/a/..%2f..%2foutside.md",
        &absolute,
    ] {
        let reply = site.get_verbatim(target, &host).await;
        assert!(reply.starts_with("HTTP/1.1 404"), "{target}: {reply}");
        assert!(!reply.contains("TOPSECRET"), "{target}");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn symlinks_work_inside_the_root_but_never_lead_out_of_it() {
    use std::os::unix::fs::symlink;
    let site = site(&[("real.md", "# Real"), ("docs/x.md", "")]).await;
    let outside = site.root.join("../outside");
    std::fs::create_dir(&outside).unwrap();
    std::fs::write(outside.join("s.md"), "TOPSECRET").unwrap();
    symlink(&outside, site.root.join("escape")).unwrap();
    symlink(outside.join("s.md"), site.root.join("escape.md")).unwrap();
    symlink("real.md", site.root.join("alias.md")).unwrap();
    symlink("..", site.root.join("docs/loop")).unwrap();

    let page = site.get("/alias.md").await;
    assert!(page.content().contains("Real</h1>"));
    assert!(page.explorer().contains("href=\"/alias.md\""));
    assert!(!page.explorer().contains("escape"), "{}", page.explorer());
    for path in ["/escape.md", "/escape/s.md"] {
        let reply = site.get(path).await;
        assert_eq!(reply.status, 404, "{path}");
        assert!(!reply.body.contains("TOPSECRET"), "{path}");
    }
}

#[tokio::test]
async fn requests_addressed_to_another_host_are_refused() {
    let site = site(&[("a.md", "TOPSECRET")]).await;
    let reply = site.get_verbatim("/a.md", "evil.example").await;
    assert!(reply.starts_with("HTTP/1.1 403"), "{reply}");
    assert!(!reply.contains("TOPSECRET"));
    let port = site.addr.port();
    assert!(
        site.get_verbatim("/a.md", &format!("localhost:{port}"))
            .await
            .contains("TOPSECRET")
    );
}

#[tokio::test]
async fn pages_load_nothing_from_the_internet() {
    let site = site(&[("a.md", "")]).await;
    let page = site.get("/a.md").await;
    assert!(
        !page.body.contains("http://") && !page.body.contains("https://"),
        "{}",
        page.body
    );
    for part in page.body.split(['"']).filter(|p| p.starts_with("/_navmd/")) {
        assert_eq!(site.get_embedded(part).await.status, 200, "{part}");
    }
    assert!(page.body.contains("/_navmd/app.js"));
    assert_eq!(site.get_embedded("/_navmd/mermaid.js").await.status, 200);
}

#[tokio::test]
async fn a_gitignore_above_the_root_only_counts_within_its_repository() {
    let site = site(&[("a.md", ""), ("build/b.md", "")]).await;
    // Common in a home folder kept under version control.
    site.write("../.gitignore", "*");
    let explorer = site.get("/a.md").await.explorer().to_owned();
    assert!(explorer.contains("href=\"/a.md\""), "{explorer}");

    site.write("../.git/HEAD", "ref: refs/heads/main");
    site.write("../.gitignore", "build/");
    let explorer = site.get("/a.md").await.explorer().to_owned();
    assert!(explorer.contains("href=\"/a.md\""), "{explorer}");
    assert!(!explorer.contains("build"), "{explorer}");
}

#[cfg(unix)]
#[tokio::test]
async fn a_readme_leading_out_of_the_root_does_not_count() {
    let site = site(&[("a.md", "")]).await;
    site.write("../secret.md", "TOPSECRET");
    std::os::unix::fs::symlink("../secret.md", site.root.join("README.md")).unwrap();
    let page = site.get("/").await;
    assert_eq!(page.status, 200);
    assert!(page.content().contains("Pick a document"));
}

#[tokio::test]
async fn long_file_names_are_split_before_the_end_without_parting_accents() {
    // Decomposed, as macOS may write it: the sixth letter from the end is c + cedilla.
    let name = "uma-proposta-de-avaliac\u{327}a\u{303}o-ok.md";
    let site = site(&[(name, ""), ("short.md", "")]).await;
    let page = site.get("/").await;
    let explorer = page.explorer();
    assert!(
        explorer
            .contains("<span>uma-proposta-de-avalia</span><span>c\u{327}a\u{303}o-ok.md</span>"),
        "{explorer}"
    );
    assert!(
        explorer.contains("<span>short</span><span>.md</span>"),
        "{explorer}"
    );
}
