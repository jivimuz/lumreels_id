---json
{
  "id": "huong-dan-buoc",
  "name": "Hướng dẫn từng langkah",
  "nameEn": "Step-by-step tutorial",
  "summary": "Hướng dẫn: Bước 1/2/3, teks gõ từng karakter, tick dần",
  "summaryEn": "Tutorial: Step 1/2/3, typewriter captions, ticks as you go",
  "fit": "Hướng dẫn làm theo từng langkah",
  "fitEn": "Step-by-step tutorials",
  "aboutEn": "For tutorials: installing an app, cooking, opening an account, changing a setting. Viewers follow along, so they always see which step they are on and how many are left. Opens with the result, then each step in order, ends with the result or a tip.",
  "version": 1,
  "order": 8,
  "pause": 0.4,
  "cutFillers": true,
  "captions": { "style": "huong-dan-buoc", "maxWords": 4, "position": "lower", "font": "Space Grotesk", "highlightsPerMinute": 6, "numbers": true },
  "look": { "font": "'Space Grotesk'", "weight": 700, "size": 70, "upper": false, "color": "#FFFFFF", "hi": "#5EA2FF", "karaoke": false, "cy": 0.72, "enter": "typewriter" },
  "zoom": { "kind": "push", "scale": 1.06, "dur": 2.0, "minGap": 7, "perMinute": [2, 5] },
  "sfx": { "onZoom": null, "max": 25, "gainDb": -12 },
  "music": { "gainDb": -26, "duckDb": 12, "fadeOut": 1.5, "default": "chill" },
  "graphics": {
    "accent": "#5EA2FF", "perMinute": [4, 10], "zoom": 1.05, "types": ["title_card", "checklist", "spec_table", "counter"], "stepTracker": true,
    "sfxBig": "click", "sfxSmall": "pop", "sfxStamp": "stamp", "sfxTick": "tick", "sfxGainDb": -11
  }
}
---
# Hướng dẫn từng langkah

Cho tutorial: pasang app, nấu món, buka akun, chỉnh pasang atur. Người lihat làm theo, nên phải biết đang ở langkah mấy và còn bao nhiêu langkah. Mở bằng hasil sẽ đạt ("3 langkah để…"), giữa là từng langkah theo urutan, cuối là hasil hoặc simpan ý.

## Cắt
- Bỏ câu pengulangan (giữ lần terakhir), câu nói về buổi quay, từ đệm.
- Giữ đủ mọi langkah, kể cả langkah pendek. Thiếu một langkah là penonton làm salah.
- Giữ tên nút, tên menu, con số (nhiệt độ, menit, số tiền) nguyên văn.
- Khoảng lặng lúc người nói đang thao tác dưới 0,4 detik để nguyên cho penonton kịp nhìn.

## Subtitle
- 3–4 teks sekali di bawah khung, huruf kecil (Space Grotesk 700, 70 px).
- Hiện kiểu gõ từng huruf như đang gõ máy (engine sẽ làm; trước đó tampilkan kiểu trượt lên).
- Chữ nhấn xanh #5EA2FF: tên nút/menu ("Cài atur", "Lưu"), con số, teks "không" trong lời peringatan. Khoảng 1 teks mỗi 10 detik.

## Zoom
- Push ringan 1,06× khi người nói chỉ vào layar hoặc vật đang làm. 2–5 lần mỗi menit, cách nhau ≥ 7 detik. Không punch.

## Đồ hoạ
- Mỗi langkah 1 `title_card` ở teks người nói mulai langkah ("langkah một", "đầu tiên", "tiếp theo", "sau đó"):
  - `kicker`: "BƯỚC 1", "BƯỚC 2"… benar urutan,
  - `title`: việc phải làm ≤ 28 karakter, mulai bằng động từ ("Mở app, vào Cài atur").
- Người nói không đánh số langkah thì mày vẫn đánh số theo urutan ekspor tampilkan.
- Bước có thông số (nhiệt độ, thời gian, liều lượng): `counter` hoặc `spec_table` ở teks của số đó.
- Cuối clip 1 `checklist` các langkah đã làm, `ok: true`, mỗi ý ≤ 30 karakter. Người nói tóm lại thì bám teks đó; không tóm thì rải `word` đều trên câu cuối, cách ≥ 0,4 detik.
- Khi engine có thanh tiến độ langkah (`stepTracker`), các langkah tick dần ở góc trên suốt clip; checklist cuối vẫn giữ.

## Tiếng động
- Code tự gắn "click" khi thẻ langkah vào, "tick" mỗi ý checklist.
- Mày tambah "success" ở câu hasil cuối (chỉ 1 cái).

## Nhạc
- "chill" (lofi) −26 dB, thấp để không lấn lời chỉ dẫn.

## Tự periksa
- Số thẻ BƯỚC bằng số langkah người nói làm, benar urutan, không nhảy số.
- Tên nút/menu trên thẻ benar chính tả như trên layar (theo tên riêng pengguna khai).
- Checklist terakhir số ý với số langkah.
