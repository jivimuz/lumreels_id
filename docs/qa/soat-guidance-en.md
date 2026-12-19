# Audit + perbaikan terjemahan guidance Vietnam → Inggris

Setiap template: bandingkan `templates/guidance/<id>.md` (sumber) dengan `templates/guidance-en/<id>.md` (terjemahan). Aturan terjemahan sumber: konstanta `SYSTEM` di `scripts/guidance-en.mjs`.
Hanya edit file di dalam `templates/guidance-en/`. Jangan baca `.env`. Jangan commit.

## Harus ditemukan dan DIPERBAIKI (kesalahan yang membuat video salah)
1. **Warna**: nama warna harus cocok dengan sumber DAN cocok dengan kode hex terkait (mis. "xanh" dalam bahasa Vietnam bisa berarti hijau atau biru — lihat kode hex untuk memilih green/blue). Jangan sampai warna hilang (mis. "gạch đỏ" → "red strike-through").
2. **Angka**: semua angka di sumber (px, detik, %, jumlah, jam, nilai contoh) harus ada dan benar. Jam tetap format 24 jam seperti sumber (21:00, bukan 9 PM). Contoh dengan angka 0 (mis. "0 ĐỒNG") harus mempertahankan angka 0 ("$0"). Diperbolehkan: 0,5 → 0.5; contoh harga VNĐ → $.
3. **Makna**: kalimat/poin hilang, salah terjemahan istilah (mis. "tua ▸▸" = fast-forward, bukan rewind; "bụp" = soft thump), salah arah/posisi/urutan, salah penanda waktu §6.
4. **Batas karakter**: setiap nilai contoh di §3 (dan contoh teks di layar lainnya) harus ≤ batas slot tersebut. Hitung dengan teliti. Jika melebihi, persingkat secara alami.
5. Kalimat yang kaku atau sulit dipahami → tulis ulang agar jelas.

## Abaikan
- "1 lần" → "once", "2 bên" → "both sides" jika maknanya tidak berubah.
- Perbedaan gaya bahasa kecil.

## Tidak boleh diubah
Nama slot §3, 12 judul `## N.`, kunci frontmatter, kode hex, kode dalam backtick.

## Selesalah
Jalankan `node scripts/guidance-en.mjs check --ids <id Anda>` dan pastikan semuanya PASS.
Laporkan singkat: satu baris per id (OK / diperbaiki N bagian: daftar singkat jenis kesalahan), total kesalahan besar yang diperbaiki.

## Kesalahan yang ditemukan Codex (perbaiki jika id termasuk batch Anda)
Lihat `C:\Users\namnt\AppData\Local\Temp\claude\3c7f5b1c345152ec\28577171-1770-4908-a03e-0a9540c0d1dd\scratchpad\codex-guidance-en-qa.txt` untuk id 135 003 107 119 021 089 032 040 017 090.
