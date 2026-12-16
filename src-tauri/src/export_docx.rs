//! Comprehensive Markdown → OOXML (.docx) exporter.
//! Supports YAML Frontmatter, H1-H6, GFM Callouts, bold/italic/strikethrough/highlight/sup/sub/inline code/links,
//! unordered/ordered/task lists, nested indentation, blockquotes, fenced code blocks, horizontal rules,
//! aligned GFM tables, definition lists, footnotes, and REAL embedded images & rendered Mermaid diagrams!

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::Path;

#[derive(Clone)]
pub struct DocxMedia {
    pub bytes: Vec<u8>,
    pub ext: String, // "png" | "jpeg" | "gif"
    pub width_px: u32,
    pub height_px: u32,
}

struct MediaRegistry {
    items: Vec<(String, String, Vec<u8>)>, // (rId, filename, bytes)
    next_id: usize,
    next_docpr: usize,
}

impl MediaRegistry {
    fn new() -> Self {
        Self {
            items: Vec::new(),
            next_id: 2, // rId1 is styles.xml
            next_docpr: 1,
        }
    }

    fn register(&mut self, media: &DocxMedia) -> (String, usize) {
        let rid = format!("rId{}", self.next_id);
        let idx = self.items.len() + 1;
        let ext = match media.ext.to_ascii_lowercase().as_str() {
            "jpg" | "jpeg" => "jpeg",
            "gif" => "gif",
            _ => "png",
        };
        let filename = format!("image{idx}.{ext}");
        self.items.push((rid.clone(), filename, media.bytes.clone()));
        self.next_id += 1;
        let docpr = self.next_docpr;
        self.next_docpr += 1;
        (rid, docpr)
    }
}

pub fn write_docx(
    path: &Path,
    markdown: &str,
    media_by_url: &HashMap<String, DocxMedia>,
    mermaid_pngs: &[DocxMedia],
) -> Result<(), String> {
    let file = fs::File::create(path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mut registry = MediaRegistry::new();
    let body = render_markdown_body(markdown, media_by_url, mermaid_pngs, &mut registry);

    zip.start_file("[Content_Types].xml", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="gif" ContentType="image/gif"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>"#,
    )
    .map_err(|e| e.to_string())?;

    zip.start_file("_rels/.rels", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#,
    )
    .map_err(|e| e.to_string())?;

    let mut rels = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>"#,
    );
    for (rid, filename, _) in &registry.items {
        rels.push_str(&format!(
            r#"
  <Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{filename}"/>"#
        ));
    }
    rels.push_str("\n</Relationships>");

    zip.start_file("word/_rels/document.xml.rels", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(rels.as_bytes()).map_err(|e| e.to_string())?;

    zip.start_file("word/styles.xml", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(STYLES_XML.as_bytes())
        .map_err(|e| e.to_string())?;

    for (_, filename, bytes) in &registry.items {
        zip.start_file(format!("word/media/{filename}"), opts)
            .map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(|e| e.to_string())?;
    }

    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
</w:document>"#
    );
    zip.start_file("word/document.xml", opts)
        .map_err(|e| e.to_string())?;
    zip.write_all(document.as_bytes())
        .map_err(|e| e.to_string())?;
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

const STYLES_XML: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/><w:qFormat/>
    <w:pPr><w:spacing w:after="120" w:line="320" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:eastAsia="Microsoft YaHei"/><w:sz w:val="22"/><w:color w:val="222328"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="280" w:after="140"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="1F2023"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1F2023"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="1F2023"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="3A3A37"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading5">
    <w:name w:val="heading 5"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="140" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="555555"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading6">
    <w:name w:val="heading 6"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:keepNext/><w:spacing w:before="120" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="20"/><w:color w:val="6D6C68"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/><w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="9D8CF0"/></w:pBdr>
      <w:ind w:left="360"/>
      <w:spacing w:before="80" w:after="100"/>
    </w:pPr>
    <w:rPr><w:color w:val="5A5B60"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="CodeBlock">
    <w:name w:val="Code Block"/><w:basedOn w:val="Normal"/>
    <w:pPr>
      <w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/>
      <w:ind w:left="160" w:right="160"/>
      <w:spacing w:before="40" w:after="40" w:line="260" w:lineRule="auto"/>
    </w:pPr>
    <w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Consolas"/><w:sz w:val="19"/><w:color w:val="2C2D33"/></w:rPr>
  </w:style>
</w:styles>"#;

fn drawing_paragraph(media: &DocxMedia, alt: &str, registry: &mut MediaRegistry) -> String {
    let (rid, docpr_id) = registry.register(media);
    // Max content width on A4 with 1in margins: 6.27in = 5,733,000 EMU
    const MAX_W_EMU: f64 = 5_733_000.0;
    const MAX_H_EMU: f64 = 7_800_000.0;
    const EMU_PER_PX: f64 = 9525.0; // 96 DPI

    let w_px = (media.width_px.max(60)) as f64;
    let h_px = (media.height_px.max(40)) as f64;
    let mut cx = w_px * EMU_PER_PX;
    let mut cy = h_px * EMU_PER_PX;

    if cx > MAX_W_EMU {
        let ratio = MAX_W_EMU / cx;
        cx = MAX_W_EMU;
        cy *= ratio;
    }
    if cy > MAX_H_EMU {
        let ratio = MAX_H_EMU / cy;
        cy = MAX_H_EMU;
        cx *= ratio;
    }
    let cx_i = cx.round() as u64;
    let cy_i = cy.round() as u64;
    let name = xml_esc(if alt.is_empty() { "image" } else { alt });

    format!(
        r#"<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="140"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx_i}" cy="{cy_i}"/><wp:docPr id="{docpr_id}" name="{name}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{docpr_id}" name="{name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx_i}" cy="{cy_i}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"#
    )
}

fn lookup_media<'a>(media_by_url: &'a HashMap<String, DocxMedia>, raw_url: &str) -> Option<&'a DocxMedia> {
    let trimmed = raw_url.trim();
    if let Some(m) = media_by_url.get(trimmed) {
        return Some(m);
    }
    let clean = trimmed.trim_start_matches("./").replace('\\', "/");
    media_by_url.get(&clean)
}

