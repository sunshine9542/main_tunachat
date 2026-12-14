<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const NOTICE_VERSION = '2026-12-14-email';
const RETENTION_DAYS = 365;
const SESSION_SECONDS = 1800;
const LOCK_SECONDS = 900;
const LOCK_LIMIT = 5;
const MAIL_FROM = 'admin@playio.net';
const MAIL_REPLY_TO = 'soricollage@naver.com';

$products = [
    'writing' => ['name' => '힐링라이팅', 'needsAddress' => true],
    'drawing' => ['name' => '힐링드로잉', 'needsAddress' => true],
    'recording' => ['name' => '힐링레코딩', 'needsAddress' => false],
];

$dataDir = __DIR__ . '/shop-data';
$ordersFile = $dataDir . '/orders.json';
$keyFile = $dataDir . '/order.key';
$adminFile = $dataDir . '/admin-password.txt';
$sessionFile = $dataDir . '/sessions.json';
$attemptFile = $dataDir . '/attempts.json';

function respond(int $status, $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function ensure_data_dir(string $dir): void
{
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
        respond(500, ['error' => '주문 저장소를 만들지 못했습니다.']);
    }
}

function read_json_file(string $file, $fallback)
{
    if (!is_file($file)) {
        return $fallback;
    }
    $decoded = json_decode((string)file_get_contents($file), true);
    return $decoded === null ? $fallback : $decoded;
}

function write_json_file(string $file, $value): void
{
    $tmp = $file . '.tmp';
    if (file_put_contents($tmp, json_encode($value, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), LOCK_EX) === false) {
        respond(500, ['error' => '주문을 저장하지 못했습니다.']);
    }
    chmod($tmp, 0600);
    rename($tmp, $file);
    chmod($file, 0600);
}

function order_key(string $dir, string $file): string
{
    ensure_data_dir($dir);
    if (!is_file($file)) {
        file_put_contents($file, base64_encode(random_bytes(32)), LOCK_EX);
        chmod($file, 0600);
    }
    $raw = base64_decode(trim((string)file_get_contents($file)), true);
    if ($raw === false || strlen($raw) !== 32) {
        respond(500, ['error' => '주문 저장소를 열지 못했습니다.']);
    }
    return $raw;
}

