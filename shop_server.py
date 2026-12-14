#!/usr/bin/env python3
"""떠나찾 상점과 주문 문의를 함께 제공한다."""

import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import threading
import time
from email.message import EmailMessage
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from cryptography.fernet import Fernet, InvalidToken

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("SHOP_ORDER_DIR", "/tmp/tunachat-shop-orders"))
DATA_FILE = DATA_DIR / "orders.json"
KEY_FILE = DATA_DIR / "order.key"
ADMIN_PASSWORD_FILE = DATA_DIR / "admin.password"
ORDER_LOCK = threading.RLock()
BLOCKED_NAMES = {"orders.json", "order.key", "admin.password", "orders.tmp"}
PUBLIC_SUFFIXES = {
    ".html", ".css", ".js", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp",
    ".ico", ".woff", ".woff2", ".pdf", ".txt", ".json", ".mp3", ".wav", ".m4a",
    ".mp4", ".webm", ".ogg",
}
NOTICE_VERSION = "2026-12-13-email"
EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
RETENTION_DAYS = 365
PBKDF2_ROUNDS = 200_000
PRODUCTS = {
    "writing": {"name": "힐링라이팅", "needsAddress": True},
    "drawing": {"name": "힐링드로잉", "needsAddress": True},
    "recording": {"name": "힐링레코딩", "needsAddress": False},
}
PERSONAL_FIELDS = ("name", "phone", "address", "email", "depositor")
CASH_RECEIPT_PURPOSES = {
    "income": "소득공제용",
    "expense": "지출증빙용",
}
FAILED_ATTEMPTS = {}
ADMIN_SESSIONS = {}
SESSION_SECONDS = 30 * 60
LOCK_WINDOW = 15 * 60
LOCK_LIMIT = 5


def now_utc():
    return datetime.now(timezone.utc)


def ensure_private_dir():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(DATA_DIR, 0o700)


def load_admin_password():
    env_password = os.environ.get("SHOP_ADMIN_PASSWORD", "").strip()
    if env_password:
        return env_password
    ensure_private_dir()
    if not ADMIN_PASSWORD_FILE.exists() or not ADMIN_PASSWORD_FILE.read_text(encoding="utf-8").strip():
        ADMIN_PASSWORD_FILE.write_text(secrets.token_urlsafe(18), encoding="utf-8")
    os.chmod(ADMIN_PASSWORD_FILE, 0o600)
    return ADMIN_PASSWORD_FILE.read_text(encoding="utf-8").strip()


def load_fernet():
    ensure_private_dir()
    env_key = os.environ.get("SHOP_ORDER_KEY", "").strip()
    if env_key:
        return Fernet(env_key.encode("utf-8"))
    if not KEY_FILE.exists():
        KEY_FILE.write_bytes(Fernet.generate_key())
        os.chmod(KEY_FILE, 0o600)
    os.chmod(KEY_FILE, 0o600)
    return Fernet(KEY_FILE.read_bytes().strip())


def encrypt_personal(payload):
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    return load_fernet().encrypt(raw).decode("utf-8")


def decrypt_personal(token):
    empty = {field: "" for field in PERSONAL_FIELDS}
    empty["noticeText"] = ""
    try:
        raw = load_fernet().decrypt(token.encode("utf-8"))
    except (InvalidToken, ValueError, AttributeError):
        return empty
    data = json.loads(raw.decode("utf-8"))
    result = {field: str(data.get(field, "")) for field in PERSONAL_FIELDS}
    result["noticeText"] = str(data.get("noticeText", ""))
    result["cashReceipt"] = bool(data.get("cashReceipt"))
    result["cashReceiptPurpose"] = str(data.get("cashReceiptPurpose", ""))
    result["cashReceiptNumber"] = str(data.get("cashReceiptNumber", ""))
    result["cashReceiptBusinessNumber"] = str(data.get("cashReceiptBusinessNumber", ""))
    return result


def valid_email(value):
    if not value or len(value) > 120 or any(ch in value for ch in "\r\n"):
        return False
    return EMAIL_PATTERN.fullmatch(value) is not None


