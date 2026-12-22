'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function getConnectionStringParser(template) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'views', template), 'utf8');
  const script = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const context = {
    document: {
      getElementById() {
        return { addEventListener() {} };
      }
    }
  };
  vm.runInNewContext(script, context);
  return context.parseConnectionString;
}

for (const template of ['add-connection.ejs', 'edit-connection.ejs']) {
  test(`${template} connection strings distinguish disabled TLS from requested TLS`, () => {
    const parse = getConnectionStringParser(template);
    assert.equal(parse('postgres://user:pass@db.example.test:5432/data?sslmode=disable').ssl, false);
    assert.equal(parse('jdbc:postgresql://db.example.test:5432/data?sslmode=DISABLED').ssl, false);
    assert.equal(parse('postgres://user:pass@db.example.test:5432/data?sslmode=require').ssl, true);
    assert.equal(parse('mysql://user:pass@db.example.test:3306/data?sslMode=DISABLED').ssl, false);
  });
}
