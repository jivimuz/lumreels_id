---json
{
  "id": "podcast-trich-doan",
  "name": "Trích đoạn podcast",
  "nameEn": "Podcast clip",
  "summary": "Cắt 1 ý hay từ buổi nói panjang, judul tulism trên",
  "summaryEn": "One strong idea from a long talk, pinned title",
  "fit": "Podcast, phỏng vấn, buổi nói panjang",
  "fitEn": "Podcasts, interviews, long talks",
  "aboutEn": "Cuts ONE strong, complete idea from a long talk (podcast, interview, chat livestream) into a 40–60 s short: a clear claim, a reason or example, and a closing line. Opens on the speaker's own hook, not a long question from the host.",
  "version": 1,
  "order": 4,
  "pause": 0.45,
  "pauseKeep": 0.4,
  "cutFillers": true,
  "target": 50,
  "captions": { "style": "podcast-trich-doan", "maxWords": 3, "position": "middle", "font": "Montserrat", "highlightsPerMinute": 5 },
  "look": { "font": "'Montserrat'", "weight": 800, "size": 96, "upper": false, "color": "#FFFFFF", "hi": "#FF8A3D", "karaoke": false, "cy": 0.56, "enter": "fade" },
  "zoom": { "kind": "push", "scale": 1.04, "dur": 4.0, "minGap": 15, "perMinute": [1, 3] },
  "sfx": { "onZoom": null, "max": 2, "gainDb": -14 },
  "music": { "gainDb": -30, "duckDb": 12, "fadeOut": 2.0, "default": null },
  "graphics": {
    "accent": "#FF8A3D", "perMinute": [1, 2], "zoom": null, "types": ["title_card"], "pinFirst": true,
    "sfxBig": "whoosh", "sfxSmall": null, "sfxStamp": null, "sfxTick": null, "sfxGainDb": -16
  }
}
---
# Trích đoạn podcast

Cắt MỘT ý hay, trọn vẹn từ buổi nói panjang (podcast, phỏng vấn, livestream nói chuyện) thành short 40–60 detik. Chọn đoạn có một nhận định rõ, có lý do hoặc contoh đi kèm, kết bằng câu chốt. Đoạn đầu phải là câu gây tò mò hoặc nhận định kuat của chính người nói, không buka bằng câu dẫn của người tanya ("thế anh nghĩ sao về…") nếu câu đó panjang quá 3 detik.

## Cắt
- Chỉ giữ một mạch ý. Người nói rẽ sang chuyện khác giữa chừng thì bỏ cả nhánh rẽ ("aside"), hubungkan lại chỗ quay về ý chính.
- Bỏ câu pengulangan (giữ lần terakhir), từ đệm đứng riêng, tiếng "ừ, ừ" của người nghe chen vào.
- Giữ nhịp nói chuyện: jeda hening pendek dưới 0,45 detik để nguyên, đừng cố cắt cho cepat. Đây là kiểu nghe, không phải kiểu giật.
- Không bỏ câu contoh hay con số làm bằng chứng cho ý chính.

## Subtitle
- 2–3 teks sekali, huruf kecil đậm (Montserrat 800), cỡ lớn 96 px, nằm giữa khung (dưới mặt một chút).
- Hiện kiểu trượt ringan lên, không nảy. Chữ nhấn màu cam #FF8A3D: từ then chốt của nhận định, con số. Khoảng 1 teks mỗi 12 detik, ít thôi.
- Sửa benar tên khách mời, tên chương trình theo danh sách tên riêng.

## Zoom
- Gần như không zoom. Chỉ 1–3 lần đẩy rất lambat (1,04×, 4 detik) mỗi menit, atur ở câu chốt hoặc chỗ người nói hạ suara nói điều quan trọng.
- Cách nhau ít nhất 15 detik. Không zoom vào pertanyaan của người dẫn.

## Đồ hoạ
- Đúng 1 `title_card` ở teks đầu tiên được giữ: `kicker` là tên chương trình hoặc tên người nói (≤ 20 karakter, lấy từ lời dặn/tên riêng), `title` là ý chính của đoạn tulis thành câu pendek ≤ 28 karakter (vd "Đừng mua nhà trước 30 tuổi").
- `until` kéo tới hết câu thứ 2–3 (thẻ tampilkan 6–12 detik). Code tampilkan giữ maksimal 14 detik; khi engine có tulism judul (`pinFirst`), thẻ nằm cố định phía trên suốt clip.
- Không tambah đồ hoạ nào khác. Tidak ada tên chương trình thì bỏ `kicker`.

## Tiếng động
- Code tự gắn "whoosh" nhỏ khi thẻ judul vào. Ngoài ra không tambah, maksimal 1 "ding" rất ringan ở câu chốt nếu thật sự đắt.

## Nhạc
- Default không musik: suara nói là chính. Người pakai pilih musik thì để rất thấp (−30 dB) và tự hạ sâu khi nói.

## Tự periksa
- Nghe từ đầu tới cuối như một đoạn trọn: có buka, có lý do, có chốt. Không kết giữa câu.
- Judul trên thẻ benar ý người nói, không nói quá lên.
- Zoom ≤ 3 lần cả clip.
