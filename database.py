import sqlite3
import os
import hashlib
import secrets
import json
from datetime import datetime, timedelta

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pinaturagreen.db")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def hash_password(password: str, salt: str = None) -> tuple[str, str]:
    if not salt:
        salt = secrets.token_hex(16)
    hashed = hashlib.pbkdf2_hmac(
        'sha256',
        password.encode('utf-8'),
        salt.encode('utf-8'),
        100000
    ).hex()
    return hashed, salt

def verify_password(password: str, password_hash: str, salt: str) -> bool:
    hashed, _ = hash_password(password, salt)
    return secrets.compare_digest(hashed, password_hash)

def init_db():
    conn = get_db()
    cursor = conn.cursor()

    # Users table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        address TEXT,
        city TEXT,
        state TEXT,
        postal_code TEXT,
        role TEXT DEFAULT 'user',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    ''')

    # Saved Addresses table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS addresses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        label TEXT DEFAULT 'Home',
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        street_address TEXT NOT NULL,
        city TEXT NOT NULL,
        state TEXT NOT NULL,
        postal_code TEXT NOT NULL,
        is_default INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )
    ''')

    # Sessions table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )
    ''')

    # Password Reset Tokens table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS password_resets (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        used INTEGER DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )
    ''')

    # Categories table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        slug TEXT UNIQUE NOT NULL,
        description TEXT,
        icon TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    ''')

    # Products table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        botanical_name TEXT,
        slug TEXT UNIQUE NOT NULL,
        category TEXT NOT NULL,
        price REAL NOT NULL,
        compare_price REAL,
        stock INTEGER DEFAULT 100,
        image_url TEXT NOT NULL,
        description TEXT NOT NULL,
        ingredients TEXT,
        certifications TEXT,
        variants_json TEXT,
        badge TEXT,
        rating REAL DEFAULT 4.9,
        reviews_count INTEGER DEFAULT 45,
        is_active INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    ''')

    # Orders table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        shipping_address TEXT NOT NULL,
        city TEXT,
        state TEXT,
        postal_code TEXT,
        items_json TEXT NOT NULL,
        subtotal REAL NOT NULL,
        shipping_fee REAL DEFAULT 0,
        total_amount REAL NOT NULL,
        status TEXT DEFAULT 'Pending WhatsApp confirmation',
        notes TEXT,
        internal_notes TEXT,
        whatsapp_message TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (id)
    )
    ''')

    # Settings table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
    ''')

    conn.commit()

    # Migration: check if new columns exist in existing tables
    try:
        cursor.execute("ALTER TABLE products ADD COLUMN botanical_name TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE products ADD COLUMN certifications TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE products ADD COLUMN variants_json TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE orders ADD COLUMN city TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE orders ADD COLUMN state TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE orders ADD COLUMN postal_code TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE orders ADD COLUMN internal_notes TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'Pending'")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE users ADD COLUMN city TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE users ADD COLUMN state TEXT")
    except sqlite3.OperationalError:
        pass

    try:
        cursor.execute("ALTER TABLE users ADD COLUMN postal_code TEXT")
    except sqlite3.OperationalError:
        pass

    conn.commit()

    # Seed Categories
    seed_categories = [
        ("Herbal Powders", "herbal-powders", "Single-origin whole-herb powders, stone-ground & micro-pulverized.", "🌿"),
        ("Ayurvedic Roots", "ayurvedic-roots", "Traditional adaptogens and revitalizing root powders.", "🌱"),
        ("Immunity & Wellness", "immunity-wellness", "Nutrient-dense botanicals and botanical berry powders.", "🍃"),
        ("Skin & Hair Botanicals", "skin-hair-botanicals", "Pure external and ingestible therapeutic plant powders.", "✨")
    ]
    for name, slug, desc, icon in seed_categories:
        cursor.execute('''
            INSERT OR IGNORE INTO categories (name, slug, description, icon)
            VALUES (?, ?, ?, ?)
        ''', (name, slug, desc, icon))

    # Seed Default Settings with "Prinatura" identity
    default_settings = {
        "store_name": "Prinatura",
        "tagline": "Pure.Natural.Organic",
        "contact_person": "Prateek Mishra",
        "whatsapp_number": "919424704981",
        "support_email": "prinaturagreen@gmail.com",
        "support_phone": "+91 94247 04981",
        "address": "Plot no.851, scheme 41 near prince viraj hotel Jabalpur Madhya Pradesh",
        "currency_symbol": "₹",
        "currency_code": "INR",
        "free_shipping_threshold": "499",
        "standard_shipping_fee": "49",
        "admin_email": "admin@pinaturagreen.com",
        "announcement_bar": "🌿 Prinatura — Pure.Natural.Organic • Direct from Jabalpur, M.P. • Free Delivery Above ₹499",
        "brand_story": "Prinatura was founded to celebrate India's ancient botanical legacy with modern purity. We work directly with smallholder farmers across regenerative agro-forests in Karnataka, Kerala, and Madhya Pradesh. Herbs are shade-dried and gently pulverized to preserve volatile phytochemicals. We believe in complete transparency: zero fillers, zero maltodextrin, and independent batch testing for heavy metals.",
        "quality_promise": "100% Pure Whole Plant • Third-Party Heavy Metal Screened • No Preservatives or Additives • Non-Irradiated",
        "shipping_policy": "All orders are dispatched within 24 hours of WhatsApp order confirmation. Deliveries across major Indian metros take 2-3 business days; tier-2/3 cities take 4-5 business days. We use plastic-free, recyclable paper packaging with moisture-barrier liners.",
        "returns_policy": "Because our products are pure ingestible herbal powders, we accept returns within 7 calendar days of delivery if the seal is compromised upon arrival or an incorrect item was delivered. Message us on WhatsApp with photos for an immediate replacement or full refund.",
        "privacy_policy": "Your contact information, delivery address, and phone number are collected solely to fulfill your order and send dispatch notifications via WhatsApp. We never sell, rent, or share personal data with advertisers.",
        "terms_policy": "Products sold by Prinatura are traditional dietary botanical powders. They are not intended to diagnose, treat, cure, or prevent any illness. We advise consulting an Ayurvedic doctor or healthcare professional before taking herbal supplements, especially during pregnancy or under existing medical care.",
        "social_instagram": "https://instagram.com/prinatura",
        "social_facebook": "https://facebook.com/prinatura"
    }
    for k, v in default_settings.items():
        cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (k, v))

    # Seed Default Admin if not exists
    cursor.execute("SELECT id FROM users WHERE email = ?", ("admin@pinaturagreen.com",))
    if not cursor.fetchone():
        hashed, salt = hash_password("admin123")
        cursor.execute('''
        INSERT INTO users (name, email, phone, password_hash, salt, address, city, state, postal_code, role)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ''', ("Prateek Mishra", "admin@pinaturagreen.com", "9424704981", hashed, salt, "Plot no.851, scheme 41 near prince viraj hotel", "Jabalpur", "Madhya Pradesh", "482001", "admin"))

    # Seed Sample Products (Herbal Powders)
    cursor.execute("DELETE FROM products")  # Refresh with clean herbal powder catalog
    herbal_products = [
        (
            "Organic Moringa Leaf Powder",
            "Moringa oleifera",
            "organic-moringa-leaf-powder",
            "Herbal Powders",
            199.0,
            249.0,
            120,
            "https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=800&q=80",
            "Shade-dried, stone-ground drumstick tree leaves harvested from organic farms in Tamil Nadu. A whole-food green superpowder rich in natural plant protein, iron, and polyphenols.",
            "100% Pure Organic Moringa Leaf Powder (Moringa oleifera). No added starch, sugar, or preservatives.",
            "Batch-tested for heavy metals • FSSAI verified • Shade-dried below 40°C",
            json.dumps([
                {"size": "100 g", "price": 199.0, "stock": 50},
                {"size": "250 g", "price": 449.0, "stock": 45},
                {"size": "500 g", "price": 799.0, "stock": 25}
            ]),
            "BESTSELLER",
            4.95,
            142
        ),
        (
            "Pure Neem Leaf Powder",
            "Azadirachta indica",
            "pure-neem-leaf-powder",
            "Herbal Powders",
            149.0,
            199.0,
            85,
            "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=800&q=80",
            "Pure bitter neem leaves, wild-harvested and micro-pulverized. Celebrated in traditional Ayurveda for internal blood purification support and topical herbal skincare packs.",
            "100% Pure Neem Leaf Powder (Azadirachta indica). Free from binders or synthetic excipients.",
            "Wild-harvested • Third-party heavy metal tested • Non-irradiated",
            json.dumps([
                {"size": "100 g", "price": 149.0, "stock": 40},
                {"size": "200 g", "price": 279.0, "stock": 30},
                {"size": "500 g", "price": 599.0, "stock": 15}
            ]),
            "TRADITIONAL",
            4.88,
            89
        ),
        (
            "Ashwagandha Root Powder",
            "Withania somnifera",
            "ashwagandha-root-powder",
            "Ayurvedic Roots",
            249.0,
            299.0,
            110,
            "https://images.unsplash.com/photo-1620916566398-39f1143ab7be?auto=format&fit=crop&w=800&q=80",
            "Full-spectrum, organically cultivated Nagori ashwagandha roots from Madhya Pradesh. Traditional Indian adaptogen revered for supporting calm vitality, strength, and restorative rest.",
            "100% Pure Raw Ashwagandha Root Powder (Withania somnifera). Standardized whole-root grind.",
            "Certified organic source • Free of withanolide synthetics • Tested for microbials",
            json.dumps([
                {"size": "100 g", "price": 249.0, "stock": 50},
                {"size": "250 g", "price": 549.0, "stock": 40},
                {"size": "500 g", "price": 999.0, "stock": 20}
            ]),
            "TOP RATED",
            4.96,
            218
        ),
        (
            "Wildcrafted Amla Fruit Powder",
            "Phyllanthus emblica",
            "wildcrafted-amla-fruit-powder",
            "Immunity & Wellness",
            169.0,
            219.0,
            95,
            "https://images.unsplash.com/photo-1587049352846-4a222e784d38?auto=format&fit=crop&w=800&q=80",
            "Sun-dried deseeded wild Indian gooseberries. Natural source of tannic Vitamin C complex and heat-stable bioflavonoids for digestive and cellular nourishment.",
            "100% Pure Deseeded Indian Gooseberry Pulp Powder (Phyllanthus emblica).",
            "Wild-foraged • No sulfur drying • Batch screened for pesticides",
            json.dumps([
                {"size": "100 g", "price": 169.0, "stock": 40},
                {"size": "250 g", "price": 369.0, "stock": 35},
                {"size": "500 g", "price": 649.0, "stock": 20}
            ]),
            "ORGANIC",
            4.91,
            104
        ),
        (
            "Rama & Krishna Tulsi Holy Basil Powder",
            "Ocimum sanctum",
            "rama-krishna-tulsi-powder",
            "Immunity & Wellness",
            179.0,
            229.0,
            75,
            "https://images.unsplash.com/photo-1597481499750-3e6b22637e12?auto=format&fit=crop&w=800&q=80",
            "A balanced blend of Krishna Tulsi (purple leaves) and Rama Tulsi (green leaves) grown in certified organic soil. Rich in eugenol and adaptogenic aroma.",
            "100% Pure Holy Basil Leaf Powder (Ocimum sanctum blend).",
            "Estate-harvested • Shade-dried • Lab verified clean",
            json.dumps([
                {"size": "100 g", "price": 179.0, "stock": 35},
                {"size": "250 g", "price": 399.0, "stock": 25},
                {"size": "500 g", "price": 699.0, "stock": 15}
            ]),
            "PURE HERB",
            4.89,
            76
        ),
        (
            "Kasturi Manjal Wild Turmeric Powder",
            "Curcuma aromatica",
            "kasturi-manjal-wild-turmeric-powder",
            "Skin & Hair Botanicals",
            189.0,
            239.0,
            60,
            "https://images.unsplash.com/photo-1535585209827-a15fcdbc4c2d?auto=format&fit=crop&w=800&q=80",
            "Non-staining wild aromatic turmeric root cultivated in the Western Ghats. Traditionally used for brightening botanical face masks and Ayurvedic ubtan formulations.",
            "100% Pure Wild Turmeric Root Powder (Curcuma aromatica). For topical and cosmetic use.",
            "Non-staining • Zero chemical bleaching • Hand-sorted rhizomes",
            json.dumps([
                {"size": "100 g", "price": 189.0, "stock": 30},
                {"size": "200 g", "price": 349.0, "stock": 20},
                {"size": "500 g", "price": 749.0, "stock": 10}
            ]),
            "AYURVEDIC",
            4.93,
            91
        ),
        (
            "Traditional Triphala Digestive Powder",
            "Terminalia chebula, bellerica & Emblica officinalis",
            "traditional-triphala-digestive-powder",
            "Ayurvedic Roots",
            189.0,
            239.0,
            90,
            "https://images.unsplash.com/photo-1517256064527-09c73fc73e38?auto=format&fit=crop&w=800&q=80",
            "The classical equal-ratio synergy of Haritaki, Bibhitaki, and Amalaki. Supports natural gastrointestinal rhythm and holistic gut flora balance without dependency.",
            "Equal parts Amalaki (Emblica officinalis), Haritaki (Terminalia chebula), and Bibhitaki (Terminalia bellerica).",
            "Classical 1:1:1 ratio • Deseeded fruits • Zero laxative synthetics",
            json.dumps([
                {"size": "100 g", "price": 189.0, "stock": 40},
                {"size": "250 g", "price": 399.0, "stock": 30},
                {"size": "500 g", "price": 729.0, "stock": 20}
            ]),
            "ESSENTIAL",
            4.94,
            135
        ),
        (
            "Pure Shatavari Root Powder",
            "Asparagus racemosus",
            "pure-shatavari-root-powder",
            "Ayurvedic Roots",
            259.0,
            319.0,
            55,
            "https://images.unsplash.com/photo-1576092768241-dec231879fc3?auto=format&fit=crop&w=800&q=80",
            "Sweet, cooling Indian wild asparagus root harvested sustainably in southern India. Celebrated for nourishing reproductive vitality, hydration, and hormonal equilibrium.",
            "100% Pure Shatavari Root Powder (Asparagus racemosus).",
            "Wild-harvested with sustainable taproot replenishment • Heavy metal screened",
            json.dumps([
                {"size": "100 g", "price": 259.0, "stock": 25},
                {"size": "250 g", "price": 579.0, "stock": 20},
                {"size": "500 g", "price": 1049.0, "stock": 10}
            ]),
            "RESTORATIVE",
            4.9,
            67
        )
    ]

    cursor.executemany('''
    INSERT INTO products (name, botanical_name, slug, category, price, compare_price, stock, image_url, description, ingredients, certifications, variants_json, badge, rating, reviews_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', herbal_products)

    conn.commit()
    conn.close()

if __name__ == "__main__":
    init_db()
    print("Database initialized successfully at:", DB_PATH)
