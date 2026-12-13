const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);

const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${digest}`;
};

const sign = value => crypto.createHmac('sha256', process.env.ITU_PASS_SECRET || 'itu-campus-connect-local-secret-change-before-production')
  .update(value).digest('hex');

async function testInit() {
  try {
    // Test inserting admin user
    const { error: userError, data } = await supabase.from('users').upsert({
      id: 'adm001', name: 'Campus Admin', email: 'admin@itu.edu.pk', roll_no: 'ITU-ADMIN',
      degree_level: 'Staff', degree: 'Campus Operations', password: hashPassword('Campus@2026!'), role: 'admin'
    }, { onConflict: 'id', ignoreDuplicates: true });
    
    if (userError) {
      console.error('Admin user error:', userError.message);
    } else {
      console.log('Admin user inserted/updated successfully');
    }

    // Test inserting societies
    const { error: socError } = await supabase.from('societies').upsert([
      { id: 'soc_acm', name: 'ITU ACM', tag: 'Technology', color: '#7157ee', description: 'Test' },
      { id: 'soc_arts', name: 'Khel Tamasha', tag: 'Culture', color: '#fb8278', description: 'Test' },
      { id: 'soc_sports', name: 'ITU Sports', tag: 'Sports', color: '#17b59c', description: 'Test' }
    ], { onConflict: 'id', ignoreDuplicates: true });
    
    if (socError) {
      console.error('Societies error:', socError.message);
    } else {
      console.log('Societies inserted/updated successfully');
    }

    // Test inserting events
    const { error: evtError } = await supabase.from('events').upsert([
      { id: 'evt_welcome', title: 'Entry Party 2026', societyId: 'soc_arts', date: '2026-12-20T17:30:00', venue: 'ITU Barki Campus Lawn', price: 500, capacity: 300, booked: 0, theme: 'sunset', emoji: '✦', description: 'Test' }
    ], { onConflict: 'id', ignoreDuplicates: true });
    
    if (evtError) {
      console.error('Events error:', evtError.message);
    } else {
      console.log('Events inserted/updated successfully');
    }

    // Test ensuring stu001 exists
    const { data: existingUser } = await supabase.from('users').select('id').eq('id', 'stu001').single();
    if (!existingUser) {
      const { error: stuError } = await supabase.from('users').insert({
        id: 'stu001', name: 'Student User', email: 'student@itu.edu.pk', roll_no: 'ITU-STU001',
        degree_level: 'Undergraduate', degree: 'Campus Life', password: hashPassword('Student@2026!'), role: 'student'
      });
      if (stuError) {
        console.error('Student user error:', stuError.message);
      } else {
        console.log('Student user inserted successfully');
      }
    } else {
      console.log('Student user already exists');
    }

    // Test inserting orders
    const { error: ordError } = await supabase.from('orders').upsert([
      { id: 'p_adm001', userId: 'adm001', eventId: 'evt_welcome', status: 'approved', paymentMethod: 'Complimentary', qrSignature: sign('p_adm001|adm001|evt_welcome') },
      { id: 'p_stu001', userId: 'stu001', eventId: 'evt_welcome', status: 'pending', qrSignature: null }
    ], { onConflict: 'id', ignoreDuplicates: true });
    
    if (ordError) {
      console.error('Orders error:', ordError.message);
    } else {
      console.log('Orders inserted/updated successfully');
    }

    console.log('\nAll Supabase initialization tests completed!');
  } catch (err) {
    console.error('Unexpected error:', err.message);
  }
}

testInit();