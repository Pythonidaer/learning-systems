(function publishMarkdown() {
  "use strict";

  const allowed = new Set([
    "P",
    "BR",
    "STRONG",
    "EM",
    "DEL",
    "CODE",
    "PRE",
    "BLOCKQUOTE",
    "UL",
    "OL",
    "LI",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "HR",
    "TABLE",
    "THEAD",
    "TBODY",
    "TR",
    "TH",
    "TD",
    "A",
    "IMG",
  ]);

  function escapeHtml(value) {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function allowLink(node, href, entry) {
    const link = node;
    try {
      const base = `https://github.com/${entry.repository}/blob/${entry.commit}/`;
      const url = new URL(href, base);
      if (!["https:", "http:", "mailto:"].includes(url.protocol)) {
        return;
      }
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } catch {
      // An unreadable course link stays as text, without an href.
    }
  }

  function allowFigure(node, src, alt, entry) {
    const figure = node;
    // Only packaged source figures are rendered; no source HTML or arbitrary image URLs.
    const assetPath = String(src || "").replace(/^\.\//, "");
    const repositoryName = entry.repository.split("/")[1];
    if (entry.assetPaths?.includes(assetPath)) {
      figure.src = `content/assets/${repositoryName}/${assetPath}`;
      figure.alt = alt || "Course figure";
      figure.loading = "lazy";
      return;
    }
    figure.replaceWith(document.createTextNode(alt || "Image reference"));
  }

  function renderMarkdown(text, entry) {
    const template = document.createElement("template");
    const renderer = new marked.Renderer();
    renderer.html = (token) => escapeHtml(token.text);
    template.innerHTML = marked.parse(String(text || ""), {
      renderer,
      gfm: true,
    });
    [...template.content.querySelectorAll("*")].forEach((node) => {
      if (!allowed.has(node.tagName)) {
        node.replaceWith(document.createTextNode(node.textContent));
        return;
      }
      const href = node.getAttribute("href");
      const src = node.getAttribute("src");
      const alt = node.getAttribute("alt");
      [...node.attributes].forEach((attr) => node.removeAttribute(attr.name));
      if (node.tagName === "A" && href) {
        allowLink(node, href, entry);
      }
      if (node.tagName === "IMG") {
        allowFigure(node, src, alt, entry);
      }
    });
    return template.content;
  }

  window.LSMarkdown = renderMarkdown;
})();
