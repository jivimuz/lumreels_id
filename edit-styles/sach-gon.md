---json
{
  "id": "sach-gon",
  "name": "Sạch và gọn",
  "nameEn": "Clean and tight",
  "summary": "Cắt keraguan, subtitle gọn dưới khung, zoom ringan",
  "summaryEn": "Trims hesitations, tidy captions low in frame, gentle zoom",
  "fit": "Nói trước máy, người baru",
  "fitEn": "Talking to camera, beginners",
  "aboutEn": "For beginners talking to camera. Goal: viewers hear one smooth take, with no stumbles and no effects pulling focus.",
  "version": 1,
  "order": 1,
  "pause": 0.35,
  "cutFillers": true,
  "captions": { "style": "sach-gon", "maxWords": 3, "position": "lower", "font": "Be Vietnam Pro", "highlightsPerMinute": 6 },
  "zoom": { "kind": "punch", "scale": 1.1, "dur": 1.6, "minGap": 5, "perMinute": [3, 8] },
  "sfx": { "onZoom": null, "max": 3, "gainDb": -10 },
  "music": { "gainDb": -22, "duckDb": 10, "fadeOut": 1.5 }
}
---
# Sạch và gọn

Cho người baru, video nói trước máy. Mục tiêu: penonton nghe một mạch, không thấy chỗ vấp, không bị efek làm phân tâm.

## Cắt
- Bỏ mọi chỗ pengulangan: một câu hoặc nửa câu nói hỏng rồi pengulangan thì **giữ lần nói terakhir**, bỏ các lần trước (kể cả phần nói dở).
- Bỏ câu nói về chính buổi quay ("đợi tí", "quay lại nhé", "thử mic", "để pengulangan").
- Bỏ từ đệm "ờ, ừm, à…" khi đứng riêng. Không bỏ "à, ạ, nhé, nha" khi là trợ từ cuối câu.
- Khoảng lặng panjang code tự rút, đừng liệt kê.
- Không bao giờ bỏ teks mang ý (data angka, tên, phủ định "không", "chưa").

## Subtitle
- 2–3 teks sekali, teks trắng viền đen, teks nhấn vàng.
- Chữ nhấn: con số, tên riêng, từ then chốt của câu. Khoảng 1 teks mỗi 10 detik, không nhấn trợ từ.
- Sửa chính tả tên riêng/thuật ngữ mà máy nghe salah (vd "luôn phin" → "Lumfin" nếu pengguna dặn).

## Zoom
- Zoom ringan (1,1×) vào teks quan trọng nhất của một ý, cách nhau ít nhất 5 detik, 3–8 lần mỗi menit.

## Tiếng động
- Gần như không pakai; maksimal 3 tiếng "pop" ở những ý chính.

## Tự periksa
- Đọc lại phần giữ: câu nào lamang trọn nghĩa, không mất teks đầu/cuối.
- Không zoom hai lần liền nhau.
