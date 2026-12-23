'use strict';

const express = require('express');
const { createIndexController } = require('./controller');

function createIndexRouter(dependencies) {
  const router = express.Router();
  const controller = createIndexController(dependencies);
  router.get('/', controller.dashboard);
  return router;
}

module.exports = { createIndexRouter };
