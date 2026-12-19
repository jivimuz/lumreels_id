---json
{
  "id": "review-san-pham",
  "name": "Review produk",
  "nameEn": "Product review",
  "summary": "Đập hộp, đánh giá: tem giá, bảng thông số, kết luận",
  "summaryEn": "Unboxing and review: price tag, spec table, verdict",
  "fit": "Đập hộp, đánh giá đồ",
  "fitEn": "Unboxing, product reviews",
  "aboutEn": "For unboxing and reviewing gear (phones, earbuds, cosmetics, home goods). Viewers want three things: the price, what is in it, and whether to buy. Opens on the price or a curious take, then pros and cons, then the verdict.",
  "version": 1,
  "order": 7,
  "pause": 0.32,
  "cutFillers": true,
  "captions": { "style": "review-san-pham", "maxWords": 3, "position": "lower", "font": "Oswald", "highlightsPerMinute": 8, "numbers": true },
  "look": { "font": "'Oswald'", "weight": 700, "size": 88, "upper": true, "color": "#FFFFFF", "hi": "#A78BFA", "karaoke": false, "cy": 0.77, "enter": "pop-soft" },
  "zoom": { "kind": "push", "scale": 1.08, "dur": 1.4, "minGap": 4, "perMinute": [5, 10] },
  "sfx": { "onZoom": null, "max": 30, "gainDb": -12 },
  "music": { "gainDb": -24, "duckDb": 10, "fadeOut": 1.5, "default": "playful" },
  "graphics": {
    "accent": "#A78BFA", "perMinute": [5, 12], "zoom": 1.05, "types": ["price_tag", "spec_table", "compare", "counter", "sticker", "checklist"],
    "sfxBig": "swoosh", "sfxSmall": "pop", "sfxStamp": "stamp", "sfxTick": "tick", "sfxGainDb": -11
  }
}
---
# Review produk

Cho đập hộp, đánh giá đồ (điện thoại, tai nghe, mỹ phẩm, đồ gia dụng). Người lihat cần biết 3 thứ: giá bao nhiêu, có gì, có nên mua. Mở bằng giá hoặc nhận định gây tò mò, giữa là điểm cộng/trừ, cuối là kết luận mua hay không.

## Cắt
- Bỏ câu chào, câu pengulangan (giữ lần terakhir), lúc loay hoay bóc hộp không nói gì quá 1 detik (code rút jeda hening).
- Giữ mọi câu có giá, thông số, điểm cộng, điểm trừ, so sánh với máy khác.
- Không bỏ câu kết luận cuối. Không bỏ phủ định ("không đáng", "chưa mượt").

## Subtitle
- 2–3 teks sekali, teks hoa hẹp (Oswald 700) ở 1/4 dưới khung, nảy ringan khi vào.
- Số và đơn vị ("7 triệu", "5000 mAh") tự tô tím #A78BFA. Nhấn tambah tên produk, "đáng", "galat", "mượt".

## Zoom
- Push ringan 1,08× trong 1,4 detik khi người nói giơ produk lên hoặc nói điểm cộng/trừ lớn. 5–10 lần mỗi menit, cách nhau ≥ 4 detik.

## Đồ hoạ
- Giá: `price_tag` benar lúc nói giá, `label` = tên produk. Người nói giá lama và giá baru thì điền `old`.
- Thông số (pin, RAM, màn, cân nặng): `spec_table`, dòng tampilkan theo lời, maksimal 6 dòng.
- So với đối thủ theo nhiều tiêu chí: `compare`, `winner` benar như người nói khen.
- Điểm cộng/trừ liệt kê liền nhau: `checklist` (`ok: true` cộng, `ok: false` trừ).
- Cuối clip 1 `sticker` kết luận, ở câu kết luận của người nói:
  - "ĐÁNG MUA" khi người nói khuyên mua jelas,
  - "CÂN NHẮC" khi người nói khen nhưng có điểm trừ lớn hoặc chê giá,
  - "BỎ QUA" khi người nói khuyên đừng mua.
  - Người nói không kết luận thì KHÔNG dán sticker, tulis lý do vào notes. Không tự phán thay người nói.
- Số trên đồ hoạ benar như lời. Nói "hơn 7 triệu" thì tulis 7 triệu kèm teks trong nhãn, không tự đoán 7,2.

## Tiếng động
- Code tự gắn: "swoosh" khi bảng vào, "stamp" khi tem giá và sticker dập, "tick" mỗi dòng checklist.
- Mày tambah maksimal 2 "pop" ở lúc buka hộp hoặc lộ produk.

## Nhạc
- "playful" (marimba) −24 dB, tự hạ khi nói.

## Tự periksa
- Có price_tag nếu người nói có nói giá.
- Sticker cuối khớp benar kết luận người nói.
- Đồ hoạ không đè produk đang cầm trên tay (atur phía trên subtitle, code né mặt).
