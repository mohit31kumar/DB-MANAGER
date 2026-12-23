'use strict';

const express = require('express');
const { createAuthController } = require('./controller');

function createAuthRouter(dependencies) {
  const router = express.Router();
  const controller = createAuthController(dependencies);
  router.get('/login', controller.showLogin);
  router.post('/login', controller.login);
  router.get('/register', controller.showRegister);
  router.post('/register', controller.registrationLimiter, controller.register);
  router.get('/verify-email/setup', controller.showEmailSetup);
  router.post('/verify-email/setup', controller.verificationEmailLimiter, controller.setupEmail);
  router.get('/verify-email/pending', controller.showPending);
  router.post('/verify-email/resend', controller.verificationEmailLimiter, controller.resendVerification);
  router.get('/verify-email/confirm', controller.confirmVerification);
  router.post('/logout', controller.logout);
  return router;
}

module.exports = { createAuthRouter };