fn extract_standalone_image(line: &str) -> Option<(&str, &str)> {
    let t = line.trim();
    if !t.starts_with("![") || !t.ends_with(')') {
        return None;
    }
    let mid = t[2..].find("](")?;
    let alt = &t[2..2 + mid];
    let rest = &t[2 + mid + 2..t.len() - 1];
    let url = rest.split_whitespace().next().unwrap_or("");
    if url.is_empty() {
        return None;
    }
    Some((alt, url))
}

fn callout_style(kind: &str) -> (&'static str, &'static str, &'static str) {
    let zh = crate::i18n::is_zh();
    match kind.to_ascii_uppercase().as_str() {
        "TIP" => (if zh { "提示 TIP" } else { "TIP" }, "2F8F6B", "EFF8F4"),
        "IMPORTANT" => (if zh { "重要 IMPORTANT" } else { "IMPORTANT" }, "7C5CDB", "F3F0FB"),
        "WARNING" => (if zh { "警告 WARNING" } else { "WARNING" }, "C9822B", "FDF6EC"),
        "CAUTION" => (if zh { "注意 CAUTION" } else { "CAUTION" }, "C94A4A", "FDF0F0"),
        _ => (if zh { "备注 NOTE" } else { "NOTE" }, "3F77C9", "EFF4FC"),
    }
}

