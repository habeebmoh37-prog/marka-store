"""سيرفر متجر ماركة - Flask API + استضافة موقع HTML + بوابة Stripe"""
import json
import os
import secrets
import traceback
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory
from flask_cors import CORS
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

import db

app = Flask(__name__, static_folder="static", template_folder="templates")
# خلف الـ proxy (Render/Railway/Cloudflare) نحتاج الهيدرات الأصلية للـ HTTPS والدومين
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)
CORS(app, resources={r"/api/*": {"origins": "*"}})
app.config["MAX_CONTENT_LENGTH"] = 12 * 1024 * 1024  # 12MB

try:
    import stripe
except ImportError:  # سيُطالَب بتثبيته في requirements.txt
    stripe = None

ALLOWED_EXT = {"png", "jpg", "jpeg", "webp", "gif"}


# ---------------------------------------------------------------- helpers
def ok(data=None, status=200, **extra):
    body = data if data is not None else {}
    if isinstance(body, dict):
        body = {**body, **extra}
    return jsonify(body), status


def err(message, status=400):
    return jsonify({"error": message}), status


def body():
    if request.is_json:
        return request.get_json(silent=True) or {}
    return request.form.to_dict()


def current_user():
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return None
    token = header.split(" ", 1)[1].strip()
    row = db.query(
        "SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?",
        (token,),
        one=True,
    )
    return db.row_to_dict(row) if row else None


def login_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return err("يرجى تسجيل الدخول أولاً", 401)
        g.user = user
        return f(*args, **kwargs)

    return wrapper


def admin_required(f):
    @wraps(f)
    def wrapper(*args, **kwargs):
        user = current_user()
        if not user:
            return err("يرجى تسجيل الدخول أولاً", 401)
        if not user["is_admin"]:
            return err("هذا القسم مخصص للمدير فقط", 403)
        g.user = user
        return f(*args, **kwargs)

    return wrapper


def public_user(u):
    return {
        "id": u["id"],
        "name": u["name"],
        "email": u["email"],
        "phone": u["phone"],
        "is_admin": bool(u["is_admin"]),
    }


def serialize_product(p):
    if p is None:
        return None
    d = dict(p)
    try:
        d["images"] = json.loads(d.get("images") or "[]")
    except (ValueError, TypeError):
        d["images"] = []
    d["is_active"] = bool(d["is_active"])
    return d


def cart_payload(user_id):
    rows = db.query(
        """SELECT c.id AS cart_id, c.qty, p.id AS product_id, p.name, p.price,
                  p.image, p.stock
           FROM cart c JOIN products p ON p.id = c.product_id
           WHERE c.user_id = ? ORDER BY c.id DESC""",
        (user_id,),
    )
    items = []
    total = 0.0
    for r in rows:
        line = r["price"] * r["qty"]
        total += line
        items.append(
            {
                "id": r["cart_id"],
                "product_id": r["product_id"],
                "name": r["name"],
                "price": r["price"],
                "image": r["image"],
                "qty": r["qty"],
                "stock": r["stock"],
                "line_total": line,
            }
        )
    return {"items": items, "total": round(total, 2), "count": sum(i["qty"] for i in items)}


def currency_label():
    return {
        "SAR": "ر.س",
        "IQD": "د.ع",
        "JOD": "د.أ",
        "USD": "$",
        "EGP": "ج.م",
        "AED": "د.إ",
    }.get(db.get_setting("currency", "SAR"), db.get_setting("currency", "SAR"))


def public_base_url():
    """رابط المتجر العام لروابط Stripe — يتكيف مع الاستضافة السحابية تلقائياً."""
    configured = db.get_setting("site_url", "")
    if configured and "localhost" not in configured and "127.0.0.1" not in configured:
        return configured.rstrip("/")
    return request.host_url.rstrip("/")


# ---------------------------------------------------------------- page routes
@app.route("/")
def index():
    return send_from_directory("static", "index.html")


@app.route("/admin")
def admin_page():
    return send_from_directory("templates", "admin.html")


@app.route("/privacy.html")
@app.route("/privacy")
def privacy_page():
    return send_from_directory("static", "privacy.html")


