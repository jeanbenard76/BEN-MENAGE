import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { addDays, getTodayDateStr } from './utils/dates.js';
import { decryptSecret, encryptSecret } from './utils/crypto.js';
import { seedRecipesIfEmpty, seedThermomixRecipesIfEmpty } from './seedRecipes.js';
import { seedHomeBookIfEmpty } from './seedHomeBook.js';

const defaultDbPath = path.resolve(process.cwd(), '../data/benmenage.db');
export const dbPath = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : defaultDbPath;

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

const ENCRYPTED_SETTING_KEYS = new Set([
  'smtp_pass',
  'cookidoo_password',
  'cookidoo_auth_tokens',
  'energy_api_token',
]);

let cachedEncryptionKey: string | null = null;
function getEncryptionSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  if (cachedEncryptionKey) return cachedEncryptionKey;
  const row = db.prepare("SELECT value FROM app_settings WHERE key = '_jwt_secret'").get() as
    | { value: string }
    | undefined;
  if (row && row.value.length >= 32) {
    cachedEncryptionKey = row.value;
    return row.value;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  db.prepare(
    "INSERT INTO app_settings (key, value) VALUES ('_jwt_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(generated);
  cachedEncryptionKey = generated;
  return generated;
}

export function closeDatabase(): void {
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore
  }
  try {
    db.close();
  } catch {
    // ignore
  }
}

