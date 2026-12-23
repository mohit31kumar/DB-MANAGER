export type Row = Record<string, unknown>;
export type DatabaseName = string | null;
export interface QueryOptions {
  timeoutMs?: number;
  batchSize?: number;
  maxRows?: number;
  signal?: AbortSignal;
}
export interface TableOptions extends QueryOptions {
  page?: number;
  perPage?: number;
  sortCol?: string | null;
  sortDir?: 'ASC' | 'DESC';
}
export interface QueryResult {
  columns: string[];
  rows: Row[];
  affectedRows: number | null;
  message?: string;
}
export interface TableResult {
  columns: string[];
  rows: Row[];
  totalRows: number;
}
export interface ColumnSpec {
  name: string;
  type: string;
  length?: string;
  nullable?: string;
  default?: unknown;
  defaultNull?: string;
  extra?: string;
  position?: string;
  after?: string;
}
export interface ColumnInfo {
  Field: string;
  Type: string;
  Null: string;
  Key: string;
  Default: unknown;
  Extra: string;
}
export interface AdapterCapabilities {
  databaseSelection: boolean;
  compositePrimaryKeys: boolean;
  transactions: boolean;
  storageEngines: boolean;
  tableCollations: boolean;
}
export interface AdapterExecutor {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export default class DbAdapter {
  config: Record<string, unknown>;
  closed: boolean;
  contractVersion: number;
  dialect: 'unknown' | 'mysql' | 'postgres';
  capabilities: Readonly<AdapterCapabilities>;

  constructor(config: Record<string, unknown>) {
    this.config = config;
    this.closed = false;
    this.contractVersion = 3;
    this.dialect = 'unknown';
    this.capabilities = Object.freeze({
      databaseSelection: true,
      compositePrimaryKeys: true,
      transactions: true,
      storageEngines: false,
      tableCollations: false
    });
  }

  async close() {
    this.closed = true;
  }

  async getDatabases(): Promise<string[]> {
    throw new Error('getDatabases not implemented');
  }

  async getTables(db: string): Promise<string[]> {
    throw new Error('getTables not implemented');
  }

  async getTableStructure(db: string, table: string): Promise<ColumnInfo[]> {
    throw new Error('getTableStructure not implemented');
  }

  async getTableIndexes(db: string, table: string): Promise<Row[]> {
    throw new Error('getTableIndexes not implemented');
  }

  async getTableCreateSQL(db: string, table: string): Promise<string> {
    throw new Error('getTableCreateSQL not implemented');
  }

  async getPrimaryKeys(db: string, table: string): Promise<string[]> {
    throw new Error('getPrimaryKeys not implemented');
  }

  async getTableData(db: string, table: string, options?: TableOptions): Promise<TableResult> {
    throw new Error('getTableData not implemented');
  }

  async insertRow(db: string, table: string, values: Row): Promise<void> {
    throw new Error('insertRow not implemented');
  }

  async updateRow(db: string, table: string, rowKey: Row, values: Row): Promise<void> {
    throw new Error('updateRow not implemented');
  }

  async deleteRow(db: string, table: string, rowKey: Row): Promise<void> {
    throw new Error('deleteRow not implemented');
  }

  async deleteMulti(db: string, table: string, rowKeys: Row[]): Promise<void> {
    throw new Error('deleteMulti not implemented');
  }

  async truncate(db: string, table: string): Promise<void> {
    throw new Error('truncate not implemented');
  }

  async createDatabase(name: string, collation?: string): Promise<void> {
    throw new Error('createDatabase not implemented');
  }

  async dropDatabase(name: string): Promise<void> {
    throw new Error('dropDatabase not implemented');
  }

  async renameTable(db: string, table: string, newName: string): Promise<void> {
    throw new Error('renameTable not implemented');
  }

  async dropTable(db: string, table: string): Promise<void> {
    throw new Error('dropTable not implemented');
  }

  async addColumn(db: string, table: string, spec: ColumnSpec): Promise<void> {
    throw new Error('addColumn not implemented');
  }

  async dropColumn(db: string, table: string, col: string): Promise<void> {
    throw new Error('dropColumn not implemented');
  }

  async modifyColumn(db: string, table: string, col: string, spec: ColumnSpec): Promise<void> {
    throw new Error('modifyColumn not implemented');
  }

  async changeEngine(db: string, table: string, engine: string): Promise<void> {
    throw new Error('changeEngine not implemented');
  }

  async changeCollation(db: string, table: string, collation: string): Promise<void> {
    throw new Error('changeCollation not implemented');
  }

  async runQuery(
    database: DatabaseName,
    sql: string,
    params?: unknown[],
    options?: QueryOptions
  ): Promise<QueryResult> {
    throw new Error('runQuery not implemented');
  }

  async withTransaction<T>(
    database: DatabaseName,
    work: (executor: AdapterExecutor) => Promise<T>
  ): Promise<T> {
    throw new Error('withTransaction not implemented');
  }

  async withConnection<T>(
    database: DatabaseName,
    work: (executor: AdapterExecutor) => Promise<T>
  ): Promise<T> {
    throw new Error('withConnection not implemented');
  }

  async executeStatement(
    executor: AdapterExecutor,
    sql: string,
    params?: unknown[],
    options?: QueryOptions
  ): Promise<unknown> {
    throw new Error('executeStatement not implemented');
  }

  async runQueryOnConnection(
    executor: AdapterExecutor,
    sql: string,
    params?: unknown[],
    options?: QueryOptions
  ): Promise<QueryResult> {
    throw new Error('runQueryOnConnection not implemented');
  }

  async *iterateTableRows(db: string, table: string, options?: TableOptions): AsyncGenerator<Row> {
    throw new Error('iterateTableRows not implemented');
  }

  async *iterateQueryRows(database: DatabaseName, sql: string, options?: QueryOptions): AsyncGenerator<Row> {
    throw new Error('iterateQueryRows not implemented');
  }

  quoteIdentifier(_value: unknown): string {
    throw new Error('quoteIdentifier not implemented');
  }

  escapeValue(_value: unknown): string {
    throw new Error('escapeValue not implemented');
  }

  async getServerInfo(): Promise<{ version: string; uptime: unknown }> {
    throw new Error('getServerInfo not implemented');
  }

  async getRowByKey(db: string, table: string, rowKey: Row): Promise<Row | null> {
    throw new Error('getRowByKey not implemented');
  }
}
