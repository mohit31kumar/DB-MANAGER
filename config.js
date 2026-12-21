'use strict';

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function parsePositiveInteger(value, fallback, name) {
  const parsed = Number.parseInt(value ?? fallback, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function loadConfig(env = process.env) {
  const port = parsePositiveInteger(env.APP_PORT, 3000, 'APP_PORT');
  const nodeEnv = env.NODE_ENV || 'development';
  const appBaseUrl = (env.APP_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port,
    appBaseUrl,
    sessionSecret: env.SESSION_SECRET || '',
    registrationEnabled: parseBoolean(env.REGISTRATION_ENABLED, true),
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

module.exports = { loadConfig, validateConfig };
