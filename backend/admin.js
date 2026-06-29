const express = require('express');
const router = express.Router();
const db = require('./db');

// GET /api/admin/logs
router.get('/logs', (req, res) => {
  const { page, limit, label, user, search, dateFrom, dateTo, blocked } = req.query;
  try {
    const result = db.getLogs({
      page: parseInt(page) || 1,
      limit: Math.min(parseInt(limit) || 50, 200),
      label,
      user,
      search,
      dateFrom,
      dateTo,
      blocked,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/stats
router.get('/stats', (req, res) => {
  try {
    res.json(db.getStats());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/logs/export  (CSV)
router.get('/logs/export', (req, res) => {
  try {
    const result = db.getLogs({ limit: 10000, ...req.query });
    const headers = ['id','created_at','user_email','user_name','model','label','blocked','prompt','response','input_tokens','output_tokens','duration_ms'];
    const csv = [
      headers.join(','),
      ...result.rows.map(row =>
        headers.map(h => {
          const val = String(row[h] ?? '').replace(/"/g, '""');
          return `"${val}"`;
        }).join(',')
      ),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="audit-export-${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/admins
router.get('/admins', (req, res) => {
  res.json(db.getAdmins());
});

// POST /api/admin/admins
router.post('/admins', (req, res) => {
  const { email } = req.body;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid email required' });
  }
  db.addAdmin(email.toLowerCase().trim(), req.user.email);
  res.json({ ok: true });
});

// DELETE /api/admin/admins/:email
router.delete('/admins/:email', (req, res) => {
  const { email } = req.params;
  if (email.toLowerCase() === req.user.email.toLowerCase()) {
    return res.status(400).json({ error: 'You cannot remove yourself' });
  }
  db.removeAdmin(email);
  res.json({ ok: true });
});

module.exports = router;
