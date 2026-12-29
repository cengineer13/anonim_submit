# Bot API: Telegram botdan anonim murojaat yuborish

Asosiy manzil: `https://anonim.ukiu.uz/api/bot`

## Avtorizatsiya

Har bir so‘rovda botning o‘z tokeni (@BotFather bergan) yuboriladi:

```
Authorization: Bearer <BOT_TOKEN>
```

Xuddi shu token admin panelda ulangan bo‘lishi kerak: **Sozlamalar → Murojaat qabul qiluvchi bot**.
So‘rovlarni faqat HTTPS orqali va faqat bot serveridan yuboring. Token yangilansa, uni panelda ham yangilang.

## Ulanishni tekshirish

`GET /status` murojaat yaratmaydi. Hammasi joyida bo‘lsa, `200` qaytadi:

```json
{ "success": true, "message": "Bot ulangan." }
```

## Murojaat yuborish

`POST /feedback`, `Content-Type: application/json`

| Maydon | Qiymat |
|---|---|
| `type` | `Taklif`, `Shikoyat` yoki `Boshqa` (bot tili qanday bo‘lishidan qat’i nazar, aynan shu yozuvda) |
| `message` | 5–3000 belgili matn |

```bash
curl -X POST https://anonim.ukiu.uz/api/bot/feedback \
  -H "Authorization: Bearer $BOT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"Taklif","message":"Kutubxona ish vaqtini uzaytirish kerak."}'
```

Muvaffaqiyatli javob, `201`:

```json
{ "success": true, "message": "Murojaatingiz anonim tarzda qabul qilindi!" }
```

## Xatolar

Xato javobida `success: false` va `message` bo‘ladi. Quyidagi holatlarda `code` ham qaytadi:

| HTTP | `code` | Sababi |
|---|---|---|
| 400 | `INVALID_TYPE` | `type` ruxsat etilgan qiymatlardan emas |
| 400 | `INVALID_MESSAGE` | Matn 5 belgidan qisqa yoki 3000 belgidan uzun |
| 401 | `INVALID_TOKEN` | Token noto‘g‘ri yoki panelda ulanmagan |
| 403 | `BOT_DISABLED` | Panelda bot orqali qabul qilish o‘chirilgan |
| 429 | `RATE_LIMITED` | Bir daqiqada 60 tadan ko‘p so‘rov |
| 500 | — | Server xatosi, keyinroq qayta urinib ko‘ring |

Foydalanuvchiga “qabul qilindi” xabarini faqat `201` kelgandan keyin ko‘rsating.

## Bot tomonida hisobga olinadigan jihatlar

- **Anonimlik:** Telegram ID, ism, username yoki telefonni `message` ga qo‘shmang va murojaat matni bilan birga logga yozmang.
- **Guruhga yubormang:** murojaatni faqat shu API'ga yuboring. Xodimlar guruhiga xabarni portalning o‘zi yuboradi, aks holda xabar ikki marta tushadi.
- **Matn uzunligi:** Telegram xabari 4096 belgigacha bo‘lishi mumkin, API esa 3000 belgigacha qabul qiladi.
- **Spam:** 60 talik cheklov butun bot uchun umumiy. Har bir foydalanuvchi uchun cheklovni botning o‘zida qo‘ying.

## Misol (Python, aiohttp)

```python
async def send_feedback(session, bot_token, feedback_type, text):
    async with session.post(
        "https://anonim.ukiu.uz/api/bot/feedback",
        headers={"Authorization": f"Bearer {bot_token}"},
        json={"type": feedback_type, "message": text},
    ) as response:
        return response.status == 201
```