# ---------------------------------------------------------------- public API
@app.route("/api/health")
def health():
    return ok({"status": "ok", "store": db.get_setting("store_name", "ماركة")})


@app.route("/api/settings/public")
def public_settings():
    return ok(
        {
            "store_name": db.get_setting("store_name", "ماركة"),
            "currency": db.get_setting("currency", "SAR"),
            "currency_label": currency_label(),
            "stripe_public_key": db.get_setting("stripe_public_key", ""),
            "payment_methods": ["stripe", "cod"],
            "ui": db.get_ui(),
        }
    )


@app.route("/api/categories")
def categories():
    rows = db.query("SELECT * FROM categories ORDER BY sort, id")
    return ok({"categories": [db.row_to_dict(r) for r in rows]})


@app.route("/api/products")
def products():
    where, params = ["is_active = 1"], []
    cat = request.args.get("category", "").strip()
    search = request.args.get("search", "").strip()
    sort = request.args.get("sort", "new")
    if cat.isdigit():
        where.append("category_id = ?")
        params.append(int(cat))
    if search:
        where.append("(name LIKE ? OR description LIKE ?)")
        params += [f"%{search}%", f"%{search}%"]
    order = {
        "price_asc": "price ASC",
        "price_desc": "price DESC",
        "rating": "rating DESC",
        "new": "id DESC",
    }.get(sort, "id DESC")
    try:
        limit = min(int(request.args.get("limit", 60)), 200)
        offset = max(int(request.args.get("offset", 0)), 0)
    except ValueError:
        limit, offset = 60, 0
    sql_where = " AND ".join(where)
    total = db.query(f"SELECT COUNT(*) AS n FROM products WHERE {sql_where}", tuple(params), one=True)["n"]
    rows = db.query(
        f"SELECT * FROM products WHERE {sql_where} ORDER BY {order} LIMIT ? OFFSET ?",
        tuple(params + [limit, offset]),
    )
    return ok({"products": [serialize_product(r) for r in rows], "total": total})


@app.route("/api/products/<int:pid>")
def product_detail(pid):
    row = db.query("SELECT * FROM products WHERE id = ? AND is_active = 1", (pid,), one=True)
    if not row:
        return err("المنتج غير موجود", 404)
    return ok({"product": serialize_product(row)})


# ---------------------------------------------------------------- auth API
@app.route("/api/auth/register", methods=["POST"])
def register():
    d = body()
    name = str(d.get("name", "")).strip()
    email = str(d.get("email", "")).strip().lower()
    password = str(d.get("password", ""))
    if not name or not email or len(password) < 6:
        return err("الاسم والبريد مطلوبان وكلمة المرور 6 أحرف على الأقل")
    if db.query("SELECT id FROM users WHERE email = ?", (email,), one=True):
        return err("هذا البريد مسجل مسبقاً", 409)
    uid = db.execute(
        "INSERT INTO users(name, email, password_hash, phone) VALUES(?, ?, ?, ?)",
        (name, email, generate_password_hash(password), str(d.get("phone", ""))),
    )
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO tokens(token, user_id) VALUES(?, ?)", (token, uid))
    user = db.query("SELECT * FROM users WHERE id = ?", (uid,), one=True)
    return ok({"token": token, "user": public_user(user)}, status=201)


@app.route("/api/auth/login", methods=["POST"])
def login():
    d = body()
    email = str(d.get("email", "")).strip().lower()
    row = db.query("SELECT * FROM users WHERE email = ?", (email,), one=True)
    if not row or not check_password_hash(row["password_hash"], str(d.get("password", ""))):
        return err("البريد أو كلمة المرور غير صحيحة", 401)
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO tokens(token, user_id) VALUES(?, ?)", (token, row["id"]))
    return ok({"token": token, "user": public_user(row)})


@app.route("/api/auth/me")
@login_required
def me():
    return ok({"user": public_user(g.user)})


