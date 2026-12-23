'use strict';

const express = require('express');
const { createQueryController } = require('./controller');
const { requireAdapter } = require('../../middleware/require-adapter');

function createQueryRouter() {
  const router = express.Router();
  const controller = createQueryController();
  router.use(requireAdapter);
  router.get('/', controller.show);
  router.post('/execute', controller.execute);
  router.post('/format', controller.formatQuery);
  router.post('/export', controller.exportQuery);
  return router;
}

module.exports = { createQueryRouter };
