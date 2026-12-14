const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const QRCode = require('qrcode');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'development-only-change-this-secret';
const ROOT = __dirname;
const UPLOADS = path.join(ROOT, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('ERROR: Set SUPABASE_URL and SUPABASE_SERVICE_KEY in .env before starting.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(UPLOADS));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three/build')));
app.use('/vendor/three-addons', express.static(path.join(ROOT, 'node_modules/three/examples/jsm')));
app.use('/vendor/html5-qrcode', express.static(path.join(ROOT, 'node_modules/html5-qrcode')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOADS),
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype))
});

const auth = (req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  try { req.user = jwt.verify(token, SECRET); next(); }
  catch { res.status(401).json({ error: 'Please sign in again.' }); }
};
const admin = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator access required.' });
const sign = u => jwt.sign({ id: u.id, email: u.email, role: u.role }, SECRET, { expiresIn: '8h' });
const safeUser = u => ({
  id: u.id, name: u.name, email: u.email, roll: u.roll, degree: u.degree, level: u.level,
  role: u.role, verified: !!u.verified
});

app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

app.post('/api/auth/register', async (req, res) => {
  const { name, email, roll, degree, level, password } = req.body || {};
  if (!name || !email || !roll || !degree || !level || !password) return res.status(400).json({ error: 'Complete every field.' });
  if (!/^[A-Z0-9._%+-]+@itu\.edu\.pk$/i.test(email)) return res.status(400).json({ error: 'Use your university email ending in @itu.edu.pk.' });
  if (String(password).length < 10) return res.status(400).json({ error: 'Password must contain at least 10 characters.' });
  if (String(roll).length > 40 || String(name).length > 80) return res.status(400).json({ error: 'Please check the entered details.' });
  try {
    const hash = await bcrypt.hash(password, 12);
    const { error } = await supabase.from('users').insert([{
      name: name.trim(),
      email: email.toLowerCase(),
      roll: roll.trim(),
      degree,
      level,
      password: hash,
      verified: false
    }]);
    if (error) return res.status(409).json({ error: 'That email or roll number is already registered.' });
    const code = String(crypto.randomInt(100000, 999999));
    await supabase.from('verification_codes').upsert([{
      email: email.toLowerCase(),
      code_hash: await bcrypt.hash(code, 10),
      expires: Date.now() + 10 * 60 * 1000
    }], { onConflict: 'email' });
    if (process.env.NODE_ENV !== 'production') console.log(`[DEV EMAIL VERIFICATION] ${email}: ${code}`);
    res.json({ message: process.env.NODE_ENV === 'production' ? 'Account created. Configure SMTP to deliver the verification code.' : 'Account created. For local development, check the server terminal for your verification code.' });
  } catch (e) { res.status(409).json({ error: 'That email or roll number is already registered.' }); }
});
app.post('/api/auth/verify', async (req, res) => {
  const { email, code } = req.body || {};
  const { data: row } = await supabase.from('verification_codes').select('*').eq('email', String(email || '').toLowerCase()).maybeSingle();
  if (!row || row.expires < Date.now() || !bcrypt.compareSync(String(code || ''), row.code_hash)) return res.status(400).json({ error: 'Invalid or expired verification code.' });
  await supabase.from('users').update({ verified: true }).eq('email', String(email).toLowerCase());
  await supabase.from('verification_codes').delete().eq('email', String(email).toLowerCase());
  res.json({ message: 'Email verified. You can now sign in.' });
});
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { data: u } = await supabase.from('users').select('*').eq('email', String(email || '').toLowerCase()).maybeSingle();
  if (!u || !await bcrypt.compare(String(password || ''), u.password)) return res.status(401).json({ error: 'Email or password is incorrect.' });
  if (u.role !== 'admin' && !u.verified) return res.status(403).json({ error: 'Verify your university email before signing in.' });
  res.json({ token: sign(u), user: safeUser(u) });
});
app.get('/api/me', auth, async (req, res) => {
  const { data: u } = await supabase.from('users').select('*').eq('id', req.user.id).maybeSingle();
  res.json({ user: safeUser(u) });
});

