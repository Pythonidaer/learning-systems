const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const dataApi = require("../web/data");
const progressApi = require("../web/progress");

const root = path.resolve(__dirname, "..");
const catalog = JSON.parse(
  fs.readFileSync(path.join(root, "content/catalog.json")),
).collections;
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const wait = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

async function setup(hash = "") {
  const dom = new JSDOM(read("web/index.html"), {
    url: `https://studio.example/${hash}`,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.fetch = async (resourcePath) => ({
    ok: true,
    json: async () => JSON.parse(read(resourcePath)),
  });
  [
    "marked.umd.js",
    "data.js",
    "markdown.js",
    "progress.js",
    "storage.js",
    "app.js",
  ].forEach((fileName) => {
    window.eval(read(`web/${fileName}`));
  });
  await wait();
  return dom;
}

function byId(dom, id) {
  return dom.window.document.getElementById(id);
}

test("all courses preserve hierarchy, slide identifiers and valid assessments", () => {
  let lessons = 0;
  let slides = 0;
  let quizzes = 0;
  let questions = 0;
  catalog
    .filter((entry) => entry.status === "ready")
    .forEach((entry) => {
      const course = JSON.parse(read(entry.course));
      const lessonItems = dataApi.allLessons(course);
      const ids = lessonItems.map((item) => item.node.id);
      assert.equal(ids.length, new Set(ids).size, entry.slug);
      lessonItems.forEach(({ node }) => {
        if (node.type === "slides") {
          lessons += 1;
          slides += node.slides.length;
          assert.equal(
            new Set(node.slides.map((slide) => slide.id)).size,
            node.slides.length,
          );
          node.slides.forEach((slide) => {
            assert.equal(typeof slide.body, "string");
            assert.equal(typeof slide.title, "string");
          });
          return;
        }
        quizzes += 1;
        questions += node.questions.length;
        assert.equal(
          dataApi.scoreQuiz(
            node.questions,
            node.questions.map((question) => question.answer),
          ).score,
          100,
        );
      });
    });
  assert.deepEqual(
    { lessons, slides, quizzes, questions },
    { lessons: 1697, slides: 11237, quizzes: 127, questions: 647 },
  );
  assert.equal(catalog.filter((entry) => entry.status === "empty").length, 2);
  assert.equal(catalog[0].title, "TypeScript");
});

test("quiz scoring rejects unanswered questions and honors thresholds", () => {
  const questions = [
    { options: ["A", "B"], answer: 1 },
    { options: ["A", "B"], answer: 0 },
  ];
  assert.throws(() => dataApi.scoreQuiz(questions, []));
  assert.throws(() => dataApi.scoreQuiz(questions, [1, NaN]));
  assert.equal(dataApi.scoreQuiz(questions, [1, 1], 80).passed, false);
  assert.equal(dataApi.scoreQuiz(questions, [1, 1], 50).passed, true);
});

test("notes and completion are isolated by course and backups merge safely", () => {
  let raw;
  const storage = {
    getItem() {
      return raw;
    },
    setItem(key, value) {
      raw = value;
    },
  };
  const progress = progressApi.create(storage);
  progress.record("course-a", "start").notes = "Private note";
  progress.record("course-a", "start").completed = true;
  progress.save();
  assert.equal(progress.record("course-b", "start").notes, "");
  const restored = progressApi.create(storage);
  assert.equal(restored.record("course-a", "start").notes, "Private note");
  assert.throws(() => restored.import({ schemaVersion: 99 }));
  restored.import({
    schemaVersion: 1,
    courses: {
      "course-b": { records: { start: { notes: "Second course" } } },
    },
  });
  assert.equal(restored.record("course-a", "start").notes, "Private note");
  assert.equal(restored.record("course-b", "start").notes, "Second course");
  const attack = JSON.parse(
    '{"schemaVersion":1,"courses":{"__proto__":{"records":{"__proto__":{"notes":"x"}}}}}',
  );
  restored.import(attack);
  assert.equal({}.notes, undefined);
  let message = "";
  const denied = progressApi.create(
    {
      getItem() {
        return null;
      },
      setItem() {
        throw Error();
      },
    },
    (note) => {
      message = note;
    },
  );
  denied.record("a", "b").notes = "Still exportable";
  assert.equal(denied.save(), false);
  assert.match(message, /backup/);
  assert.match(denied.export(), /Still exportable/);
});

test("completion is gated on all slides; notes survive navigation and reload", async () => {
  const dom = await setup("#course=clean-code&lesson=ch02-overview&slide=1");
  const { window } = dom;
  assert.equal(byId(dom, "slide-title").textContent, "What you will learn");
  assert.equal(byId(dom, "complete").disabled, true);
  byId(dom, "notes").value = "My observation";
  byId(dom, "notes").dispatchEvent(new window.Event("input"));
  byId(dom, "next").click();
  assert.equal(byId(dom, "complete").disabled, false);
  byId(dom, "complete").click();
  assert.equal(byId(dom, "complete").textContent, "Lesson complete");
  assert.match(window.localStorage.getItem(progressApi.KEY), /My observation/);
  byId(dom, "previous").click();
  assert.equal(byId(dom, "notes").value, "My observation");
  assert.equal(byId(dom, "previous").disabled, true);
  dom.window.close();
});

test("nested navigation, search, deep links and empty collections work", async () => {
  const dom = await setup("#course=clean-code&lesson=ch02-overview");
  const { window } = dom;
  const course = JSON.parse(read("content/courses/clean-code.json"));
  const nested = dataApi
    .allLessons(course)
    .find((item) => item.parents.length > 1 && item.node.type === "slides");
  assert.ok(nested);
  byId(dom, "lesson-search").value = nested.node.title;
  byId(dom, "lesson-search").dispatchEvent(new window.Event("input"));
  assert.ok(byId(dom, "tree").textContent.includes(nested.node.title));
  window.document.querySelector(`[data-node="${nested.node.id}"]`).click();
  assert.equal(byId(dom, "detail-title").textContent, nested.node.title);
  assert.ok(window.location.hash.includes(encodeURIComponent(nested.node.id)));
  byId(dom, "course").value = "learning-design";
  byId(dom, "course").dispatchEvent(new window.Event("change"));
  await wait();
  assert.match(byId(dom, "loading").textContent, /no lessons yet/);
  assert.equal(byId(dom, "learner").hidden, true);
  byId(dom, "course").value = "nextjs";
  byId(dom, "course").dispatchEvent(new window.Event("change"));
  await wait();
  assert.equal(byId(dom, "learner").hidden, false);
  assert.match(byId(dom, "sidebar-info").textContent, /503 lessons/);
  dom.window.close();
});

test("quiz answers produce scored feedback and save attempts", async () => {
  const entry = catalog.find((item) => item.slug === "json");
  const course = JSON.parse(read(entry.course));
  const quiz = dataApi
    .allLessons(course)
    .find((item) => item.node.type === "quiz").node;
  const dom = await setup(`#course=json&lesson=${quiz.id}`);
  const { window } = dom;
  assert.equal(byId(dom, "quiz-panel").hidden, false);
  quiz.questions.forEach((question, index) => {
    window.document.querySelector(
      `input[name="question-${index}"][value="${question.answer}"]`,
    ).checked = true;
  });
  byId(dom, "quiz-form").dispatchEvent(
    new window.Event("submit", { cancelable: true }),
  );
  assert.match(byId(dom, "quiz-result").textContent, /100%/);
  assert.match(byId(dom, "quiz-result").textContent, /Correct answer/);
  assert.match(byId(dom, "completion-hint").textContent, /passed/);
  const saved = JSON.parse(window.localStorage.getItem(progressApi.KEY));
  assert.equal(saved.courses[course.id].records[quiz.id].attempts.length, 1);
  dom.window.close();
});

test("markdown rejects scripts, event handlers and unsafe links; preserves code and packaged figures", async () => {
  const dom = await setup();
  const { window } = dom;
  const entry = catalog.find((item) => item.slug === "clean-code");
  const box = window.document.createElement("div");
  box.append(
    window.LSMarkdown(
      '<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n![x](https://evil.example/pixel.png)\n\n```js\nconst x = "<img onerror=bad>";\n```\n\n![Figure](assets/figures/pdf-035-1.png)',
      entry,
    ),
  );
  assert.equal(box.querySelector("script"), null);
  assert.equal(box.querySelector("[onerror]"), null);
  assert.equal(box.querySelector('a[href^="javascript:"]'), null);
  assert.equal(box.querySelectorAll("img").length, 1);
  assert.match(
    box.querySelector("img").src,
    /content\/assets\/clean-code-lms\/assets\/figures/,
  );
  assert.match(box.querySelector("code").textContent, /<img onerror=bad>/);
  // Source content from every collection passes through the safe renderer.
  catalog
    .filter((courseEntry) => courseEntry.status === "ready")
    .forEach((courseEntry) => {
      const course = JSON.parse(read(courseEntry.course));
      dataApi
        .allLessons(course)
        .filter((item) => item.node.type === "slides")
        .filter((_, index) => index % 17 === 0)
        .forEach(({ node }) => {
          node.slides.forEach((slide) => {
            box.replaceChildren(window.LSMarkdown(slide.body, courseEntry));
            assert.equal(
              box.querySelector("script,iframe,object,[onclick],[onerror]"),
              null,
            );
          });
        });
    });
  dom.window.close();
});

test("course fetch races cannot replace a newer collection", async () => {
  const dom = await setup();
  const { window } = dom;
  let resolveReact;
  window.fetch = async (resourcePath) => {
    if (!resourcePath.includes("/react.json")) {
      return {
        ok: true,
        json: async () => JSON.parse(read(resourcePath)),
      };
    }
    return new Promise((resolve) => {
      resolveReact = () => {
        resolve({
          ok: true,
          json: async () => JSON.parse(read(resourcePath)),
        });
      };
    });
  };
  byId(dom, "course").value = "react";
  byId(dom, "course").dispatchEvent(new window.Event("change"));
  byId(dom, "course").value = "json";
  byId(dom, "course").dispatchEvent(new window.Event("change"));
  await wait();
  resolveReact();
  await wait();
  assert.match(byId(dom, "breadcrumb").textContent, /JSON/);
  assert.equal(byId(dom, "course").value, "json");
  dom.window.close();
});

test("device review keeps the selected frame size when the script loads", () => {
  const dom = new JSDOM(read("web/responsive.html"), {
    url: "https://studio.example/responsive.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  function FakeResizeObserver() {}
  FakeResizeObserver.prototype.observe = () => {};
  window.ResizeObserver = FakeResizeObserver;
  window.eval(read("web/responsive.js"));
  const frame = window.document.querySelector("iframe");
  assert.equal(frame.style.width, "1440px");
  assert.equal(frame.style.height, "960px");
  const phone = window.document.querySelector('button[data-width="390"]');
  phone.click();
  assert.equal(phone.getAttribute("aria-pressed"), "true");
  assert.equal(frame.style.width, "390px");
  assert.equal(
    window.document
      .querySelector('button[data-width="1440"]')
      .getAttribute("aria-pressed"),
    "false",
  );
  dom.window.close();
});
