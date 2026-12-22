'use strict';

const readline = require('node:readline');
const { Readable } = require('node:stream');

class SqlParseError extends Error {
  constructor(message, code = 'INVALID_SQL_IMPORT') {
    super(message);
    this.name = 'SqlParseError';
    this.code = code;
  }
}

function hasExecutableSql(value) {
  return (
    value
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*(?:--|#).*$/gm, '')
      .trim().length > 0
  );
}

async function* splitSqlStream(readable, options = {}) {
  const dialect = options.dialect === 'postgres' ? 'postgres' : 'mysql';
  const maxStatementBytes = Math.max(1, Number(options.maxStatementBytes) || 2 * 1024 * 1024);
  const maxStatements = Math.max(1, Number(options.maxStatements) || 10_000);
  const lines = readline.createInterface({ input: readable, crlfDelay: Infinity });

  let delimiter = ';';
  let statement = '';
  let state = 'normal';
  let dollarTag = '';
  let statementCount = 0;

  const append = (value) => {
    statement += value;
    if (Buffer.byteLength(statement, 'utf8') > maxStatementBytes) {
      throw new SqlParseError(
        `A SQL statement exceeded the ${maxStatementBytes}-byte import limit.`,
        'SQL_STATEMENT_TOO_LARGE'
      );
    }
  };

  const complete = () => {
    const value = statement.trim();
    statement = '';
    if (!value || !hasExecutableSql(value)) return null;
    statementCount++;
    if (statementCount > maxStatements) {
      throw new SqlParseError(
        `The SQL import exceeded the ${maxStatements}-statement limit.`,
        'SQL_STATEMENT_LIMIT'
      );
    }
    return value;
  };

  for await (const sourceLine of lines) {
    if (options.signal?.aborted) throw new SqlParseError('Import cancelled.', 'OPERATION_CANCELLED');

    if (dialect === 'mysql' && state === 'normal' && !hasExecutableSql(statement)) {
      const directive = sourceLine.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
      if (directive) {
        if (directive[1].length > 16) throw new SqlParseError('The SQL delimiter is too long.');
        statement = '';
        delimiter = directive[1];
        continue;
      }
    }

    const line = `${sourceLine}\n`;
    const completed = [];
    for (let index = 0; index < line.length; index++) {
      const char = line[index];
      const next = line[index + 1];

      if (state === 'line-comment') {
        append(char);
        if (char === '\n') state = 'normal';
        continue;
      }

      if (state === 'block-comment') {
        if (char === '*' && next === '/') {
          append('*/');
          index++;
          state = 'normal';
        } else {
          append(char);
        }
        continue;
      }

      if (state === 'dollar-quote') {
        if (line.startsWith(dollarTag, index)) {
          append(dollarTag);
          index += dollarTag.length - 1;
          state = 'normal';
          dollarTag = '';
        } else {
          append(char);
        }
        continue;
      }

      if (state === 'single-quote' || state === 'double-quote' || state === 'backtick') {
        const quote = state === 'single-quote' ? "'" : state === 'double-quote' ? '"' : '`';
        append(char);
        if (char === '\\' && dialect === 'mysql' && next !== undefined) {
          append(next);
          index++;
        } else if (char === quote && next === quote) {
          append(next);
          index++;
        } else if (char === quote) {
          state = 'normal';
        }
        continue;
      }

      if (line.startsWith(delimiter, index)) {
        const value = complete();
        if (value) completed.push(value);
        index += delimiter.length - 1;
        continue;
      }

      if (char === '-' && next === '-') {
        append('--');
        index++;
        state = 'line-comment';
      } else if (dialect === 'mysql' && char === '#') {
        append(char);
        state = 'line-comment';
      } else if (char === '/' && next === '*') {
        append('/*');
        index++;
        state = 'block-comment';
      } else if (char === "'") {
        append(char);
        state = 'single-quote';
      } else if (char === '"') {
        append(char);
        state = 'double-quote';
      } else if (dialect === 'mysql' && char === '`') {
        append(char);
        state = 'backtick';
      } else if (dialect === 'postgres' && char === '$') {
        const match = line.slice(index).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
        if (match) {
          dollarTag = match[0];
          append(dollarTag);
          index += dollarTag.length - 1;
          state = 'dollar-quote';
        } else {
          append(char);
        }
      } else {
        append(char);
      }
    }

    for (const value of completed) yield value;
  }

  if (!['normal', 'line-comment'].includes(state)) {
    throw new SqlParseError(`The SQL file ended inside an unterminated ${state.replaceAll('-', ' ')}.`);
  }
  const trailing = complete();
  if (trailing) yield trailing;
}

async function splitSqlText(value, options = {}) {
  const statements = [];
  for await (const statement of splitSqlStream(Readable.from([String(value)]), options)) {
    statements.push(statement);
  }
  return statements;
}

module.exports = { SqlParseError, splitSqlStream, splitSqlText };
