'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const request = require('supertest');

const { createApp } = require('../app');
const { createDatabaseConnectionPolicy } = require('../security/database-connection-policy');

function createFakeStore(initialUsers = []) {
  const users = initialUsers.map((user) => ({ ...user }));
  const connections = [];
  return {
    users,
    connections,
    async getUserCount() {
      return users.length;
    },
    async getUser(username) {
      return users.find((user) => user.username === username) || null;
    },
    async getUserByEmail(email) {
      return users.find((user) => user.email === email) || null;
    },
    async getUserById(id) {
      return users.find((user) => user.id === id) || null;
    },
    verifyPassword(password, hash) {
      return password === hash;
    },
    async getLoginLockout() {
      return { locked: false, retryAfter: 0 };
    },
    async recordLoginFailure() {
      return { locked: false, retryAfter: 0 };
    },
    async clearLoginFailures() {},
    async createUser(username, email, password) {
      const id = users.length + 1;
      users.push({
        id,
        username,
        email,
        password_hash: password,
        email_verified_at: null,
        created_at: new Date()
      });
      return id;
    },
    async setUserEmail(id, email) {
      const user = users.find((item) => item.id === id);
      user.email = email;
      user.email_verified_at = null;
      return user;
    },
    async getEmailVerificationRetryAfter() {
      return 0;
    },
    async getUserConnections(userId) {
      return connections.filter((conn) => conn.user_id === userId);
    },
    async getConnectionById(userId, connectionId, includePassword = false) {
      const connection = connections.find((conn) => conn.user_id === userId && conn.id === connectionId);
      if (!connection) return null;
      const result = { ...connection };
      if (!includePassword) delete result.password;
      return result;
    },
    async deleteConnection(userId, connectionId) {
      const index = connections.findIndex((conn) => conn.user_id === userId && conn.id === connectionId);
      if (index >= 0) connections.splice(index, 1);
    },
    async addConnection(userId, data) {
      const id = connections.length + 1;
      connections.push({ ...data, id, user_id: userId, username: data.user, database_name: data.database });
      return id;
    },
    async updateConnection(userId, id, data) {
      Object.assign(
        connections.find((conn) => conn.user_id === userId && conn.id === id),
        data
      );
    }
  };
}

function createTestApp(store, sentUsers = [], options = {}) {
  const config = {
    isProduction: false,
    sessionSecret: 'test-session-secret',
    registrationEnabled: true,
    session: { ttlHours: 24 },
    auth: { maxFailedAttempts: 5, lockoutMinutes: 15 },
    security: { csrfEnabled: options.csrfEnabled === true },
    email: { resendCooldownSeconds: 60 }
  };
  const policy = createDatabaseConnectionPolicy(options.databasePolicy);
  const db = {
    validateConnectionTarget: policy.validateConnectionTarget,
    isTlsOptional: () => policy.tlsOptional,
    async getAdapter() {
      return null;
    },
    async removePool() {},
    async testConnection() {
      return { success: true, ssl: false };
    }
  };
  const emailVerification = {
    async send(user) {
      sentUsers.push(user);
    },
    async confirm() {
      throw new Error('not used');
    }
  };
  return createApp({ config, store, db, emailVerification });
}

test('registers a new user and requires email verification', async () => {
  const store = createFakeStore();
  const sentUsers = [];
  const agent = request.agent(createTestApp(store, sentUsers));

  const registration = await agent.post('/register').type('form').send({
    username: 'new_user',
    email: 'new@example.com',
    password: 'password123',
    confirm_password: 'password123'
  });

  assert.equal(registration.status, 302);
  assert.equal(registration.headers.location, '/verify-email/pending?sent=1');
  assert.equal(store.users.length, 1);
  assert.equal(sentUsers.length, 1);

  const protectedPage = await agent.get('/');
  assert.equal(protectedPage.status, 302);
  assert.equal(protectedPage.headers.location, '/verify-email/pending');
});

