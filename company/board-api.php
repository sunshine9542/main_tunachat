<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$dataDir = __DIR__ . '/data';
$dataFile = $dataDir . '/posts.php';
const DATA_GUARD = "<?php http_response_code(404); exit; ?>\n";
$config = require __DIR__ . '/board-config.php';

function respond(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function read_posts(string $file): array
{
    if (!is_file($file)) {
        return [];
    }
    $raw = (string)file_get_contents($file);
    if (str_starts_with($raw, DATA_GUARD)) {
        $raw = substr($raw, strlen(DATA_GUARD));
    }
    $decoded = json_decode($raw ?: '[]', true);
    return is_array($decoded) ? $decoded : [];
}

function write_posts(string $dir, string $file, array $posts): void
{
    if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
        respond(500, ['ok' => false, 'error' => '글을 저장하지 못했습니다.']);
    }
    $tmp = $file . '.tmp';
    $json = DATA_GUARD . json_encode(array_values($posts), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    if (file_put_contents($tmp, $json, LOCK_EX) === false || !rename($tmp, $file)) {
        respond(500, ['ok' => false, 'error' => '글을 저장하지 못했습니다.']);
    }
}

function public_post(array $post, int $index, int $total): array
{
    return [
        'id' => $post['id'],
        'no' => 4 + $total - $index,
        'category' => $post['category'],
        'title' => '비밀글',
        'writer' => $post['writer'],
        'secret' => true,
    ];
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';
$input = json_decode(file_get_contents('php://input') ?: '[]', true);
if (!is_array($input)) {
    $input = [];
}

if ($action === 'list') {
    $posts = read_posts($dataFile);
    $list = [];
    $total = count($posts);
    foreach ($posts as $index => $post) {
        $list[] = public_post($post, $index, $total);
    }
    respond(200, ['ok' => true, 'posts' => array_reverse($list)]);
}

if ($action === 'create' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $category = trim((string)($input['category'] ?? ''));
    $title = trim((string)($input['title'] ?? ''));
    $body = trim((string)($input['body'] ?? ''));
    $writer = trim((string)($input['writer'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $allowed = ['일반문의', '사업제안', '건의사항', 'FAQ', '공지'];
    if (!in_array($category, $allowed, true) || $title === '' || $body === '' || $writer === '' || $password === '') {
        respond(400, ['ok' => false, 'error' => '분류, 제목, 내용, 작성자, 비밀번호를 모두 입력해 주세요.']);
    }
    if (mb_strlen($title) > 120 || mb_strlen($writer) > 40 || mb_strlen($body) > 4000 || strlen($password) > 80) {
        respond(400, ['ok' => false, 'error' => '입력한 내용이 너무 깁니다.']);
    }
    $posts = read_posts($dataFile);
    $posts[] = [
        'id' => bin2hex(random_bytes(8)),
        'category' => $category,
        'title' => $title,
        'body' => $body,
        'writer' => $writer,
        'password_hash' => password_hash($password, PASSWORD_DEFAULT),
        'created_at' => gmdate('c'),
    ];
    write_posts($dataDir, $dataFile, $posts);
    respond(200, ['ok' => true]);
}

if ($action === 'view' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $id = (string)($input['id'] ?? '');
    $password = (string)($input['password'] ?? '');
    foreach (read_posts($dataFile) as $post) {
        if (($post['id'] ?? '') !== $id) {
            continue;
        }
        if (!password_verify($password, (string)($post['password_hash'] ?? ''))) {
            respond(403, ['ok' => false, 'error' => '비밀번호가 맞지 않습니다.']);
        }
        respond(200, [
            'ok' => true,
            'post' => [
                'id' => $post['id'],
                'category' => $post['category'],
                'title' => $post['title'],
                'writer' => $post['writer'],
                'body' => $post['body'],
            ],
        ]);
    }
    respond(404, ['ok' => false, 'error' => '게시물을 찾을 수 없습니다.']);
}

if ($action === 'admin' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $password = (string)($input['password'] ?? '');
    if (!password_verify($password, (string)($config['admin_hash'] ?? ''))) {
        respond(403, ['ok' => false, 'error' => '관리자 비밀번호가 맞지 않습니다.']);
    }
    $posts = [];
    foreach (array_reverse(read_posts($dataFile)) as $post) {
        $posts[] = [
            'id' => $post['id'],
            'category' => $post['category'],
            'title' => $post['title'],
            'writer' => $post['writer'],
            'body' => $post['body'],
            'created_at' => $post['created_at'] ?? '',
        ];
    }
    respond(200, ['ok' => true, 'posts' => $posts]);
}

respond(400, ['ok' => false, 'error' => '요청을 처리할 수 없습니다.']);
