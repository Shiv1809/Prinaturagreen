<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Cache-Control: no-store, no-cache, must-revalidate');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(200);
    exit;
}

define('DB_PATH', __DIR__ . '/pinaturagreen.db');
define('PUBLIC_DIR', __DIR__ . '/public');

function sendJson(array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function sendError(string $message, int $status = 400): void {
    sendJson(['success' => false, 'error' => $message], $status);
}

function getDb(): PDO {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    if (!file_exists(DB_PATH)) {
        sendError('Database file not found on server.', 500);
    }
    $pdo = new PDO('sqlite:' . DB_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    return $pdo;
}

function readJsonBody(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        sendError('Invalid JSON body', 400);
    }
    return $decoded;
}

function getAuthToken(): ?string {
    $header = $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? '';
    if ($header === '' && function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $k => $v) {
            if (strtolower((string)$k) === 'authorization') {
                $header = (string)$v;
                break;
            }
        }
    }
    if (stripos($header, 'Bearer ') === 0) {
        $tok = trim(substr($header, 7));
        return $tok !== '' ? $tok : null;
    }
    return null;
}

function hashPassword(string $password, ?string $salt = null): array {
    if ($salt === null || $salt === '') {
        $salt = bin2hex(random_bytes(16));
    }
    $hashed = hash_pbkdf2('sha256', $password, $salt, 100000, 64, false);
    return [$hashed, $salt];
}

function verifyPassword(string $password, string $passwordHash, string $salt): bool {
    [$hashed, ] = hashPassword($password, $salt);
    return hash_equals($passwordHash, $hashed);
}

function parseUtcDateTime(string $iso): ?DateTimeImmutable {
    try {
        return new DateTimeImmutable($iso, new DateTimeZone('UTC'));
    } catch (Throwable $e) {
        return null;
    }
}

function utcNow(): DateTimeImmutable {
    return new DateTimeImmutable('now', new DateTimeZone('UTC'));
}

function urlSafeToken(int $bytes = 32): string {
    return rtrim(strtr(base64_encode(random_bytes($bytes)), '+/', '-_'), '=');
}

function generateSessionToken(int $userId, string $role): string {
    $token = urlSafeToken(32);
    $expiresAt = utcNow()->modify('+7 days')->format('Y-m-d\TH:i:s');
    $db = getDb();
    $stmt = $db->prepare('INSERT INTO sessions (token, user_id, role, expires_at) VALUES (?, ?, ?, ?)');
    $stmt->execute([$token, $userId, $role, $expiresAt]);
    return $token;
}