test('development permits saving and editing a local non-TLS database, production policy rejects it', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'owner',
      email: 'owner@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20'
    }
  ]);
  const agent = request.agent(
    createTestApp(store, [], {
      databasePolicy: { nodeEnv: 'development', allowPrivateDbHosts: true, databaseTlsRequired: false }
    })
  );
  await agent.post('/login').type('form').send({ username: 'owner', password: 'password123' });
  const form = {
    name: 'local',
    host: '127.0.0.1',
    port: '3306',
    user: 'root',
    password: 'secret',
    db_type: 'mysql'
  };
  const page = await agent.get('/connections/add');
  assert.match(page.text, /Optional for explicitly enabled local\/private development/);
  const sslCheckbox = page.text.match(/<input class="form-check-input"[^>]*id="connSsl"[^>]*>/)[0];
  assert.doesNotMatch(sslCheckbox, /\bchecked\b/);
  assert.equal((await agent.post('/connections/add').type('form').send(form)).status, 302);
  assert.equal(store.connections[0].ssl, false);
  assert.equal(
    (
      await agent
        .post('/connections/1/edit')
        .type('form')
        .send({ ...form, host: '192.168.1.20' })
    ).status,
    302
  );
  assert.equal(store.connections[0].host, '192.168.1.20');
  assert.equal(
    (
      await agent
        .post('/connections/1/edit')
        .type('form')
        .send({ ...form, host: '169.254.169.254' })
    ).status,
    400
  );
  const production = request.agent(
    createTestApp(store, [], {
      databasePolicy: { nodeEnv: 'production', allowPrivateDbHosts: true, databaseTlsRequired: false }
    })
  );
  await production.post('/login').type('form').send({ username: 'owner', password: 'password123' });
  assert.equal(
    (
      await production
        .post('/connections/add')
        .type('form')
        .send({ ...form, ssl: 'on' })
    ).status,
    400
  );
  assert.equal((await production.post('/connections/1/edit').type('form').send(form)).status, 400);
});

test('legacy users are directed to add and verify an email', async () => {
  const store = createFakeStore([
    { id: 1, username: 'legacy', email: null, password_hash: 'old-password', email_verified_at: null }
  ]);
  const agent = request.agent(createTestApp(store));

  const login = await agent.post('/login').type('form').send({
    username: 'legacy',
    password: 'old-password'
  });

  assert.equal(login.status, 302);
  assert.equal(login.headers.location, '/verify-email/setup');
});

test('verified users can reach protected application routes', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'verified',
      email: 'verified@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20 10:00:00'
    }
  ]);
  const agent = request.agent(createTestApp(store));

  const login = await agent.post('/login').type('form').send({
    username: 'verified',
    password: 'password123'
  });
  assert.equal(login.headers.location, '/');

  const dashboard = await agent.get('/');
  assert.equal(dashboard.status, 302);
  assert.equal(dashboard.headers.location, '/connections/add?welcome=1');
});

test('one user cannot delete another user connection', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'user_a',
      email: 'a@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20 10:00:00'
    },
    {
      id: 2,
      username: 'user_b',
      email: 'b@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20 10:00:00'
    }
  ]);
  store.connections.push({
    id: 99,
    user_id: 2,
    name: 'User B database',
    host: '8.8.8.8',
    port: 3306,
    db_type: 'mysql'
  });
  const agent = request.agent(createTestApp(store));

  await agent.post('/login').type('form').send({ username: 'user_a', password: 'password123' });
  const response = await agent.post('/connections/99/delete');

  assert.equal(response.status, 302);
  assert.equal(store.connections.length, 1);
  assert.equal(store.connections[0].user_id, 2);
});

test('a verified user can activate only an owned connection', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'owner',
      email: 'owner@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20 10:00:00'
    }
  ]);
  store.connections.push({
    id: 10,
    user_id: 1,
    name: 'Owned database',
    host: '8.8.8.8',
    port: 3306,
    username: 'db_user',
    database_name: 'app',
    ssl: 1,
    db_type: 'mysql'
  });
  const agent = request.agent(createTestApp(store));

  await agent.post('/login').type('form').send({ username: 'owner', password: 'password123' });
  const activation = await agent.post('/connections/10/activate');
  assert.equal(activation.status, 302);
  assert.equal(activation.headers.location, '/');

  const connectionsPage = await agent.get('/connections');
  assert.equal(connectionsPage.status, 200);
  assert.match(connectionsPage.text, /Owned database/);
  assert.match(connectionsPage.text, /Active/);
});

