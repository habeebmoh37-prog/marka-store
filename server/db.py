"""قاعدة بيانات المتجر - SQLite"""
import json
import os
import sqlite3
from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOAD_DIR = os.path.join(BASE_DIR, "static", "uploads")
os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)

DB_PATH = os.path.join(DATA_DIR, "market.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def query(sql, params=(), one=False):
    conn = get_db()
    try:
        cur = conn.execute(sql, params)
        rows = cur.fetchall()
        return (rows[0] if rows else None) if one else rows
    finally:
        conn.close()


def execute(sql, params=()):
    conn = get_db()
    try:
        cur = conn.execute(sql, params)
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def executemany(sql, seq):
    conn = get_db()
    try:
        conn.executemany(sql, seq)
        conn.commit()
    finally:
        conn.close()


def row_to_dict(row):
    return dict(row) if row is not None else None


def get_setting(key, default=""):
    row = query("SELECT value FROM settings WHERE key = ?", (key,), one=True)
    return row["value"] if row else default


def set_setting(key, value):
    execute(
        "INSERT INTO settings(key, value) VALUES(?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )


def all_settings():
    return {r["key"]: r["value"] for r in query("SELECT key, value FROM settings")}


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    phone TEXT DEFAULT '',
    is_admin INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tokens (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    image TEXT DEFAULT '',
    sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    price REAL NOT NULL,
    old_price REAL DEFAULT 0,
    image TEXT DEFAULT '',
    images TEXT DEFAULT '[]',
    category_id INTEGER,
    stock INTEGER DEFAULT 100,
    rating REAL DEFAULT 4.8,
    reviews_count INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cart (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1,
    UNIQUE(user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    total REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payment_method TEXT NOT NULL,
    payment_intent_id TEXT DEFAULT '',
    address TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    qty INTEGER NOT NULL,
    image TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT DEFAULT ''
);
"""

DEFAULT_SETTINGS = {
    "store_name": "ماركة",
    "currency": "SAR",
    "site_url": "http://localhost:5000",
    "stripe_secret_key": "",
    "stripe_public_key": "",
    "stripe_webhook_secret": "",
}

DEFAULT_UI = {
    "app_name": "ابو حبيب شوب",
    "hero_pill": "كل ما يحتاجه بيتك ✨",
    "hero_title": "أثاث ومطبخ\nومستلزمات بيتك",
    "hero_subtitle": "أدوات منزلية، أثاث مطبخي، ديكور ومناظر.. اكتشف تشكيلة مختارة تناسب بيتك وميزانيتك.",
    "hero_image": "https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=1600&q=80",
    "announcement": "خصومات حتى 70% على تشكيلة مختارة | إرجاع سهل خلال 14 يوماً",
    "nav_home": "الرئيسية",
    "nav_cart": "السلة",
    "nav_orders": "طلباتي",
    "nav_profile": "حسابي",
    "custom_css": "",
    "blocks": [],
    "sections": {
        "search": True, "categories": True, "deals": True,
        "favorites": True, "orders": True, "profile": True, "cart": True,
    },
    "category_ids": [],  # فارغ = كل الأقسام ظاهرة
}


def get_ui():
    """إعدادات واجهة المتجر/التطبيق مع قيم افتراضية للنواقص."""
    try:
        data = json.loads(get_setting("ui", "") or "{}")
        if not isinstance(data, dict):
            data = {}
    except (ValueError, TypeError):
        data = {}
    result = dict(DEFAULT_UI)
    result.update(data)
    sections = dict(DEFAULT_UI["sections"])
    if isinstance(data.get("sections"), dict):
        sections.update(data["sections"])
    result["sections"] = sections
    ids = data.get("category_ids")
    result["category_ids"] = [int(x) for x in ids] if isinstance(ids, list) else []
    blocks = data.get("blocks")
    result["blocks"] = [b for b in blocks if isinstance(b, dict)] if isinstance(blocks, list) else []
    return result

SAMPLE_CATEGORIES = [
    ("إلكترونيات", "https://images.unsplash.com/photo-1498049794561-7780e7231661?w=400&q=80", 1),
    ("ملابس وأزياء", "https://images.unsplash.com/photo-1483985988355-763728e1935b?w=400&q=80", 2),
    ("المنزل", "https://images.unsplash.com/photo-1556228453-efd6c1ff04f6?w=400&q=80", 3),
    ("العناية والجمال", "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=400&q=80", 4),
    ("رياضة", "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=400&q=80", 5),
]

SAMPLE_PRODUCTS = [
    ("آيفون 15 برو ماكس 256 جيجا", "هاتف ذكي بشاشة 6.7 بوصة، كاميرا 48 ميجابكسل، وأداء استثنائي.", 4299, 4899,
     "https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=700&q=80", 1, 25, 4.9, 214),
    ("سماعات سوني اللاسلكية WH-1000XM5", "عزل ضجيج ممتاز وجودة صوت عالية مع بطارية تدوم 30 ساعة.", 1199, 1499,
     "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=700&q=80", 1, 40, 4.8, 132),
    ("لابتوب ماك بوك إير M3", "خفيف وسريع بشاشة 13 بوصة وبطارية تدوم طوال اليوم.", 4999, 5499,
     "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=700&q=80", 1, 12, 4.9, 87),
    ("هاتف سامسونج جالكسي S24", "شاشة AMOLED نابضة وكاميرا ممتازة وتصميم أنيق.", 3299, 3699,
     "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=700&q=80", 1, 30, 4.7, 176),
    ("فستان صيفي مزهر", "فستان خفيف ومريح مثالي لأيام الصيف، متوفر بأكثر من لون.", 189, 249,
     "https://images.unsplash.com/photo-1595777457583-95e059d581b8?w=700&q=80", 2, 80, 4.6, 342),
    ("تيشيرت قطني أساسي", "تيشيرت قطن 100% بقصة مريحة ومناسبة لكل يوم.", 79, 109,
     "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=700&q=80", 2, 150, 4.5, 521),
    ("جاكيت جينز عصري", "جاكيت جينز بتصميم عصري يجمع بين الراحة والأناقة.", 249, 329,
     "https://images.unsplash.com/photo-1542272604-787c3835535d?w=700&q=80", 2, 60, 4.7, 198),
    ("حذاء رياضي نايكي", "حذاء رياضي مريح وخفيف للجري والاستخدام اليومي.", 399, 499,
     "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=700&q=80", 5, 70, 4.8, 267),
    ("ماكينة قهوة press", "ماكينة قهوة فرنسية سهلة الاستخدام لقهوة غنية بالنكهة.", 129, 179,
     "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=700&q=80", 3, 90, 4.6, 143),
    ("مصباح ديكور LED", "مصباح م moderne بإضاءة دافئة يضيف جمالاً لغرفتك.", 99, 139,
     "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=700&q=80", 3, 110, 4.5, 98),
    ("مجموعة العناية بالبشرة", "مجموعة متكاملة للعناية اليومية بالبشرة.", 159, 219,
     "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=700&q=80", 4, 85, 4.7, 187),
    ("سجادة يوغا مريحة", "سجادة يوغا مضادة للانزلاق بسمك مناسب للتمرين.", 119, 159,
     "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=700&q=80", 5, 65, 4.6, 76),
]


def init_db():
    """ينشئ الجداول ويضيف بيانات تجريبية عند أول تشغيل."""
    conn = get_db()
    try:
        conn.executescript(SCHEMA)
        conn.commit()

        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)", (key, value)
            )
        conn.execute(
            "INSERT OR IGNORE INTO settings(key, value) VALUES('ui', ?)",
            (json.dumps(DEFAULT_UI, ensure_ascii=False),),
        )

        if not conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
            conn.execute(
                "INSERT INTO users(name, email, password_hash, phone, is_admin) "
                "VALUES(?, ?, ?, ?, 1)",
                ("المدير", "admin@marka.local", generate_password_hash("admin123"), "0500000000"),
            )

        if not conn.execute("SELECT COUNT(*) FROM categories").fetchone()[0]:
            conn.executemany(
                "INSERT INTO categories(name, image, sort) VALUES(?, ?, ?)", SAMPLE_CATEGORIES
            )

        if not conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]:
            conn.executemany(
                """INSERT INTO products
                   (name, description, price, old_price, image, category_id, stock, rating, reviews_count)
                   VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                SAMPLE_PRODUCTS,
            )
        conn.commit()
    finally:
        conn.close()


if __name__ == "__main__":
    init_db()
    print("تم تجهيز قاعدة البيانات:", DB_PATH)
