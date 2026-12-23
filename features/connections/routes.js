'use strict';

const express = require('express');
const { createConnectionsController } = require('./controller');

function createConnectionsRouter(dependencies) {
  const router = express.Router();
  const controller = createConnectionsController(dependencies);
  router.use(controller.requireAuth);
  router.use(controller.setTlsOptions);
  router.get('/', controller.list);
  router.get('/add', controller.showAdd);
  router.post('/add', controller.add);
  router.get('/:id/edit', controller.showEdit);
  router.post('/:id/edit', controller.edit);
  router.post('/:id/delete', controller.remove);
  router.post('/:id/activate', controller.activate);
  router.post('/test', controller.test);
  return router;
}

module.exports = { createConnectionsRouter };
