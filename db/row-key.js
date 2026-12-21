'use strict';

class RowKeyError extends Error {
  constructor(message = 'The row identity is invalid.') {
    super(message);
    this.name = 'RowKeyError';
    this.code = 'INVALID_ROW_KEY';
  }
}

function encodeRowKey(row, primaryKeys) {
  if (!Array.isArray(primaryKeys) || primaryKeys.length === 0)
    throw new RowKeyError('This table has no primary key.');
  const identity = {};
  for (const column of primaryKeys) {
    if (!Object.hasOwn(row, column)) throw new RowKeyError();
    const value = row[column];
    if (Buffer.isBuffer(value)) {
      identity[column] = { $dbManagerType: 'buffer', value: value.toString('base64') };
    } else if (typeof value === 'bigint') {
      identity[column] = { $dbManagerType: 'bigint', value: String(value) };
    } else if (value instanceof Date) {
      identity[column] = { $dbManagerType: 'date', value: value.toISOString() };
    } else {
      identity[column] = value;
    }
  }
  return Buffer.from(JSON.stringify(identity), 'utf8').toString('base64url');
}

function decodeRowKey(value, primaryKeys) {
  try {
    const identity = JSON.parse(Buffer.from(String(value), 'base64url').toString('utf8'));
    if (!identity || typeof identity !== 'object' || Array.isArray(identity)) throw new RowKeyError();
    const expected = [...primaryKeys];
    const received = Object.keys(identity);
    if (
      expected.length === 0 ||
      expected.length !== received.length ||
      expected.some((key) => !received.includes(key))
    ) {
      throw new RowKeyError();
    }
    for (const column of expected) {
      const tagged = identity[column];
      if (!tagged || typeof tagged !== 'object' || Array.isArray(tagged)) continue;
      if (tagged.$dbManagerType === 'buffer' && typeof tagged.value === 'string') {
        identity[column] = Buffer.from(tagged.value, 'base64');
      } else if (tagged.$dbManagerType === 'bigint' && /^-?\d+$/.test(tagged.value)) {
        identity[column] = BigInt(tagged.value);
      } else if (tagged.$dbManagerType === 'date' && !Number.isNaN(Date.parse(tagged.value))) {
        identity[column] = new Date(tagged.value);
      } else if (Object.hasOwn(tagged, '$dbManagerType')) {
        throw new RowKeyError();
      }
    }
    return identity;
  } catch (err) {
    if (err instanceof RowKeyError) throw err;
    throw new RowKeyError();
  }
}

module.exports = { RowKeyError, decodeRowKey, encodeRowKey };
