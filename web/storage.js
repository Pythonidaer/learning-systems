(function publishStorage() {
  "use strict";

  function browserStore() {
    try {
      return window.localStorage;
    } catch {
      return {
        getItem() {
          return null;
        },
        setItem() {
          throw Error("Unavailable");
        },
      };
    }
  }

  function memoryStore(raw) {
    let value = raw;
    return {
      getItem() {
        return value;
      },
      setItem(key, next) {
        if (key) {
          value = next;
        }
      },
    };
  }

  function catalogUrl() {
    if (window.learningSystemsMode === "sqlite") {
      return "/api/catalog";
    }
    return "content/catalog.json";
  }

  function courseUrl(selected) {
    if (window.learningSystemsMode === "sqlite") {
      return `/api/courses/${encodeURIComponent(selected.slug)}`;
    }
    return selected.course;
  }

  async function readJson(response, failure) {
    if (!response.ok) {
      let detail = failure;
      try {
        const payload = await response.json();
        if (payload && typeof payload.error === "string") {
          detail = payload.error;
        }
      } catch {
        detail = failure;
      }
      throw Error(detail);
    }
    return response.json();
  }

  function persistProgress(state, onError) {
    return fetch("/api/progress", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state),
    })
      .then(async (response) => {
        if (response.ok) {
          return true;
        }
        let detail =
          "The local database rejected the save. Browser storage was not used.";
        try {
          const payload = await response.json();
          if (payload && typeof payload.error === "string") {
            detail = payload.error;
          }
        } catch {
          detail =
            "The local database rejected the save. Browser storage was not used.";
        }
        onError(detail);
        return false;
      })
      .catch((error) => {
        if (
          error &&
          error.message &&
          error.message.includes("local database")
        ) {
          throw error;
        }
        onError(
          "The local database could not save your changes. Browser storage was not used.",
        );
        return false;
      });
  }

  async function open(onError = () => {}) {
    if (window.learningSystemsMode !== "sqlite") {
      return LSProgress.create(browserStore(), onError);
    }
    let response;
    try {
      response = await fetch("/api/progress");
    } catch {
      throw Error(
        "The local database is unavailable. Progress was not loaded from this browser.",
      );
    }
    const state = await readJson(
      response,
      "The local database could not be read. Progress was not loaded from this browser.",
    );
    return LSProgress.create(
      memoryStore(JSON.stringify(state)),
      onError,
      (next) => persistProgress(next, onError),
    );
  }

  const api = { open, catalogUrl, courseUrl };
  const root = typeof window !== "undefined" ? window : globalThis;
  root.LSStorage = api;
  if (typeof module !== "undefined") {
    module.exports = api;
  }
})();
