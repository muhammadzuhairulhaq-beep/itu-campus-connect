
require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const ROOT = __dirname;
const PORT = process.env.PORT || 4173;
const SESSION_AGE = 1000 * 60 * 60 * 24;

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('FATAL: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env');
  console.error('Copy .env.example to .env and fill in your Supabase project credentials.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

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

// -------- snake_case DB row -> camelCase API object (password excluded) --------
function userView(u) {
  return {
    id: u.id, name: u.name, email: u.email, rollNo: u.roll_no,
    degreeLevel: u.degree_level, degree: u.degree, role: u.role,
    createdAt: u.created_at
  };
}
function societyView(s) {
  return { id: s.id, name: s.name, tag: s.tag, color: s.color, description: s.description };
}
function eventView(e) {
  return {
    id: e.id, title: e.title, societyId: e.society_id, date: e.date,
    venue: e.venue, price: e.price, capacity: e.capacity, booked: e.booked,
    theme: e.theme, emoji: e.emoji, description: e.description, cover: e.cover,
    society: e.societies ? societyView(e.societies) : null
  };
}
function orderView(o) {
  return {
    id: o.id, userId: o.user_id, eventId: o.event_id, status: o.status,
    paymentMethod: o.payment_method, paymentScreenshot: o.payment_screenshot,
    createdAt: o.created_at, decisionAt: o.decision_at, adminNote: o.admin_note,
    usedAt: o.used_at, qrSignature: o.qr_signature,
    event: o.events ? eventView(o.events) : null,
    student: o.users ? userView(o.users) : null
  };
}

async function sessionFor(req) {
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const { data: session } = await supabase
    .from('sessions')
    .select('*')
    .eq('token', bearer)
    .gt('expires_at', now())
    .maybeSingle();
  if (!session) return null;
  const { data: user } = await supabase
    .from('users')
    .select('id, name, email, roll_no, degree_level, degree, role, created_at')
    .eq('id', session.user_id)
    .single();
  if (!user) return null;
  return { session, user };
}

async function issueSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_AGE).toISOString();
  await supabase.from('sessions').delete().eq('user_id', user.id);
  await supabase.from('sessions').delete().lt('expires_at', now());
  const { error } = await supabase.from('sessions').insert({ id: token, token, user_id: user.id, expires_at: expiresAt });
  if (error) throw error;
  return { token, user: userView(user) };
}

