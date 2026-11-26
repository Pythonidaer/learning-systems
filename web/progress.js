(function publishProgress() {
  "use strict";

  const KEY = "learning-systems-progress-v1";

  function cleanRecord(raw) {
    const record = raw && typeof raw === "object" ? raw : {};
    const seen = Array.isArray(record.seen)
      ? [
          ...new Set(
            record.seen
              .filter((value) => typeof value === "string")
              .slice(0, 20000),
          ),
        ]
      : [];
    const attempts = Array.isArray(record.attempts)
      ? record.attempts
          .filter(
            (attempt) =>
              attempt &&
              Number.isFinite(attempt.score) &&
              attempt.score >= 0 &&
              attempt.score <= 100 &&
              typeof attempt.at === "string",
          )
          .slice(-1000)
          .map((attempt) => ({
            score: attempt.score,
            at: attempt.at.slice(0, 100),
            passed: attempt.passed === true,
          }))
      : [];
    return {
      completed: record.completed === true,
      notes:
        typeof record.notes === "string" ? record.notes.slice(0, 20000) : "",
      seen,
      attempts,
    };
  }

  function isBackup(raw) {
    return Boolean(
      raw &&
      raw.schemaVersion === 1 &&
      raw.courses &&
      typeof raw.courses === "object" &&
      !Array.isArray(raw.courses),
    );
  }

  function outlineFrom(rawOutline) {
    if (!rawOutline || typeof rawOutline !== "object") {
      return {};
    }
    return Object.fromEntries(
      Object.entries(rawOutline).filter(
        ([, open]) => typeof open === "boolean",
      ),
    );
  }

  function sanitize(raw) {
    if (!isBackup(raw)) {
      throw Error("Choose a Learning Systems backup file.");
    }
    const courses = Object.create(null);
    Object.entries(raw.courses)
      .slice(0, 100)
      .filter(
        ([, courseState]) => courseState && typeof courseState === "object",
      )
      .forEach(([id, courseState]) => {
        const records = Object.create(null);
        Object.entries(courseState.records || {})
          .slice(0, 20000)
          .forEach(([nodeId, record]) => {
            records[nodeId] = cleanRecord(record);
          });
        courses[id] = {
          records,
          last: typeof courseState.last === "string" ? courseState.last : "",
          slide:
            Number.isInteger(courseState.slide) && courseState.slide >= 0
              ? courseState.slide
              : 0,
          outline: outlineFrom(courseState.outline),
        };
      });
    return { schemaVersion: 1, courses };
  }

  function create(storage, onError = () => {}, persist = null) {
    let state = { schemaVersion: 1, courses: Object.create(null) };
    try {
      const raw = storage.getItem(KEY);
      if (raw) {
        state = sanitize(JSON.parse(raw));
      }
    } catch {
      onError(
        "Saved progress could not be read. Download a backup before leaving if storage is unavailable.",
      );
    }
    return {
      get state() {
        return state;
      },
      course(id) {
        state.courses[id] ??= {
          records: Object.create(null),
          last: "",
          slide: 0,
          outline: {},
        };
        return state.courses[id];
      },
      record(courseId, nodeId) {
        const courseState = this.course(courseId);
        courseState.records[nodeId] ??= cleanRecord({});
        return courseState.records[nodeId];
      },
      save() {
        try {
          storage.setItem(KEY, JSON.stringify(state));
        } catch {
          onError(
            "This browser could not save your changes. Download a backup from Workspace.",
          );
          return false;
        }
        if (typeof persist !== "function") {
          return true;
        }
        try {
          const result = persist(state);
          if (result && typeof result.then === "function") {
            return result.catch(() => {
              onError(
                "The local database could not save your changes. Download a backup from Workspace.",
              );
              return false;
            });
          }
          return result !== false;
        } catch {
          onError(
            "The local database could not save your changes. Download a backup from Workspace.",
          );
          return false;
        }
      },
      import(raw) {
        const incoming = sanitize(raw);
        Object.entries(incoming.courses).forEach(([id, courseState]) => {
          state.courses[id] = courseState;
        });
        return this.save();
      },
      export() {
        return JSON.stringify(state, null, 2);
      },
    };
  }

  const api = { create, sanitize, cleanRecord, KEY };
  const root = typeof window !== "undefined" ? window : globalThis;
  root.LSProgress = api;
  if (typeof module !== "undefined") {
    module.exports = api;
  }
})();
