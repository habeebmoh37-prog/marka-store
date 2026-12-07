"""تطبيق ماركة للأندرويد / سطح المكتب — مبني بـ Kivy"""
import os
import webbrowser

from kivy.app import App
from kivy.clock import Clock
from kivy.core.text import LabelBase
from kivy.lang import Builder
from kivy.metrics import dp
from kivy.properties import DictProperty, ListProperty, NumericProperty, ObjectProperty, StringProperty
from kivy.storage.jsonstore import JsonStore
from kivy.uix.behaviors import ButtonBehavior
from kivy.uix.boxlayout import BoxLayout
from kivy.uix.button import Button
from kivy.uix.popup import Popup
from kivy.uix.screenmanager import ScreenManager
from kivy.utils import platform

import api
from config import APP_NAME

HERE = os.path.dirname(os.path.abspath(__file__))


# ----------------------------------------------------------------- widgets
class CategoryChip(Button):
    category = DictProperty({})

    def on_press(self):
        if self.category:
            App.get_running_app().load_products(self.category.get("id"))


class ProductCard(ButtonBehavior, BoxLayout):
    product = DictProperty({})

    def on_press(self):
        App.get_running_app().open_product(self.product)


class CartItemRow(BoxLayout):
    item = DictProperty({})


class OrderRow(BoxLayout):
    order = DictProperty({})


