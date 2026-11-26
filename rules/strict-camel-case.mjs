/**
 * Google's JavaScript naming rule: an acronym inside a name is one word.
 * customerId passes. customerID and loadHTTPURL do not.
 * UPPER_CASE constants stay allowed. A platform name may start with
 * XML, HTML, DOM, or SVG, as in XMLHttpRequest.
 * Destructuring and imports are skipped. Those names can belong to an
 * external API.
 */

const platformPrefixes = ["XML", "HTML", "DOM", "SVG"];

function isConstant(name) {
  return /^_?[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(name);
}

function withoutPlatformPrefix(name) {
  const prefix = platformPrefixes.find((item) => name.indexOf(item) === 0);
  if (!prefix) {
    return name;
  }
  return name.slice(prefix.length);
}

function isStrictCamelOrPascal(name) {
  const stripped = name.replace(/^_+/, "");
  if (!stripped || isConstant(stripped)) {
    return true;
  }
  return !/[A-Z]{2}/.test(withoutPlatformPrefix(stripped));
}

function report(context, node) {
  if (!node || node.type !== "Identifier" || isStrictCamelOrPascal(node.name)) {
    return;
  }
  context.report({
    node,
    messageId: "consecutive",
    data: { name: node.name },
  });
}

export default {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow consecutive capitals inside a camelCase or PascalCase name.",
    },
    schema: [],
    messages: {
      consecutive:
        "Treat {{name}} as one word per acronym, such as customerId rather than customerID.",
    },
  },
  create(context) {
    return {
      VariableDeclarator(node) {
        report(context, node.id);
      },
      FunctionDeclaration(node) {
        report(context, node.id);
      },
      ClassDeclaration(node) {
        report(context, node.id);
      },
      FunctionExpression(node) {
        report(context, node.id);
      },
      MethodDefinition(node) {
        if (!node.computed) {
          report(context, node.key);
        }
      },
      Property(node) {
        if (!node.computed && node.parent.type !== "ObjectPattern") {
          report(context, node.key);
        }
      },
    };
  },
};
