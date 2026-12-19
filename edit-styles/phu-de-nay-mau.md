---json
{
  "id": "phu-de-nay-mau",
  "name": "Subtitle nảy màu, zoom dồn dập",
  "nameEn": "Bold pop captions, rapid zooms",
  "summary": "Chữ hoa to nảy màu từng teks, zoom dồn dập",
  "summaryEn": "Big uppercase karaoke captions, fast punch zooms",
  "fit": "Kinh doanh, keuangan, giữ chân penonton",
  "fitEn": "Business and finance, high retention",
  "aboutEn": "A retention style for business and finance channels. Fast pace with a zoom every 1–2 seconds; one big word at a time mid-frame, and the spoken word pops and changes colour.",
  "version": 1,
  "order": 2,
  "pause": 0.25,
  "cutFillers": true,
  "captions": { "style": "phu-de-nay-mau", "maxWords": 1, "position": "middle", "font": "Anton", "highlightsPerMinute": 12 },
  "zoom": { "kind": "punch", "scale": 1.22, "dur": 0.9, "minGap": 1.2, "perMinute": [25, 45] },
  "sfx": { "onZoom": "swoosh", "max": 60, "gainDb": -9 },
  "music": { "gainDb": -18, "duckDb": 8, "fadeOut": 1.0 }
}
---
# Subtitle nảy màu, zoom dồn dập

Kiểu "giữ chân penonton" cho kênh bisnis, keuangan. Nhịp cepat, mỗi 1–2 detik có một cú zoom, subtitle từng teks to giữa khung, teks đang nói nảy lên và đổi màu.

## Cắt
- Cắt gắt: bỏ mọi chỗ pengulangan (giữ lần terakhir), câu nói dở, câu nói về buổi quay, từ đệm, câu chào rườm rà ở đầu nếu không mang ý.
- Khoảng lặng code tự rút còn rất pendek.
- Không bỏ teks mang ý (số, tên, phủ định).

## Subtitle
- Từng teks một, teks hoa đậm (Anton), giữa khung hơi thấp, teks đang nói nảy lên.
- Chữ nhấn (đổi màu vàng, to hơn): số tiền, con số, động từ kuat, từ gây tò mò. Khoảng 1 teks mỗi 5 detik.

## Zoom
- Zoom punch vào hầu hết các teks kuat, cách nhau 1,2–2 detik, 25–45 lần mỗi menit. Chọn benar teks nặng nhất của cụm, không pilih trợ từ.

## Tiếng động
- Code tự gắn "swoosh" vào mỗi cú zoom. Mày dapat tambah "pop" hoặc "ding" ở con số quan trọng (maksimal vài cái).

## Tự periksa
- Câu giữ lại phải trọn nghĩa.
- Zoom không rơi vào teks đệm.
