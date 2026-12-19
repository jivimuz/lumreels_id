---json
{
  "id": "vlog-nhe",
  "name": "Vlog ringan nhàng",
  "nameEn": "Chill vlog",
  "summary": "Đời thường, teks nhỏ mờ vào, ít cắt jeda hening",
  "summaryEn": "Everyday life, small soft captions, pauses kept",
  "fit": "Vlog đời thường, không khí chill",
  "fitEn": "Everyday vlogs, chill mood",
  "aboutEn": "For everyday vlogs: coffee runs, tidying up, a day at work. Chill and unhurried; viewers stay for the mood. Keeps scenery and ambient sound and cuts only real mistakes. Opens on a nice moment or a natural line, ends softly.",
  "version": 1,
  "order": 12,
  "pause": 1.5,
  "pauseKeep": 0.8,
  "cutFillers": false,
  "captions": { "style": "vlog-nhe", "maxWords": 5, "position": "lower", "font": "Patrick Hand", "highlightsPerMinute": 2 },
  "look": { "font": "'Patrick Hand'", "weight": 400, "size": 60, "upper": false, "color": "#FFFDF7", "hi": "#F5C6A5", "karaoke": false, "cy": 0.77, "enter": "fade-slow", "stroke": 3, "shadow": "0 3px 10px rgba(0,0,0,.45)" },
  "zoom": { "kind": "push", "scale": 1.03, "dur": 6.0, "minGap": 20, "perMinute": [1, 2] },
  "sfx": { "onZoom": null, "max": 2, "gainDb": -16 },
  "music": { "gainDb": -19, "duckDb": 8, "fadeOut": 3.0, "default": "chill" }
}
---
# Vlog ringan nhàng

Cho vlog đời thường, đi cà phê, dọn nhà, một ngày làm việc. Chill, không vội, penonton ở lại vì không khí. Giữ cảnh và tiếng xung quanh, chỉ cắt chỗ hỏng thật sự. Khi pilih đoạn: hook là khoảnh khắc bagus hoặc câu nói tự nhiên dễ thương, end là câu kết ringan.

## Cắt
- Ít cắt. Chỉ bỏ câu pengulangan jelas (giữ lần terakhir) và câu nói về buổi quay ("quay lại nhé").
- KHÔNG bỏ từ đệm, tiếng cười, "ừm" khi đang nghĩ: đó là chất tự nhiên của vlog. Kiểu này matikan cắt từ đệm otomatis.
- Khoảng lặng dưới 1,5 detik để nguyên (tiếng mưa, tiếng pha cà phê). Dài hơn code rút còn khoảng 0,8 detik.
- Không bỏ câu nào chỉ vì nó tidak ada thông tin.

## Subtitle
- 4–5 teks sekali, teks tulis tay nhỏ (Patrick Hand, 60 px), màu kem #FFFDF7, viền mảnh, sát dưới khung.
- Hiện mờ dần vào và mờ dần ra, lambat (engine sẽ làm; trước đó tampilkan kiểu trượt lên).
- Rất ít teks nhấn (khoảng 1 teks mỗi 30 detik), màu đào #F5C6A5: tên món, tên chỗ, cảm xúc ("thích", "mệt").
- Không tulis hoa cả câu. Giữ nguyên cách nói ("hong", "nè") nếu máy nghe benar.

## Zoom
- Gần như không. Tối đa 1–2 lần đẩy rất lambat (1,03×, 6 detik) mỗi menit, ở cảnh bagus hoặc câu cảm xúc. Không punch.

## Đồ hoạ
- Không pakai.

## Tiếng động
- Tối đa 2 cái, rất ringan: "sparkle" ở khoảnh khắc dễ thương, "chime" ở câu kết. Tidak ada lamang được.

## Nhạc
- "chill" (lofi, tiếng đĩa than) −19 dB, nổi hơn các kiểu khác vì là một phần không khí. Hạ ringan khi nói (8 dB).

## Tự periksa
- Clip nghe vẫn tự nhiên, tidak ada cú nhảy hình terus-menerus.
- Không mất tiếng cười hay câu cảm thán.
- Số zoom ≤ 2 mỗi menit.
