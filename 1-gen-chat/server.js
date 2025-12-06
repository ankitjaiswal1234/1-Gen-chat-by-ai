// server.js - Express + WebSocket signaling server with auth, simple moderation, and reporting
const express = require('express');
const http = require('http');
const path = require('path');
const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const session = require('express-session');
const bcrypt = require('bcrypt');
const helmet = require('helmet');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(helmet());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

// Simple session store (for demo). For production use Redis or another store.
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-please-change',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false } // when behind HTTPS set secure: true
}));

// In-memory user store - demo only
const users = new Map(); // username -> { id, username, passwordHash, createdAt }
const reports = []; // list of report objects
const blacklist = new Set(); // user ids blocked from matching

// Simple auth helpers
async function createUser(username, password) {
  if (users.has(username)) throw new Error('User exists');
  const id = uuidv4();
  const hash = await bcrypt.hash(password, 10);
  users.set(username, { id, username, passwordHash: hash, createdAt: Date.now() });
  return { id, username };
}
async function checkUser(username, password) {
  const u = users.get(username);
  if (!u) return null;
  const ok = await bcrypt.compare(password, u.passwordHash);
  return ok ? { id: u.id, username: u.username } : null;
}

// Auth routes
app.post('/signup', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'missing' });
  try {
    const user = await createUser(username, password);
    req.session.user = { id: user.id, username: user.username };
    res.json({ ok: true, user });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'missing' });
  const user = await checkUser(username, password);
  if (!user) return res.status(401).json({ error: 'invalid' });
  req.session.user = user;
  res.json({ ok: true, user });
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/me', (req, res) => {
  if (req.session && req.session.user) return res.json({ user: req.session.user });
  return res.json({ user: null });
});

// Reporting endpoint (users can report a partner)
app.post('/report', (req, res) => {
  const reporter = req.session && req.session.user ? req.session.user.username : 'anonymous';
  const { partnerId, reason, extra } = req.body;
  const r = { id: uuidv4(), time: Date.now(), reporter, partnerId, reason: reason || 'unspecified', extra: extra || null };
  reports.push(r);
  // Optionally auto-blacklist partnerId if reason severe (demo)
  if (reason && reason.toLowerCase().includes('explicit')) {
    blacklist.add(partnerId);
  }
  res.json({ ok: true, report: r });
});

// Admin: list reports + add blacklist (basic, no auth in demo)
app.get('/admin/reports', (req, res) => res.json({ reports, blacklist: Array.from(blacklist) }));
app.post('/admin/blacklist', (req, res) => {
  const { id } = req.body;
  if (!id) return res.status(400).json({ error: 'id required' });
  blacklist.add(id);
  res.json({ ok: true });
});

// ---- WebSocket signaling + matchmaking (same as demo earlier, with blacklist check)
const clients = new Map(); // id -> ws
const waitingQueue = [];
const pairs = new Map();

function send(ws, msg) {
  try { ws.send(JSON.stringify(msg)); } catch(e) {}
}

wss.on('connection', (ws, req) => {
  const id = uuidv4();
  clients.set(id, ws);
  ws.id = id;
  // Attach session info from cookie if present (not robust in ws demo)
  ws.user = null; // For production, propagate session info to WS via cookie parsing / token
  send(ws, { type: 'id', id });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    const { type, data } = msg;
    if (type === 'join') {
      if (blacklist.has(id)) { send(ws, { type: 'blocked' }); return; }
      if (!waitingQueue.includes(id)) waitingQueue.push(id);
      tryMatch();
    } else if (type === 'leave' || type === 'disconnect') {
      handleLeave(id);
    } else if (type === 'next') {
      handleLeave(id, true);
      if (!waitingQueue.includes(id)) waitingQueue.push(id);
      tryMatch();
    } else if (type === 'signal') {
      const partner = pairs.get(id);
      if (partner && clients.has(partner)) {
        send(clients.get(partner), { type: 'signal', from: id, data });
      }
    }
  });

  ws.on('close', () => {
    handleLeave(id);
    clients.delete(id);
  });
});

function tryMatch() {
  while (waitingQueue.length >= 2) {
    const a = waitingQueue.shift();
    if (!clients.has(a) || blacklist.has(a)) continue;
    let b = null;
    while (waitingQueue.length > 0) {
      const cand = waitingQueue.shift();
      if (clients.has(cand) && cand !== a && !blacklist.has(cand)) { b = cand; break; }
    }
    if (!b) { waitingQueue.unshift(a); break; }
    pairs.set(a, b); pairs.set(b, a);
    send(clients.get(a), { type: 'matched', partner: b });
    send(clients.get(b), { type: 'matched', partner: a });
  }
}

function handleLeave(id, keepInQueue=false) {
  const partner = pairs.get(id);
  if (partner && clients.has(partner)) {
    send(clients.get(partner), { type: 'partner-left' });
    pairs.delete(partner);
  }
  pairs.delete(id);
  const idx = waitingQueue.indexOf(id);
  if (idx !== -1) waitingQueue.splice(idx, 1);
  if (keepInQueue) if (!waitingQueue.includes(id)) waitingQueue.push(id);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on', PORT));
