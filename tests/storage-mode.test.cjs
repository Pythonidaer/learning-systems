const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const wait = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function domFor(mode) {
  const dom = new JSDOM(read("web/index.html"), {
    url:
      mode === "sqlite"
        ? "https://studio.example/#course=json&lesson=start&slide=1"
        : "https://studio.example/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  if (mode === "sqlite") {
    window.learningSystemsMode = "sqlite";
  }
  return dom;
}

function loadScripts(dom) {
  [
    "marked.umd.js",
    "data.js",
    "markdown.js",
    "progress.js",
    "storage.js",
    "app.js",
  ].forEach((fileName) => {
    dom.window.eval(read(`web/${fileName}`));
  });
}

test("static mode keeps using browser storage", async () => {
  const dom = domFor("browser");
  const requested = [];
  dom.window.fetch = async (resourcePath) => {
    requested.push(String(resourcePath));
    return {
      ok: true,
      json: async () => JSON.parse(read(resourcePath)),
    };
  };
  loadScripts(dom);
  await wait();
  assert.ok(requested.includes("content/catalog.json"));
  assert.equal(
    requested.some((resourcePath) => resourcePath.startsWith("/api/")),
    false,
  );
  assert.equal(read("web/index.html").includes("learningSystemsMode"), false);
  dom.window.close();
});

test("sqlite mode shows a database error instead of saving to the browser", async () => {
  const dom = domFor("sqlite");
  dom.window.fetch = async () => {
    throw Error("offline");
  };
  loadScripts(dom);
  await wait();
  assert.match(
    dom.window.document.getElementById("loading").textContent,
    /local database/,
  );
  assert.equal(
    dom.window.localStorage.getItem("learning-systems-progress-v1"),
    null,
  );
  dom.window.close();
});

test("sqlite mode reads the API and reports a failed save", async () => {
  const dom = domFor("sqlite");
  const { window } = dom;
  const writes = [];
  const catalog = JSON.parse(read("content/catalog.json"));
  const entry = catalog.collections.find((item) => item.slug === "json");
  const course = JSON.parse(read(entry.course));
  window.fetch = async (resourcePath, options = {}) => {
    const target = String(resourcePath);
    if (target === "/api/progress" && options.method === "PUT") {
      writes.push(options.body);
      return {
        ok: false,
        json: async () => ({ error: "Database is read only." }),
      };
    }
    if (target === "/api/progress") {
      return {
        ok: true,
        json: async () => ({ schemaVersion: 1, courses: {} }),
      };
    }
    if (target === "/api/catalog") {
      return { ok: true, json: async () => catalog };
    }
    if (target === "/api/courses/json") {
      return { ok: true, json: async () => course };
    }
    throw Error(`Unexpected request ${target}`);
  };
  loadScripts(dom);
  await wait();
  await wait();
  assert.equal(window.document.getElementById("learner").hidden, false);
  const notes = window.document.getElementById("notes");
  notes.value = "Keep this in SQLite";
  notes.dispatchEvent(new window.Event("input"));
  await wait();
  assert.ok(writes.length >= 1);
  assert.match(writes.at(-1), /Keep this in SQLite/);
  assert.match(
    window.document.getElementById("save-status").textContent,
    /read only/,
  );
  assert.equal(
    window.localStorage.getItem("learning-systems-progress-v1"),
    null,
  );
  dom.window.close();
});