# ----------------------------------------------------------------- app
class MarketApp(App):
    title = APP_NAME
    token = StringProperty("")
    user = ObjectProperty(None, allownone=True)
    settings = DictProperty({})
    cart_count = NumericProperty(0)
    cart = ObjectProperty(None, allownone=True)
    font_name = StringProperty("Roboto")
    current_product = DictProperty({})
    # تُحدَّث من لوحة التحكم بدون إعادة بناء التطبيق
    nav_home = StringProperty("الرئيسية")
    nav_cart = StringProperty("السلة")
    nav_orders = StringProperty("طلباتي")
    nav_profile = StringProperty("حسابي")
    blocks = ListProperty([])

    def build(self):
        self._register_font()
        self._store = JsonStore(os.path.join(self.user_data_dir, "session.json"))
        return Builder.load_file(os.path.join(HERE, "store.kv"))

    def _register_font(self):
        candidates = [
            os.path.join(HERE, "NotoNaskhArabic-Regular.ttf"),
            os.path.join(HERE, "Amiri-Regular.ttf"),
            "C:/Windows/Fonts/arial.ttf",
            "/system/fonts/NotoSansArabic-Regular.ttf",
            "/system/fonts/NotoNaskhArabic-Regular.ttf",
        ]
        for path in candidates:
            if path and os.path.exists(path):
                try:
                    LabelBase.register(name="Arabic", fn_regular=path)
                    self.font_name = "Arabic"
                    return
                except Exception:
                    continue

    def on_start(self):
        api.request("GET", "/settings/public", callback=self._on_settings)
        api.request("GET", "/categories", callback=self._on_categories)

        if self._store.exists("auth"):
            self.token = self._store.get("auth").get("token", "")
        if self.token:
            api.request("GET", "/auth/me", token=self.token, callback=self._on_me)
            self.load_products()
            self.load_cart()
            self.navigate("home")
        else:
            self.navigate("login")

    # ------------------------------------------------------------ helpers
    def navigate(self, name):
        if self.root and name in self.root.screen_names:
            self.root.current = name

    def money(self, value):
        try:
            value = float(value)
        except (TypeError, ValueError):
            value = 0.0
        label = self.settings.get("currency_label", "ر.س")
        return "{:,.0f} {}".format(value, label)

    def toast(self, text):
        content = BoxLayout(orientation="vertical", padding=dp(16))
        from kivy.uix.label import Label as KLabel
        lbl = KLabel(text=str(text), font_name=self.font_name, halign="center")
        lbl.bind(size=lambda w, _: setattr(w, "text_size", w.size))
        content.add_widget(lbl)
        popup = Popup(title="", content=content, size_hint=(0.82, 0.25), auto_dismiss=True)
        popup.open()
        Clock.schedule_once(lambda dt: popup.dismiss(), 2.6)

    def _fail(self, result):
        self.toast(result.get("error", "تعذر الاتصال بالسيرفر"))
        return True

    # ------------------------------------------------------------ callbacks
    def _on_settings(self, res):
        if "error" not in res:
            self.settings = res
            ui = res.get("ui") or {}
            name = ui.get("app_name") or res.get("store_name") or APP_NAME
            self.title = name
            self.nav_home = ui.get("nav_home") or "الرئيسية"
            self.nav_cart = ui.get("nav_cart") or "السلة"
            self.nav_orders = ui.get("nav_orders") or "طلباتي"
            self.nav_profile = ui.get("nav_profile") or "حسابي"
            self.blocks = [b for b in (ui.get("blocks") or []) if b.get("enabled", True)]
            self.load_extras()
            sections = ui.get("sections") or {}
            nav = self.root.get_screen("home").ids.bottom_nav
            for key, btn_id in (
                ("search", "nav_search"), ("categories", "nav_categories"),
                ("cart", "nav_cart"), ("orders", "nav_orders"),
                ("profile", "nav_profile"),
            ):
                if key in sections and btn_id in nav.ids:
                    nav.ids[btn_id].height = dp(0) if not sections[key] else dp(58)
                    nav.ids[btn_id].disabled = not sections[key]
        else:
            self.toast("تعذر تحميل إعدادات المتجر")

    def _on_me(self, res):
        if "error" in res:
            self.token = ""
            if self._store.exists("auth"):
                self._store.delete("auth")
            self.navigate("login")
        else:
            self.user = res.get("user")

    def _on_categories(self, res):
        if self._fail(res):
            return
        box = self.root.get_screen("home").ids.categories_box
        box.clear_widgets()
        all_chip = CategoryChip(text="الكل", size_hint_x=None, width=dp(100))
        all_chip.category = {"id": None}
        all_chip.bind(on_press=lambda *_: self.load_products(None))
        box.add_widget(all_chip)
        allowed = (self.settings.get("ui") or {}).get("category_ids") or []
        for c in res.get("categories", []):
            if allowed and c.get("id") not in allowed:
                continue
            chip = CategoryChip(text=c.get("name", ""), size_hint_x=None, width=dp(120))
            chip.category = c
            box.add_widget(chip)

    def _on_products(self, res):
        if self._fail(res):
            return
        grid = self.root.get_screen("home").ids.products_grid
        grid.clear_widgets()
        for p in res.get("products", []):
            grid.add_widget(ProductCard(product=p))
        if not res.get("products"):
            from kivy.uix.label import Label as KLabel
            grid.add_widget(KLabel(text="لا توجد منتجات", font_name=self.font_name))

    def _on_cart(self, res):
        if "error" in res:
            if res.get("_status") == 401:
                self.navigate("login")
            return
        self.cart = res
        self.cart_count = res.get("count", 0)
        box = self.root.get_screen("cart").ids.cart_box
        box.clear_widgets()
        for item in res.get("items", []):
            box.add_widget(CartItemRow(item=item))
        self.root.get_screen("cart").ids.cart_total.text = self.money(res.get("total", 0))
        if not res.get("items"):
            from kivy.uix.label import Label as KLabel
            box.add_widget(KLabel(text="سلتك فارغة", font_name=self.font_name))

    def _on_orders(self, res):
        if self._fail(res):
            return
        box = self.root.get_screen("orders").ids.orders_box
        box.clear_widgets()
        for o in res.get("orders", []):
            box.add_widget(OrderRow(order=o))
        if not res.get("orders"):
            from kivy.uix.label import Label as KLabel
            box.add_widget(KLabel(text="لا توجد طلبات بعد", font_name=self.font_name))

    # ------------------------------------------------------------ actions
    def load_products(self, category=None, search=""):
        path = "/products"
        params = []
        if category:
            params.append("category={}".format(category))
        if search:
            from urllib.parse import quote
            params.append("search={}".format(quote(search)))
        if params:
            path += "?" + "&".join(params)
        api.request("GET", path, callback=self._on_products)

    def do_search(self, text):
        self.load_products(search=text.strip())
        self.navigate("home")

    def open_product(self, product):
        self.current_product = product
        s = self.root.get_screen("product")
        s.ids.p_image.source = product.get("image", "") or ""
        s.ids.p_name.text = product.get("name", "")
        s.ids.p_price.text = self.money(product.get("price", 0))
        old = product.get("old_price", 0)
        s.ids.p_old.text = "السعر قبل: " + self.money(old) if old > product.get("price", 0) else ""
        s.ids.p_desc.text = product.get("description", "")
        s.ids.p_stock.text = "المتوفر: {}".format(product.get("stock", 0))
        s.ids.p_qty.text = "1"
        self.navigate("product")

    def qty_value(self):
        try:
            return max(1, int(self.root.get_screen("product").ids.p_qty.text))
        except ValueError:
            return 1

    def change_qty_field(self, delta):
        stock = int(self.current_product.get("stock") or 1)
        value = min(stock, max(1, self.qty_value() + delta))
        self.root.get_screen("product").ids.p_qty.text = str(value)

    def add_to_cart(self, pid, qty=1, callback=None):
        if not self.token:
            self.toast("سجّل الدخول أولاً")
            self.navigate("login")
            return
        def done(res):
            if "error" not in res:
                self.cart = res
                self.cart_count = res.get("count", 0)
                self.toast("أُضيف المنتج إلى السلة")
            else:
                self.toast(res.get("error", "فشل الإضافة"))
            if callback:
                callback(res)
        api.request("POST", "/cart", data={"product_id": pid, "qty": qty},
                    token=self.token, callback=done)

    def add_current_to_cart(self):
        if not self.current_product:
            return
        self.add_to_cart(self.current_product.get("id"), self.qty_value())

    def load_cart(self):
        if not self.token:
            return
        api.request("GET", "/cart", token=self.token, callback=self._on_cart)

    def change_cart_qty(self, cid, delta):
        for item in (self.cart or {}).get("items", []):
            if item.get("id") == cid:
                qty = max(0, min(int(item.get("stock") or 1), int(item.get("qty", 1)) + delta))
                api.request("PUT", "/cart/{}".format(cid), data={"qty": qty},
                            token=self.token, callback=self._on_cart)
                return

    def remove_cart_item(self, cid):
        api.request("DELETE", "/cart/{}".format(cid), token=self.token, callback=self._on_cart)

    def do_login(self, email, password):
        if not email.strip() or not password:
            self.toast("أدخل البريد وكلمة المرور")
            return
        def done(res):
            if "error" in res:
                self.toast(res["error"])
                return
            self.token = res["token"]
            self.user = res["user"]
            self._store.put("auth", token=self.token)
            self.toast("أهلاً بك يا {}".format(self.user.get("name", "")))
            self.navigate("home")
            self.load_products()
            self.load_cart()
        api.request("POST", "/auth/login",
                    data={"email": email.strip(), "password": password}, callback=done)

    def do_register(self, name, email, password, phone):
        if not name.strip() or not email.strip() or len(password) < 6:
            self.toast("الاسم والبريد مطلوبان وكلمة المرور 6 أحرف على الأقل")
            return
        def done(res):
            if "error" in res:
                self.toast(res["error"])
                return
            self.token = res["token"]
            self.user = res["user"]
            self._store.put("auth", token=self.token)
            self.toast("تم إنشاء حسابك بنجاح")
            self.navigate("home")
            self.load_products()
            self.load_cart()
        api.request("POST", "/auth/register",
                    data={"name": name.strip(), "email": email.strip(),
                          "password": password, "phone": phone.strip()}, callback=done)

    def go_checkout(self):
        if not self.token:
            self.navigate("login")
            return
        if not (self.cart or {}).get("items"):
            self.toast("سلتك فارغة")
            return
        s = self.root.get_screen("checkout")
        s.ids.co_phone.text = (self.user or {}).get("phone", "") or ""
        s.ids.co_total.text = self.money((self.cart or {}).get("total", 0))
        self.navigate("checkout")

    def place_order(self, address, phone, method):
        if not address.strip() or not phone.strip():
            self.toast("العنوان والهاتف مطلوبان")
            return
        def done(res):
            if "error" in res:
                self.toast(res["error"])
                return
            url = res.get("checkout_url")
            if url:
                try:
                    self.open_url(url)
                    self.toast("سيتم فتح صفحة الدفع في المتصفح")
                except Exception:
                    self.toast(url)
            else:
                self.toast("تم تأكيد طلبك بنجاح")
                self.load_cart()
                self.load_orders()
                self.navigate("orders")
        api.request("POST", "/checkout", token=self.token,
                    data={"payment_method": method, "address": address.strip(),
                          "phone": phone.strip()}, callback=done)

    def load_orders(self):
        if not self.token:
            self.navigate("login")
            return
        api.request("GET", "/orders", token=self.token, callback=self._on_orders)

    def logout(self):
        if self._store.exists("auth"):
            self._store.delete("auth")
        self.token = ""
        self.user = None
        self.cart_count = 0
        self.cart = None
        self.navigate("login")
        self.toast("تم تسجيل الخروج")

    def load_extras(self):
        """يعرض الإضافات الحرة القادمة من لوحة التحكم داخل التطبيق"""
        if not self.root or "extras" not in self.root.screen_names:
            return
        box = self.root.get_screen("extras").ids.extras_box
        from kivy.uix.label import Label as KLabel
        from kivy.uix.button import Button as KButton
        from kivy.uix.image import AsyncImage
        box.clear_widgets()
        for b in sorted(self.blocks or [], key=lambda x: x.get("sort", 0)):
            title = str(b.get("title", ""))
            if title:
                lbl = KLabel(text=title, font_name=self.font_name, size_hint_y=None,
                             height=dp(38), bold=True)
                lbl.bind(size=lambda w, _: setattr(w, "text_size", w.size))
                box.add_widget(lbl)
            if b.get("type") == "image" and b.get("image"):
                img = AsyncImage(source=str(b["image"]), size_hint_y=None, height=dp(200))
                box.add_widget(img)
            elif b.get("body"):
                lbl = KLabel(text=str(b["body"]), font_name=self.font_name,
                             size_hint_y=None, height=dp(80))
                lbl.bind(size=lambda w, _: setattr(w, "text_size", w.size))
                box.add_widget(lbl)
            if b.get("type") == "link" and b.get("url"):
                btn = KButton(text=title or "فتح الرابط", font_name=self.font_name,
                              size_hint_y=None, height=dp(46),
                              background_color=(1, 0.42, 0, 1))
                btn.bind(on_press=lambda inst, url=b["url"]: self.open_url(url))
                box.add_widget(btn)
        if not self.blocks:
            lbl = KLabel(text="لا توجد إضافات حالياً — أضفها من لوحة التحكم",
                         font_name=self.font_name)
            box.add_widget(lbl)

    def open_url(self, url):
        """يفتح رابطاً في متصفح الهاتف أو سطح المكتب"""
        if platform == "android":
            try:
                from jnius import autoclass
                Intent = autoclass("android.content.Intent")
                Uri = autoclass("android.net.Uri")
                PythonActivity = autoclass("org.kivy.android.PythonActivity")
                intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                PythonActivity.mActivity.startActivity(intent)
                return
            except Exception:
                pass
        webbrowser.open_new(url)

    def open_web_store(self):
        self.open_url(os.environ.get("MARKA_WEB_URL", "http://localhost:5000"))


if __name__ == "__main__":
    MarketApp().run()
