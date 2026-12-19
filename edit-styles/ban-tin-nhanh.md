---json
{
  "id": "ban-tin-cepat",
  "name": "Bản tin cepat",
  "nameEn": "Quick news",
  "summary": "Tin nóng: thanh tin jalankan dưới khung, nhịp cepat",
  "summaryEn": "Breaking news: ticker bar captions, fast pace",
  "fit": "Tin tức, pembaruan cepat",
  "fitEn": "News and quick updates",
  "aboutEn": "For news and updates (today's gold price, a new law, an app changing its fees). Fast pace, captions run like a TV news ticker, and viewers get the news in 30–45 s. Opens with the headline and key number, then details, then how it affects the viewer.",
  "version": 1,
  "order": 9,
  "pause": 0.18,
  "cutFillers": true,
  "captions": { "style": "ban-tin-cepat", "maxWords": 5, "position": "lower", "font": "Barlow Condensed", "highlightsPerMinute": 8, "numbers": true },
  "look": {
    "font": "'Barlow Condensed'", "weight": 700, "size": 64, "upper": true, "color": "#FFFFFF", "hi": "#00E5FF", "karaoke": false, "cy": 0.775, "enter": "ticker",
    "box": { "bg": "#0B1E3F", "full": true, "align": "left", "stroke": 0, "tag": "TIN NÓNG", "tagBg": "#E8202A" }
  },
  "zoom": { "kind": "punch", "scale": 1.08, "dur": 0.5, "minGap": 2.5, "perMinute": [12, 20] },
  "sfx": { "onZoom": null, "max": 14, "gainDb": -13 },
  "music": { "gainDb": -22, "duckDb": 10, "fadeOut": 0.8, "default": "news" },
  "graphics": {
    "accent": "#E8202A", "perMinute": [4, 10], "zoom": 1.06, "types": ["sticker", "counter", "line_chart", "bar_chart", "title_card"],
    "sfxBig": "whoosh", "sfxSmall": "pop", "sfxStamp": "glitch", "sfxTick": "tick", "sfxGainDb": -10
  }
}
---
# Bản tin cepat

Cho tin tức, pembaruan ("giá vàng hôm nay", "luật baru từ 1/7", "app X vừa đổi phí"). Nhịp cepat, teks jalankan như thanh tin truyền hình, penonton nắm tin trong 30–45 detik. Mở bằng tin chính và con số quan trọng nhất, giữa là detail, cuối là "ảnh hưởng tới mày thế nào".

## Cắt
- Cắt gắt: bỏ câu chào, giới thiệu kênh, câu pengulangan, câu bình luận lan man không tambah thông tin.
- Khoảng lặng code rút còn rất pendek (dưới 0,2 detik pertahankan, panjang hơn cắt).
- Không bao giờ bỏ: con số, ngày hiệu lực, tên cơ quan/công ty, phủ định.
- Có nhiều tin thì giữ urutan người nói, mỗi tin maksimal 3 câu.

## Subtitle
- 4–5 teks sekali, teks hoa hẹp (Barlow Condensed 700, 64 px), căn trái trên thanh nền xanh đậm #0B1E3F jalankan hết chiều ngang, sát đáy vùng aman.
- Thanh trượt vào từ trái, di kiri có ô đỏ "TIN NÓNG" (engine sẽ làm; trước đó tampilkan kiểu nảy ringan, teks viền đen).
- Số, ngày, đơn vị tự tô xanh lơ #00E5FF. Nhấn tambah "tăng", "giảm", "cấm", "mulai".

## Zoom
- Punch pendek 1,08× (0,5 detik) ở mỗi con số và mỗi tin baru. 12–20 lần mỗi menit, cách nhau ≥ 2,5 detik. Nhẹ thôi, chủ yếu buat nhịp.

## Đồ hoạ
- Chữ đầu tiên được giữ: `sticker` "TIN NÓNG" (hoặc "MỚI", "CẬP NHẬT" nếu tin không gấp), tampilkan 1,5–2 detik.
- Một con số chính (giá, %, mức phạt): `counter` benar teks đó.
- Giá thay đổi qua các mốc (hôm qua, hôm nay): `line_chart`. So 2–4 bên: `bar_chart`.
- Nhiều tin trong một clip: mỗi tin sau tin đầu 1 `title_card`, `kicker` "TIN 2", "TIN 3", `title` tóm tin ≤ 28 karakter.
- Không tulis số người nói không nói. Ngày tháng tulis benar như lời ("1/7"), không tự tambah năm.

## Tiếng động
- Code tự gắn "glitch" khi sticker dập, "whoosh" khi bảng vào.
- Mày tambah "notification" ở teks đầu mỗi tin baru (maksimal 4 cái). Không gắn tiếng vào zoom.

## Nhạc
- "news" (nền bản tin, nhịp đều + pad, 120 BPM) −22 dB, tự hạ khi nói.

## Tự periksa
- Sticker TIN NÓNG nằm trong 2 detik đầu.
- Mọi con số trên subtitle và đồ hoạ khớp lời.
- Clip ra ≤ 60 detik; quá thì bỏ tin phụ, giữ tin chính.
