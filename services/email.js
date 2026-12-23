'use strict';

const nodemailer = require('nodemailer');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function createEmailService(config, { logger = console, transporter } = {}) {
  if (config.email.deliveryMode === 'log') {
    return {
      async sendVerificationEmail({ email, username, verificationUrl }) {
        logger.info(`[development email] Verify ${username} <${email}>: ${verificationUrl}`);
      }
    };
  }

  const smtp = config.email.smtp;
  const mailer =
    transporter ||
    nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      requireTLS: config.isProduction && !smtp.secure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 30000,
      auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined
    });

  return {
    async sendVerificationEmail({ email, username, verificationUrl }) {
      const safeUsername = escapeHtml(username);
      const safeUrl = escapeHtml(verificationUrl);
      await mailer.sendMail({
        from: smtp.from,
        to: email,
        subject: 'Verify your DB Manager email',
        text: `Hello ${username},\n\nVerify your DB Manager email by opening this link:\n${verificationUrl}\n\nIf you did not create this account, ignore this message.`,
        html: `<p>Hello ${safeUsername},</p><p>Verify your DB Manager email to activate your account.</p><p><a href="${safeUrl}">Verify email address</a></p><p>If you did not create this account, ignore this message.</p>`
      });
    }
  };
}

module.exports = { createEmailService };
