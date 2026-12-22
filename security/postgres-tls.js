'use strict';

function postgresTlsOptions(config) {
  const enabled = [true, 1, '1', 'true', 'on'].includes(config.ssl);
  return enabled ? { rejectUnauthorized: true, servername: config.servername || config.host } : false;
}

module.exports = { postgresTlsOptions };
