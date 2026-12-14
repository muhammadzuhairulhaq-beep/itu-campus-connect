import * as THREE from '/vendor/three/three.module.js';

const state={token:localStorage.getItem('itu_token')||'',user:null,events:[],societies:[],adminTab:'bookings'};
const $=s=>document.querySelector(s);
const api=async(url,opts={})=>{
 const headers=opts.headers||{}; if(state.token)headers.Authorization='Bearer '+state.token;
 if(opts.body instanceof FormData){} else if(opts.body){headers['Content-Type']='application/json';opts.body=JSON.stringify(opts.body)}
 const r=await fetch('/api'+url,{...opts,headers});const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error(data.error||'Something went wrong.');return data;
};
function toast(msg,type=''){const el=document.createElement('div');el.className='toast '+type;el.textContent=msg;$('#toastRoot').append(el);setTimeout(()=>el.remove(),4200)}
function modal(content){$('#modalRoot').innerHTML=`<div class="modal-backdrop"><div class="modal">${content}</div></div>`;$('.modal-backdrop').addEventListener('click',e=>{if(e.target.classList.contains('modal-backdrop'))closeModal()});$('.close')?.addEventListener('click',closeModal)}
function closeModal(){$('#modalRoot').innerHTML=''}
function dateFmt(v){return new Date(v).toLocaleDateString('en-PK',{day:'numeric',month:'short',year:'numeric'})}
function money(v){return Number(v)===0?'Free':'Rs. '+Number(v).toLocaleString('en-PK')}
function eventCard(e,i){const colors=['#e9ddff','#ffe1eb','#d9f5e9','#fff0c9'];const symbols=['✳','♫','⌘','✦'];return `<article class="event-card"><div class="event-cover" style="background:${colors[i%4]}"><span class="event-tag">${e.society_name||'ITU CAMPUS EVENT'}</span><span class="cover-symbol">${symbols[i%4]}</span>${e.cover?`<img src="${e.cover}" alt="">`:''}</div><div class="event-body"><div class="event-date">${dateFmt(e.starts_at)} · ${new Date(e.starts_at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</div><h3>${esc(e.title)}</h3><p>${esc(e.description||'Join the ITU community for an unforgettable campus experience.')}</p><div class="event-meta"><div><strong>${money(e.price)}</strong><br><span>⌖ ${esc(e.venue)}</span></div><button data-book="${e.id}">Get a pass ↗</button></div></div></article>`}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function loadPublic(){
 try{const [ev,so]=await Promise.all([api('/events'),api('/societies')]);state.events=ev.events;state.societies=so.societies;
 $('#eventGrid').innerHTML=state.events.length?state.events.map(eventCard).join(''):'<div class="empty">No events published yet. Check back soon.</div>';
 $('#societyGrid').innerHTML=state.societies.map((s,i)=>`<div class="society-card"><div class="society-icon" style="background:${s.color}22">${['✧','⌘','⚡','♫'][i%4]}</div><div><h3>${esc(s.name)}</h3><p>${esc(s.description)}</p></div></div>`).join('');
 document.querySelectorAll('[data-book]').forEach(b=>b.onclick=()=>bookEvent(Number(b.dataset.book)));
 }catch(e){toast(e.message,'error')}
}
function authModal(mode='login'){
 const register=mode==='register',verify=mode==='verify';
 modal(`<div class="modal-head"><div><div class="eyebrow">${verify?'ONE LAST STEP':register?'JOIN THE COMMUNITY':'WELCOME BACK'}</div><h2>${verify?'Verify your email':register?'Create your student account':'Sign in to campus life'}</h2></div><button class="close">×</button></div><p class="sub">${verify?'Enter the 6-digit code printed in your local server terminal during development.':register?'Use your official @itu.edu.pk email to get started.':'Your campus community is waiting.'}</p>
 <form id="authForm">${verify?`<div class="field"><label>UNIVERSITY EMAIL</label><input name="email" type="email" required placeholder="you@itu.edu.pk"></div><div class="field"><label>VERIFICATION CODE</label><input name="code" inputmode="numeric" required placeholder="6-digit code"></div>`:
 register?`<div class="form-grid"><div class="field"><label>FULL NAME</label><input name="name" required placeholder="Your name"></div><div class="field"><label>ROLL NUMBER</label><input name="roll" required placeholder="e.g. BSCS-23-001"></div></div><div class="field"><label>UNIVERSITY EMAIL</label><input name="email" type="email" required placeholder="you@itu.edu.pk"></div><div class="form-grid"><div class="field"><label>STUDY LEVEL</label><select name="level" required><option value="">Select level</option><option>BS</option><option>MS</option><option>PhD</option><option>EMBA</option></select></div><div class="field"><label>DEGREE / PROGRAM</label><select name="degree" required><option value="">Select program</option>${['Computer Science','Artificial Intelligence','Software Engineering','Electrical Engineering','Computer Engineering','Economics with Data Science','Management & Technology','Financial Technology','Data Science','Cybersecurity','Development Studies','Public Policy & Society','Executive MBA','Other'].map(x=>`<option>${x}</option>`).join('')}</select></div></div><div class="field"><label>PASSWORD (10+ CHARACTERS)</label><input name="password" type="password" minlength="10" required placeholder="Create a strong password"></div>`:
 `<div class="field"><label>EMAIL</label><input name="email" type="email" required placeholder="you@itu.edu.pk"></div><div class="field"><label>PASSWORD</label><input name="password" type="password" required placeholder="Your password"></div>`}
 <button class="btn btn-primary" type="submit">${verify?'Verify email':register?'Create account':'Sign in'} ↗</button></form>
 ${!verify?`<div class="switch-line">${register?'Already registered?':'New to ITU Campus Connect?'} <button id="switchAuth">${register?'Sign in':'Create an account'}</button></div><div class="switch-line"><button id="verifyLink">I have a verification code</button></div>`:''}`);
 $('#authForm').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target),data=Object.fromEntries(fd.entries());try{
 if(verify){const r=await api('/auth/verify',{method:'POST',body:data});toast(r.message,'success');closeModal();authModal('login')}
 else if(register){const r=await api('/auth/register',{method:'POST',body:data});toast(r.message,'success');authModal('verify')}
 else{const r=await api('/auth/login',{method:'POST',body:data});state.token=r.token;state.user=r.user;localStorage.setItem('itu_token',r.token);closeModal();updateNav();toast('Welcome back, '+r.user.name+'!','success');if(r.user.role==='admin')adminPanel();else studentPanel()}
 }catch(err){toast(err.message,'error')}}
 $('#switchAuth')?.addEventListener('click',()=>authModal(register?'login':'register'));
 $('#verifyLink')?.addEventListener('click',()=>authModal('verify'));
}
function updateNav(){if(state.user){$('#loginBtn').classList.add('hidden');$('#joinBtn').classList.add('hidden');$('#profileBtn').classList.remove('hidden');$('#profileBtn').textContent=state.user.name[0].toUpperCase()}else{$('#loginBtn').classList.remove('hidden');$('#joinBtn').classList.remove('hidden');$('#profileBtn').classList.add('hidden')}}
function bookEvent(id){
 if(!state.user){authModal('login');toast('Sign in to book your place.');return}
 const e=state.events.find(x=>x.id===id);if(!e)return;
 modal(`<div class="modal-head"><div><div class="eyebrow">SAVE YOUR SPOT</div><h2>${esc(e.title)}</h2></div><button class="close">×</button></div><p class="sub">${dateFmt(e.starts_at)} · ${esc(e.venue)} · <b>${money(e.price)}</b></p>
 <form id="bookForm"><input type="hidden" name="eventId" value="${e.id}"><div class="field"><label>PAYMENT METHOD</label><select name="paymentMethod"><option>${e.price?'JazzCash':'Free'}</option>${e.price?'<option>Easypaisa</option>':''}</select></div>${e.price?`<div class="field"><label>PAYMENT ACCOUNT</label><input value="03363336086" readonly></div><div class="field"><label>TRANSACTION REFERENCE</label><input name="transactionRef" placeholder="Transaction ID / reference" required></div><div class="field"><label>PAYMENT SCREENSHOT (JPG, PNG, WEBP · MAX 5MB)</label><input name="receipt" type="file" accept="image/jpeg,image/png,image/webp" required></div>`:'<p class="sub">This is a free event. Submit your booking to request a pass.</p>'}<button class="btn btn-primary">Submit booking ↗</button></form>`);
 $('#bookForm').onsubmit=async ev=>{ev.preventDefault();const form=new FormData(ev.target);try{const r=await api('/bookings',{method:'POST',body:form});closeModal();toast(r.message,'success');studentPanel()}catch(err){toast(err.message,'error')}}
}
async function studentPanel(){
 try{const r=await api('/bookings');modal(`<div class="modal-head"><div><div class="eyebrow">YOUR CAMPUS SPACE</div><h2>Hey, ${esc(state.user.name.split(' ')[0])} ✨</h2></div><button class="close">×</button></div><p class="sub">${esc(state.user.roll)} · ${esc(state.user.degree)}</p><div class="dashboard-tabs"><button class="tab active" data-tab="bookings">My bookings</button><button class="tab" data-tab="profile">Profile</button><button class="tab" id="logout">Sign out</button></div><div id="studentContent">${bookingList(r.bookings)}</div>`);
 document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#studentContent').innerHTML=b.dataset.tab==='profile'?`<div class="stat"><small>EMAIL</small><b style="font-size:13px">${esc(state.user.email)}</b></div><div class="stat"><small>PROGRAM</small><b style="font-size:13px">${esc(state.user.level)} · ${esc(state.user.degree)}</b></div>`:bookingList(r.bookings);bindQR()});
 $('#logout').onclick=logout;bindQR();
 }catch(e){toast(e.message,'error')}
}
function bookingList(rows){return rows.length?`<div class="table-wrap"><table><thead><tr><th>Event</th><th>Status</th><th>Pass</th></tr></thead><tbody>${rows.map(b=>`<tr><td><b>${esc(b.event_title)}</b><br><small>${dateFmt(b.starts_at)}</small></td><td><span class="status ${b.status}">${b.status}</span></td><td>${b.status==='approved'?`<button class="action" data-qr="${b.id}">View QR</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No bookings yet. Find an event and save your spot ✨</div>'}
function bindQR(){document.querySelectorAll('[data-qr]').forEach(b=>b.onclick=async()=>{try{const r=await api('/bookings/'+b.dataset.qr+'/qr');modal(`<div class="modal-head"><div><div class="eyebrow">YOUR ENTRY PASS</div><h2>${esc(r.event)}</h2></div><button class="close">×</button></div><div class="qr-view"><img src="${r.qr}" alt="Your entry QR code"><p><b>You're on the list! ✨</b></p><small>Show this pass to the ITU entry team. Keep your token private.</small></div>`)}catch(e){toast(e.message,'error')}})}
async function adminPanel(){
 try{const [o,b,e,s]=await Promise.all([api('/admin/overview'),api('/admin/bookings'),api('/events'),api('/societies')]);
 modal(`<div class="modal-head"><div><div class="eyebrow">CAMPUS CONTROL ROOM</div><h2>Admin dashboard</h2></div><button class="close">×</button></div><div class="admin-stats"><div class="stat"><small>STUDENTS</small><b>${o.students}</b></div><div class="stat"><small>EVENTS</small><b>${o.events}</b></div><div class="stat"><small>PENDING</small><b>${o.pending}</b></div><div class="stat"><small>CHECKED IN</small><b>${o.checkedIn}</b></div></div><div class="dashboard-tabs"><button class="tab active" data-admin="bookings">Bookings</button><button class="tab" data-admin="events">Events</button><button class="tab" data-admin="societies">Societies</button><button class="tab" data-admin="scanner">QR scanner</button><button class="tab" id="logout">Sign out</button></div><div id="adminContent"></div>`);
 state.adminData={bookings:b.bookings,events:e.events,societies:s.societies};renderAdminTab('bookings');document.querySelectorAll('[data-admin]').forEach(x=>x.onclick=()=>{document.querySelectorAll('[data-admin]').forEach(y=>y.classList.remove('active'));x.classList.add('active');renderAdminTab(x.dataset.admin)});$('#logout').onclick=logout;
 }catch(e){toast(e.message,'error')}
}
function renderAdminTab(tab){
 const root=$('#adminContent'),d=state.adminData;
 if(tab==='bookings')root.innerHTML=d.bookings.length?`<div class="table-wrap"><table><thead><tr><th>Student</th><th>Event</th><th>Payment</th><th>Proof</th><th>Status</th><th>Review</th></tr></thead><tbody>${d.bookings.map(b=>`<tr><td><b>${esc(b.student_name)}</b><br><small>${esc(b.roll)}</small></td><td>${esc(b.event_title)}</td><td>${esc(b.payment_method)}<br><small>${esc(b.transaction_ref)}</small></td><td>${b.screenshot?`<a href="${b.screenshot}" target="_blank">View image ↗</a>`:'—'}</td><td><span class="status ${b.status}">${b.status}</span></td><td>${b.status==='pending'?`<button class="action" data-approve="${b.id}">Approve</button><button class="action danger" data-reject="${b.id}">Reject</button>`:b.checked_in?'Entered':'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No bookings have been submitted.</div>';
 if(tab==='events')root.innerHTML=`<button class="btn btn-primary" id="newEvent">＋ Create event</button><div class="table-wrap"><table><thead><tr><th>Event</th><th>Date</th><th>Price</th><th>Action</th></tr></thead><tbody>${d.events.map(e=>`<tr><td>${esc(e.title)}</td><td>${dateFmt(e.starts_at)}</td><td>${money(e.price)}</td><td><button class="action danger" data-archive="${e.id}">Archive</button></td></tr>`).join('')}</tbody></table></div>`;
 if(tab==='societies')root.innerHTML=`<button class="btn btn-primary" id="newSociety">＋ Create society</button>${d.societies.map(s=>`<div class="society-card" style="margin-top:10px"><div class="society-icon">✧</div><div><h3>${esc(s.name)}</h3><p>${esc(s.description)}</p></div></div>`).join('')}`;
 if(tab==='scanner')root.innerHTML=`<h3>Scan an ITU Campus Connect pass</h3><p class="sub">Allow camera access, then scan the QR displayed on the student's approved ticket.</p><div id="reader" style="width:100%;max-width:420px;margin:12px auto"></div><div class="field"><label>OR ENTER PASS TOKEN</label><input id="manualToken" placeholder="Paste token"></div><button class="btn btn-primary" id="manualScan">Validate pass</button><div id="scanResult"></div><p class="sub">Scanner uses the camera in your browser. Use HTTPS or localhost for camera access.</p>`;
 bindAdminActions();
}
function bindAdminActions(){
 document.querySelectorAll('[data-approve],[data-reject]').forEach(b=>b.onclick=async()=>{try{await api('/admin/bookings/'+(b.dataset.approve||b.dataset.reject)+'/decision',{method:'POST',body:{decision:b.dataset.approve?'approve':'reject'}});toast(b.dataset.approve?'Pass approved and issued!':'Booking rejected.',b.dataset.approve?'success':'');adminPanel()}catch(e){toast(e.message,'error')}});
 $('#newEvent')?.addEventListener('click',()=>modal(`<div class="modal-head"><div><div class="eyebrow">PUBLISH SOMETHING GREAT</div><h2>Create an event</h2></div><button class="close">×</button></div><form id="eventForm"><div class="field"><label>EVENT TITLE</label><input name="title" required></div><div class="field"><label>DESCRIPTION</label><textarea name="description"></textarea></div><div class="field"><label>VENUE</label><input name="venue" value="ITU Barki Campus"></div><div class="form-grid"><div class="field"><label>DATE & TIME</label><input type="datetime-local" name="startsAt" required></div><div class="field"><label>PRICE (PKR)</label><input type="number" min="0" name="price" value="0"></div></div><div class="form-grid"><div class="field"><label>CAPACITY</label><input type="number" min="1" name="capacity" value="100"></div><div class="field"><label>SOCIETY ID (OPTIONAL)</label><select name="societyId"><option value="">University-wide</option>${state.adminData.societies.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div></div><div class="field"><label>COVER PHOTO (MAX 5MB)</label><input type="file" name="cover" accept="image/png,image/jpeg,image/webp"></div><button class="btn btn-primary">Publish event ↗</button></form>`));
 $('#eventForm')?.addEventListener('submit',async e=>{e.preventDefault();try{const r=await api('/admin/events',{method:'POST',body:new FormData(e.target)});toast(r.message,'success');adminPanel()}catch(err){toast(err.message,'error')}});
 $('#newSociety')?.addEventListener('click',()=>modal(`<div class="modal-head"><h2>Create a society</h2><button class="close">×</button></div><form id="socForm"><div class="field"><label>NAME</label><input name="name" required></div><div class="field"><label>DESCRIPTION</label><textarea name="description"></textarea></div><div class="field"><label>ACCENT COLOR</label><input name="color" type="color" value="#a78bfa"></div><button class="btn btn-primary">Create society</button></form>`));
 $('#socForm')?.addEventListener('submit',async e=>{e.preventDefault();try{await api('/admin/societies',{method:'POST',body:Object.fromEntries(new FormData(e.target))});toast('Society created.','success');adminPanel()}catch(err){toast(err.message,'error')}});
 document.querySelectorAll('[data-archive]').forEach(b=>b.onclick=async()=>{try{await api('/admin/events/'+b.dataset.archive,{method:'DELETE'});toast('Event archived.');adminPanel()}catch(e){toast(e.message,'error')}});
 if($('#manualScan'))$('#manualScan').onclick=()=>scanToken($('#manualToken').value);
 if($('#reader'))startScanner();
}
async function scanToken(token){try{const r=await api('/admin/scan',{method:'POST',body:{token}});$('#scanResult').innerHTML=`<div class="stat" style="margin-top:12px;background:#def8ed"><b>✓ Entry approved</b><p>${esc(r.student)} · ${esc(r.roll)}<br>${esc(r.event)}</p></div>`;toast(r.message,'success')}catch(e){$('#scanResult').innerHTML=`<div class="stat" style="margin-top:12px;background:#ffe3e9"><b>Entry not allowed</b><p>${esc(e.message)}</p></div>`;toast(e.message,'error')}}
async function startScanner(){
 try{
  const Html5Qrcode=window.Html5Qrcode;
  if(!Html5Qrcode) throw new Error('Local QR scanner package is not installed. Run npm install.');
  const scanner=new Html5Qrcode('reader');await scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:230,height:230}},async decoded=>{await scanner.stop();scanToken(decoded)},()=>{});
 }catch(e){$('#reader').innerHTML='<div class="empty">Camera scanner could not start. Check camera permission and use the manual token field.</div>'}
}
function logout(){state.token='';state.user=null;localStorage.removeItem('itu_token');closeModal();updateNav();toast('You have signed out.')}
async function init3D(){
 const mount=$('#campus3d');if(!mount)return;
 const scene=new THREE.Scene();scene.background=null;
 const camera=new THREE.PerspectiveCamera(35,mount.clientWidth/mount.clientHeight,.1,100);camera.position.set(10,8,15);
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(mount.clientWidth,mount.clientHeight);renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;mount.appendChild(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xffffff,0xb4a4c9,2.2));const sun=new THREE.DirectionalLight(0xfff4dc,3);sun.position.set(-5,12,8);sun.castShadow=true;scene.add(sun);
 const mat=(color,roughness=.8)=>new THREE.MeshStandardMaterial({color,roughness});
 const beige=mat('#c9b58e'),trim=mat('#9b896c'),glass=new THREE.MeshPhysicalMaterial({color:'#192b35',metalness:.35,roughness:.18,clearcoat:.8}),roof=mat('#b7a17a'),grass=mat('#9bc98c'),road=mat('#b7b2a8'),white=mat('#f4eee3');
 const campus=new THREE.Group();scene.add(campus);
 function box(w,h,d,x,y,z,m,parent=campus){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}
 // Ground and landscaped campus
 box(20,.18,12,0,-.22,0,grass);
 box(20,.06,2.1,0,-.11,4.6,road);
 // Exact visible facade proportions interpreted from supplied photo: two wings, raised central glazed volume, tower and rooftop blocks.
 box(13.2,2.7,2.15,0,1.25,0,beige);
 box(3.25,3.35,2.25,-4.95,1.55,0,beige);
 box(3.25,3.35,2.25,4.95,1.55,0,beige);
 box(3.45,1.25,.18,0,2.95,-1.17,trim);
 box(3.28,1.08,.12,0,2.95,-1.29,glass);
 box(2.0,.12,.12,0,2.35,-1.3,trim);
 // central entrance recess and canopy
 box(2.7,1.25,.08,0,.7,-1.17,glass);
 box(3.3,.18,.5,0,1.65,-1.2,trim);
 box(.1,1.15,.12,-1.35,.62,-1.24,white);box(.1,1.15,.12,1.35,.62,-1.24,white);
 // wing windows in paired rows
 for(const x of [-6.1,-4.6,-3.3,3.3,4.6,6.1])for(const y of [.55,1.75]){
  box(.72,.72,.07,x,y,-1.14,trim);box(.57,.56,.04,x,y,-1.19,glass);
 }
 // vertical stair towers and rooftop structures
 box(1.35,3.45,2.25,-3.65,1.62,0,trim);box(.92,2.5,.08,-3.65,1.65,-1.17,glass);
 box(1.35,1.2,1.7,-.6,3.2,0,roof);box(2.15,.85,1.7,.3,3.05,.05,beige);
 box(1.55,.8,1.65,5.3,2.95,0,roof);
 // antenna mast
 const mast=new THREE.Mesh(new THREE.CylinderGeometry(.025,.04,2.2,8),trim);mast.position.set(-3.65,4.45,0);campus.add(mast);
 for(let y=4.1;y<5.3;y+=.35){const bar=new THREE.Mesh(new THREE.BoxGeometry(.8,.025,.025),trim);bar.position.set(-3.65,y,0);campus.add(bar)}
 // front steps
 for(let i=0;i<4;i++)box(3.2,.12,.28,0,-.02-i*.12,-1.45-i*.27,white);
 // trees as low-poly spheres and trunks
 for(const [x,z] of [[-8,-1],[8,-1],[-7,3],[7,3],[-2,4],[3,4]]){
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.09,.14,.8,7),trim);trunk.position.set(x,.35,z);campus.add(trunk);
  const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(.65,1),mat('#72ae75'));crown.position.set(x,1.05,z);crown.castShadow=true;campus.add(crown);
 }
 // path and parked cars as simple miniature props
 box(1.5,.08,3.8,0,-.08,3.1,road);
 function car(x,z,color){const c=mat(color);box(.75,.28,1.35,x,.12,z,c);box(.55,.22,.65,x,.34,z,mat('#d8e4e8'));for(const dx of [-.3,.3])for(const dz of [-.43,.43]){const w=new THREE.Mesh(new THREE.CylinderGeometry(.12,.12,.08,12),mat('#37333a'));w.rotation.z=Math.PI/2;w.position.set(x+dx,.02,z+dz);campus.add(w)}}
 car(-7,4,'#e8e8e4');car(7,4,'#34343b');
 // base plate
 box(20,.08,12,0,-.38,0,mat('#e9e1d3'));
 let dragging=false,px=0,rotation=0;
 mount.addEventListener('pointerdown',e=>{dragging=true;px=e.clientX});window.addEventListener('pointerup',()=>dragging=false);
 mount.addEventListener('pointermove',e=>{if(dragging){rotation+=(e.clientX-px)*.008;px=e.clientX}});
 mount.addEventListener('wheel',e=>{camera.position.multiplyScalar(e.deltaY>0?1.06:.94);camera.position.clampLength(9,25)});
 function animate(){requestAnimationFrame(animate);campus.rotation.y+=(rotation-campus.rotation.y)*.08;renderer.render(scene,camera)}animate();
 new ResizeObserver(()=>{const w=mount.clientWidth,h=mount.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h)}).observe(mount);
}
$('#loginBtn').onclick=()=>authModal('login');$('#joinBtn').onclick=()=>authModal('register');$('#heroJoin').onclick=()=>authModal('register');$('#bannerJoin').onclick=()=>authModal('register');$('#exploreBtn').onclick=()=>$('#events').scrollIntoView({behavior:'smooth'});$('#profileBtn').onclick=()=>state.user?.role==='admin'?adminPanel():studentPanel();
(async()=>{try{if(state.token){const r=await api('/me');state.user=r.user;updateNav()}else updateNav()}catch{logout()}await loadPublic();init3D()})();
