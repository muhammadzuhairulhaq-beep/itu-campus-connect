/**
 * ITU Campus Connect — self-contained local backend.
 * Start with: node server.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'campus-connect.json');
const PORT = process.env.PORT || 4173;
const SESSION_AGE = 1000 * 60 * 60 * 24;

fs.mkdirSync(DATA_DIR, { recursive: true });

const id = (prefix = '') => prefix + crypto.randomBytes(4).toString('hex');
const now = () => new Date().toISOString();
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
};
const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${digest}`;
};
const verifyPassword = (password, saved) => {
  const [salt, digest] = String(saved).split(':');
  return !!salt && !!digest && safeEqual(hashPassword(password, salt), saved);
};
const sign = value => crypto.createHmac('sha256', process.env.ITU_PASS_SECRET || 'itu-campus-connect-local-secret-change-before-production')
  .update(value).digest('hex');

function seed() {
  const adminPassword = hashPassword('Campus@2026!');
  return {
    meta: { createdAt: now(), version: 1 },
    users: [{
      id: 'adm001', name: 'Campus Admin', email: 'admin@itu.edu.pk', rollNo: 'ITU-ADMIN',
      degreeLevel: 'Staff', degree: 'Campus Operations', password: adminPassword, role: 'admin', createdAt: now()
    }],
    sessions: [],
    societies: [
      { id: 'soc_acm', name: 'ITU ACM', tag: 'Technology', color: '#7157ee', description: 'Computing, code and creative curiosity.' },
      { id: 'soc_arts', name: 'Khel Tamasha', tag: 'Culture', color: '#fb8278', description: 'Music, art and the energy of campus.' },
      { id: 'soc_sports', name: 'ITU Sports', tag: 'Sports', color: '#17b59c', description: 'Movement, teams and healthy rivalry.' }
    ],
    events: [
      { id: 'evt_welcome', title: 'Entry Party 2026', societyId: 'soc_arts', date: '2026-12-20T17:30:00', venue: 'ITU Barki Campus Lawn', price: 500, capacity: 300, booked: 82, theme: 'sunset', emoji: '✦', description: 'A bright first night for every new face at ITU — music, food stalls and a campus glow-up.' },
      { id: 'evt_bonfire', title: 'Winter Bonfire', societyId: 'soc_arts', date: '2026-12-27T18:00:00', venue: 'Amphitheatre', price: 350, capacity: 180, booked: 117, theme: 'violet', emoji: '♨', description: 'Warm lights, acoustic sets and a fireside evening under the December sky.' },
      { id: 'evt_code', title: 'Build Night: AI', societyId: 'soc_acm', date: '2027-01-09T16:00:00', venue: 'Innovation Lab', price: 0, capacity: 75, booked: 31, theme: 'mint', emoji: '⌘', description: 'A practical after-hours build session for ideas that deserve a first prototype.' },
      { id: 'evt_farewell', title: 'Farewell ’27', societyId: 'soc_arts', date: '2027-02-13T18:30:00', venue: 'Main Auditorium', price: 1200, capacity: 450, booked: 196, theme: 'rose', emoji: '✿', description: 'A dressed-up evening to celebrate the class of 2027 with the people who made it memorable.' }
    ],
    orders: []
  };
}
function load() {
  if (!fs.existsSync(DB_FILE)) { const initial = seed(); fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2)); return initial; }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}
let db = load();
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

function publicUser(user) { const { password, ...clean } = user; return clean; }
function sessionFor(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const session = db.sessions.find(s => safeEqual(s.token, bearer) && s.expiresAt > Date.now());
  if (!session) return null;
  return { session, user: db.users.find(u => u.id === session.userId) };
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', chunk => { text += chunk; if (text.length > 8 * 1024 * 1024) { reject(new Error('Upload is too large (8 MB max).')); req.destroy(); } });
    req.on('end', () => { try { resolve(text ? JSON.parse(text) : {}); } catch { reject(new Error('Invalid request data.')); } });
    req.on('error', reject);
  });
}
function need(req, res, role) {
  const auth = sessionFor(req);
  if (!auth || !auth.user) { json(res, 401, { error: 'Please sign in to continue.' }); return null; }
  if (role && auth.user.role !== role) { json(res, 403, { error: 'This area is restricted to campus staff.' }); return null; }
  return auth;
}
function eventWithSociety(event) { return { ...event, society: db.societies.find(s => s.id === event.societyId) || null }; }
function orderView(order) {
  const event = db.events.find(e => e.id === order.eventId);
  const student = db.users.find(u => u.id === order.userId);
  return { ...order, event: event ? eventWithSociety(event) : null, student: student ? publicUser(student) : null };
}
function validImage(data) { return !data || /^data:image\/(png|jpe?g|webp);base64,/i.test(data); }

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;
  const pathname = url.pathname;
  if (method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, local: true });
  if (method === 'GET' && pathname === '/api/events') return json(res, 200, { events: db.events.map(eventWithSociety), societies: db.societies });
  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rollNo = String(body.rollNo || '').trim().toUpperCase();
    if (!/^[^\s@]+@itu\.edu\.pk$/.test(email)) return json(res, 422, { error: 'Use your official @itu.edu.pk email address.' });
    if (password.length < 8) return json(res, 422, { error: 'Choose a password with at least 8 characters.' });
    if (!String(body.name || '').trim() || !rollNo || !body.degreeLevel || !body.degree) return json(res, 422, { error: 'Please complete your profile details.' });
    if (db.users.some(u => u.email === email || u.rollNo === rollNo)) return json(res, 409, { error: 'An account already exists with that email or roll number.' });
    const user = { id: id('stu_'), name: String(body.name).trim(), email, rollNo, degreeLevel: body.degreeLevel, degree: body.degree, password: hashPassword(password), role: 'student', createdAt: now() };
    db.users.push(user); save();
    return json(res, 201, issueSession(user));
  }
  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req); const email = String(body.email || '').trim().toLowerCase();
    const user = db.users.find(u => u.email === email);
    if (!user || !verifyPassword(body.password || '', user.password)) return json(res, 401, { error: 'Email or password is not correct.' });
    return json(res, 200, issueSession(user));
  }
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = sessionFor(req); if (auth) { db.sessions = db.sessions.filter(s => !safeEqual(s.token, auth.session.token)); save(); }
    return json(res, 200, { ok: true });
  }
  if (method === 'GET' && pathname === '/api/me') {
    const auth = need(req, res); if (!auth) return;
    return json(res, 200, { user: publicUser(auth.user) });
  }
  if (method === 'GET' && pathname === '/api/orders') {
    const auth = need(req, res); if (!auth) return;
    const orders = auth.user.role === 'admin' ? db.orders : db.orders.filter(o => o.userId === auth.user.id);
    return json(res, 200, { orders: orders.map(orderView).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  }
  if (method === 'POST' && pathname === '/api/orders') {
    const auth = need(req, res); if (!auth) return;
    if (auth.user.role !== 'student') return json(res, 403, { error: 'Use a student account to reserve an event pass.' });
    const body = await readBody(req); const event = db.events.find(e => e.id === body.eventId);
    if (!event) return json(res, 404, { error: 'This event is no longer available.' });
    if (event.booked >= event.capacity) return json(res, 409, { error: 'This event is now sold out.' });
    if (db.orders.some(o => o.userId === auth.user.id && o.eventId === event.id && o.status !== 'rejected')) return json(res, 409, { error: 'You already have a request for this event.' });
    if (event.price > 0 && (!['JazzCash', 'Easypaisa'].includes(body.paymentMethod) || !validImage(body.paymentScreenshot))) return json(res, 422, { error: 'Select a payment method and upload a payment screenshot.' });
    const order = { id: id('p_'), userId: auth.user.id, eventId: event.id, status: event.price === 0 ? 'approved' : 'pending', paymentMethod: event.price === 0 ? 'Complimentary' : body.paymentMethod, paymentScreenshot: body.paymentScreenshot || null, createdAt: now(), decisionAt: event.price === 0 ? now() : null, usedAt: null, qrSignature: null };
    if (order.status === 'approved') order.qrSignature = sign(`${order.id}|${order.userId}|${event.id}`);
    db.orders.push(order); event.booked++; save();
    return json(res, 201, { order: orderView(order), message: order.status === 'approved' ? 'Your complimentary pass is ready!' : 'Payment proof sent for review.' });
  }
  if (method === 'POST' && /^\/api\/orders\/[^/]+\/decision$/.test(pathname)) {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req); const orderId = pathname.split('/')[3]; const order = db.orders.find(o => o.id === orderId);
    if (!order) return json(res, 404, { error: 'Order not found.' });
    if (order.status !== 'pending') return json(res, 409, { error: 'This payment has already been reviewed.' });
    if (!['approved', 'rejected'].includes(body.decision)) return json(res, 422, { error: 'Choose approve or reject.' });
    order.status = body.decision; order.decisionAt = now(); order.adminNote = String(body.note || '').slice(0, 280);
    if (body.decision === 'approved') order.qrSignature = sign(`${order.id}|${order.userId}|${order.eventId}`);
    save(); return json(res, 200, { order: orderView(order) });
  }
  if (method === 'POST' && pathname === '/api/scan') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req); const code = String(body.code || '').trim();
    const match = /^ITU:([a-z0-9_]+)$/i.exec(code);
    if (!match) return json(res, 422, { error: 'That is not an ITU Campus Connect pass.' });
    const order = db.orders.find(o => o.id === match[1]);
    if (!order || !order.qrSignature || !safeEqual(order.qrSignature, sign(`${order.id}|${order.userId}|${order.eventId}`))) return json(res, 404, { error: 'Pass could not be verified.' });
    const view = orderView(order);
    if (order.status !== 'approved') return json(res, 409, { error: 'This pass is not approved.', order: view });
    if (order.usedAt) return json(res, 409, { error: `Already used on ${new Date(order.usedAt).toLocaleString('en-PK')}.`, order: view });
    order.usedAt = now(); save();
    return json(res, 200, { accepted: true, message: 'Entry confirmed — one-time pass used.', order: orderView(order) });
  }
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const paid = db.orders.filter(o => o.status === 'approved');
    const pending = db.orders.filter(o => o.status === 'pending');
    const revenue = paid.reduce((sum, o) => sum + (db.events.find(e => e.id === o.eventId)?.price || 0), 0);
    const chart = db.events.map(e => ({ label: e.title.replace(/ .*/, ''), orders: db.orders.filter(o => o.eventId === e.id).length, attendance: db.orders.filter(o => o.eventId === e.id && o.usedAt).length }));
    return json(res, 200, { stats: { eventCount: db.events.length, pending: pending.length, passes: paid.length, revenue }, chart, pending: pending.map(orderView) });
  }
  if (method === 'POST' && pathname === '/api/admin/events') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    if (!String(body.title || '').trim() || !body.date || !body.societyId || !String(body.venue || '').trim()) return json(res, 422, { error: 'Title, society, date and venue are required.' });
    if (!db.societies.some(s => s.id === body.societyId)) return json(res, 422, { error: 'Choose an available society.' });
    if (!validImage(body.cover)) return json(res, 422, { error: 'Cover image must be JPG, PNG or WEBP.' });
    const event = { id: id('evt_'), title: String(body.title).trim(), societyId: body.societyId, date: new Date(body.date).toISOString(), venue: String(body.venue).trim(), price: Math.max(0, Number(body.price) || 0), capacity: Math.max(1, Number(body.capacity) || 100), booked: 0, theme: body.theme || 'sunset', emoji: body.emoji || '✦', description: String(body.description || '').trim(), cover: body.cover || null };
    db.events.push(event); save(); return json(res, 201, { event: eventWithSociety(event) });
  }
  if (method === 'DELETE' && pathname === '/api/admin/events') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req); const event = db.events.find(e => e.id === body.id);
    if (!event) return json(res, 404, { error: 'Event not found.' });
    db.events = db.events.filter(e => e.id !== body.id); save(); return json(res, 200, { success: true });
  }
  if (method === 'POST' && pathname === '/api/admin/societies') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req); if (!String(body.name || '').trim()) return json(res, 422, { error: 'Society name is required.' });
    const society = { id: id('soc_'), name: String(body.name).trim(), tag: String(body.tag || 'Campus'), color: /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#7157ee', description: String(body.description || '').trim() };
    db.societies.push(society); save(); return json(res, 201, { society });
  }
  if (method === 'DELETE' && pathname === '/api/admin/societies') {
    const auth = need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req); const society = db.societies.find(s => s.id === body.id);
    if (!society) return json(res, 404, { error: 'Society not found.' });
    db.societies = db.societies.filter(s => s.id !== body.id); save(); return json(res, 200, { success: true });
  }
  return false;
}
function issueSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  db.sessions = db.sessions.filter(s => s.expiresAt > Date.now() && s.userId !== user.id);
  db.sessions.push({ token, userId: user.id, expiresAt: Date.now() + SESSION_AGE }); save();
  return { token, user: publicUser(user) };
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res) {
  const requestPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const relative = requestPath === '/' ? 'public/index.html' : path.join('public', requestPath);
  const file = path.resolve(ROOT, relative);
  if (!file.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}
const server = http.createServer(async (req, res) => {
  try { if (req.url.startsWith('/api/')) { const handled = await route(req, res); if (handled === false) json(res, 404, { error: 'Endpoint not found.' }); } else serveStatic(req, res); }
  catch (error) { console.error(error); if (!res.headersSent) json(res, error.message.includes('too large') ? 413 : 500, { error: error.message || 'Something went wrong.' }); }
});
server.listen(PORT, () => console.log(`ITU Campus Connect is running at http://localhost:${PORT}`));
