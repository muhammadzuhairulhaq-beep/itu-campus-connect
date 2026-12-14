const express = require('express');
const Database = require('better-sqlite3');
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
const DATA = path.join(ROOT, 'data');
const UPLOADS = path.join(ROOT, 'uploads');
fs.mkdirSync(DATA, {recursive:true});
fs.mkdirSync(UPLOADS, {recursive:true});

app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'1mb'}));
app.use('/uploads', express.static(UPLOADS));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/vendor/three', express.static(path.join(ROOT, 'node_modules/three/build')));
app.use('/vendor/three-addons', express.static(path.join(ROOT, 'node_modules/three/examples/jsm')));
app.use('/vendor/html5-qrcode', express.static(path.join(ROOT, 'node_modules/html5-qrcode')));

const db = new Database(path.join(DATA, 'itu-campus-connect.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
 roll TEXT UNIQUE NOT NULL, degree TEXT NOT NULL, level TEXT NOT NULL,
 password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student',
 verified INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS verification_codes(
 email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS societies(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '',
 color TEXT DEFAULT '#a78bfa', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT DEFAULT '',
 venue TEXT DEFAULT 'ITU Barki Campus', starts_at TEXT NOT NULL, price INTEGER DEFAULT 0,
 capacity INTEGER DEFAULT 100, cover TEXT DEFAULT '', society_id INTEGER,
 status TEXT DEFAULT 'published', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bookings(
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, event_id INTEGER NOT NULL,
 payment_method TEXT NOT NULL, transaction_ref TEXT DEFAULT '', screenshot TEXT DEFAULT '',
 status TEXT DEFAULT 'pending', pass_token TEXT UNIQUE, checked_in INTEGER DEFAULT 0,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id,event_id),
 FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(event_id) REFERENCES events(id)
);
CREATE TABLE IF NOT EXISTS scans(
 id INTEGER PRIMARY KEY AUTOINCREMENT, booking_id INTEGER NOT NULL, admin_id INTEGER NOT NULL,
 scanned_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);
const adminEmail = (process.env.ADMIN_EMAIL || 'admin@itu.edu.pk').toLowerCase();
const adminPass = process.env.ADMIN_PASSWORD || 'ChangeThisAdminPassword123!';
if (!db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail)) {
  db.prepare('INSERT INTO users(name,email,roll,degree,level,password,role,verified) VALUES(?,?,?,?,?,?,?,1)')
    .run('Campus Administrator', adminEmail, 'ADMIN-001', 'Administration', 'Admin', bcrypt.hashSync(adminPass, 12), 'admin');
}
if (!db.prepare('SELECT id FROM societies LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO societies(name,description,color) VALUES(?,?,?)');
  ins.run('ITU Media Society','Stories, photography, filmmaking and creative expression.','#fb7185');
  ins.run('Computing Society','Technology talks, hackathons and developer community.','#8b5cf6');
  ins.run('Adventure & Sports Society','Campus sports, outdoor activities and friendly competition.','#34d399');
}
if (!db.prepare('SELECT id FROM events LIMIT 1').get()) {
  const ins = db.prepare('INSERT INTO events(title,description,venue,starts_at,price,capacity,society_id) VALUES(?,?,?,?,?,?,?)');
  ins.run('Welcome to ITU','Meet your campus community at the welcome celebration.','ITU Barki Campus','2027-01-20T17:00',500,300,null);
  ins.run('Creative Campus Night','An evening of music, art and student performances.','Main Lawn, ITU','2027-02-05T18:30',300,180,1);
  ins.run('Build Day: Student Hackathon','A collaborative day of building and presenting ideas.','Innovation Lab, ITU','2027-02-18T09:00',0,120,2);
}

const upload = multer({
  storage: multer.diskStorage({
    destination:(req,file,cb)=>cb(null,UPLOADS),
    filename:(req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).toLowerCase())
  }),
  limits:{fileSize:5*1024*1024},
  fileFilter:(req,file,cb)=>cb(null,/^image\/(jpeg|png|webp)$/.test(file.mimetype))
});
const auth = (req,res,next)=>{
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  try { req.user=jwt.verify(token,SECRET); next(); }
  catch { res.status(401).json({error:'Please sign in again.'}); }
};
const admin = (req,res,next)=>req.user?.role==='admin'?next():res.status(403).json({error:'Administrator access required.'});
const sign = u=>jwt.sign({id:u.id,email:u.email,role:u.role},SECRET,{expiresIn:'8h'});
const safeUser = u=>({id:u.id,name:u.name,email:u.email,roll:u.roll,degree:u.degree,level:u.level,role:u.role,verified:!!u.verified});

app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));

