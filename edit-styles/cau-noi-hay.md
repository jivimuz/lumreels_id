---json
{
  "id": "cau-noi-hay",
  "name": "Trích câu nói hay",
  "nameEn": "Quote of the day",
  "summary": "Câu chốt to giữa khung kiểu trích dẫn, nền mờ tối",
  "summaryEn": "Key line as a big centred quote over a dimmed video",
  "fit": "Truyền cảm hứng, lời khuyên, câu nói hay",
  "fitEn": "Inspiration, life advice, quotable lines",
  "aboutEn": "For inspirational clips, life advice and memorable lines. The whole clip leads to ONE key line, shown large mid-frame as a quote while the video behind dims and blurs. 15–40 s.",
  "version": 1,
  "order": 14,
  "pause": 0.7,
  "pauseKeep": 0.6,
  "cutFillers": true,
  "target": 30,
  "captions": { "style": "cau-noi-hay", "maxWords": 4, "position": "lower", "font": "Lora", "highlightsPerMinute": 3 },
  "look": {
    "font": "'Lora'", "weight": 600, "size": 66, "upper": false, "color": "#F5F1E8", "hi": "#D4AF37", "karaoke": false, "cy": 0.74, "enter": "fade-slow",
    "quote": { "font": "'Playfair Display'", "weight": 700, "italic": true, "size": 88, "cy": 0.48, "color": "#F5F1E8", "marks": "#D4AF37", "dimTo": 0.35, "blurPx": 8, "dimIn": 0.8, "wordStagger": 0.12 }
  },
  "zoom": { "kind": "push", "scale": 1.10, "dur": 6.0, "minGap": 10, "perMinute": [1, 3] },
  "sfx": { "onZoom": null, "max": 2, "gainDb": -15 },
  "music": { "gainDb": -25, "duckDb": 11, "fadeOut": 3.0, "default": "piano" }
}
---
# Trích câu nói hay

Cho clip truyền cảm hứng, lời khuyên đời, câu nói đáng nhớ. Cả clip dẫn tới MỘT câu chốt, câu đó tampilkan teks to giữa khung như trích dẫn, video phía sau tối và mờ dần. Hook là câu atur vấn đề hoặc cerita pendek, end là câu chốt nói trọn, panjang 15–40 detik.

## Cắt
- Bỏ câu chào, câu pengulangan (giữ lần terakhir), từ đệm, câu nói về buổi quay.
- Giữ nhịp lambat: jeda hening dưới 0,7 detik để nguyên. Khoảng ngừng ngay trước câu chốt phải còn (code rút khoảng panjang còn khoảng 0,6 detik).
- Câu chốt pertahankan văn, không cắt teks nào trong câu, kể cả trợ từ.
- Không kết clip ngay sau câu chốt: giữ tambah maksimal 1 câu pendek nếu nó làm câu chốt thấm hơn, còn không thì kết ở câu chốt.

## Subtitle
- Phần dẫn: 3–4 teks sekali, teks có chân (Lora 600, 66 px), màu kem #F5F1E8, di bawah khung, mờ vào lambat.
- Câu chốt: tampilkan kiểu trích dẫn (engine sẽ làm): teks Playfair Display ntulisêng 88 px giữa khung, dấu ngoặc kép vàng đồng #D4AF37, từng teks tampilkan lần lượt theo lời, video phía sau tối còn 35% và mờ 8 px trong 0,8 detik. Subtitle thường matikan trong lúc đó.
- Ghi câu chốt vào notes dạng `QUOTE: [i]–[j]`. Trước khi engine làm được: nhấn (highlights) MỌI teks của câu chốt để cả câu tampilkan vàng đồng.
- Phần dẫn rất ít teks nhấn (khoảng 1 teks mỗi 20 detik).

## Zoom
- Push rất lambat 1,10× trong 6 detik, atur ở teks đầu câu chốt (wajib 1 cú). Thêm maksimal 1–2 cú ở câu dẫn cảm xúc. Không punch.

## Đồ hoạ
- Không pakai bảng biểu. Câu chốt là đồ hoạ duy nhất.

## Tiếng động
- Tối đa 2: "riser" ở teks khoảng 1,5 detik trước câu chốt, "chime" ở teks đầu câu chốt. Không pakai tiếng kuat.

## Nhạc
- "piano" (piano lambat, 70 BPM, không trống) −25 dB, fade panjang 3 detik ở cuối.

## Tự periksa
- notes có benar 1 dòng `QUOTE:` chỉ một câu trọn nghĩa, 6–25 teks.
- Câu chốt không terpotong teks nào.
- Có zoom ở teks đầu câu chốt.
