(function startStudio() {
  "use strict";

  const dataApi = LSData;
  const cache = new Map();
  let catalog = [];
  let entry = null;
  let course = null;
  let items = [];
  let active = null;
  let slide = 0;
  let loadId = 0;
  let filter = "All";
  let storageError = "";

  function byId(id) {
    return document.getElementById(id);
  }

  function element(tag, attrs, text) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([name, value]) => {
      if (name === "class") {
        node.className = value;
        return;
      }
      node.setAttribute(name, value);
    });
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function classNames(parts) {
    return parts.filter(Boolean).join(" ");
  }

  let render;
  let renderQuiz;
  let renderSlide;
  let openLesson;
  let loadCourse;
  let progress;

  function onStorageError(message) {
    storageError = message;
    const status = byId("save-status");
    if (status) {
      status.textContent = message;
    }
  }

  function describeLocalMode() {
    if (window.learningSystemsMode !== "sqlite") {
      return;
    }
    const notesHint = byId("notes-hint");
    if (notesHint) {
      notesHint.textContent = "· saved in the local database";
    }
    const intro = byId("workspace-intro");
    if (intro) {
      intro.textContent =
        "Progress and notes are saved in the local database on this computer. Download a backup to move them. This studio cannot read progress stored in another website's browser.";
    }
  }

  function record(node = active) {
    return progress.record(course.id, node.id);
  }

  function save() {
    if (!course) {
      return;
    }
    const courseState = progress.course(course.id);
    courseState.last = active?.id || "";
    courseState.slide = slide;
    const saved = progress.save();
    if (saved === false) {
      byId("save-status").textContent = storageError;
      return;
    }
    if (saved && typeof saved.then === "function") {
      saved.then((ok) => {
        if (ok === false) {
          byId("save-status").textContent = storageError;
        }
      });
      return;
    }
    byId("save-status").textContent = storageError;
  }

  function writeHash(hash, push) {
    if (window.window.location.hash === hash) {
      return;
    }
    const method = push ? "pushState" : "replaceState";
    window.history[method](null, "", hash);
  }

  function setRoute(push = false) {
    writeHash(dataApi.route(entry.slug, active.id, slide), push);
  }

  function headingFocus() {
    const heading =
      active.type === "quiz" ? byId("quiz-title") : byId("slide-title");
    heading.focus({ preventScroll: true });
  }

  function unlockAll() {
    return course.settings?.unlockAll !== false;
  }

  function locked(node) {
    if (unlockAll()) {
      return false;
    }
    const required = items.filter(
      (item) => item.node.type === "slides" && !item.node.optional,
    );
    if (node === course.finalQuiz && course.settings?.requireLessons) {
      return required.some((item) => !record(item.node).completed);
    }
    if (!course.settings?.sequential) {
      return false;
    }
    const index = items.findIndex((item) => item.node.id === node.id);
    return items
      .slice(0, index)
      .some((item) => !item.node.optional && !record(item.node).completed);
  }

  function announce(text) {
    byId("announce").textContent = text;
  }

  function closeMenu() {
    const sidebar = byId("sidebar");
    const wasOpen = sidebar.classList.contains("open");
    sidebar.classList.remove("open");
    byId("menu").setAttribute("aria-expanded", "false");
    byId("nav-overlay").hidden = true;
    byId("main").inert = false;
    if (wasOpen && window.innerWidth <= 760) {
      byId("menu").focus();
    }
  }

  function toggleMenu() {
    if (byId("sidebar").classList.contains("open")) {
      closeMenu();
      return;
    }
    byId("sidebar").classList.add("open");
    byId("menu").setAttribute("aria-expanded", "true");
    byId("nav-overlay").hidden = false;
    byId("main").inert = true;
    byId("menu").focus({ preventScroll: true });
  }

  function updateProgress() {
    if (!course) {
      return;
    }
    const lessons = items.filter((item) => item.node.type === "slides");
    const complete = lessons.filter(
      (item) => record(item.node).completed,
    ).length;
    const percent = lessons.length
      ? Math.round((complete / lessons.length) * 100)
      : 0;
    byId("progress-text").textContent =
      `${complete} of ${lessons.length} lessons complete`;
    byId("percentage").textContent = `${percent}%`;
    byId("progress-bar").style.width = `${percent}%`;
  }

  function revealSelected() {
    const current = byId("tree").querySelector("[aria-current=page]");
    if (!current) {
      return;
    }
    const sidebar = byId("sidebar");
    const currentTop = current.getBoundingClientRect().top;
    const sidebarTop = sidebar.getBoundingClientRect().top;
    const offset = Math.min(330, sidebar.clientHeight * 0.45);
    sidebar.scrollTop += currentTop - sidebarTop - offset;
  }

  function lessonTag(node) {
    if (node.optional) {
      return "OPTIONAL";
    }
    if (node.type === "quiz") {
      return "ASSESSMENT";
    }
    return "LESSON";
  }

  function showEmptyCollection(selected, push) {
    course = null;
    active = null;
    byId("progress-text").textContent = "No course content";
    byId("percentage").textContent = "";
    byId("progress-bar").style.width = "0";
    byId("sidebar-info").textContent =
      "Source repository was empty at migration.";
    byId("loading").textContent =
      `${selected.title} has no lessons yet. Its source repository was empty when imported.`;
    writeHash(`#${new URLSearchParams({ course: selected.slug })}`, push);
  }

  function showCourseFailure(selected, nodeId, requestedSlide) {
    course = null;
    active = null;
    const failure =
      window.learningSystemsMode === "sqlite"
        ? "This course could not be read from the local database. Browser storage was not used."
        : "This course could not be loaded. Please try again.";
    byId("loading").replaceChildren(
      element("p", {}, failure),
      element("button", { id: "retry-course" }, "Try again"),
    );
    byId("retry-course").onclick = () =>
      loadCourse(selected.slug, nodeId, requestedSlide);
    byId("sidebar-info").textContent = "Course unavailable";
  }

  function slideFromRequest(requestedSlide, state) {
    if (active.type !== "slides") {
      return 0;
    }
    const stored = active.id === state.last ? state.slide : 0;
    const requested = requestedSlide ?? stored;
    return Math.max(0, Math.min(active.slides.length - 1, requested));
  }

  function rememberMissingParents() {
    const state = progress.course(course.id);
    const { parents } = items.find((item) => item.node.id === active.id);
    parents.forEach((parent) => {
      if (!Object.hasOwn(state.outline, parent.id)) {
        state.outline[parent.id] = true;
      }
    });
  }

  async function readCourse(selected) {
    const cached = cache.get(selected.slug);
    if (cached) {
      return cached;
    }
    const response = await fetch(LSStorage.courseUrl(selected));
    if (!response.ok) {
      throw Error("Course request failed.");
    }
    const data = await response.json();
    cache.set(selected.slug, data);
    return data;
  }

  function appendLessonLabels(button, node) {
    if (node.optional) {
      button.append(element("span", { class: "optional-label" }, "Optional"));
    }
    if (record(node).completed) {
      button.append(element("span", { class: "completed-label" }, "Complete"));
    }
    if (node.type === "quiz") {
      button.append(element("span", { class: "quiz-label" }, "Quiz"));
    }
  }

  function lessonButton(node, className) {
    const button = element(
      "button",
      {
        class: className,
        "data-node": node.id,
      },
      node.title,
    );
    appendLessonLabels(button, node);
    if (node.id === active.id) {
      button.setAttribute("aria-current", "page");
    }
    button.disabled = locked(node);
    button.onclick = () => openLesson(node);
    return button;
  }

  function sectionMatches(node, query) {
    const titleMatches = node.title.toLowerCase().includes(query);
    const childMatches = (node.children || []).some((child) =>
      sectionMatches(child, query),
    );
    return titleMatches || childMatches;
  }

  function sectionBranch(nodes, query, parentMatch) {
    const state = progress.course(course.id);
    const fragment = document.createDocumentFragment();
    nodes.forEach((node) => {
      const included = !query || parentMatch || sectionMatches(node, query);
      if (!included) {
        return;
      }
      if (node.type === "section") {
        const details = element("details", { "data-section": node.id });
        const titleMatches = node.title.toLowerCase().includes(query);
        details.open = Boolean(query) || state.outline[node.id] === true;
        details.append(element("summary", {}, node.title));
        const nested = element("div", { class: "tree-children" });
        nested.append(
          sectionBranch(node.children, query, parentMatch || titleMatches),
        );
        details.append(nested);
        details.addEventListener("toggle", () => {
          if (query) {
            return;
          }
          state.outline[node.id] = details.open;
          progress.save();
        });
        fragment.append(details);
        return;
      }
      const button = lessonButton(
        node,
        classNames([
          "lesson-link",
          node.id === active.id && "active",
          record(node).completed && "done",
        ]),
      );
      fragment.append(button);
    });
    return fragment;
  }

  function countVisibleLessons(root) {
    return root.querySelectorAll(".lesson-link").length;
  }

  function renderTree() {
    if (!course) {
      return;
    }
    updateProgress();
    const query = byId("lesson-search").value.trim().toLowerCase();
    const tree = byId("tree");
    tree.replaceChildren(sectionBranch(course.sections, query, false));
    const { finalQuiz } = course;
    const finalMatches =
      finalQuiz && (!query || finalQuiz.title.toLowerCase().includes(query));
    if (finalMatches) {
      const button = element(
        "button",
        {
          class: classNames([
            "lesson-link final-quiz",
            finalQuiz.id === active.id && "active",
          ]),
        },
        finalQuiz.title,
      );
      button.disabled = locked(finalQuiz);
      if (finalQuiz.id === active.id) {
        button.setAttribute("aria-current", "page");
      }
      button.onclick = () => openLesson(finalQuiz);
      tree.append(button);
    }
    if (!countVisibleLessons(tree)) {
      tree.append(
        element("p", { class: "muted" }, "No lessons match your search."),
      );
    }
  }

  function expandParents(node) {
    const state = progress.course(course.id);
    const { parents } = items.find((item) => item.node.id === node.id);
    parents.forEach((parent) => {
      state.outline[parent.id] = true;
    });
  }

  openLesson = function openSelectedLesson(node) {
    if (locked(node)) {
      return;
    }
    active = node;
    slide = 0;
    expandParents(node);
    renderTree();
    render();
    setRoute(true);
    closeMenu();
    window.scrollTo({ top: 0 });
    headingFocus();
  };

  function detailSummary() {
    const objectives = active.objectives || [];
    const detail = byId("detail-text");
    detail.replaceChildren();
    if (objectives.length) {
      const list = element("ul");
      objectives.forEach((objective) => {
        list.append(element("li", {}, objective));
      });
      detail.append(list);
      return;
    }
    if (active.type !== "slides") {
      return;
    }
    const minutes = active.minutes ? ` · About ${active.minutes} minutes` : "";
    detail.textContent = `${active.slides.length} slides${minutes}`;
  }

  function uniqueSources(item) {
    const sources = [
      ...item.parents.flatMap((parent) => parent.sources || []),
      ...(active.sources || []),
    ].filter((source) => source && source.url);
    return [...new Map(sources.map((source) => [source.url, source])).values()];
  }

  function appendSourceLink(source) {
    let url;
    try {
      url = new URL(source.url);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      return;
    }
    const link = element(
      "a",
      { href: url.href, target: "_blank", rel: "noopener noreferrer" },
      source.title || source.url,
    );
    const paragraph = element("p");
    paragraph.append(link);
    byId("source-links").append(paragraph);
  }

  function renderSources(item) {
    const sources = uniqueSources(item);
    byId("sources").hidden = !sources.length;
    byId("source-links").replaceChildren();
    sources.forEach(appendSourceLink);
  }

  function quizHint(progressRecord) {
    if (progressRecord.completed) {
      return "Assessment passed.";
    }
    return "Submit your answers to check your understanding.";
  }

  render = function renderLesson() {
    const item = items.find((lesson) => lesson.node.id === active.id);
    const progressRecord = record();
    const index = items.findIndex((lesson) => lesson.node.id === active.id);
    const following = items[index + 1];
    const atEnd = index === items.length - 1;
    byId("breadcrumb").textContent = [
      entry.title,
      ...item.parents.map((parent) => parent.title),
    ].join(" / ");
    byId("lesson-tag").textContent = lessonTag(active);
    byId("detail-title").textContent = active.title;
    detailSummary();
    byId("next-lesson").disabled = atEnd || locked(following?.node || active);
    renderSources(item);
    const isQuiz = active.type === "quiz";
    byId("slide-panel").hidden = isQuiz;
    byId("quiz-panel").hidden = !isQuiz;
    byId("complete").hidden = isQuiz;
    byId("completion-hint").textContent = isQuiz
      ? quizHint(progressRecord)
      : "";
    if (isQuiz) {
      renderQuiz();
    } else {
      renderSlide();
    }
    byId("notes").value = progressRecord.notes;
    save();
  };

  function slideHint(progressRecord, viewed) {
    if (progressRecord.completed) {
      return "You have completed this lesson.";
    }
    if (viewed === active.slides.length) {
      return "All slides viewed. Ready when you are.";
    }
    return `${viewed} of ${active.slides.length} slides viewed. View every slide to complete.`;
  }

  function renderDots() {
    const dotCount = Math.min(active.slides.length, 8);
    const currentDot = Math.floor((slide / active.slides.length) * dotCount);
    const dots = byId("dots");
    dots.replaceChildren();
    Array.from({ length: dotCount }).forEach((_, index) => {
      dots.append(
        element("span", {
          class: classNames(["dot", index === currentDot && "current"]),
        }),
      );
    });
  }

  renderSlide = function renderCurrentSlide() {
    const progressRecord = record();
    const current = active.slides[slide];
    if (!progressRecord.seen.includes(current.id)) {
      progressRecord.seen.push(current.id);
    }
    byId("slide-kicker").textContent = active.title;
    byId("slide-title").textContent = current.title;
    byId("slide-body").replaceChildren(LSMarkdown(current.body, entry));
    // Decorative geometry appears only beside short slides, leaving code and figures full width.
    const complex =
      current.body.length > 320 ||
      current.body.includes("```") ||
      current.body.includes("![");
    byId("slide-panel").classList.toggle("content-slide", complex);
    byId("art").classList.toggle("code-art", slide % 2 === 1);
    byId("slide-count").textContent =
      `Slide ${slide + 1} of ${active.slides.length}`;
    renderDots();
    byId("previous").disabled = slide === 0;
    byId("next").disabled = slide === active.slides.length - 1;
    const viewed = active.slides.filter((item) =>
      progressRecord.seen.includes(item.id),
    ).length;
    byId("complete").disabled =
      progressRecord.completed || viewed < active.slides.length;
    byId("complete").textContent = progressRecord.completed
      ? "Lesson complete"
      : "Mark lesson complete";
    byId("completion-hint").textContent = slideHint(progressRecord, viewed);
  };

  function appendQuizFeedback(result, questions, answers) {
    const feedback = element("div", { class: "quiz-feedback" });
    feedback.append(
      element(
        "h2",
        {},
        result.passed ? "Assessment passed" : "Review your answers",
      ),
    );
    questions.forEach((question, index) => {
      const box = element("div");
      const verdict = answers[index] === question.answer ? "Correct" : "Review";
      box.append(
        element("h3", {}, `${index + 1}. ${verdict}`),
        element("p", {}, question.prompt),
        element("p", {}, `Your answer: ${question.options[answers[index]]}`),
        element(
          "p",
          {},
          `Correct answer: ${question.options[question.answer]}`,
        ),
        element("p", {}, question.explanation || ""),
      );
      feedback.append(box);
    });
    byId("quiz-result").append(feedback);
  }

  renderQuiz = function renderCurrentQuiz() {
    const node = active;
    const progressRecord = record();
    const latest = progressRecord.attempts.at(-1);
    const pass = course.settings?.passScore ?? 80;
    const retakes = course.settings?.allowRetakes !== false;
    const attemptLabel =
      progressRecord.attempts.length === 1 ? "attempt" : "attempts";
    const retakeLabel = retakes
      ? "Retakes are available."
      : "One attempt per course in this browser.";
    byId("quiz-title").textContent = node.title;
    byId("quiz-description").textContent =
      `Passing score: ${pass}%. ${retakeLabel}`;
    byId("quiz-result").replaceChildren();
    if (latest) {
      const outcome = latest.passed ? "Passed" : "Review needed";
      byId("quiz-result").append(
        element(
          "p",
          {},
          `Latest score: ${latest.score}% · ${outcome} · ${progressRecord.attempts.length} ${attemptLabel}`,
        ),
      );
    }
    const form = byId("quiz-form");
    form.replaceChildren();
    if (latest && !retakes) {
      return;
    }
    if (!node.questions.length) {
      form.append(element("p", {}, "This assessment has no questions."));
      return;
    }
    node.questions.forEach((question, index) => {
      const field = element("fieldset");
      field.append(element("legend", {}, `${index + 1}. ${question.prompt}`));
      question.options.forEach((choice, choiceIndex) => {
        const label = element("label", { class: "quiz-choice" });
        const input = element("input", {
          type: "radio",
          name: `question-${index}`,
          value: String(choiceIndex),
          required: "",
        });
        label.append(input, element("span", {}, choice));
        field.append(label);
      });
      form.append(field);
    });
    form.append(
      element(
        "button",
        { type: "submit", class: "primary" },
        "Submit assessment",
      ),
    );
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!form.reportValidity()) {
        return;
      }
      const answers = node.questions.map((_, index) =>
        Number(new FormData(form).get(`question-${index}`)),
      );
      const result = dataApi.scoreQuiz(node.questions, answers, pass);
      progressRecord.attempts.push({
        ...result,
        at: new Date().toISOString(),
      });
      progressRecord.completed = progressRecord.completed || result.passed;
      save();
      renderTree();
      renderQuiz();
      appendQuizFeedback(result, node.questions, answers);
      byId("completion-hint").textContent = progressRecord.completed
        ? "Assessment passed."
        : "Review the feedback and try again.";
      announce(`Assessment submitted. ${result.score}%.`);
      byId("quiz-result").scrollIntoView({ block: "start" });
    };
  };

  function changeSlide(delta) {
    if (!active || active.type !== "slides") {
      return;
    }
    const next = Math.max(0, Math.min(active.slides.length - 1, slide + delta));
    if (next === slide) {
      return;
    }
    slide = next;
    renderSlide();
    save();
    setRoute();
    headingFocus();
    announce(`Slide ${slide + 1} of ${active.slides.length}`);
  }

  function renderLibrary() {
    const cards = byId("cards");
    cards.replaceChildren();
    catalog
      .filter(
        (courseEntry) => filter === "All" || courseEntry.category === filter,
      )
      .forEach((courseEntry) => {
        const button = element("button", {
          class: classNames([
            "course-card",
            courseEntry.status === "empty" && "empty-card",
          ]),
        });
        const summary =
          courseEntry.status === "empty"
            ? "No source content yet"
            : `${courseEntry.counts.lessons.toLocaleString()} lessons · ${courseEntry.category}`;
        button.append(
          element("strong", {}, courseEntry.title),
          element("span", {}, summary),
        );
        button.onclick = () => {
          byId("library-dialog").close();
          loadCourse(courseEntry.slug, null, null, true);
        };
        cards.append(button);
      });
  }

  function download(name, text, type = "application/json") {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = element("a", { href: url, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function quizReportRows() {
    return items
      .filter((item) => item.node.type === "quiz")
      .map(({ node }) => {
        const progressRecord = record(node);
        const best = progressRecord.attempts.length
          ? `${Math.max(...progressRecord.attempts.map((attempt) => attempt.score))}%`
          : "Not attempted";
        return [node.title, String(progressRecord.attempts.length), best];
      });
  }

  function renderWorkspace() {
    byId("workspace-status").textContent = "";
    byId("report-title").textContent = entry
      ? `${entry.title} progress`
      : "Course progress";
    const report = byId("report");
    report.replaceChildren();
    if (course) {
      const completed = items.filter(
        (item) => record(item.node).completed,
      ).length;
      report.append(
        element(
          "p",
          {},
          `${completed} of ${items.length} lessons and assessments completed.`,
        ),
      );
      const table = element("table");
      const head = element("tr");
      ["Assessment", "Attempts", "Best score"].forEach((label) => {
        head.append(element("th", { scope: "col" }, label));
      });
      const thead = element("thead");
      thead.append(head);
      const tbody = element("tbody");
      quizReportRows().forEach((cells) => {
        const row = element("tr");
        cells.forEach((cell) => row.append(element("td", {}, cell)));
        tbody.append(row);
      });
      table.append(thead, tbody);
      const wrap = element("div", { class: "table-scroll" });
      wrap.append(table);
      report.append(wrap);
    }
    byId("export-report").disabled = !course;
    byId("copy-course").disabled = !course;
    const provenance = byId("provenance");
    provenance.replaceChildren();
    catalog.forEach((courseEntry) => {
      const paragraph = element("p");
      paragraph.append(document.createTextNode(`${courseEntry.title} · `));
      paragraph.append(
        element(
          "a",
          {
            href: `https://github.com/${courseEntry.repository}`,
            target: "_blank",
            rel: "noopener noreferrer",
          },
          courseEntry.status === "empty"
            ? "Empty source repository"
            : "Source repository",
        ),
      );
      if (courseEntry.status !== "empty") {
        paragraph.append(
          document.createTextNode(` · ${courseEntry.commit.slice(0, 7)}`),
        );
        (courseEntry.notices || []).forEach((notice) => {
          paragraph.append(
            document.createTextNode(" · "),
            element(
              "a",
              { href: notice, target: "_blank", rel: "noopener noreferrer" },
              "Source notice",
            ),
          );
        });
      }
      provenance.append(paragraph);
    });
  }

  function appendQuestions(parts, questions) {
    questions.forEach((question) => {
      const choices = question.options.map(
        (option, index) => `${index + 1}. ${option}`,
      );
      parts.push(
        question.prompt,
        ...choices,
        `Correct answer: ${question.options[question.answer]}`,
        question.explanation || "",
      );
    });
  }

  function appendCourseNodes(parts, nodes, depth) {
    nodes.forEach((node) => {
      const level = Math.min(depth + 1, 6);
      parts.push(`${"#".repeat(level)} ${node.title}`);
      if (node.children) {
        appendCourseNodes(parts, node.children, depth + 1);
      }
      (node.slides || []).forEach((item) => {
        parts.push(item.title, item.body);
      });
      appendQuestions(parts, node.questions || []);
    });
  }

  function courseText() {
    const parts = [course.title, course.description];
    appendCourseNodes(parts, course.sections, 1);
    if (course.finalQuiz) {
      appendCourseNodes(parts, [course.finalQuiz], 1);
    }
    return parts.join("\n\n");
  }

  function applyLoadedCourse(data, nodeId, requestedSlide, push) {
    course = data;
    items = dataApi.allLessons(course);
    const state = progress.course(course.id);
    const match =
      items.find((item) => item.node.id === nodeId) ||
      items.find((item) => item.node.id === state.last) ||
      items[0];
    active = match.node;
    if (locked(active)) {
      active = items.find((item) => !locked(item.node)).node;
    }
    slide = slideFromRequest(requestedSlide, state);
    rememberMissingParents();
    byId("loading").hidden = true;
    byId("learner").hidden = false;
    byId("sidebar-info").replaceChildren(
      element(
        "span",
        {},
        `${entry.counts.lessons.toLocaleString()} lessons · ${entry.counts.slides.toLocaleString()} slides`,
      ),
    );
    renderTree();
    render();
    revealSelected();
    setRoute(push);
  }

  loadCourse = async function loadSelectedCourse(
    slug,
    nodeId = null,
    requestedSlide = null,
    push = false,
  ) {
    loadId += 1;
    const token = loadId;
    entry =
      catalog.find((courseEntry) => courseEntry.slug === slug) ||
      catalog.find((courseEntry) => courseEntry.slug === "clean-code");
    const selected = entry;
    byId("course").value = entry.slug;
    byId("loading").hidden = false;
    byId("loading").replaceChildren(
      document.createTextNode(`Loading ${entry.title}…`),
    );
    byId("learner").hidden = true;
    byId("tree").replaceChildren();
    byId("lesson-search").value = "";
    closeMenu();
    if (entry.status === "empty") {
      showEmptyCollection(selected, push);
      return;
    }
    try {
      const data = await readCourse(selected);
      if (token !== loadId) {
        return;
      }
      applyLoadedCourse(data, nodeId, requestedSlide, push);
    } catch {
      if (token !== loadId) {
        return;
      }
      showCourseFailure(selected, nodeId, requestedSlide);
    }
  };

  function markComplete() {
    const unfinished =
      active.type !== "slides" ||
      active.slides.some((item) => !record().seen.includes(item.id));
    if (unfinished) {
      return;
    }
    record().completed = true;
    save();
    renderTree();
    renderSlide();
    announce("Lesson complete.");
  }

  function openNextLesson() {
    const index = items.findIndex((item) => item.node.id === active.id);
    const following = items[index + 1];
    if (following) {
      openLesson(following.node);
    }
  }

  function saveNotes(event) {
    if (!active) {
      return;
    }
    record().notes = event.target.value.slice(0, 20000);
    save();
  }

  function openLibrary() {
    closeMenu();
    byId("library-dialog").showModal();
  }

  function openWorkspace() {
    closeMenu();
    renderWorkspace();
    byId("workspace-dialog").showModal();
  }

  function bindFilters() {
    document.querySelectorAll("[data-filter]").forEach((button) => {
      const control = button;
      control.onclick = () => {
        filter = button.dataset.filter;
        document.querySelectorAll("[data-filter]").forEach((item) => {
          item.setAttribute("aria-pressed", String(item === button));
        });
        renderLibrary();
      };
    });
  }

  function csvCell(value) {
    const escaped = String(value)
      .replace(/^\s*[=+@-]/, "'$&")
      .replaceAll('"', '""');
    return `"${escaped}"`;
  }

  function exportReport() {
    if (!course) {
      return;
    }
    const rows = [
      ["Course", "Lesson", "Type", "Complete", "Attempts", "Best score"],
    ];
    items.forEach(({ node }) => {
      const progressRecord = record(node);
      const best = progressRecord.attempts.length
        ? Math.max(...progressRecord.attempts.map((attempt) => attempt.score))
        : "";
      rows.push([
        entry.title,
        node.title,
        node.type,
        progressRecord.completed ? "Yes" : "No",
        progressRecord.attempts.length,
        best,
      ]);
    });
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    download(
      `${entry.slug}-report.csv`,
      `\ufeff${csv}`,
      "text/csv;charset=utf-8",
    );
  }

  async function importBackup(event) {
    const file = event.target.files[0];
    if (!file) {
      return;
    }
    try {
      if (file.size > 20 * 1024 * 1024) {
        throw Error("This backup is too large.");
      }
      const saved = await Promise.resolve(
        progress.import(JSON.parse(await file.text())),
      );
      if (saved === false) {
        throw Error(
          "The local database did not save this backup. Browser storage was not used.",
        );
      }
      if (course) {
        await loadCourse(entry.slug);
        renderWorkspace();
      }
      byId("workspace-status").textContent =
        "Backup imported. Matching course records were replaced; other courses were kept.";
    } catch (error) {
      byId("workspace-status").textContent = `Import failed. ${error.message}`;
    } finally {
      const input = event.target;
      input.value = "";
    }
  }

  async function copyCourse() {
    if (!course) {
      return;
    }
    const text = courseText();
    try {
      if (!navigator.clipboard?.writeText) {
        throw Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      byId("workspace-status").textContent = "Course text copied.";
    } catch {
      download(`${entry.slug}-course.md`, text, "text/markdown");
      byId("workspace-status").textContent =
        "Course text downloaded because clipboard access was unavailable.";
    }
  }

  function focusableMenuItems() {
    return [
      byId("menu"),
      ...byId("sidebar").querySelectorAll(
        "select,input,button:not(:disabled),summary",
      ),
    ].filter((node) => node.getClientRects().length);
  }

  function trapMenuTab(event) {
    const buttons = focusableMenuItems();
    const first = buttons[0];
    const last = buttons.at(-1);
    const atFirst = event.shiftKey && document.activeElement === first;
    const atLast = !event.shiftKey && document.activeElement === last;
    if (!atFirst && !atLast) {
      return;
    }
    event.preventDefault();
    (atFirst ? last : first).focus();
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      closeMenu();
      return;
    }
    const menuOpen = byId("sidebar").classList.contains("open");
    if (menuOpen && event.key === "Tab") {
      trapMenuTab(event);
      return;
    }
    const typing = [
      "TEXTAREA",
      "INPUT",
      "SELECT",
      "BUTTON",
      "SUMMARY",
    ].includes(document.activeElement.tagName);
    if (document.querySelector("dialog[open]") || typing) {
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      changeSlide(1);
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      changeSlide(-1);
    }
  }

  function bindEvents() {
    byId("library-workspace").onclick = () => {
      byId("library-dialog").close();
      renderWorkspace();
      byId("workspace-dialog").showModal();
    };
    byId("course").onchange = (event) =>
      loadCourse(event.target.value, null, null, true);
    byId("lesson-search").oninput = renderTree;
    byId("previous").onclick = () => changeSlide(-1);
    byId("next").onclick = () => changeSlide(1);
    byId("complete").onclick = markComplete;
    byId("next-lesson").onclick = openNextLesson;
    byId("notes").oninput = saveNotes;
    byId("menu").onclick = toggleMenu;
    byId("nav-overlay").onclick = closeMenu;
    byId("library").onclick = openLibrary;
    document.querySelector(".brand").onclick = (event) => {
      event.preventDefault();
      openLibrary();
    };
    byId("workspace-button").onclick = openWorkspace;
    document.querySelectorAll("[data-close]").forEach((button) => {
      const control = button;
      control.onclick = () => byId(button.dataset.close).close();
    });
    bindFilters();
    byId("export-progress").onclick = () => {
      download("learning-systems-backup.json", progress.export());
      byId("workspace-status").textContent = "Backup downloaded.";
    };
    byId("import-progress").onchange = importBackup;
    byId("export-report").onclick = exportReport;
    byId("copy-course").onclick = copyCourse;
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", () => {
      if (window.innerWidth > 760) {
        closeMenu();
      }
    });
    window.addEventListener("hashchange", () => {
      const params = new URLSearchParams(window.location.hash.slice(1));
      if (!params.has("course")) {
        return;
      }
      const requestedSlide = Math.max(
        0,
        (Number(params.get("slide")) || 1) - 1,
      );
      loadCourse(params.get("course"), params.get("lesson"), requestedSlide);
    });
  }

  async function init() {
    try {
      const response = await fetch(LSStorage.catalogUrl());
      if (!response.ok) {
        throw Error();
      }
      const data = await response.json();
      catalog = data.collections;
      catalog.forEach((courseEntry) => {
        byId("course").append(
          element("option", { value: courseEntry.slug }, courseEntry.title),
        );
      });
      const readyCount = catalog.filter(
        (courseEntry) => courseEntry.status === "ready",
      ).length;
      byId("library-description").textContent =
        `${readyCount} courses in programming and design. Two collections are awaiting source content.`;
      renderLibrary();
      const params = new URLSearchParams(window.location.hash.slice(1));
      const requestedSlide = params.has("slide")
        ? Math.max(0, (Number(params.get("slide")) || 1) - 1)
        : null;
      await loadCourse(
        params.get("course") || "clean-code",
        params.get("lesson"),
        requestedSlide,
      );
    } catch (error) {
      byId("loading").textContent =
        window.learningSystemsMode === "sqlite"
          ? error.message ||
            "The local database could not load the course library. Browser storage was not used."
          : "The course library could not be loaded. Please reload the page to try again.";
    }
  }

  async function boot() {
    try {
      progress = await LSStorage.open(onStorageError);
    } catch (error) {
      byId("loading").textContent =
        error.message ||
        "The local database is unavailable. Progress was not loaded from this browser.";
      return;
    }
    describeLocalMode();
    bindEvents();
    init();
  }

  boot();
})();
