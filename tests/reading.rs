//! Reading Documents and Images.

mod support;
use support::site;

#[tokio::test]
async fn a_document_is_rendered_as_html() {
    let site = site(&[("notes/today.md", "# Today\n\nSome **bold** text.\n")]).await;
    let page = site.get("/notes/today.md").await;
    assert_eq!(page.status, 200);
    assert!(page.content().contains("<strong>bold</strong>"));
    assert!(page.content().contains("Today</h1>"));
}

/// Renders one Document and returns its content HTML.
async fn rendered(source: &str) -> String {
    let site = site(&[("doc.md", source)]).await;
    site.get("/doc.md").await.content().to_owned()
}

#[tokio::test]
async fn github_flavoured_markdown_is_supported() {
    let html = rendered(
        "| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n- [ ] todo\n\n~~old~~ https://example.com\n\nnote[^1]\n\n[^1]: The footnote.\n",
    )
    .await;
    assert!(html.contains("<td>1</td>"), "{html}");
    assert_eq!(html.matches("type=\"checkbox\"").count(), 2, "{html}");
    assert_eq!(html.matches("checked=").count(), 1, "{html}");
    assert!(html.contains("<del>old</del>"), "{html}");
    assert!(html.contains("href=\"https://example.com\""), "{html}");
    assert!(html.contains("href=\"#fn-1\""), "{html}");
    assert!(html.contains("id=\"fn-1\""), "{html}");
}

#[tokio::test]
async fn github_alerts_are_supported() {
    let html = rendered("> [!WARNING]\n> Mind the gap.\n").await;
    assert!(html.contains("markdown-alert-warning"), "{html}");
    assert!(html.contains("Mind the gap."), "{html}");
}

#[tokio::test]
async fn code_blocks_are_highlighted() {
    let html = rendered("```rust\nfn main() {}\n```\n").await;
    assert!(html.contains("<span class=\"hl-"), "{html}");
    // TypeScript and TOML are missing from the highlighter's stock grammars.
    for (lang, code) in [("ts", "const a: number = 1"), ("toml", "a = 1")] {
        let html = rendered(&format!("```{lang}\n{code}\n```\n")).await;
        assert!(html.contains("<span class=\"hl-"), "{lang}: {html}");
    }
}

#[tokio::test]
async fn code_in_an_unknown_language_is_shown_escaped() {
    let html = rendered("```nonsense\n<b>&\n```\n").await;
    assert!(html.contains("&lt;b&gt;&amp;"), "{html}");
}

#[tokio::test]
async fn mermaid_blocks_reach_the_browser_as_source() {
    let html = rendered("```mermaid\ngraph TD; A-->B;\n```\n").await;
    assert!(
        html.contains("<code class=\"language-mermaid\">graph TD; A--&gt;B;\n</code>"),
        "{html}"
    );
}

#[tokio::test]
async fn frontmatter_is_kept_apart_from_the_text() {
    let html = rendered("---\ntitle: Plan\ntags: [a]\n---\n\n# Body\n").await;
    let (before, body) = html.split_once("</details>").expect("frontmatter block");
    assert!(
        before.contains(">title<") && before.contains(">Plan<"),
        "{html}"
    );
    assert!(body.contains("Body</h1>"), "{html}");
    assert!(!html.contains("<hr"), "{html}");
}

#[tokio::test]
async fn harmless_html_is_rendered() {
    let html = rendered(
        "<div align=\"center\"><img src=\"logo.png\" width=\"80\"></div>\n\n<details><summary>More</summary>\n\nhidden *text*\n\n</details>\n\n<kbd>Esc</kbd>\n",
    )
    .await;
    assert!(html.contains("<div align=\"center\">"), "{html}");
    assert!(html.contains("width=\"80\""), "{html}");
    assert!(html.contains("<summary>More</summary>"), "{html}");
    assert!(html.contains("<em>text</em>"), "{html}");
    assert!(html.contains("<kbd>Esc</kbd>"), "{html}");
}

#[tokio::test]
async fn scripts_are_removed() {
    let html = rendered(
        "<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[link](javascript:alert(1))\n\n<iframe src=\"https://example.com\"></iframe>\n\n<svg onload=alert(1)>\n",
    )
    .await;
    for danger in [
        "<script",
        "alert(1)",
        "onerror",
        "javascript:",
        "<iframe",
        "onload",
    ] {
        assert!(!html.contains(danger), "{danger} survived in {html}");
    }
}

#[tokio::test]
async fn pages_forbid_inline_scripts() {
    let site = site(&[("doc.md", "hi")]).await;
    let page = site.get("/doc.md").await;
    let policy = page.headers["content-security-policy"].to_str().unwrap();
    assert!(policy.contains("script-src 'self'"), "{policy}");
}

#[tokio::test]
async fn the_outline_links_to_every_heading() {
    let site = site(&[(
        "doc.md",
        "# Olá, *mundo*\n\n## Setup\n\n### `code` & more\n\n## Setup\n",
    )])
    .await;
    let page = site.get("/doc.md").await;
    for (id, text) in [
        ("olá-mundo", "Olá, mundo"),
        ("setup", "Setup"),
        ("code--more", "code &amp; more"),
        ("setup-1", "Setup"),
    ] {
        let link = format!("href=\"#{id}\">{text}</a>");
        assert!(
            page.outline().contains(&link),
            "{link} in {}",
            page.outline()
        );
        assert!(page.content().contains(&format!("id=\"{id}\"")), "{id}");
    }
}

#[tokio::test]
async fn the_page_is_titled_after_the_first_heading_or_the_file() {
    let site = site(&[
        ("a.md", "intro\n\n# Real \\<title>\n"),
        ("b.md", "no heading"),
    ])
    .await;
    assert!(
        site.get("/a.md")
            .await
            .title()
            .starts_with("Real &lt;title&gt;")
    );
    assert!(site.get("/b.md").await.title().starts_with("b.md"));
}

#[tokio::test]
async fn text_that_is_not_utf8_is_still_shown() {
    let site = site(&[]).await;
    std::fs::write(site.root.join("latin.md"), b"caf\xe9 time").unwrap();
    assert!(site.get("/latin.md").await.content().contains("time"));
}

#[tokio::test]
async fn images_can_be_written_inline_as_data_but_links_cannot() {
    let site = support::site(&[(
        "a.md",
        "<img src=\"data:image/png;base64,AAAA\">\n\n<a href=\"data:text/html,x\">one</a> \
         <a href=\"da&#10;ta:text/html,x\">two</a> <img src=\"data:text/html,x\">",
    )])
    .await;
    let page = site.get("/a.md").await;
    assert!(
        page.content()
            .contains("src=\"data:image/png;base64,AAAA\"")
    );
    assert!(!page.content().contains("text/html"), "{}", page.content());
}
