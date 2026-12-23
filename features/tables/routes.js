'use strict';

const express = require('express');
const { createTableController } = require('./controller');
const { requireAdapter } = require('../../middleware/require-adapter');

function createTableRouter() {
  const router = express.Router();
  const controller = createTableController();
  router.use(requireAdapter);
  router.get('/:db/:table/structure', controller.structure);
  router.get('/:db/:table/browse', controller.browse);
  router.get('/:db/:table/insert', controller.showInsert);
  router.post('/:db/:table/insert', controller.insert);
  router.get('/:db/:table/edit/:rowKey', controller.showEdit);
  router.post('/:db/:table/edit/:rowKey', controller.edit);
  router.post('/:db/:table/delete/:rowKey', controller.remove);
  router.post('/:db/:table/delete-multi', controller.removeMultiple);
  router.post('/:db/:table/truncate', controller.truncate);
  router.get('/:db/:table/structure/add-column', controller.showAddColumn);
  router.post('/:db/:table/structure/add-column', controller.addColumn);
  router.post('/:db/:table/structure/drop-column/:col', controller.dropColumn);
  router.get('/:db/:table/structure/modify-column/:col', controller.showModifyColumn);
  router.post('/:db/:table/structure/modify-column/:col', controller.modifyColumn);
  router.post('/:db/:table/structure/rename', controller.rename);
  router.post('/:db/:table/structure/drop', controller.drop);
  router.post('/:db/:table/structure/change-engine', controller.changeEngine);
  router.post('/:db/:table/structure/change-collation', controller.changeCollation);
  router.get('/:db/:table/export', controller.showExport);
  router.post('/:db/:table/export', controller.exportTable);
  return router;
}

module.exports = { createTableRouter };
