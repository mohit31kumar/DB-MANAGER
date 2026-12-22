'use strict';

function sanitizeDownloadFilename(value, extension) {
  const source = String(value || 'export')
    .replaceAll('\\', '/')
    .split('/')
    .pop();
  const base = source
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 120);
  const safeBase = base || 'export';
  const safeExtension = String(extension || 'dat')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 10);
  return `${safeBase}.${safeExtension || 'dat'}`;
}

function setDownloadHeaders(res, filename, contentType) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Trailer', 'X-DB-Manager-Truncated');
}

module.exports = { sanitizeDownloadFilename, setDownloadHeaders };