fn render_markdown_body(
    markdown: &str,
    media_by_url: &HashMap<String, DocxMedia>,
    mermaid_pngs: &[DocxMedia],
    registry: &mut MediaRegistry,
) -> String {
    let normalized = markdown.replace("\r\n", "\n").replace('\r', "\n");
    let raw_lines: Vec<&str> = normalized.lines().collect();
    let mut body = String::new();
    let mut i = 0;
    let mut mermaid_idx = 0usize;

    // 1. YAML Frontmatter at line 0
    if raw_lines.first().map(|l| l.trim()) == Some("---") {
        if let Some(end_idx) = raw_lines.iter().skip(1).position(|l| l.trim() == "---") {
            let fm_end = end_idx + 1;
            let pairs: Vec<(String, String)> = raw_lines[1..fm_end]
                .iter()
                .filter_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    let key = k.trim();
                    let val = v.trim();
                    if key.is_empty() || key.starts_with('#') {
                        None
                    } else {
                        Some((key.to_string(), val.to_string()))
                    }
                })
                .collect();
            if !pairs.is_empty() {
                let rows: Vec<Vec<String>> = pairs.into_iter().map(|(k, v)| vec![k, v]).collect();
                body.push_str(&build_table(
                    &[
                        crate::i18n::tr("属性", "Property").into(),
                        crate::i18n::tr("值", "Value").into(),
                    ],
                    &rows,
                    &["left", "left"],
                ));
            }
            i = fm_end + 1;
        }
    }

    // 2. Collect footnote definitions
    let mut footnotes: Vec<(String, String)> = Vec::new();
    let mut lines: Vec<&str> = Vec::with_capacity(raw_lines.len());
    for ln in &raw_lines[i..] {
        if let Some(rest) = ln.strip_prefix("[^") {
            if let Some((id, def)) = rest.split_once("]:") {
                if !id.is_empty() && !id.contains(']') {
                    footnotes.push((id.to_string(), def.trim().to_string()));
                    continue;
                }
            }
        }
        lines.push(*ln);
    }

    let mut idx = 0;
    while idx < lines.len() {
        let line = lines[idx];
        let trimmed = line.trim();

        // Fenced code blocks (``` or ~~~)
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            let fence = if trimmed.starts_with("```") { "```" } else { "~~~" };
            let lang = trimmed[3..].trim().to_ascii_lowercase();
            idx += 1;
            let mut code_lines = Vec::new();
            while idx < lines.len() && !lines[idx].trim().starts_with(fence) {
                code_lines.push(lines[idx]);
                idx += 1;
            }
            if idx < lines.len() {
                idx += 1;
            }

            if lang == "mermaid" || lang == "mmd" {
                if let Some(media) = mermaid_pngs.get(mermaid_idx) {
                    body.push_str(&drawing_paragraph(
                        media,
                        crate::i18n::tr("Mermaid 图表", "Mermaid Diagram"),
                        registry,
                    ));
                } else {
                    for cl in code_lines {
                        body.push_str(&code_paragraph(cl));
                    }
                }
                mermaid_idx += 1;
            } else {
                for cl in code_lines {
                    body.push_str(&code_paragraph(cl));
                }
            }
            continue;
        }

        if trimmed.is_empty() {
            idx += 1;
            continue;
        }

        // Standalone image line → real embedded OOXML drawing!
        if let Some((alt, url)) = extract_standalone_image(line) {
            if let Some(media) = lookup_media(media_by_url, url) {
                body.push_str(&drawing_paragraph(media, alt, registry));
                idx += 1;
                continue;
            }
        }

        // GFM Table
        if line.contains('|') && idx + 1 < lines.len() && is_table_sep(lines[idx + 1]) {
            let headers = split_table_row(line);
            let aligns = parse_table_aligns(lines[idx + 1]);
            idx += 2;
            let mut rows = Vec::new();
            while idx < lines.len() && lines[idx].contains('|') && !lines[idx].trim().is_empty() {
                if !is_table_sep(lines[idx]) {
                    rows.push(split_table_row(lines[idx]));
                }
                idx += 1;
            }
            body.push_str(&build_table(&headers, &rows, &aligns));
            continue;
        }

        // Definition list: Term \n : Definition
        if !trimmed.is_empty()
            && idx + 1 < lines.len()
            && lines[idx + 1].trim_start().starts_with(": ")
            && parse_list_item(line).is_none()
            && !line.contains('|')
        {
            body.push_str(&format!(
                r#"<w:p><w:pPr><w:spacing w:before="100" w:after="40"/></w:pPr>{}</w:p>"#,
                make_run(trimmed, true, false, false, false, false, None, None)
            ));
            idx += 1;
            while idx < lines.len() {
                if let Some(def) = lines[idx].trim_start().strip_prefix(": ") {
                    body.push_str(&inline_paragraph(def, "Normal", Some(360), None));
                    idx += 1;
                } else {
                    break;
                }
            }
            continue;
        }

        // Headings H1 - H6
        if let Some((level, rest)) = parse_heading(line) {
            let style = format!("Heading{level}");
            body.push_str(&inline_paragraph(rest, &style, None, None));
            idx += 1;
            continue;
        }

        // Horizontal rule
        if is_hr(trimmed) {
            body.push_str(
                r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D0CCC4"/></w:pBdr><w:spacing w:before="120" w:after="120"/></w:pPr></w:p>"#,
            );
            idx += 1;
            continue;
        }

        // Blockquote & GFM Callouts (> [!NOTE] / TIP / IMPORTANT / WARNING / CAUTION)
        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while idx < lines.len() && lines[idx].trim().starts_with('>') {
                let q = lines[idx].trim().trim_start_matches('>').trim_start();
                quote_lines.push(q);
                idx += 1;
            }
            if let Some(first) = quote_lines.first() {
                if let Some(rest) = first.strip_prefix("[!") {
                    if let Some((kind, custom_title)) = rest.split_once(']') {
                        let (default_label, border_hex, fill_hex) = callout_style(kind);
                        let heading_txt = if custom_title.trim().is_empty() {
                            default_label
                        } else {
                            custom_title.trim()
                        };
                        let content = quote_lines[1..].join(" ");
                        body.push_str(&callout_box(heading_txt, content.trim(), border_hex, fill_hex));
                        continue;
                    }
                }
            }
            let text = quote_lines.join(" ");
            if !text.trim().is_empty() {
                body.push_str(&inline_paragraph(text.trim(), "Quote", None, None));
            }
            continue;
        }

        // List items (unordered, ordered, task)
        if let Some((indent, prefix, text)) = parse_list_item(line) {
            let left_twips = 360 + (indent / 2) as u32 * 320;
            let full = format!("{prefix}{text}");
            body.push_str(&inline_paragraph(&full, "Normal", Some(left_twips), None));
            idx += 1;
            continue;
        }

        // Regular paragraph
        let mut para = vec![trimmed];
        idx += 1;
        while idx < lines.len() {
            let next = lines[idx];
            let nt = next.trim();
            if nt.is_empty()
                || nt.starts_with("```")
                || nt.starts_with("~~~")
                || nt.starts_with('>')
                || extract_standalone_image(next).is_some()
                || parse_heading(next).is_some()
                || is_hr(nt)
                || parse_list_item(next).is_some()
                || (next.contains('|') && idx + 1 < lines.len() && is_table_sep(lines[idx + 1]))
            {
                break;
            }
            para.push(nt);
            idx += 1;
        }
        body.push_str(&inline_paragraph(&para.join(" "), "Normal", None, None));
    }

    // 3. Footnotes section at bottom
    if !footnotes.is_empty() {
        body.push_str(
            r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="D0CCC4"/></w:pBdr><w:spacing w:before="200" w:after="100"/></w:pPr></w:p>"#,
        );
        for (i_fn, (id, def)) in footnotes.iter().enumerate() {
            let label = format!("[{}] ({id}) {def}", i_fn + 1);
            body.push_str(&inline_paragraph(&label, "Normal", Some(240), None));
        }
    }

    body
}

