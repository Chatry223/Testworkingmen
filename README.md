# VolveEdge

VolveEdge یک Worker برای ارائهٔ اتصال **VLESS روی WebSocket/TLS** با مدیریت کاربران از طریق Cloudflare D1 و تولید تنظیمات sing-box است. مسیر اصلی Cloudflare مستقل است؛ Relay اختیاری VPS فقط وقتی با متغیرهای خودش فعال شود وارد تنظیمات می‌شود.

## پیش‌نیازها

- Node.js نسخهٔ 22.12 یا بالاتر (برای نسخهٔ فعلی Wrangler)
- npm
- حساب Cloudflare با دسترسی Workers و D1

## بخش‌های پروژه

- `src/index.js`: مسیریابی Worker، اشتراک‌ها، WebSocket و فضای مدیریتی خصوصی
- `src/proxy.js` و `src/protocol/vless.js`: پردازش اتصال VLESS و TCP proxy
- `src/admin.js`: API مدیریت کاربران
- `src/security.js`: احراز هویت، محدودسازی CORS و پاسخ‌های خصوصی
- `src/singbox.js`: ساخت فایل تنظیمات sing-box
- `migrations/`: ساخت جداول D1
- `public/`: صفحهٔ عمومی و رابط فضای مدیریتی
- `tests/`: تست‌های منطق، امنیت و مسیرهای Worker

## فضای مدیریتی کم‌نمایان

صفحهٔ مدیریت دیگر از صفحهٔ عمومی لینک ندارد و مسیر قدیمی `/admin.html` نیز عمداً پاسخ 404 می‌دهد. مسیر جدید فقط از Secret زیر ساخته می‌شود:

- `ADMIN_ROUTE_KEY`: دقیقاً ۶۴ نویسهٔ hexadecimal؛ مسیر خصوصی را تشکیل می‌دهد.
- `ADMIN_TOKEN`: یک Secret مستقل با حداقل ۳۲ نویسه؛ برای دسترسی به API لازم است.

مسیر نهایی به این شکل است:

```text
https://YOUR-WORKER-DOMAIN/workspace/ADMIN_ROUTE_KEY/
```

این دو Secret را یکی نکنید. دانستن مسیر، بدون `ADMIN_TOKEN` اجازهٔ خواندن یا تغییر کاربران را نمی‌دهد. مقدار کلید مسیر در `wrangler.toml` یا کد قرار نمی‌گیرد و نباید در Git ثبت شود.

### تولید کلیدها

این دستور را دو مرتبه اجرا کنید؛ بار اول خروجی برای `ADMIN_ROUTE_KEY` و بار دوم خروجی مستقل برای `ADMIN_TOKEN` است:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

خروجی اول را خصوصی نگه دارید؛ برای ساخت URL مدیریتی به آن نیاز دارید.

### تنظیم Secretها در Cloudflare

ابتدا Wrangler را به حساب Cloudflare متصل کنید:

```powershell
npx wrangler login
```

سپس هر Secret را جداگانه ثبت کنید:

```powershell
npx wrangler secret put ADMIN_ROUTE_KEY
npx wrangler secret put ADMIN_TOKEN
```

هنگام درخواست Wrangler، مقدار تصادفی مربوط به همان Secret را وارد کنید. دستور `secret put` یک نسخهٔ Worker ایجاد و منتشر می‌کند. همین دو مقدار را می‌توان از Dashboard در بخش Worker → Settings → Variables and Secrets با نوع **Secret** ثبت کرد.

برای توسعهٔ محلی، فایل `.dev.vars.example` را به `.dev.vars` کپی کنید و هر دو مقدار واقعی را در آن قرار دهید. فایل واقعی نباید وارد Git شود.

### راه‌اندازی D1 و انتشار

اگر پایگاه داده هنوز ساخته نشده است:

```powershell
npx wrangler d1 create volveedge
```

شناسهٔ `database_id` را از خروجی بگیرید و در بخش موجود `[[d1_databases]]` فایل `wrangler.toml` قرار دهید. مقدار `binding = "DB"` و `database_name = "volveedge"` را حفظ کنید.