export interface RoomRow {
  id: string;
  name: string;
  icon: string;
  sort_order: number;
  polygon: string | null;
  label_x: number | null;
  label_y: number | null;
  show_on_plan: number;
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      avatar_color TEXT NOT NULL DEFAULT '#3D7A5E',
      receive_emails INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      polygon TEXT,
      label_x REAL,
      label_y REAL,
      show_on_plan INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'menage',
      interval_days INTEGER NOT NULL DEFAULT 7,
      last_done_at TEXT,
      last_done_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      next_due_at TEXT NOT NULL,
      assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
      estimated_minutes INTEGER NOT NULL DEFAULT 10,
      priority TEXT NOT NULL DEFAULT 'normal',
      email_reminder_enabled INTEGER NOT NULL DEFAULT 1,
      reminder_grace_days INTEGER,
      last_reminded_at TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stock_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Entretien & Ménage',
      room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'ok',
      default_quantity TEXT NOT NULL DEFAULT '1',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shopping_lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'shopping-cart',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shopping_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      quantity TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Épicerie salée',
      note TEXT NOT NULL DEFAULT '',
      checked INTEGER NOT NULL DEFAULT 0,
      checked_at TEXT,
      stock_item_id INTEGER REFERENCES stock_items(id) ON DELETE SET NULL,
      added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sent_at TEXT NOT NULL,
      recipients TEXT NOT NULL,
      subject TEXT NOT NULL,
      task_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error TEXT
    );

    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Plat',
      emoji TEXT NOT NULL DEFAULT '🍽️',
      base_servings INTEGER NOT NULL DEFAULT 2,
      prep_minutes INTEGER NOT NULL DEFAULT 15,
      cook_minutes INTEGER NOT NULL DEFAULT 20,
      steps TEXT NOT NULL DEFAULT '',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      in_menu INTEGER NOT NULL DEFAULT 0,
      menu_servings INTEGER NOT NULL DEFAULT 2,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      amount REAL,
      unit TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Épicerie salée',
      optional INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menu_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      servings INTEGER NOT NULL DEFAULT 2,
      day_label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS home_deadlines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'logement',
      due_date TEXT NOT NULL,
      recurrence_months INTEGER NOT NULL DEFAULT 0,
      remind_days_before INTEGER NOT NULL DEFAULT 30,
      email_reminder_enabled INTEGER NOT NULL DEFAULT 1,
      last_reminded_at TEXT,
      provider TEXT NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      amount TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS home_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'infos',
      value TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      fields TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS checklists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      emoji TEXT NOT NULL DEFAULT '🧳',
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      checklist_id INTEGER NOT NULL REFERENCES checklists(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'Général',
      checked INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS energy_readings (
      ts TEXT PRIMARY KEY,
      date TEXT NOT NULL,
      hour INTEGER NOT NULL,
      minute INTEGER NOT NULL,
      dow INTEGER NOT NULL,
      kwh REAL NOT NULL,
      power_w REAL NOT NULL,
      step_minutes INTEGER NOT NULL DEFAULT 30,
      source TEXT NOT NULL DEFAULT 'csv'
    );

    CREATE TABLE IF NOT EXISTS energy_daily (
      date TEXT PRIMARY KEY,
      kwh REAL NOT NULL,
      max_power_va REAL,
      source TEXT NOT NULL DEFAULT 'csv'
    );

    CREATE TABLE IF NOT EXISTS energy_tariffs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE,
      name TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'EDF',
      type TEXT NOT NULL,
      power_kva INTEGER NOT NULL DEFAULT 6,
      subscription_monthly REAL NOT NULL,
      price_base REAL,
      price_hp REAL,
      price_hc REAL,
      price_tempo_blue_hc REAL,
      price_tempo_blue_hp REAL,
      price_tempo_white_hc REAL,
      price_tempo_white_hp REAL,
      price_tempo_red_hc REAL,
      price_tempo_red_hp REAL,
      price_weekend REAL,
      hc_ranges TEXT NOT NULL DEFAULT '22:00-06:00',
      is_current INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS energy_tempo_days (
      date TEXT PRIMARY KEY,
      color TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS furnishing_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'canape',
      room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL,
      url TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      store TEXT NOT NULL DEFAULT '',
      price REAL,
      length_cm REAL,
      depth_cm REAL,
      height_cm REAL,
      is_corner INTEGER NOT NULL DEFAULT 0,
      corner_side TEXT NOT NULL DEFAULT '',
      color_material TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'idea',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_room ON tasks(room_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(next_due_at);
    CREATE INDEX IF NOT EXISTS idx_tasks_active_due ON tasks(active, next_due_at);
    CREATE INDEX IF NOT EXISTS idx_task_logs_task ON task_logs(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_logs_completed_at ON task_logs(completed_at);
    CREATE INDEX IF NOT EXISTS idx_task_logs_user_completed ON task_logs(user_id, completed_at);
    CREATE INDEX IF NOT EXISTS idx_shopping_items_list ON shopping_items(list_id);
    CREATE INDEX IF NOT EXISTS idx_shopping_items_stock_checked ON shopping_items(stock_item_id, checked);
    CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe ON recipe_ingredients(recipe_id);
    CREATE INDEX IF NOT EXISTS idx_menu_entries_recipe ON menu_entries(recipe_id);
    CREATE INDEX IF NOT EXISTS idx_home_deadlines_due ON home_deadlines(due_date);
    CREATE INDEX IF NOT EXISTS idx_checklist_items_cl ON checklist_items(checklist_id);
    CREATE INDEX IF NOT EXISTS idx_email_logs_sent_at ON email_logs(sent_at);
    CREATE INDEX IF NOT EXISTS idx_energy_readings_date ON energy_readings(date);
    CREATE INDEX IF NOT EXISTS idx_energy_readings_date_hour ON energy_readings(date, hour);
    CREATE INDEX IF NOT EXISTS idx_furnishing_category ON furnishing_items(category);
    CREATE INDEX IF NOT EXISTS idx_furnishing_status ON furnishing_items(status);
  `);

  migrateRecipesColumns();
  migrateStocksColumns();
  migrateMenuEntries();
  migrateHomeNotesColumns();
  seedInitialData();
  seedRecipesIfEmpty(db);
  seedThermomixRecipesIfEmpty(db);
  seedHomeBookIfEmpty(db);
  seedEnergyTariffsIfEmpty();
  applyOneTimeEnergyReset();
}

function applyOneTimeEnergyReset(): void {
  if (getSetting('energy_reset_v2_done', '') === '1') return;
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM energy_readings').run();
    db.prepare('DELETE FROM energy_daily').run();
    db.prepare(
      "DELETE FROM app_settings WHERE key IN ('energy_last_sync_at','energy_last_sync_status','energy_last_sync_summary','energy_last_auto_sync_date','energy_last_auto_sync_attempt_ms')"
    ).run();
    setSetting('energy_reset_v2_done', '1');
  });
  tx();
}

function seedEnergyTariffsIfEmpty(): void {
  const hasCurrent =
    (db.prepare('SELECT COUNT(*) as c FROM energy_tariffs WHERE is_current = 1').get() as { c: number })
      .c > 0;

  const upsert = db.prepare(`
    INSERT INTO energy_tariffs (
      code, name, provider, type, power_kva, subscription_monthly,
      price_base, price_hp, price_hc,
      price_tempo_blue_hc, price_tempo_blue_hp,
      price_tempo_white_hc, price_tempo_white_hp,
      price_tempo_red_hc, price_tempo_red_hp,
      price_weekend, hc_ranges, is_current, enabled, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(code) DO UPDATE SET
      name = excluded.name,
      provider = excluded.provider,
      type = excluded.type,
      power_kva = excluded.power_kva,
      subscription_monthly = excluded.subscription_monthly,
      price_base = excluded.price_base,
      price_hp = excluded.price_hp,
      price_hc = excluded.price_hc,
      price_tempo_blue_hc = excluded.price_tempo_blue_hc,
      price_tempo_blue_hp = excluded.price_tempo_blue_hp,
      price_tempo_white_hc = excluded.price_tempo_white_hc,
      price_tempo_white_hp = excluded.price_tempo_white_hp,
      price_tempo_red_hc = excluded.price_tempo_red_hc,
      price_tempo_red_hp = excluded.price_tempo_red_hp,
      price_weekend = excluded.price_weekend,
      hc_ranges = excluded.hc_ranges,
      notes = excluded.notes
  `);

  // Grilles officielles TTC EDF fin 2026 (août / sept / oct 2026 — repère 6 kVA)
  const tx = db.transaction(() => {
    upsert.run(
      'edf_base',
      'EDF Tarif Bleu — Base',
      'EDF (TRV)',
      'base',
      6,
      15.86,
      0.2001,
      null, null,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      hasCurrent ? 0 : 1,
      'Tarif réglementé unique 24h/24 (grille août 2026).'
    );
    upsert.run(
      'edf_hphc',
      'EDF Tarif Bleu — HP / HC',
      'EDF (TRV)',
      'hphc',
      6,
      15.86,
      null,
      0.2142,
      0.1589,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      'Tarif réglementé 8h HC/jour (grille août 2026). Rentable dès ~26 % en HC.'
    );
    upsert.run(
      'edf_tempo',
      'EDF Tarif Bleu — Tempo',
      'EDF (TRV)',
      'tempo',
      6,
      15.80,
      null, null, null,
      0.1356, 0.1654,
      0.1536, 0.1921,
      0.1615, 0.7295,
      null,
      '22:00-06:00',
      0,
      '300 j Bleus, 43 Blancs, 22 Rouges (grille août 2026). Imbattable si on évite 6h-22h les 22 jours Rouges.'
    );
    upsert.run(
      'edf_zen_online_base',
      'EDF Zen Online — Base',
      'EDF Zen',
      'base',
      6,
      15.86,
      0.1925,
      null, null,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      '100 % en ligne, indexé TRV (-4,7 % sur le kWh HT). Moins cher que le Tarif Bleu Base dès le 1er kWh.'
    );
    upsert.run(
      'edf_zen_online_hphc',
      'EDF Zen Online — HP / HC',
      'EDF Zen',
      'hphc',
      6,
      15.86,
      null,
      0.2059,
      0.1531,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      '100 % en ligne (-4,7 % HT vs TRV). Rentable vs Zen Online Base dès 25,4 % en Heures Creuses.'
    );
    upsert.run(
      'edf_zen_fixe_base',
      'EDF Zen Fixe (2 ans) — Base',
      'EDF Zen',
      'base',
      6,
      15.86,
      0.2082,
      null, null,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      'Prix du kWh HT bloqué pendant 2 ans (grille oct. 2026). Protège contre une hausse du marché.'
    );
    upsert.run(
      'edf_zen_fixe_hphc',
      'EDF Zen Fixe (2 ans) — HP / HC',
      'EDF Zen',
      'hphc',
      6,
      15.86,
      null,
      0.2231,
      0.1650,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      'Prix kWh HT bloqué 2 ans en HP/HC (grille oct. 2026).'
    );
    upsert.run(
      'edf_zen_weekend',
      'EDF Zen Week-End (WE & fériés)',
      'EDF Zen',
      'weekend',
      6,
      15.86,
      null,
      0.2285,
      null,
      null, null, null, null, null, null,
      0.1710,
      '22:00-06:00',
      0,
      '-30 % HT sam., dim. et jours fériés (grille sept. 2026). Surtout rentable si > 60 % de conso le WE.'
    );
    upsert.run(
      'edf_zen_weekend_hc',
      'EDF Zen Week-End (HC + WE)',
      'EDF Zen',
      'weekend_hc',
      6,
      15.86,
      null,
      0.2359,
      0.1762,
      null, null, null, null, null, null,
      0.1762,
      '22:00-06:00',
      0,
      '-30 % HT le week-end, les jours fériés et en Heures Creuses de semaine (grille sept. 2026).'
    );
    upsert.run(
      'edf_zen_weekend_plus',
      'EDF Zen Week-End Plus (WE + 1 j choisi)',
      'EDF Zen',
      'weekend_plus',
      6,
      15.86,
      null,
      0.2259,
      null,
      null, null, null, null, null, null,
      0.1691,
      '22:00-06:00',
      0,
      '-30 % HT le week-end, les jours fériés + 1 jour au choix (lun/mer/ven) — grille sept. 2026.'
    );
    upsert.run(
      'edf_zen_weekend_plus_hc',
      'EDF Zen Week-End Plus (HC + WE + 1 j)',
      'EDF Zen',
      'weekend_plus_hc',
      6,
      15.86,
      null,
      0.2314,
      0.1731,
      null, null, null, null, null, null,
      0.1731,
      '22:00-06:00',
      0,
      '-30 % HT WE + jours fériés + 1 jour au choix + 8h HC les autres jours (grille sept. 2026).'
    );
    upsert.run(
      'edf_zen_flex',
      'EDF Zen Flex (17h HC + 20 j Sobriété)',
      'EDF Zen',
      'zen_flex',
      6,
      15.86,
      null,
      0.2142,
      0.1595,
      null, null,
      null, null,
      0.2142, 0.7467,
      null,
      '20:00-08:00,13:00-18:00',
      0,
      '17h HC/jour (20h-08h + 13h-18h) sur 345 j Éco + 20 j Sobriété hiver (seulement 7h HP : 8h-13h & 18h-20h).'
    );
    upsert.run(
      'marche_base_m10',
      'Offre Marché — Base (-10 % vs TRV)',
      'Fournisseur alternatif',
      'base',
      6,
      15.86,
      0.1801,
      null, null,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      'Repère d’une offre de marché ~10 % sous le TRV (ex. Octopus, Mint, TotalEnergies…).'
    );
    upsert.run(
      'marche_hphc_m10',
      'Offre Marché — HP / HC (-10 % vs TRV)',
      'Fournisseur alternatif',
      'hphc',
      6,
      15.86,
      null,
      0.1928,
      0.1430,
      null, null, null, null, null, null,
      null,
      '22:00-06:00',
      0,
      'Repère d’une offre de marché HP/HC ~10 % sous le TRV.'
    );
  });
  tx();
}

function migrateRecipesColumns(): void {
  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(recipes)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  const additions: Array<[string, string]> = [
    ['is_thermomix', 'INTEGER NOT NULL DEFAULT 0'],
    ['source', "TEXT NOT NULL DEFAULT 'manual'"],
    ['source_url', "TEXT NOT NULL DEFAULT ''"],
    ['external_id', 'TEXT'],
    ['image_url', "TEXT NOT NULL DEFAULT ''"],
    ['share_token', 'TEXT'],
    ['utensils', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, def] of additions) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE recipes ADD COLUMN ${col} ${def}`);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_recipes_external_id ON recipes(external_id)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_recipes_share_token ON recipes(share_token)');
}

function migrateStocksColumns(): void {
  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(stock_items)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  let migratedQty = false;
  if (!existingCols.has('current_quantity')) {
    db.exec('ALTER TABLE stock_items ADD COLUMN current_quantity REAL NOT NULL DEFAULT 2');
    migratedQty = true;
  }
  if (!existingCols.has('min_quantity')) {
    db.exec('ALTER TABLE stock_items ADD COLUMN min_quantity REAL NOT NULL DEFAULT 1');
  }
  if (!existingCols.has('unit')) {
    db.exec("ALTER TABLE stock_items ADD COLUMN unit TEXT NOT NULL DEFAULT ''");
    // Infer unit & sensible initial stock count for existing rows from default_quantity & status
    const rows = db
      .prepare('SELECT id, status, default_quantity FROM stock_items')
      .all() as Array<{ id: number; status: string; default_quantity: string }>;
    const upd = db.prepare(
      'UPDATE stock_items SET current_quantity = ?, min_quantity = ?, unit = ? WHERE id = ?'
    );
    const tx = db.transaction(() => {
      for (const r of rows) {
        const dq = (r.default_quantity || '').trim();
        const m = dq.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
        const unit = m ? m[2].trim() : '';
        const initQty = migratedQty
          ? r.status === 'out'
            ? 0
            : r.status === 'low'
              ? 1
              : 2
          : 2;
        upd.run(initQty, 1, unit, r.id);
      }
    });
    tx();
  }
}

function migrateMenuEntries(): void {
  const existingCount = (
    db.prepare('SELECT COUNT(*) as c FROM menu_entries').get() as { c: number }
  ).c;
  if (existingCount > 0) return;

  const legacyRows = db
    .prepare('SELECT id, menu_servings FROM recipes WHERE in_menu = 1 ORDER BY title ASC')
    .all() as Array<{ id: number; menu_servings: number }>;
  if (legacyRows.length === 0) return;

  const nowIso = new Date().toISOString();
  const insert = db.prepare(
    'INSERT INTO menu_entries (recipe_id, servings, day_label, created_at) VALUES (?, ?, ?, ?)'
  );
  const tx = db.transaction(() => {
    for (const r of legacyRows) {
      insert.run(r.id, Math.max(1, r.menu_servings || 2), '', nowIso);
    }
  });
  tx();
}

function migrateHomeNotesColumns(): void {
  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(home_notes)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  if (!existingCols.has('fields')) {
    db.exec("ALTER TABLE home_notes ADD COLUMN fields TEXT NOT NULL DEFAULT '[]'");
  }
}

function seedInitialData(): void {
  const nowIso = new Date().toISOString();
  const today = getTodayDateStr();

  // 1. Seed default settings (env vars take precedence on initial seed)
  const defaultSettings: Record<string, string> = {
    household_name: "Chez Ben",
    default_servings: '2',
    app_url: process.env.APP_URL || 'http://localhost:3000',
    email_enabled: process.env.EMAIL_ENABLED || 'false',
    email_check_time: process.env.EMAIL_CHECK_TIME || '08:30',
    default_grace_days: process.env.DEFAULT_GRACE_DAYS || '0',
    reminder_cooldown_days: process.env.REMINDER_COOLDOWN_DAYS || '1',
    email_include_low_stock: 'true',
    email_daily_global: 'true',
    email_mode: 'shared_digest', // 'shared_digest' | 'per_user'
    smtp_host: process.env.SMTP_HOST || '',
    smtp_port: process.env.SMTP_PORT || '587',
    smtp_secure: process.env.SMTP_SECURE || 'false',
    smtp_user: process.env.SMTP_USER || '',
    smtp_pass: process.env.SMTP_PASS || '',
    smtp_from: process.env.SMTP_FROM || "Ben'Ménage <noreply@benmenage.local>",
    last_scheduler_run_date: '',
    cookidoo_email: process.env.COOKIDOO_EMAIL || '',
    cookidoo_password: process.env.COOKIDOO_PASSWORD || '',
    cookidoo_country: process.env.COOKIDOO_COUNTRY || 'fr',
    cookidoo_language: process.env.COOKIDOO_LANGUAGE || 'fr-FR',
    cookidoo_auth_tokens: '',
    cookidoo_last_user: '',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)'
  );
  const encKey = getEncryptionSecret();
  for (const [k, v] of Object.entries(defaultSettings)) {
    const valToStore = ENCRYPTED_SETTING_KEYS.has(k) && v ? encryptSecret(v, encKey) : v;
    insertSetting.run(k, valToStore);
  }

  // 2. Seed rooms mapped precisely onto the 576x353 uploaded floor plan
  const roomCount = (db.prepare('SELECT COUNT(*) as c FROM rooms').get() as { c: number }).c;
  if (roomCount === 0) {
    const rooms: RoomRow[] = [
      {
        id: 'cuisine',
        name: 'Cuisine',
        icon: 'utensils',
        sort_order: 1,
        polygon: '11,138 134,138 144,152 144,246 178,246 178,284 58,284 58,261 11,261',
        label_x: 78,
        label_y: 205,
        show_on_plan: 1,
      },
      {
        id: 'salon',
        name: 'Salon & Salle à manger',
        icon: 'sofa',
        sort_order: 2,
        polygon: '134,42 278,42 278,284 178,284 178,246 144,246 144,152 134,138',
        label_x: 214,
        label_y: 168,
        show_on_plan: 1,
      },
      {
        id: 'balcon',
        name: 'Balcon / Loggia',
        icon: 'sun',
        sort_order: 3,
        polygon: '100,12 278,12 278,42 134,42 134,138 100,138',
        label_x: 192,
        label_y: 27,
        show_on_plan: 1,
      },
      {
        id: 'entree',
        name: 'Entrée',
        icon: 'door-open',
        sort_order: 4,
        polygon: '179,286 278,286 278,346 179,346',
        label_x: 228,
        label_y: 316,
        show_on_plan: 1,
      },
      {
        id: 'couloir',
        name: 'Couloir',
        icon: 'footprints',
        sort_order: 5,
        polygon: '280,224 460,224 460,275 280,275',
        label_x: 370,
        label_y: 250,
        show_on_plan: 1,
      },
      {
        id: 'bureau',
        name: 'Bureau',
        icon: 'laptop',
        sort_order: 6,
        polygon: '280,42 414,42 414,224 280,224',
        label_x: 347,
        label_y: 133,
        show_on_plan: 1,
      },
      {
        id: 'chambre',
        name: 'Chambre',
        icon: 'bed-double',
        sort_order: 7,
        polygon: '414,42 561,42 561,224 414,224',
        label_x: 488,
        label_y: 133,
        show_on_plan: 1,
      },
      {
        id: 'salle_de_bain',
        name: 'Salle de bain',
        icon: 'bath',
        sort_order: 8,
        polygon: '280,277 397,277 397,339 356,339 356,346 280,346',
        label_x: 336,
        label_y: 312,
        show_on_plan: 1,
      },
      {
        id: 'wc',
        name: 'WC',
        icon: 'sparkles',
        sort_order: 9,
        polygon: '399,277 460,277 460,339 399,339',
        label_x: 430,
        label_y: 308,
        show_on_plan: 1,
      },
      {
        id: 'general',
        name: 'Maison & Général',
        icon: 'home',
        sort_order: 10,
        polygon: null,
        label_x: null,
        label_y: null,
        show_on_plan: 0,
      },
    ];

    const insertRoom = db.prepare(`
      INSERT INTO rooms (id, name, icon, sort_order, polygon, label_x, label_y, show_on_plan)
      VALUES (@id, @name, @icon, @sort_order, @polygon, @label_x, @label_y, @show_on_plan)
    `);
    for (const r of rooms) insertRoom.run(r);
  }

  // 3. Seed realistic French household tasks tailored to the apartment + equipment
  const taskCount = (db.prepare('SELECT COUNT(*) as c FROM tasks').get() as { c: number }).c;
  if (taskCount === 0) {
    interface SeedTask {
      room_id: string;
      title: string;
      description: string;
      category: string;
      interval_days: number;
      initial_offset_days: number; // relative to today for natural day-1 experience
      estimated_minutes: number;
      priority: 'low' | 'normal' | 'high';
    }

    const seedTasks: SeedTask[] = [
      // CUISINE
      {
        room_id: 'cuisine',
        title: 'Nettoyer plaques de cuisson & îlot central',
        description: 'Dégraisser les plaques, essuyer le plan de travail et les tabourets de l’îlot.',
        category: 'menage',
        interval_days: 2,
        initial_offset_days: 0,
        estimated_minutes: 10,
        priority: 'high',
      },
      {
        room_id: 'cuisine',
        title: 'Nettoyer évier, robinetterie & crédence',
        description: 'Nettoyer l’évier au vinaigre blanc / pierre d’argile et changer le torchon si humide.',
        category: 'menage',
        interval_days: 3,
        initial_offset_days: 1,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Sortir les poubelles & tri sélectif',
        description: 'Ordures ménagères, bac jaune, verre et nettoyer le couvercle si besoin.',
        category: 'poubelles',
        interval_days: 3,
        initial_offset_days: -1,
        estimated_minutes: 5,
        priority: 'high',
      },
      {
        room_id: 'cuisine',
        title: 'Aspirateur & serpillière cuisine',
        description: 'Passer sous les plinthes, autour de l’îlot et devant le réfrigérateur.',
        category: 'menage',
        interval_days: 5,
        initial_offset_days: 2,
        estimated_minutes: 15,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Nettoyer micro-ondes & petit électroménager',
        description: 'Intérieur du micro-ondes (bol d’eau + citron 2 min), grille-pain, cafetière.',
        category: 'menage',
        interval_days: 14,
        initial_offset_days: 6,
        estimated_minutes: 12,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Lave-vaisselle : sel régénérant & liquide de rinçage',
        description: 'Contrôler les voyants, recharger le sel régénérant et le liquide de rinçage.',
        category: 'entretien',
        interval_days: 21,
        initial_offset_days: 10,
        estimated_minutes: 5,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Lave-vaisselle : nettoyer filtre, bras & cycle à vide',
        description: 'Rincer le filtre du fond, vérifier les bras d’aspersion, essuyer les joints et lancer un cycle chaud nettoyant.',
        category: 'entretien',
        interval_days: 30,
        initial_offset_days: 15,
        estimated_minutes: 15,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Nettoyer l’intérieur du réfrigérateur',
        description: 'Trier les aliments ouverts, nettoyer clayettes et bacs à légumes au vinaigre blanc.',
        category: 'menage',
        interval_days: 30,
        initial_offset_days: 12,
        estimated_minutes: 25,
        priority: 'normal',
      },
      {
        room_id: 'cuisine',
        title: 'Détartrer bouilloire & cafetière',
        description: 'Cycle au vinaigre blanc dilué ou acide citrique suivi de 2 rinçages à l’eau claire.',
        category: 'entretien',
        interval_days: 30,
        initial_offset_days: 18,
        estimated_minutes: 10,
        priority: 'low',
      },
      {
        room_id: 'cuisine',
        title: 'Dégraisser la hotte & nettoyer le four',
        description: 'Passer les filtres métalliques de la hotte au lave-vaisselle et nettoyer le four.',
        category: 'entretien',
        interval_days: 60,
        initial_offset_days: 30,
        estimated_minutes: 30,
        priority: 'low',
      },

      // SALON & SALLE À MANGER
      {
        room_id: 'salon',
        title: 'Nettoyer table à manger & chaises',
        description: 'Essuyer la table, dépoussiérer les pieds et les dossiers des chaises.',
        category: 'menage',
        interval_days: 3,
        initial_offset_days: 1,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'salon',
        title: 'Passer l’aspirateur (salon & salle à manger)',
        description: 'Sol complet, sous le canapé, autour du fauteuil et de la table.',
        category: 'menage',
        interval_days: 4,
        initial_offset_days: 1,
        estimated_minutes: 15,
        priority: 'high',
      },
      {
        room_id: 'salon',
        title: 'Laver le sol / serpillière salon',
        description: 'Lavage doux adapté au revêtement, sans détremper.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 4,
        estimated_minutes: 15,
        priority: 'normal',
      },
      {
        room_id: 'salon',
        title: 'Faire la poussière (meubles, table basse, coin TV/console)',
        description: 'Chiffon microfibre sur la table basse, le buffet, la TV et la console.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 3,
        estimated_minutes: 12,
        priority: 'normal',
      },
      {
        room_id: 'salon',
        title: 'Aspirer canapé, fauteuil & coussins',
        description: 'Aspirer les interstices du canapé, secouer et aérer les coussins/plaids.',
        category: 'menage',
        interval_days: 14,
        initial_offset_days: 8,
        estimated_minutes: 15,
        priority: 'low',
      },
      {
        room_id: 'salon',
        title: 'Nettoyer les baies vitrées & fenêtres du séjour',
        description: 'Intérieur et extérieur des baies donnant sur le balcon, plus les rails.',
        category: 'menage',
        interval_days: 45,
        initial_offset_days: 22,
        estimated_minutes: 25,
        priority: 'low',
      },

      // BALCON / LOGGIA
      {
        room_id: 'balcon',
        title: 'Arroser les plantes du balcon',
        description: 'Vérifier l’humidité du terreau (adapter selon la saison et la chaleur).',
        category: 'plantes',
        interval_days: 3,
        initial_offset_days: 0,
        estimated_minutes: 5,
        priority: 'high',
      },
      {
        room_id: 'balcon',
        title: 'Entretien plantes balcon (feuilles mortes, taille, engrais)',
        description: 'Retirer les feuilles fanées, vérifier l’absence de parasites, apport engrais en saison.',
        category: 'plantes',
        interval_days: 14,
        initial_offset_days: 9,
        estimated_minutes: 15,
        priority: 'low',
      },
      {
        room_id: 'balcon',
        title: 'Balayer & laver le sol du balcon',
        description: 'Balayer poussières et feuilles, nettoyer les évacuations d’eau.',
        category: 'menage',
        interval_days: 14,
        initial_offset_days: 7,
        estimated_minutes: 15,
        priority: 'normal',
      },
      {
        room_id: 'balcon',
        title: 'Nettoyer coffre extérieur & mobilier balcon',
        description: 'Essuyer les surfaces exposées à la poussière extérieure.',
        category: 'entretien',
        interval_days: 45,
        initial_offset_days: 25,
        estimated_minutes: 15,
        priority: 'low',
      },

      // ENTRÉE
      {
        room_id: 'entree',
        title: 'Aspirateur & lavage du sol de l’entrée',
        description: 'Zone très passante : aspirer graviers/poussières et passer la serpillière.',
        category: 'menage',
        interval_days: 5,
        initial_offset_days: 2,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'entree',
        title: 'Ranger chaussures, manteaux & placard d’entrée',
        description: 'Trier le courrier, ranger les paires qui traînent et aérer le placard.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 4,
        estimated_minutes: 10,
        priority: 'low',
      },
      {
        room_id: 'entree',
        title: 'Secouer / aspirer paillasson & nettoyer porte d’entrée',
        description: 'Nettoyer la porte et la poignée des deux côtés.',
        category: 'menage',
        interval_days: 30,
        initial_offset_days: 16,
        estimated_minutes: 10,
        priority: 'low',
      },

      // COULOIR
      {
        room_id: 'couloir',
        title: 'Aspirateur & serpillière du couloir',
        description: 'Nettoyer tout le passage entre le séjour, les chambres et la salle de bain.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 3,
        estimated_minutes: 10,
        priority: 'normal',
      },
      {
        room_id: 'couloir',
        title: 'Dépoussiérer plinthes, portes & interrupteurs',
        description: 'Passer un chiffon microfibre sur les plinthes et nettoyer les traces de doigts.',
        category: 'menage',
        interval_days: 30,
        initial_offset_days: 19,
        estimated_minutes: 12,
        priority: 'low',
      },

      // BUREAU
      {
        room_id: 'bureau',
        title: 'Dépoussiérer bureau, écrans & périphériques',
        description: 'Microfibre sèche sur les écrans, nettoyer clavier, souris et plateau du bureau.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 3,
        estimated_minutes: 10,
        priority: 'normal',
      },
      {
        room_id: 'bureau',
        title: 'Aspirateur & serpillière bureau',
        description: 'Passer sous le bureau, autour du vélo et du canapé d’appoint.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 4,
        estimated_minutes: 12,
        priority: 'normal',
      },
      {
        room_id: 'bureau',
        title: 'Aspirer le canapé d’appoint & aérer',
        description: 'Aspirer l’assise et dépoussiérer autour de la fenêtre.',
        category: 'menage',
        interval_days: 21,
        initial_offset_days: 14,
        estimated_minutes: 10,
        priority: 'low',
      },
      {
        room_id: 'bureau',
        title: 'Entretien rapide du vélo (pneus, chaîne, poussière)',
        description: 'Vérifier la pression des pneus, essuyer le cadre et graisser la chaîne si besoin.',
        category: 'entretien',
        interval_days: 30,
        initial_offset_days: 20,
        estimated_minutes: 15,
        priority: 'low',
      },

      // CHAMBRE
      {
        room_id: 'chambre',
        title: 'Aspirateur & lavage sol de la chambre',
        description: 'Passer sous le lit, autour des tables de chevet et devant le dressing.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 3,
        estimated_minutes: 12,
        priority: 'normal',
      },
      {
        room_id: 'chambre',
        title: 'Dépoussiérer tables de chevet & dressing',
        description: 'Essuyer lampes, tables de chevet, rebord de fenêtre et portes du dressing.',
        category: 'menage',
        interval_days: 10,
        initial_offset_days: 5,
        estimated_minutes: 10,
        priority: 'normal',
      },
      {
        room_id: 'chambre',
        title: 'Changer les draps & taies d’oreiller',
        description: 'Mettre des draps propres et aérer la couette en grand pendant 20 min.',
        category: 'linge',
        interval_days: 14,
        initial_offset_days: 2,
        estimated_minutes: 15,
        priority: 'high',
      },
      {
        room_id: 'chambre',
        title: 'Aspirer & retourner le matelas',
        description: 'Passer l’aspirateur sur le matelas et inverser tête/pieds (ou face été/hiver).',
        category: 'entretien',
        interval_days: 90,
        initial_offset_days: 45,
        estimated_minutes: 15,
        priority: 'low',
      },
      {
        room_id: 'chambre',
        title: 'Laver protège-matelas, oreillers & couette',
        description: 'Lavage en machine (ou pressing) pour garder une literie fraîche.',
        category: 'linge',
        interval_days: 90,
        initial_offset_days: 50,
        estimated_minutes: 20,
        priority: 'low',
      },

      // SALLE DE BAIN
      {
        room_id: 'salle_de_bain',
        title: 'Nettoyer vasque, robinet & miroir',
        description: 'Enlever les traces de calcaire/dentifrice et faire briller le miroir.',
        category: 'menage',
        interval_days: 4,
        initial_offset_days: 1,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Nettoyer la douche & paroi vitrée (anticalcaire)',
        description: 'Paroi vitrée, receveur, pommeau, robinetterie et déboucher la bonde de cheveux.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: -1,
        estimated_minutes: 15,
        priority: 'high',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Laver sol & changer tapis de bain / serviettes',
        description: 'Passer tapis et serviettes au sale, aspirer et laver le sol.',
        category: 'linge',
        interval_days: 7,
        initial_offset_days: 2,
        estimated_minutes: 12,
        priority: 'normal',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Sèche-linge : filtre peluches & condenseur',
        description: 'Vider et rincer le filtre fin + nettoyer le condenseur / échangeur.',
        category: 'entretien',
        interval_days: 14,
        initial_offset_days: 6,
        estimated_minutes: 10,
        priority: 'normal',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Lave-linge : nettoyer joint, bac à lessive & filtre vidange',
        description: 'Essuyer le pli du joint de hublot, laver le tiroir à produits et vérifier le filtre.',
        category: 'entretien',
        interval_days: 30,
        initial_offset_days: 14,
        estimated_minutes: 15,
        priority: 'normal',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Lave-linge : cycle nettoyage tambour à 90°C',
        description: 'Lancer un cycle coton 90°C à vide avec 1 litre de vinaigre blanc ou percarbonate.',
        category: 'entretien',
        interval_days: 60,
        initial_offset_days: 32,
        estimated_minutes: 5,
        priority: 'low',
      },
      {
        room_id: 'salle_de_bain',
        title: 'Nettoyer la bouche VMC de la salle de bain',
        description: 'Déclipser la bouche, dépoussiérer et laver à l’eau savonneuse tiède.',
        category: 'entretien',
        interval_days: 90,
        initial_offset_days: 40,
        estimated_minutes: 10,
        priority: 'low',
      },

      // WC
      {
        room_id: 'wc',
        title: 'Nettoyer cuvette, lunette & chasse d’eau',
        description: 'Gel WC / vinaigre blanc dans la cuvette, désinfecter lunette, abattant et bouton.',
        category: 'menage',
        interval_days: 4,
        initial_offset_days: 1,
        estimated_minutes: 6,
        priority: 'high',
      },
      {
        room_id: 'wc',
        title: 'Laver sol WC, poubelle & stock papier toilette',
        description: 'Aspirer et laver le sol derrière la cuvette, vider la poubelle et recharger le papier.',
        category: 'menage',
        interval_days: 7,
        initial_offset_days: 3,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'wc',
        title: 'Nettoyer la bouche VMC des WC',
        description: 'Retirer la poussière accumulée pour maintenir une bonne extraction.',
        category: 'entretien',
        interval_days: 90,
        initial_offset_days: 42,
        estimated_minutes: 8,
        priority: 'low',
      },

      // GÉNÉRAL / MAISON
      {
        room_id: 'general',
        title: 'Arroser les plantes d’intérieur',
        description: 'Vérifier la terre au doigt, vaporiser le feuillage si l’air est sec.',
        category: 'plantes',
        interval_days: 5,
        initial_offset_days: 1,
        estimated_minutes: 8,
        priority: 'normal',
      },
      {
        room_id: 'general',
        title: 'Désinfecter poignées de portes & interrupteurs',
        description: 'Tour rapide de tout l’appartement au chiffon microfibre + spray doux.',
        category: 'menage',
        interval_days: 14,
        initial_offset_days: 8,
        estimated_minutes: 10,
        priority: 'low',
      },
      {
        room_id: 'general',
        title: 'Nettoyer filtres climatisation & grilles d’aération',
        description: 'Aspirer et rincer les filtres de clim/ventilation et nettoyer les entrées d’air des fenêtres.',
        category: 'entretien',
        interval_days: 60,
        initial_offset_days: 28,
        estimated_minutes: 20,
        priority: 'normal',
      },
      {
        room_id: 'general',
        title: 'Tri des placards, médicaments & produits périmés',
        description: 'Vérifier les dates de péremption (pharmacie, épices, conserves) et recycler.',
        category: 'entretien',
        interval_days: 90,
        initial_offset_days: 60,
        estimated_minutes: 25,
        priority: 'low',
      },
    ];

    const insertTask = db.prepare(`
      INSERT INTO tasks (
        room_id, title, description, category, interval_days,
        last_done_at, next_due_at, estimated_minutes, priority,
        email_reminder_enabled, active, created_at, updated_at
      ) VALUES (
        @room_id, @title, @description, @category, @interval_days,
        @last_done_at, @next_due_at, @estimated_minutes, @priority,
        1, 1, @created_at, @updated_at
      )
    `);

    const tx = db.transaction(() => {
      for (const t of seedTasks) {
        const nextDue = addDays(today, t.initial_offset_days);
        const lastDoneDate = addDays(nextDue, -t.interval_days);
        insertTask.run({
          room_id: t.room_id,
          title: t.title,
          description: t.description,
          category: t.category,
          interval_days: t.interval_days,
          last_done_at: `${lastDoneDate}T10:00:00.000Z`,
          next_due_at: nextDue,
          estimated_minutes: t.estimated_minutes,
          priority: t.priority,
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
    });
    tx();
  }

  // 4. Seed default shopping lists
  const listCount = (db.prepare('SELECT COUNT(*) as c FROM shopping_lists').get() as { c: number }).c;
  if (listCount === 0) {
    const insertList = db.prepare(
      'INSERT INTO shopping_lists (name, icon, sort_order, created_at) VALUES (?, ?, ?, ?)'
    );
    const superId = insertList.run('Supermarché', 'shopping-cart', 1, nowIso).lastInsertRowid;
    insertList.run('Maison & Bricolage', 'wrench', 2, nowIso);
    insertList.run('Pharmacie', 'pill', 3, nowIso);

    // Add a few realistic starter examples so the shopping list looks alive right away
    const insertItem = db.prepare(`
      INSERT INTO shopping_items (list_id, name, quantity, category, note, checked, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `);
    insertItem.run(superId, 'Lait demi-écrémé', '1 pack (6L)', 'Frais & Crèmerie', '', nowIso);
    insertItem.run(superId, 'Œufs plein air', 'x12', 'Frais & Crèmerie', '', nowIso);
    insertItem.run(superId, 'Bananes', '1 bouquet', 'Fruits & Légumes', '', nowIso);
    insertItem.run(superId, 'Pastilles lave-vaisselle', '1 boîte', 'Entretien & Ménage', 'Tout-en-1', nowIso);
  }

  // 5. Seed household essentials & cleaning stocks ("tout ce dont on doit avoir")
  const stockCount = (db.prepare('SELECT COUNT(*) as c FROM stock_items').get() as { c: number }).c;
  if (stockCount === 0) {
    const stocks: Array<{
      name: string;
      category: string;
      room_id: string;
      status: 'ok' | 'low' | 'out';
      qty: string;
      notes: string;
    }> = [
      // Produits d'entretien & ménage
      { name: 'Liquide vaisselle', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'ok', qty: '1 flacon', notes: '' },
      { name: 'Pastilles lave-vaisselle', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'low', qty: '1 boîte', notes: 'Tout-en-1' },
      { name: 'Sel régénérant lave-vaisselle', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'ok', qty: '1 boîte', notes: '' },
      { name: 'Liquide de rinçage', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'ok', qty: '1 flacon', notes: '' },
      { name: 'Éponges & lavettes', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'ok', qty: '1 lot', notes: '' },
      { name: 'Sacs poubelle (30L / 50L)', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'low', qty: '1 rouleau', notes: 'Lien coulissant' },
      { name: 'Essuie-tout', category: 'Entretien & Ménage', room_id: 'cuisine', status: 'ok', qty: '1 pack', notes: '' },
      { name: 'Vinaigre blanc ménager 14°', category: 'Entretien & Ménage', room_id: 'general', status: 'ok', qty: '1 bouteille', notes: 'Anticalcaire & lave-linge' },
      { name: 'Bicarbonate de soude', category: 'Entretien & Ménage', room_id: 'general', status: 'ok', qty: '1 boîte', notes: '' },
      { name: 'Lessive linge', category: 'Entretien & Ménage', room_id: 'salle_de_bain', status: 'ok', qty: '1 bidon', notes: '' },
      { name: 'Spray salle de bain / anticalcaire', category: 'Entretien & Ménage', room_id: 'salle_de_bain', status: 'ok', qty: '1 spray', notes: 'Paroi de douche' },
      { name: 'Produit nettoyant sol', category: 'Entretien & Ménage', room_id: 'general', status: 'ok', qty: '1 flacon', notes: '' },
      { name: 'Produit vitres', category: 'Entretien & Ménage', room_id: 'salon', status: 'ok', qty: '1 spray', notes: '' },
      { name: 'Gel WC & blocs', category: 'Entretien & Ménage', room_id: 'wc', status: 'ok', qty: '1 flacon', notes: '' },
      { name: 'Papier toilette', category: 'Hygiène & Beauté', room_id: 'wc', status: 'ok', qty: '1 pack', notes: '' },
      // Hygiène
      { name: 'Savon liquide mains', category: 'Hygiène & Beauté', room_id: 'salle_de_bain', status: 'ok', qty: '1 recharge', notes: '' },
      { name: 'Gel douche / Shampoing', category: 'Hygiène & Beauté', room_id: 'salle_de_bain', status: 'ok', qty: '1 flacon', notes: '' },
      { name: 'Dentifrice', category: 'Hygiène & Beauté', room_id: 'salle_de_bain', status: 'ok', qty: '1 tube', notes: '' },
      { name: 'Mouchoirs', category: 'Hygiène & Beauté', room_id: 'general', status: 'ok', qty: '1 boîte', notes: '' },
      // Basiques cuisine & maison
      { name: 'Café / Thé', category: 'Épicerie sucrée', room_id: 'cuisine', status: 'ok', qty: '1 paquet', notes: '' },
      { name: 'Huile d’olive', category: 'Épicerie salée', room_id: 'cuisine', status: 'ok', qty: '1 bouteille', notes: '' },
      { name: 'Pâtes & Riz', category: 'Épicerie salée', room_id: 'cuisine', status: 'ok', qty: '2 paquets', notes: '' },
      { name: 'Sel & Poivre', category: 'Épicerie salée', room_id: 'cuisine', status: 'ok', qty: '1', notes: '' },
      { name: 'Papier cuisson / Aluminium / Film', category: 'Maison & Divers', room_id: 'cuisine', status: 'ok', qty: '1 rouleau', notes: '' },
      { name: 'Engrais plantes & terreau', category: 'Maison & Divers', room_id: 'balcon', status: 'ok', qty: '1 flacon', notes: 'Saison printemps/été' },
    ];

    const insertStock = db.prepare(`
      INSERT INTO stock_items (name, category, room_id, status, current_quantity, min_quantity, unit, default_quantity, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of stocks) {
      const m = s.qty.trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
      const unit = m ? m[2].trim() : '';
      const initQty = s.status === 'out' ? 0 : s.status === 'low' ? 1 : 2;
      insertStock.run(s.name, s.category, s.room_id, s.status, initQty, 1, unit, s.qty, s.notes, nowIso);
    }
  }
}

export function getSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  if (ENCRYPTED_SETTING_KEYS.has(key) && row.value) {
    return decryptSecret(row.value, getEncryptionSecret());
  }
  return row.value;
}

export function setSetting(key: string, value: string): void {
  const toStore =
    ENCRYPTED_SETTING_KEYS.has(key) && value
      ? encryptSecret(value, getEncryptionSecret())
      : value;
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, toStore);
}

export function getAllSettings(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const result: Record<string, string> = {};
  const secret = getEncryptionSecret();
  for (const r of rows) {
    result[r.key] =
      ENCRYPTED_SETTING_KEYS.has(r.key) && r.value ? decryptSecret(r.value, secret) : r.value;
  }
  return result;
}
