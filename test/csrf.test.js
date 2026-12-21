'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const session = require('express-session');
const request = require('supertest');

const { createCsrfProtection } = require('../security/csrf');

function createCsrfApp() {
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.use(
    session({
      secret: 'csrf-test-secret',
      resave: false,
      saveUninitialized: false
    })
  );
  app.use(createCsrfProtection());
  app.get('/token', (_req, res) => res.json({ token: res.locals.csrfToken }));
  app.post('/mutate', (_req, res) => res.sendStatus(204));
  app.use((err, _req, res, _next) => res.status(err.status || 500).send(err.code));
  return app;
}

test('rejects unsafe requests without the session CSRF token', async () => {
  const agent = request.agent(createCsrfApp());
  await agent.get('/token');
  const response = await agent.post('/mutate').type('form').send({});

  assert.equal(response.status, 403);
  assert.equal(response.text, 'INVALID_CSRF_TOKEN');
});

test('accepts matching form and header CSRF tokens', async () => {
  const agent = request.agent(createCsrfApp());
  const tokenResponse = await agent.get('/token');
  const token = tokenResponse.body.token;

  assert.equal((await agent.post('/mutate').type('form').send({ _csrf: token })).status, 204);
  assert.equal((await agent.post('/mutate').set('X-CSRF-Token', token)).status, 204);
});