def guidance_text(product, product_name):
    if product == "recording":
        timing = "입금이 확인되면 이용쿠폰번호를 이 이메일로 보냅니다. 12시간 이내에 발송됩니다."
    else:
        timing = "입금이 확인되면 책과 앱이용쿠폰을 택배로 보냅니다."
    return (
        "떠나찾 상점 주문이 접수되었습니다.\n\n"
        f"상품: {product_name}\n\n"
        "아래 계좌로 송금해 주세요.\n"
        "은행: 신한은행\n"
        "계좌번호: 100-033-620126\n"
        "예금주: 소리꼴라쥬(주)\n\n"
        "입금자명은 주문에 적은 이름과 같게 보내 주세요.\n\n"
        + timing
        + "\n\n"
        + "해당 메일은 발신 전용입니다.\n"
        + "문의는 주문현황에 남기거나 soricollage@naver.com으로 보내 주세요."
    )


def mail_sender_configured():
    host = os.environ.get("SHOP_SMTP_HOST", "").strip()
    sender = os.environ.get("SHOP_SMTP_FROM", "").strip()
    return bool(host and sender and "@" in sender and "\n" not in sender and "\r" not in sender)


def send_guidance_email(recipient, body):
    if not mail_sender_configured():
        return False
    host = os.environ.get("SHOP_SMTP_HOST", "").strip()
    sender = os.environ.get("SHOP_SMTP_FROM", "").strip()
    port_text = os.environ.get("SHOP_SMTP_PORT", "").strip()
    use_ssl = os.environ.get("SHOP_SMTP_SSL", "").strip() == "1" or port_text == "465"
    try:
        port = int(port_text) if port_text else (465 if use_ssl else 587)
    except ValueError:
        return False
    message = EmailMessage()
    message["Subject"] = "떠나찾 상점 주문 안내"
    message["From"] = sender
    message["To"] = recipient
    reply_to = os.environ.get("SHOP_SMTP_REPLY_TO", "soricollage@naver.com").strip()
    if reply_to and "@" in reply_to and "\n" not in reply_to and "\r" not in reply_to:
        message["Reply-To"] = reply_to
    message.set_content(body)
    try:
        if use_ssl:
            client = smtplib.SMTP_SSL(host, port, timeout=10)
        else:
            client = smtplib.SMTP(host, port, timeout=10)
        with client:
            if not use_ssl and os.environ.get("SHOP_SMTP_STARTTLS", "1").strip() != "0":
                client.starttls()
            user = os.environ.get("SHOP_SMTP_USER", "").strip()
            password = os.environ.get("SHOP_SMTP_PASSWORD", "")
            if user:
                client.login(user, password)
            client.send_message(message)
        return True
    except (OSError, smtplib.SMTPException, ValueError):
        return False


def hash_password(password, salt, rounds=PBKDF2_ROUNDS):
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), rounds)
    return digest.hex()


def digest_matches(expected, actual):
    expected_b = str(expected).encode("utf-8")
    actual_b = str(actual).encode("utf-8")
    if len(expected_b) != len(actual_b):
        hmac.compare_digest(actual_b, actual_b)
        return False
    return hmac.compare_digest(expected_b, actual_b)


def password_matches(order, password):
    salt = order.get("salt", "")
    expected = order.get("passwordHash", "")
    if order.get("passwordAlgo") == "pbkdf2":
        actual = hash_password(password, salt, int(order.get("passwordRounds") or PBKDF2_ROUNDS))
    else:
        actual = hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()
    return digest_matches(expected, actual)


def parse_time(value):
    try:
        parsed = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def migrate_order(order):
    if order.get("secret"):
        return order
    personal = {field: str(order.get(field, "")) for field in PERSONAL_FIELDS}
    migrated = {
        "id": order.get("id") or ("o" + secrets.token_hex(8)),
        "product": order.get("product", ""),
        "productName": order.get("productName", ""),
        "createdAt": order.get("createdAt") or now_utc().isoformat(),
        "salt": order.get("salt", ""),
        "passwordHash": order.get("passwordHash", ""),
        "passwordAlgo": order.get("passwordAlgo", "sha256"),
        "consentAt": order.get("consentAt", ""),
        "noticeVersion": order.get("noticeVersion", ""),
        "secret": encrypt_personal(personal),
    }
    return migrated


