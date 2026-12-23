//! Turns the source of a Document into HTML that is safe to show.

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fmt::{self, Write};
use std::sync::{LazyLock, Mutex};

use comrak::adapters::{
    HeadingAdapter, HeadingMeta, SyntaxHighlightMeta, SyntaxHighlighterAdapter,
};
use comrak::html::write_opening_tag;
use comrak::nodes::NodeValue;
use comrak::options::Plugins;
use comrak::{Anchorizer, Arena, Options};
use syntect::html::{ClassStyle, ClassedHTMLGenerator};
use syntect::parsing::SyntaxSet;
use syntect::util::LinesWithEndings;

use crate::html::escape;

pub struct Rendered {
    pub html: String,
    pub outline: Vec<Heading>,
}

pub struct Heading {
    pub level: u8,
    pub id: String,
    pub text: String,
}

pub fn render(source: &str) -> Rendered {
    let arena = Arena::new();
    let options = options();
    let ast = comrak::parse_document(&arena, source, &options);

    let mut html = String::new();
    if let Some(first) = ast.first_child()
        && let NodeValue::FrontMatter(raw) = &first.data().value
    {
        html.push_str(&frontmatter(raw));
    }

    let headings = Headings::default();
    let mut plugins = Plugins::default();
    plugins.render.heading_adapter = Some(&headings);
    plugins.render.codefence_syntax_highlighter = Some(&Highlighter);
    comrak::format_html_with_plugins(ast, &options, &mut html, &plugins)
        .expect("writing to a string cannot fail");

    Rendered {
        html: SANITIZER.clean(&html).to_string(),
        outline: headings.0.into_inner().unwrap().found,
    }
}

fn options() -> Options<'static> {
    let mut options = Options::default();
    let extension = &mut options.extension;
    extension.alerts = true;
    extension.autolink = true;
    extension.footnotes = true;
    extension.front_matter_delimiter = Some("---".to_owned());
    extension.strikethrough = true;
    extension.table = true;
    extension.tasklist = true;
    // Raw HTML passes through here and is cleaned by the sanitizer.
    options.render.r#unsafe = true;
    options
}

fn frontmatter(raw: &str) -> String {
    let yaml = raw.trim().trim_matches('-').trim();
    format!(
        "<details class=\"frontmatter\"><summary>Frontmatter</summary><pre><code>{}</code></pre></details>\n",
        highlight("yaml", yaml)
    )
}

static SANITIZER: LazyLock<ammonia::Builder<'static>> = LazyLock::new(|| {
    let mut builder = ammonia::Builder::default();
    builder
        .add_tags(["input", "picture", "section", "source"])
        .add_generic_attributes(["align", "class", "id"])
        .add_tag_attributes("input", ["checked", "disabled"])
        .add_tag_attribute_values("input", "type", ["checkbox"])
        .add_tag_attributes("details", ["open"])
        .add_tag_attributes("a", ["name"])
        .add_tag_attributes("source", ["media", "srcset", "type"])
        // Allowed here, then limited to images below.
        .add_url_schemes(["data"])
        .attribute_filter(|element, attribute, value| {
            // Browsers ignore line breaks and tabs inside a URL's scheme.
            let url: String = value
                .chars()
                .filter(|c| !c.is_ascii_whitespace() && !c.is_ascii_control())
                .take("data:image/".len())
                .collect::<String>()
                .to_ascii_lowercase();
            let is_image = element == "img" && attribute == "src" && url == "data:image/";
            let is_url = matches!(attribute, "href" | "src" | "cite" | "longdesc");
            (!is_url || !url.starts_with("data:") || is_image).then_some(value.into())
        });
    builder
});

/// Gives headings GitHub-style ids and remembers them for the Outline.
#[derive(Default)]
struct Headings(Mutex<HeadingState>);

#[derive(Default)]
struct HeadingState {
    ids: Anchorizer,
    found: Vec<Heading>,
}

impl HeadingAdapter for Headings {
    fn enter(&self, output: &mut dyn Write, heading: &HeadingMeta) -> fmt::Result {
        let mut state = self.0.lock().unwrap();
        let id = state.ids.anchorize(&heading.content);
        write!(output, "<h{} id=\"{}\">", heading.level, escape(&id))?;
        state.found.push(Heading {
            level: heading.level,
            id,
            text: heading.content.clone(),
        });
        Ok(())
    }

    fn exit(&self, output: &mut dyn Write, heading: &HeadingMeta) -> fmt::Result {
        write!(output, "</h{}>", heading.level)
    }
}

static GRAMMARS: LazyLock<SyntaxSet> = LazyLock::new(two_face::syntax::extra_newlines);

/// Marks up code with `hl-` classes, or just escapes it if the language is unknown.
fn highlight(lang: &str, code: &str) -> String {
    let Some(syntax) = GRAMMARS.find_syntax_by_token(lang) else {
        return escape(code);
    };
    let style = ClassStyle::SpacedPrefixed { prefix: "hl-" };
    let mut generator = ClassedHTMLGenerator::new_with_class_style(syntax, &GRAMMARS, style);
    for line in LinesWithEndings::from(code) {
        if generator
            .parse_html_for_line_which_includes_newline(line)
            .is_err()
        {
            return escape(code);
        }
    }
    generator.finalize()
}

struct Highlighter;

impl SyntaxHighlighterAdapter for Highlighter {
    fn write_highlighted(
        &self,
        output: &mut dyn Write,
        block: &SyntaxHighlightMeta<'_>,
    ) -> fmt::Result {
        // Info strings such as `rust,ignore` carry options after the language.
        let lang = block.lang.split(',').next().unwrap_or_default();
        output.write_str(&highlight(lang, block.code))
    }

    fn write_pre_tag(
        &self,
        output: &mut dyn Write,
        _: &SyntaxHighlightMeta<'_>,
        attributes: BTreeMap<&str, Cow<'_, str>>,
    ) -> fmt::Result {
        write_opening_tag(output, "pre", attributes)
    }

    fn write_code_tag(
        &self,
        output: &mut dyn Write,
        _: &SyntaxHighlightMeta<'_>,
        attributes: BTreeMap<&str, Cow<'_, str>>,
    ) -> fmt::Result {
        write_opening_tag(output, "code", attributes)
    }
}
