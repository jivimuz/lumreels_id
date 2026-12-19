# Format menulis guidance untuk 1 template video

Setiap template di `templates/catalog.json` punya tepat 1 file `templates/guidance/<id>.md`.
Pembaca file ini adalah **AI pembangun scene**: ia menerima konten baru dari pengguna + file guidance, lalu menulis kode scene baru menjadi video dengan gaya yang sama seperti template. Ia TIDAK melihat video asli, jadi guidance harus cukup lengkap untuk membangun ulang tanpa perlu melihat template.

## Sumber untuk menulis
- Video referensi milikmu sendiri (rekam sendiri, edit sendiri, atau video yang kamu punya haknya), dipecah jadi frame dengan `python tools/fetch_refs.py` (lihat README, bagian "Menambah template baru"). Folder `templates/ref/` hanya ada di komputermu, tidak diunggah ke repo.
- `templates/ref/<id>/sheet.jpg`: grid 4x4, 16 frame, berjarak 0,5 detik, dibaca kiri→kanan, atas→bawah (frame 1 = 0,0s, frame 16 = 7,5s).
- `templates/ref/<id>/frames/f_01..16.jpg`: tiap frame diperbesar, dibuka saat perlu lihat detail (teks kecil, motif, transisi).
- `templates/catalog.json`: nama gaya, kelompok (faceless / ads / multi-style).
- Audio tidak bisa didengar: bagian audio ditebak dari visual + deskripsi, ditulis jelas sebagai "saran".

## Aturan menulis
1. Deskripsikan apa yang terlihat, dengan ukuran pasti: warna ditulis kode hex perkiraan, posisi ditulis dalam % dari frame 1080×1920, waktu ditulis dalam detik.
2. Pisahkan **gaya** (tetap sama untuk konten apa pun) dari **konten contoh** (bisa diganti). JANGAN menyalin nama merek, nama toko/kanal/handle, nama karakter, slogan, harga atau angka dari video referensi ke dalam guidance — termasuk di kolom contoh: AI pembangun scene akan menyalin contoh itu langsung ke video. Isi kolom contoh dengan placeholder (`<nama toko>`, `@namakanal`) atau contoh netral berbahasa Indonesia buatan sendiri.
3. Setiap aturan harus bisa diperiksa langsung di frame ("judul 2 baris, baris 2 ada 1 kata berwarna kuning"), jangan menulis seperti "bagus, modern".
4. Jangan mengarang detail yang tidak terlihat di frame. Bagian yang hanya tebakan ditulis "(tebakan)".
5. Panjang 80–160 baris. Bahasa Indonesia.
6. Teknik harus bisa berjalan di engine: hanya Three.js inti (tanpa addon `examples/jsm`), font ada di AUTHORING §4, anggaran performa AUTHORING §10.8.

## Struktur wajib (nama bagian dan urutan harus persis sama)

```
---
id: "009"
title: Grafik bunga majemuk meningkat   # nama gaya = name di catalog.json
category: faceless            # faceless | ads | multi-style
genre: keuangan pribadi
technique: [svg, dom]         # svg | dom | canvas2d | webgl-shader | three
difficulty: 2                 # 1 mudah (2D datar) … 5 sulit (3D + shader + karakter beraksi)
aspect: "9:16"
duration_s: 8
narration: false              # apakah template asli punya narasi (tebak dari deskripsi)
---

## 1. Satu kalimat
Video ini tentang apa, untuk kanal/industri apa, apa yang membuat penonton berhenti scroll.

## 2. Cocok untuk konten apa
3–5 poin: jenis konten yang cocok dituangkan ke template ini; 1–2 poin: jenis yang tidak cocok.

## 3. Slot konten
Baris pertama bagian ini selalu: "Contoh hanya untuk memahami format slot; jangan menyalin contoh ke video."
Tabel: nama slot | wajib? | batasan (jumlah karakter, jumlah baris, jenis data) | contoh netral (bukan dari teks video referensi).
Ini yang harus diambil AI dari konten pengguna sebelum membangun.

## 4. Gaya visual
Palet warna (hex + peran), font (jenis huruf + font Google terdekat), material/tekstur,
gaya goresan, pencahayaan, butiran/noise, kedalaman. Apa yang selalu ada di setiap frame.

## 5. Tata letak
Zona-zona di frame 1080×1920 dalam % (atas ke bawah), apa yang ada di mana, margin aman.

## 6. Garis waktu
Tabel berdasarkan ritme: detik ke berapa | apa yang terjadi | elemen mana masuk/keluar | jenis gerakan (easing, durasi).
Harus mencakup seluruh 0–8s. Tulis jelas ritme hook (0–1s), klimaks, dan frame penutup.

## 7. Aturan gerakan
Ritme umum (berapa lama sampai ada elemen baru), easing khas, gerakan latar yang terus-menerus,
kamera (diam / dorong / terbang), transisi scene. Apa yang TIDAK PERNAH diam.

## 8. Cara membangun dengan kode
Saran teknik konkret agar hasilnya tepat: bagian mana pakai SVG, bagian mana pakai canvas/shader/three,
trik membuat tekstur secara prosedural (tanpa gambar dari luar), rumus kalau ada.

## 9. Audio (saran)
Musik latar seperti apa, efek suara dipasang di detik mana, ada narasi atau tidak dan suaranya seperti apa.

## 10. Saat konten lebih dari 8 detik
Cara menggandakan template jadi beberapa scene: scene mana yang berulang, apa yang tetap konsisten, bagaimana transisinya.

## 11. Jangan lakukan
3–6 kesalahan yang akan membuat video melenceng dari gaya template.

## 12. Periksa sendiri
5–8 pertanyaan ya/tidak untuk membandingkan frame yang baru dibangun dengan template.
```

Contoh referensi yang sudah selesai ditulis: `templates/guidance/009.md`.

## Versi bahasa Inggris (`templates/guidance-en/<id>.md`)
Konten pengguna berbahasa Inggris → `generator/prompt.mjs` memuat versi Inggris kalau ada (kalau tidak ada, pakai versi Indonesia + aturan "semua teks di layar berbahasa Inggris").
Versi Inggris mempertahankan frontmatter apa adanya (hanya menerjemahkan `title`, `genre`), mempertahankan nama slot §3 apa adanya, tetap 12 bagian dengan nama: 1. One line · 2. Fits which content · 3. Content slots · 4. Visual style · 5. Layout · 6. Timeline · 7. Motion rules · 8. How to build in code · 9. Sound (suggested) · 10. When content runs longer than 8 seconds · 11. Don't · 12. Self-check.
Cek: `node scripts/guidance-en.mjs check`. Terjemahan massal: `prep` → alat batch → `apply` (lihat awal file script).