def load_orders():
    with ORDER_LOCK:
        return _load_orders()


def _load_orders():
    if not DATA_FILE.exists():
        return []
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(data, list):
        return []
    cutoff = now_utc() - timedelta(days=RETENTION_DAYS)
    kept = []
    changed = False
    for item in data:
        if not isinstance(item, dict):
            changed = True
            continue
        created = parse_time(item.get("createdAt"))
        if created and created < cutoff:
            changed = True
            continue
        migrated = migrate_order(item)
        if migrated is not item and migrated != item:
            changed = True
        kept.append(migrated)
    if changed or any("name" in item for item in data if isinstance(item, dict)):
        _save_orders(kept)
    return kept


def save_orders(orders):
    with ORDER_LOCK:
        _save_orders(orders)


def _save_orders(orders):
    ensure_private_dir()
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(orders, ensure_ascii=False, indent=2), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(DATA_FILE)
    os.chmod(DATA_FILE, 0o600)


def public_order(order):
    return {
        "id": order["id"],
        "productName": order["productName"],
        "createdAt": order["createdAt"],
    }


def cash_receipt_view(personal):
    requested = bool(personal.get("cashReceipt"))
    purpose_key = personal.get("cashReceiptPurpose", "")
    purpose = CASH_RECEIPT_PURPOSES.get(purpose_key, "")
    if not requested or purpose_key not in CASH_RECEIPT_PURPOSES:
        return {
            "cashReceiptRequested": False,
            "cashReceiptPurpose": "",
            "cashReceiptNumber": "",
        }
    number = personal.get("cashReceiptBusinessNumber", "") if purpose_key == "expense" else personal.get("cashReceiptNumber", "")
    return {
        "cashReceiptRequested": True,
        "cashReceiptPurpose": purpose,
        "cashReceiptNumber": number,
    }


def notice_text_for_customer(text):
    kept = []
    for line in str(text).splitlines():
        stripped = line.strip()
        if stripped.startswith("은행:") or stripped.startswith("계좌번호:") or stripped.startswith("예금주:"):
            continue
        kept.append(line)
    return "\n".join(kept)


def private_order(order):
    personal = decrypt_personal(order.get("secret", ""))
    result = {
        "id": order["id"],
        "product": order.get("product", ""),
        "productName": order.get("productName", ""),
        "name": personal["name"],
        "phone": personal["phone"],
        "address": personal["address"],
        "email": personal["email"],
        "depositor": personal["depositor"],
        "createdAt": order.get("createdAt", ""),
        "noticeStatus": order.get("noticeStatus", ""),
        "noticeText": personal.get("noticeText", ""),
        "cashReceiptIssued": bool(order.get("cashReceiptIssued")),
        "paymentConfirmed": bool(order.get("paymentConfirmed")),
    }
    result.update(cash_receipt_view(personal))
    return result


def normalize_issue_number(value):
    return re.sub(r"\D", "", value)


