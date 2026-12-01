#!/usr/bin/env node
// Plain syntax only, so an old Node.js reaches the version check before the import loads code it cannot run.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const manifest = require('../package.json');
const required = manifest.engines.node;
const found = process.versions.node;
const json = process.argv.includes('--json');

// The catalog of core: from the workspace package, or from the copy the build ships beside the bundle that inlines core.
function coreCatalog() {
  try {
    return require('@cedarloom/core/messages/en.json');
  } catch {
    return require('@cedarloom/app/core-messages.json');
  }
}

// The English text of a code from the catalog of core, or the code alone when the catalog does not load.
function messageOf(code, params) {
  let parts;
  try {
    parts = coreCatalog().messages[code];
  } catch {
    return code;
  }
  if (parts === undefined) return code;
  return typeof parts === 'string'
    ? parts
    : parts.map((part) => (typeof part === 'string' ? part : params[part[0]])).join('');
}

// As printable of core: control, format and separator characters and lone surrogates as \uXXXX, and a backslash that
// starts text like such an escape as \, so the text and the character it names print apart.
const hidden = /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]$/u;
function escaped(text) {
  return text
    .replace(/\\(?=u([0-9a-fA-F]{4}))/g, (backslash, hex) => {
      const named = String.fromCharCode(Number.parseInt(hex, 16));
      return named === '\\' || hidden.test(named) ? '\\u005c' : backslash;
    })
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, (c) =>
      c
        .split('')
        .map((unit) => '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0'))
        .join(''),
    );
}

function report(document, problem) {
  if (json) process.stdout.write(JSON.stringify(document) + '\n');
  else process.stderr.write(messageOf(problem.code, problem.params) + '\n');
}

// As nodeSupported of core: the version against "||"-separated sets of ">=" and "<" comparators. The bin of cli holds
// the same lines, since each bin runs them before it loads any package.
/* jscpd:ignore-start */
function versionParts(value) {
  return value.split('.').map(Number).concat([0, 0]).slice(0, 3);
}
function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
function supported(version, range) {
  return range.split('||').some((set) =>
    set
      .trim()
      .split(/\s+/)
      .every((comparator) => {
        const order = compareVersions(versionParts(version), versionParts(comparator.replace(/^>=|^</, '')));
        return comparator.startsWith('>=') ? order >= 0 : order < 0;
      }),
  );
}
/* jscpd:ignore-end */

if (supported(found, required)) {
  import('@cedarloom/app')
    .then(function (app) {
      app.run(manifest);
    })
    .catch(function (error) {
      // Escaped by core, which never throws on what a thrown value holds; without core, as one line of code points.
      return import('@cedarloom/core')
        .then(
          function (core) {
            process.stderr.write(core.printableStack(error) + '\n');
          },
          function () {
            process.stderr.write(escaped(String(error instanceof Error ? error.stack : error)) + '\n');
          },
        )
        .then(function () {
          const refusal = { code: 'cli.internal', params: {} };
          report({ result: null, findings: [], refusals: [refusal] }, refusal);
          process.exitCode = 5;
        });
    });
} else {
  const finding = { code: 'node.version-unsupported', severity: 'error', params: { found: found, required: required } };
  report({ result: null, findings: [finding], refusals: [] }, finding);
  process.exitCode = 1;
}
