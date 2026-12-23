'use strict';

const DEVELOPMENT_CREDENTIAL_KEY = 'v1:ZGItbWFuYWdlci1kZXYta2V5LTMyLWJ5dGVzLTAwMDA=';

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parsePositiveInteger(value, fallback, name) {
  const raw = String(value ?? fallback);
  const parsed = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2147483647) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function loadConfig(env = process.env) {
  const port = parsePositiveInteger(env.APP_PORT || env.PORT, 3000, 'APP_PORT');
  const nodeEnv = env.NODE_ENV || 'development';
  const appBaseUrl = (env.APP_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port,
    appBaseUrl,
    sessionSecret: env.SESSION_SECRET || '',
    registrationEnabled: parseBoolean(env.REGISTRATION_ENABLED, true),
    requestBodyLimit: env.REQUEST_BODY_LIMIT || '100kb',
    uploadLimitBytes: parsePositiveInteger(env.UPLOAD_LIMIT_BYTES, 50 * 1024 * 1024, 'UPLOAD_LIMIT_BYTES'),
    operations: {
      queryMaxRows: parsePositiveInteger(env.QUERY_MAX_ROWS, 500, 'QUERY_MAX_ROWS'),
      queryExportMaxRows: parsePositiveInteger(env.QUERY_EXPORT_MAX_ROWS, 10_000, 'QUERY_EXPORT_MAX_ROWS'),
      queryTimeoutMs: parsePositiveInteger(env.QUERY_TIMEOUT_MS, 30_000, 'QUERY_TIMEOUT_MS'),
      exportMaxRows: parsePositiveInteger(env.EXPORT_MAX_ROWS, 100_000, 'EXPORT_MAX_ROWS'),
      exportMaxBytes: parsePositiveInteger(env.EXPORT_MAX_BYTES, 100 * 1024 * 1024, 'EXPORT_MAX_BYTES'),
      exportBatchRows: parsePositiveInteger(env.EXPORT_BATCH_ROWS, 500, 'EXPORT_BATCH_ROWS'),
      importMaxRows: parsePositiveInteger(env.IMPORT_MAX_ROWS, 100_000, 'IMPORT_MAX_ROWS'),
      importMaxStatements: parsePositiveInteger(env.IMPORT_MAX_STATEMENTS, 10_000, 'IMPORT_MAX_STATEMENTS'),
      importStatementMaxBytes: parsePositiveInteger(
        env.IMPORT_STATEMENT_MAX_BYTES,
        2 * 1024 * 1024,
        'IMPORT_STATEMENT_MAX_BYTES'
      ),
      importStatementTimeoutMs: parsePositiveInteger(
        env.IMPORT_STATEMENT_TIMEOUT_MS,
        30_000,
        'IMPORT_STATEMENT_TIMEOUT_MS'
      ),
      csvFieldMaxBytes: parsePositiveInteger(env.CSV_FIELD_MAX_BYTES, 1024 * 1024, 'CSV_FIELD_MAX_BYTES')
    },
    runtime: {
      shutdownTimeoutMs: parsePositiveInteger(env.SHUTDOWN_TIMEOUT_MS, 25000, 'SHUTDOWN_TIMEOUT_MS'),
      readinessTimeoutMs: parsePositiveInteger(env.READINESS_TIMEOUT_MS, 2000, 'READINESS_TIMEOUT_MS'),
      maxRequests: parsePositiveInteger(env.MAX_ACTIVE_REQUESTS, 100, 'MAX_ACTIVE_REQUESTS'),
      metricsIntervalMs: parsePositiveInteger(env.METRICS_INTERVAL_MS, 60000, 'METRICS_INTERVAL_MS'),
      maxAdapters: parsePositiveInteger(env.MAX_CACHED_ADAPTERS, 32, 'MAX_CACHED_ADAPTERS'),
      maxUserAdapters: parsePositiveInteger(env.MAX_USER_ADAPTERS, 4, 'MAX_USER_ADAPTERS'),
      adapterIdleMs: parsePositiveInteger(env.ADAPTER_IDLE_MS, 300000, 'ADAPTER_IDLE_MS'),
      poolSize: parsePositiveInteger(env.EXTERNAL_POOL_SIZE, 4, 'EXTERNAL_POOL_SIZE'),
      maxPgPools: parsePositiveInteger(env.MAX_POSTGRES_POOLS, 4, 'MAX_POSTGRES_POOLS')
    },
    session: {
      ttlHours: parsePositiveInteger(env.SESSION_TTL_HOURS, 24, 'SESSION_TTL_HOURS')
    },
    auth: {
      maxFailedAttempts: parsePositiveInteger(env.AUTH_MAX_FAILED_ATTEMPTS, 5, 'AUTH_MAX_FAILED_ATTEMPTS'),
      lockoutMinutes: parsePositiveInteger(env.AUTH_LOCKOUT_MINUTES, 15, 'AUTH_LOCKOUT_MINUTES')
    },
    security: {
      csrfEnabled: parseBoolean(env.CSRF_ENABLED, true),
      allowPrivateDbHosts: parseBoolean(env.ALLOW_PRIVATE_DB_HOSTS, false),
      databaseTlsRequired: parseBoolean(env.DATABASE_TLS_REQUIRED, true)
    },
    internalDatabase: {
      ssl: parseBoolean(env.INTERNAL_DB_SSL, false)
    },
    credentials: {
      currentVersion: env.CREDENTIAL_ENCRYPTION_CURRENT_VERSION || 'v1',
      keyRing: env.CREDENTIAL_ENCRYPTION_KEYS || DEVELOPMENT_CREDENTIAL_KEY,
      usesDevelopmentKey: !env.CREDENTIAL_ENCRYPTION_KEYS
    },
    email: {
      deliveryMode: env.EMAIL_DELIVERY_MODE || (nodeEnv === 'production' ? 'smtp' : 'log'),
      verificationTtlMinutes: parsePositiveInteger(
        env.EMAIL_VERIFICATION_TTL_MINUTES,
        30,
        'EMAIL_VERIFICATION_TTL_MINUTES'
      ),
      resendCooldownSeconds: parsePositiveInteger(
        env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS,
        60,
        'EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS'
      ),
      smtp: {
        host: env.SMTP_HOST || '',
        port: parsePositiveInteger(env.SMTP_PORT, 587, 'SMTP_PORT'),
        secure: parseBoolean(env.SMTP_SECURE, false),
        user: env.SMTP_USER || '',
        password: env.SMTP_PASSWORD || '',
        from: env.SMTP_FROM || ''
      }
    }
  };
}

