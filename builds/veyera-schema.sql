CREATE TABLE IF NOT EXISTS dealers (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  whatsapp TEXT,
  currency TEXT NOT NULL DEFAULT 'EGP',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  dealer_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cars (
  id TEXT PRIMARY KEY,
  dealer_id TEXT NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL,
  price INTEGER NOT NULL,
  mileage INTEGER NOT NULL DEFAULT 0,
  fuel TEXT,
  gearbox TEXT,
  body TEXT,
  color TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'available',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS car_images (
  id TEXT PRIMARY KEY,
  car_id TEXT NOT NULL,
  key TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cars_dealer ON cars(dealer_id);
CREATE INDEX IF NOT EXISTS idx_cars_id_dealer ON cars(id, dealer_id);
CREATE INDEX IF NOT EXISTS idx_images_car ON car_images(car_id);
CREATE INDEX IF NOT EXISTS idx_sessions_dealer ON sessions(dealer_id);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  dealer_slug TEXT,
  lang TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  body TEXT NOT NULL,
  car_ids TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  dealer_id TEXT NOT NULL,
  conversation_id TEXT,
  phone TEXT NOT NULL,
  car_id TEXT,
  message TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_conv ON chat_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_leads_dealer ON leads(dealer_id);

-- CRM foundation (phase 2 reads these; phase 1 writes them)
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  dealer_id TEXT NOT NULL,
  phone TEXT NOT NULL,
  name TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_dealer_phone ON customers(dealer_id, phone);
-- leads: status is a fixed set, never free text
--   new | contacted | visit_scheduled | sold | lost
ALTER TABLE leads ADD COLUMN customer_id TEXT;
ALTER TABLE leads ADD COLUMN status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE leads ADD COLUMN notes TEXT;
ALTER TABLE leads ADD COLUMN next_follow_up_at TEXT;