fn callout_box(title: &str, body_text: &str, border_hex: &str, fill_hex: &str) -> String {
    let mut out = format!(
        r#"<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="24" w:space="10" w:color="{border_hex}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="{fill_hex}"/><w:ind w:left="200" w:right="160"/><w:spacing w:before="120" w:after="40"/></w:pPr>{}</w:p>"#,
        make_run(title, true, false, false, false, false, Some(border_hex), None)
    );
    if !body_text.is_empty() {
        out.push_str(&format!(
            r#"<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="24" w:space="10" w:color="{border_hex}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="{fill_hex}"/><w:ind w:left="200" w:right="160"/><w:spacing w:before="20" w:after="120"/></w:pPr>{}</w:p>"#,
            parse_inline_runs(body_text)
        ));
    }
    out
}

fn parse_heading(line: &str) -> Option<(usize, &str)> {
    let bytes = line.as_bytes();
    let mut level = 0;
    while level < bytes.len() && bytes[level] == b'#' {
        level += 1;
    }
    if (1..=6).contains(&level) && bytes.get(level) == Some(&b' ') {
        Some((level, line[level + 1..].trim().trim_end_matches('#').trim()))
    } else {
        None
    }
}

fn is_hr(trimmed: &str) -> bool {
    if trimmed.len() < 3 {
        return false;
    }
    let chars: Vec<char> = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    chars.len() >= 3
        && chars.iter().all(|&c| c == '-' || c == '*' || c == '_')
        && chars.iter().all(|&c| c == chars[0])
}