@app.route("/api/auth/password", methods=["POST"])
@login_required
def change_password():
    d = body()
    new = str(d.get("new_password", ""))
    if len(new) < 6:
        return err("كلمة المرور الجديدة 6 أحرف على الأقل")
    if not check_password_hash(g.user["password_hash"], str(d.get("old_password", ""))):
        return err("كلمة المرور الحالية غير صحيحة", 401)
    db.execute(
        "UPDATE users SET password_hash = ? WHERE id = ?",
        (generate_password_hash(new), g.user["id"]),
    )
    return ok({"message": "تم تغيير كلمة المرور"})


# ---------------------------------------------------------------- cart API
@app.route("/api/cart")
@login_required
def get_cart():
    return ok(cart_payload(g.user["id"]))


@app.route("/api/cart", methods=["POST"])
@login_required
def add_to_cart():
    d = body()
    try:
        pid, qty = int(d.get("product_id")), int(d.get("qty", 1))
    except (ValueError, TypeError):
        return err("بيانات غير صالحة")
    p = db.query("SELECT * FROM products WHERE id = ? AND is_active = 1", (pid,), one=True)
    if not p:
        return err("المنتج غير موجود", 404)
    qty = max(1, min(qty, p["stock"] or 1))
    db.execute(
        """INSERT INTO cart(user_id, product_id, qty) VALUES(?, ?, ?)
           ON CONFLICT(user_id, product_id) DO UPDATE SET qty = excluded.qty""",
        (g.user["id"], pid, qty),
    )
    return ok(cart_payload(g.user["id"]))


@app.route("/api/cart/<int:cid>", methods=["PUT"])
@login_required
def update_cart(cid):
    try:
        qty = int(body().get("qty", 1))
    except (ValueError, TypeError):
        return err("كمية غير صالحة")
    row = db.query(
        "SELECT c.*, p.stock FROM cart c JOIN products p ON p.id=c.product_id "
        "WHERE c.id=? AND c.user_id=?",
        (cid, g.user["id"]),
        one=True,
    )
    if not row:
        return err("العنصر غير موجود في السلة", 404)
    qty = max(0, min(qty, row["stock"] or 1))
    if qty == 0:
        db.execute("DELETE FROM cart WHERE id = ?", (cid,))
    else:
        db.execute("UPDATE cart SET qty = ? WHERE id = ?", (qty, cid))
    return ok(cart_payload(g.user["id"]))


@app.route("/api/cart/<int:cid>", methods=["DELETE"])
@login_required
def remove_from_cart(cid):
    db.execute("DELETE FROM cart WHERE id = ? AND user_id = ?", (cid, g.user["id"]))
    return ok(cart_payload(g.user["id"]))


@app.route("/api/cart", methods=["DELETE"])
@login_required
def clear_cart():
    db.execute("DELETE FROM cart WHERE user_id = ?", (g.user["id"],))
    return ok(cart_payload(g.user["id"]))