test('anonymous users are redirected away from query execution routes', async () => {
  const response = await request(createTestApp(createFakeStore())).post('/query/execute').send({
    query: 'SELECT 1'
  });

  assert.equal(response.status, 302);
  assert.equal(response.headers.location, '/register');
});

test('locks username and IP authentication after five failed attempts', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'locked_user',
      email: 'locked@example.com',
      password_hash: 'correct-password',
      email_verified_at: '2026-12-20 10:00:00'
    }
  ]);
  let failures = 0;
  store.getLoginLockout = async () => ({ locked: failures >= 5, retryAfter: failures >= 5 ? 900 : 0 });
  store.recordLoginFailure = async () => {
    failures++;
    return { locked: failures >= 5, retryAfter: failures >= 5 ? 900 : 0 };
  };
  const agent = request.agent(createTestApp(store));

  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await agent
      .post('/login')
      .type('form')
      .send({ username: 'locked_user', password: 'wrong-password' });
    assert.equal(response.status, 401);
  }

  const lockedResponse = await agent
    .post('/login')
    .type('form')
    .send({ username: 'locked_user', password: 'wrong-password' });
  assert.equal(lockedResponse.status, 429);
  assert.equal(lockedResponse.headers['retry-after'], '900');

  const blockedResponse = await agent
    .post('/login')
    .type('form')
    .send({ username: 'locked_user', password: 'correct-password' });
  assert.equal(blockedResponse.status, 429);
  assert.equal(failures, 5);
});

test('applies browser security headers without exposing Express', async () => {
  const response = await request(createTestApp(createFakeStore())).get('/health');

  assert.equal(response.status, 200);
  assert.equal(response.headers['x-powered-by'], undefined);
  assert.match(response.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
});

test('does not render a saved database password on the edit page', async () => {
  const store = createFakeStore([
    {
      id: 1,
      username: 'owner',
      email: 'owner@example.com',
      password_hash: 'password123',
      email_verified_at: '2026-12-20 10:00:00'
    }
  ]);
  store.connections.push({
    id: 10,
    user_id: 1,
    name: 'Protected connection',
    host: 'db.example.com',
    port: 3306,
    username: 'db_user',
    password: 'never-render-this-secret',
    database_name: 'app',
    ssl: 1,
    db_type: 'mysql'
  });
  const agent = request.agent(createTestApp(store));
  await agent.post('/login').type('form').send({ username: 'owner', password: 'password123' });

  const response = await agent.get('/connections/10/edit');
  assert.equal(response.status, 200);
  assert.doesNotMatch(response.text, /never-render-this-secret/);
  assert.match(response.text, /Leave blank to keep the saved password/);
});

test('refuses production startup without a persistent session store', () => {
  assert.throws(
    () =>
      createApp({
        config: { isProduction: true, session: { ttlHours: 24 }, security: { csrfEnabled: true } },
        store: {},
        db: {},
        emailVerification: {}
      }),
    /persistent session store/
  );
});

test('integrates CSRF tokens into public registration', async () => {
  const store = createFakeStore();
  const agent = request.agent(createTestApp(store, [], { csrfEnabled: true }));
  const registrationPage = await agent.get('/register');
  const token = registrationPage.text.match(/name="csrf-token" content="([^"]+)"/)?.[1];
  assert.ok(token);

  const rejected = await agent.post('/register').type('form').send({
    username: 'csrf_user',
    email: 'csrf@example.com',
    password: 'password123',
    confirm_password: 'password123'
  });
  assert.equal(rejected.status, 403);

  const accepted = await agent.post('/register').type('form').send({
    _csrf: token,
    username: 'csrf_user',
    email: 'csrf@example.com',
    password: 'password123',
    confirm_password: 'password123'
  });
  assert.equal(accepted.status, 302);
  assert.equal(accepted.headers.location, '/verify-email/pending?sent=1');
});
