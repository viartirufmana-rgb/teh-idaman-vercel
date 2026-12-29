const express = require('express');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT || 3002);
const ADMIN_PIN = String(process.env.ADMIN_PIN || '1234');
const DATA_FILE = path.join(__dirname, 'data.json');
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const REDIS_KEY = 'teh-idaman:data:v1';
const useRedis = Boolean(REDIS_URL && REDIS_TOKEN);
let memoryData = null;

const MENU = [
  { id: 'original-tea', series: 'Tea Series', name: 'Original Tea', price: 2500 },
  { id: 'lemon-tea', series: 'Tea Series', name: 'Lemon Tea', price: 5000 },
  { id: 'tea-kampul', series: 'Tea Series', name: 'Tea Kampul', price: 5000 },
  { id: 'leci-tea', series: 'Tea Series', name: 'Leci Tea', price: 5000 },
  { id: 'yakult-mangga', series: 'Yakult Series', name: 'Yakult Mangga', price: 9000 },
  { id: 'yakult-leci', series: 'Yakult Series', name: 'Yakult Leci', price: 9000 },
  { id: 'yakult-strawberry', series: 'Yakult Series', name: 'Yakult Strawberry', price: 9000 },
  { id: 'yakult-melon', series: 'Yakult Series', name: 'Yakult Melon', price: 9000 },
  { id: 'royal-choco-creamy', series: 'Milky Series', name: 'Royal Choco Creamy', price: 10000 },
  { id: 'choco-oreo', series: 'Milky Series', name: 'Choco Oreo', price: 10000 },
  { id: 'caramel-creamy', series: 'Milky Series', name: 'Caramel Creamy', price: 10000 },
  { id: 'blackcurrant-creamy', series: 'Milky Series', name: 'Blackcurrant Creamy', price: 10000 },
  { id: 'grape-squash', series: 'Squash Series', name: 'Grape Squash', price: 8000 },
  { id: 'leci-squash', series: 'Squash Series', name: 'Leci Squash', price: 8000 },
  { id: 'orange-squash', series: 'Squash Series', name: 'Orange Squash', price: 8000 },
  { id: 'strawberry-squash', series: 'Squash Series', name: 'Strawberry Squash', price: 8000 },
];

function emptyData() {
  return { nextNumber: 1, tickets: [] };
}

function validData(value) {
  return value && Array.isArray(value.tickets) && Number.isInteger(value.nextNumber);
}

async function redisCommand(command) {
  const response = await fetch(REDIS_URL.replace(/\/$/, ''), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) {
    throw new Error(body.error || `Redis HTTP ${response.status}`);
  }
  return body.result;
}

async function loadData() {
  if (useRedis) {
    const raw = await redisCommand(['GET', REDIS_KEY]);
    if (!raw) return emptyData();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return validData(parsed) ? parsed : emptyData();
  }

  if (process.env.VERCEL) {
    if (!memoryData) memoryData = emptyData();
    return JSON.parse(JSON.stringify(memoryData));
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (validData(parsed)) return parsed;
  } catch (_) {}
  return emptyData();
}

async function saveData(data) {
  if (useRedis) {
    await redisCommand(['SET', REDIS_KEY, JSON.stringify(data)]);
    return;
  }
  if (process.env.VERCEL) {
    memoryData = JSON.parse(JSON.stringify(data));
    return;
  }
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function lanAddresses() {
  const found = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const addr of addresses || []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      let score = 0;
      if (addr.address.startsWith('192.168.')) score += 40;
      else if (addr.address.startsWith('10.')) score += 30;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)) score += 20;
      if (/wi-?fi|wlan|ethernet/i.test(name)) score += 10;
      if (/virtual|vmware|hyper-v|wsl|docker|vbox/i.test(name)) score -= 50;
      found.push({ name, address: addr.address, score });
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

function urls(req) {
  const host = String(req.get('x-forwarded-host') || req.get('host') || '');
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0];
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  if (host && !isLocal) {
    const publicUrl = `${proto}://${host}`;
    return { localhostUrl: publicUrl, lanUrls: [], orderUrl: publicUrl, storage: useRedis ? 'redis' : (process.env.VERCEL ? 'memory' : 'file') };
  }
  const lan = lanAddresses().map((item) => `http://${item.address}:${PORT}`);
  const localhostUrl = `http://localhost:${PORT}`;
  return { localhostUrl, lanUrls: lan, orderUrl: lan[0] || localhostUrl, storage: useRedis ? 'redis' : 'file' };
}

function publicTicket(ticket) {
  const { token, ...rest } = ticket;
  return rest;
}

function state(data) {
  const tickets = data.tickets.map(publicTicket);
  return {
    tickets,
    nowServing: tickets.find((t) => t.status === 'called') || null,
    waiting: tickets.filter((t) => t.status === 'waiting'),
  };
}

function requireAdmin(req, res, next) {
  if (String(req.get('x-admin-pin') || '') !== ADMIN_PIN) {
    return res.status(401).json({ error: 'PIN petugas salah.' });
  }
  next();
}

