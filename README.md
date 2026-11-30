# 🌿 AAYUSUKHAM — Pure.Natural.Organic | Premium Herbal Powders E-Commerce

A responsive, full-stack e-commerce platform crafted for **Prinatura** — an Indian organic wellness and single-herb botanicals dispensary based in Jabalpur, Madhya Pradesh (selling pure powders such as **Moringa, Neem, Ashwagandha, Amla, and Tulsi** in ₹ INR).

- **Brand Name:** Prinatura
- **Tagline:** Pure.Natural.Organic
- **Contact:** Prateek Mishra
- **Email:** prinaturagreen@gmail.com
- **Phone / WhatsApp:** +91 94247 04981
- **Origin & Facility Address:** Plot no.851, scheme 41 near prince viraj hotel, Jabalpur, Madhya Pradesh

Featuring a **Tata Organic-inspired botanical visual identity**, customer account management with saved addresses, automated **WhatsApp order dispatch**, and a **protected operations console** for order lifecycle management.

---

## 🎨 Visual Identity & Botanical Palette

Taking direct inspiration from **Tata Organic / Tata Sampann Organic**:
- **Forest Deep (`#19381E`) & Herbal Green (`#26522E`)**: Botanical authority, calm trust, and natural leaves.
- **Muted Sage (`#536255`)**: Secondary text, subtle borders, and harmonious accents.
- **Unbleached Warm Cream & Parchment (`#FAF7F0` & `#F3EFE4`)**: Gentle canvas representing natural craft packaging.
- **Turmeric Gold (`#D97706`)**: Restrained warm golden highlights for badges and calls to action.
- **Soil Charcoal (`#1E241E`)**: High-contrast, readable typography.

---

## 🚀 Quick Launch Guide

