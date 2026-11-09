import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const root = new URL('../', import.meta.url);
const migration = fs.readFileSync(new URL('worker/migrations/0001_nfc_crm.sql', root), 'utf8');
const csv = fs.readFileSync(new URL('worker/devices-export-reference.csv', root), 'utf8').trim().split(/\r?\n/);
function parseCsvLine(line) {
  const out=[]; let value='', quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"' && quoted && line[i+1]==='"'){value+='"';i++;}
    else if(c==='"') quoted=!quoted;
    else if(c===',' && !quoted){out.push(value);value='';}
    else value+=c;
  }
  out.push(value); return out;
}
const rows=csv.map(parseCsvLine), headers=rows.shift();
const data=rows.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])));
const d=new DatabaseSync(':memory:');
d.exec(`CREATE TABLE cards(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT UNIQUE NOT NULL,business TEXT NOT NULL,google_url TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,logo_url TEXT,page_title TEXT,page_message TEXT); CREATE TABLE scans(id INTEGER PRIMARY KEY AUTOINCREMENT,card_id INTEGER NOT NULL,scanned_at TEXT NOT NULL);`);
for(const x of data) d.prepare('INSERT INTO cards(id,code,business,google_url,active,logo_url,page_title,page_message) VALUES(?,?,?,?,?,?,?,?)').run(Number(x.id),x.code,x.business,x.google_url,Number(x.active),x.logo_url||null,x.page_title||null,x.page_message||null);
d.prepare('INSERT INTO scans(card_id,scanned_at) VALUES(?,?)').run(1,'2026-11-08T10:00:00.000Z');
d.exec(migration);
assert.equal(d.prepare('SELECT COUNT(*) n FROM cards').get().n,5,'preserva las cinco tarjetas');
assert.equal(d.prepare('SELECT COUNT(*) n FROM scans').get().n,1,'preserva los escaneos');
assert.deepEqual(d.prepare('SELECT code FROM cards ORDER BY code').all().map(x=>x.code),['001','002','003','004','005']);
assert.equal(d.prepare("SELECT COUNT(*) n FROM clients WHERE lower(name)='disponible'").get().n,0,'no crea cliente Disponible');
assert.equal(d.prepare("SELECT COUNT(*) n FROM cards WHERE business='Disponible' AND client_id IS NULL").get().n,3,'mantiene tarjetas disponibles sin asignar');
assert.equal(d.prepare('SELECT COUNT(*) n FROM clients').get().n,2,'crea los dos clientes actuales');
assert.equal(d.prepare('SELECT monthly_price_cents,quarterly_price_cents FROM plans LIMIT 1').get().monthly_price_cents,4000);
assert.equal(d.prepare('SELECT monthly_price_cents,quarterly_price_cents FROM plans LIMIT 1').get().quarterly_price_cents,9000);
// Smoke-check the main read queries used by the Worker against the migrated schema.
assert.doesNotThrow(()=>d.prepare(`SELECT c.*,pl.name plan_name,COUNT(DISTINCT ca.id) device_count,
  COALESCE((SELECT SUM(i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0)) FROM invoices i WHERE i.client_id=c.id AND i.status IN ('open','partial')),0) balance_cents
  FROM clients c LEFT JOIN plans pl ON pl.id=c.plan_id LEFT JOIN cards ca ON ca.client_id=c.id GROUP BY c.id ORDER BY c.name`).all());
assert.doesNotThrow(()=>d.prepare(`SELECT ca.id,ca.code,ca.business,ca.google_url,ca.active,ca.client_id,ca.page_title,ca.page_message,ca.logo_url,c.name client_name,
  (SELECT COUNT(*) FROM scans s WHERE s.card_id=ca.id) scans FROM cards ca LEFT JOIN clients c ON c.id=ca.client_id ORDER BY ca.code`).all());
