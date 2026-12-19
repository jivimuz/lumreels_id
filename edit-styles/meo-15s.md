---json
{
  "id": "meo-15s",
  "name": "Mẹo cepat 15 detik",
  "nameEn": "15-second tip",
  "summary": "Một mẹo duy nhất, ≤ 20 detik, teks móc to đầu clip",
  "summaryEn": "One tip only, ≤ 20 s, big hook text up front",
  "fit": "Một mẹo cepat duy nhất",
  "fitEn": "One quick tip",
  "aboutEn": "For ONE tip only. Output is 12–20 s, no longer. Hook states the tip's benefit (≤ 2 s), body shows how, and the ending shows the result. No intro, no follow call.",
  "version": 1,
  "order": 13,
  "pause": 0.15,
  "cutFillers": true,
  "target": 15,
  "maxSec": 20,
  "hook": { "pullToFront": true, "maxSec": 2, "repeatInPlace": false, "text": { "maxChars": 24, "until": 2.0, "font": "'Bangers'", "size": 150, "cy": 0.22, "color": "#FFFFFF", "hi": "#00FF87" } },
  "captions": { "style": "meo-15s", "maxWords": 2, "position": "middle", "font": "Bangers", "highlightsPerMinute": 15 },
  "look": { "font": "'Bangers'", "weight": 400, "size": 128, "upper": true, "color": "#FFFFFF", "hi": "#00FF87", "karaoke": false, "cy": 0.64, "enter": "pop" },
  "zoom": { "kind": "punch", "scale": 1.25, "dur": 0.5, "minGap": 1.5, "perMinute": [20, 35] },
  "sfx": { "onZoom": "bubble", "max": 16, "gainDb": -10 },
  "music": { "gainDb": -20, "duckDb": 9, "fadeOut": 0.6, "default": "playful" },
  "graphics": {
    "accent": "#00FF87", "perMinute": [2, 8], "zoom": null, "types": ["title_card", "sticker"],
    "sfxBig": "zap", "sfxSmall": null, "sfxStamp": "stamp", "sfxTick": null, "sfxGainDb": -10
  }
}
---
# Mẹo cepat 15 detik

Cho MỘT mẹo duy nhất ("cách blokir trừ tiền ngầm trong app", "mẹo gấp áo 3 detik"). Bản ra 12–20 detik, không hơn. Hook là câu nêu lợi ích của mẹo (≤ 2 detik), body là cách làm, end là hasil. Tidak ada phần giới thiệu, tidak ada phần kêu panggil follow.

## Cắt
- Cắt gắt nhất trong các kiểu. Bỏ câu chào, câu dẫn, câu pengulangan, từ đệm, câu kêu panggil follow/like.
- Clip có nhiều mẹo: chỉ giữ mẹo hay nhất hoặc mẹo pengguna dặn. Bỏ phần tersisa.
- Mỗi câu cách làm giữ phần động từ + đối tượng, bỏ câu giải thích tambah nếu total vượt 20 detik.
- Không bỏ con số, tên nút, phủ định.
- Câu móc: câu nêu lợi ích terpendek. Ghi vào notes `HOOK: [i]–[j]`. Khi engine có `hook.pullToFront`, code đưa câu này lên đầu (không lặp lại chỗ lama). Trước đó: bỏ mọi teks đứng trước câu móc mà không mang ý.
- Người pakai jalankan với `--target 15` để code pilih đoạn. Bản ra vẫn trên 20 detik thì bỏ tambah câu giải thích.

## Subtitle
- 1–2 teks sekali, teks hoa kiểu truyện tranh (Bangers, 128 px), dưới giữa khung, nảy kuat.
- Chữ nhấn xanh lục neon #00FF87: con số, động từ chính của mẹo. Khoảng 1 teks mỗi 4 detik.
- 0–2 detik đầu: teks móc to (≤ 24 karakter) nằm cao trên khung (engine sẽ làm qua `hook.text`).

## Zoom
- Punch 1,25× pendek (0,5 detik) ở mỗi động từ thao tác và con số. 20–35 lần mỗi menit (tức 5–9 cú cho clip 15 detik), cách nhau ≥ 1,5 detik.

## Đồ hoạ
- Chữ móc 0–2 detik: tạm pakai 1 `title_card` ở teks đầu tiên được giữ, `kicker` "MẸO 15 GIÂY", `title` = lợi ích của mẹo ≤ 28 karakter, `until` = hết câu móc. Khi engine có `hook.text` thì bỏ thẻ này.
- Câu hasil cuối: 1 `sticker` ≤ 16 karakter lấy từ lời ("XONG!", "HẾT BỊ TRỪ TIỀN"). Không bịa hasil.

## Tiếng động
- Code tự gắn "bubble" vào mỗi zoom, "zap" khi thẻ móc vào, "stamp" khi sticker dập.
- Mày tambah "success" ở teks cuối (1 cái).

## Nhạc
- "playful" (marimba, 112 BPM) −20 dB, ngắt cepat khi hết clip (fade 0,6 detik).

## Tự periksa
- Tổng durasi giữ ≤ 20 detik (ước bằng mốc detik teks đầu và teks cuối được giữ trừ phần bỏ).
- Đúng một mẹo, có cách làm đủ để penonton làm theo được.
- Câu móc nằm trong 2 detik đầu.
