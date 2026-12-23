'use strict';

const express = require('express');
const { createImportController } = require('./controller');
const { requireAdapter } = require('../../middleware/require-adapter');

function createImportRouter(dependencies) {
  const router = express.Router();
  const controller = createImportController(dependencies);
  router.use(requireAdapter);
  router.get('/', controller.show);
  router.get('/progress/:operationId', controller.progress);
  router.post('/sql', controller.upload.single('sqlfile'), controller.importSql);
  router.post('/csv', controller.upload.single('csvfile'), controller.importCsv);
  router.use(controller.uploadError);
  return router;
}

module.exports = { createImportRouter };
