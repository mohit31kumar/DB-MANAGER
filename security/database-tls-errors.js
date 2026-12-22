'use strict';

const CA_CONFIGURATION_HINT =
  'Configure the issuing CA with NODE_EXTRA_CA_CERTS=/absolute/path/to/ca.pem before starting Node.js.';

function getErrorDetails(error) {
  const codes = [];
  const messages = [];
  const seen = new Set();
  let current = error;

  while (current && !seen.has(current)) {
    seen.add(current);
    if (current.code) codes.push(String(current.code));
    if (current.message) messages.push(String(current.message));
    current = current.cause;
  }

  return { codes, text: messages.join(' ').toLowerCase() };
}

function actionableDatabaseTlsError(error) {
  const { codes, text } = getErrorDetails(error);
  let message;

  if (codes.includes('ERR_TLS_CERT_ALTNAME_INVALID') || text.includes('hostname/ip does not match')) {
    message =
      'The TLS certificate hostname does not match the database host. Connect using a hostname listed in the certificate, or install a certificate with the correct DNS/IP subject alternative name.';
  } else if (
    codes.some((code) =>
      [
        'DEPTH_ZERO_SELF_SIGNED_CERT',
        'SELF_SIGNED_CERT_IN_CHAIN',
        'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
      ].includes(code)
    ) ||
    text.includes('self-signed certificate')
  ) {
    message = `The database TLS certificate is untrusted. ${CA_CONFIGURATION_HINT}`;
  } else if (
    codes.some((code) => ['UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code)) ||
    /unable to get (?:local )?issuer certificate|unable to verify the first certificate|certificate chain.*(?:incomplete|missing)/.test(
      text
    )
  ) {
    message = `The database TLS certificate chain is incomplete or its CA is missing from Node.js trust. ${CA_CONFIGURATION_HINT}`;
  } else if (
    codes.includes('HANDSHAKE_NO_SSL_SUPPORT') ||
    codes.includes('ER_SSL_NOT_SUPPORTED') ||
    /server does not support ssl|server does not support tls|ssl is not enabled on the server|tls is not supported/.test(
      text
    )
  ) {
    message =
      'The database server does not support TLS. Enable TLS on the server; for an explicitly enabled private development host only, non-TLS access can be allowed with ALLOW_PRIVATE_DB_HOSTS=true and DATABASE_TLS_REQUIRED=false.';
  } else {
    return error;
  }

  const actionable = new Error(message, { cause: error });
  if (error.code) actionable.code = error.code;
  return actionable;
}

module.exports = { actionableDatabaseTlsError };
