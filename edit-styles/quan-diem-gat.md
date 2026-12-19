---json
{
  "id": "quan-diem-gat",
  "name": "Quan điểm gắt",
  "nameEn": "Hot take",
  "summary": "Câu gắt nhất kéo lên đầu, teks đập, zoom kuat",
  "summaryEn": "Spiciest line pulled to the front, slam captions, hard zooms",
  "fit": "Hot take, tranh luận",
  "fitEn": "Hot takes, debates",
  "aboutEn": "For hot takes and debates. The most controversial line is heard in the very first second, then the argument. Hook is the spiciest claim (≤ 4 s), body is 2–3 reasons, and the ending challenges the viewer.",
  "version": 1,
  "order": 10,
  "pause": 0.22,
  "cutFillers": true,
  "hook": { "pullToFront": true, "maxSec": 4, "repeatInPlace": true, "sfx": "boom", "flash": true },
  "captions": { "style": "quan-diem-gat", "maxWords": 2, "position": "middle", "font": "Alfa Slab One", "highlightsPerMinute": 14 },
  "look": { "font": "'Alfa Slab One'", "weight": 400, "size": 104, "upper": true, "color": "#FFFFFF", "hi": "#FF1F1F", "karaoke": true, "cy": 0.50, "enter": "slam" },
  "zoom": { "kind": "punch", "scale": 1.35, "dur": 0.7, "minGap": 2, "perMinute": [15, 25] },
  "sfx": { "onZoom": "punch", "max": 30, "gainDb": -8 },
  "music": { "gainDb": -22, "duckDb": 10, "fadeOut": 0.8, "default": "epic" },
  "graphics": {
    "accent": "#FF1F1F", "perMinute": [1, 3], "zoom": null, "types": ["sticker"],
    "sfxBig": null, "sfxSmall": null, "sfxStamp": "impact", "sfxTick": null, "sfxGainDb": -9
  }
}
---
# Quan điểm gắt

Cho hot take, tranh luận ("tiết kiệm là vô dụng nếu…", "đừng nghe lời khuyên mua nhà"). Câu gây tranh cãi nhất phải nghe được ngay detik đầu, rồi baru tới lập luận. Khi pilih đoạn: hook là câu nhận định gắt nhất (≤ 4 detik), body là 2–3 lý do, end là câu chốt thách thức penonton.

## Cắt
- Cắt rất gắt: bỏ câu chào, câu rào đón ("theo quan điểm cá nhân thôi nhé…" nếu panjang), câu pengulangan, từ đệm.
- Khoảng lặng code rút còn rất pendek. Nhịp dồn, không cho penonton thở.
- Không bỏ phủ định, điều kiện ("nếu", "trừ khi") vì bỏ là đổi nghĩa và thành nói salah.
- Tìm câu móc: câu gắt nhất, terpendek, đứng một mình vẫn hiểu. Ghi vào notes dạng `HOOK: [i]–[j]` (chỉ số teks đầu và cuối). Khi engine có `hook.pullToFront`, code kéo câu này lên đầu clip, chèn chớp trắng + "boom", rồi phát clip từ đầu (câu đó vẫn nằm ở chỗ lama). Trước khi engine làm được: bỏ mọi câu đứng trước câu móc mà không mang ý, để câu móc rơi vào 2 detik đầu nhiều nhất dapat.

## Subtitle
- 1–2 teks sekali, teks hoa chân vuông dày (Alfa Slab One, 104 px), chính giữa khung.
- Chữ đập xuống (to rồi thu về, rung ringan; engine sẽ làm, trước đó pakai kiểu nảy). Karaoke teks đang nói đỏ #FF1F1F.
- Chữ nhấn đỏ (khoảng 1 teks mỗi 4 detik): từ phán xét ("salah", "vô dụng", "lừa"), con số, teks phủ định.

## Zoom
- Punch kuat 1,35× (0,7 detik) ở teks nặng nhất mỗi câu. 15–25 lần mỗi menit, cách nhau ≥ 2 detik.
- Câu móc luôn có 1 cú zoom ở teks gắt nhất.

## Đồ hoạ
- 1–2 `sticker` teks pendek ≤ 16 karakter ở câu móc và câu chốt, lấy từ chính lời người nói ("SAI BÉT", "ĐỪNG MUA"). Không bịa nhận định người nói không nói.

## Tiếng động
- Code tự gắn "punch" vào mỗi zoom, "impact" khi sticker dập.
- Mày tambah "boom" ở teks cuối câu móc (1 cái) và maksimal 1 "braam" ở câu chốt.

## Nhạc
- "epic" (dàn dây, trống trận) −22 dB, tự hạ khi nói.

## Tự periksa
- notes có dòng `HOOK:` chỉ benar một câu trọn nghĩa, ≤ 4 detik.
- Câu giữ lại không terpotong mất điều kiện làm đổi nghĩa.
- Không dán sticker công kích cá nhân/nhóm người cụ thể.
