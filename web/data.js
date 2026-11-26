(function publishCourseData() {
  "use strict";

  function flatten(nodes, parents = []) {
    return nodes.flatMap((node) => {
      if (node.type === "section") {
        return flatten(node.children, [...parents, node]);
      }
      return [{ node, parents }];
    });
  }

  function allLessons(course) {
    const list = flatten(course.sections);
    if (course.finalQuiz) {
      list.push({ node: course.finalQuiz, parents: [] });
    }
    return list;
  }

  function answerIsValid(answer, question) {
    return (
      Number.isInteger(answer) &&
      answer >= 0 &&
      answer < question.options.length
    );
  }

  function scoreQuiz(questions, answers, passScore = 80) {
    if (!questions.length) {
      throw Error("This assessment has no questions.");
    }
    const everyQuestionAnswered =
      answers.length === questions.length &&
      answers.every((answer, index) => answerIsValid(answer, questions[index]));
    if (!everyQuestionAnswered) {
      throw Error("Answer every question before submitting.");
    }
    const correct = answers.filter(
      (answer, index) => answer === questions[index].answer,
    ).length;
    const score = Math.round((correct / questions.length) * 100);
    return { score, correct, passed: score >= passScore };
  }

  function route(course, lesson, slide) {
    const params = new URLSearchParams({
      course,
      lesson,
      slide: String(slide + 1),
    });
    return `#${params}`;
  }

  const api = { flatten, allLessons, scoreQuiz, route };
  const root = typeof window !== "undefined" ? window : globalThis;
  root.LSData = api;
  if (typeof module !== "undefined") {
    module.exports = api;
  }
})();
