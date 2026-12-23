import http.server
import socketserver
import json
import os
import mimetypes
import urllib.parse
import urllib.request
import urllib.error
import hmac
import hashlib
from datetime import datetime, timedelta
import secrets
import sqlite3
import re
import base64
from database import get_db, init_db, hash_password, verify_password

PORT = 5000
mimetypes.add_type('image/avif', '.avif')
mimetypes.add_type('image/webp', '.webp')
PUBLIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")

def generate_session_token(user_id: int, role: str) -> str:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.utcnow() + timedelta(days=7)
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        INSERT INTO sessions (token, user_id, role, expires_at)
        VALUES (?, ?, ?, ?)
    ''', (token, user_id, role, expires_at.isoformat()))
    conn.commit()
    conn.close()
    return token

def get_user_from_token(token: str):
    if not token:
        return None
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT s.token, s.expires_at, u.id, u.name, u.email, u.phone, u.address, u.city, u.state, u.postal_code, u.role
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.token = ?
    ''', (token,))
    row = cursor.fetchone()
    conn.close()
    if not row:
        return None
    expires_at = datetime.fromisoformat(row["expires_at"])
    if expires_at < datetime.utcnow():
        return None
    return dict(row)

def validate_email_address(email: str) -> tuple[bool, str]:
    if not email:
        return False, "Email address is required"
    email = email.strip().lower()

    # 1. Regex check
    email_regex = r'^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$'
    if not re.match(email_regex, email) or ".." in email or len(email) > 254:
        return False, "Please provide a valid email format (e.g. name@domain.com)"

    parts = email.split('@')
    if len(parts) != 2:
        return False, "Invalid email address structure"

    local, domain = parts
    if len(local) > 64:
        return False, "Email username is too long"

    if '.' not in domain:
        return False, "Email domain must include a valid extension (e.g. .com, .in)"

    domain_parts = domain.split('.')
    tld = domain_parts[-1]
    if len(tld) < 2 or not tld.isalpha():
        return False, "Email top-level domain is invalid (must be at least 2 letters, e.g. .com)"

    # 2. Block disposable/temporary email providers
    disposable_domains = {
        'mailinator.com', 'tempmail.com', '10minutemail.com', 'guerrillamail.com',
        'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'sharklasers.com',
        'getairmail.com', 'dispostable.com', 'temp-mail.org', 'fakeinbox.com'
    }
    if domain in disposable_domains:
        return False, "Temporary / disposable email addresses are not permitted. Please use a permanent email."

    # 3. Detect domain typos
    common_typos = {
        'gamil.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmaill.com': 'gmail.com',
        'gamil.co': 'gmail.com', 'gmial.com': 'gmail.com',
        'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com',
        'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com',
        'outlok.com': 'outlook.com', 'outloo.com': 'outlook.com'
    }
    if domain in common_typos:
        return False, f"Domain typo detected: did you mean @{common_typos[domain]}?"

    # 4. Optional DNS / socket check
    trusted_domains = {'pinaturagreen.com', 'prinatura.com', 'localhost', 'prinaturagreen.in'}
    if domain in trusted_domains:
        return True, "Valid email"

    try:
        import socket
        socket.setdefaulttimeout(1.5)
        socket.getaddrinfo(domain, 80, socket.AF_UNSPEC, socket.SOCK_STREAM)
    except socket.gaierror:
        try:
            socket.getaddrinfo('google.com', 80)
            return False, f"Domain '@{domain}' could not be reached or does not exist"
        except Exception:
            pass  # Offline / sandbox mode fallback
    except Exception:
        pass

    return True, "Valid email"

def generate_otp() -> str:
    return f"{secrets.randbelow(900000) + 100000:06d}"

def get_settings_dict(include_secrets: bool = False):
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT key, value FROM settings")
    settings = {r["key"]: r["value"] for r in cursor.fetchall()}
    conn.close()

    key_id = (settings.get("razorpay_key_id") or "").strip()
    key_secret = (settings.get("razorpay_key_secret") or "").strip()
    enabled = (settings.get("razorpay_enabled") or "0").strip()
    settings["razorpay_ready"] = "1" if (enabled == "1" and key_id and key_secret) else "0"

    if not include_secrets:
        settings.pop("razorpay_key_secret", None)
    return settings

class PinaturaHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Enable CORS and disable aggressive caching for development
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def get_auth_token(self):
        auth_header = self.headers.get('Authorization', '')
        if auth_header.startswith('Bearer '):
            return auth_header[7:].strip()
        cookie = self.headers.get('Cookie', '')
        for part in cookie.split(';'):
            part = part.strip()
            if part.startswith('pinatura_token='):
                return part.split('=', 1)[1]
        return None

    def read_json_body(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            if content_length == 0:
                return {}
            raw_body = self.rfile.read(content_length).decode('utf-8')
            return json.loads(raw_body)
        except Exception:
            return None

    def send_json(self, data, status_code=200):
        body = json.dumps(data).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, message, status_code=400):
        self.send_json({"error": message, "success": False}, status_code=status_code)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        # Static routing
        if path == "/" or path == "/index.html":
            return self.serve_file(os.path.join(PUBLIC_DIR, "index.html"), "text/html; charset=utf-8")
        if path == "/admin" or path == "/admin/" or path == "/admin.html":
            return self.serve_file(os.path.join(PUBLIC_DIR, "admin.html"), "text/html; charset=utf-8")
        if path == "/product" or path == "/product/" or path == "/product.html" or path.startswith("/product/"):
            return self.serve_file(os.path.join(PUBLIC_DIR, "product.html"), "text/html; charset=utf-8")
        
        # Static files in /css, /js, /images
        if path.startswith("/css/") or path.startswith("/js/") or path.startswith("/images/") or path.endswith(".ico"):
            local_path = os.path.join(PUBLIC_DIR, path.lstrip("/"))
            if os.path.isfile(local_path):
                content_type, _ = mimetypes.guess_type(local_path)
                return self.serve_file(local_path, content_type or "application/octet-stream")

        # -------------------------------------------------------------
        # Public API Endpoints
        # -------------------------------------------------------------
        if path == "/api/settings":
            settings = get_settings_dict()
            return self.send_json({"success": True, "settings": settings})

        if path == "/api/categories":
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM categories ORDER BY id ASC")
            categories = [dict(r) for r in cursor.fetchall()]
            conn.close()
            return self.send_json({"success": True, "categories": categories})

        if path == "/api/auth/me":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)
            clean_user = {
                "id": user["id"],
                "name": user["name"],
                "email": user["email"],
                "phone": user["phone"],
                "address": user["address"],
                "city": user.get("city") or "",
                "state": user.get("state") or "",
                "postal_code": user.get("postal_code") or "",
                "role": user["role"]
            }
            return self.send_json({"success": True, "user": clean_user})

        # Customer Saved Addresses
        if path == "/api/user/addresses":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC", (user["id"],))
            addresses = [dict(r) for r in cursor.fetchall()]
            conn.close()
            return self.send_json({"success": True, "addresses": addresses})

        # Products Listing with search, category & sorting
        if path == "/api/products":
            conn = get_db()
            cursor = conn.cursor()
            category = query.get("category", [None])[0]
            search = query.get("search", [None])[0]
            sort = query.get("sort", ["featured"])[0]

            sql = "SELECT * FROM products WHERE is_active = 1"
            params = []

            if category and category.lower() != "all":
                sql += " AND category = ?"
                params.append(category)

            if search:
                sql += " AND (name LIKE ? OR description LIKE ? OR botanical_name LIKE ?)"
                params.append(f"%{search}%")
                params.append(f"%{search}%")
                params.append(f"%{search}%")

            if sort == "price-asc":
                sql += " ORDER BY price ASC"
            elif sort == "price-desc":
                sql += " ORDER BY price DESC"
            elif sort == "rating":
                sql += " ORDER BY rating DESC"
            elif sort == "name":
                sql += " ORDER BY name ASC"
            else:
                sql += " ORDER BY id ASC"

            cursor.execute(sql, params)
            rows = cursor.fetchall()
            products = []
            for r in rows:
                p = dict(r)
                try:
                    p["variants"] = json.loads(p["variants_json"]) if p.get("variants_json") else []
                except Exception:
                    p["variants"] = []
                products.append(p)

            conn.close()
            return self.send_json({"success": True, "products": products})

        if path.startswith("/api/products/"):
            prod_ref = urllib.parse.unquote(path.split("/")[-1]).strip()
            conn = get_db()
            cursor = conn.cursor()
            if prod_ref.isdigit():
                cursor.execute("SELECT * FROM products WHERE id = ?", (int(prod_ref),))
            else:
                cursor.execute("SELECT * FROM products WHERE slug = ?", (prod_ref,))
            prod = cursor.fetchone()
            conn.close()
            if not prod:
                return self.send_error_json("Product not found", 404)
            p = dict(prod)
            try:
                p["variants"] = json.loads(p["variants_json"]) if p.get("variants_json") else []
            except Exception:
                p["variants"] = []
            return self.send_json({"success": True, "product": p})

        if path == "/api/user/orders":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC
            ''', (user["id"],))
            rows = cursor.fetchall()
            conn.close()
            orders = []
            for r in rows:
                o = dict(r)
                try:
                    o["items"] = json.loads(o["items_json"])
                except Exception:
                    o["items"] = []
                orders.append(o)
            return self.send_json({"success": True, "orders": orders})

        if path.startswith("/api/orders/"):
            order_id = path.split("/")[-1]
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
            row = cursor.fetchone()
            conn.close()
            if not row:
                return self.send_error_json("Order not found", 404)
            order = dict(row)
            try:
                order["items"] = json.loads(order["items_json"])
            except Exception:
                order["items"] = []
            return self.send_json({"success": True, "order": order})

        # -------------------------------------------------------------
        # Admin Endpoints (Protected by role == 'admin')
        # -------------------------------------------------------------
        if path == "/api/admin/check":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)
            return self.send_json({"success": True, "user": user})

        if path == "/api/admin/razorpay-config":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)
            settings = get_settings_dict(include_secrets=True)
            secret = (settings.get("razorpay_key_secret") or "").strip()
            secret_hint = ("••••" + secret[-4:]) if len(secret) >= 4 else ("••••" if secret else "")
            return self.send_json({
                "success": True,
                "razorpay_enabled": settings.get("razorpay_enabled", "0"),
                "razorpay_mode": settings.get("razorpay_mode", "test"),
                "razorpay_key_id": settings.get("razorpay_key_id", ""),
                "has_secret": bool(secret),
                "secret_hint": secret_hint
            })

        if path == "/api/admin/stats":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT COUNT(*) as total_orders, COALESCE(SUM(total_amount), 0) as total_revenue FROM orders")
            order_stats = cursor.fetchone()
            
            cursor.execute("SELECT COUNT(*) as pending_count FROM orders WHERE status LIKE 'Pending%'")
            pending_stats = cursor.fetchone()

            cursor.execute("SELECT COUNT(*) as total_users FROM users WHERE role = 'user'")
            user_stats = cursor.fetchone()

            cursor.execute("SELECT COUNT(*) as total_products FROM products WHERE is_active = 1")
            prod_stats = cursor.fetchone()

            # Low stock products (stock <= 25)
            cursor.execute("SELECT id, name, stock, category FROM products WHERE is_active = 1 AND stock <= 25 ORDER BY stock ASC")
            low_stock = [dict(r) for r in cursor.fetchall()]

            cursor.execute('''
                SELECT status, COUNT(*) as count FROM orders GROUP BY status
            ''')
            status_dist = {r["status"]: r["count"] for r in cursor.fetchall()}

            cursor.execute('''
                SELECT * FROM orders ORDER BY created_at DESC LIMIT 5
            ''')
            recent_rows = cursor.fetchall()
            recent_orders = []
            for r in recent_rows:
                o = dict(r)
                try:
                    o["items"] = json.loads(o["items_json"])
                except Exception:
                    o["items"] = []
                recent_orders.append(o)

            conn.close()
            return self.send_json({
                "success": True,
                "stats": {
                    "total_orders": order_stats["total_orders"],
                    "total_revenue": round(order_stats["total_revenue"], 2),
                    "pending_orders": pending_stats["pending_count"],
                    "total_users": user_stats["total_users"],
                    "total_products": prod_stats["total_products"],
                    "status_distribution": status_dist,
                    "low_stock": low_stock,
                    "recent_orders": recent_orders
                }
            })

        if path == "/api/admin/orders":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            status_filter = query.get("status", [None])[0]
            conn = get_db()
            cursor = conn.cursor()
            if status_filter and status_filter.lower() != "all":
                cursor.execute("SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC", (status_filter,))
            else:
                cursor.execute("SELECT * FROM orders ORDER BY created_at DESC")
            rows = cursor.fetchall()
            conn.close()

            orders = []
            for r in rows:
                o = dict(r)
                try:
                    o["items"] = json.loads(o["items_json"])
                except Exception:
                    o["items"] = []
                orders.append(o)
            return self.send_json({"success": True, "orders": orders})

        if path == "/api/admin/products":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM products ORDER BY id DESC")
            rows = cursor.fetchall()
            products = []
            for r in rows:
                p = dict(r)
                try:
                    p["variants"] = json.loads(p["variants_json"]) if p.get("variants_json") else []
                except Exception:
                    p["variants"] = []
                products.append(p)
            conn.close()
            return self.send_json({"success": True, "products": products})

        if path == "/api/admin/categories":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                SELECT c.*, COUNT(p.id) as product_count
                FROM categories c
                LEFT JOIN products p ON c.name = p.category AND p.is_active = 1
                GROUP BY c.id
                ORDER BY c.id ASC
            ''')
            categories = [dict(r) for r in cursor.fetchall()]
            conn.close()
            return self.send_json({"success": True, "categories": categories})

        if path == "/api/admin/customers":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                SELECT u.id, u.name, u.email, u.phone, u.city, u.state, u.postal_code, u.created_at,
                       COUNT(o.id) as order_count, COALESCE(SUM(o.total_amount), 0) as total_spent
                FROM users u
                LEFT JOIN orders o ON u.id = o.user_id
                WHERE u.role = 'user'
                GROUP BY u.id
                ORDER BY u.created_at DESC
            ''')
            customers = [dict(r) for r in cursor.fetchall()]
            conn.close()
            return self.send_json({"success": True, "customers": customers})

        return self.serve_file(os.path.join(PUBLIC_DIR, "index.html"), "text/html; charset=utf-8")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        body = self.read_json_body()
        if body is None:
            return self.send_error_json("Invalid JSON body", 400)

        # -------------------------------------------------------------
        # User Authentication & Recovery
        # -------------------------------------------------------------
        if path == "/api/auth/validate-email":
            email = (body.get("email") or "").strip().lower()
            is_valid, msg = validate_email_address(email)
            return self.send_json({"success": True, "valid": is_valid, "message": msg})

        if path == "/api/auth/register":
            name = (body.get("name") or "").strip()
            email = (body.get("email") or "").strip().lower()
            phone = (body.get("phone") or "").strip()
            password = body.get("password") or ""
            address = (body.get("address") or "").strip()
            city = (body.get("city") or "").strip()
            state = (body.get("state") or "").strip()
            postal_code = (body.get("postal_code") or "").strip()

            if not name or not email or not password or not phone:
                return self.send_error_json("Name, email, phone, and password are required")

            # Validate email ID strictly
            is_valid, err_msg = validate_email_address(email)
            if not is_valid:
                return self.send_error_json(err_msg)

            if len(password) < 6:
                return self.send_error_json("Password must be at least 6 characters")

            # Validate phone number
            clean_phone = re.sub(r'[^0-9]', '', phone)
            if len(clean_phone) < 10:
                return self.send_error_json("Please provide a valid 10-digit phone number")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT id FROM users WHERE email = ?", (email,))
            if cursor.fetchone():
                conn.close()
                return self.send_error_json("An account with this email already exists")

            hashed, salt = hash_password(password)
            try:
                cursor.execute('''
                    INSERT INTO users (name, email, phone, password_hash, salt, address, city, state, postal_code, role, email_verified)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', 0)
                ''', (name, email, phone, hashed, salt, address, city, state, postal_code))
                user_id = cursor.lastrowid

                # Save default address if provided
                if address and city and postal_code:
                    cursor.execute('''
                        INSERT INTO addresses (user_id, label, full_name, phone, street_address, city, state, postal_code, is_default)
                        VALUES (?, 'Home', ?, ?, ?, ?, ?, ?, 1)
                    ''', (user_id, name, phone, address, city, state, postal_code))

                # Generate 6-digit OTP for email verification
                otp_code = generate_otp()
                temp_token = secrets.token_urlsafe(32)
                expires_at = (datetime.utcnow() + timedelta(minutes=10)).isoformat()
                cursor.execute('''
                    INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                    VALUES (?, ?, ?, ?, 'register', ?)
                ''', (email, user_id, otp_code, temp_token, expires_at))

                conn.commit()
            except Exception as e:
                conn.close()
                return self.send_error_json(f"Registration failed: {str(e)}")
            conn.close()

            print(f"[OTP DISPATCH] 6-digit verification code for {email}: {otp_code}")
            return self.send_json({
                "success": True,
                "requires_otp": True,
                "email": email,
                "temp_token": temp_token,
                "purpose": "register",
                "message": f"Account created! A 6-digit verification code has been sent to {email}.",
                "demo_otp": otp_code
            })

        if path == "/api/auth/login":
            email = (body.get("email") or "").strip().lower()
            password = body.get("password") or ""

            if not email or not password:
                return self.send_error_json("Email and password are required")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM users WHERE email = ?", (email,))
            user = cursor.fetchone()

            if not user:
                is_valid, err_msg = validate_email_address(email)
                if not is_valid:
                    conn.close()
                    return self.send_error_json(err_msg)
                conn.close()
                return self.send_error_json("Invalid email or password", 401)

            if not user or not verify_password(password, user["password_hash"], user["salt"]):
                conn.close()
                return self.send_error_json("Invalid email or password", 401)

            # If user is staff admin, direct login
            if user["role"] == "admin":
                conn.close()
                token = generate_session_token(user["id"], user["role"])
                return self.send_json({
                    "success": True,
                    "token": token,
                    "user": {
                        "id": user["id"],
                        "name": user["name"],
                        "email": user["email"],
                        "phone": user["phone"],
                        "address": user["address"],
                        "city": user["city"],
                        "state": user["state"],
                        "postal_code": user["postal_code"],
                        "role": user["role"]
                    }
                })

            # For customer login, generate 6-digit OTP verification code
            otp_code = generate_otp()
            temp_token = secrets.token_urlsafe(32)
            expires_at = (datetime.utcnow() + timedelta(minutes=10)).isoformat()
            cursor.execute('''
                INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                VALUES (?, ?, ?, ?, 'login', ?)
            ''', (email, user["id"], otp_code, temp_token, expires_at))
            conn.commit()
            conn.close()

            print(f"[OTP DISPATCH] 6-digit login verification code for {email}: {otp_code}")
            return self.send_json({
                "success": True,
                "requires_otp": True,
                "email": email,
                "temp_token": temp_token,
                "purpose": "login",
                "message": f"A 6-digit verification code has been sent to {email}.",
                "demo_otp": otp_code
            })

        if path == "/api/auth/verify-otp":
            email = (body.get("email") or "").strip().lower()
            otp_code = (body.get("otp") or "").strip()
            temp_token = (body.get("temp_token") or "").strip()

            if not email or not otp_code:
                return self.send_error_json("Email and 6-digit OTP code are required")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                SELECT * FROM email_otps
                WHERE email = ? AND otp_code = ? AND used = 0
                ORDER BY id DESC LIMIT 1
            ''', (email, otp_code))
            otp_record = cursor.fetchone()

            if not otp_record:
                conn.close()
                return self.send_error_json("Invalid verification code. Please check and try again.", 400)

            # Check expiry
            try:
                expires_at = datetime.fromisoformat(otp_record["expires_at"])
                if expires_at < datetime.utcnow():
                    conn.close()
                    return self.send_error_json("Verification code has expired. Please request a new one.", 400)
            except Exception:
                pass

            # Mark OTP as used
            cursor.execute("UPDATE email_otps SET used = 1 WHERE id = ?", (otp_record["id"],))

            # Fetch user
            cursor.execute("SELECT * FROM users WHERE email = ?", (email,))
            user = cursor.fetchone()
            if not user:
                conn.close()
                return self.send_error_json("User account not found", 404)

            # Mark user verified
            cursor.execute("UPDATE users SET email_verified = 1 WHERE id = ?", (user["id"],))
            conn.commit()
            conn.close()

            token = generate_session_token(user["id"], user["role"])
            return self.send_json({
                "success": True,
                "message": "Email verified successfully! You are now logged in.",
                "token": token,
                "user": {
                    "id": user["id"],
                    "name": user["name"],
                    "email": user["email"],
                    "phone": user["phone"],
                    "address": user["address"],
                    "city": user["city"],
                    "state": user["state"],
                    "postal_code": user["postal_code"],
                    "role": user["role"]
                }
            })

        if path == "/api/auth/resend-otp":
            email = (body.get("email") or "").strip().lower()
            if not email:
                return self.send_error_json("Email is required")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT id FROM users WHERE email = ?", (email,))
            user = cursor.fetchone()
            if not user:
                conn.close()
                return self.send_error_json("No account associated with this email", 404)

            # Rate limiting: 15 seconds cooldown
            cursor.execute('''
                SELECT created_at FROM email_otps
                WHERE email = ? ORDER BY id DESC LIMIT 1
            ''', (email,))
            last_otp = cursor.fetchone()
            if last_otp and last_otp["created_at"]:
                try:
                    last_time = datetime.fromisoformat(last_otp["created_at"].replace("Z", ""))
                    if (datetime.utcnow() - last_time).total_seconds() < 15:
                        conn.close()
                        return self.send_error_json("Please wait 15 seconds before requesting another code", 429)
                except Exception:
                    pass

            otp_code = generate_otp()
            temp_token = secrets.token_urlsafe(32)
            expires_at = (datetime.utcnow() + timedelta(minutes=10)).isoformat()
            cursor.execute('''
                INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                VALUES (?, ?, ?, ?, 'resend', ?)
            ''', (email, user["id"], otp_code, temp_token, expires_at))
            conn.commit()
            conn.close()

            print(f"[OTP DISPATCH] Re-sent 6-digit code for {email}: {otp_code}")
            return self.send_json({
                "success": True,
                "message": f"A fresh verification code has been sent to {email}.",
                "temp_token": temp_token,
                "demo_otp": otp_code
            })

        # Password Recovery
        if path == "/api/auth/forgot-password":
            email = (body.get("email") or "").strip().lower()
            if not email:
                return self.send_error_json("Please provide your registered email address")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT id, name FROM users WHERE email = ?", (email,))
            user = cursor.fetchone()
            if not user:
                conn.close()
                # For security, return generic success
                return self.send_json({
                    "success": True,
                    "message": "If an account exists with this email, a reset code has been sent."
                })

            reset_token = secrets.token_hex(20)
            expires_at = datetime.utcnow() + timedelta(hours=2)
            cursor.execute('''
                INSERT INTO password_resets (token, user_id, expires_at)
                VALUES (?, ?, ?)
            ''', (reset_token, user["id"], expires_at.isoformat()))
            conn.commit()
            conn.close()

            return self.send_json({
                "success": True,
                "reset_token": reset_token,
                "message": f"Password reset instructions have been generated for {email}."
            })

        if path == "/api/auth/reset-password":
            token_str = (body.get("token") or "").strip()
            new_password = body.get("new_password") or ""

            if not token_str or not new_password:
                return self.send_error_json("Reset token and new password are required")
            if len(new_password) < 6:
                return self.send_error_json("New password must be at least 6 characters")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM password_resets WHERE token = ? AND used = 0", (token_str,))
            reset_req = cursor.fetchone()
            if not reset_req:
                conn.close()
                return self.send_error_json("Invalid or expired password reset token")

            expires_at = datetime.fromisoformat(reset_req["expires_at"])
            if expires_at < datetime.utcnow():
                conn.close()
                return self.send_error_json("Reset token has expired. Please request a new one.")

            hashed, salt = hash_password(new_password)
            cursor.execute("UPDATE users SET password_hash = ?, salt = ? WHERE id = ?", (hashed, salt, reset_req["user_id"]))
            cursor.execute("UPDATE password_resets SET used = 1 WHERE token = ?", (token_str,))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Password updated successfully. You can now sign in."})

        if path == "/api/admin/login":
            email = (body.get("email") or "").strip().lower()
            password = body.get("password") or ""

            if not email or not password:
                return self.send_error_json("Email and password are required")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM users WHERE email = ? AND role = 'admin'", (email,))
            admin = cursor.fetchone()
            conn.close()

            if not admin or not verify_password(password, admin["password_hash"], admin["salt"]):
                return self.send_error_json("Invalid administrator credentials", 401)

            token = generate_session_token(admin["id"], "admin")
            return self.send_json({
                "success": True,
                "token": token,
                "user": {
                    "id": admin["id"],
                    "name": admin["name"],
                    "email": admin["email"],
                    "role": "admin"
                }
            })

        if path == "/api/auth/logout":
            token = self.get_auth_token()
            if token:
                conn = get_db()
                cursor = conn.cursor()
                cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
                conn.commit()
                conn.close()
            return self.send_json({"success": True})

        # Update User Profile
        if path == "/api/user/profile":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)

            name = body.get("name", user["name"]).strip()
            phone = body.get("phone", user["phone"]).strip()
            address = body.get("address", user["address"]).strip()
            city = body.get("city", user.get("city", "")).strip()
            state = body.get("state", user.get("state", "")).strip()
            postal_code = body.get("postal_code", user.get("postal_code", "")).strip()

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                UPDATE users SET name = ?, phone = ?, address = ?, city = ?, state = ?, postal_code = ?
                WHERE id = ?
            ''', (name, phone, address, city, state, postal_code, user["id"]))
            conn.commit()
            conn.close()
            return self.send_json({
                "success": True,
                "user": {
                    "id": user["id"],
                    "name": name,
                    "email": user["email"],
                    "phone": phone,
                    "address": address,
                    "city": city,
                    "state": state,
                    "postal_code": postal_code,
                    "role": user["role"]
                }
            })

        # User Add Saved Address
        if path == "/api/user/addresses":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)

            label = (body.get("label") or "Home").strip()
            full_name = (body.get("full_name") or user["name"]).strip()
            phone = (body.get("phone") or user["phone"]).strip()
            street = (body.get("street_address") or "").strip()
            city = (body.get("city") or "").strip()
            state = (body.get("state") or "").strip()
            postal_code = (body.get("postal_code") or "").strip()
            is_default = 1 if body.get("is_default") else 0

            if not street or not city or not postal_code:
                return self.send_error_json("Street, city, and postal code are required")

            conn = get_db()
            cursor = conn.cursor()
            if is_default:
                cursor.execute("UPDATE addresses SET is_default = 0 WHERE user_id = ?", (user["id"],))

            cursor.execute('''
                INSERT INTO addresses (user_id, label, full_name, phone, street_address, city, state, postal_code, is_default)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (user["id"], label, full_name, phone, street, city, state, postal_code, is_default))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Address saved successfully"})

        # -------------------------------------------------------------
        # Customer Order Creation & WhatsApp Redirection Flow
        # -------------------------------------------------------------
        if path == "/api/orders":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Please sign in or create an account to proceed with your order", 401)

            items = body.get("items") or []
            if not items:
                return self.send_error_json("Cart is empty")

            shipping_address = (body.get("shipping_address") or user.get("address") or "").strip()
            city = (body.get("city") or user.get("city") or "").strip()
            state = (body.get("state") or user.get("state") or "").strip()
            postal_code = (body.get("postal_code") or user.get("postal_code") or "").strip()
            customer_phone = (body.get("customer_phone") or user.get("phone") or "").strip()
            notes = (body.get("notes") or "").strip()

            if not shipping_address or not city or not postal_code:
                return self.send_error_json("Complete delivery address, city, and PIN code are required")
            if not customer_phone:
                return self.send_error_json("Contact phone number is required")

            clean_customer_phone = re.sub(r'[^0-9]', '', customer_phone)
            if len(clean_customer_phone) < 10:
                return self.send_error_json("Please provide a valid 10-digit WhatsApp phone number")

            # Validate items & calculate subtotal
            conn = get_db()
            cursor = conn.cursor()

            validated_items = []
            subtotal = 0.0

            for it in items:
                prod_id = it.get("id")
                variant_name = it.get("variant") or "Standard"
                qty = int(it.get("quantity", 1))
                if qty <= 0:
                    continue

                cursor.execute("SELECT id, name, price, variants_json, image_url FROM products WHERE id = ? AND is_active = 1", (prod_id,))
                prod = cursor.fetchone()
                if not prod:
                    continue

                # Check if item matches a specific variant price
                item_unit_price = prod["price"]
                if prod["variants_json"]:
                    try:
                        variants = json.loads(prod["variants_json"])
                        for v in variants:
                            if v.get("size") == variant_name:
                                item_unit_price = float(v.get("price", prod["price"]))
                                break
                    except Exception:
                        pass

                item_total = item_unit_price * qty
                subtotal += item_total
                validated_items.append({
                    "id": prod["id"],
                    "name": prod["name"],
                    "variant": variant_name,
                    "price": item_unit_price,
                    "quantity": qty,
                    "total": item_total,
                    "image_url": prod["image_url"]
                })

            if not validated_items:
                conn.close()
                return self.send_error_json("None of the items in the cart are valid or currently available")

            settings = get_settings_dict()
            store_name = settings.get("store_name", "Prinatura")
            currency = settings.get("currency_symbol", "₹")
            try:
                free_threshold = max(0.0, float(settings.get("free_shipping_threshold") or 0)) if str(settings.get("free_shipping_threshold", "")).strip() != "" else 499.0
            except ValueError:
                free_threshold = 499.0
            try:
                standard_shipping = max(0.0, float(settings.get("standard_shipping_fee") or 0)) if str(settings.get("standard_shipping_fee", "")).strip() != "" else 49.0
            except ValueError:
                standard_shipping = 49.0
            shipping_fee = 0.0 if (subtotal >= free_threshold or standard_shipping <= 0) else standard_shipping
            total_amount = round(subtotal + shipping_fee, 2)

            # Validate store WhatsApp number
            raw_wa = settings.get("whatsapp_number", "919876543210")
            whatsapp_number = re.sub(r'[^0-9]', '', raw_wa)
            if not whatsapp_number or len(whatsapp_number) < 10:
                whatsapp_number = "919876543210"

            # Unique Order Reference: PR-YYMM-XXXX
            order_id = f"PR-{datetime.now().strftime('%y%m')}-{secrets.randbelow(9000) + 1000}"
            payment_method = (body.get("payment_method") or "Online Payment (Pending Gateway)").strip()

            full_delivery_str = f"{shipping_address}, {city}, {state} - {postal_code}"

            if "cash" in payment_method.lower() or "cod" in payment_method.lower():
                initial_status = "Order Placed (Cash on Delivery)"
            else:
                initial_status = "Order Placed (Pending Payment)"

            # Insert order into database
            cursor.execute('''
                INSERT INTO orders (
                    id, user_id, customer_name, customer_email, customer_phone,
                    shipping_address, city, state, postal_code, items_json,
                    subtotal, shipping_fee, total_amount, status, notes, whatsapp_message, payment_method
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                order_id, user["id"], user["name"], user["email"], customer_phone,
                shipping_address, city, state, postal_code, json.dumps(validated_items),
                subtotal, shipping_fee, total_amount, initial_status, notes, "", payment_method
            ))

            # Update customer's saved address profile
            cursor.execute('''
                UPDATE users SET address = ?, city = ?, state = ?, postal_code = ?, phone = ?
                WHERE id = ?
            ''', (shipping_address, city, state, postal_code, customer_phone, user["id"]))

            conn.commit()
            conn.close()

            return self.send_json({
                "success": True,
                "order_id": order_id,
                "total_amount": total_amount,
                "currency": currency,
                "status": initial_status,
                "payment_method": payment_method,
                "customer_name": user["name"],
                "delivery_address": full_delivery_str,
                "items_count": len(validated_items),
                "support_email": settings.get("support_email", "support.prinaturagreen@gmail.com"),
                "support_phone": settings.get("support_phone", "+91 94247 04981"),
                "message": "Order successfully placed and logged in your Prinatura account."
            })

        # -------------------------------------------------------------
        # Razorpay Payment Gateway Endpoints
        # -------------------------------------------------------------
        if path == "/api/payments/razorpay/create-order":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Please sign in or create an account to proceed with your order", 401)

            settings = get_settings_dict(include_secrets=True)
            if settings.get("razorpay_enabled", "0") != "1":
                return self.send_error_json("Razorpay payment gateway is not enabled yet.", 400)

            key_id = (settings.get("razorpay_key_id") or "").strip()
            key_secret = (settings.get("razorpay_key_secret") or "").strip()
            if not key_id or not key_secret:
                return self.send_error_json("Razorpay API keys are not configured. Please add Key ID and Key Secret in Admin Panel.", 400)

            items = body.get("items") or []
            if not items:
                return self.send_error_json("Cart is empty")

            shipping_address = (body.get("shipping_address") or user.get("address") or "").strip()
            city = (body.get("city") or user.get("city") or "").strip()
            state = (body.get("state") or user.get("state") or "").strip()
            postal_code = (body.get("postal_code") or user.get("postal_code") or "").strip()
            customer_phone = (body.get("customer_phone") or user.get("phone") or "").strip()
            notes = (body.get("notes") or "").strip()

            if not shipping_address or not city or not postal_code:
                return self.send_error_json("Complete delivery address, city, and PIN code are required")
            if not customer_phone or len(re.sub(r'[^0-9]', '', customer_phone)) < 10:
                return self.send_error_json("Please provide a valid 10-digit contact phone number")

            conn = get_db()
            cursor = conn.cursor()
            validated_items = []
            subtotal = 0.0

            for it in items:
                prod_id = it.get("id")
                variant_name = it.get("variant") or "Standard"
                qty = int(it.get("quantity", 1))
                if qty <= 0:
                    continue
                cursor.execute("SELECT id, name, price, variants_json, image_url FROM products WHERE id = ? AND is_active = 1", (prod_id,))
                prod = cursor.fetchone()
                if not prod:
                    continue
                item_unit_price = prod["price"]
                if prod["variants_json"]:
                    try:
                        variants = json.loads(prod["variants_json"])
                        for v in variants:
                            if v.get("size") == variant_name:
                                item_unit_price = float(v.get("price", prod["price"]))
                                break
                    except Exception:
                        pass
                item_total = item_unit_price * qty
                subtotal += item_total
                validated_items.append({
                    "id": prod["id"],
                    "name": prod["name"],
                    "variant": variant_name,
                    "price": item_unit_price,
                    "quantity": qty,
                    "total": item_total,
                    "image_url": prod["image_url"]
                })

            if not validated_items:
                conn.close()
                return self.send_error_json("None of the items in the cart are valid or currently available")

            try:
                free_threshold = max(0.0, float(settings.get("free_shipping_threshold") or 0)) if str(settings.get("free_shipping_threshold", "")).strip() != "" else 499.0
            except ValueError:
                free_threshold = 499.0
            try:
                standard_shipping = max(0.0, float(settings.get("standard_shipping_fee") or 0)) if str(settings.get("standard_shipping_fee", "")).strip() != "" else 49.0
            except ValueError:
                standard_shipping = 49.0
            shipping_fee = 0.0 if (subtotal >= free_threshold or standard_shipping <= 0) else standard_shipping
            total_amount = round(subtotal + shipping_fee, 2)
            amount_paise = int(round(total_amount * 100))

            order_id = f"PR-{datetime.now().strftime('%y%m')}-{secrets.randbelow(9000) + 1000}"
            auth_str = base64.b64encode(f"{key_id}:{key_secret}".encode("utf-8")).decode("ascii")
            rzp_payload = json.dumps({
                "amount": amount_paise,
                "currency": "INR",
                "receipt": order_id,
                "notes": {
                    "store_order_id": order_id,
                    "customer_name": user["name"],
                    "customer_email": user["email"],
                    "customer_phone": customer_phone
                }
            }).encode("utf-8")

            rzp_req = urllib.request.Request(
                "https://api.razorpay.com/v1/orders",
                data=rzp_payload,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Basic {auth_str}"
                },
                method="POST"
            )

            try:
                with urllib.request.urlopen(rzp_req, timeout=15) as rzp_resp:
                    rzp_data = json.loads(rzp_resp.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                conn.close()
                err_body = e.read().decode("utf-8", errors="ignore")
                try:
                    err_json = json.loads(err_body)
                    msg = err_json.get("error", {}).get("description") or err_body
                except Exception:
                    msg = err_body or str(e)
                return self.send_error_json(f"Razorpay error: {msg}", 400)
            except Exception as e:
                conn.close()
                return self.send_error_json(f"Could not connect to Razorpay gateway: {str(e)}", 502)

            rzp_order_id = rzp_data.get("id")
            if not rzp_order_id:
                conn.close()
                return self.send_error_json("Failed to initialize Razorpay order", 502)

            payment_method = "Razorpay (UPI, Cards, Netbanking)"
            cursor.execute('''
                INSERT INTO orders (
                    id, user_id, customer_name, customer_email, customer_phone,
                    shipping_address, city, state, postal_code, items_json,
                    subtotal, shipping_fee, total_amount, status, notes, whatsapp_message,
                    payment_method, razorpay_order_id, payment_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                order_id, user["id"], user["name"], user["email"], customer_phone,
                shipping_address, city, state, postal_code, json.dumps(validated_items),
                subtotal, shipping_fee, total_amount, "Pending Payment", notes, "",
                payment_method, rzp_order_id, "pending"
            ))

            cursor.execute('''
                UPDATE users SET address = ?, city = ?, state = ?, postal_code = ?, phone = ?
                WHERE id = ?
            ''', (shipping_address, city, state, postal_code, customer_phone, user["id"]))

            conn.commit()
            conn.close()

            return self.send_json({
                "success": True,
                "order_id": order_id,
                "razorpay_order_id": rzp_order_id,
                "amount": amount_paise,
                "currency": "INR",
                "key_id": key_id,
                "total_amount": total_amount,
                "store_name": settings.get("store_name", "Prinatura"),
                "customer_name": user["name"],
                "customer_email": user["email"],
                "customer_phone": customer_phone
            })

        if path == "/api/payments/razorpay/verify":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)

            order_id = (body.get("order_id") or "").strip()
            rzp_order_id = (body.get("razorpay_order_id") or "").strip()
            rzp_payment_id = (body.get("razorpay_payment_id") or "").strip()
            rzp_signature = (body.get("razorpay_signature") or "").strip()

            if not order_id or not rzp_order_id or not rzp_payment_id or not rzp_signature:
                return self.send_error_json("Incomplete Razorpay payment verification payload")

            settings = get_settings_dict(include_secrets=True)
            key_secret = (settings.get("razorpay_key_secret") or "").strip()
            if not key_secret:
                return self.send_error_json("Razorpay secret key is not configured on server", 500)

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM orders WHERE id = ? AND user_id = ?", (order_id, user["id"]))
            order_row = cursor.fetchone()
            if not order_row:
                conn.close()
                return self.send_error_json("Order not found", 404)

            if order_row["razorpay_order_id"] and order_row["razorpay_order_id"] != rzp_order_id:
                conn.close()
                return self.send_error_json("Razorpay order ID mismatch", 400)

            msg = f"{rzp_order_id}|{rzp_payment_id}".encode("utf-8")
            expected_sig = hmac.new(key_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()

            if not hmac.compare_digest(expected_sig, rzp_signature):
                cursor.execute("UPDATE orders SET payment_status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = ?", (order_id,))
                conn.commit()
                conn.close()
                return self.send_error_json("Payment signature verification failed!", 400)

            cursor.execute('''
                UPDATE orders SET
                    razorpay_payment_id = ?,
                    razorpay_signature = ?,
                    payment_status = 'paid',
                    payment_method = 'Razorpay (Paid)',
                    status = 'Confirmed',
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            ''', (rzp_payment_id, rzp_signature, order_id))
            conn.commit()
            conn.close()

            return self.send_json({
                "success": True,
                "order_id": order_id,
                "payment_id": rzp_payment_id,
                "total_amount": order_row["total_amount"],
                "currency": settings.get("currency_symbol", "₹"),
                "status": "Confirmed",
                "payment_method": f"Razorpay (Paid • {rzp_payment_id})",
                "customer_name": user["name"],
                "support_email": settings.get("support_email", "support.prinaturagreen@gmail.com"),
                "support_phone": settings.get("support_phone", "+91 94247 04981"),
                "message": "Payment verified and order confirmed!"
            })

        if path == "/api/payments/razorpay/mark-failed":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)
            order_id = (body.get("order_id") or "").strip()
            if order_id:
                conn = get_db()
                cursor = conn.cursor()
                cursor.execute('''
                    UPDATE orders SET payment_status = 'failed', status = 'Payment Cancelled', updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND user_id = ? AND payment_status = 'pending'
                ''', (order_id, user["id"]))
                conn.commit()
                conn.close()
            return self.send_json({"success": True})

        # -------------------------------------------------------------
        # Admin Operations Endpoints
        # -------------------------------------------------------------
        if re.match(r"^/api/admin/orders/[^/]+/status$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            order_id = path.split("/")[4]
            new_status = (body.get("status") or "").strip()
            internal_notes = body.get("internal_notes")

            allowed = [
                "Pending WhatsApp confirmation",
                "Confirmed",
                "Processing",
                "Shipped",
                "Completed",
                "Cancelled"
            ]
            if new_status not in allowed:
                return self.send_error_json(f"Invalid status. Choose from: {', '.join(allowed)}")

            conn = get_db()
            cursor = conn.cursor()
            if internal_notes is not None:
                cursor.execute('''
                    UPDATE orders SET status = ?, internal_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
                ''', (new_status, internal_notes.strip(), order_id))
            else:
                cursor.execute('''
                    UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
                ''', (new_status, order_id))

            if cursor.rowcount == 0:
                conn.close()
                return self.send_error_json("Order not found", 404)
            conn.commit()

            cursor.execute("SELECT * FROM orders WHERE id = ?", (order_id,))
            updated_order = dict(cursor.fetchone())
            conn.close()
            try:
                updated_order["items"] = json.loads(updated_order["items_json"])
            except Exception:
                updated_order["items"] = []

            return self.send_json({"success": True, "order": updated_order})

        # Admin: Add / Update Product
        if path == "/api/admin/products":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            name = (body.get("name") or "").strip()
            botanical_name = (body.get("botanical_name") or "").strip()
            category = (body.get("category") or "Herbal Powders").strip()
            price = float(body.get("price") or 0)
            compare_price = float(body.get("compare_price")) if body.get("compare_price") else None
            stock = int(body.get("stock") or 100)
            image_url = (body.get("image_url") or "https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=800&q=80").strip()
            description = (body.get("description") or "").strip()
            ingredients = (body.get("ingredients") or "").strip()
            certifications = (body.get("certifications") or "").strip()
            badge = (body.get("badge") or "").strip().upper() or None
            variants = body.get("variants") or []

            if not name or price <= 0:
                return self.send_error_json("Product name and valid price are required")

            slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') + f"-{secrets.randbelow(1000)}"

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute('''
                INSERT INTO products (
                    name, botanical_name, slug, category, price, compare_price,
                    stock, image_url, description, ingredients, certifications,
                    variants_json, badge
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', (
                name, botanical_name, slug, category, price, compare_price,
                stock, image_url, description, ingredients, certifications,
                json.dumps(variants), badge
            ))
            new_id = cursor.lastrowid
            conn.commit()
            cursor.execute("SELECT * FROM products WHERE id = ?", (new_id,))
            new_product = dict(cursor.fetchone())
            conn.close()
            return self.send_json({"success": True, "product": new_product})

        if re.match(r"^/api/admin/products/[0-9]+$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            prod_id = int(path.split("/")[-1])
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM products WHERE id = ?", (prod_id,))
            existing = cursor.fetchone()
            if not existing:
                conn.close()
                return self.send_error_json("Product not found", 404)

            name = body.get("name", existing["name"]).strip()
            botanical_name = body.get("botanical_name", existing["botanical_name"] or "").strip()
            category = body.get("category", existing["category"]).strip()
            price = float(body.get("price", existing["price"]))
            compare_price = float(body.get("compare_price")) if body.get("compare_price") is not None else existing["compare_price"]
            stock = int(body.get("stock", existing["stock"]))
            image_url = body.get("image_url", existing["image_url"]).strip()
            description = body.get("description", existing["description"]).strip()
            ingredients = body.get("ingredients", existing["ingredients"] or "").strip()
            certifications = body.get("certifications", existing["certifications"] or "").strip()
            badge = body.get("badge", existing["badge"])
            if badge:
                badge = badge.strip().upper()
            is_active = int(body.get("is_active", existing["is_active"]))
            variants = body.get("variants")
            variants_json = json.dumps(variants) if variants is not None else existing["variants_json"]

            cursor.execute('''
                UPDATE products SET
                    name = ?, botanical_name = ?, category = ?, price = ?, compare_price = ?,
                    stock = ?, image_url = ?, description = ?, ingredients = ?,
                    certifications = ?, variants_json = ?, badge = ?, is_active = ?
                WHERE id = ?
            ''', (
                name, botanical_name, category, price, compare_price,
                stock, image_url, description, ingredients,
                certifications, variants_json, badge, is_active, prod_id
            ))
            conn.commit()
            cursor.execute("SELECT * FROM products WHERE id = ?", (prod_id,))
            updated_product = dict(cursor.fetchone())
            conn.close()
            return self.send_json({"success": True, "product": updated_product})

        # Admin: Categories
        if path == "/api/admin/categories":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            name = (body.get("name") or "").strip()
            desc = (body.get("description") or "").strip()
            icon = (body.get("icon") or "🌿").strip()
            if not name:
                return self.send_error_json("Category name is required")

            slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')

            conn = get_db()
            cursor = conn.cursor()
            try:
                cursor.execute('''
                    INSERT INTO categories (name, slug, description, icon)
                    VALUES (?, ?, ?, ?)
                ''', (name, slug, desc, icon))
                conn.commit()
            except sqlite3.IntegrityError:
                conn.close()
                return self.send_error_json("A category with this name already exists")

            conn.close()
            return self.send_json({"success": True, "message": "Category created successfully"})

        # Admin: Update Store Settings
        if path == "/api/admin/settings":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            # Validate WhatsApp number if updating
            if "whatsapp_number" in body:
                clean_wa = re.sub(r'[^0-9]', '', str(body["whatsapp_number"]))
                if len(clean_wa) < 10:
                    return self.send_error_json("Please provide a valid WhatsApp number with country code (e.g. 919876543210)")
                body["whatsapp_number"] = clean_wa

            conn = get_db()
            cursor = conn.cursor()
            for key in [
                "store_name", "hero_headline", "tagline", "whatsapp_number", "support_email", "support_phone",
                "address", "currency_symbol", "free_shipping_threshold", "standard_shipping_fee",
                "announcement_bar", "brand_story", "quality_promise", "shipping_policy",
                "returns_policy", "privacy_policy", "terms_policy", "social_instagram", "social_facebook",
                "hero_product_id", "logo_url", "admin_name", "contact_person",
                "footer_herbal_title", "footer_herbal_links",
                "story_subtitle", "story_title",
                "story_pillar1_title", "story_pillar1_desc",
                "story_pillar2_title", "story_pillar2_desc",
                "story_pillar3_title", "story_pillar3_desc",
                "razorpay_enabled", "razorpay_mode", "razorpay_key_id"
            ]:
                if key in body:
                    cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, str(body[key]).strip()))

            if "razorpay_key_secret" in body and str(body["razorpay_key_secret"]).strip():
                cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", ("razorpay_key_secret", str(body["razorpay_key_secret"]).strip()))

            admin_name = body.get("admin_name") or body.get("contact_person")
            if admin_name and str(admin_name).strip():
                cursor.execute("UPDATE users SET name = ? WHERE id = ?", (str(admin_name).strip(), user["id"]))

            conn.commit()
            conn.close()
            return self.send_json({"success": True, "settings": get_settings_dict()})

        # Admin: Update Profile (Admin Name)
        if path == "/api/admin/update-profile":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            new_name = str(body.get("name", "")).strip()
            if not new_name:
                return self.send_error_json("Admin name cannot be empty")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("UPDATE users SET name = ? WHERE id = ?", (new_name, user["id"]))
            cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_name', ?)", (new_name,))
            cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('contact_person', ?)", (new_name,))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Admin profile updated successfully", "name": new_name, "settings": get_settings_dict()})

        # Admin: Upload Logo
        if path == "/api/admin/upload-logo":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            image_data = body.get("image_data")
            if not image_data or "," not in image_data:
                return self.send_error_json("Invalid image data provided")

            header, b64_data = image_data.split(",", 1)
            ext = "png"
            if "jpeg" in header or "jpg" in header:
                ext = "jpg"
            elif "webp" in header:
                ext = "webp"
            elif "svg" in header:
                ext = "svg"

            try:
                raw_bytes = base64.b64decode(b64_data)
                filename = f"logo_{int(datetime.utcnow().timestamp())}.{ext}"
                filepath = os.path.join(PUBLIC_DIR, "images", filename)
                with open(filepath, "wb") as f:
                    f.write(raw_bytes)
                logo_url = f"/images/{filename}"

                conn = get_db()
                cursor = conn.cursor()
                cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo_url', ?)", (logo_url,))
                conn.commit()
                conn.close()
                return self.send_json({"success": True, "logo_url": logo_url, "settings": get_settings_dict()})
            except Exception as e:
                return self.send_error_json(f"Failed to save logo image: {str(e)}")

        # Admin: Set Hero Product
        if path == "/api/admin/set-hero-product":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            hero_id = body.get("product_id")
            if not hero_id:
                return self.send_error_json("Product ID is required")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT id, name FROM products WHERE id = ?", (hero_id,))
            prod = cursor.fetchone()
            if not prod:
                conn.close()
                return self.send_error_json("Product not found", 404)

            cursor.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('hero_product_id', ?)", (str(hero_id),))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "hero_product_id": str(hero_id), "product_name": prod["name"], "settings": get_settings_dict()})

        # Admin: Change Admin Password
        if path == "/api/admin/change-password":
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            current_password = body.get("current_password") or ""
            new_password = body.get("new_password") or ""

            if not current_password or not new_password:
                return self.send_error_json("Current password and new password are required")
            if len(new_password) < 6:
                return self.send_error_json("New password must be at least 6 characters")

            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM users WHERE id = ? AND role = 'admin'", (user["id"],))
            admin_user = cursor.fetchone()

            if not admin_user or not verify_password(current_password, admin_user["password_hash"], admin_user["salt"]):
                conn.close()
                return self.send_error_json("Current password is incorrect", 400)

            new_hash, new_salt = hash_password(new_password)
            cursor.execute('''
                UPDATE users SET password_hash = ?, salt = ? WHERE id = ?
            ''', (new_hash, new_salt, user["id"]))
            conn.commit()
            conn.close()

            return self.send_json({"success": True, "message": "Admin password changed successfully"})

        return self.send_error_json("Not Found", 404)

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        # Customer delete address
        if re.match(r"^/api/user/addresses/[0-9]+$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user:
                return self.send_error_json("Unauthorized", 401)
            addr_id = int(path.split("/")[-1])
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM addresses WHERE id = ? AND user_id = ?", (addr_id, user["id"]))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Address deleted"})

        # Admin archive product
        if re.match(r"^/api/admin/products/[0-9]+$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            prod_id = int(path.split("/")[-1])
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("UPDATE products SET is_active = 0 WHERE id = ?", (prod_id,))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Product archived"})

        # Admin permanently delete product
        if re.match(r"^/api/admin/products/[0-9]+/permanent$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            prod_id = int(path.split("/")[4])
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM products WHERE id = ?", (prod_id,))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Product permanently deleted"})

        # Admin delete category
        if re.match(r"^/api/admin/categories/[0-9]+$", path):
            token = self.get_auth_token()
            user = get_user_from_token(token)
            if not user or user["role"] != "admin":
                return self.send_error_json("Admin access required", 403)

            cat_id = int(path.split("/")[-1])
            conn = get_db()
            cursor = conn.cursor()
            cursor.execute("DELETE FROM categories WHERE id = ?", (cat_id,))
            conn.commit()
            conn.close()
            return self.send_json({"success": True, "message": "Category deleted"})

        return self.send_error_json("Not Found", 404)

    def serve_file(self, full_path, content_type):
        if not os.path.exists(full_path):
            self.send_error(404, "File not found")
            return
        try:
            with open(full_path, "rb") as f:
                content = f.read()
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
        except Exception as e:
            self.send_error(500, f"Error reading file: {str(e)}")

class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

def run():
    init_db()
    server_address = ('0.0.0.0', PORT)
    httpd = ThreadedHTTPServer(server_address, PinaturaHandler)
    print(f"Prinatura server active on http://localhost:{PORT}")
    print(f"Admin portal: http://localhost:{PORT}/admin")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()

if __name__ == "__main__":
    run()
