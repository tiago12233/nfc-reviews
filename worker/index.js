/**
 * NFC Reviews — API Worker (Cloudflare Workers + D1)
 * Public NFC route: GET /r/:code. Admin API: /api/* (Netlify proxy recommended).
 * Required bindings/secrets: database-binding (D1), ADMIN_PASSWORD, ADMIN_ORIGIN.
 */
const DB_BINDING = 'database-binding';
const COOKIE = '__Host-nfc_admin';
const SESSION_SECONDS = 12 * 60 * 60;
const METHODS = ['Yape', 'Plin', 'Transferencia', 'Efectivo', 'Otro'];
const STATUSES = ['active', 'prospect', 'paused', 'cancelled'];
const CYCLES = ['monthly', 'quarterly'];
const DEFAULT_TITLE = '¿Nos dejas una reseña?';
const DEFAULT_MESSAGE = '¿Disfrutaste tu experiencia? Déjanos una reseña en Google.';
const db = (env) => env[DB_BINDING];
const now = () => new Date().toISOString();
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDate = (s) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false; const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const datePE = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (date, days) => { const d = new Date(`${date}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const cents = (v) => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) throw new Error('Importe inválido. Usa máximo dos decimales.');
  const n = Math.round(Number(s) * 100);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 10000000) throw new Error('El importe debe ser mayor que cero y no superar S/ 100,000.');
  return n;
};
const soles = (n) => `S/ ${(Number(n || 0) / 100).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'X-Robots-Tag': 'noindex, nofollow',
  ...extra
} });
const html = (body, status = 200) => new Response(body, { status, headers: {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains'
} });
const cookie = (value, age = SESSION_SECONDS) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
const randomToken = () => { const a = new Uint8Array(32); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
async function hash(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
function getCookie(req) { const raw = req.headers.get('Cookie') || ''; for (const p of raw.split(';')) { const i = p.indexOf('='); if (i > -1 && p.slice(0, i).trim() === COOKIE) return p.slice(i + 1).trim(); } return ''; }
function originAllowed(req, env) { const origin = req.headers.get('Origin'); return Boolean(env.ADMIN_ORIGIN && origin && origin === String(env.ADMIN_ORIGIN).replace(/\/$/, '')); }
async function bodyJson(req) {
  const length = Number(req.headers.get('Content-Length') || 0);
  if (length > 30000) throw new Error('Solicitud demasiado grande.');
  const type = req.headers.get('Content-Type') || '';
  if (!type.toLowerCase().includes('application/json')) throw new Error('Se esperaba Content-Type application/json.');
  return await req.json();
}
async function session(req, env) {
  const raw = getCookie(req); if (!raw) return null;
  const tokenHash = await hash(raw);
  const s = await db(env).prepare('SELECT token_hash,csrf,expires_at FROM admin_sessions WHERE token_hash=?').bind(tokenHash).first();
  if (!s || s.expires_at <= now()) {
    if (s) await db(env).prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(tokenHash).run();
    return null;
  }
  return { tokenHash, csrf: s.csrf };
}
async function requireSession(req, env) {
  const s = await session(req, env);
  if (!s) return { error: json({ error: 'No autenticado.' }, 401) };
  if (!['GET', 'HEAD'].includes(req.method)) {
    if (!originAllowed(req, env)) return { error: json({ error: 'Origen no permitido.' }, 403) };
    if (req.headers.get('X-CSRF-Token') !== s.csrf) return { error: json({ error: 'Token CSRF inválido o sesión expirada.' }, 403) };
  }
  return { session: s };
}
async function audit(env, action, type, id, details = {}) {
  await db(env).prepare('INSERT INTO audit_log(actor,action,entity_type,entity_id,details,created_at) VALUES(?,?,?,?,?,?)')
    .bind('admin', action, type, String(id ?? ''), JSON.stringify(details), now()).run();
}
function addMonths(date, count) {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + count, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
async function login(req, env) {
  if (!originAllowed(req, env)) return json({ error: 'Origen no permitido. Configura ADMIN_ORIGIN.' }, 403);
  const secret = env.ADMIN_PASSWORD;
  if (!secret || String(secret).length < 16) return json({ error: 'Falta ADMIN_PASSWORD o tiene menos de 16 caracteres.' }, 500);
  let b; try { b = await bodyJson(req); } catch (e) { return json({ error: e.message }, 400); }
  const submitted = String(b.password || '');
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await hash(`${secret}:${ip}`);
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const attempts = await db(env).prepare('SELECT COUNT(*) n FROM admin_login_attempts WHERE ip_hash=? AND attempted_at>? AND success=0').bind(ipHash, since).first();
  if (Number(attempts?.n || 0) >= 8) return json({ error: 'Demasiados intentos. Espera 15 minutos.' }, 429);
  const expected = await hash(String(secret)), actual = await hash(submitted);
  let diff = expected.length ^ actual.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (actual.charCodeAt(i) || 0);
  const ok = submitted.length > 0 && diff === 0;
  await db(env).prepare('INSERT INTO admin_login_attempts(ip_hash,attempted_at,success) VALUES(?,?,?)').bind(ipHash, now(), ok ? 1 : 0).run();
  await db(env).prepare('DELETE FROM admin_login_attempts WHERE attempted_at<?').bind(new Date(Date.now() - 86400000).toISOString()).run();
  if (!ok) return json({ error: 'Credenciales incorrectas.' }, 401);
  const raw = randomToken(), csrf = randomToken(), expires = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();
  await db(env).prepare('DELETE FROM admin_sessions WHERE expires_at<=?').bind(now()).run();
  await db(env).prepare('INSERT INTO admin_sessions(token_hash,csrf,expires_at,created_at) VALUES(?,?,?,?)').bind(await hash(raw), csrf, expires, now()).run();
  return json({ authenticated: true, csrf, expires_at: expires }, 200, { 'Set-Cookie': cookie(raw) });
}
async function api(req, env, url) {
  const p = url.pathname;
  if (p === '/api/auth/login' && req.method === 'POST') return login(req, env);
  if (p === '/api/auth/session' && req.method === 'GET') {
    const s = await session(req, env);
    return json(s ? { authenticated: true, csrf: s.csrf } : { authenticated: false });
  }
  if (p === '/api/auth/logout' && req.method === 'POST') {
    const auth = await requireSession(req, env); if (auth.error) return auth.error;
    await db(env).prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(auth.session.tokenHash).run();
    return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
  }
  const auth = await requireSession(req, env); if (auth.error) return auth.error;
  const d = db(env);

  if (p === '/api/dashboard' && req.method === 'GET') {
    const today = datePE(), month = today.slice(0, 7), year = today.slice(0, 4);
    const [clients, devices, incomeToday, expensesToday, income, expenses, incomeYear, expensesYear, overdue, dueSoon, scans, receivables, unallocated] = await Promise.all([
      d.prepare("SELECT COUNT(*) n FROM clients WHERE status='active'").first(),
      d.prepare('SELECT COUNT(*) n FROM cards WHERE active=1').first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM payments WHERE paid_on=?').bind(today).first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM expenses WHERE spent_on=?').bind(today).first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM payments WHERE substr(paid_on,1,7)=?').bind(month).first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM expenses WHERE substr(spent_on,1,7)=?').bind(month).first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM payments WHERE substr(paid_on,1,4)=?').bind(year).first(),
      d.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM expenses WHERE substr(spent_on,1,4)=?').bind(year).first(),
      d.prepare("SELECT COUNT(*) n FROM invoices WHERE status IN ('open','partial') AND due_on<?").bind(today).first(),
      d.prepare("SELECT COUNT(*) n FROM invoices WHERE status IN ('open','partial') AND due_on>=? AND due_on<=?").bind(today, addDays(today, 7)).first(),
      d.prepare("SELECT COUNT(*) n FROM scans WHERE substr(replace(scanned_at,'T',' '),1,7)=?").bind(month).first(),
      d.prepare("SELECT COALESCE(SUM(i.amount_cents-COALESCE(a.paid,0)),0) n FROM invoices i LEFT JOIN (SELECT invoice_id,SUM(amount_cents) paid FROM payment_allocations GROUP BY invoice_id) a ON a.invoice_id=i.id WHERE i.status IN ('open','partial')").first(),
      d.prepare('SELECT COALESCE(SUM(p.amount_cents-COALESCE(a.allocated,0)),0) n FROM payments p LEFT JOIN (SELECT payment_id,SUM(amount_cents) allocated FROM payment_allocations GROUP BY payment_id) a ON a.payment_id=p.id').first()
    ]);
    const [recent, dueList] = await Promise.all([
      d.prepare('SELECT p.id,p.amount_cents,p.method,p.paid_on,c.name client_name FROM payments p JOIN clients c ON c.id=p.client_id ORDER BY p.paid_on DESC,p.id DESC LIMIT 8').all(),
      d.prepare("SELECT i.id,i.due_on,i.amount_cents,i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0) balance_cents,i.status,c.name client_name FROM invoices i JOIN clients c ON c.id=i.client_id WHERE i.status IN ('open','partial') ORDER BY i.due_on LIMIT 8").all()
    ]);
    return json({ today, month, year, clients: Number(clients.n), devices: Number(devices.n), income_today_cents:Number(incomeToday.n), expenses_today_cents:Number(expensesToday.n), income_cents: Number(income.n), expenses_cents: Number(expenses.n), net_cents: Number(income.n)-Number(expenses.n), income_year_cents:Number(incomeYear.n), expenses_year_cents:Number(expensesYear.n), net_year_cents:Number(incomeYear.n)-Number(expensesYear.n), overdue: Number(overdue.n), due_soon: Number(dueSoon.n), scans: Number(scans.n), receivables_cents: Number(receivables.n), unallocated_cents: Number(unallocated.n), recent_payments: recent.results, due_invoices: dueList.results });
  }

  if (p === '/api/plans' && req.method === 'GET') {
    const rows = await d.prepare('SELECT id,name,monthly_price_cents,quarterly_price_cents FROM plans WHERE active=1 ORDER BY id').all();
    return json(rows.results);
  }
  if (p === '/api/clients' && req.method === 'GET') {
    const rows = await d.prepare(`SELECT c.*,pl.name plan_name,COUNT(DISTINCT ca.id) device_count,
      COALESCE((SELECT SUM(i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0)) FROM invoices i WHERE i.client_id=c.id AND i.status IN ('open','partial')),0) balance_cents
      FROM clients c LEFT JOIN plans pl ON pl.id=c.plan_id LEFT JOIN cards ca ON ca.client_id=c.id GROUP BY c.id ORDER BY c.name`).all();
    return json(rows.results);
  }
  if (p === '/api/clients' && req.method === 'POST') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({ error: e.message }, 400); }
    const name = text(b.name, 120); if (!name) return json({ error: 'El nombre del negocio es obligatorio.' }, 400);
    const status = STATUSES.includes(b.status) ? b.status : 'prospect';
    const cycle = CYCLES.includes(b.billing_cycle) ? b.billing_cycle : 'monthly';
    const planId = b.plan_id ? Number(b.plan_id) : null;
    if (planId !== null && (!Number.isInteger(planId) || planId < 1)) return json({ error: 'Plan no válido.' }, 400);
    if (planId && !(await d.prepare('SELECT id FROM plans WHERE id=? AND active=1').bind(planId).first())) return json({ error: 'Plan no válido.' }, 400);
    const due = b.next_due ? String(b.next_due) : null; if (due && !isDate(due)) return json({ error: 'Fecha de vencimiento inválida.' }, 400);
    const r = await d.prepare(`INSERT INTO clients(name,contact_name,phone,email,plan_id,status,billing_cycle,next_due,notes,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(name,text(b.contact_name,120),text(b.phone,40),text(b.email,160),planId,status,cycle,due,text(b.notes,1000),now(),now()).first();
    await audit(env, 'create', 'client', r.id, { name });
    return json({ id: r.id }, 201);
  }
  const clientMatch = p.match(/^\/api\/clients\/(\d+)$/);
  if (clientMatch && req.method === 'GET') {
    const id = Number(clientMatch[1]);
    const client = await d.prepare('SELECT c.*,pl.name plan_name FROM clients c LEFT JOIN plans pl ON pl.id=c.plan_id WHERE c.id=?').bind(id).first();
    if (!client) return json({ error: 'Cliente no encontrado.' }, 404);
    const [devices, invoices, payments] = await Promise.all([
      d.prepare('SELECT code,business,google_url,active,(SELECT COUNT(*) FROM scans s WHERE s.card_id=cards.id) scans FROM cards WHERE client_id=? ORDER BY code').bind(id).all(),
      d.prepare(`SELECT i.*,i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0) balance_cents FROM invoices i WHERE client_id=? ORDER BY due_on DESC LIMIT 100`).bind(id).all(),
      d.prepare('SELECT id,amount_cents,method,paid_on,note FROM payments WHERE client_id=? ORDER BY paid_on DESC,id DESC LIMIT 100').bind(id).all()
    ]);
    return json({ client, devices: devices.results, invoices: invoices.results, payments: payments.results });
  }
  if (clientMatch && req.method === 'PATCH') {
    const id = Number(clientMatch[1]); let b; try { b = await bodyJson(req); } catch (e) { return json({ error: e.message }, 400); }
    const name = text(b.name,120); if (!name) return json({ error: 'Nombre obligatorio.' },400);
    const status = STATUSES.includes(b.status) ? b.status : 'prospect';
    const cycle = CYCLES.includes(b.billing_cycle) ? b.billing_cycle : 'monthly';
    const planId = b.plan_id ? Number(b.plan_id) : null;
    if (planId !== null && (!Number.isInteger(planId) || planId < 1)) return json({ error: 'Plan no válido.' }, 400);
    if (planId && !(await d.prepare('SELECT id FROM plans WHERE id=? AND active=1').bind(planId).first())) return json({ error: 'Plan no válido.' },400);
    const due = b.next_due ? String(b.next_due) : null; if (due && !isDate(due)) return json({ error: 'Fecha inválida.' },400);
    const result = await d.prepare(`UPDATE clients SET name=?,contact_name=?,phone=?,email=?,plan_id=?,status=?,billing_cycle=?,next_due=?,notes=?,updated_at=? WHERE id=?`)
      .bind(name,text(b.contact_name,120),text(b.phone,40),text(b.email,160),planId,status,cycle,due,text(b.notes,1000),now(),id).run();
    if (!result.meta?.changes) return json({ error: 'Cliente no encontrado.' },404);
    await audit(env,'update','client',id,{ name,status,cycle });
    return json({ ok:true });
  }

  if (p === '/api/devices' && req.method === 'GET') {
    const rows = await d.prepare(`SELECT ca.id,ca.code,ca.business,ca.google_url,ca.active,ca.client_id,ca.page_title,ca.page_message,ca.logo_url,c.name client_name,
      (SELECT COUNT(*) FROM scans s WHERE s.card_id=ca.id) scans FROM cards ca LEFT JOIN clients c ON c.id=ca.client_id ORDER BY ca.code`).all();
    return json(rows.results);
  }
  if (p === '/api/devices' && req.method === 'POST') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({ error:e.message },400); }
    const code = text(b.code,40), google = text(b.google_url,1000), clientId = b.client_id ? Number(b.client_id) : null;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(code)) return json({error:'Código NFC inválido.'},400);
    let u; try { u = new URL(google); } catch { return json({error:'URL de Google inválida.'},400); }
    if (u.protocol !== 'https:') return json({error:'La URL debe usar HTTPS.'},400);
    if (clientId !== null && (!Number.isInteger(clientId) || clientId < 1)) return json({error:'Cliente no válido.'},400);
    const client = clientId ? await d.prepare('SELECT id,name FROM clients WHERE id=?').bind(clientId).first() : null; if (clientId && !client) return json({error:'Cliente no válido.'},400);
    try { await d.prepare('INSERT INTO cards(code,business,google_url,active,page_title,page_message,client_id) VALUES(?,?,?,?,?,?,?)').bind(code,client?.name || 'Disponible',u.toString(),clientId ? 1 : 0,DEFAULT_TITLE,DEFAULT_MESSAGE,clientId).run(); }
    catch { return json({error:'No se pudo crear. Comprueba que el código no esté registrado.'},409); }
    await audit(env,'create','device',code,{client_id:clientId}); return json({ok:true},201);
  }
  const deviceMatch = p.match(/^\/api\/devices\/([A-Za-z0-9_-]{1,40})$/);
  if (deviceMatch && req.method === 'PATCH') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({error:e.message},400); }
    const code = deviceMatch[1], business = text(b.business,120), google = text(b.google_url,1000), clientId = b.client_id ? Number(b.client_id) : null;
    if (clientId !== null && (!Number.isInteger(clientId) || clientId < 1)) return json({error:'Cliente no válido.'},400);
    let u; try { u = new URL(google); } catch { return json({error:'URL inválida.'},400); }
    if (!business || u.protocol !== 'https:') return json({error:'Nombre y URL HTTPS son obligatorios.'},400);
    if (clientId && !(await d.prepare('SELECT id FROM clients WHERE id=?').bind(clientId).first())) return json({error:'Cliente no encontrado.'},404);
    const logo = b.logo_url ? text(b.logo_url,1000) : null;
    if (logo) { try { if (new URL(logo).protocol !== 'https:') throw new Error(); } catch { return json({error:'El logo debe tener una URL HTTPS válida.'},400); } }
    const r = await d.prepare(`UPDATE cards SET client_id=?,business=?,google_url=?,page_title=?,page_message=?,logo_url=?,active=? WHERE code=?`)
      .bind(clientId,business,u.toString(),text(b.page_title || DEFAULT_TITLE,120),text(b.page_message || DEFAULT_MESSAGE,500),logo,(b.active === true || b.active === 1) ? 1 : 0,code).run();
    if (!r.meta?.changes) return json({error:'Dispositivo no encontrado.'},404);
    await audit(env,'update','device',code,{client_id:clientId,active:Boolean(b.active)}); return json({ok:true});
  }

  if (p === '/api/finance' && req.method === 'GET') {
    const [payments, expenses, invoices] = await Promise.all([
      d.prepare('SELECT p.*,c.name client_name FROM payments p JOIN clients c ON c.id=p.client_id ORDER BY p.paid_on DESC,p.id DESC LIMIT 300').all(),
      d.prepare('SELECT * FROM expenses ORDER BY spent_on DESC,id DESC LIMIT 300').all(),
      d.prepare(`SELECT i.*,c.name client_name,i.amount_cents-COALESCE((SELECT SUM(pa.amount_cents) FROM payment_allocations pa WHERE pa.invoice_id=i.id),0) balance_cents FROM invoices i JOIN clients c ON c.id=i.client_id ORDER BY i.due_on DESC LIMIT 300`).all()
    ]);
    return json({payments:payments.results,expenses:expenses.results,invoices:invoices.results});
  }
  if (p === '/api/invoices' && req.method === 'POST') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({error:e.message},400); }
    const clientId = Number(b.client_id), start = String(b.period_start || ''), due = String(b.due_on || start);
    const cycle = b.billing_cycle === 'quarterly' ? 'quarterly' : 'monthly';
    if (!Number.isInteger(clientId) || clientId < 1 || !isDate(start) || !isDate(due) || due < start) return json({error:'Cliente y fechas válidas son obligatorios.'},400);
    const client = await d.prepare('SELECT c.id,c.plan_id,p.monthly_price_cents,p.quarterly_price_cents FROM clients c LEFT JOIN plans p ON p.id=c.plan_id WHERE c.id=?').bind(clientId).first();
    if (!client || !client.plan_id) return json({error:'El cliente debe tener un plan asignado.'},400);
    let amount; try { amount = b.amount ? cents(b.amount) : Number(cycle === 'quarterly' ? client.quarterly_price_cents : client.monthly_price_cents); } catch (e) { return json({error:e.message},400); }
    if (!amount) return json({error:'No se pudo determinar el importe del plan.'},400);
    const end = addMonths(start, cycle === 'quarterly' ? 3 : 1);
    let created;
    try {
      created = await d.prepare('INSERT INTO invoices(client_id,period_start,period_end,due_on,amount_cents,status,description) VALUES(?,?,?,?,?,?,?) RETURNING id')
        .bind(clientId,start,end,due,amount,'open',`Servicio ${cycle === 'quarterly' ? 'trimestral' : 'mensual'}`).first();
    } catch { return json({error:'Ya existe una factura para ese cliente y periodo, o los datos no son válidos.'},409); }
    await d.prepare("UPDATE clients SET next_due=(SELECT MIN(due_on) FROM invoices WHERE client_id=? AND status IN ('open','partial')),updated_at=? WHERE id=?").bind(clientId,now(),clientId).run();
    await audit(env,'create','invoice',created.id,{client_id:clientId,amount_cents:amount});
    return json({id:created.id,amount_cents:amount,period_end:end},201);
  }
  if (p === '/api/payments' && req.method === 'POST') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({error:e.message},400); }
    const clientId = Number(b.client_id), method = String(b.method || ''), paidOn = String(b.paid_on || datePE());
    let amount; try { amount = cents(b.amount); } catch (e) { return json({error:e.message},400); }
    if (!Number.isInteger(clientId) || clientId < 1 || !METHODS.includes(method) || !isDate(paidOn)) return json({error:'Revisa cliente, método y fecha.'},400);
    if (!(await d.prepare('SELECT id FROM clients WHERE id=?').bind(clientId).first())) return json({error:'Cliente no encontrado.'},404);
    const key = text(b.idempotency_key || crypto.randomUUID(),80);
    const existing = await d.prepare('SELECT id,amount_cents FROM payments WHERE idempotency_key=?').bind(key).first();
    if (existing) return json({ok:true,duplicate:true,payment_id:existing.id,amount_cents:existing.amount_cents});
    const note = text(b.note,300);
    // D1 batch ejecuta estas sentencias en una transacción. El importe se distribuye FIFO
    // entre facturas pendientes del cliente; el excedente queda como crédito no aplicado.
    const stmts = [
      d.prepare('INSERT INTO payments(client_id,amount_cents,method,paid_on,note,idempotency_key,created_at) VALUES(?,?,?,?,?,?,?)').bind(clientId,amount,method,paidOn,note,key,now()),
      d.prepare(`WITH balances AS (
        SELECT i.id,i.due_on,(i.amount_cents-COALESCE(SUM(pa.amount_cents),0)) AS balance
        FROM invoices i LEFT JOIN payment_allocations pa ON pa.invoice_id=i.id
        WHERE i.client_id=? AND i.status IN ('open','partial')
        GROUP BY i.id HAVING balance>0 ORDER BY i.due_on,i.id
      ), ordered AS (
        SELECT id,due_on,balance,COALESCE(SUM(balance) OVER (ORDER BY due_on,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) AS before_amount
        FROM balances
      ), allocations AS (
        SELECT id,MIN(balance,MAX(0,?-before_amount)) AS allocated FROM ordered
      )
      INSERT INTO payment_allocations(payment_id,invoice_id,amount_cents,created_at)
      SELECT (SELECT id FROM payments WHERE idempotency_key=?),id,allocated,? FROM allocations WHERE allocated>0`).bind(clientId,amount,key,now()),
      d.prepare(`UPDATE invoices SET status=CASE
        WHEN amount_cents <= COALESCE((SELECT SUM(amount_cents) FROM payment_allocations WHERE invoice_id=invoices.id),0) THEN 'paid'
        WHEN COALESCE((SELECT SUM(amount_cents) FROM payment_allocations WHERE invoice_id=invoices.id),0)>0 THEN 'partial'
        ELSE 'open' END WHERE client_id=?`).bind(clientId),
      d.prepare("UPDATE clients SET next_due=(SELECT MIN(due_on) FROM invoices WHERE client_id=? AND status IN ('open','partial')),updated_at=? WHERE id=?").bind(clientId,now(),clientId)
    ];
    try { await d.batch(stmts); }
    catch (e) { if (String(e.message).includes('UNIQUE')) { const dup = await d.prepare('SELECT id,amount_cents FROM payments WHERE idempotency_key=?').bind(key).first(); if (dup) return json({ok:true,duplicate:true,payment_id:dup.id,amount_cents:dup.amount_cents}); } throw e; }
    const saved = await d.prepare('SELECT id FROM payments WHERE idempotency_key=?').bind(key).first();
    await audit(env,'create','payment',saved?.id,{client_id:clientId,amount_cents:amount});
    const credit = await d.prepare('SELECT p.amount_cents-COALESCE(SUM(pa.amount_cents),0) credit FROM payments p LEFT JOIN payment_allocations pa ON pa.payment_id=p.id WHERE p.id=? GROUP BY p.id').bind(saved.id).first();
    return json({ok:true,payment_id:saved.id,amount_cents:amount,unallocated_credit_cents:Number(credit?.credit||0)},201);
  }
  if (p === '/api/expenses' && req.method === 'POST') {
    let b; try { b = await bodyJson(req); } catch (e) { return json({error:e.message},400); }
    const description = text(b.description,140), method = String(b.method||''), spentOn = String(b.spent_on||datePE());
    let amount; try { amount = cents(b.amount); } catch (e) { return json({error:e.message},400); }
    if (!description || !METHODS.includes(method) || !isDate(spentOn)) return json({error:'Revisa concepto, método y fecha.'},400);
    const r = await d.prepare('INSERT INTO expenses(description,amount_cents,method,spent_on,note,created_at) VALUES(?,?,?,?,?,?) RETURNING id')
      .bind(description,amount,method,spentOn,text(b.note,300),now()).first();
    await audit(env,'create','expense',r.id,{amount_cents:amount}); return json({id:r.id},201);
  }
  if (p === '/api/audit' && req.method === 'GET') {
    const rows = await d.prepare('SELECT action,entity_type,entity_id,details,created_at FROM audit_log ORDER BY id DESC LIMIT 100').all(); return json(rows.results);
  }
  return json({error:'Ruta API no encontrada.'},404);
}

function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
async function publicNfc(req, env, code) {
  if (req.method !== 'GET') return new Response('Método no permitido.', {status:405,headers:{Allow:'GET'}});
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(code)) return new Response('Código NFC inválido.',{status:400});
  const card = await db(env).prepare('SELECT id,code,business,google_url,active,logo_url,page_title,page_message FROM cards WHERE code=?').bind(code).first();
  if (!card) return new Response('NFC no registrado.',{status:404});
  if (Number(card.active)!==1) return new Response('Este servicio está temporalmente inactivo.',{status:403});
  await db(env).prepare('INSERT INTO scans(card_id,scanned_at) VALUES(?,?)').bind(card.id,now()).run();
  let target; try { target = new URL(card.google_url); } catch { return new Response('El enlace de reseñas no está configurado.',{status:503}); }
  if (target.protocol !== 'https:') return new Response('El enlace de reseñas no es válido.',{status:503});
  const business = escapeHtml(card.business || 'Tu negocio');
  const title = escapeHtml(card.page_title || DEFAULT_TITLE);
  const message = escapeHtml(card.page_message || DEFAULT_MESSAGE);
  const logo = card.logo_url && /^https:\/\//i.test(card.logo_url) ? `<img class="logo" src="${escapeHtml(card.logo_url)}" alt="Logo de ${business}">` : '';
  return html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} · ${business}</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f7f8;color:#18212b;font-family:Arial,sans-serif;padding:22px}.box{width:min(100%,440px);background:white;border-radius:22px;padding:34px 25px;text-align:center;box-shadow:0 12px 40px #15202b12}.logo{width:76px;height:76px;object-fit:contain;margin-bottom:18px}.stars{color:#f5a623;font-size:30px;letter-spacing:4px;margin:18px 0}.cta{display:block;background:#1769e0;color:white;text-decoration:none;font-weight:700;padding:16px;border-radius:12px;margin-top:24px}.business{color:#687481;margin-top:22px;font-size:14px}</style></head><body><main class="box">${logo}<h1>${title}</h1><p>${message}</p><div class="stars" aria-label="Cinco estrellas">★★★★★</div><a class="cta" href="${escapeHtml(target.toString())}" target="_blank" rel="noopener noreferrer">Escribir reseña en Google</a><div class="business">${business}</div></main></body></html>`);
}
export default {
  async fetch(request, env) {
    try {
      if (!db(env)) return json({error:`Falta configurar el binding D1 '${DB_BINDING}'.`},500);
      const url = new URL(request.url);
      if (url.pathname === '/health' && request.method === 'GET') return json({ok:true,service:'nfc-reviews-api'});
      if (url.pathname === '/' && request.method === 'GET') return new Response('NFC Reviews API', {status:200,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
      if (url.pathname.startsWith('/r/')) return publicNfc(request,env,decodeURIComponent(url.pathname.slice(3)));
      if (url.pathname.startsWith('/api/')) {
        if (!['GET','POST','PATCH'].includes(request.method)) return json({error:'Método no permitido.'},405,{Allow:'GET, POST, PATCH'});
        return api(request,env,url);
      }
      return new Response('No encontrado.', {status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
    } catch (e) {
      console.error('NFC Reviews:',e);
      return json({error:'Error interno. Revisa los logs privados del Worker.'},500);
    }
  }
};