### 1. Prerequisites
- Python 3.8+ (Zero external pip dependencies required — runs completely on Python's robust standard library).

### 2. Start the Server
Open PowerShell or your command line in the project folder:
```powershell
cd C:\Users\LENOVO\.gemini\antigravity\scratch\pinaturagreen
python server.py
```

Or double-click `start_store.bat`.

### 3. Access URLs
- **Customer Storefront:** [http://localhost:5000](http://localhost:5000)
- **Protected Admin Operations Console:** [http://localhost:5000/admin](http://localhost:5000/admin)

---

## 📱 WhatsApp Ordering Workflow

1. **Browsing & Variant Selection:**
   - Customers select pack sizes (**100 g, 250 g, 500 g**) directly on the product grid or detail modal.
   - Prices update dynamically in Indian Rupees (₹).
2. **Account Requirement:**
   - Customers must create an account or sign in to complete checkout. Cart contents are preserved across login.
3. **Delivery Address Validation:**
   - Collects customer's recipient name, 10-digit WhatsApp number, street address, city, state, and 6-digit postal PIN code.
4. **Order Summary & Shipping Calculation:**
   - Free shipping is automatically applied if the subtotal meets the threshold (default: ₹499), or adds standard delivery fee (default: ₹49).
5. **Database Order Persistence:**
   - The order is **saved to the SQLite database first** with unique order code `#RR-YYMM-XXXX` and status `Pending WhatsApp confirmation`.
6. **WhatsApp Dispatch (`wa.me`):**
   - Automatically opens `https://wa.me/<whatsapp_number>?text=...` with pre-formatted items, pack sizes, total amount, and delivery address.
7. **Offline & Fallback Support:**
   - If WhatsApp is not installed or web WhatsApp is blocked, an Order Success confirmation modal displays the order reference number, an instant one-click "Copy Order Message" button, and store phone details.

---

## 🔐 Protected Admin Operations Console (`/admin`)

- **URL:** [http://localhost:5000/admin](http://localhost:5000/admin)
- **Default Email:** `admin@pinaturagreen.com`
- **Default Password:** `admin123`
*(Admin registration is not exposed publicly; authentication is verified on the server).*

### Admin Capabilities:
1. **Executive Dashboard & KPIs:**
   - Total revenue, total orders placed, pending confirmations, active products, and customer counts.
   - **Low Inventory Alert Banner:** Highlights products with 25 or fewer units in stock.
2. **Live Order Management & Status Dispatch:**
   - Filter orders by status: `Pending WhatsApp confirmation`, `Confirmed`, `Processing`, `Shipped`, `Completed`, `Cancelled`.
   - Update status in real time — updates reflect immediately in the customer's portal under "My Orders".
   - Internal staff notes (e.g., UPI transaction references, courier tracking numbers).
   - "Message Customer on WhatsApp" button to send pre-formatted status notifications directly to the customer's phone.
3. **Product Catalog CRUD:**
   - Add/edit products with Botanical / Sanskrit names, category, pack size variants with custom prices, stock, badges, and laboratory certification notes.
   - Soft-archive or permanently delete items.
4. **Categories Management:**
   - Create, edit, and organize categories with custom emoji icons.
5. **Customer Accounts Directory:**
   - View customer order history, total spend, and delivery locations without exposing passwords.
6. **Storefront & WhatsApp Settings:**
   - Change the recipient WhatsApp Business number.
   - Customize store name, tagline, announcement banner, currency, and free shipping rules.
   - **Editable Brand Story & Quality Promise:** Update sourcing, lab testing notes, and ethical harvesting claims.
   - **Editable Policies:** Shipping, returns/cancellations, privacy policy, and terms of service.

---

## 📋 Owner Checklist Before Production

Before launching to live customers, replace the following demo values:

| Setting / Value | Where to Edit | Demo Value | Action Required |
|---|---|---|---|
| **Store WhatsApp Number** | `/admin` → Settings | `919876543210` | Replace with your verified WhatsApp Business mobile number (country code + 10 digits). |
| **Admin Password** | Server / Database | `admin123` | Change default admin password to a strong secret. |
| **Support Email & Phone** | `/admin` → Settings | `care@rootandritual.in` | Replace with your actual customer support email and phone. |
| **Store Name & Brand** | `/admin` → Settings | `Root & Ritual` | Retain Root & Ritual or adjust to your brand name. |
| **Product Prices & Stock** | `/admin` → Products | Demo seed data | Review prices for 100g, 250g, and 500g packs and set actual inventory counts. |
| **Laboratory Certifications** | `/admin` → Products | Batch-tested heavy metal safe | Input actual FSSAI license numbers and laboratory testing certificates. |
| **Shipping & Return Policies**| `/admin` → Settings | Standard templates | Customize based on your courier partner agreements. |

---

## 🗄️ Database Schema & File Structure

```
pinaturagreen/
├── database.py             # SQLite schema, migrations & seed herbal catalog
├── server.py               # Multithreaded HTTP Server & REST API router
├── start_store.bat         # One-click Windows launch script
├── .env.example            # Environment variables template
├── pinaturagreen.db        # SQLite database (auto-created on startup)
└── public/                 # Static web assets
    ├── index.html          # Tata Organic-inspired customer storefront
    ├── admin.html          # Protected operations console
    ├── css/
    │   └── styles.css      # Design system, earthy palette & responsive layouts
    └── js/
        ├── app.js          # Customer SPA, cart drawer, checkout & auth controller
        └── admin.js        # Admin portal, live order updates & settings controller
```

---

## 🌿 Sample Herbal Powders Seeded

1. **Organic Moringa Leaf Powder** (*Moringa oleifera* / Shigru) — 100g (₹199), 250g (₹449), 500g (₹799)
2. **Wildcrafted Neem Leaf Powder** (*Azadirachta indica* / Nimba) — 100g (₹149), 250g (₹329), 500g (₹599)
3. **KSM Ayurvedic Ashwagandha Root Powder** (*Withania somnifera*) — 100g (₹299), 250g (₹649), 500g (₹1,199)
4. **Sun-Dried Amla Fruit Powder** (*Phyllanthus emblica* / Amalaki) — 100g (₹179), 250g (₹399), 500g (₹729)
5. **Holy Basil Tulsi Powder** (*Ocimum sanctum* / Tulasi) — 100g (₹189), 250g (₹419), 500g (₹749)
6. **Pure Kasturi Manjal Wild Turmeric** (*Curcuma aromatica*) — 100g (₹249), 250g (₹549), 500g (₹999)
7. **Traditional Triphala Churna** (Three Fruits Synergy) — 100g (₹169), 250g (₹379), 500g (₹689)
8. **Organic Shatavari Root Powder** (*Asparagus racemosus*) — 100g (₹329), 250g (₹749), 500g (₹1,399)