fn parse_list_item(line: &str) -> Option<(usize, String, &str)> {
    let indent = line.len() - line.trim_start().len();
    let rest = line.trim_start();
    if let Some(after) = rest
        .strip_prefix("- ")
        .or_else(|| rest.strip_prefix("* "))
        .or_else(|| rest.strip_prefix("+ "))
    {
        if let Some(task) = after.strip_prefix("[x] ").or_else(|| after.strip_prefix("[X] ")) {
            return Some((indent, "☑ ".into(), task));
        }
        if let Some(task) = after.strip_prefix("[ ] ") {
            return Some((indent, "☐ ".into(), task));
        }
        return Some((indent, "• ".into(), after));
    }
    if let Some(dot) = rest.find(". ") {
        if dot > 0 && rest[..dot].chars().all(|c| c.is_ascii_digit()) {
            return Some((indent, format!("{}. ", &rest[..dot]), &rest[dot + 2..]));
        }
    }
    None
}

fn is_table_sep(line: &str) -> bool {
    let t = line.trim();
    t.contains('|') && t.contains('-') && t.chars().all(|c| matches!(c, '|' | '-' | ':' | ' ' | '\t'))
}

fn parse_table_aligns(line: &str) -> Vec<&'static str> {
    split_table_row(line)
        .into_iter()
        .map(|cell| {
            let l = cell.starts_with(':');
            let r = cell.ends_with(':');
            if l && r {
                "center"
            } else if r {
                "right"
            } else {
                "left"
            }
        })
        .collect()
}

fn split_table_row(line: &str) -> Vec<String> {
    let mut s = line.trim();
    if let Some(r) = s.strip_prefix('|') {
        s = r;
    }
    if let Some(r) = s.strip_suffix('|') {
        s = r;
    }
    s.split('|').map(|c| c.trim().to_string()).collect()
}

fn build_table(headers: &[String], rows: &[Vec<String>], aligns: &[&str]) -> String {
    let cols = headers.len().max(1);
    let mut out = String::from(
        r#"<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:color="D8D8D8"/><w:insideV w:val="single" w:sz="4" w:color="D8D8D8"/></w:tblBorders></w:tblPr>"#,
    );
    out.push_str("<w:tr>");
    for (c, h) in headers.iter().enumerate() {
        let jc = aligns.get(c).copied().unwrap_or("left");
        out.push_str(
            r#"<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="EFEDF8"/></w:tcPr>"#,
        );
        out.push_str(&format!(
            r#"<w:p><w:pPr><w:jc w:val="{jc}"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">{}</w:t></w:r></w:p></w:tc>"#,
            xml_esc(&strip_inline_syntax(h))
        ));
    }
    out.push_str("</w:tr>");
    for row in rows {
        out.push_str("<w:tr>");
        for c in 0..cols {
            let cell = row.get(c).map(|s| s.as_str()).unwrap_or("");
            let jc = aligns.get(c).copied().unwrap_or("left");
            out.push_str("<w:tc>");
            out.push_str(&inline_paragraph(cell, "Normal", None, Some(jc)));
            out.push_str("</w:tc>");
        }
        out.push_str("</w:tr>");
    }
    out.push_str("</w:tbl>");
    out
}

fn code_paragraph(line: &str) -> String {
    format!(
        r#"<w:p><w:pPr><w:pStyle w:val="CodeBlock"/></w:pPr><w:r><w:t xml:space="preserve">{}</w:t></w:r></w:p>"#,
        xml_esc(line)
    )
}

