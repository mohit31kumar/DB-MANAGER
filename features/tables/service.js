'use strict';

const { encodeRowKey } = require('../../db/row-key');

function buildValuesFromBody(body, columns) {
  const values = Object.create(null);
  for (const col of columns) {
    const key = `col_${col.Field}`;
    if (body[key + '_null'] === 'on') {
      values[col.Field] = null;
    } else if (body[key] !== undefined) {
      values[col.Field] = body[key];
    }
  }
  return values;
}

async function browseTable(adapter, db, table, options) {
  const { rows, columns, totalRows } = await adapter.getTableData(db, table, options);
  const totalPages = Math.max(1, Math.ceil(totalRows / options.perPage));
  const primaryKeys = await adapter.getPrimaryKeys(db, table);
  const rowKeys = primaryKeys.length > 0 ? rows.map((row) => encodeRowKey(row, primaryKeys)) : [];
  return { rows, columns, totalRows, totalPages, primaryKeys, rowKeys };
}

module.exports = { buildValuesFromBody, browseTable };
