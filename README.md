# VolveEdge — development build

این مخزن شامل یک نمونهٔ آزمایشی VLESS/WebSocket، رابط مدیریت و تولید تنظیمات sing-box است. **این نسخه برای انتشار سرویس VPN/Proxy روی Cloudflare Workers آماده یا مجاز اعلام نمی‌شود.**

## هشدار مهم دربارهٔ Cloudflare

قرارداد رسمی Cloudflare Self-Serve Subscription Agreement در بند **2.2.1(j)** استفاده از Services برای ارائهٔ «virtual private network or other similar proxy services» را منع می‌کند، مگر اینکه Cloudflare به‌صورت کتبی استثنا یا مجوز داده باشد:

- [Cloudflare Self-Serve Subscription Agreement](https://www.cloudflare.com/terms/)
- [Cloudflare Developer Platform Service-Specific Terms](https://www.cloudflare.com/service-specific-terms-developer-platform/)

بنابراین مسیر VLESS در این پروژه را روی Workers منتشر نکنید و برای آن از Deploy Button، Workers Builds یا `wrangler deploy` استفاده نکنید، مگر اینکه مجوز کتبی Cloudflare را داشته باشید. مخفی‌کردن URL، تغییر ظاهر ترافیک یا عبور موفق از CI این محدودیت را تغییر نمی‌دهد.

به همین دلیل، اسکریپت انتشار Remote از `package.json` حذف شده است. این کار عمدی است تا اشتباهاً تصور نشود پروژه آمادهٔ Deploy خودکار روی Cloudflare است.

## وضعیت فعلی

- نمونهٔ پروتکل: VLESS روی WebSocket/TLS، TCP محور
- رابط نمونهٔ مدیریت کاربران و مسیر خصوصی آن
- تولید نمونهٔ پیکربندی sing-box
- فیلتر مقصدهای شبکهٔ خصوصی و پورت‌های حساس
- تست‌های واحد برای منطق VLESS، فیلتر مقصد، امنیت پنل و مسیریابی
- CI برای تست، بررسی syntax و گزارش آسیب‌پذیری وابستگی‌ها
- وابستگی `ws` به نسخهٔ وصله‌شدهٔ `8.23.1` یا بالاتر محدود شده است

**وضعیت عملیاتی:** تست GitHub موفق است، اما این به معنی Deploy شدن Worker، مهاجرت D1، یا اتصال موفق کلاینت به یک سرور واقعی نیست. اتصال end-to-end در یک محیط مجاز هنوز باید جداگانه تست شود.

## ساختار

- `src/index.js`: مسیریابی نمونهٔ Worker
- `src/workspace.js`: مسیریابی پنل خصوصی
- `src/admin.js`: API نمونهٔ مدیریت کاربران
- `src/security.js`: احراز هویت و headerهای امنیتی
- `src/proxy.js` و `src/protocol/vless.js`: کد نمونهٔ مسیر VLESS/TCP
- `src/singbox.js`: تولید نمونهٔ تنظیمات sing-box
- `migrations/`: ساختار جداول آزمایشی D1
- `public/`: رابط وب
- `tests/`: تست‌های خودکار

## اجرای تست‌ها

نیازمند Node.js نسخهٔ 22.12 یا بالاتر:

```powershell
npm install
npm test
```

برای اجرای محلی Worker فقط در محیط توسعه:

```powershell
npx wrangler dev
```

اجرای محلی نیز مجوز استفادهٔ Cloudflare برای ارائهٔ VPN/Proxy ایجاد نمی‌کند؛ از آن صرفاً برای توسعهٔ نرم‌افزار و بررسی اجزای غیرپراکسی استفاده کنید.

## پنل مدیریتی نمونه

پنل به لینک عمومی اضافه نشده است. مسیر آن با Secret مستقل `ADMIN_ROUTE_KEY` ساخته می‌شود و API علاوه بر مسیر، `ADMIN_TOKEN` جداگانه می‌خواهد. کلید مسیر ۶۴ کاراکتر hex و توکن مدیر حداقل ۳۲ کاراکتر است.

این قابلیت فقط برای نمونه و محیطی است که ارائهٔ آن مجاز باشد؛ قرارگرفتن پنل روی Cloudflare، به‌تنهایی مجوز مدیریت یا ارائهٔ سرویس VPN/Proxy از طریق Cloudflare محسوب نمی‌شود. کلیدها را در Git ذخیره نکنید.

## مسیر پیشنهادی برای استفادهٔ واقعی

برای دسترسی از راه دور به دستگاه‌ها و شبکه‌ای که مالک یا مدیر آن هستید، از راهکارهای رسمی دسترسی خصوصی مانند [Cloudflare Zero Trust / Cloudflare One](https://developers.cloudflare.com/cloudflare-one/) و [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) استفاده کنید. این راهکارها برای دسترسی مجاز به منابع خصوصی طراحی شده‌اند؛ جایگزین عمومی برای پراکسی اینترنتی یا ابزار مخفی‌سازی ترافیک نیستند.

برای یک VPN شخصی خارج از Cloudflare، از یک VPS و ارائه‌دهنده‌ای استفاده کنید که صریحاً میزبانی VPN را مجاز می‌داند؛ یک پیاده‌سازی استاندارد و مستند مثل WireGuard را با firewall، کلیدهای اختصاصی، به‌روزرسانی و محدودیت دسترسی راه‌اندازی کنید. این مخزن در حال حاضر نصب خودکار چنین سروری را انجام نمی‌دهد.

## محدودیت‌ها

- این نمونه UDP/QUIC، WireGuard یا REALITY پیاده‌سازی نمی‌کند.
- فیلترهای امنیتی کد، جایگزین فایروال سیستم‌عامل یا سیاست‌های ارائه‌دهنده نیستند.
- `/health` تنها سلامت سطحی برنامه و binding را نشان می‌دهد، نه اتصال end-to-end.
- هیچ‌یک از تست‌های فعلی رفتار شبکهٔ واقعی، کیفیت مسیر یا سازگاری همهٔ کلاینت‌ها را اثبات نمی‌کنند.