function getUserFromToken(?string $token): ?array {
    if ($token === null || $token === '') {
        return null;
    }
    $db = getDb();
    $stmt = $db->prepare('
        SELECT s.token, s.expires_at, u.id, u.name, u.email, u.phone, u.address, u.city, u.state, u.postal_code, u.role
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.token = ?
    ');
    $stmt->execute([$token]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }
    $exp = parseUtcDateTime((string)$row['expires_at']);
    if ($exp !== null && $exp < utcNow()) {
        return null;
    }
    return $row;
}

function getSettingsDict(bool $includeSecrets = false): array {
    $db = getDb();
    $rows = $db->query('SELECT key, value FROM settings')->fetchAll();
    $settings = [];
    foreach ($rows as $r) {
        $settings[$r['key']] = $r['value'];
    }
    $keyId = trim((string)($settings['razorpay_key_id'] ?? ''));
    $keySecret = trim((string)($settings['razorpay_key_secret'] ?? ''));
    $enabled = trim((string)($settings['razorpay_enabled'] ?? '0'));
    $settings['razorpay_ready'] = ($enabled === '1' && $keyId !== '' && $keySecret !== '') ? '1' : '0';

    if (!$includeSecrets) {
        unset($settings['razorpay_key_secret']);
    }
    return $settings;
}

function validateEmailAddress(string $email): array {
    $email = strtolower(trim($email));
    if ($email === '') {
        return [false, 'Email address is required'];
    }
    $regex = '/^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/';
    if (!preg_match($regex, $email) || strpos($email, '..') !== false || strlen($email) > 254) {
        return [false, 'Please provide a valid email format (e.g. name@domain.com)'];
    }
    $parts = explode('@', $email);
    if (count($parts) !== 2) {
        return [false, 'Invalid email address structure'];
    }
    [$local, $domain] = $parts;
    if (strlen($local) > 64) {
        return [false, 'Email username is too long'];
    }
    if (strpos($domain, '.') === false) {
        return [false, 'Email domain must include a valid extension (e.g. .com, .in)'];
    }
    $domainParts = explode('.', $domain);
    $tld = end($domainParts);
    if (strlen($tld) < 2 || !ctype_alpha($tld)) {
        return [false, 'Email top-level domain is invalid (must be at least 2 letters, e.g. .com)'];
    }

    $disposable = [
        'mailinator.com', 'tempmail.com', '10minutemail.com', 'guerrillamail.com',
        'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'sharklasers.com',
        'getairmail.com', 'dispostable.com', 'temp-mail.org', 'fakeinbox.com'
    ];
    if (in_array($domain, $disposable, true)) {
        return [false, 'Temporary / disposable email addresses are not permitted. Please use a permanent email.'];
    }

    $typos = [
        'gamil.com' => 'gmail.com', 'gmai.com' => 'gmail.com', 'gmaill.com' => 'gmail.com',
        'gamil.co' => 'gmail.com', 'gmial.com' => 'gmail.com',
        'yaho.com' => 'yahoo.com', 'yahooo.com' => 'yahoo.com',
        'hotmial.com' => 'hotmail.com', 'hotmai.com' => 'hotmail.com',
        'outlok.com' => 'outlook.com', 'outloo.com' => 'outlook.com'
    ];
    if (isset($typos[$domain])) {
        return [false, 'Domain typo detected: did you mean @' . $typos[$domain] . '?'];
    }

    $trusted = ['pinaturagreen.com', 'prinatura.com', 'localhost', 'prinaturagreen.in'];
    if (in_array($domain, $trusted, true)) {
        return [true, 'Valid email'];
    }

    if (function_exists('checkdnsrr')) {
        if (!@checkdnsrr($domain, 'MX') && !@checkdnsrr($domain, 'A')) {
            return [false, "Domain '@{$domain}' could not be reached or does not exist"];
        }
    }

    return [true, 'Valid email'];
}

function generateOtp(): string {
    return (string)random_int(100000, 999999);
}

function hydrateProductVariants(array $p): array {
    $p['id'] = (int)$p['id'];
    $p['price'] = (float)$p['price'];
    $p['compare_price'] = $p['compare_price'] !== null ? (float)$p['compare_price'] : null;
    $p['stock'] = (int)$p['stock'];
    $p['rating'] = isset($p['rating']) ? (float)$p['rating'] : 5.0;
    $p['reviews_count'] = isset($p['reviews_count']) ? (int)$p['reviews_count'] : 0;
    $p['is_active'] = isset($p['is_active']) ? (int)$p['is_active'] : 1;
    $variants = [];
    if (!empty($p['variants_json'])) {
        $decoded = json_decode((string)$p['variants_json'], true);
        if (is_array($decoded)) {
            $variants = $decoded;
        }
    }
    $p['variants'] = $variants;
    return $p;
}

function hydrateOrderItems(array $o): array {
    $o['subtotal'] = (float)$o['subtotal'];
    $o['shipping_fee'] = (float)$o['shipping_fee'];
    $o['total_amount'] = (float)$o['total_amount'];
    $items = [];
    if (!empty($o['items_json'])) {
        $decoded = json_decode((string)$o['items_json'], true);
        if (is_array($decoded)) {
            $items = $decoded;
        }
    }
    $o['items'] = $items;
    return $o;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$path = '/' . ltrim($uriPath, '/');
// Normalize if hosted in a subdirectory or called via /api.php/...
if (strpos($path, '/api.php') === 0) {
    $path = substr($path, 8) ?: '/';
}

try {
    // =========================================================================
    // GET ROUTES
    // =========================================================================
    if ($method === 'GET') {
        if ($path === '/api/settings') {
            sendJson(['success' => true, 'settings' => getSettingsDict()]);
        }

        if ($path === '/api/categories') {
            $db = getDb();
            $cats = $db->query('SELECT * FROM categories ORDER BY id ASC')->fetchAll();
            sendJson(['success' => true, 'categories' => $cats]);
        }

        if ($path === '/api/auth/me') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Not authenticated', 401);
            }
            unset($user['token'], $user['expires_at']);
            sendJson(['success' => true, 'user' => $user]);
        }

        if ($path === '/api/user/addresses') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC');
            $stmt->execute([$user['id']]);
            sendJson(['success' => true, 'addresses' => $stmt->fetchAll()]);
        }

        if ($path === '/api/products') {
            $db = getDb();
            $category = $_GET['category'] ?? null;
            $search = $_GET['search'] ?? null;
            $sort = $_GET['sort'] ?? 'featured';

            $sql = 'SELECT * FROM products WHERE is_active = 1';
            $params = [];

            if ($category !== null && $category !== '' && strtolower($category) !== 'all') {
                $sql .= ' AND category = ?';
                $params[] = $category;
            }

            if ($search !== null && $search !== '') {
                $sql .= ' AND (name LIKE ? OR description LIKE ? OR botanical_name LIKE ?)';
                $like = '%' . $search . '%';
                $params[] = $like;
                $params[] = $like;
                $params[] = $like;
            }

            if ($sort === 'price-asc') {
                $sql .= ' ORDER BY price ASC';
            } elseif ($sort === 'price-desc') {
                $sql .= ' ORDER BY price DESC';
            } elseif ($sort === 'rating') {
                $sql .= ' ORDER BY rating DESC';
            } elseif ($sort === 'name') {
                $sql .= ' ORDER BY name ASC';
            } else {
                $sql .= ' ORDER BY id ASC';
            }

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $rows = $stmt->fetchAll();
            $products = array_map('hydrateProductVariants', $rows);
            sendJson(['success' => true, 'products' => $products]);
        }

        if (preg_match('#^/api/products/([^/]+)$#', $path, $m)) {
            $prodRef = trim(urldecode($m[1]));
            $db = getDb();
            if (ctype_digit($prodRef)) {
                $stmt = $db->prepare('SELECT * FROM products WHERE id = ?');
                $stmt->execute([(int)$prodRef]);
            } else {
                $stmt = $db->prepare('SELECT * FROM products WHERE slug = ?');
                $stmt->execute([$prodRef]);
            }
            $prod = $stmt->fetch();
            if (!$prod) {
                sendError('Product not found', 404);
            }
            sendJson(['success' => true, 'product' => hydrateProductVariants($prod)]);
        }

        if ($path === '/api/user/orders') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC');
            $stmt->execute([$user['id']]);
            $orders = array_map('hydrateOrderItems', $stmt->fetchAll());
            sendJson(['success' => true, 'orders' => $orders]);
        }

        if (preg_match('#^/api/orders/([^/]+)$#', $path, $m)) {
            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM orders WHERE id = ?');
            $stmt->execute([$m[1]]);
            $row = $stmt->fetch();
            if (!$row) {
                sendError('Order not found', 404);
            }
            sendJson(['success' => true, 'order' => hydrateOrderItems($row)]);
        }

        // Admin GET endpoints
        if ($path === '/api/admin/check') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            sendJson(['success' => true, 'user' => $user]);
        }

        if ($path === '/api/admin/razorpay-config') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $settings = getSettingsDict(true);
            $secret = trim((string)($settings['razorpay_key_secret'] ?? ''));
            $secretHint = strlen($secret) >= 4 ? ('••••' . substr($secret, -4)) : ($secret !== '' ? '••••' : '');
            sendJson([
                'success' => true,
                'razorpay_enabled' => $settings['razorpay_enabled'] ?? '0',
                'razorpay_mode' => $settings['razorpay_mode'] ?? 'test',
                'razorpay_key_id' => $settings['razorpay_key_id'] ?? '',
                'has_secret' => $secret !== '',
                'secret_hint' => $secretHint,
            ]);
        }

        if ($path === '/api/admin/stats') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $db = getDb();
            $orderStats = $db->query('SELECT COUNT(*) as total_orders, COALESCE(SUM(total_amount), 0) as total_revenue FROM orders')->fetch();
            $pendingStats = $db->query("SELECT COUNT(*) as pending_count FROM orders WHERE status LIKE 'Pending%'")->fetch();
            $userStats = $db->query("SELECT COUNT(*) as total_users FROM users WHERE role = 'user'")->fetch();
            $prodStats = $db->query('SELECT COUNT(*) as total_products FROM products WHERE is_active = 1')->fetch();
            $lowStock = $db->query('SELECT id, name, stock, category FROM products WHERE is_active = 1 AND stock <= 25 ORDER BY stock ASC')->fetchAll();

            $distRows = $db->query('SELECT status, COUNT(*) as count FROM orders GROUP BY status')->fetchAll();
            $statusDist = [];
            foreach ($distRows as $r) {
                $statusDist[$r['status']] = (int)$r['count'];
            }

            $recentRows = $db->query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 5')->fetchAll();
            $recentOrders = array_map('hydrateOrderItems', $recentRows);

            sendJson([
                'success' => true,
                'stats' => [
                    'total_orders' => (int)$orderStats['total_orders'],
                    'total_revenue' => round((float)$orderStats['total_revenue'], 2),
                    'pending_orders' => (int)$pendingStats['pending_count'],
                    'total_users' => (int)$userStats['total_users'],
                    'total_products' => (int)$prodStats['total_products'],
                    'status_distribution' => $statusDist,
                    'low_stock' => $lowStock,
                    'recent_orders' => $recentOrders,
                ],
            ]);
        }

        if ($path === '/api/admin/orders') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $statusFilter = $_GET['status'] ?? null;
            $db = getDb();
            if ($statusFilter !== null && $statusFilter !== '' && strtolower($statusFilter) !== 'all') {
                $stmt = $db->prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC');
                $stmt->execute([$statusFilter]);
                $rows = $stmt->fetchAll();
            } else {
                $rows = $db->query('SELECT * FROM orders ORDER BY created_at DESC')->fetchAll();
            }
            sendJson(['success' => true, 'orders' => array_map('hydrateOrderItems', $rows)]);
        }

        if ($path === '/api/admin/products') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $db = getDb();
            $rows = $db->query('SELECT * FROM products ORDER BY id DESC')->fetchAll();
            sendJson(['success' => true, 'products' => array_map('hydrateProductVariants', $rows)]);
        }

        if ($path === '/api/admin/categories') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $db = getDb();
            $cats = $db->query('
                SELECT c.*, COUNT(p.id) as product_count
                FROM categories c
                LEFT JOIN products p ON c.name = p.category AND p.is_active = 1
                GROUP BY c.id
                ORDER BY c.id ASC
            ')->fetchAll();
            sendJson(['success' => true, 'categories' => $cats]);
        }

        if ($path === '/api/admin/customers') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $db = getDb();
            $customers = $db->query("
                SELECT u.id, u.name, u.email, u.phone, u.city, u.state, u.postal_code, u.created_at,
                       COUNT(o.id) as order_count, COALESCE(SUM(o.total_amount), 0) as total_spent
                FROM users u
                LEFT JOIN orders o ON u.id = o.user_id
                WHERE u.role = 'user'
                GROUP BY u.id
                ORDER BY u.created_at DESC
            ")->fetchAll();
            sendJson(['success' => true, 'customers' => $customers]);
        }

        sendError('Not Found', 404);
    }

    // =========================================================================
    // POST ROUTES
    // =========================================================================
    if ($method === 'POST') {
        $body = readJsonBody();

        if ($path === '/api/auth/validate-email') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            [$valid, $msg] = validateEmailAddress($email);
            sendJson(['success' => true, 'valid' => $valid, 'message' => $msg]);
        }

        if ($path === '/api/auth/register') {
            $name = trim((string)($body['name'] ?? ''));
            $email = strtolower(trim((string)($body['email'] ?? '')));
            $phone = trim((string)($body['phone'] ?? ''));
            $password = (string)($body['password'] ?? '');
            $address = trim((string)($body['address'] ?? ''));
            $city = trim((string)($body['city'] ?? ''));
            $state = trim((string)($body['state'] ?? ''));
            $postalCode = trim((string)($body['postal_code'] ?? ''));

            if ($name === '' || $email === '' || $phone === '' || $password === '') {
                sendError('Name, email, phone number, and password are required');
            }
            [$isValid, $errMsg] = validateEmailAddress($email);
            if (!$isValid) {
                sendError($errMsg);
            }
            if (strlen($password) < 6) {
                sendError('Password must be at least 6 characters');
            }
            $cleanPhone = preg_replace('/[^0-9]/', '', $phone);
            if (strlen($cleanPhone) < 10) {
                sendError('Please enter a valid 10-digit phone number');
            }

            $db = getDb();
            $stmt = $db->prepare('SELECT id FROM users WHERE email = ?');
            $stmt->execute([$email]);
            if ($stmt->fetch()) {
                sendError('An account with this email already exists');
            }

            [$hashed, $salt] = hashPassword($password);
            $stmt = $db->prepare("
                INSERT INTO users (name, email, phone, password_hash, salt, address, city, state, postal_code, role, email_verified)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', 0)
            ");
            $stmt->execute([$name, $email, $phone, $hashed, $salt, $address, $city, $state, $postalCode]);
            $userId = (int)$db->lastInsertId();

            $otpCode = generateOtp();
            $tempToken = urlSafeToken(24);
            $expiresAt = utcNow()->modify('+10 minutes')->format('Y-m-d\TH:i:s');
            $stmt = $db->prepare("
                INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                VALUES (?, ?, ?, ?, 'register', ?)
            ");
            $stmt->execute([$email, $userId, $otpCode, $tempToken, $expiresAt]);

            sendJson([
                'success' => true,
                'requires_otp' => true,
                'email' => $email,
                'temp_token' => $tempToken,
                'purpose' => 'register',
                'message' => "Account created! A 6-digit verification code has been sent to {$email}.",
                'demo_otp' => $otpCode,
            ]);
        }

        if ($path === '/api/auth/login') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            $password = (string)($body['password'] ?? '');

            if ($email === '' || $password === '') {
                sendError('Email and password are required');
            }

            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM users WHERE email = ?');
            $stmt->execute([$email]);
            $user = $stmt->fetch();

            if (!$user) {
                [$isValid, $errMsg] = validateEmailAddress($email);
                if (!$isValid) {
                    sendError($errMsg);
                }
                sendError('Invalid email or password', 401);
            }

            if (!verifyPassword($password, (string)$user['password_hash'], (string)$user['salt'])) {
                sendError('Invalid email or password', 401);
            }

            if ($user['role'] === 'admin') {
                $token = generateSessionToken((int)$user['id'], (string)$user['role']);
                sendJson([
                    'success' => true,
                    'token' => $token,
                    'user' => [
                        'id' => (int)$user['id'],
                        'name' => $user['name'],
                        'email' => $user['email'],
                        'phone' => $user['phone'],
                        'address' => $user['address'],
                        'city' => $user['city'],
                        'state' => $user['state'],
                        'postal_code' => $user['postal_code'],
                        'role' => $user['role'],
                    ],
                ]);
            }

            $otpCode = generateOtp();
            $tempToken = urlSafeToken(24);
            $expiresAt = utcNow()->modify('+10 minutes')->format('Y-m-d\TH:i:s');
            $stmt = $db->prepare("
                INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                VALUES (?, ?, ?, ?, 'login', ?)
            ");
            $stmt->execute([$email, (int)$user['id'], $otpCode, $tempToken, $expiresAt]);

            sendJson([
                'success' => true,
                'requires_otp' => true,
                'email' => $email,
                'temp_token' => $tempToken,
                'purpose' => 'login',
                'message' => "A 6-digit verification code has been sent to {$email}.",
                'demo_otp' => $otpCode,
            ]);
        }

        if ($path === '/api/auth/verify-otp') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            $otpCode = trim((string)($body['otp'] ?? ''));

            if ($email === '' || $otpCode === '') {
                sendError('Email and 6-digit OTP code are required');
            }

            $db = getDb();
            $stmt = $db->prepare('
                SELECT * FROM email_otps
                WHERE email = ? AND otp_code = ? AND used = 0
                ORDER BY id DESC LIMIT 1
            ');
            $stmt->execute([$email, $otpCode]);
            $otpRecord = $stmt->fetch();

            if (!$otpRecord) {
                sendError('Invalid verification code. Please check and try again.', 400);
            }

            $exp = parseUtcDateTime((string)$otpRecord['expires_at']);
            if ($exp !== null && $exp < utcNow()) {
                sendError('Verification code has expired. Please request a new one.', 400);
            }

            $db->prepare('UPDATE email_otps SET used = 1 WHERE id = ?')->execute([(int)$otpRecord['id']]);

            $stmt = $db->prepare('SELECT * FROM users WHERE email = ?');
            $stmt->execute([$email]);
            $user = $stmt->fetch();
            if (!$user) {
                sendError('User account not found', 404);
            }

            $db->prepare('UPDATE users SET email_verified = 1 WHERE id = ?')->execute([(int)$user['id']]);

            $token = generateSessionToken((int)$user['id'], (string)$user['role']);
            sendJson([
                'success' => true,
                'message' => 'Email verified successfully! You are now logged in.',
                'token' => $token,
                'user' => [
                    'id' => (int)$user['id'],
                    'name' => $user['name'],
                    'email' => $user['email'],
                    'phone' => $user['phone'],
                    'address' => $user['address'],
                    'city' => $user['city'],
                    'state' => $user['state'],
                    'postal_code' => $user['postal_code'],
                    'role' => $user['role'],
                ],
            ]);
        }

        if ($path === '/api/auth/resend-otp') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            if ($email === '') {
                sendError('Email is required');
            }

            $db = getDb();
            $stmt = $db->prepare('SELECT id FROM users WHERE email = ?');
            $stmt->execute([$email]);
            $user = $stmt->fetch();
            if (!$user) {
                sendError('No account associated with this email', 404);
            }

            $stmt = $db->prepare('SELECT created_at FROM email_otps WHERE email = ? ORDER BY id DESC LIMIT 1');
            $stmt->execute([$email]);
            $lastOtp = $stmt->fetch();
            if ($lastOtp && !empty($lastOtp['created_at'])) {
                $createdAt = parseUtcDateTime((string)$lastOtp['created_at']);
                if ($createdAt !== null) {
                    $diff = utcNow()->getTimestamp() - $createdAt->getTimestamp();
                    if ($diff >= 0 && $diff < 15) {
                        $wait = 15 - $diff;
                        sendError("Please wait {$wait} seconds before requesting a new verification code.", 429);
                    }
                }
            }

            $otpCode = generateOtp();
            $tempToken = urlSafeToken(24);
            $expiresAt = utcNow()->modify('+10 minutes')->format('Y-m-d\TH:i:s');
            $stmt = $db->prepare("
                INSERT INTO email_otps (email, user_id, otp_code, temp_token, purpose, expires_at)
                VALUES (?, ?, ?, ?, 'resend', ?)
            ");
            $stmt->execute([$email, (int)$user['id'], $otpCode, $tempToken, $expiresAt]);

            sendJson([
                'success' => true,
                'email' => $email,
                'temp_token' => $tempToken,
                'message' => "A fresh 6-digit verification code has been sent to {$email}.",
                'demo_otp' => $otpCode,
            ]);
        }

        if ($path === '/api/auth/forgot-password') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            if ($email === '') {
                sendError('Please provide your registered email address');
            }
            $db = getDb();
            $stmt = $db->prepare('SELECT id, name FROM users WHERE email = ?');
            $stmt->execute([$email]);
            $user = $stmt->fetch();
            if (!$user) {
                sendJson([
                    'success' => true,
                    'message' => 'If an account exists with this email, a reset code has been sent.',
                ]);
            }

            $resetToken = bin2hex(random_bytes(20));
            $expiresAt = utcNow()->modify('+2 hours')->format('Y-m-d\TH:i:s');
            $db->prepare('INSERT INTO password_resets (token, user_id, expires_at) VALUES (?, ?, ?)')->execute([$resetToken, (int)$user['id'], $expiresAt]);

            sendJson([
                'success' => true,
                'reset_token' => $resetToken,
                'message' => "Password reset instructions have been generated for {$email}.",
            ]);
        }

        if ($path === '/api/auth/reset-password') {
            $tokenStr = trim((string)($body['token'] ?? ''));
            $newPassword = (string)($body['new_password'] ?? '');
            if ($tokenStr === '' || $newPassword === '') {
                sendError('Reset token and new password are required');
            }
            if (strlen($newPassword) < 6) {
                sendError('New password must be at least 6 characters');
            }

            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM password_resets WHERE token = ? AND used = 0');
            $stmt->execute([$tokenStr]);
            $resetReq = $stmt->fetch();
            if (!$resetReq) {
                sendError('Invalid or expired password reset token');
            }

            $exp = parseUtcDateTime((string)$resetReq['expires_at']);
            if ($exp !== null && $exp < utcNow()) {
                sendError('Reset token has expired. Please request a new one.');
            }

            [$hashed, $salt] = hashPassword($newPassword);
            $db->prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')->execute([$hashed, $salt, (int)$resetReq['user_id']]);
            $db->prepare('UPDATE password_resets SET used = 1 WHERE token = ?')->execute([$tokenStr]);
            sendJson(['success' => true, 'message' => 'Password updated successfully. You can now sign in.']);
        }

        if ($path === '/api/admin/login') {
            $email = strtolower(trim((string)($body['email'] ?? '')));
            $password = (string)($body['password'] ?? '');
            if ($email === '' || $password === '') {
                sendError('Email and password are required');
            }

            $db = getDb();
            $stmt = $db->prepare("SELECT * FROM users WHERE email = ? AND role = 'admin'");
            $stmt->execute([$email]);
            $admin = $stmt->fetch();
            if (!$admin || !verifyPassword($password, (string)$admin['password_hash'], (string)$admin['salt'])) {
                sendError('Invalid administrator credentials', 401);
            }

            $token = generateSessionToken((int)$admin['id'], 'admin');
            sendJson([
                'success' => true,
                'token' => $token,
                'user' => [
                    'id' => (int)$admin['id'],
                    'name' => $admin['name'],
                    'email' => $admin['email'],
                    'role' => 'admin',
                ],
            ]);
        }

        if ($path === '/api/auth/logout') {
            $token = getAuthToken();
            if ($token !== null) {
                getDb()->prepare('DELETE FROM sessions WHERE token = ?')->execute([$token]);
            }
            sendJson(['success' => true]);
        }

        if ($path === '/api/user/profile') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $name = trim((string)($body['name'] ?? $user['name']));
            $phone = trim((string)($body['phone'] ?? $user['phone']));
            $address = trim((string)($body['address'] ?? $user['address'] ?? ''));
            $city = trim((string)($body['city'] ?? $user['city'] ?? ''));
            $state = trim((string)($body['state'] ?? $user['state'] ?? ''));
            $postalCode = trim((string)($body['postal_code'] ?? $user['postal_code'] ?? ''));

            $db = getDb();
            $stmt = $db->prepare('UPDATE users SET name = ?, phone = ?, address = ?, city = ?, state = ?, postal_code = ? WHERE id = ?');
            $stmt->execute([$name, $phone, $address, $city, $state, $postalCode, (int)$user['id']]);

            sendJson([
                'success' => true,
                'user' => [
                    'id' => (int)$user['id'],
                    'name' => $name,
                    'email' => $user['email'],
                    'phone' => $phone,
                    'address' => $address,
                    'city' => $city,
                    'state' => $state,
                    'postal_code' => $postalCode,
                    'role' => $user['role'],
                ],
            ]);
        }

        if ($path === '/api/user/addresses') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $label = trim((string)($body['label'] ?? 'Home')) ?: 'Home';
            $fullName = trim((string)($body['full_name'] ?? $user['name']));
            $phone = trim((string)($body['phone'] ?? $user['phone']));
            $street = trim((string)($body['street_address'] ?? ''));
            $city = trim((string)($body['city'] ?? ''));
            $state = trim((string)($body['state'] ?? ''));
            $postalCode = trim((string)($body['postal_code'] ?? ''));
            $isDefault = !empty($body['is_default']) ? 1 : 0;

            if ($street === '' || $city === '' || $postalCode === '') {
                sendError('Street, city, and postal code are required');
            }

            $db = getDb();
            if ($isDefault) {
                $db->prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?')->execute([(int)$user['id']]);
            }
            $stmt = $db->prepare('
                INSERT INTO addresses (user_id, label, full_name, phone, street_address, city, state, postal_code, is_default)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $stmt->execute([(int)$user['id'], $label, $fullName, $phone, $street, $city, $state, $postalCode, $isDefault]);
            sendJson(['success' => true, 'message' => 'Address saved successfully']);
        }

        if ($path === '/api/orders') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Please sign in or create an account to proceed with your order', 401);
            }
            $items = $body['items'] ?? [];
            if (!is_array($items) || count($items) === 0) {
                sendError('Cart is empty');
            }

            $shippingAddress = trim((string)($body['shipping_address'] ?? $user['address'] ?? ''));
            $city = trim((string)($body['city'] ?? $user['city'] ?? ''));
            $state = trim((string)($body['state'] ?? $user['state'] ?? ''));
            $postalCode = trim((string)($body['postal_code'] ?? $user['postal_code'] ?? ''));
            $customerPhone = trim((string)($body['customer_phone'] ?? $user['phone'] ?? ''));
            $notes = trim((string)($body['notes'] ?? ''));

            if ($shippingAddress === '' || $city === '' || $postalCode === '') {
                sendError('Complete delivery address, city, and PIN code are required');
            }
            if ($customerPhone === '') {
                sendError('Contact phone number is required');
            }
            $cleanCustomerPhone = preg_replace('/[^0-9]/', '', $customerPhone);
            if (strlen($cleanCustomerPhone) < 10) {
                sendError('Please provide a valid 10-digit WhatsApp phone number');
            }

            $db = getDb();
            $validatedItems = [];
            $subtotal = 0.0;
            $prodStmt = $db->prepare('SELECT id, name, price, variants_json, image_url FROM products WHERE id = ? AND is_active = 1');

            foreach ($items as $it) {
                $prodId = $it['id'] ?? null;
                $variantName = $it['variant'] ?? 'Standard';
                $qty = (int)($it['quantity'] ?? 1);
                if ($qty <= 0 || !$prodId) {
                    continue;
                }
                $prodStmt->execute([(int)$prodId]);
                $prod = $prodStmt->fetch();
                if (!$prod) {
                    continue;
                }
                $unitPrice = (float)$prod['price'];
                if (!empty($prod['variants_json'])) {
                    $variants = json_decode((string)$prod['variants_json'], true);
                    if (is_array($variants)) {
                        foreach ($variants as $v) {
                            if (($v['size'] ?? '') === $variantName) {
                                $unitPrice = (float)($v['price'] ?? $unitPrice);
                                break;
                            }
                        }
                    }
                }
                $itemTotal = $unitPrice * $qty;
                $subtotal += $itemTotal;
                $validatedItems[] = [
                    'id' => (int)$prod['id'],
                    'name' => $prod['name'],
                    'variant' => $variantName,
                    'price' => $unitPrice,
                    'quantity' => $qty,
                    'total' => $itemTotal,
                    'image_url' => $prod['image_url'],
                ];
            }

            if (count($validatedItems) === 0) {
                sendError('None of the items in the cart are valid or currently available');
            }

            $settings = getSettingsDict();
            $currency = $settings['currency_symbol'] ?? '₹';
            $freeThreshold = (isset($settings['free_shipping_threshold']) && trim((string)$settings['free_shipping_threshold']) !== '')
                ? max(0.0, (float)$settings['free_shipping_threshold'])
                : 499.0;
            $standardShipping = (isset($settings['standard_shipping_fee']) && trim((string)$settings['standard_shipping_fee']) !== '')
                ? max(0.0, (float)$settings['standard_shipping_fee'])
                : 49.0;
            $shippingFee = ($subtotal >= $freeThreshold || $standardShipping <= 0) ? 0.0 : $standardShipping;
            $totalAmount = round($subtotal + $shippingFee, 2);

            $orderId = 'PR-' . date('ym') . '-' . (string)random_int(1000, 9999);
            $paymentMethod = trim((string)($body['payment_method'] ?? 'Online Payment (Pending Gateway)'));
            $fullDeliveryStr = "{$shippingAddress}, {$city}, {$state} - {$postalCode}";
            $initialStatus = (stripos($paymentMethod, 'cash') !== false || stripos($paymentMethod, 'cod') !== false)
                ? 'Order Placed (Cash on Delivery)'
                : 'Order Placed (Pending Payment)';

            $stmt = $db->prepare('
                INSERT INTO orders (
                    id, user_id, customer_name, customer_email, customer_phone,
                    shipping_address, city, state, postal_code, items_json,
                    subtotal, shipping_fee, total_amount, status, notes, whatsapp_message, payment_method
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $stmt->execute([
                $orderId, (int)$user['id'], $user['name'], $user['email'], $customerPhone,
                $shippingAddress, $city, $state, $postalCode, json_encode($validatedItems, JSON_UNESCAPED_UNICODE),
                $subtotal, $shippingFee, $totalAmount, $initialStatus, $notes, '', $paymentMethod,
            ]);

            $db->prepare('UPDATE users SET address = ?, city = ?, state = ?, postal_code = ?, phone = ? WHERE id = ?')
                ->execute([$shippingAddress, $city, $state, $postalCode, $customerPhone, (int)$user['id']]);

            sendJson([
                'success' => true,
                'order_id' => $orderId,
                'total_amount' => $totalAmount,
                'currency' => $currency,
                'status' => $initialStatus,
                'payment_method' => $paymentMethod,
                'customer_name' => $user['name'],
                'delivery_address' => $fullDeliveryStr,
                'items_count' => count($validatedItems),
                'support_email' => $settings['support_email'] ?? 'support.prinaturagreen@gmail.com',
                'support_phone' => $settings['support_phone'] ?? '+91 94247 04981',
                'message' => 'Order successfully placed and logged in your Prinatura account.',
            ]);
        }

        // Razorpay Payment Gateway Endpoints
        if ($path === '/api/payments/razorpay/create-order') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Please sign in or create an account to proceed with your order', 401);
            }
            $settings = getSettingsDict(true);
            if (($settings['razorpay_enabled'] ?? '0') !== '1') {
                sendError('Razorpay payment gateway is not enabled yet.', 400);
            }
            $keyId = trim((string)($settings['razorpay_key_id'] ?? ''));
            $keySecret = trim((string)($settings['razorpay_key_secret'] ?? ''));
            if ($keyId === '' || $keySecret === '') {
                sendError('Razorpay API keys are not configured. Please add Key ID and Key Secret in Admin Panel.', 400);
            }

            $items = $body['items'] ?? [];
            if (!is_array($items) || count($items) === 0) {
                sendError('Cart is empty');
            }

            $shippingAddress = trim((string)($body['shipping_address'] ?? $user['address'] ?? ''));
            $city = trim((string)($body['city'] ?? $user['city'] ?? ''));
            $state = trim((string)($body['state'] ?? $user['state'] ?? ''));
            $postalCode = trim((string)($body['postal_code'] ?? $user['postal_code'] ?? ''));
            $customerPhone = trim((string)($body['customer_phone'] ?? $user['phone'] ?? ''));
            $notes = trim((string)($body['notes'] ?? ''));

            if ($shippingAddress === '' || $city === '' || $postalCode === '') {
                sendError('Complete delivery address, city, and PIN code are required');
            }
            $cleanCustomerPhone = preg_replace('/[^0-9]/', '', $customerPhone);
            if ($customerPhone === '' || strlen($cleanCustomerPhone) < 10) {
                sendError('Please provide a valid 10-digit contact phone number');
            }

            $db = getDb();
            $validatedItems = [];
            $subtotal = 0.0;
            $prodStmt = $db->prepare('SELECT id, name, price, variants_json, image_url FROM products WHERE id = ? AND is_active = 1');

            foreach ($items as $it) {
                $prodId = $it['id'] ?? null;
                $variantName = $it['variant'] ?? 'Standard';
                $qty = (int)($it['quantity'] ?? 1);
                if ($qty <= 0 || !$prodId) {
                    continue;
                }
                $prodStmt->execute([(int)$prodId]);
                $prod = $prodStmt->fetch();
                if (!$prod) {
                    continue;
                }
                $unitPrice = (float)$prod['price'];
                if (!empty($prod['variants_json'])) {
                    $variants = json_decode((string)$prod['variants_json'], true);
                    if (is_array($variants)) {
                        foreach ($variants as $v) {
                            if (($v['size'] ?? '') === $variantName) {
                                $unitPrice = (float)($v['price'] ?? $unitPrice);
                                break;
                            }
                        }
                    }
                }
                $itemTotal = $unitPrice * $qty;
                $subtotal += $itemTotal;
                $validatedItems[] = [
                    'id' => (int)$prod['id'],
                    'name' => $prod['name'],
                    'variant' => $variantName,
                    'price' => $unitPrice,
                    'quantity' => $qty,
                    'total' => $itemTotal,
                    'image_url' => $prod['image_url'],
                ];
            }

            if (count($validatedItems) === 0) {
                sendError('None of the items in the cart are valid or currently available');
            }

            $freeThreshold = (isset($settings['free_shipping_threshold']) && trim((string)$settings['free_shipping_threshold']) !== '')
                ? max(0.0, (float)$settings['free_shipping_threshold'])
                : 499.0;
            $standardShipping = (isset($settings['standard_shipping_fee']) && trim((string)$settings['standard_shipping_fee']) !== '')
                ? max(0.0, (float)$settings['standard_shipping_fee'])
                : 49.0;
            $shippingFee = ($subtotal >= $freeThreshold || $standardShipping <= 0) ? 0.0 : $standardShipping;
            $totalAmount = round($subtotal + $shippingFee, 2);
            $amountPaise = (int)round($totalAmount * 100);

            $orderId = 'PR-' . date('ym') . '-' . (string)random_int(1000, 9999);
            $rzpPayload = json_encode([
                'amount' => $amountPaise,
                'currency' => 'INR',
                'receipt' => $orderId,
                'notes' => [
                    'store_order_id' => $orderId,
                    'customer_name' => $user['name'],
                    'customer_email' => $user['email'],
                    'customer_phone' => $customerPhone,
                ],
            ]);

            $rzpResponseRaw = false;
            $httpCode = 0;
            $curlErr = '';

            if (function_exists('curl_init')) {
                $ch = curl_init('https://api.razorpay.com/v1/orders');
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_POST => true,
                    CURLOPT_POSTFIELDS => $rzpPayload,
                    CURLOPT_USERPWD => $keyId . ':' . $keySecret,
                    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
                    CURLOPT_TIMEOUT => 15,
                ]);
                $rzpResponseRaw = curl_exec($ch);
                $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
                $curlErr = curl_error($ch);
                curl_close($ch);
            } else {
                $authHeader = base64_encode($keyId . ':' . $keySecret);
                $ctx = stream_context_create([
                    'http' => [
                        'method' => 'POST',
                        'header' => "Content-Type: application/json\r\nAuthorization: Basic {$authHeader}\r\n",
                        'content' => $rzpPayload,
                        'timeout' => 15,
                        'ignore_errors' => true,
                    ],
                ]);
                $rzpResponseRaw = @file_get_contents('https://api.razorpay.com/v1/orders', false, $ctx);
                $httpCode = $rzpResponseRaw !== false ? 200 : 502;
            }

            if ($rzpResponseRaw === false || $rzpResponseRaw === '') {
                sendError('Could not connect to Razorpay gateway' . ($curlErr ? ": {$curlErr}" : ''), 502);
            }

            $rzpData = json_decode((string)$rzpResponseRaw, true);
            if ($httpCode >= 400 || empty($rzpData['id'])) {
                $errMsg = $rzpData['error']['description'] ?? 'Failed to initialize Razorpay order';
                sendError('Razorpay error: ' . $errMsg, 400);
            }

            $rzpOrderId = $rzpData['id'];
            $paymentMethod = 'Razorpay (UPI, Cards, Netbanking)';

            $stmt = $db->prepare('
                INSERT INTO orders (
                    id, user_id, customer_name, customer_email, customer_phone,
                    shipping_address, city, state, postal_code, items_json,
                    subtotal, shipping_fee, total_amount, status, notes, whatsapp_message,
                    payment_method, razorpay_order_id, payment_status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $stmt->execute([
                $orderId, (int)$user['id'], $user['name'], $user['email'], $customerPhone,
                $shippingAddress, $city, $state, $postalCode, json_encode($validatedItems, JSON_UNESCAPED_UNICODE),
                $subtotal, $shippingFee, $totalAmount, 'Pending Payment', $notes, '',
                $paymentMethod, $rzpOrderId, 'pending',
            ]);

            $db->prepare('UPDATE users SET address = ?, city = ?, state = ?, postal_code = ?, phone = ? WHERE id = ?')
                ->execute([$shippingAddress, $city, $state, $postalCode, $customerPhone, (int)$user['id']]);

            sendJson([
                'success' => true,
                'order_id' => $orderId,
                'razorpay_order_id' => $rzpOrderId,
                'amount' => $amountPaise,
                'currency' => 'INR',
                'key_id' => $keyId,
                'total_amount' => $totalAmount,
                'store_name' => $settings['store_name'] ?? 'Prinatura',
                'customer_name' => $user['name'],
                'customer_email' => $user['email'],
                'customer_phone' => $customerPhone,
            ]);
        }

        if ($path === '/api/payments/razorpay/verify') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $orderId = trim((string)($body['order_id'] ?? ''));
            $rzpOrderId = trim((string)($body['razorpay_order_id'] ?? ''));
            $rzpPaymentId = trim((string)($body['razorpay_payment_id'] ?? ''));
            $rzpSignature = trim((string)($body['razorpay_signature'] ?? ''));

            if ($orderId === '' || $rzpOrderId === '' || $rzpPaymentId === '' || $rzpSignature === '') {
                sendError('Incomplete Razorpay payment verification payload');
            }

            $settings = getSettingsDict(true);
            $keySecret = trim((string)($settings['razorpay_key_secret'] ?? ''));
            if ($keySecret === '') {
                sendError('Razorpay secret key is not configured on server', 500);
            }

            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?');
            $stmt->execute([$orderId, (int)$user['id']]);
            $orderRow = $stmt->fetch();
            if (!$orderRow) {
                sendError('Order not found', 404);
            }
            if (!empty($orderRow['razorpay_order_id']) && $orderRow['razorpay_order_id'] !== $rzpOrderId) {
                sendError('Razorpay order ID mismatch', 400);
            }

            $expectedSig = hash_hmac('sha256', $rzpOrderId . '|' . $rzpPaymentId, $keySecret);
            if (!hash_equals($expectedSig, $rzpSignature)) {
                $db->prepare("UPDATE orders SET payment_status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = ?")->execute([$orderId]);
                sendError('Payment signature verification failed!', 400);
            }

            $db->prepare("
                UPDATE orders SET
                    razorpay_payment_id = ?,
                    razorpay_signature = ?,
                    payment_status = 'paid',
                    payment_method = 'Razorpay (Paid)',
                    status = 'Confirmed',
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            ")->execute([$rzpPaymentId, $rzpSignature, $orderId]);

            sendJson([
                'success' => true,
                'order_id' => $orderId,
                'payment_id' => $rzpPaymentId,
                'total_amount' => (float)$orderRow['total_amount'],
                'currency' => $settings['currency_symbol'] ?? '₹',
                'status' => 'Confirmed',
                'payment_method' => "Razorpay (Paid • {$rzpPaymentId})",
                'customer_name' => $user['name'],
                'support_email' => $settings['support_email'] ?? 'support.prinaturagreen@gmail.com',
                'support_phone' => $settings['support_phone'] ?? '+91 94247 04981',
                'message' => 'Payment verified and order confirmed!',
            ]);
        }

        if ($path === '/api/payments/razorpay/mark-failed') {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            $orderId = trim((string)($body['order_id'] ?? ''));
            if ($orderId !== '') {
                getDb()->prepare("
                    UPDATE orders SET payment_status = 'failed', status = 'Payment Cancelled', updated_at = CURRENT_TIMESTAMP
                    WHERE id = ? AND user_id = ? AND payment_status = 'pending'
                ")->execute([$orderId, (int)$user['id']]);
            }
            sendJson(['success' => true]);
        }

        // Admin Order Status Update
        if (preg_match('#^/api/admin/orders/([^/]+)/status$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $orderId = $m[1];
            $newStatus = trim((string)($body['status'] ?? ''));
            $internalNotes = $body['internal_notes'] ?? null;

            $allowed = [
                'Pending WhatsApp confirmation',
                'Confirmed',
                'Processing',
                'Shipped',
                'Completed',
                'Cancelled',
            ];
            if (!in_array($newStatus, $allowed, true)) {
                sendError('Invalid status. Choose from: ' . implode(', ', $allowed));
            }

            $db = getDb();
            if ($internalNotes !== null) {
                $stmt = $db->prepare('UPDATE orders SET status = ?, internal_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
                $stmt->execute([$newStatus, trim((string)$internalNotes), $orderId]);
            } else {
                $stmt = $db->prepare('UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
                $stmt->execute([$newStatus, $orderId]);
            }

            if ($stmt->rowCount() === 0) {
                sendError('Order not found', 404);
            }
            $rowStmt = $db->prepare('SELECT * FROM orders WHERE id = ?');
            $rowStmt->execute([$orderId]);
            $updatedOrder = hydrateOrderItems($rowStmt->fetch());
            sendJson(['success' => true, 'order' => $updatedOrder]);
        }

        // Admin Create Product
        if ($path === '/api/admin/products') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $name = trim((string)($body['name'] ?? ''));
            $botanicalName = trim((string)($body['botanical_name'] ?? ''));
            $category = trim((string)($body['category'] ?? 'Herbal Powders')) ?: 'Herbal Powders';
            $price = (float)($body['price'] ?? 0);
            $comparePrice = !empty($body['compare_price']) ? (float)$body['compare_price'] : null;
            $stock = (int)($body['stock'] ?? 100);
            $imageUrl = trim((string)($body['image_url'] ?? 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=800&q=80'));
            $description = trim((string)($body['description'] ?? ''));
            $ingredients = trim((string)($body['ingredients'] ?? ''));
            $certifications = trim((string)($body['certifications'] ?? ''));
            $badgeRaw = trim((string)($body['badge'] ?? ''));
            $badge = $badgeRaw !== '' ? strtoupper($badgeRaw) : null;
            $variants = $body['variants'] ?? [];

            if ($name === '' || $price <= 0) {
                sendError('Product name and valid price are required');
            }
            $slug = trim((string)preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-') . '-' . random_int(100, 999);

            $db = getDb();
            $stmt = $db->prepare('
                INSERT INTO products (
                    name, botanical_name, slug, category, price, compare_price,
                    stock, image_url, description, ingredients, certifications,
                    variants_json, badge
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ');
            $stmt->execute([
                $name, $botanicalName, $slug, $category, $price, $comparePrice,
                $stock, $imageUrl, $description, $ingredients, $certifications,
                json_encode($variants, JSON_UNESCAPED_UNICODE), $badge,
            ]);
            $newId = (int)$db->lastInsertId();
            $rowStmt = $db->prepare('SELECT * FROM products WHERE id = ?');
            $rowStmt->execute([$newId]);
            sendJson(['success' => true, 'product' => hydrateProductVariants($rowStmt->fetch())]);
        }

        // Admin Update Product
        if (preg_match('#^/api/admin/products/(\d+)$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $prodId = (int)$m[1];
            $db = getDb();
            $stmt = $db->prepare('SELECT * FROM products WHERE id = ?');
            $stmt->execute([$prodId]);
            $existing = $stmt->fetch();
            if (!$existing) {
                sendError('Product not found', 404);
            }

            $name = trim((string)($body['name'] ?? $existing['name']));
            $botanicalName = trim((string)($body['botanical_name'] ?? $existing['botanical_name'] ?? ''));
            $category = trim((string)($body['category'] ?? $existing['category']));
            $price = (float)($body['price'] ?? $existing['price']);
            $comparePrice = array_key_exists('compare_price', $body)
                ? ($body['compare_price'] !== null && $body['compare_price'] !== '' ? (float)$body['compare_price'] : null)
                : ($existing['compare_price'] !== null ? (float)$existing['compare_price'] : null);
            $stock = (int)($body['stock'] ?? $existing['stock']);
            $imageUrl = trim((string)($body['image_url'] ?? $existing['image_url']));
            $description = trim((string)($body['description'] ?? $existing['description']));
            $ingredients = trim((string)($body['ingredients'] ?? $existing['ingredients'] ?? ''));
            $certifications = trim((string)($body['certifications'] ?? $existing['certifications'] ?? ''));
            $badgeVal = array_key_exists('badge', $body) ? $body['badge'] : $existing['badge'];
            $badge = ($badgeVal !== null && trim((string)$badgeVal) !== '') ? strtoupper(trim((string)$badgeVal)) : null;
            $isActive = (int)($body['is_active'] ?? $existing['is_active']);
            $variantsJson = array_key_exists('variants', $body)
                ? json_encode($body['variants'], JSON_UNESCAPED_UNICODE)
                : $existing['variants_json'];

            $upd = $db->prepare('
                UPDATE products SET
                    name = ?, botanical_name = ?, category = ?, price = ?, compare_price = ?,
                    stock = ?, image_url = ?, description = ?, ingredients = ?,
                    certifications = ?, variants_json = ?, badge = ?, is_active = ?
                WHERE id = ?
            ');
            $upd->execute([
                $name, $botanicalName, $category, $price, $comparePrice,
                $stock, $imageUrl, $description, $ingredients,
                $certifications, $variantsJson, $badge, $isActive, $prodId,
            ]);
            $rowStmt = $db->prepare('SELECT * FROM products WHERE id = ?');
            $rowStmt->execute([$prodId]);
            sendJson(['success' => true, 'product' => hydrateProductVariants($rowStmt->fetch())]);
        }

        // Admin Categories
        if ($path === '/api/admin/categories') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $name = trim((string)($body['name'] ?? ''));
            $desc = trim((string)($body['description'] ?? ''));
            $icon = trim((string)($body['icon'] ?? '🌿')) ?: '🌿';
            if ($name === '') {
                sendError('Category name is required');
            }
            $slug = trim((string)preg_replace('/[^a-z0-9]+/', '-', strtolower($name)), '-');
            $db = getDb();
            try {
                $db->prepare('INSERT INTO categories (name, slug, description, icon) VALUES (?, ?, ?, ?)')->execute([$name, $slug, $desc, $icon]);
            } catch (PDOException $e) {
                sendError('A category with this name already exists');
            }
            sendJson(['success' => true, 'message' => 'Category created successfully']);
        }

        // Admin Settings
        if ($path === '/api/admin/settings') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            if (array_key_exists('whatsapp_number', $body)) {
                $cleanWa = preg_replace('/[^0-9]/', '', (string)$body['whatsapp_number']);
                if (strlen($cleanWa) < 10) {
                    sendError('Please provide a valid WhatsApp number with country code (e.g. 919876543210)');
                }
                $body['whatsapp_number'] = $cleanWa;
            }

            $allowedKeys = [
                'store_name', 'hero_headline', 'tagline', 'whatsapp_number', 'support_email', 'support_phone',
                'address', 'currency_symbol', 'free_shipping_threshold', 'standard_shipping_fee',
                'announcement_bar', 'brand_story', 'quality_promise', 'shipping_policy',
                'returns_policy', 'privacy_policy', 'terms_policy', 'social_instagram', 'social_facebook',
                'hero_product_id', 'logo_url', 'admin_name', 'contact_person',
                'footer_herbal_title', 'footer_herbal_links',
                'story_subtitle', 'story_title',
                'story_pillar1_title', 'story_pillar1_desc',
                'story_pillar2_title', 'story_pillar2_desc',
                'story_pillar3_title', 'story_pillar3_desc',
                'razorpay_enabled', 'razorpay_mode', 'razorpay_key_id',
            ];

            $db = getDb();
            $stmt = $db->prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
            foreach ($allowedKeys as $key) {
                if (array_key_exists($key, $body)) {
                    $stmt->execute([$key, trim((string)$body[$key])]);
                }
            }
            if (array_key_exists('razorpay_key_secret', $body) && trim((string)$body['razorpay_key_secret']) !== '') {
                $stmt->execute(['razorpay_key_secret', trim((string)$body['razorpay_key_secret'])]);
            }

            $adminName = $body['admin_name'] ?? $body['contact_person'] ?? '';
            if (trim((string)$adminName) !== '') {
                $db->prepare('UPDATE users SET name = ? WHERE id = ?')->execute([trim((string)$adminName), (int)$user['id']]);
            }
            sendJson(['success' => true, 'settings' => getSettingsDict()]);
        }

        // Admin Update Profile
        if ($path === '/api/admin/update-profile') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $newName = trim((string)($body['name'] ?? ''));
            if ($newName === '') {
                sendError('Admin name cannot be empty');
            }
            $db = getDb();
            $db->prepare('UPDATE users SET name = ? WHERE id = ?')->execute([$newName, (int)$user['id']]);
            $db->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_name', ?)")->execute([$newName]);
            $db->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('contact_person', ?)")->execute([$newName]);
            sendJson([
                'success' => true,
                'message' => 'Admin profile updated successfully',
                'name' => $newName,
                'settings' => getSettingsDict(),
            ]);
        }

        // Admin Upload Logo
        if ($path === '/api/admin/upload-logo') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $imageData = (string)($body['image_data'] ?? '');
            if ($imageData === '' || strpos($imageData, ',') === false) {
                sendError('Invalid image data provided');
            }
            [$header, $b64] = explode(',', $imageData, 2);
            $ext = 'png';
            if (stripos($header, 'jpeg') !== false || stripos($header, 'jpg') !== false) {
                $ext = 'jpg';
            } elseif (stripos($header, 'webp') !== false) {
                $ext = 'webp';
            } elseif (stripos($header, 'svg') !== false) {
                $ext = 'svg';
            }
            $rawBytes = base64_decode($b64, true);
            if ($rawBytes === false) {
                sendError('Failed to decode logo image');
            }
            $filename = 'logo_' . time() . '.' . $ext;
            $filepath = PUBLIC_DIR . '/images/' . $filename;
            if (@file_put_contents($filepath, $rawBytes) === false) {
                sendError('Failed to save logo image to disk', 500);
            }
            $logoUrl = '/images/' . $filename;
            $db = getDb();
            $db->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo_url', ?)")->execute([$logoUrl]);
            sendJson(['success' => true, 'logo_url' => $logoUrl, 'settings' => getSettingsDict()]);
        }

        // Admin Set Hero Product
        if ($path === '/api/admin/set-hero-product') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $heroId = $body['product_id'] ?? null;
            if (!$heroId) {
                sendError('Product ID is required');
            }
            $db = getDb();
            $stmt = $db->prepare('SELECT id, name FROM products WHERE id = ?');
            $stmt->execute([(int)$heroId]);
            $prod = $stmt->fetch();
            if (!$prod) {
                sendError('Product not found', 404);
            }
            $db->prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('hero_product_id', ?)")->execute([(string)$heroId]);
            sendJson([
                'success' => true,
                'hero_product_id' => (string)$heroId,
                'product_name' => $prod['name'],
                'settings' => getSettingsDict(),
            ]);
        }

        // Admin Change Password
        if ($path === '/api/admin/change-password') {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            $currentPassword = (string)($body['current_password'] ?? '');
            $newPassword = (string)($body['new_password'] ?? '');
            if ($currentPassword === '' || $newPassword === '') {
                sendError('Current password and new password are required');
            }
            if (strlen($newPassword) < 6) {
                sendError('New password must be at least 6 characters');
            }
            $db = getDb();
            $stmt = $db->prepare("SELECT * FROM users WHERE id = ? AND role = 'admin'");
            $stmt->execute([(int)$user['id']]);
            $adminUser = $stmt->fetch();
            if (!$adminUser || !verifyPassword($currentPassword, (string)$adminUser['password_hash'], (string)$adminUser['salt'])) {
                sendError('Current password is incorrect', 400);
            }
            [$newHash, $newSalt] = hashPassword($newPassword);
            $db->prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')->execute([$newHash, $newSalt, (int)$user['id']]);
            sendJson(['success' => true, 'message' => 'Admin password changed successfully']);
        }

        sendError('Not Found', 404);
    }

    // =========================================================================
    // DELETE ROUTES
    // =========================================================================
    if ($method === 'DELETE') {
        if (preg_match('#^/api/user/addresses/(\d+)$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user) {
                sendError('Unauthorized', 401);
            }
            getDb()->prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?')->execute([(int)$m[1], (int)$user['id']]);
            sendJson(['success' => true, 'message' => 'Address deleted']);
        }

        if (preg_match('#^/api/admin/products/(\d+)$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            getDb()->prepare('UPDATE products SET is_active = 0 WHERE id = ?')->execute([(int)$m[1]]);
            sendJson(['success' => true, 'message' => 'Product archived']);
        }

        if (preg_match('#^/api/admin/products/(\d+)/permanent$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            getDb()->prepare('DELETE FROM products WHERE id = ?')->execute([(int)$m[1]]);
            sendJson(['success' => true, 'message' => 'Product permanently deleted']);
        }

        if (preg_match('#^/api/admin/categories/(\d+)$#', $path, $m)) {
            $user = getUserFromToken(getAuthToken());
            if (!$user || $user['role'] !== 'admin') {
                sendError('Admin access required', 403);
            }
            getDb()->prepare('DELETE FROM categories WHERE id = ?')->execute([(int)$m[1]]);
            sendJson(['success' => true, 'message' => 'Category deleted']);
        }

        sendError('Not Found', 404);
    }

    sendError('Method Not Allowed', 405);
} catch (Throwable $e) {
    sendError('Server error: ' . $e->getMessage(), 500);
}