# ---------------------------------------------------------------- checkout
@app.route("/api/checkout", methods=["POST"])
@login_required
def checkout():
    d = body()
    method = str(d.get("payment_method", "cod"))
    if method not in ("stripe", "cod"):
        return err("طريقة الدفع غير مدعومة")
    cart = cart_payload(g.user["id"])
    if not cart["items"]:
        return err("السلة فارغة", 400)
    total = cart["total"]
    address = str(d.get("address", "")).strip()
    phone = str(d.get("phone", g.user["phone"] or "")).strip()
    if not address or not phone:
        return err("العنوان ورقم الهاتف مطلوبان")

    oid = db.execute(
        """INSERT INTO orders(user_id, total, status, payment_method, address, phone)
           VALUES(?, ?, 'pending', ?, ?, ?)""",
        (g.user["id"], total, method, address, phone),
    )
    db.executemany(
        """INSERT INTO order_items(order_id, product_id, name, price, qty, image)
           VALUES(?, ?, ?, ?, ?, ?)""",
        [
            (oid, i["product_id"], i["name"], i["price"], i["qty"], i["image"])
            for i in cart["items"]
        ],
    )

    if method == "stripe":
        if stripe is None:
            db.execute("DELETE FROM orders WHERE id = ?", (oid,))
            return err("مكتبة stripe غير مثبتة على السيرفر", 500)
        secret = db.get_setting("stripe_secret_key", "")
        if not secret:
            db.execute("DELETE FROM orders WHERE id = ?", (oid,))
            return err("لم يتم ضبط مفاتيح Stripe من لوحة التحكم", 400)
        stripe.api_key = secret
        cur = db.get_setting("currency", "SAR").lower()
        site = public_base_url()
        try:
            session = stripe.checkout.Session.create(
                mode="payment",
                customer_email=g.user["email"],
                line_items=[
                    {
                        "price_data": {
                            "currency": cur,
                            "product_data": {"name": i["name"]},
                            "unit_amount": int(round(i["price"] * 100)),
                        },
                        "quantity": i["qty"],
                    }
                    for i in cart["items"]
                ],
                success_url=f"{site}/?payment=success&order_id={oid}",
                cancel_url=f"{site}/?payment=cancel&order_id={oid}",
                metadata={"order_id": str(oid)},
            )
        except Exception as exc:
            db.execute("DELETE FROM orders WHERE id = ?", (oid,))
            return err(f"تعذر بدء الدفع: {exc}", 502)
        db.execute("UPDATE orders SET payment_intent_id = ? WHERE id = ?", (session["id"], oid))
        db.execute("DELETE FROM cart WHERE user_id = ?", (g.user["id"],))
        return ok(
            {
                "order_id": oid,
                "checkout_url": session["url"],
                "message": "تم إنشاء جلسة الدفع",
            }
        )

    # الدفع عند الاستلام
    db.execute("DELETE FROM cart WHERE user_id = ?", (g.user["id"],))
    return ok(
        {
            "order_id": oid,
            "status": "pending",
            "message": "تم استلام طلبك وسيتم الدفع عند التوصيل",
        }
    )


