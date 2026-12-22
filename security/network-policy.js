'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');
const ipaddr = require('ipaddr.js');

const BLOCKED_HOSTNAMES = new Set([
  'metadata',
  'metadata.google',
  'metadata.google.internal',
  'instance-data',
  'instance-data.ec2.internal'
]);
const BLOCKED_ADDRESSES = new Set(['168.63.129.16', 'fd00:ec2::254', 'fd20:ce::254']);

class DatabaseTargetBlockedError extends Error {
  constructor(message = 'This database host is not allowed.') {
    super(message);
    this.name = 'DatabaseTargetBlockedError';
    this.code = 'BLOCKED_DATABASE_HOST';
  }
}

function normalizeHost(host) {
  let normalized = String(host || '')
    .trim()
    .toLowerCase();
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }
  normalized = normalized.replace(/\.$/, '');

  if (!normalized || normalized.length > 253 || /[\s/@\\]/.test(normalized) || normalized.includes('%')) {
    throw new DatabaseTargetBlockedError('Enter a valid database hostname or IP address.');
  }

  return normalized;
}

function validatePort(port) {
  const parsed = Number.parseInt(port, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new DatabaseTargetBlockedError('Enter a valid database port.');
  }
  return parsed;
}

function addressRange(address) {
  if (!net.isIP(address) || !ipaddr.isValid(address)) return 'invalid';

  let parsed = ipaddr.parse(address);
  if (parsed.kind() === 'ipv6' && parsed.isIPv4MappedAddress()) {
    parsed = parsed.toIPv4Address();
  }

  if (BLOCKED_ADDRESSES.has(parsed.toString())) return 'blocked';
  return parsed.range();
}

function isPublicAddress(address) {
  return addressRange(address) === 'unicast';
}

function isPrivateDatabaseAddress(address) {
  return ['loopback', 'private', 'uniqueLocal'].includes(addressRange(address));
}

function assertAllowedHostname(host, allowPrivate) {
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    (!allowPrivate &&
      (host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal')))
  ) {
    throw new DatabaseTargetBlockedError();
  }
}

async function resolveAddresses(host, lookup = dns.lookup) {
  if (net.isIP(host)) return [{ address: host, family: net.isIP(host) }];

  try {
    return await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new DatabaseTargetBlockedError('The database hostname could not be resolved.');
  }
}

async function assertDatabaseTarget({ host, port, lookup = dns.lookup, allowPrivate = false }) {
  const normalizedHost = normalizeHost(host);
  const normalizedPort = validatePort(port);
  assertAllowedHostname(normalizedHost, allowPrivate);

  const addresses = await resolveAddresses(normalizedHost, lookup);
  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new DatabaseTargetBlockedError('The database hostname did not resolve to an address.');
  }

  if (
    addresses.some(
      ({ address }) => !isPublicAddress(address) && !(allowPrivate && isPrivateDatabaseAddress(address))
    )
  ) {
    throw new DatabaseTargetBlockedError();
  }

  const uniqueAddresses = [...new Set(addresses.map(({ address }) => address))];

  return {
    host: normalizedHost,
    port: normalizedPort,
    addresses: uniqueAddresses,
    connectHost: uniqueAddresses[0]
  };
}

async function assertPublicDatabaseTarget(options) {
  return assertDatabaseTarget({ ...options, allowPrivate: false });
}

module.exports = {
  DatabaseTargetBlockedError,
  assertDatabaseTarget,
  assertPublicDatabaseTarget,
  isPrivateDatabaseAddress,
  isPublicAddress,
  normalizeHost,
  validatePort
};