بعد از پیکربندی شناسه و دو Secret، از ریشهٔ پروژه اجرا کنید:

```powershell
npm install
npm run deploy
```

اسکریپت انتشار ابتدا migrationهای D1 را روی پایگاه دادهٔ Remote اعمال می‌کند و بعد Worker را منتشر می‌کند؛ بنابراین جدول‌ها پیش از فعال‌شدن نسخهٔ جدید آماده‌اند. برای اجرای migration به‌تنهایی:

```powershell
npm run db:migrate
```

### ورود و امکانات

پس از انتشار، مسیر را با مقدار خصوصی `ADMIN_ROUTE_KEY` بسازید و باز کنید. در صفحهٔ فضای سرویس، «تنظیمات پیشرفته» را باز کنید و `ADMIN_TOKEN` را وارد کنید. توکن فقط در `sessionStorage` همان نشست مرورگر نگهداری می‌شود و دکمهٔ «پایان دسترسی» آن را پاک می‌کند.

امکانات فعلی: ساخت کاربر، مشاهدهٔ کاربران، فعال/غیرفعال‌کردن و حذف کاربر، و کپی لینک اشتراک.

مسیرهای قبلی `/admin.html`، `/admin.js` و `/api/admin/*` مسدود هستند. رابط و API جدید زیر مسیر خصوصی Worker سرو می‌شوند. برای این مسیرها پاسخ‌های `no-store`، `noindex`، `no-referrer`، CSP و محدودیت frame اعمال می‌شود.

## نکات امنیتی مهم

1. پنهان‌بودن URL تنها یک لایهٔ تکمیلی است؛ مرز امنیتی اصلی همان `ADMIN_TOKEN` و بررسی آن در سمت Worker است.
2. کلید مسیر و توکن مدیر را در پیام‌رسان، اسکرین‌شات عمومی، فایل تنظیمات منتشرشده یا Git قرار ندهید.
3. اگر مسیر افشا شد، یک `ADMIN_ROUTE_KEY` تازه بسازید و Secret را جایگزین کنید؛ مسیر قبلی پس از انتشار کلید جدید دیگر معتبر نیست.
4. مخزن GitHub عمومی است؛ بنابراین کد HTML/JS در خود مخزن قابل مشاهده است. این قابلیت فقط مسیر استقرارشده و دسترسی مدیریتی را کم‌نمایان می‌کند، نه محتوای مخزن را.
5. این پروژه هنوز جایگزین Cloudflare Access، سیاست‌های شبکه یا محدودیت‌های دسترسی حساب Cloudflare نیست. برای محافظت بیشتر می‌توانید یک لایهٔ Access یا قانون محدودسازی ترافیک در Cloudflare اضافه کنید.
6. پیش از استفادهٔ عملی، ورود واقعی، CRUD کاربران، migration D1 و اتصال sing-box را روی Worker منتشرشده آزمایش کنید. موفقیت تست‌های CI به‌تنهایی اثبات‌کنندهٔ کارکرد تونل در شبکهٔ واقعی نیست.

## تست

```powershell
npm install
npm test
```

GitHub Actions نیز تست‌ها و بررسی نحوی فایل‌های Worker، پنل و Relay را روی هر Push و Pull Request اجرا می‌کند.

## وضعیت و محدودیت‌های پروتکل

- مسیر Cloudflare: VLESS + WebSocket + TLS
- پایگاه دادهٔ کاربران: Cloudflare D1
- خروجی کلاینت: sing-box
- مسیر اصلی، Cloudflare-only است؛ VPS Relay اختیاری است.
- پروکسی فعلی TCP محور است؛ UDP/QUIC، WireGuard و REALITY در محدودهٔ این پیاده‌سازی نیستند.
- `/health` فقط وضعیت پایهٔ Worker و وجود Binding را گزارش می‌کند؛ اثبات‌کنندهٔ اتصال موفق کلاینت یا سلامت مسیر TCP نیست.
