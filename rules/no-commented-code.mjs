/**
 * CC4-6. Report a comment that is source code.
 * The rule does not delete the comment. A TODO line is left for actionable-todo.
 */

import * as espree from "espree";

const skippedLine =
  /^\s*(?:TODO\b|FIXME\b|eslint-|prettier-ignore|@ts-|https?:\/\/)/i;

function isJsdoc(comment) {
  return comment.type === "Block" && comment.value.trimStart().startsWith("*");
}

function parsesAsCode(text) {
  const source = text.trim();
  if (!source || skippedLine.test(source)) {
    return false;
  }
  return ["module", "script"].some((sourceType) => {
    try {
      const ast = espree.parse(source, {
        ecmaVersion: "latest",
        sourceType,
      });
      return ast.body.length > 0;
    } catch (parseError) {
      if (parseError instanceof SyntaxError) {
        return false;
      }
      throw parseError;
    }
  });
}

function last(items) {
  return items[items.length - 1];
}

function lineGroups(comments) {
  return comments.reduce((groups, comment) => {
    const current = last(groups);
    const previous = current && last(current);
    const adjacent =
      comment.type === "Line" &&
      previous &&
      previous.type === "Line" &&
      comment.loc.start.line === previous.loc.end.line + 1;
    if (adjacent) {
      current.push(comment);
      return groups;
    }
    groups.push([comment]);
    return groups;
  }, []);
}

export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow comments that are source code.",
    },
    schema: [],
    messages: {
      commentedCode:
        "Remove commented-out code. Version control still has it. Keep a comment only when it adds a reason the code does not show.",
    },
  },
  create(context) {
    return {
      Program() {
        lineGroups(context.sourceCode.getAllComments()).forEach((group) => {
          if (group.length === 1 && isJsdoc(group[0])) {
            return;
          }
          const kept = group.filter(
            (comment) => !skippedLine.test(comment.value),
          );
          if (kept.length === 0) {
            return;
          }
          const joined = kept.map((comment) => comment.value).join("\n");
          if (parsesAsCode(joined)) {
            context.report({
              loc: {
                start: kept[0].loc.start,
                end: last(kept).loc.end,
              },
              messageId: "commentedCode",
            });
            return;
          }
          kept.forEach((comment) => {
            if (!parsesAsCode(comment.value)) {
              return;
            }
            context.report({
              loc: comment.loc,
              messageId: "commentedCode",
            });
          });
        });
      },
    };
  },
};
