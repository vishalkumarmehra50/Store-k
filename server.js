const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Database = require('better-sqlite3');
const QRCode = require('qrcode');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-this-password';
const UPI_ID = process.env.UPI_ID || '';
const RESTAURANT_NAME = process.env.RESTAURANT_NAME || 'My Restaurant';
const db = new Database(process.env.DB_FILE || path.join(__dirname, 'data/restaurant.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS tables (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS menu_items (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_hi TEXT, category TEXT NOT NULL, price_paise INTEGER NOT NULL, is_veg INTEGER NOT NULL DEFAULT 1, image_url TEXT, available INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT NOT NULL, table_id INTEGER NOT NULL, customer_name TEXT NOT NULL, phone TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'placed', payment_method TEXT NOT NULL, payment_status TEXT NOT NULL DEFAULT 'pending', total_paise INTEGER NOT NULL, track_token TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(table_id) REFERENCES tables(id));
CREATE TABLE IF NOT EXISTS order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, menu_item_id TEXT NOT NULL, name TEXT NOT NULL, qty INTEGER NOT NULL, note TEXT, price_paise INTEGER NOT NULL, FOREIGN KEY(order_id) REFERENCES orders(id));
CREATE TABLE IF NOT EXISTS submissions (submission_id TEXT PRIMARY KEY, order_id INTEGER NOT NULL);
`);
const tableCount = db.prepare('SELECT COUNT(*) n FROM tables').get().n;
if (!tableCount) {
  const add = db.prepare('INSERT INTO tables(name,token) VALUES(?,?)');
  for (let i=1;i<=10;i++) add.run(`Table ${i}`, crypto.randomBytes(12).toString('hex'));
}
const menuCount = db.prepare('SELECT COUNT(*) n FROM menu_items').get().n;
if (!menuCount) {
  const add = db.prepare('INSERT INTO menu_items(id,name,name_hi,category,price_paise,is_veg,image_url,available) VALUES(?,?,?,?,?,?,?,1)');
  [
    ['paneer-tikka','Paneer Tikka','पनीर टिक्का','Starters',18900,1,'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=600'],
    ['veg-biryani','Veg Biryani','वेज बिरयानी','Main Course',16900,1,'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=600'],
    ['butter-chicken','Butter Chicken','बटर चिकन','Main Course',24900,0,'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?w=600'],
    ['masala-dosa','Masala Dosa','मसाला डोसा','South Indian',9900,1,'https://images.unsplash.com/photo-1668236543090-82eba5ee5976?w=600'],
    ['gulab-jamun','Gulab Jamun','गुलाब जामुन','Dessert',6900,1,'https://images.unsplash.com/photo-1666190092159-3a3d5a9c1e0a?w=600']
  ].forEach(x=>add.run(...x));
}
app.use(express.json({limit:'1mb'}));
app.use(session({store:new SQLiteStore({db:'sessions.sqlite',dir:path.join(__dirname,'data')}),secret:process.env.SESSION_SECRET||'replace-this-session-secret',resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:8*60*60*1000}}));
app.use(express.static(path.join(__dirname,'public')));
const getTable = token => db.prepare('SELECT * FROM tables WHERE token=?').get(token);
const adminOnly = (req,res,next)=>req.session && req.session.admin ? next() : res.status(401).json({error:'Please login as staff.'});
app.get('/',(req,res)=>res.redirect('/admin.html'));
app.get('/m/:token',(req,res)=>res.sendFile(path.join(__dirname,'public/index.html')));
app.get('/track/:token',(req,res)=>res.sendFile(path.join(__dirname,'public/track.html')));
app.get('/api/menu',(req,res)=>{
  const table=getTable(req.query.t); if(!table) return res.status(404).json({error:'Invalid table QR code.'});
  const items=db.prepare('SELECT id,name,name_hi AS nameHi,category,price_paise AS pricePaise,is_veg AS isVeg,image_url AS imageUrl,available FROM menu_items ORDER BY category,name').all().map(x=>({...x,isVeg:!!x.isVeg,available:!!x.available}));
  res.json({restaurant:RESTAURANT_NAME,tableNumber:table.name,items,upiId:UPI_ID});
});
app.post('/api/order',(req,res)=>{
  const {t,submissionId,customerName,phone,notes,items,paymentMethod='cash'}=req.body||{};
  const table=getTable(t);
  if(!table) return res.status(404).json({error:'Invalid table QR code.'});
  if(!submissionId || !Array.isArray(items)||!items.length||!String(customerName||'').trim()) return res.status(400).json({error:'Please enter your name and add items.'});
  if(!['cash','upi'].includes(paymentMethod)) return res.status(400).json({error:'Invalid payment method.'});
  const previous=db.prepare('SELECT order_id FROM submissions WHERE submission_id=?').get(submissionId);
  if(previous){const o=db.prepare('SELECT track_token FROM orders WHERE id=?').get(previous.order_id);return res.json({trackUrl:`/track/${o.track_token}`});}
  let total=0, lines=[];
  for(const line of items){
    const m=db.prepare('SELECT * FROM menu_items WHERE id=? AND available=1').get(line.id);
    const qty=Math.max(1,Math.min(20,Number(line.qty)||1));
    if(!m) return res.status(400).json({error:'One item is unavailable. Refresh the menu.'});
    total+=m.price_paise*qty; lines.push({m,qty,note:String(line.note||'').slice(0,100)});
  }
  const trackToken=crypto.randomBytes(20).toString('hex');
  const orderNo=String(Date.now()).slice(-6);
  const tx=db.transaction(()=>{
    const info=db.prepare(`INSERT INTO orders(order_no,table_id,customer_name,phone,notes,status,payment_method,payment_status,total_paise,track_token) VALUES(?,?,?,?,?,'placed',?,'pending',?,?,?)`)
      .run(orderNo,table.id,String(customerName).trim().slice(0,40),String(phone||'').slice(0,20),String(notes||'').slice(0,300),paymentMethod,total,trackToken);
    const ins=db.prepare('INSERT INTO order_items(order_id,menu_item_id,name,qty,note,price_paise) VALUES(?,?,?,?,?,?)');
    for(const l of lines) ins.run(info.lastInsertRowid,l.m.id,l.m.name,l.qty,l.note,l.m.price_paise);
    db.prepare('INSERT INTO submissions(submission_id,order_id) VALUES(?,?)').run(submissionId,info.lastInsertRowid);
  });
  tx();
  res.json({trackUrl:`/track/${trackToken}`});
});
app.get('/api/track',(req,res)=>{
  const o=db.prepare('SELECT o.*,t.name table_name FROM orders o JOIN tables t ON t.id=o.table_id WHERE o.track_token=?').get(req.query.t);
  if(!o) return res.status(404).json({error:'Order not found.'});
  const items=db.prepare('SELECT name,qty,note,price_paise AS pricePaise FROM order_items WHERE order_id=?').all(o.id);
  res.json({orderNumber:o.order_no,tableNumber:o.table_name,status:o.status,paymentMethod:o.payment_method,paymentStatus:o.payment_status,totalPaise:o.total_paise,items});
});
app.post('/api/admin/login',(req,res)=>{if(req.body.password!==ADMIN_PASSWORD)return res.status(401).json({error:'Wrong password.'});req.session.admin=true;res.json({ok:true});});
app.post('/api/admin/logout',(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get('/api/admin/orders',adminOnly,(req,res)=>{
  const orders=db.prepare(`SELECT o.*,t.name table_name FROM orders o JOIN tables t ON t.id=o.table_id ORDER BY o.id DESC LIMIT 100`).all();
  res.json(orders.map(o=>({...o,items:db.prepare('SELECT name,qty,note FROM order_items WHERE order_id=?').all(o.id)})));
});
app.patch('/api/admin/orders/:id',adminOnly,(req,res)=>{
  const {status,paymentStatus}=req.body||{};
  const statuses=['placed','preparing','ready','served','paid','cancelled'];
  if(status && !statuses.includes(status))return res.status(400).json({error:'Invalid order status.'});
  if(paymentStatus && !['pending','paid'].includes(paymentStatus))return res.status(400).json({error:'Invalid payment status.'});
  const o=db.prepare('SELECT id FROM orders WHERE id=?').get(req.params.id);if(!o)return res.status(404).json({error:'Order not found.'});
  if(status)db.prepare('UPDATE orders SET status=? WHERE id=?').run(status,req.params.id);
  if(paymentStatus)db.prepare('UPDATE orders SET payment_status=? WHERE id=?').run(paymentStatus,req.params.id);
  res.json({ok:true});
});
app.get('/api/admin/tables',adminOnly,async(req,res)=>{
  const tables=db.prepare('SELECT name,token FROM tables ORDER BY id').all();
  const out=await Promise.all(tables.map(async t=>({name:t.name,url:`${BASE_URL}/m/${t.token}`,qr:await QRCode.toDataURL(`${BASE_URL}/m/${t.token}`,{width:300,margin:2})})));
  res.json(out);
});
app.get('/health',(req,res)=>res.json({ok:true}));
app.listen(PORT,()=>console.log(`${RESTAURANT_NAME} QR ordering server listening on ${PORT}`));
