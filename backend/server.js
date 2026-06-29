require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');

const db = require('./db');
const { verifyEntraToken, requireAdmin } = require('./auth');
const claudeProxy = require('./proxy');
const adminRouter = require('./admin');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(helmet({ contentSecurityPolicy: false }));
app.use(morgan('combined'));
app.use(express.json({ limit: '10mb' }));

const corsOptions = {
  origin: process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',')
    : '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-User-Email'],
};
app.use(cors(corsOptions));

const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: 'Too many requests, please slow down.' },
});

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: { error: 'Too many admin requests.' },
});

// Health check (unauthenticated)
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Claude proxy endpoint — called by users
app.post('/v1/messages', proxyLimiter, verifyEntraToken, claudeProxy);

// Admin API — requires admin role
app.use('/api/admin', adminLimiter, verifyEntraToken, requireAdmin, adminRouter);

// Auth exchange — swaps Entra token for session info
app.post('/auth/verify', verifyEntraToken, (req, res) => {
  res.json({
    ok: true,
    user: req.user,
    isAdmin: req.user.isAdmin,
  });
});

// Serve frontend SPA
app.use(express.static(path.join(__dirname, '../frontend/public')));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/public/index.html'));
});

db.initialize();

app.listen(PORT, () => {
  console.log(`Claude Audit Portal running on port ${PORT}`);
});

module.exports = app;
