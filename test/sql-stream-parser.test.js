'use strict';

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const test = require('node:test');
const { SqlParseError, splitSqlStream, splitSqlText } = require('../services/sql-stream-parser');

test('MySQL parser preserves quoted semicolons and DELIMITER routine bodies', async () => {
  const sql = `INSERT INTO notes(value) VALUES ('one;two');
-- delimiter setup comment
DELIMITER $$
CREATE PROCEDURE refresh_notes()
BEGIN
  INSERT INTO notes(value) VALUES ('inside;routine');
END$$
DELIMITER ;
SELECT 2;
`;
  const statements = await splitSqlText(sql, { dialect: 'mysql' });

  assert.equal(statements.length, 3);
  assert.match(statements[0], /one;two/);
  assert.match(statements[1], /CREATE PROCEDURE/);
  assert.match(statements[1], /inside;routine/);
  assert.match(statements[2], /SELECT 2/);
});

test('PostgreSQL parser preserves dollar-quoted function bodies across chunks', async () => {
  const chunks = [
    'CREATE FUNCTION demo() RETURNS void AS $fu',
    'nc$\nBEGIN\n  PERFORM 1;\n',
    'END;\n$func$ LANGUAGE plpgsql;\nSELECT ',
    "'still;one';"
  ];
  const statements = [];
  for await (const statement of splitSqlStream(Readable.from(chunks), { dialect: 'postgres' })) {
    statements.push(statement);
  }

  assert.equal(statements.length, 2);
  assert.match(statements[0], /PERFORM 1;/);
  assert.match(statements[0], /LANGUAGE plpgsql/);
  assert.match(statements[1], /still;one/);
});

test('SQL parser rejects unterminated input and configured limits', async () => {
  await assert.rejects(() => splitSqlText("SELECT 'unfinished", { dialect: 'mysql' }), SqlParseError);
  await assert.rejects(
    () => splitSqlText('SELECT 1; SELECT 2;', { dialect: 'mysql', maxStatements: 1 }),
    (error) => error.code === 'SQL_STATEMENT_LIMIT'
  );
  await assert.rejects(
    () => splitSqlText(`SELECT '${'x'.repeat(100)}';`, { maxStatementBytes: 32 }),
    (error) => error.code === 'SQL_STATEMENT_TOO_LARGE'
  );
});
