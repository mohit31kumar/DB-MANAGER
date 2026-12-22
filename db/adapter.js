'use strict';

class DbAdapter {
  constructor(config) {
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

  async getDatabases() {
    throw new Error('getDatabases not implemented');
  }

  async getTables(db) {
    throw new Error('getTables not implemented');
  }

  async getTableStructure(db, table) {
    throw new Error('getTableStructure not implemented');
  }

  async getTableIndexes(db, table) {
    throw new Error('getTableIndexes not implemented');
  }

  async getTableCreateSQL(db, table) {
    throw new Error('getTableCreateSQL not implemented');
  }

  async getPrimaryKeys(db, table) {
    throw new Error('getPrimaryKeys not implemented');
  }

  async getTableData(db, table, options) {
    throw new Error('getTableData not implemented');
  }

  async insertRow(db, table, values) {
    throw new Error('insertRow not implemented');
  }

  async updateRow(db, table, rowKey, values) {
    throw new Error('updateRow not implemented');
  }

  async deleteRow(db, table, rowKey) {
    throw new Error('deleteRow not implemented');
  }

  async deleteMulti(db, table, rowKeys) {
    throw new Error('deleteMulti not implemented');
  }

  async truncate(db, table) {
    throw new Error('truncate not implemented');
  }

  async createDatabase(name, collation) {
    throw new Error('createDatabase not implemented');
  }

  async dropDatabase(name) {
    throw new Error('dropDatabase not implemented');
  }

  async renameTable(db, table, newName) {
    throw new Error('renameTable not implemented');
  }

  async dropTable(db, table) {
    throw new Error('dropTable not implemented');
  }

  async addColumn(db, table, spec) {
    throw new Error('addColumn not implemented');
  }

  async dropColumn(db, table, col) {
    throw new Error('dropColumn not implemented');
  }

  async modifyColumn(db, table, col, spec) {
    throw new Error('modifyColumn not implemented');
  }

  async changeEngine(db, table, engine) {
    throw new Error('changeEngine not implemented');
  }

  async changeCollation(db, table, collation) {
    throw new Error('changeCollation not implemented');
  }

  async runQuery(database, sql, params, options) {
    throw new Error('runQuery not implemented');
  }

  async withTransaction(database, work) {
    throw new Error('withTransaction not implemented');
  }

  async withConnection(database, work) {
    throw new Error('withConnection not implemented');
  }

  async executeStatement(executor, sql, params, options) {
    throw new Error('executeStatement not implemented');
  }

  async runQueryOnConnection(executor, sql, params, options) {
    throw new Error('runQueryOnConnection not implemented');
  }

  async *iterateTableRows(db, table, options) {
    throw new Error('iterateTableRows not implemented');
  }

  async *iterateQueryRows(database, sql, options) {
    throw new Error('iterateQueryRows not implemented');
  }

  quoteIdentifier(_value) {
    throw new Error('quoteIdentifier not implemented');
  }

  escapeValue(_value) {
    throw new Error('escapeValue not implemented');
  }

  async getServerInfo() {
    throw new Error('getServerInfo not implemented');
  }

  async getRowByKey(db, table, rowKey) {
    throw new Error('getRowByKey not implemented');
  }
}

module.exports = DbAdapter;