function encrypt_personal(array $payload, string $key): string
{
    $iv = random_bytes(16);
    $cipher = openssl_encrypt(json_encode($payload, JSON_UNESCAPED_UNICODE), 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
    if ($cipher === false) {
        respond(500, ['error' => '주문을 저장하지 못했습니다.']);
    }
    return base64_encode($iv . $cipher);
}

function decrypt_personal(string $token, string $key): array
{
    $empty = [
        'name' => '', 'phone' => '', 'address' => '', 'email' => '', 'depositor' => '',
        'noticeText' => '', 'cashReceipt' => false, 'cashReceiptPurpose' => '',
        'cashReceiptNumber' => '', 'cashReceiptBusinessNumber' => '',
    ];
    $raw = base64_decode($token, true);
    if ($raw === false || strlen($raw) < 17) {
        return $empty;
    }
    $plain = openssl_decrypt(substr($raw, 16), 'aes-256-cbc', $key, OPENSSL_RAW_DATA, substr($raw, 0, 16));
    if ($plain === false) {
        return $empty;
    }
    $data = json_decode($plain, true);
    if (!is_array($data)) {
        return $empty;
    }
    foreach ($empty as $field => $default) {
        if (!array_key_exists($field, $data)) {
            $data[$field] = $default;
        }
    }
    return $data;
}

function guidance_text(string $product, string $productName): string
{
    $timing = $product === 'recording'
        ? '입금이 확인되면 이용쿠폰번호를 이 이메일로 보냅니다. 12시간 이내에 발송됩니다.'
        : '입금이 확인되면 책과 앱이용쿠폰을 택배로 보냅니다.';
    return "떠나찾 상점 주문이 접수되었습니다.\n\n"
        . "상품: {$productName}\n\n"
        . "아래 계좌로 송금해 주세요.\n"
        . "은행: 신한은행\n"
        . "계좌번호: 100-033-620126\n"
        . "예금주: 소리꼴라쥬(주)\n\n"
        . "입금자명은 주문에 적은 이름과 같게 보내 주세요.\n\n"
        . $timing . "\n\n"
        . "해당 메일은 발신 전용입니다.\n"
        . "문의는 주문현황에 남기거나 soricollage@naver.com으로 보내 주세요.";
}

function send_guidance_email(string $recipient, string $body): bool
{
    if ($recipient === '' || strpbrk($recipient, "\r\n") !== false) {
        return false;
    }
    $subject = '=?UTF-8?B?' . base64_encode('떠나찾 상점 주문 안내') . '?=';
    $fromName = '=?UTF-8?B?' . base64_encode('떠나찾 상점') . '?=';
    $headers = [
        'From: ' . $fromName . ' <' . MAIL_FROM . '>',
        'Reply-To: ' . MAIL_REPLY_TO,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
    ];
    return mail($recipient, $subject, $body, implode("\r\n", $headers), '-f' . MAIL_FROM);
}

function valid_email(string $value): bool
{
    return $value !== '' && strlen($value) <= 120 && strpbrk($value, "\r\n") === false
        && filter_var($value, FILTER_VALIDATE_EMAIL) !== false;
}

function load_orders(string $file): array
{
    $orders = read_json_file($file, []);
    if (!is_array($orders)) {
        return [];
    }
    $cutoff = time() - RETENTION_DAYS * 86400;
    $kept = [];
    foreach ($orders as $order) {
        if (!is_array($order)) {
            continue;
        }
        $created = strtotime((string)($order['createdAt'] ?? ''));
        if ($created !== false && $created < $cutoff) {
            continue;
        }
        $kept[] = $order;
    }
    return $kept;
}

function cash_receipt_view(array $personal): array
{
    $purposeKey = (string)($personal['cashReceiptPurpose'] ?? '');
    $purposes = ['income' => '소득공제용', 'expense' => '지출증빙용'];
    if (empty($personal['cashReceipt']) || !isset($purposes[$purposeKey])) {
        return [
            'cashReceiptRequested' => false,
            'cashReceiptPurpose' => '',
            'cashReceiptNumber' => '',
        ];
    }
    $number = $purposeKey === 'expense'
        ? (string)($personal['cashReceiptBusinessNumber'] ?? '')
        : (string)($personal['cashReceiptNumber'] ?? '');
    return [
        'cashReceiptRequested' => true,
        'cashReceiptPurpose' => $purposes[$purposeKey],
        'cashReceiptNumber' => $number,
    ];
}

function notice_text_for_customer(string $text): string
{
    $kept = [];
    foreach (preg_split("/\r\n|\n|\r/", $text) as $line) {
        if (preg_match('/^(은행|계좌번호|예금주):/u', trim($line))) {
            continue;
        }
        $kept[] = $line;
    }
    return implode("\n", $kept);
}

function private_order(array $order, string $key): array
{
    $personal = decrypt_personal((string)($order['secret'] ?? ''), $key);
    $result = [
        'id' => $order['id'],
        'product' => $order['product'] ?? '',
        'productName' => $order['productName'] ?? '',
        'name' => (string)$personal['name'],
        'phone' => (string)$personal['phone'],
        'address' => (string)$personal['address'],
        'email' => (string)$personal['email'],
        'depositor' => (string)$personal['depositor'],
        'createdAt' => $order['createdAt'] ?? '',
        'noticeStatus' => $order['noticeStatus'] ?? '',
        'noticeText' => (string)$personal['noticeText'],
        'cashReceiptIssued' => !empty($order['cashReceiptIssued']),
        'paymentConfirmed' => !empty($order['paymentConfirmed']),
    ];
    return $result + cash_receipt_view($personal);
}

function password_matches(array $order, string $password): bool
{
    return password_verify($password, (string)($order['passwordHash'] ?? ''));
}

function client_key(string $scope): string
{
    return $scope . ':' . (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

function attempts(string $file): array
{
    $data = read_json_file($file, []);
    return is_array($data) ? $data : [];
}

function is_locked(string $file, string $key): bool
{
    $data = attempts($file);
    $times = array_values(array_filter($data[$key] ?? [], static fn($time) => is_int($time) && $time > time() - LOCK_SECONDS));
    return count($times) >= LOCK_LIMIT;
}

function note_failure(string $dir, string $file, string $key): void
{
    ensure_data_dir($dir);
    $data = attempts($file);
    $times = array_values(array_filter($data[$key] ?? [], static fn($time) => is_int($time) && $time > time() - LOCK_SECONDS));
    $times[] = time();
    $data[$key] = $times;
    write_json_file($file, $data);
}

function clear_failures(string $file, string $key): void
{
    $data = attempts($file);
    unset($data[$key]);
    write_json_file($file, $data);
}

function bearer_token(): string
{
    $header = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if (stripos($header, 'Bearer ') === 0) {
        return trim(substr($header, 7));
    }
    return '';
}

function sessions(string $file): array
{
    $data = read_json_file($file, []);
    if (!is_array($data)) {
        return [];
    }
    $now = time();
    $kept = [];
    foreach ($data as $token => $expires) {
        if (is_string($token) && is_int($expires) && $expires > $now) {
            $kept[$token] = $expires;
        }
    }
    return $kept;
}

function session_valid(string $file, string $token): bool
{
    if ($token === '') {
        return false;
    }
    $data = sessions($file);
    return isset($data[$token]);
}

function admin_password(string $dir, string $file): string
{
    ensure_data_dir($dir);
    if (!is_file($file) || trim((string)file_get_contents($file)) === '') {
        file_put_contents($file, bin2hex(random_bytes(9)), LOCK_EX);
        chmod($file, 0600);
    }
    return trim((string)file_get_contents($file));
}

function read_cash_receipt(array $body, string $phone): array
{
    if (($body['cashReceipt'] ?? false) !== true) {
        return [[
            'cashReceipt' => false,
            'cashReceiptPurpose' => '',
            'cashReceiptNumber' => '',
            'cashReceiptBusinessNumber' => '',
        ], null];
    }
    $purpose = trim((string)($body['cashReceiptPurpose'] ?? ''));
    if ($purpose !== 'income' && $purpose !== 'expense') {
        return [[], '현금영수증 용도를 선택해 주세요.'];
    }
    $number = '';
    $business = '';
    if ($purpose === 'income') {
        $number = trim((string)($body['cashReceiptNumber'] ?? '')) ?: $phone;
        $digits = preg_replace('/\D/', '', $number) ?? '';
        if (strlen($digits) < 8 || strlen($digits) > 20 || strlen($number) > 40) {
            return [[], '현금영수증 발급 번호를 확인해 주세요. 전화번호 또는 현금영수증 카드번호를 적어 주세요.'];
        }
    } else {
        $business = trim((string)($body['cashReceiptBusinessNumber'] ?? ''));
        $digits = preg_replace('/\D/', '', $business) ?? '';
        if (strlen($digits) !== 10) {
            return [[], '사업자등록번호 10자리를 적어 주세요.'];
        }
    }
    return [[
        'cashReceipt' => true,
        'cashReceiptPurpose' => $purpose,
        'cashReceiptNumber' => $number,
        'cashReceiptBusinessNumber' => $business,
    ], null];
}

ensure_data_dir($dataDir);
$key = order_key($dataDir, $keyFile);
$route = (string)($_GET['route'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$raw = file_get_contents('php://input') ?: '';
if (strlen($raw) > 20000) {
    respond(413, ['error' => '내용이 너무 깁니다.']);
}
$body = json_decode($raw !== '' ? $raw : '{}', true);
if (!is_array($body)) {
    respond(400, ['error' => '요청을 읽을 수 없습니다.']);
}

if ($route === 'orders' && $method === 'GET') {
    $list = [];
    foreach (load_orders($ordersFile) as $order) {
        $list[] = [
            'id' => $order['id'],
            'productName' => $order['productName'] ?? '',
            'createdAt' => $order['createdAt'] ?? '',
        ];
    }
    respond(200, $list);
}

if ($route === 'orders' && $method === 'POST') {
    if (($body['consent'] ?? false) !== true) {
        respond(400, ['error' => '개인정보 수집·이용에 동의해야 주문을 남길 수 있습니다.']);
    }
    $product = (string)($body['product'] ?? '');
    $info = $products[$product] ?? null;
    $name = trim((string)($body['name'] ?? ''));
    $phone = trim((string)($body['phone'] ?? ''));
    $address = trim((string)($body['address'] ?? ''));
    $email = trim((string)($body['email'] ?? ''));
    $depositor = trim((string)($body['depositor'] ?? ''));
    $password = (string)($body['password'] ?? '');
    if (!$info || $name === '' || $phone === '' || $depositor === '' || strlen($password) < 8) {
        respond(400, ['error' => '주문 내용을 확인해 주세요. 비밀번호는 8자 이상입니다.']);
    }
    if ($info['needsAddress'] && $address === '') {
        respond(400, ['error' => '받을 주소를 적어 주세요.']);
    }
    if ($email === '') {
        respond(400, ['error' => '안내를 받을 이메일을 적어 주세요.']);
    }
    if (!valid_email($email)) {
        respond(400, ['error' => '이메일 주소를 확인해 주세요.']);
    }
    [$cashReceipt, $cashError] = read_cash_receipt($body, $phone);
    if ($cashError !== null) {
        respond(400, ['error' => $cashError]);
    }
    $noticeText = guidance_text($product, $info['name']);
    $noticeStatus = send_guidance_email($email, $noticeText) ? 'sent' : 'not_sent';
    $order = [
        'id' => 'o' . bin2hex(random_bytes(8)),
        'product' => $product,
        'productName' => $info['name'],
        'createdAt' => gmdate('c'),
        'passwordHash' => password_hash($password, PASSWORD_DEFAULT),
        'consentAt' => gmdate('c'),
        'noticeVersion' => NOTICE_VERSION,
        'noticeStatus' => $noticeStatus,
        'secret' => encrypt_personal([
            'name' => substr($name, 0, 80),
            'phone' => substr($phone, 0, 40),
            'address' => $info['needsAddress'] ? substr($address, 0, 200) : '',
            'email' => substr($email, 0, 120),
            'depositor' => substr($depositor, 0, 80),
            'noticeText' => $noticeText,
            'cashReceipt' => $cashReceipt['cashReceipt'],
            'cashReceiptPurpose' => $cashReceipt['cashReceiptPurpose'],
            'cashReceiptNumber' => $cashReceipt['cashReceiptNumber'],
            'cashReceiptBusinessNumber' => $cashReceipt['cashReceiptBusinessNumber'],
        ], $key),
    ];
    admin_password($dataDir, $adminFile);
    $orders = load_orders($ordersFile);
    array_unshift($orders, $order);
    write_json_file($ordersFile, $orders);
    respond(201, ['id' => $order['id'], 'noticeStatus' => $noticeStatus]);
}

if ($route === 'view' && $method === 'POST') {
    $orderId = (string)($body['id'] ?? '');
    $password = (string)($body['password'] ?? '');
    $lockKey = client_key('view:' . $orderId);
    if (is_locked($attemptFile, $lockKey)) {
        respond(429, ['error' => '비밀번호 확인이 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요.']);
    }
    $order = null;
    foreach (load_orders($ordersFile) as $item) {
        if (($item['id'] ?? '') === $orderId) {
            $order = $item;
            break;
        }
    }
    if (!$order) {
        respond(404, ['error' => '주문을 찾을 수 없습니다.']);
    }
    if (!password_matches($order, $password)) {
        note_failure($dataDir, $attemptFile, $lockKey);
        respond(403, ['error' => '비밀번호가 올바르지 않습니다.']);
    }
    clear_failures($attemptFile, $lockKey);
    $view = private_order($order, $key);
    $view['noticeText'] = notice_text_for_customer((string)$view['noticeText']);
    respond(200, $view);
}

if ($route === 'delete' && $method === 'POST') {
    $orderId = (string)($body['id'] ?? '');
    $password = (string)($body['password'] ?? '');
    $lockKey = client_key('delete:' . $orderId);
    if (is_locked($attemptFile, $lockKey)) {
        respond(429, ['error' => '삭제 확인이 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요.']);
    }
    $orders = load_orders($ordersFile);
    $order = null;
    foreach ($orders as $item) {
        if (($item['id'] ?? '') === $orderId) {
            $order = $item;
            break;
        }
    }
    if (!$order) {
        respond(404, ['error' => '주문을 찾을 수 없습니다.']);
    }
    if (!password_matches($order, $password)) {
        note_failure($dataDir, $attemptFile, $lockKey);
        respond(403, ['error' => '비밀번호가 올바르지 않습니다.']);
    }
    clear_failures($attemptFile, $lockKey);
    write_json_file($ordersFile, array_values(array_filter($orders, static fn($item) => ($item['id'] ?? '') !== $orderId)));
    respond(200, ['deleted' => true]);
}

if ($route === 'admin-login' && $method === 'POST') {
    $lockKey = client_key('admin');
    if (is_locked($attemptFile, $lockKey)) {
        respond(429, ['error' => '로그인 시도가 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요.']);
    }
    $password = (string)($body['password'] ?? '');
    if (!hash_equals(admin_password($dataDir, $adminFile), $password)) {
        note_failure($dataDir, $attemptFile, $lockKey);
        respond(403, ['error' => '비밀번호가 올바르지 않습니다.']);
    }
    clear_failures($attemptFile, $lockKey);
    $token = bin2hex(random_bytes(24));
    $current = sessions($sessionFile);
    $current[$token] = time() + SESSION_SECONDS;
    write_json_file($sessionFile, $current);
    respond(200, ['token' => $token]);
}

if ($route === 'admin-orders' && $method === 'POST') {
    if (!session_valid($sessionFile, bearer_token())) {
        respond(401, ['error' => '관리자 확인이 필요합니다.']);
    }
    $list = [];
    foreach (load_orders($ordersFile) as $order) {
        $list[] = private_order($order, $key);
    }
    respond(200, $list);
}

if ($route === 'admin-delete' && $method === 'POST') {
    if (!session_valid($sessionFile, bearer_token())) {
        respond(401, ['error' => '관리자 확인이 필요합니다.']);
    }
    $orderId = (string)($body['id'] ?? '');
    $orders = load_orders($ordersFile);
    $found = false;
    foreach ($orders as $item) {
        if (($item['id'] ?? '') === $orderId) {
            $found = true;
            break;
        }
    }
    if (!$found) {
        respond(404, ['error' => '주문을 찾을 수 없습니다.']);
    }
    write_json_file($ordersFile, array_values(array_filter($orders, static fn($item) => ($item['id'] ?? '') !== $orderId)));
    respond(200, ['deleted' => true]);
}

if ($route === 'admin-cash-issued' && $method === 'POST') {
    if (!session_valid($sessionFile, bearer_token())) {
        respond(401, ['error' => '관리자 확인이 필요합니다.']);
    }
    $orderId = (string)($body['id'] ?? '');
    $issued = ($body['issued'] ?? false) === true;
    $orders = load_orders($ordersFile);
    $found = false;
    foreach ($orders as &$item) {
        if (($item['id'] ?? '') === $orderId) {
            if ($issued && empty($item['paymentConfirmed'])) {
                respond(409, ['error' => '입금이 확인된 주문만 현금영수증을 발급한 것으로 표시할 수 있습니다.']);
            }
            $item['cashReceiptIssued'] = $issued;
            $found = true;
            break;
        }
    }
    unset($item);
    if (!$found) {
        respond(404, ['error' => '주문을 찾을 수 없습니다.']);
    }
    write_json_file($ordersFile, $orders);
    respond(200, ['id' => $orderId, 'cashReceiptIssued' => $issued]);
}

if ($route === 'admin-payment' && $method === 'POST') {
    if (!session_valid($sessionFile, bearer_token())) {
        respond(401, ['error' => '관리자 확인이 필요합니다.']);
    }
    $orderId = (string)($body['id'] ?? '');
    $confirmed = ($body['confirmed'] ?? false) === true;
    $orders = load_orders($ordersFile);
    $found = false;
    foreach ($orders as &$item) {
        if (($item['id'] ?? '') === $orderId) {
            if (!$confirmed && !empty($item['cashReceiptIssued'])) {
                respond(409, ['error' => '현금영수증을 발급한 주문은 입금 확인을 되돌리기 전에 발급 표시를 먼저 되돌려 주세요.']);
            }
            $item['paymentConfirmed'] = $confirmed;
            $found = true;
            break;
        }
    }
    unset($item);
    if (!$found) {
        respond(404, ['error' => '주문을 찾을 수 없습니다.']);
    }
    write_json_file($ordersFile, $orders);
    respond(200, ['id' => $orderId, 'paymentConfirmed' => $confirmed]);
}

if ($route === 'admin-logout' && $method === 'POST') {
    $token = bearer_token();
    $current = sessions($sessionFile);
    unset($current[$token]);
    write_json_file($sessionFile, $current);
    respond(200, ['loggedOut' => true]);
}

respond(404, ['error' => '없는 요청입니다.']);