app.post('/api/auth/register', async (req,res)=>{
  const {name,email,roll,degree,level,password}=req.body||{};
  if(!name||!email||!roll||!degree||!level||!password) return res.status(400).json({error:'Complete every field.'});
  if(!/^[A-Z0-9._%+-]+@itu\.edu\.pk$/i.test(email)) return res.status(400).json({error:'Use your university email ending in @itu.edu.pk.'});
  if(String(password).length<10) return res.status(400).json({error:'Password must contain at least 10 characters.'});
  if(String(roll).length>40||String(name).length>80) return res.status(400).json({error:'Please check the entered details.'});
  try {
    const hash=await bcrypt.hash(password,12);
    const info=db.prepare('INSERT INTO users(name,email,roll,degree,level,password,verified) VALUES(?,?,?,?,?,?,0)')
      .run(name.trim(),email.toLowerCase(),roll.trim(),degree,level,hash);
    const code=String(crypto.randomInt(100000,999999));
    db.prepare('INSERT OR REPLACE INTO verification_codes(email,code_hash,expires) VALUES(?,?,?)')
      .run(email.toLowerCase(),await bcrypt.hash(code,10),Date.now()+10*60*1000);
    // Development-only verification code appears in the server terminal.
    if(process.env.NODE_ENV!=='production') console.log(`[DEV EMAIL VERIFICATION] ${email}: ${code}`);
    res.json({message:process.env.NODE_ENV==='production'?'Account created. Configure SMTP to deliver the verification code.':'Account created. For local development, check the server terminal for your verification code.'});
  } catch(e) { res.status(409).json({error:'That email or roll number is already registered.'}); }
});
app.post('/api/auth/verify',(req,res)=>{
  const {email,code}=req.body||{};
  const row=db.prepare('SELECT * FROM verification_codes WHERE email=?').get(String(email||'').toLowerCase());
  if(!row||row.expires<Date.now()||!bcrypt.compareSync(String(code||''),row.code_hash)) return res.status(400).json({error:'Invalid or expired verification code.'});
  db.prepare('UPDATE users SET verified=1 WHERE email=?').run(String(email).toLowerCase());
  db.prepare('DELETE FROM verification_codes WHERE email=?').run(String(email).toLowerCase());
  res.json({message:'Email verified. You can now sign in.'});
});
app.post('/api/auth/login',async (req,res)=>{
  const {email,password}=req.body||{};
  const u=db.prepare('SELECT * FROM users WHERE email=?').get(String(email||'').toLowerCase());
  if(!u||!await bcrypt.compare(String(password||''),u.password)) return res.status(401).json({error:'Email or password is incorrect.'});
  if(u.role!=='admin'&&!u.verified) return res.status(403).json({error:'Verify your university email before signing in.'});
  res.json({token:sign(u),user:safeUser(u)});
});
app.get('/api/me',auth,(req,res)=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);res.json({user:safeUser(u)});});

app.get('/api/events',(req,res)=>{
 const rows=db.prepare(`SELECT e.*,s.name society_name,
 (SELECT COUNT(*) FROM bookings b WHERE b.event_id=e.id AND b.status='approved') sold
 FROM events e LEFT JOIN societies s ON s.id=e.society_id WHERE e.status='published' ORDER BY e.starts_at`).all();
 res.json({events:rows});
});
app.get('/api/societies',(req,res)=>res.json({societies:db.prepare('SELECT * FROM societies ORDER BY name').all()}));
app.post('/api/bookings',auth,upload.single('receipt'),(req,res)=>{
 const {eventId,paymentMethod,transactionRef}=req.body||{};
 const event=db.prepare('SELECT * FROM events WHERE id=? AND status="published"').get(Number(eventId));
 if(!event)return res.status(404).json({error:'Event not found.'});
 if(event.price>0&&!req.file)return res.status(400).json({error:'Upload your payment screenshot.'});
 if(!['JazzCash','Easypaisa','Free'].includes(paymentMethod))return res.status(400).json({error:'Choose a supported payment method.'});
 const sold=db.prepare("SELECT COUNT(*) n FROM bookings WHERE event_id=? AND status='approved'").get(event.id).n;
 if(sold>=event.capacity)return res.status(409).json({error:'This event is full.'});
 try {
  db.prepare('INSERT INTO bookings(user_id,event_id,payment_method,transaction_ref,screenshot) VALUES(?,?,?,?,?)')
   .run(req.user.id,event.id,paymentMethod,String(transactionRef||'').slice(0,80),req.file?'/uploads/'+req.file.filename:'');
  res.json({message:'Booking submitted. Your pass will appear after admin approval.'});
 }catch(e){res.status(409).json({error:'You already have a booking for this event.'});}
});
app.get('/api/bookings',auth,(req,res)=>{
 const rows=db.prepare(`SELECT b.*,e.title event_title,e.starts_at,e.venue,e.price
 FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.user_id=? ORDER BY b.created_at DESC`).all(req.user.id);
 res.json({bookings:rows});
});
app.get('/api/bookings/:id/qr',auth,async (req,res)=>{
 const b=db.prepare(`SELECT b.*,e.title FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=? AND b.user_id=?`).get(req.params.id,req.user.id);
 if(!b||b.status!=='approved'||!b.pass_token)return res.status(403).json({error:'Your pass is not approved yet.'});
 const png=await QRCode.toDataURL(b.pass_token,{width:360,margin:2,errorCorrectionLevel:'H',color:{dark:'#39265f',light:'#ffffff'}});
 res.json({qr:png,token:b.pass_token,event:b.title});
});