fn inline_paragraph(
    text: &str,
    style: &str,
    indent_left: Option<u32>,
    align: Option<&str>,
) -> String {
    let ind = indent_left
        .map(|l| format!(r#"<w:ind w:left="{l}" w:hanging="220"/>"#))
        .unwrap_or_default();
    let jc = align
        .map(|a| format!(r#"<w:jc w:val="{a}"/>"#))
        .unwrap_or_default();
    let runs = parse_inline_runs(text);
    format!(r#"<w:p><w:pPr><w:pStyle w:val="{style}"/>{ind}{jc}</w:pPr>{runs}</w:p>"#)
}

#[allow(clippy::too_many_arguments)]
fn make_run(
    text: &str,
    bold: bool,
    italic: bool,
    strike: bool,
    code: bool,
    highlight: bool,
    color: Option<&str>,
    vert_align: Option<&str>,
) -> String {
    if text.is_empty() {
        return String::new();
    }
    let mut rpr = String::new();
    if bold {
        rpr.push_str("<w:b/>");
    }
    if italic {
        rpr.push_str("<w:i/>");
    }
    if strike {
        rpr.push_str("<w:strike/>");
    }
    if highlight {
        rpr.push_str(r#"<w:highlight w:val="yellow"/>"#);
    }
    if let Some(va) = vert_align {
        rpr.push_str(&format!(r#"<w:vertAlign w:val="{va}"/>"#));
    }
    if code {
        rpr.push_str(
            r#"<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F1EFEA"/><w:color w:val="5B4FC4"/>"#,
        );
    } else if let Some(col) = color {
        rpr.push_str(&format!(r#"<w:color w:val="{col}"/>"#));
    }
    let rpr_xml = if rpr.is_empty() {
        String::new()
    } else {
        format!("<w:rPr>{rpr}</w:rPr>")
    };
    format!(
        r#"<w:r>{rpr_xml}<w:t xml:space="preserve">{}</w:t></w:r>"#,
        xml_esc(text)
    )
}

fn parse_inline_runs(input: &str) -> String {
    let mut out = String::new();
    let mut i = 0;
    let bytes = input.as_bytes();
    let mut plain = String::new();

    let flush_plain = |plain: &mut String, out: &mut String| {
        if !plain.is_empty() {
            out.push_str(&make_run(plain, false, false, false, false, false, None, None));
            plain.clear();
        }
    };

    while i < input.len() {
        let rest = &input[i..];

        // Inline code `...`
        if bytes[i] == b'`' {
            if let Some(end) = rest[1..].find('`') {
                flush_plain(&mut plain, &mut out);
                out.push_str(&make_run(&rest[1..1 + end], false, false, false, true, false, None, None));
                i += end + 2;
                continue;
            }
        }

        // Footnote reference [^id]
        if rest.starts_with("[^") {
            if let Some(end) = rest[2..].find(']') {
                if end > 0 {
                    let id = &rest[2..2 + end];
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(
                        &format!("[{id}]"),
                        false,
                        false,
                        false,
                        false,
                        false,
                        Some("3F77C9"),
                        Some("superscript"),
                    ));
                    i += end + 3;
                    continue;
                }
            }
        }

        // Image ![alt](url) inline fallback
        if rest.starts_with("![") {
            if let Some(mid) = rest[2..].find("](") {
                let after = &rest[2 + mid + 2..];
                if let Some(close) = after.find(')') {
                    let alt = &rest[2..2 + mid];
                    flush_plain(&mut plain, &mut out);
                    let label = if alt.is_empty() {
                        crate::i18n::tr("[图片]", "[Image]").to_string()
                    } else {
                        format!("[{}: {alt}]", crate::i18n::tr("图片", "Image"))
                    };
                    out.push_str(&make_run(&label, false, true, false, false, false, Some("6D6C68"), None));
                    i += 2 + mid + 2 + close + 1;
                    continue;
                }
            }
        }

        // Link [label](url)
        if bytes[i] == b'[' {
            if let Some(mid) = rest[1..].find("](") {
                let after = &rest[1 + mid + 2..];
                if let Some(close) = after.find(')') {
                    let label = &rest[1..1 + mid];
                    let url = &after[..close];
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(label, false, false, false, false, false, Some("3F77C9"), None));
                    if !url.is_empty() && url != label {
                        out.push_str(&make_run(
                            &format!(" ({url})"),
                            false,
                            false,
                            false,
                            false,
                            false,
                            Some("7A7A7A"),
                            None,
                        ));
                    }
                    i += 1 + mid + 2 + close + 1;
                    continue;
                }
            }
        }

        // Highlight ==...==
        if rest.starts_with("==") {
            if let Some(end) = rest[2..].find("==") {
                if end > 0 {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(&rest[2..2 + end], false, false, false, false, true, None, None));
                    i += end + 4;
                    continue;
                }
            }
        }

        // Bold **...**
        if rest.starts_with("**") {
            if let Some(end) = rest[2..].find("**") {
                if end > 0 {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(&rest[2..2 + end], true, false, false, false, false, None, None));
                    i += end + 4;
                    continue;
                }
            }
        }

        // Strikethrough ~~...~~
        if rest.starts_with("~~") {
            if let Some(end) = rest[2..].find("~~") {
                if end > 0 {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(&rest[2..2 + end], false, false, true, false, false, None, None));
                    i += end + 4;
                    continue;
                }
            }
        }

        // Superscript ^...^
        if bytes[i] == b'^' {
            if let Some(end) = rest[1..].find('^') {
                if end > 0 && !rest[1..1 + end].contains(' ') {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(
                        &rest[1..1 + end],
                        false,
                        false,
                        false,
                        false,
                        false,
                        None,
                        Some("superscript"),
                    ));
                    i += end + 2;
                    continue;
                }
            }
        }

        // Subscript ~...~ (not ~~)
        if bytes[i] == b'~' && !rest.starts_with("~~") {
            if let Some(end) = rest[1..].find('~') {
                if end > 0 && !rest[1..1 + end].contains(' ') {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(
                        &rest[1..1 + end],
                        false,
                        false,
                        false,
                        false,
                        false,
                        None,
                        Some("subscript"),
                    ));
                    i += end + 2;
                    continue;
                }
            }
        }

        // Italic *...*
        if bytes[i] == b'*' && !rest.starts_with("**") {
            if let Some(end) = rest[1..].find('*') {
                if end > 0 && !rest[1..1 + end].starts_with(' ') {
                    flush_plain(&mut plain, &mut out);
                    out.push_str(&make_run(&rest[1..1 + end], false, true, false, false, false, None, None));
                    i += end + 2;
                    continue;
                }
            }
        }

        let ch = rest.chars().next().unwrap();
        plain.push(ch);
        i += ch.len_utf8();
    }

    flush_plain(&mut plain, &mut out);
    out
}

fn strip_inline_syntax(s: &str) -> String {
    s.replace("**", "")
        .replace("~~", "")
        .replace("==", "")
        .replace('`', "")
}

fn xml_esc(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_headings_tables_callouts_frontmatter_and_embedded_media() {
        let md = "---\ntitle: 测试\n---\n\n# 标题\n\n> [!TIP] 小技巧\n> 这是==高亮==与 `code` 与 H~2~O\n\n![图](img/a.png)\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\n| A | B |\n| :---: | ---: |\n| 1 | 2 |\n";
        let mut media = HashMap::new();
        media.insert(
            "img/a.png".to_string(),
            DocxMedia {
                bytes: vec![137, 80, 78, 71],
                ext: "png".into(),
                width_px: 400,
                height_px: 200,
            },
        );
        let mermaids = vec![DocxMedia {
            bytes: vec![137, 80, 78, 71],
            ext: "png".into(),
            width_px: 600,
            height_px: 300,
        }];
        let mut reg = MediaRegistry::new();
        let xml = render_markdown_body(md, &media, &mermaids, &mut reg);
        assert!(xml.contains("Heading1"));
        assert!(xml.contains("<w:highlight w:val=\"yellow\"/>"));
        assert!(xml.contains("subscript"));
        assert!(xml.contains("EFF8F4")); // TIP callout fill
        assert!(xml.contains("<w:drawing>"));
        assert_eq!(reg.items.len(), 2); // 1 local image + 1 mermaid png
    }
}
