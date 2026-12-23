const MYSQL_TYPES = new Set([
  'INT',
  'INTEGER',
  'BIGINT',
  'SMALLINT',
  'TINYINT',
  'FLOAT',
  'DOUBLE',
  'DECIMAL',
  'NUMERIC',
  'VARCHAR',
  'CHAR',
  'TEXT',
  'LONGTEXT',
  'MEDIUMTEXT',
  'BLOB',
  'DATE',
  'DATETIME',
  'TIMESTAMP',
  'TIME',
  'YEAR',
  'BOOLEAN',
  'ENUM',
  'SET',
  'JSON'
]);

const POSTGRES_TYPE_MAP = new Map([
  ['INT', 'INTEGER'],
  ['INTEGER', 'INTEGER'],
  ['BIGINT', 'BIGINT'],
  ['SMALLINT', 'SMALLINT'],
  ['TINYINT', 'SMALLINT'],
  ['FLOAT', 'REAL'],
  ['DOUBLE', 'DOUBLE PRECISION'],
  ['DECIMAL', 'DECIMAL'],
  ['NUMERIC', 'NUMERIC'],
  ['VARCHAR', 'VARCHAR'],
  ['CHAR', 'CHAR'],
  ['TEXT', 'TEXT'],
  ['LONGTEXT', 'TEXT'],
  ['MEDIUMTEXT', 'TEXT'],
  ['BLOB', 'BYTEA'],
  ['DATE', 'DATE'],
  ['DATETIME', 'TIMESTAMP'],
  ['TIMESTAMP', 'TIMESTAMP'],
  ['TIME', 'TIME'],
  ['YEAR', 'SMALLINT'],
  ['BOOLEAN', 'BOOLEAN'],
  ['JSON', 'JSONB']
]);

const MYSQL_EXTRAS = new Set([
  '',
  'AUTO_INCREMENT',
  'UNSIGNED',
  'UNSIGNED ZEROFILL',
  'ON UPDATE CURRENT_TIMESTAMP'
]);
const MYSQL_ENGINES = new Set(['INNODB', 'MYISAM', 'MEMORY', 'ARCHIVE', 'CSV']);
const MYSQL_COLLATIONS = new Set([
  'utf8mb4_general_ci',
  'utf8mb4_unicode_ci',
  'utf8_general_ci',
  'latin1_swedish_ci'
]);

class AdapterValidationError extends Error {
  readonly code = 'INVALID_DATABASE_OPTION';

  constructor(message: string) {
    super(message);
    this.name = 'AdapterValidationError';
  }
}

function normalizeType(value: unknown) {
  const type = String(value || '')
    .trim()
    .toUpperCase();
  if (!MYSQL_TYPES.has(type))
    throw new AdapterValidationError(`Unsupported column type: ${type || 'empty'}.`);
  return type;
}

function validateLength(value: unknown) {
  if (value === undefined || value === null || String(value).trim() === '') return '';
  const length = String(value).trim();
  if (!/^\d{1,5}(,\d{1,5})?$/.test(length)) {
    throw new AdapterValidationError('Column length must be a number or precision,scale pair.');
  }
  const parts = length.split(',').map(Number);
  if (parts.some((part) => part < 1 || part > 65535) || (parts[1] && parts[1] > parts[0])) {
    throw new AdapterValidationError('Column length or precision is outside the supported range.');
  }
  return length;
}

function validateEnumValues(value: unknown) {
  const values = String(value || '').trim();
  if (!values || !/^'(?:[^']|'')*'(?:\s*,\s*'(?:[^']|'')*')*$/.test(values)) {
    throw new AdapterValidationError("ENUM and SET values must be quoted, for example: 'draft','published'.");
  }
  return values;
}

function mysqlColumnType(typeValue: unknown, lengthValue: unknown) {
  const type = normalizeType(typeValue);
  const length = ['ENUM', 'SET'].includes(type)
    ? validateEnumValues(lengthValue)
    : validateLength(lengthValue);
  if (length.includes(',') && !['DECIMAL', 'NUMERIC', 'ENUM', 'SET'].includes(type)) {
    throw new AdapterValidationError(`${type} does not accept a precision,scale pair.`);
  }
  return `${type}${length ? `(${length})` : ''}`;
}

function postgresColumnType(typeValue: unknown, lengthValue: unknown) {
  const type = normalizeType(typeValue);
  const mapped = POSTGRES_TYPE_MAP.get(type);
  if (!mapped) throw new AdapterValidationError(`${type} is not supported by PostgreSQL.`);
  const length = validateLength(lengthValue);
  const supportsLength = ['VARCHAR', 'CHAR', 'DECIMAL', 'NUMERIC'].includes(type);
  if (length && !supportsLength) {
    throw new AdapterValidationError(`${type} does not accept a length in PostgreSQL.`);
  }
  return `${mapped}${length ? `(${length})` : ''}`;
}

function validateMysqlExtra(value: unknown) {
  const extra = String(value || '')
    .trim()
    .toUpperCase();
  if (!MYSQL_EXTRAS.has(extra)) throw new AdapterValidationError('Unsupported MySQL column modifier.');
  return extra;
}

function validateMysqlEngine(value: unknown) {
  const engine = String(value || '')
    .trim()
    .toUpperCase();
  if (!MYSQL_ENGINES.has(engine)) throw new AdapterValidationError('Unsupported MySQL storage engine.');
  return engine;
}

function validateCollation(value: unknown) {
  const collation = String(value || '').trim();
  if (!MYSQL_COLLATIONS.has(collation)) throw new AdapterValidationError('Unsupported database collation.');
  return collation;
}

function normalizePagination(pageValue: unknown, perPageValue: unknown, maxPerPage = 100) {
  const parsedPage = Number.parseInt(String(pageValue), 10);
  const parsedPerPage = Number.parseInt(String(perPageValue), 10);
  return {
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    perPage: Number.isInteger(parsedPerPage) && parsedPerPage > 0 ? Math.min(parsedPerPage, maxPerPage) : 25
  };
}

export {
  AdapterValidationError,
  mysqlColumnType,
  normalizePagination,
  postgresColumnType,
  validateCollation,
  validateMysqlEngine,
  validateMysqlExtra
};