app.get('/api/admin/overview',auth,admin,(req,res)=>{
 res.json({
  students:db.prepare("SELECT COUNT(*) n FROM users WHERE role='student'").get().n,
  events:db.prepare('SELECT COUNT(*) n FROM events').get().n,
  pending:db.prepare("SELECT COUNT(*) n FROM bookings WHERE status='pending'").get().n,
  checkedIn:db.prepare('SELECT COUNT(*) n FROM bookings WHERE checked_in=1').get().n
 });
});
app.get('/api/admin/bookings',auth,admin,(req,res)=>{
 const rows=db.prepare(`SELECT b.*,u.name student_name,u.email,u.roll,e.title event_title,e.starts_at
 FROM bookings b JOIN users u ON u.id=b.user_id JOIN events e ON e.id=b.event_id ORDER BY b.created_at DESC`).all();
 res.json({bookings:rows});
});
app.post('/api/admin/bookings/:id/decision',auth,admin,(req,res)=>{
 const {decision}=req.body||{};
 const b=db.prepare('SELECT * FROM bookings WHERE id=?').get(req.params.id);
 if(!b)return res.status(404).json({error:'Booking not found.'});
 if(!['approve','reject'].includes(decision))return res.status(400).json({error:'Invalid decision.'});
 if(b.status!=='pending')return res.status(409).json({error:'This booking has already been reviewed.'});
 if(decision==='approve'){
  const token=crypto.randomBytes(32).toString('base64url');
  db.prepare("UPDATE bookings SET status='approved',pass_token=? WHERE id=?").run(token,b.id);
 }else db.prepare("UPDATE bookings SET status='rejected' WHERE id=?").run(b.id);
 res.json({message:decision==='approve'?'Booking approved and QR pass issued.':'Booking rejected.'});
});
app.post('/api/admin/events',auth,admin,upload.single('cover'),(req,res)=>{
 const {title,description,venue,startsAt,price,capacity,societyId}=req.body||{};
 if(!title||!startsAt)return res.status(400).json({error:'Event title and date are required.'});
 const cover=req.file?'/uploads/'+req.file.filename:'';
 db.prepare('INSERT INTO events(title,description,venue,starts_at,price,capacity,cover,society_id) VALUES(?,?,?,?,?,?,?,?)')
 .run(title,description||'',venue||'ITU Barki Campus',startsAt,Math.max(0,Number(price)||0),Math.max(1,Number(capacity)||100),cover,societyId||null);
 res.json({message:'Event published.'});
});
app.delete('/api/admin/events/:id',auth,admin,(req,res)=>{
 db.prepare("UPDATE events SET status='archived' WHERE id=?").run(req.params.id);res.json({message:'Event archived.'});
});
app.post('/api/admin/societies',auth,admin,(req,res)=>{
 const {name,description,color}=req.body||{};if(!name)return res.status(400).json({error:'Society name is required.'});
 db.prepare('INSERT INTO societies(name,description,color) VALUES(?,?,?)').run(name,description||'',color||'#a78bfa');res.json({message:'Society created.'});
});
app.post('/api/admin/scan',auth,admin,(req,res)=>{
 const {token}=req.body||{};
 const b=db.prepare(`SELECT b.*,u.name student_name,u.roll,e.title event_title
 FROM bookings b JOIN users u ON u.id=b.user_id JOIN events e ON e.id=b.event_id WHERE b.pass_token=?`).get(String(token||''));
 if(!b)return res.status(404).json({valid:false,error:'This QR code was not issued by ITU Campus Connect.'});
 if(b.status!=='approved')return res.status(403).json({valid:false,error:'This booking is not approved.'});
 if(b.checked_in)return res.status(409).json({valid:false,error:'This pass has already been used.'});
 const tx=db.transaction(()=>{
  db.prepare('UPDATE bookings SET checked_in=1 WHERE id=? AND checked_in=0').run(b.id);
  db.prepare('INSERT INTO scans(booking_id,admin_id) VALUES(?,?)').run(b.id,req.user.id);
 });
 tx();res.json({valid:true,message:'Entry confirmed. Welcome!',student:b.student_name,roll:b.roll,event:b.event_title});
});

app.get('/api/health',(req,res)=>res.json({ok:true,app:'ITU Campus Connect'}));
app.get('*',(req,res)=>res.sendFile(path.join(ROOT,'public','index.html')));
app.listen(PORT,()=>console.log(`ITU Campus Connect running at http://localhost:${PORT}`));