app.get('/api/events', async (req, res) => {
  const { data: events } = await supabase.from('events').select('*, societies(name)').eq('status', 'published').order('starts_at', { ascending: true });
  const { data: bookings } = await supabase.from('bookings').select('event_id').eq('status', 'approved');
  const soldMap = {};
  for (const b of (bookings || [])) soldMap[b.event_id] = (soldMap[b.event_id] || 0) + 1;
  const rows = (events || []).map(e => {
    const { societies, ...rest } = e;
    return { ...rest, society_name: societies ? societies.name : null, sold: soldMap[e.id] || 0 };
  });
  res.json({ events: rows });
});
app.get('/api/societies', async (req, res) => {
  const { data: societies } = await supabase.from('societies').select('*').order('name');
  res.json({ societies });
});
app.post('/api/bookings', auth, upload.single('receipt'), async (req, res) => {
  const { eventId, paymentMethod, transactionRef } = req.body || {};
  const { data: event } = await supabase.from('events').select('*').eq('id', Number(eventId)).eq('status', 'published').maybeSingle();
  if (!event) return res.status(404).json({ error: 'Event not found.' });
  if (event.price > 0 && !req.file) return res.status(400).json({ error: 'Upload your payment screenshot.' });
  if (!['JazzCash', 'Easypaisa', 'Free'].includes(paymentMethod)) return res.status(400).json({ error: 'Choose a supported payment method.' });
  const { count: sold } = await supabase.from('bookings').select('*', { head: true, count: 'exact' }).eq('event_id', event.id).eq('status', 'approved');
  if (sold >= event.capacity) return res.status(409).json({ error: 'This event is full.' });
  try {
    const { error } = await supabase.from('bookings').insert([{
      user_id: req.user.id,
      event_id: event.id,
      payment_method: paymentMethod,
      transaction_ref: String(transactionRef || '').slice(0, 80),
      screenshot: req.file ? '/uploads/' + req.file.filename : ''
    }]);
    if (error) return res.status(409).json({ error: 'You already have a booking for this event.' });
    res.json({ message: 'Booking submitted. Your pass will appear after admin approval.' });
  } catch (e) { res.status(409).json({ error: 'You already have a booking for this event.' }); }
});
app.get('/api/bookings', auth, async (req, res) => {
  const { data } = await supabase.from('bookings').select('*, events(title, starts_at, venue, price)').eq('user_id', req.user.id).order('created_at', { ascending: false });
  const rows = (data || []).map(b => {
    const { events: ev, ...rest } = b;
    return { ...rest, event_title: ev ? ev.title : null, starts_at: ev ? ev.starts_at : null, venue: ev ? ev.venue : null, price: ev ? ev.price : null };
  });
  res.json({ bookings: rows });
});
app.get('/api/bookings/:id/qr', auth, async (req, res) => {
  const { data: b } = await supabase.from('bookings').select('*, events(title)').eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
  if (!b || b.status !== 'approved' || !b.pass_token) return res.status(403).json({ error: 'Your pass is not approved yet.' });
  const png = await QRCode.toDataURL(b.pass_token, { width: 360, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#39265f', light: '#ffffff' } });
  res.json({ qr: png, token: b.pass_token, event: b.events ? b.events.title : null });
});

app.get('/api/admin/overview', auth, admin, async (req, res) => {
  const { count: students } = await supabase.from('users').select('*', { head: true, count: 'exact' }).eq('role', 'student');
  const { count: events } = await supabase.from('events').select('*', { head: true, count: 'exact' });
  const { count: pending } = await supabase.from('bookings').select('*', { head: true, count: 'exact' }).eq('status', 'pending');
  const { count: checkedIn } = await supabase.from('bookings').select('*', { head: true, count: 'exact' }).eq('checked_in', true);
  res.json({ students, events, pending, checkedIn });
});
app.get('/api/admin/bookings', auth, admin, async (req, res) => {
  const { data } = await supabase.from('bookings').select('*, users(name, email, roll), events(title, starts_at)').order('created_at', { ascending: false });
  const rows = (data || []).map(b => {
    const { users: u, events: ev, ...rest } = b;
    return { ...rest, student_name: u ? u.name : null, email: u ? u.email : null, roll: u ? u.roll : null, event_title: ev ? ev.title : null, starts_at: ev ? ev.starts_at : null };
  });
  res.json({ bookings: rows });
});
app.post('/api/admin/bookings/:id/decision', auth, admin, async (req, res) => {
  const { decision } = req.body || {};
  const { data: b } = await supabase.from('bookings').select('*').eq('id', req.params.id).maybeSingle();
  if (!b) return res.status(404).json({ error: 'Booking not found.' });
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Invalid decision.' });
  if (b.status !== 'pending') return res.status(409).json({ error: 'This booking has already been reviewed.' });
  if (decision === 'approve') {
    const token = crypto.randomBytes(32).toString('base64url');
    await supabase.from('bookings').update({ status: 'approved', pass_token: token }).eq('id', b.id);
  } else await supabase.from('bookings').update({ status: 'rejected' }).eq('id', b.id);
  res.json({ message: decision === 'approve' ? 'Booking approved and QR pass issued.' : 'Booking rejected.' });
});
app.post('/api/admin/events', auth, admin, upload.single('cover'), async (req, res) => {
  const { title, description, venue, startsAt, price, capacity, societyId } = req.body || {};
  if (!title || !startsAt) return res.status(400).json({ error: 'Event title and date are required.' });
  const cover = req.file ? '/uploads/' + req.file.filename : '';
  await supabase.from('events').insert([{
    title, description: description || '', venue: venue || 'ITU Barki Campus', starts_at: startsAt,
    price: Math.max(0, Number(price) || 0), capacity: Math.max(1, Number(capacity) || 100), cover,
    society_id: societyId || null
  }]);
  res.json({ message: 'Event published.' });
});
app.delete('/api/admin/events/:id', auth, admin, async (req, res) => {
  await supabase.from('events').update({ status: 'archived' }).eq('id', req.params.id);
  res.json({ message: 'Event archived.' });
});
app.post('/api/admin/societies', auth, admin, async (req, res) => {
  const { name, description, color } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Society name is required.' });
  await supabase.from('societies').insert([{ name, description: description || '', color: color || '#a78bfa' }]);
  res.json({ message: 'Society created.' });
});
app.post('/api/admin/scan', auth, admin, async (req, res) => {
  const { token } = req.body || {};
  const { data: b } = await supabase.from('bookings').select('*, users(name, roll), events(title)').eq('pass_token', String(token || '')).maybeSingle();
  if (!b) return res.status(404).json({ valid: false, error: 'This QR code was not issued by ITU Campus Connect.' });
  if (b.status !== 'approved') return res.status(403).json({ valid: false, error: 'This booking is not approved.' });
  if (b.checked_in) return res.status(409).json({ valid: false, error: 'This pass has already been used.' });
  await supabase.from('bookings').update({ checked_in: true }).eq('id', b.id).eq('checked_in', false);
  await supabase.from('scans').insert([{ booking_id: b.id, admin_id: req.user.id }]);
  res.json({ valid: true, message: 'Entry confirmed. Welcome!', student: b.users ? b.users.name : null, roll: b.users ? b.users.roll : null, event: b.events ? b.events.title : null });
});

app.get('/api/health', (req, res) => res.json({ ok: true, app: 'ITU Campus Connect' }));
app.get('*', (req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

async function seed() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@itu.edu.pk').toLowerCase();
  const adminPass = process.env.ADMIN_PASSWORD || 'ChangeThisAdminPassword123!';
  const { data: existing } = await supabase.from('users').select('id').eq('email', adminEmail).maybeSingle();
  if (!existing) {
    await supabase.from('users').insert([{
      name: 'Campus Administrator', email: adminEmail, roll: 'ADMIN-001',
      degree: 'Administration', level: 'Admin',
      password: await bcrypt.hash(adminPass, 12), role: 'admin', verified: true
    }]);
  }
  const { data: hasSocieties } = await supabase.from('societies').select('id').limit(1).maybeSingle();
  if (!hasSocieties) {
    await supabase.from('societies').insert([
      { name: 'ITU Media Society', description: 'Stories, photography, filmmaking and creative expression.', color: '#fb7185' },
      { name: 'Computing Society', description: 'Technology talks, hackathons and developer community.', color: '#8b5cf6' },
      { name: 'Adventure & Sports Society', description: 'Campus sports, outdoor activities and friendly competition.', color: '#34d399' }
    ]);
  }
  const { data: hasEvents } = await supabase.from('events').select('id').limit(1).maybeSingle();
  if (!hasEvents) {
    await supabase.from('events').insert([
      { title: 'Welcome to ITU', description: 'Meet your campus community at the welcome celebration.', venue: 'ITU Barki Campus', starts_at: '2027-01-20T17:00', price: 500, capacity: 300, society_id: null },
      { title: 'Creative Campus Night', description: 'An evening of music, art and student performances.', venue: 'Main Lawn, ITU', starts_at: '2027-02-05T18:30', price: 300, capacity: 180, society_id: 1 },
      { title: 'Build Day: Student Hackathon', description: 'A collaborative day of building and presenting ideas.', venue: 'Innovation Lab, ITU', starts_at: '2027-02-18T09:00', price: 0, capacity: 120, society_id: 2 }
    ]);
  }
}

seed().then(() => {
  app.listen(PORT, () => console.log(`ITU Campus Connect running at http://localhost:${PORT}`));
}).catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
