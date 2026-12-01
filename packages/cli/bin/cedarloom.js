#!/usr/bin/env node
// Plain syntax only, so an old Node.js reaches the version check before the import loads code it cannot run.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const manifest = require('../package.json');
const json = process.argv.includes('--json');

// The catalog of core: from the workspace package, or from the copy the build ships beside the bundle that inlines core.
function coreCatalog() {
  try {
    return require('@cedarloom/core/messages/en.json');
  } catch {
    return require('@cedarloom/cli/core-messages.json');
  }
}

// The English text of a code, from the compiled catalog of core; the code alone when core does not load.
function text(code, params) {
  let message;
  try {
    message = coreCatalog().messages[code];
  } catch {
    return code;
  }
  if (typeof message === 'string') return message;
  return message
    .map(function (token) {
      return typeof token === 'string' ? token : params[token[0]];
    })
    .join('');
}

function stop(document, problem, exitCode) {
  if (json) process.stdout.write(JSON.stringify(document) + '\n');
  else process.stderr.write(text(problem.code, problem.params) + '\n');
  process.exitCode = exitCode;
}

// Every control, format and separator character and lone surrogate escaped, line feeds too, as printable of core does,
// when core does not load.
function escaped(value) {
  return value
    .replace(/\\(?=u([0-9a-fA-F]{4}))/g, function (backslash, hex) {
      const named = String.fromCharCode(Number.parseInt(hex, 16));
      return named === '\\' || /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]$/u.test(named) ? '\\u005c' : backslash;
    })
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, function (character) {
      return character
        .split('')
        .map(function (unit) {
          return '\\u' + unit.charCodeAt(0).toString(16).padStart(4, '0');
        })
        .join('');
    });
}

function crashed(report) {
  process.stderr.write(report + '\n');
  const refusal = { code: 'cli.internal', params: {} };
  stop({ result: null, findings: [], refusals: [refusal] }, refusal, 5);
}

// As nodeSupported of core: the version against "||"-separated sets of ">=" and "<" comparators.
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

const required = manifest.engines.node;
const found = process.versions.node;
if (!supported(found, required)) {
  const finding = { code: 'node.version-unsupported', severity: 'error', params: { found: found, required: required } };
  stop({ result: null, findings: [finding], refusals: [] }, finding, 1);
} else {
  import('@cedarloom/cli')
    .then(function (cli) {
      cli.run(manifest);
    })
    .catch(function (error) {
      return import('@cedarloom/core')
        .then(function (core) {
          return core.printableStack(error);
        })
        .catch(function () {
          // Any code may define what a thrown value holds, a getter that throws included.
          try {
            return escaped(String((error && error.stack) || error));
          } catch {
            return '[unreadable]';
          }
        })
        .then(crashed);
    });
}
