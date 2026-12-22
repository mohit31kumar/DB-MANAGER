'use strict';

const net = require('node:net');

// mysql2 derives TLS identity from its configured host, not ssl.servername.
// Keep the original hostname for certificate verification, while the TCP
// socket connects directly to the address already validated by the policy.
function mysqlTransport(config) {
  const port = config.port || 3306;
  const host = config.servername || config.host;
  return {
    host,
    port,
    ...(config.servername ? { stream: () => net.connect({ host: config.host, port }) } : {}),
    ssl: config.ssl ? { rejectUnauthorized: true, verifyIdentity: true } : false
  };
}

module.exports = { mysqlTransport };
