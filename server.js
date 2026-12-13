/**
 * ITU Campus Connect — Supabase-enabled backend.
 * Start with: node server.js
 * Make sure to set SUPABASE_URL and SUPABASE_ANON_KEY environment variables.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = process.env.PORT || 4173;
const SESSION_AGE = 1000 * 60 * 60 * 24;

// Supabase configuration
const supabaseUrl = process.env.https://kqhahjuqspamoghcezef.supabase.co;
const supabaseAnonKey = process.env.sb_publishable_4YDvYyy6Ck80dZF_RHHgsw_T-Q9_78Z;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('ERROR: SUPABASE_URL and SUPABASE_ANON_KEY environment variables must be set.');
  process.exit(1);
}

// Import supabase client
const { createClient } = require('@supabase/supabase-js');
const supabase = createClient(supabaseUrl, supabaseAnonKey);

// Helpers
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
};
const sign = value => crypto.createHmac('sha256', process.env.ITU_PASS_SECRET || 'itu-campus-connect-local-secret-change-before-production')
  .update(value).digest('hex');
const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${digest}`;
};
const verifyPassword = (password, saved) => {
  const [salt, digest] = String(saved).split(':');
  return !!salt && !!digest && safeEqual(hashPassword(password, salt), saved);
};

// Fallback data structures (Supabase will be primary data store)
const db = { users: [], sessions: [], societies: [], events: [] };
// Orders will be managed via Supabase

// Initialize Supabase seed data on startup
async function initSupabase() {
  try {
    // Insert admin user
    await supabase.from('users').insert({ id: 'adm001', name: 'Campus Admin', email: 'admin@itu.edu.pk', roll_no: 'ITU-ADMIN', degree_level: 'Staff', degree: 'Campus Operations', password: hashPassword('Campus@2026!'), role: 'admin' });
    // Insert societies
    await supabase.from('societies').insert([
      { id: 'soc_acm', name: 'ITU ACM', tag: 'Technology', color: '#7157ee', description: 'Computing, code and creative curiosity.' },
      { id: 'soc_arts', name: 'Khel Tamasha', tag: 'Culture', color: '#fb8278', description: 'Music, art and the energy of campus.' },
      { id: 'soc_sports', name: 'ITU Sports', tag: 'Sports', color: '#17b59c', description: 'Movement, teams and healthy rivalry.' }
    ]);
    // Insert initial events
    await supabase.from('events').insert([
      { id: 'evt_welcome', title: 'Entry Party 2026', societyId: 'soc_arts', date: '2026-12-20T17:30:00', venue: 'ITU Barki Campus Lawn', price: 500, capacity: 300, booked: 0, theme: 'sunset', emoji: '✦', description: 'A bright first night for every new face at ITU — music, food stalls and a campus glow-up.' },
      { id: 'evt_bonfire', title: 'Winter Bonfire', societyId: 'soc_arts', date: '2026-12-27T18:00:00', venue: 'Amphitheatre', price: 350, capacity: 180, booked: 0, theme: 'violet', emoji: '♨', description: 'Warm lights, acoustic sets and a fireside evening under the December sky.' },
      { id: 'evt_code', title: 'Build Night: AI', societyId: 'soc_acm', date: '2027-01-09T16:00:00', venue: 'Innovation Lab', price: 0, capacity: 75, booked: 0, theme: 'mint', emoji: '⌘', description: 'A practical after-hours build session for ideas that deserve a first prototype.' },
      { id: 'evt_farewell', title: 'Farewell \'27', societyId: 'soc_arts', date: '2027-02-13T18:30:00', venue: 'Main Auditorium', price: 1200, capacity: 450, booked: 0, theme: 'rose', emoji: '✿', description: 'A dressed-up evening to celebrate the class of 2027 with the people who made it memorable.' }
    ]);
    // Insert initial orders (sample data for testing)
    await supabase.from('orders').insert([
      { id: 'p_adm001', userId: 'adm001', eventId: 'evt_welcome', status: 'approved', paymentMethod: 'Complimentary', paymentScreenshot: null, createdAt: new Date('2026-12-15T10:00:00').toISOString(), decisionAt: new Date('2026-12-15T10:00:00').toISOString(), usedAt: new Date('2026-12-15T10:00:00').toISOString(), qrSignature: sign('p_adm001|adm001|evt_welcome') },
      { id: 'p_stu001', userId: 'stu001', eventId: 'evt_code', status: 'pending', paymentMethod: null, paymentScreenshot: null, createdAt: new Date('2026-12-18T14:30:00').toISOString(), decisionAt: null, usedAt: null, qrSignature: null }
    ]).on('conflict', () => {});
    console.log('Supabase initialization complete');
  } catch (err) {
    console.error('Supabase init error:', err.message);
  }
}
initSupabase().then(() => console.log('Supabase ready'));