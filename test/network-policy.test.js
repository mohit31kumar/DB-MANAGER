'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  DatabaseTargetBlockedError,
  assertDatabaseTarget,
  assertPublicDatabaseTarget,
  isPublicAddress
} = require('../security/network-policy');

test('recognizes public and non-public IP addresses', () => {
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  assert.equal(isPublicAddress('10.0.0.1'), false);
  assert.equal(isPublicAddress('127.0.0.1'), false);
  assert.equal(isPublicAddress('169.254.169.254'), false);
  assert.equal(isPublicAddress('::1'), false);
  assert.equal(isPublicAddress('fc00::1'), false);
});

test('private opt-in permits loopback and LAN addresses but never metadata and special ranges', async () => {
  for (const host of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.1.1',
    '::1',
    'fd01::1',
    '::ffff:127.0.0.1'
  ]) {
    assert.equal((await assertDatabaseTarget({ host, port: 3306, allowPrivate: true })).connectHost, host);
  }
  const local = await assertDatabaseTarget({
    host: 'localhost',
    port: 5432,
    allowPrivate: true,
    lookup: async () => [{ address: '127.0.0.1', family: 4 }]
  });
  assert.equal(local.connectHost, '127.0.0.1');
  for (const host of [
    'metadata.google.internal',
    'instance-data.ec2.internal',
    '169.254.169.254',
    '::ffff:169.254.169.254',
    'fd00:ec2::254',
    'fd20:ce::254',
    '168.63.129.16',
    '100.100.100.200',
    '0.0.0.0',
    '::',
    '224.0.0.1',
    'fe80::1',
    '192.0.2.1'
  ]) {
    await assert.rejects(
      assertDatabaseTarget({ host, port: 3306, allowPrivate: true }),
      DatabaseTargetBlockedError
    );
  }
  await assert.rejects(
    assertDatabaseTarget({
      host: 'db.local',
      port: 3306,
      allowPrivate: true,
      lookup: async () => [
        { address: '192.168.1.1', family: 4 },
        { address: 'fd00:ec2::254', family: 6 }
      ]
    }),
    DatabaseTargetBlockedError
  );
});

test('allows a hostname only when every resolved address is public', async () => {
  const result = await assertPublicDatabaseTarget({
    host: 'db.example.com',
    port: 5432,
    lookup: async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '2001:4860:4860::8888', family: 6 }
    ]
  });

  assert.equal(result.host, 'db.example.com');
  assert.equal(result.port, 5432);
  assert.deepEqual(result.addresses, ['8.8.8.8', '2001:4860:4860::8888']);
  assert.equal(result.connectHost, '8.8.8.8');
});

test('blocks hostnames resolving to any private address', async () => {
  await assert.rejects(
    assertPublicDatabaseTarget({
      host: 'rebinding.example.com',
      port: 3306,
      lookup: async () => [
        { address: '8.8.8.8', family: 4 },
        { address: '10.0.0.10', family: 4 }
      ]
    }),
    DatabaseTargetBlockedError
  );
});

test('blocks localhost, metadata, private literals, and invalid ports', async () => {
  const blocked = [
    { host: 'localhost', port: 3306 },
    { host: 'metadata.google.internal', port: 3306 },
    { host: '127.0.0.1', port: 3306 },
    { host: '169.254.169.254', port: 3306 },
    { host: '8.8.8.8', port: 70000 }
  ];

  for (const target of blocked) {
    await assert.rejects(assertPublicDatabaseTarget(target), DatabaseTargetBlockedError);
  }
});