function validateConfig(config) {
  const errors = [];
  if (config.port > 65535) errors.push('APP_PORT (or PORT) must be at most 65535.');
  if (config.runtime.maxUserAdapters > config.runtime.maxAdapters) {
    errors.push('MAX_USER_ADAPTERS cannot exceed MAX_CACHED_ADAPTERS.');
  }

  try {
    const url = new URL(config.appBaseUrl);
    if (!['http:', 'https:'].includes(url.protocol)) {
      errors.push('APP_BASE_URL must use http or https.');
    }
    if (config.isProduction && url.protocol !== 'https:') {
      errors.push('APP_BASE_URL must use https in production.');
    }
  } catch {
    errors.push('APP_BASE_URL must be a valid absolute URL.');
  }

  if (config.isProduction && config.sessionSecret.length < 32) {
    errors.push('SESSION_SECRET must contain at least 32 characters in production.');
  }

  if (config.isProduction && config.credentials.usesDevelopmentKey) {
    errors.push('CREDENTIAL_ENCRYPTION_KEYS must be explicitly configured in production.');
  }

  if (config.isProduction && !config.security.csrfEnabled) {
    errors.push('CSRF_ENABLED must be true in production.');
  }

  if (config.nodeEnv !== 'development' && config.security.allowPrivateDbHosts) {
    errors.push('ALLOW_PRIVATE_DB_HOSTS may only be enabled in development.');
  }

  if (config.nodeEnv !== 'development' && !config.security.databaseTlsRequired) {
    errors.push('DATABASE_TLS_REQUIRED must be true outside development.');
  }

  if (config.nodeEnv !== 'development' && !config.internalDatabase.ssl) {
    errors.push('INTERNAL_DB_SSL must be true outside development.');
  }

  if (!['smtp', 'log'].includes(config.email.deliveryMode)) {
    errors.push('EMAIL_DELIVERY_MODE must be either smtp or log.');
  }

  if (config.isProduction && config.email.deliveryMode !== 'smtp') {
    errors.push('EMAIL_DELIVERY_MODE must be smtp in production.');
  }

  if (config.registrationEnabled && config.email.deliveryMode === 'smtp') {
    if (!config.email.smtp.host) errors.push('SMTP_HOST is required when registration is enabled.');
    if (!config.email.smtp.from) errors.push('SMTP_FROM is required when registration is enabled.');
    if (Boolean(config.email.smtp.user) !== Boolean(config.email.smtp.password)) {
      errors.push('SMTP_USER and SMTP_PASSWORD must either both be set or both be omitted.');
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid configuration:\n- ${errors.join('\n- ')}`);
  }
}

module.exports = { loadConfig, parseBoolean, validateConfig };