def read_cash_receipt(body, phone):
    requested = body.get("cashReceipt") is True
    if not requested:
        return {
            "cashReceipt": False,
            "cashReceiptPurpose": "",
            "cashReceiptNumber": "",
            "cashReceiptBusinessNumber": "",
        }, None
    purpose = str(body.get("cashReceiptPurpose", "")).strip()
    if purpose not in CASH_RECEIPT_PURPOSES:
        return None, "현금영수증 용도를 선택해 주세요."
    if purpose == "income":
        number = str(body.get("cashReceiptNumber", "")).strip() or phone
        digits = normalize_issue_number(number)
        if len(digits) < 8 or len(digits) > 20 or len(number) > 40:
            return None, "현금영수증 발급 번호를 확인해 주세요. 전화번호 또는 현금영수증 카드번호를 적어 주세요."
        return {
            "cashReceipt": True,
            "cashReceiptPurpose": "income",
            "cashReceiptNumber": number[:40],
            "cashReceiptBusinessNumber": "",
        }, None
    business = str(body.get("cashReceiptBusinessNumber", "")).strip()
    digits = normalize_issue_number(business)
    if len(digits) != 10 or len(business) > 20:
        return None, "사업자등록번호 10자리를 적어 주세요."
    return {
        "cashReceipt": True,
        "cashReceiptPurpose": "expense",
        "cashReceiptNumber": "",
        "cashReceiptBusinessNumber": business[:20],
    }, None


def client_key(handler, scope):
    return scope + ":" + (handler.client_address[0] if handler.client_address else "unknown")


def is_locked(key):
    stamps = [stamp for stamp in FAILED_ATTEMPTS.get(key, []) if time.time() - stamp < LOCK_WINDOW]
    FAILED_ATTEMPTS[key] = stamps
    return len(stamps) >= LOCK_LIMIT


def note_failure(key):
    FAILED_ATTEMPTS.setdefault(key, []).append(time.time())


def clear_failures(key):
    FAILED_ATTEMPTS.pop(key, None)


def issue_session():
    token = secrets.token_urlsafe(32)
    ADMIN_SESSIONS[token] = time.time() + SESSION_SECONDS
    return token


def session_valid(token):
    expires = ADMIN_SESSIONS.get(token or "")
    if not expires:
        return False
    if expires < time.time():
        ADMIN_SESSIONS.pop(token, None)
        return False
    ADMIN_SESSIONS[token] = time.time() + SESSION_SECONDS
    return True


class ShopHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        super().end_headers()

    def static_blocked(self):
        raw = unquote(urlparse(self.path).path)
        parts = [part for part in raw.split("/") if part and part != "."]
        if any(part.startswith(".") or part == ".." for part in parts):
            return True
        if parts and (parts[-1] in BLOCKED_NAMES or parts[-1].endswith(".tmp")):
            return True
        target = Path(self.translate_path(self.path)).resolve()
        try:
            target.relative_to(ROOT.resolve())
        except ValueError:
            return True
        try:
            target.relative_to(DATA_DIR.resolve())
            return True
        except (ValueError, OSError):
            pass
        if target.is_dir() or raw.endswith("/") or raw in ("", "/"):
            return False
        if target.exists() and target.is_file() and target.suffix.lower() not in PUBLIC_SUFFIXES:
            return True
        return False

    def do_HEAD(self):
        path = urlparse(self.path).path
        if path.startswith("/api/") or self.static_blocked():
            self.send_error(404)
            return
        super().do_HEAD()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/shop-orders":
            self.send_json(200, [public_order(order) for order in load_orders()])
            return
        if path.startswith("/api/"):
            self.send_json(404, {"error": "없는 요청입니다."})
            return
        if self.static_blocked():
            self.send_error(404)
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length > 20000:
            self.send_json(413, {"error": "내용이 너무 깁니다."})
            return
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_json(400, {"error": "요청을 읽을 수 없습니다."})
            return
        if not isinstance(body, dict):
            self.send_json(400, {"error": "요청을 읽을 수 없습니다."})
            return
        if path == "/api/shop-orders":
            self.create_order(body)
            return
        if path == "/api/shop-orders/view":
            self.view_order(body)
            return
        if path == "/api/shop-orders/delete":
            self.delete_own_order(body)
            return
        if path == "/api/shop-admin/login":
            self.admin_login(body)
            return
        if path == "/api/shop-admin/orders":
            self.admin_orders()
            return
        if path == "/api/shop-admin/delete":
            self.admin_delete(body)
            return
        if path == "/api/shop-admin/logout":
            self.admin_logout()
            return
        if path == "/api/shop-admin/cash-issued":
            self.admin_cash_issued(body)
            return
        if path == "/api/shop-admin/payment":
            self.admin_payment(body)
            return
        self.send_json(404, {"error": "없는 요청입니다."})

    def bearer_token(self):
        header = self.headers.get("Authorization", "")
        if header.startswith("Bearer "):
            return header[7:].strip()
        return ""

    def create_order(self, body):
        with ORDER_LOCK:
            self._create_order(body)

    def _create_order(self, body):
        if body.get("consent") is not True:
            self.send_json(400, {"error": "개인정보 수집·이용에 동의해야 주문을 남길 수 있습니다."})
            return
        product = str(body.get("product", ""))
        info = PRODUCTS.get(product)
        name = str(body.get("name", "")).strip()
        phone = str(body.get("phone", "")).strip()
        address = str(body.get("address", "")).strip()
        email = str(body.get("email", "")).strip()
        depositor = str(body.get("depositor", "")).strip()
        password = str(body.get("password", ""))
        if not info or not name or not phone or not depositor or len(password) < 8:
            self.send_json(400, {"error": "주문 내용을 확인해 주세요. 비밀번호는 8자 이상입니다."})
            return
        if info["needsAddress"] and not address:
            self.send_json(400, {"error": "받을 주소를 적어 주세요."})
            return
        if not email:
            self.send_json(400, {"error": "안내를 받을 이메일을 적어 주세요."})
            return
        if not valid_email(email):
            self.send_json(400, {"error": "이메일 주소를 확인해 주세요."})
            return
        cash_receipt, cash_error = read_cash_receipt(body, phone)
        if cash_error:
            self.send_json(400, {"error": cash_error})
            return
        notice_text = guidance_text(product, info["name"])
        if mail_sender_configured():
            notice_status = "sent" if send_guidance_email(email, notice_text) else "not_sent"
        else:
            notice_status = "pending"
        salt = secrets.token_hex(16)
        order = {
            "id": "o" + secrets.token_hex(8),
            "product": product,
            "productName": info["name"],
            "createdAt": now_utc().isoformat(),
            "salt": salt,
            "passwordHash": hash_password(password, salt),
            "passwordAlgo": "pbkdf2",
            "passwordRounds": PBKDF2_ROUNDS,
            "consentAt": now_utc().isoformat(),
            "noticeVersion": NOTICE_VERSION,
            "noticeStatus": notice_status,
            "secret": encrypt_personal({
                "name": name[:80],
                "phone": phone[:40],
                "address": address[:200] if info["needsAddress"] else "",
                "email": email[:120],
                "depositor": depositor[:80],
                "noticeText": notice_text,
                "cashReceipt": cash_receipt["cashReceipt"],
                "cashReceiptPurpose": cash_receipt["cashReceiptPurpose"],
                "cashReceiptNumber": cash_receipt["cashReceiptNumber"],
                "cashReceiptBusinessNumber": cash_receipt["cashReceiptBusinessNumber"],
            }),
        }
        orders = _load_orders()
        orders.insert(0, order)
        _save_orders(orders)
        self.send_json(201, {"id": order["id"], "noticeStatus": notice_status})

    def view_order(self, body):
        order_id = str(body.get("id", ""))
        password = str(body.get("password", ""))
        key = client_key(self, "view:" + order_id)
        if is_locked(key):
            self.send_json(429, {"error": "비밀번호 확인이 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요."})
            return
        order = next((item for item in load_orders() if item.get("id") == order_id), None)
        if not order:
            self.send_json(404, {"error": "주문을 찾을 수 없습니다."})
            return
        if not password_matches(order, password):
            note_failure(key)
            self.send_json(403, {"error": "비밀번호가 올바르지 않습니다."})
            return
        clear_failures(key)
        view = private_order(order)
        view["noticeText"] = notice_text_for_customer(view.get("noticeText", ""))
        self.send_json(200, view)

    def delete_own_order(self, body):
        with ORDER_LOCK:
            self._delete_own_order(body)

    def _delete_own_order(self, body):
        order_id = str(body.get("id", ""))
        password = str(body.get("password", ""))
        key = client_key(self, "delete:" + order_id)
        if is_locked(key):
            self.send_json(429, {"error": "삭제 확인이 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요."})
            return
        orders = _load_orders()
        order = next((item for item in orders if item.get("id") == order_id), None)
        if not order:
            self.send_json(404, {"error": "주문을 찾을 수 없습니다."})
            return
        if not password_matches(order, password):
            note_failure(key)
            self.send_json(403, {"error": "비밀번호가 올바르지 않습니다."})
            return
        clear_failures(key)
        _save_orders([item for item in orders if item.get("id") != order_id])
        self.send_json(200, {"deleted": True})

    def admin_login(self, body):
        key = client_key(self, "admin")
        if is_locked(key):
            self.send_json(429, {"error": "로그인 시도가 잠시 제한되었습니다. 15분 뒤 다시 시도해 주세요."})
            return
        password = str(body.get("password", ""))
        if not digest_matches(load_admin_password(), password):
            note_failure(key)
            self.send_json(403, {"error": "비밀번호가 올바르지 않습니다."})
            return
        clear_failures(key)
        self.send_json(200, {"token": issue_session()})

    def admin_orders(self):
        if not session_valid(self.bearer_token()):
            self.send_json(401, {"error": "관리자 확인이 필요합니다."})
            return
        self.send_json(200, [private_order(order) for order in load_orders()])

    def admin_delete(self, body):
        if not session_valid(self.bearer_token()):
            self.send_json(401, {"error": "관리자 확인이 필요합니다."})
            return
        order_id = str(body.get("id", ""))
        with ORDER_LOCK:
            orders = _load_orders()
            if not any(item.get("id") == order_id for item in orders):
                self.send_json(404, {"error": "주문을 찾을 수 없습니다."})
                return
            _save_orders([item for item in orders if item.get("id") != order_id])
        self.send_json(200, {"deleted": True})

    def admin_cash_issued(self, body):
        if not session_valid(self.bearer_token()):
            self.send_json(401, {"error": "관리자 확인이 필요합니다."})
            return
        order_id = str(body.get("id", ""))
        issued = body.get("issued") is True
        with ORDER_LOCK:
            orders = _load_orders()
            found = False
            for item in orders:
                if item.get("id") == order_id:
                    if issued and not item.get("paymentConfirmed"):
                        self.send_json(409, {"error": "입금이 확인된 주문만 현금영수증을 발급한 것으로 표시할 수 있습니다."})
                        return
                    item["cashReceiptIssued"] = issued
                    found = True
                    break
            if not found:
                self.send_json(404, {"error": "주문을 찾을 수 없습니다."})
                return
            _save_orders(orders)
        self.send_json(200, {"id": order_id, "cashReceiptIssued": issued})

    def admin_payment(self, body):
        if not session_valid(self.bearer_token()):
            self.send_json(401, {"error": "관리자 확인이 필요합니다."})
            return
        order_id = str(body.get("id", ""))
        confirmed = body.get("confirmed") is True
        with ORDER_LOCK:
            orders = _load_orders()
            found = False
            for item in orders:
                if item.get("id") == order_id:
                    if not confirmed and item.get("cashReceiptIssued"):
                        self.send_json(409, {"error": "현금영수증을 발급한 주문은 입금 확인을 되돌리기 전에 발급 표시를 먼저 되돌려 주세요."})
                        return
                    item["paymentConfirmed"] = confirmed
                    found = True
                    break
            if not found:
                self.send_json(404, {"error": "주문을 찾을 수 없습니다."})
                return
            _save_orders(orders)
        self.send_json(200, {"id": order_id, "paymentConfirmed": confirmed})

    def admin_logout(self):
        ADMIN_SESSIONS.pop(self.bearer_token(), None)
        self.send_json(200, {"loggedOut": True})

    def send_json(self, status, payload):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    load_admin_password()
    load_orders()
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), ShopHandler)
    print(f"shop server on {port}", flush=True)
    server.serve_forever()
