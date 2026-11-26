/**
 * CC4-5. A TODO or FIXME has to say what work remains.
 * ESLint's no-warning-comments flags the tag itself, so it is not this check.
 */

const tagAtStart = /^\s*(TODO|FIXME)\b\s*(?:\([^)]*\))?\s*:?\s*([\s\S]*)$/i;

function hasWorkDescription(remainder) {
  return /[A-Za-z0-9]/.test(remainder);
}

export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Require a TODO or FIXME to say what work remains.",
    },
    schema: [],
    messages: {
      empty:
        "Say what work remains after {{tag}}. A tag alone does not give the next reader a task.",
    },
  },
  create(context) {
    return {
      Program() {
        context.sourceCode.getAllComments().forEach((comment) => {
          const match = tagAtStart.exec(comment.value);
          if (!match || hasWorkDescription(match[2])) {
            return;
          }
          context.report({
            loc: comment.loc,
            messageId: "empty",
            data: { tag: match[1].toUpperCase() },
          });
        });
      },
    };
  },
};