assert.doesNotThrow(()=>d.prepare(`SELECT i.*,c.name client_name,i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0) balance_cents FROM invoices i JOIN clients c ON c.id=i.client_id ORDER BY i.due_on DESC LIMIT 300`).all());
assert.doesNotThrow(()=>d.prepare(`SELECT COALESCE(SUM(i.amount_cents-COALESCE(a.paid,0)),0) n FROM invoices i LEFT JOIN (SELECT invoice_id,SUM(amount_cents) paid FROM payment_allocations GROUP BY invoice_id) a ON a.invoice_id=i.id WHERE i.status IN ('open','partial')`).get());

const client=d.prepare("SELECT id FROM clients WHERE name='Bombolato'").get().id;
d.prepare("UPDATE clients SET plan_id=(SELECT id FROM plans LIMIT 1) WHERE id=?").run(client);
const invoice=d.prepare("INSERT INTO invoices(client_id,period_start,period_end,due_on,amount_cents,status) VALUES(?,?,?,?,?,'open') RETURNING id").get(client,'2026-11-08','2026-12-08','2026-11-08',4000).id;
const allocationSql=`WITH balances AS (
 SELECT i.id,i.due_on,(i.amount_cents-COALESCE(SUM(pa.amount_cents),0)) AS balance
 FROM invoices i LEFT JOIN payment_allocations pa ON pa.invoice_id=i.id
 WHERE i.client_id=? AND i.status IN ('open','partial') GROUP BY i.id HAVING balance>0 ORDER BY i.due_on,i.id
), ordered AS (
 SELECT id,due_on,balance,COALESCE(SUM(balance) OVER (ORDER BY due_on,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS before_amount FROM balances
), allocations AS (SELECT id,MIN(balance,MAX(0,?-before_amount)) AS allocated FROM ordered)
INSERT INTO payment_allocations(payment_id,invoice_id,amount_cents,created_at)
SELECT (SELECT id FROM payments WHERE idempotency_key=?),id,allocated,? FROM allocations WHERE allocated>0`;
function recordPayment(amount,key){
 d.exec('BEGIN');
 try{
  d.prepare('INSERT INTO payments(client_id,amount_cents,method,paid_on,note,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?)').run(client,amount,'Yape','2026-11-08','test',key,'2026-11-08T12:00:00Z');
  d.prepare(allocationSql).run(client,amount,key,'2026-11-08T12:00:00Z');
  d.prepare(`UPDATE invoices SET status=CASE WHEN amount_cents<=COALESCE((SELECT SUM(amount_cents) FROM payment_allocations WHERE invoice_id=invoices.id),0) THEN 'paid' WHEN COALESCE((SELECT SUM(amount_cents) FROM payment_allocations WHERE invoice_id=invoices.id),0)>0 THEN 'partial' ELSE 'open' END WHERE client_id=?`).run(client);
  d.exec('COMMIT');
 }catch(e){d.exec('ROLLBACK');throw e;}
}
recordPayment(1500,'pay-1');
assert.equal(d.prepare('SELECT status FROM invoices WHERE id=?').get(invoice).status,'partial','un abono deja factura parcial');
recordPayment(2500,'pay-2');
assert.equal(d.prepare('SELECT status FROM invoices WHERE id=?').get(invoice).status,'paid','el saldo completa la factura');
recordPayment(5000,'pay-3');
const credit=d.prepare("SELECT p.amount_cents-COALESCE(SUM(pa.amount_cents),0) credit FROM payments p LEFT JOIN payment_allocations pa ON pa.payment_id=p.id WHERE p.id=(SELECT id FROM payments WHERE idempotency_key='pay-3') GROUP BY p.id").get().credit;
assert.equal(credit,5000,'el excedente queda como crédito no aplicado');
assert.equal(d.prepare('SELECT COUNT(*) n FROM payment_allocations WHERE invoice_id=?').get(invoice).n,2);
console.log('OK: migración, conservación de tarjetas/escaneos, asignación de clientes, planes, pagos parciales, pago completo y crédito no aplicado.');
