#!/usr/bin/env python3
"""떠나찾 상점과 주문 문의를 함께 제공한다."""

import hashlib
import hmac
import json
import os
import secrets
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("SHOP_ORDER_DIR", "/tmp/tunachat-shop-orders"))
DATA_FILE = DATA_DIR / "orders.json"
ADMIN_PASSWORD = os.environ.get("SHOP_ADMIN_PASSWORD", "admin1234")
PRODUCTS = {
    "writing": {"name": "힐링라이팅", "needsAddress": True},
    "drawing": {"name": "힐링드로잉", "needsAddress": True},
    "recording": {"name": "힐링레코딩", "needsAddress": False},
}


def hash_password(password, salt):
    return hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()


def load_orders():
    if not DATA_FILE.exists():
        return []
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    return data if isinstance(data, list) else []


def save_orders(orders):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(orders, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(DATA_FILE)


def public_order(order):
    return {
        "id": order["id"],
        "productName": order["productName"],
        "createdAt": order["createdAt"],
    }


def admin_order(order):
    return {
        "id": order["id"],
        "product": order["product"],
        "productName": order["productName"],
        "name": order["name"],
        "phone": order["phone"],
        "address": order.get("address", ""),
        "email": order.get("email", ""),
        "depositor": order["depositor"],
        "createdAt": order["createdAt"],
    }


class ShopHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/shop-orders":
            self.send_json(200, [public_order(order) for order in load_orders()])
            return
        if path.startswith("/api/"):
            self.send_json(404, {"error": "없는 요청입니다."})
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
        if path == "/api/shop-admin/orders":
            self.admin_orders(body)
            return
        self.send_json(404, {"error": "없는 요청입니다."})

    def create_order(self, body):
        product = str(body.get("product", ""))
        info = PRODUCTS.get(product)
        name = str(body.get("name", "")).strip()
        phone = str(body.get("phone", "")).strip()
        address = str(body.get("address", "")).strip()
        email = str(body.get("email", "")).strip()
        depositor = str(body.get("depositor", "")).strip()
        password = str(body.get("password", ""))
        if not info or not name or not phone or not depositor or len(password) < 4:
            self.send_json(400, {"error": "주문 내용을 확인해 주세요."})
            return
        if info["needsAddress"] and not address:
            self.send_json(400, {"error": "받을 주소를 적어 주세요."})
            return
        if not info["needsAddress"] and not email:
            self.send_json(400, {"error": "쿠폰을 받을 이메일을 적어 주세요."})
            return
        salt = secrets.token_hex(8)
        order = {
            "id": "o" + secrets.token_hex(8),
            "product": product,
            "productName": info["name"],
            "name": name[:80],
            "phone": phone[:40],
            "address": address[:200] if info["needsAddress"] else "",
            "email": email[:120] if not info["needsAddress"] else "",
            "depositor": depositor[:80],
            "salt": salt,
            "passwordHash": hash_password(password, salt),
            "createdAt": datetime.now(timezone.utc).isoformat(),
        }
        orders = load_orders()
        orders.insert(0, order)
        save_orders(orders)
        self.send_json(201, {"id": order["id"]})

    def view_order(self, body):
        order_id = str(body.get("id", ""))
        password = str(body.get("password", ""))
        order = next((item for item in load_orders() if item.get("id") == order_id), None)
        if not order:
            self.send_json(404, {"error": "비밀글을 찾을 수 없습니다."})
            return
        expected = order.get("passwordHash", "")
        actual = hash_password(password, order.get("salt", ""))
        if not hmac.compare_digest(expected, actual):
            self.send_json(403, {"error": "비밀번호가 올바르지 않습니다."})
            return
        self.send_json(200, admin_order(order))

    def admin_orders(self, body):
        password = str(body.get("password", ""))
        if not hmac.compare_digest(password, ADMIN_PASSWORD):
            self.send_json(403, {"error": "비밀번호가 올바르지 않습니다."})
            return
        self.send_json(200, [admin_order(order) for order in load_orders()])

    def send_json(self, status, payload):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        super().log_message(format, *args)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), ShopHandler)
    print(f"shop server on {port}", flush=True)
    server.serve_forever()
