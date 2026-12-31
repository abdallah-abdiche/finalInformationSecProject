// Hosting support: a password in front of this intentionally vulnerable app,
// and the built frontend served from the same process as the API.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const COOKIE = 'lab_gate';
const DIST = path.resolve(__dirname, '..', 'E_commerce_frontEnd', 'dist');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

const page = (message) => `<!doctype html><meta name="viewport" content="width=device-width">
<title>Private lab</title><body style="font-family:sans-serif;max-width:20rem;margin:20vh auto">
<h1>Private lab</h1><p>${message}</p>
<form method="post" action="/__gate"><input type="password" name="password" required autofocus>
<button>Enter</button></form>`;

function passwordGate(app) {
  const password = process.env.LAB_PASSWORD;
  if (!password) {
    if (process.env.RAILWAY_ENVIRONMENT_ID) {
      console.error('LAB_PASSWORD is not set. Refusing to start: this app is intentionally vulnerable.');
      process.exit(1);
    }
    return; // local lab use
  }

  const token = crypto.createHmac('sha256', password).update(COOKIE).digest('hex');

  app.use((req, res, next) => {
    // Keeps the CDN from serving gated content to someone without the cookie.
    res.set('Cache-Control', 'private, no-store');
    const cookies = (req.headers.cookie || '').split(';').map((c) => c.trim());
    if (cookies.some((c) => same(c, `${COOKIE}=${token}`))) return next();

    if (req.method === 'POST' && req.path === '/__gate') {
      return express.urlencoded({ extended: false })(req, res, () => {
        if (!same(req.body?.password ?? '', password)) {
          return res.status(401).send(page('Wrong password.'));
        }
        res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax' });
        res.redirect(303, '/');
      });
    }
    res.status(401).send(page('Enter the lab password.'));
  });
}

// Call after every API route. Does nothing until the frontend has been built.
function serveFrontend(app) {
  if (!fs.existsSync(DIST)) return;
  app.use(express.static(DIST));
  app.get(/^\/(?!api(\/|$)).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

module.exports = { passwordGate, serveFrontend };