function wrap(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Server sedang bermasalah. Coba lagi sebentar.' });
    }
  };
}

app.use(express.json({ limit: '50kb', type: ['application/json', 'text/plain'] }));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

app.get('/api/menu', (req, res) => res.json({ menu: MENU }));
app.get('/api/info', (req, res) => res.json(urls(req)));
app.get('/api/state', wrap(async (req, res) => res.json(state(await loadData()))));

app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 500);
  if (!text) return res.status(400).json({ error: 'Teks QR kosong.' });
  try {
    const png = await QRCode.toBuffer(text, { type: 'png', width: 640, margin: 2, errorCorrectionLevel: 'M' });
    res.type('png').send(png);
  } catch (_) {
    res.status(500).json({ error: 'QR code gagal dibuat.' });
  }
});

app.post('/api/tickets', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 40);
  const menu = MENU.find((item) => item.id === req.body.menuId);
  const qty = Math.max(1, Math.min(20, Number(req.body.qty || 1)));
  const sugar = ['Tanpa gula', 'Sedikit', 'Normal', 'Manis'].includes(req.body.sugar) ? req.body.sugar : 'Normal';
  const ice = ['Tanpa es', 'Sedikit', 'Normal', 'Banyak'].includes(req.body.ice) ? req.body.ice : 'Normal';
  if (!name) return res.status(400).json({ error: 'Nama pemesan wajib diisi.' });
  if (!menu) return res.status(400).json({ error: 'Pilih menu dulu.' });

  const data = await loadData();
  const ticket = {
    code: 'A-' + String(data.nextNumber++).padStart(3, '0'),
    token: crypto.randomBytes(16).toString('hex'),
    name,
    menuId: menu.id,
    menuName: menu.name,
    series: menu.series,
    unitPrice: menu.price,
    qty,
    total: menu.price * qty,
    sugar,
    ice,
    status: 'waiting',
    createdAt: new Date().toISOString(),
  };
  data.tickets.push(ticket);
  await saveData(data);
  res.status(201).json({ ticket: publicTicket(ticket), token: ticket.token, state: state(data) });
}));

app.post('/api/cancel-ticket', wrap(async (req, res) => {
  const data = await loadData();
  const ticket = data.tickets.find((t) => t.code === String(req.body.code || ''));
  if (!ticket) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
  if (!req.body.token || req.body.token !== ticket.token) {
    return res.status(403).json({ error: 'Tiket ini bukan milik perangkat ini.' });
  }
  if (ticket.status === 'done' || ticket.status === 'cancelled') {
    return res.status(400).json({ error: 'Tiket sudah tidak aktif.' });
  }
  ticket.status = 'cancelled';
  await saveData(data);
  res.json({ ticket: publicTicket(ticket), state: state(data) });
}));

app.post('/api/admin-next', requireAdmin, wrap(async (req, res) => {
  const data = await loadData();
  const current = data.tickets.find((t) => t.status === 'called');
  if (current) current.status = 'done';
  const next = data.tickets.find((t) => t.status === 'waiting');
  if (next) next.status = 'called';
  await saveData(data);
  res.json({ called: next ? publicTicket(next) : null, state: state(data) });
}));

app.post('/api/admin-complete', requireAdmin, wrap(async (req, res) => {
  const data = await loadData();
  const current = data.tickets.find((t) => t.status === 'called');
  if (current) current.status = 'done';
  await saveData(data);
  res.json({ state: state(data) });
}));

app.post('/api/admin-cancel', requireAdmin, wrap(async (req, res) => {
  const data = await loadData();
  const ticket = data.tickets.find((t) => t.code === String(req.body.code || ''));
  if (!ticket) return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
  ticket.status = 'cancelled';
  await saveData(data);
  res.json({ state: state(data) });
}));

app.post('/api/admin-verify', requireAdmin, wrap(async (req, res) => {
  const data = await loadData();
  const code = String(req.body.code || '').trim().toUpperCase();
  const ticket = data.tickets.find((t) => t.code === code);
  if (!ticket) return res.status(404).json({ valid: false, error: `Tiket ${code} tidak ditemukan.` });
  res.json({ valid: ticket.status !== 'cancelled', ticket: publicTicket(ticket) });
}));

app.post('/api/admin-reset', requireAdmin, wrap(async (req, res) => {
  const data = emptyData();
  await saveData(data);
  res.json({ state: state(data) });
}));

app.get('*', (req, res) => res.redirect('/'));

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('  Teh Idaman sudah jalan.');
    console.log('  Di laptop ini : http://localhost:' + PORT);
    const lan = lanAddresses();
    if (lan.length) console.log('  Link HP / QR  : http://' + lan[0].address + ':' + PORT);
    console.log('  PIN petugas   : ' + ADMIN_PIN);
    console.log('  Berhenti      : tekan Ctrl + C');
    console.log('');
  });
}

module.exports = app;
