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

    # Email OTPs table
    cursor.execute('''
    CREATE TABLE IF NOT EXISTS email_otps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        user_id INTEGER,
        otp_code TEXT NOT NULL,
        temp_token TEXT,
        purpose TEXT DEFAULT 'login',
        used INTEGER DEFAULT 0,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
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

    for col_sql in [
        "ALTER TABLE orders ADD COLUMN razorpay_order_id TEXT",
        "ALTER TABLE orders ADD COLUMN razorpay_payment_id TEXT",
        "ALTER TABLE orders ADD COLUMN razorpay_signature TEXT",
        "ALTER TABLE orders ADD COLUMN payment_status TEXT DEFAULT 'pending'"
    ]:
        try:
            cursor.execute(col_sql)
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

    try:
        cursor.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER DEFAULT 0")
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
        "hero_headline": "Pure Indian Herbal Powders,",
        "tagline": "Pure. Natural.",
        "contact_person": "Prateek Mishra",
        "whatsapp_number": "919424704981",
        "support_email": "support.prinaturagreen@gmail.com",
        "support_phone": "+91 94247 04981",
        "address": "Plot no.851, scheme 41 near prince viraj hotel Jabalpur Madhya Pradesh",
        "currency_symbol": "₹",
        "currency_code": "INR",
        "free_shipping_threshold": "499",
        "standard_shipping_fee": "49",
        "admin_email": "admin@pinaturagreen.com",
        "announcement_bar": "🌿 Prinatura — Pure. Natural. • Direct from Jabalpur, M.P. • Free Delivery Above ₹499",
        "brand_story": "Prinatura was founded to celebrate India's ancient botanical legacy with modern purity. We work directly with smallholder farmers across regenerative agro-forests in Karnataka, Kerala, and Madhya Pradesh. Herbs are shade-dried and gently pulverized to preserve volatile phytochemicals. We believe in complete transparency: zero fillers, zero maltodextrin, and independent batch testing for heavy metals.",
        "quality_promise": "100% Pure Whole Plant • Third-Party Heavy Metal Screened • No Preservatives or Additives • Non-Irradiated",
        "shipping_policy": "All orders are dispatched within 24 hours of WhatsApp order confirmation. Deliveries across major Indian metros take 2-3 business days; tier-2/3 cities take 4-5 business days. We use plastic-free, recyclable paper packaging with moisture-barrier liners.",
        "returns_policy": "Because our products are pure ingestible herbal powders, we accept returns within 7 calendar days of delivery if the seal is compromised upon arrival or an incorrect item was delivered. Message us on WhatsApp with photos for an immediate replacement or full refund.",
        "privacy_policy": "Your contact information, delivery address, and phone number are collected solely to fulfill your order and send dispatch notifications via WhatsApp. We never sell, rent, or share personal data with advertisers.",
        "terms_policy": "Products sold by Prinatura are traditional dietary botanical powders. They are not intended to diagnose, treat, cure, or prevent any illness. We advise consulting an Ayurvedic doctor or healthcare professional before taking herbal supplements, especially during pregnancy or under existing medical care.",
        "social_instagram": "https://instagram.com/prinatura",
        "social_facebook": "https://facebook.com/prinatura",
        "hero_product_id": "1",
        "logo_url": "/images/logo.png",
        "admin_name": "Prateek Mishra",
        "footer_herbal_title": "Herbal Collection",
        "footer_herbal_links": json.dumps([
            {"label": "Organic Moringa Leaf Powder", "url": "#catalog", "category": "Herbal Powders"},
            {"label": "Wild Awla (Amla) Powder", "url": "#catalog", "category": "Herbal Powders"},
            {"label": "Pure Single-Origin Turmeric Powder", "url": "#catalog", "category": "Herbal Powders"}
        ]),
        "story_subtitle": "Ethical Sourcing & Heritage",
        "story_title": "Rooted in Nature, Verified by Modern Science",
        "story_pillar1_title": "Smallholder Farms",
        "story_pillar1_desc": "Direct fair-trade procurement supporting regenerative soil practices across rural India.",
        "story_pillar2_title": "Shade Dehydration",
        "story_pillar2_desc": "Drying below 40°C prevents heat destruction of delicate enzymes, tannins, and vitamins.",
        "story_pillar3_title": "Transparent Testing",
        "story_pillar3_desc": "Every production run is screened for microbials and heavy metals before packaging.",
        "razorpay_enabled": "0",
        "razorpay_mode": "test",
        "razorpay_key_id": "",
        "razorpay_key_secret": ""
    }
    for k, v in default_settings.items():
        cursor.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))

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
    try:
        cursor.execute("DELETE FROM sqlite_sequence WHERE name='products'")
    except Exception:
        pass
    herbal_products = [
        (
            "Moringa Powder",
            "Moringa oleifera",
            "moringa-powder",
            "Herbal Powders",
            279.0,
            349.0,
            150,
            "/images/products/moringa-powder-200g.jpg",
            "Shade-dried, stone-ground Moringa oleifera leaf powder harvested from organic regenerative farms. A natural source of essential nutrients, plant protein, iron, and potent antioxidants to support your daily wellness.",
            "100% Pure Organic Moringa Leaf Powder (Moringa oleifera). No added starch, sugar, fillers, or preservatives.",
            "Shade-dried below 40°C • FSSAI Certified • Lab Screened for Heavy Metals & Microbials",
            json.dumps([
                {
                    "size": "200 g",
                    "price": 279.0,
                    "mrp": 349.0,
                    "discount": "20%",
                    "stock": 100,
                    "image_url": "/images/products/moringa-powder-200g.jpg",
                    "images": [
                        "/images/products/moringa-powder-200g.jpg",
                        "/images/products/moringa-200g-front.jpg",
                        "/images/products/moringa-200g-nutrients.jpg",
                        "/images/products/moringa-200g-purity.jpg",
                        "/images/products/moringa-200g-farm-to-home.jpg",
                        "/images/products/moringa-200g-benefits.jpg",
                        "/images/products/moringa-200g-how-to-use.jpg",
                        "/images/products/moringa-200g-why-superfood.jpg"
                    ]
                },
                {
                    "size": "400 g",
                    "price": 449.0,
                    "mrp": 549.0,
                    "discount": "18%",
                    "stock": 50,
                    "image_url": "/images/products/moringa-powder.jpg",
                    "images": ["/images/products/moringa-powder.jpg"]
                }
            ]),
            "BESTSELLER",
            4.96,
            142
        ),
        (
            "Awla Powder",
            "Phyllanthus emblica",
            "awla-powder",
            "Immunity & Wellness",
            279.0,
            349.0,
            120,
            "/images/products/amla-powder-200g.jpg",
            "Sun-dried, deseeded Indian gooseberries (Awla / Amla), micro-pulverized for optimal absorption. Celebrated in Ayurveda as a premier Rasayana and natural whole-food source of Vitamin C and heat-stable tannins.",
            "100% Pure Deseeded Indian Gooseberry Pulp Powder (Awla / Phyllanthus emblica). Zero synthetic additives.",
            "Deseeded pulp only • Rich in Vitamin C • 100% Whole Plant • Heavy Metal Tested",
            json.dumps([
                {
                    "size": "200 g",
                    "price": 279.0,
                    "mrp": 349.0,
                    "discount": "20%",
                    "stock": 80,
                    "image_url": "/images/products/amla-powder-200g.jpg",
                    "images": [
                        "/images/products/amla-powder-200g.jpg",
                        "/images/products/amla-200g-front.jpg",
                        "/images/products/amla-200g-info2.avif",
                        "/images/products/amla-200g-recipes.jpg",
                        "/images/products/amla-200g-info4.avif",
                        "/images/products/amla-200g-sourced.jpg",
                        "/images/products/amla-200g-why.jpg"
                    ]
                },
                {
                    "size": "400 g",
                    "price": 479.0,
                    "mrp": 599.0,
                    "discount": "20%",
                    "stock": 40,
                    "image_url": "/images/products/amla-powder.jpg",
                    "images": ["/images/products/amla-powder.jpg"]
                }
            ]),
            "IMMUNITY",
            4.94,
            118
        ),
        (
            "Turmeric Powder",
            "Curcuma longa",
            "turmeric-powder",
            "Herbal Powders",
            249.0,
            299.0,
            130,
            "/images/products/turmeric-powder-200g.jpg",
            "जीवनस्य सौन्दर्यम् — Pure golden single-origin turmeric rhizome powder naturally rich in bio-active curcumin. Stone-ground slowly to retain essential volatile oils and therapeutic plant integrity.",
            "100% Pure Turmeric Rhizome Powder (Curcuma longa). Free from artificial coloring, lead chromate, or polishing agents.",
            "High Natural Curcumin • Zero Chemical Polishing • Batch Purity Tested",
            json.dumps([
                {
                    "size": "200 g",
                    "price": 249.0,
                    "mrp": 299.0,
                    "discount": "17%",
                    "stock": 90,
                    "image_url": "/images/products/turmeric-powder-200g.jpg",
                    "images": [
                        "/images/products/turmeric-powder-200g.jpg",
                        "/images/products/turmeric-200g-splash.jpg",
                        "/images/products/turmeric-200g-info3.avif",
                        "/images/products/turmeric-200g-cooking.jpg",
                        "/images/products/turmeric-200g-info5.avif",
                        "/images/products/turmeric-200g-info6.avif",
                        "/images/products/turmeric-200g-why.jpg"
                    ]
                },
                {
                    "size": "400 g",
                    "price": 399.0,
                    "mrp": 499.0,
                    "discount": "20%",
                    "stock": 40,
                    "image_url": "/images/products/turmeric-powder.jpg",
                    "images": ["/images/products/turmeric-powder.jpg"]
                }
            ]),
            "GOLDEN HERB",
            4.98,
            165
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
