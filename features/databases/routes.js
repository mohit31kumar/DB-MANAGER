'use strict';

const express = require('express');
const { createDatabaseController } = require('./controller');
const { requireAdapter } = require('../../middleware/require-adapter');

function createDatabaseRouter() {
  const router = express.Router();
  const controller = createDatabaseController();
  router.use(requireAdapter);
  router.get('/:name', controller.show);
  router.post('/create', controller.create);
  router.post('/:name/drop', controller.drop);
  router.post('/:name/export', controller.exportDatabase);
  return router;
}

module.exports = { createDatabaseRouter };