// -------- seed initial data if Supabase tables are empty --------
async function seedIfEmpty() {
  const { data: existing } = await supabase.from('users').select('id').limit(1);
  if (existing && existing.length > 0) return;

  const adminPassword = hashPassword('Campus@2026!');
  await supabase.from('users').insert({
    id: 'adm001', name: 'Campus Admin', email: 'admin@itu.edu.pk', roll_no: 'ITU-ADMIN',
    degree_level: 'Staff', degree: 'Campus Operations', password: adminPassword, role: 'admin', created_at: now()
  });

  await supabase.from('societies').insert([
    { id: 'soc_acm', name: 'ITU ACM', tag: 'Technology', color: '#7157ee', description: 'Computing, code and creative curiosity.' },
    { id: 'soc_arts', name: 'Khel Tamasha', tag: 'Culture', color: '#fb8278', description: 'Music, art and the energy of campus.' },
    { id: 'soc_sports', name: 'ITU Sports', tag: 'Sports', color: '#17b59c', description: 'Movement, teams and healthy rivalry.' }
  ]);

  await supabase.from('events').insert([
    { id: 'evt_welcome', title: 'Entry Party 2026', society_id: 'soc_arts', date: '2026-12-20T17:30:00', venue: 'ITU Barki Campus Lawn', price: 500, capacity: 300, booked: 82, theme: 'sunset', emoji: '✦', description: 'A bright first night for every new face at ITU — music, food stalls and a campus glow-up.' },
    { id: 'evt_bonfire', title: 'Winter Bonfire', society_id: 'soc_arts', date: '2026-12-27T18:00:00', venue: 'Amphitheatre', price: 350, capacity: 180, booked: 117, theme: 'violet', emoji: '♨', description: 'Warm lights, acoustic sets and a fireside evening under the December sky.' },
    { id: 'evt_code', title: 'Build Night: AI', society_id: 'soc_acm', date: '2027-01-09T16:00:00', venue: 'Innovation Lab', price: 0, capacity: 75, booked: 31, theme: 'mint', emoji: '⌘', description: 'A practical after-hours build session for ideas that deserve a first prototype.' },
    { id: 'evt_farewell', title: 'Farewell ’27', society_id: 'soc_arts', date: '2027-02-13T18:30:00', venue: 'Main Auditorium', price: 1200, capacity: 450, booked: 196, theme: 'rose', emoji: '✿', description: 'A dressed-up evening to celebrate the class of 2027 with the people who made it memorable.' }
  ]);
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
async function need(req, res, role) {
  const auth = await sessionFor(req);
  if (!auth || !auth.user) { json(res, 401, { error: 'Please sign in to continue.' }); return null; }
  if (role && auth.user.role !== role) { json(res, 403, { error: 'This area is restricted to campus staff.' }); return null; }
  return auth;
}
function validImage(data) { return !data || /^data:image\/(png|jpe?g|webp);base64,/i.test(data); }

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;
  const pathname = url.pathname;

  if (method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true, supabase: true });

  if (method === 'GET' && pathname === '/api/events') {
    const { data: societies } = await supabase.from('societies').select('*').order('name');
    const { data: events } = await supabase.from('events').select('*, societies(*)').order('date');
    return json(res, 200, { events: (events || []).map(eventView), societies: (societies || []).map(societyView) });
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rollNo = String(body.rollNo || '').trim().toUpperCase();
    if (!/^[^\s@]+@itu\.edu\.pk$/.test(email)) return json(res, 422, { error: 'Use your official @itu.edu.pk email address.' });
    if (password.length < 8) return json(res, 422, { error: 'Choose a password with at least 8 characters.' });
    if (!String(body.name || '').trim() || !rollNo || !body.degreeLevel || !body.degree) return json(res, 422, { error: 'Please complete your profile details.' });
    const { data: existing } = await supabase.from('users').select('id').or(`email.eq.${email},roll_no.eq.${rollNo}`).maybeSingle();
    if (existing) return json(res, 409, { error: 'An account already exists with that email or roll number.' });
    const user = { id: id('stu_'), name: String(body.name).trim(), email, roll_no: rollNo, degree_level: body.degreeLevel, degree: body.degree, password: hashPassword(password), role: 'student', created_at: now() };
    const { error } = await supabase.from('users').insert(user);
    if (error) return json(res, 500, { error: error.message });
    return json(res, 201, await issueSession(user));
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const { data: user } = await supabase.from('users').select('*').eq('email', email).maybeSingle();
    if (!user || !verifyPassword(body.password || '', user.password)) return json(res, 401, { error: 'Email or password is not correct.' });
    return json(res, 200, await issueSession(user));
  }
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const auth = await sessionFor(req);
    if (auth) await supabase.from('sessions').delete().eq('token', auth.session.token);
    return json(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/me') {
    const auth = await need(req, res); if (!auth) return;
    return json(res, 200, { user: userView(auth.user) });
  }

  if (method === 'GET' && pathname === '/api/orders') {
    const auth = await need(req, res); if (!auth) return;
    const { data: orders } = await supabase
      .from('orders')
      .select('*, events(*, societies(*)), users(id, name, email, roll_no, degree_level, degree, role, created_at)')
      .order('created_at', { ascending: false });
    let list = orders || [];
    if (auth.user.role !== 'admin') list = list.filter(o => o.user_id === auth.user.id);
    return json(res, 200, { orders: list.map(orderView) });
  }

  if (method === 'POST' && pathname === '/api/orders') {
    const auth = await need(req, res); if (!auth) return;
    if (auth.user.role !== 'student') return json(res, 403, { error: 'Use a student account to reserve an event pass.' });
    const body = await readBody(req);
    const { data: event } = await supabase.from('events').select('*').eq('id', body.eventId).maybeSingle();
    if (!event) return json(res, 404, { error: 'This event is no longer available.' });
    if (event.booked >= event.capacity) return json(res, 409, { error: 'This event is now sold out.' });
    const { data: existing } = await supabase.from('orders').select('id').eq('user_id', auth.user.id).eq('event_id', event.id).neq('status', 'rejected').maybeSingle();
    if (existing) return json(res, 409, { error: 'You already have a request for this event.' });
    if (event.price > 0 && (!['JazzCash', 'Easypaisa'].includes(body.paymentMethod) || !validImage(body.paymentScreenshot))) return json(res, 422, { error: 'Select a payment method and upload a payment screenshot.' });
    const status = event.price === 0 ? 'approved' : 'pending';
    const order = {
      id: id('p_'), user_id: auth.user.id, event_id: event.id, status,
      payment_method: event.price === 0 ? 'Complimentary' : body.paymentMethod,
      payment_screenshot: body.paymentScreenshot || null,
      created_at: now(), decision_at: status === 'approved' ? now() : null,
      used_at: null, qr_signature: null
    };
    if (status === 'approved') order.qr_signature = sign(`${order.id}|${order.user_id}|${order.event_id}`);
    await supabase.from('events').update({ booked: event.booked + 1 }).eq('id', event.id);
    const { error } = await supabase.from('orders').insert(order);
    if (error) return json(res, 500, { error: error.message });
    const { data: society } = await supabase.from('societies').select('*').eq('id', event.society_id).maybeSingle();
    const orderRow = { ...order, events: { ...event, societies: society }, users: auth.user };
    return json(res, 201, { order: orderView(orderRow), message: status === 'approved' ? 'Your complimentary pass is ready!' : 'Payment proof sent for review.' });
  }
  if (method === 'POST' && /^\/api\/orders\/[^/]+\/decision$/.test(pathname)) {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    const orderId = pathname.split('/')[3];
    const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (!order) return json(res, 404, { error: 'Order not found.' });
    if (order.status !== 'pending') return json(res, 409, { error: 'This payment has already been reviewed.' });
    if (!['approved', 'rejected'].includes(body.decision)) return json(res, 422, { error: 'Choose approve or reject.' });
    const updates = { status: body.decision, decision_at: now(), admin_note: String(body.note || '').slice(0, 280) };
    if (body.decision === 'approved') updates.qr_signature = sign(`${order.id}|${order.user_id}|${order.event_id}`);
    await supabase.from('orders').update(updates).eq('id', orderId);
    const { data: updated } = await supabase.from('orders').select('*, events(*, societies(*)), users(id, name, email, roll_no, degree_level, degree, role, created_at)').eq('id', orderId).single();
    return json(res, 200, { order: orderView(updated) });
  }

  if (method === 'POST' && pathname === '/api/scan') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    const code = String(body.code || '').trim();
    const match = /^ITU:([a-z0-9_]+)$/i.exec(code);
    if (!match) return json(res, 422, { error: 'That is not an ITU Campus Connect pass.' });
    const { data: order } = await supabase.from('orders').select('*, events(*, societies(*)), users(id, name, email, roll_no, degree_level, degree, role, created_at)').eq('id', match[1]).maybeSingle();
    if (!order || !order.qr_signature || !safeEqual(order.qr_signature, sign(`${order.id}|${order.user_id}|${order.event_id}`))) return json(res, 404, { error: 'Pass could not be verified.' });
    if (order.status !== 'approved') return json(res, 409, { error: 'This pass is not approved.', order: orderView(order) });
    if (order.used_at) return json(res, 409, { error: `Already used on ${new Date(order.used_at).toLocaleString('en-PK')}.`, order: orderView(order) });
    await supabase.from('orders').update({ used_at: now() }).eq('id', order.id);
    return json(res, 200, { accepted: true, message: 'Entry confirmed — one-time pass used.', order: orderView(order) });
  }

  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const { data: orders } = await supabase.from('orders').select('*, events(*, societies(*)), users(id, name, email, roll_no, degree_level, degree, role, created_at)');
    const { data: events } = await supabase.from('events').select('*');
    const paid = orders.filter(o => o.status === 'approved');
    const pending = orders.filter(o => o.status === 'pending');
    const revenue = paid.reduce((sum, o) => sum + (o.events?.price || 0), 0);
    const chart = (events || []).map(e => {
      const eventOrders = orders.filter(o => o.event_id === e.id);
      return { label: e.title.replace(/ .*/, ''), orders: eventOrders.length, attendance: eventOrders.filter(o => o.used_at).length };
    });
    return json(res, 200, {
      stats: { eventCount: (events || []).length, pending: pending.length, passes: paid.length, revenue },
      chart,
      pending: pending.map(orderView)
    });
  }
  if (method === 'POST' && pathname === '/api/admin/events') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    if (!String(body.title || '').trim() || !body.date || !body.societyId || !String(body.venue || '').trim()) return json(res, 422, { error: 'Title, society, date and venue are required.' });
    const { data: society } = await supabase.from('societies').select('id').eq('id', body.societyId).maybeSingle();
    if (!society) return json(res, 422, { error: 'Choose an available society.' });
    if (!validImage(body.cover)) return json(res, 422, { error: 'Cover image must be JPG, PNG or WEBP.' });
    const event = {
      id: id('evt_'), title: String(body.title).trim(), society_id: body.societyId,
      date: new Date(body.date).toISOString(), venue: String(body.venue).trim(),
      price: Math.max(0, Number(body.price) || 0), capacity: Math.max(1, Number(body.capacity) || 100),
      booked: 0, theme: body.theme || 'sunset', emoji: body.emoji || '✦',
      description: String(body.description || '').trim(), cover: body.cover || null
    };
    const { error } = await supabase.from('events').insert(event);
    if (error) return json(res, 500, { error: error.message });
    const created = { ...event, societies: society };
    return json(res, 201, { event: eventView(created) });
  }

  if (method === 'DELETE' && pathname === '/api/admin/events') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    const { data: event } = await supabase.from('events').select('id').eq('id', body.id).maybeSingle();
    if (!event) return json(res, 404, { error: 'Event not found.' });
    await supabase.from('events').delete().eq('id', body.id);
    return json(res, 200, { success: true });
  }

  if (method === 'POST' && pathname === '/api/admin/societies') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    if (!String(body.name || '').trim()) return json(res, 422, { error: 'Society name is required.' });
    const society = {
      id: id('soc_'), name: String(body.name).trim(),
      tag: String(body.tag || 'Campus'),
      color: /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#7157ee',
      description: String(body.description || '').trim()
    };
    const { error } = await supabase.from('societies').insert(society);
    if (error) return json(res, 500, { error: error.message });
    return json(res, 201, { society: societyView(society) });
  }

  if (method === 'DELETE' && pathname === '/api/admin/societies') {
    const auth = await need(req, res, 'admin'); if (!auth) return;
    const body = await readBody(req);
    const { data: society } = await supabase.from('societies').select('id').eq('id', body.id).maybeSingle();
    if (!society) return json(res, 404, { error: 'Society not found.' });
    await supabase.from('societies').delete().eq('id', body.id);
    return json(res, 200, { success: true });
  }

  return false;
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
seedIfEmpty().then(() => {
  server.listen(PORT, () => console.log(`ITU Campus Connect is running at http://localhost:${PORT}`));
}).catch(err => {
  console.error(err);
  process.exit(1);
});