@app.route("/api/payments/stripe/webhook", methods=["POST"])
def stripe_webhook():
    secret = db.get_setting("stripe_webhook_secret", "")
    if not secret or stripe is None:
        return err("Webhook غير مفعّل", 400)
    payload = request.get_data()
    sig = request.headers.get("Stripe-Signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig, secret)
    except Exception as exc:
        return err(f"توقيع غير صالح: {exc}", 400)

    if event["type"] == "checkout.session.completed":
        session = event["data"]["object"]
        try:
            oid = int(session.get("metadata", {}).get("order_id", 0))
        except (ValueError, TypeError):
            oid = 0
        if oid:
            order = db.query("SELECT * FROM orders WHERE id = ?", (oid,), one=True)
            if order and order["status"] != "paid":
                db.execute("UPDATE orders SET status = 'paid' WHERE id = ?", (oid,))
                for item in db.query("SELECT * FROM order_items WHERE order_id = ?", (oid,)):
                    db.execute(
                        "UPDATE products SET stock = MAX(0, stock - ?) WHERE id = ?",
                        (item["qty"], item["product_id"]),
                    )
                db.execute("DELETE FROM cart WHERE user_id = ?", (order["user_id"],))
    return ok({"received": True})


@app.route("/api/orders")
@login_required
def my_orders():
    orders = db.query("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC", (g.user["id"],))
    out = []
    for o in orders:
        d = db.row_to_dict(o)
        d["items"] = [
            db.row_to_dict(i)
            for i in db.query("SELECT * FROM order_items WHERE order_id = ?", (o["id"],))
        ]
        out.append(d)
    return ok({"orders": out})


# ---------------------------------------------------------------- upload
@app.route("/api/upload", methods=["POST"])
@admin_required
def upload_image():
    f = request.files.get("file")
    if not f or not f.filename:
        return err("لا يوجد ملف")
    ext = f.filename.rsplit(".", 1)[-1].lower() if "." in f.filename else ""
    if ext not in ALLOWED_EXT:
        return err("الصورة يجب أن تكون png أو jpg أو webp أو gif")
    name = f"{secrets.token_hex(8)}.{ext}"
    f.save(os.path.join(db.UPLOAD_DIR, secure_filename(name)))
    return ok({"url": f"/static/uploads/{name}"})


# ---------------------------------------------------------------- admin API
@app.route("/api/admin/stats")
@admin_required
def admin_stats():
    def count(table):
        return db.query(f"SELECT COUNT(*) AS n FROM {table}", one=True)["n"]

    revenue = db.query(
        "SELECT COALESCE(SUM(total), 0) AS s FROM orders WHERE status = 'paid'", one=True
    )["s"]
    return ok(
        {
            "products": count("products"),
            "orders": count("orders"),
            "users": count("users"),
            "revenue": round(revenue, 2),
        }
    )


@app.route("/api/admin/products")
@admin_required
def admin_products():
    rows = db.query("SELECT * FROM products ORDER BY id DESC")
    return ok({"products": [serialize_product(r) for r in rows]})


def product_from_request(d, existing=None):
    fields = {
        "name": str(d.get("name", "")).strip(),
        "description": str(d.get("description", "")).strip(),
        "price": float(d.get("price", 0) or 0),
        "old_price": float(d.get("old_price", 0) or 0),
        "category_id": int(d.get("category_id") or 0) or None,
        "stock": int(d.get("stock", 0) or 0),
        "rating": float(d.get("rating", 4.8) or 4.8),
        "reviews_count": int(d.get("reviews_count", 0) or 0),
        "is_active": int(str(d.get("is_active", 1)).lower() in ("1", "true", "yes")),
    }
    if not fields["name"]:
        raise ValueError("اسم المنتج مطلوب")
    if existing:
        fields["image"] = str(d.get("image", existing["image"])) or existing["image"]
        fields["images"] = str(d.get("images", existing["images"])) or existing["images"]
    else:
        fields["image"] = str(d.get("image", ""))
        fields["images"] = str(d.get("images", "[]"))
    return fields


@app.route("/api/admin/products", methods=["POST"])
@admin_required
def admin_add_product():
    try:
        f = product_from_request(body())
    except (ValueError, TypeError) as exc:
        return err(str(exc))
    cols = ", ".join(f.keys())
    marks = ", ".join("?" for _ in f)
    pid = db.execute(f"INSERT INTO products({cols}) VALUES({marks})", tuple(f.values()))
    return ok({"product": serialize_product(db.query("SELECT * FROM products WHERE id=?", (pid,), one=True))}, status=201)


@app.route("/api/admin/products/<int:pid>", methods=["PUT"])
@admin_required
def admin_edit_product(pid):
    old = db.query("SELECT * FROM products WHERE id = ?", (pid,), one=True)
    if not old:
        return err("المنتج غير موجود", 404)
    try:
        f = product_from_request(body(), old)
    except (ValueError, TypeError) as exc:
        return err(str(exc))
    sets = ", ".join(f"{k} = ?" for k in f)
    db.execute(f"UPDATE products SET {sets} WHERE id = ?", tuple(f.values()) + (pid,))
    return ok({"product": serialize_product(db.query("SELECT * FROM products WHERE id=?", (pid,), one=True))})


@app.route("/api/admin/products/<int:pid>", methods=["DELETE"])
@admin_required
def admin_delete_product(pid):
    db.execute("DELETE FROM products WHERE id = ?", (pid,))
    return ok({"deleted": True})


@app.route("/api/admin/categories")
@admin_required
def admin_categories():
    rows = db.query("SELECT * FROM categories ORDER BY sort, id")
    return ok({"categories": [db.row_to_dict(r) for r in rows]})


@app.route("/api/admin/categories", methods=["POST"])
@admin_required
def admin_add_category():
    d = body()
    name = str(d.get("name", "")).strip()
    if not name:
        return err("اسم القسم مطلوب")
    cid = db.execute(
        "INSERT INTO categories(name, image, sort) VALUES(?, ?, ?)",
        (name, str(d.get("image", "")), int(d.get("sort", 0) or 0)),
    )
    return ok({"category": db.row_to_dict(db.query("SELECT * FROM categories WHERE id=?", (cid,), one=True))}, status=201)


@app.route("/api/admin/categories/<int:cid>", methods=["DELETE"])
@admin_required
def admin_delete_category(cid):
    db.execute("UPDATE products SET category_id = NULL WHERE category_id = ?", (cid,))
    db.execute("DELETE FROM categories WHERE id = ?", (cid,))
    return ok({"deleted": True})


@app.route("/api/admin/orders")
@admin_required
def admin_orders():
    orders = db.query("SELECT * FROM orders ORDER BY id DESC")
    out = []
    for o in orders:
        d = db.row_to_dict(o)
        d["customer"] = db.row_to_dict(
            db.query("SELECT name, email FROM users WHERE id = ?", (o["user_id"],), one=True)
        )
        d["items"] = [
            db.row_to_dict(i)
            for i in db.query("SELECT * FROM order_items WHERE order_id = ?", (o["id"],))
        ]
        out.append(d)
    return ok({"orders": out})


@app.route("/api/admin/orders/<int:oid>", methods=["PUT"])
@admin_required
def admin_update_order(oid):
    status = str(body().get("status", "pending"))
    if status not in ("pending", "paid", "shipped", "delivered", "cancelled"):
        return err("حالة غير صالحة")
    db.execute("UPDATE orders SET status = ? WHERE id = ?", (status, oid))
    return ok({"status": status})


@app.route("/api/admin/settings")
@admin_required
def admin_get_settings():
    return ok({"settings": db.all_settings()})


@app.route("/api/admin/settings", methods=["POST"])
@admin_required
def admin_save_settings():
    d = body()
    keys = [
        "store_name", "currency", "site_url", "stripe_secret_key",
        "stripe_public_key", "stripe_webhook_secret",
    ]
    for k in keys:
        if k in d and str(d[k]).strip() != "":
            db.set_setting(k, str(d[k]).strip())
    return ok({"settings": db.all_settings(), "message": "تم حفظ الإعدادات"})


@app.route("/api/admin/ui")
@admin_required
def admin_get_ui():
    return ok({"ui": db.get_ui()})


@app.route("/api/admin/ui", methods=["POST"])
@admin_required
def admin_save_ui():
    d = body()
    current = db.get_ui()
    text_keys = [
        "app_name", "hero_pill", "hero_title", "hero_subtitle", "hero_image", "announcement",
        "nav_home", "nav_cart", "nav_orders", "nav_profile", "custom_css",
    ]
    for k in text_keys:
        if k in d:
            current[k] = str(d[k])
    sections = d.get("sections")
    if isinstance(sections, dict):
        for k in current["sections"]:
            if k in sections:
                current["sections"][k] = str(sections[k]).lower() in ("1", "true", "yes", "on")
    if "category_ids" in d:
        raw = d["category_ids"]
        if isinstance(raw, str):
            raw = [x for x in raw.split(",") if x.strip()]
        current["category_ids"] = [int(x) for x in raw if str(x).strip().isdigit()]
    if "blocks" in d:
        raw = d["blocks"]
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except (ValueError, TypeError):
                raw = []
        blocks = []
        if isinstance(raw, list):
            for b in raw:
                if not isinstance(b, dict):
                    continue
                blocks.append({
                    "title": str(b.get("title", "")),
                    "type": str(b.get("type", "text")),
                    "body": str(b.get("body", "")),
                    "image": str(b.get("image", "")),
                    "url": str(b.get("url", "")),
                    "position": str(b.get("position", "before_products")),
                    "enabled": str(b.get("enabled", True)).lower() in ("1", "true", "yes", "on"),
                    "sort": int(b.get("sort", 0) or 0),
                })
        current["blocks"] = blocks
    db.set_setting("ui", json.dumps(current, ensure_ascii=False))
    return ok({"ui": db.get_ui(), "message": "تم حفظ إعدادات الواجهة"})


# ---------------------------------------------------------------- errors
@app.errorhandler(404)
def not_found(e):
    if request.path.startswith("/api/"):
        return err("الصفحة غير موجودة", 404)
    return e


@app.errorhandler(500)
def server_error(e):
    traceback.print_exc()
    if request.path.startswith("/api/"):
        return err("خطأ في السيرفر", 500)
    return e


if __name__ == "__main__":
    db.init_db()
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    print(f"✓ المتجر جاهز على http://localhost:{port}")
    print(f"✓ لوحة التحكم: http://localhost:{port}/admin")
    print("✓ بيانات المدير: admin@marka.local / admin123")
    app.run(host="0.0.0.0", port=port, debug=debug)
