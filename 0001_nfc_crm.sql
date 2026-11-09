-- NFC Reviews CRM — migración inicial desde el esquema original cards + scans.
-- HAZ BACKUP. Ejecutar una sola vez en una copia de D1 antes de producción.
-- No borra ni modifica los datos de cards/scans; solo agrega client_id a cards.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  monthly_price_cents INTEGER NOT NULL CHECK (monthly_price_cents >= 0),
  quarterly_price_cents INTEGER NOT NULL CHECK (quarterly_price_cents >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO plans(name, monthly_price_cents, quarterly_price_cents, active)
VALUES ('Estándar', 4000, 9000, 1);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  plan_id INTEGER REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'prospect' CHECK (status IN ('active','prospect','paused','cancelled')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly','quarterly')),
  next_due TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ALTER TABLE no admite IF NOT EXISTS en SQLite. Ejecutar esta migración una sola vez.
ALTER TABLE cards ADD COLUMN client_id INTEGER REFERENCES clients(id);

-- Un cliente inicial por negocio. Las tarjetas "Disponible" permanecen sin asignar.
INSERT INTO clients(name, status, billing_cycle, created_at, updated_at)
SELECT DISTINCT TRIM(c.business), 'active', 'monthly', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM cards c
WHERE c.business IS NOT NULL
  AND TRIM(c.business) <> ''
  AND lower(TRIM(c.business)) <> 'disponible'
  AND NOT EXISTS (
    SELECT 1 FROM clients x WHERE lower(TRIM(x.name)) = lower(TRIM(c.business))
  );

UPDATE cards
SET client_id = (
  SELECT x.id FROM clients x
  WHERE lower(TRIM(x.name)) = lower(TRIM(cards.business))
  ORDER BY x.id LIMIT 1
)
WHERE business IS NOT NULL
  AND lower(TRIM(business)) <> 'disponible'
  AND client_id IS NULL;

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  due_on TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','void')),
  description TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(client_id, period_start, period_end)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL CHECK (method IN ('Yape','Plin','Transferencia','Efectivo','Otro')),
  paid_on TEXT NOT NULL,
  note TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(payment_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL CHECK (method IN ('Yape','Plin','Transferencia','Efectivo','Otro')),
  spent_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  csrf TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  success INTEGER NOT NULL DEFAULT 0 CHECK (success IN (0,1))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL DEFAULT 'admin',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cards_client_id ON cards(client_id);
CREATE INDEX IF NOT EXISTS idx_scans_card_date ON scans(card_id, scanned_at);
CREATE INDEX IF NOT EXISTS idx_clients_due_status ON clients(status, next_due);
CREATE INDEX IF NOT EXISTS idx_invoices_client_due ON invoices(client_id, due_on, status);
CREATE INDEX IF NOT EXISTS idx_payments_client_date ON payments(client_id, paid_on);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(paid_on);
CREATE INDEX IF NOT EXISTS idx_allocations_invoice ON payment_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(spent_on);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_date ON admin_login_attempts(ip_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
