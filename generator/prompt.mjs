// Membuat prompt untuk AI pembuat scene: guidance template + AUTHORING + konten pengguna.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectLang, voiceLang, DEFAULT_VOICE_EN, DEFAULT_VOICE_ID } from '../engine/audio/voice.mjs';
import { isCloneVoice } from '../engine/audio/voice-store.mjs';
import crypto from 'node:crypto';
import { readGuidanceLang, wrapUntrusted } from '../packs/registry.mjs';
import { normRatio, dimsOf, safeArea } from '../engine/ratio.mjs';

/**
 * Aturan rasio ketika job BUKAN 9:16: guidance (143 template) dan AUTHORING ditulis untuk rasio vertikal 1080×1920 — tidak perlu mengubah setiap file,
 * melainkan menggunakan blok aturan umum: mengubah ukuran bingkai, koordinat, ukuran teks berdasarkan sisi terpendek, area aman, dan penyesuaian tata letak.
 */
export function ratioRule(aspect) {
  const r = normRatio(aspect);
  if (r === '9:16') return '';
  const { width: W, height: H } = dimsOf(r);
  const sa = safeArea(r);
  const L = Math.round(sa.x0 * W); const T = Math.round(sa.y0 * H); const B = Math.round((1 - sa.y1) * H);
  const land = W > H;
  const layout = land ? `- **Tata ulang untuk rasio lanskap** (guidance menyusun semuanya secara vertikal; bingkai ini memiliki tinggi ${H}px dan lebar ${W}px):
  - Blok bertumpuk vertikal (judul di atas → gambar/subjek di tengah → angka/teks di bawah) → **disusun menjadi kolom**: subjek/ilustrasi di satu sisi (~45–55% lebar), teks + angka di sisi lain, disejajarkan di tengah secara vertikal. Atau: judul berjalan horizontal di atas, di bawahnya dibagi menjadi 2 kolom.
  - Daftar / kartu / langkah vertikal multi-baris → grid 2–3 kolom atau 1 baris horizontal; maksimal 3–4 baris per kolom.
  - Grafik batang/garis/progres: membentang secara horizontal, tinggi ≤ 55% bingkai; label sumbu minimal 28px.
  - Subjek lingkaran/kotak (jam, cincin, celengan, model 3D): jaga rasio aspek, JANGAN diregangkan secara horizontal; ukuran terbesar ≤ 70% tinggi bingkai. Three.js: \`camera.aspect = ${W}/${H}\`, renderer.setSize(${W}, ${H}); atur kamera agar subjek tetap berada sepenuhnya di dalam bingkai yang lebih pendek.
  - Gerakan geser vertikal panjang (gulir, jatuh) → sesuaikan jarak dengan tinggi baru; dapat diubah menjadi geser horizontal jika sesuai dengan gaya template.` : `- **Bingkai lebih pendek dari 9:16** (${H}px alih-alih 1920): pertahankan tata letak vertikal guidance tetapi padatkan ruang kosong — setiap titik y dikali ${(H / 1920).toFixed(2)}; blok tinggi (grafik, daftar) kurangi padding terlebih dahulu, jika belum cukup kurangi ukuran blok ≤ 15%; JANGAN memperkecil teks di bawah batas minimum, kurangi baris sekunder jika terlalu sempit.`;
  return `
## Bingkai ${r} = ${W}×${H} (guidance + AUTHORING ditulis untuk vertikal 1080×1920 — aturan ini yang berlaku)
- **Ukuran Bingkai**: semua referensi 1080×1920 (bingkai template HTML, \`<meta viewport>\`, html/body/#root, \`data-width\`/\`data-height\`, \`VideoScene.define({ width, height })\`, atribut width/height canvas, renderer WebGL) → **${W}×${H}**. Engine menolak scene jika ukuran #root salah.
- **Koordinat px** dalam guidance dihitung pada bingkai 1080 lebar × 1920 tinggi: posisi horizontal ×${(W / 1080).toFixed(3)}, posisi vertikal ×${(H / 1920).toFixed(3)}; untuk elemen yang tidak boleh terdistorsi (teks, lingkaran, gambar, subjek), cukup pindahkan pusatnya dan pertahankan ukurannya.
- **Ukuran teks berdasarkan sisi terpendek**: sisi terpendek tetap ${Math.min(W, H)}px sehingga ukuran px teks guidance tetap sama; hanya dikurangi jika blok teks tidak pas, tidak kurang dari 28px (teks utama ≥ 40px, angka/judul utama ≥ 72px). Teks panjang harus dipecah baris baru atau diringkas agar sesuai dengan area aman.
- **Area Aman**: teks dan elemen utama berada di dalam margin kiri/kanan ≥ ${L}px, atas ≥ ${T}px, bawah ≥ ${B}px. Latar belakang dan pola full-bleed harus mencakup seluruh ${W}×${H} (hitung ulang jumlah grid/titik/garis berdasarkan W dan H, tanpa menyisakan tepi kosong).
${layout}
- \`ref-sheet.jpg\` (jika ada) adalah bingkai vertikal: ambil tekstur, warna, gaya huruf, dan ritme saja; JANGAN salin tata letak vertikalnya.
- **Pemeriksaan Mandiri Tambahan** (preview.jpg adalah grid 4x4 berukuran ${W}×${H}): tidak ada teks yang terpotong di tepi atau keluar bingkai, tidak ada elemen yang saling menumpuk, tidak ada ruang kosong besar (> 40% bingkai) yang terlalu lama, subjek tidak terdistorsi.
`;
}

const fmt = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** Opsi audio pilihan pengguna (job.audio = {music, voice, sfx}) → aturan tambahan untuk audio.json. */
function audioRule(a, content = '') {
  if (!a || typeof a !== 'object') return '';
  const r = [];
  // bahasa narasi: suara spesifik → ikuti suara; "auto" → tebak dari konten
  const lang = a.voice && a.voice !== 'auto' && a.voice !== 'none' ? voiceLang(a.voice) : detectLang(content);
  if (a.music === 'none') r.push('TANPA musik latar: `"music": null`');
  else if (a.music && a.music !== 'auto') r.push(`musik latar menggunakan \`"style": "${a.music}"\``);
  if (a.sfx === false) r.push('TANPA efek suara (SFX): `"sfx": []`');
  if (a.voice === 'none') r.push('TANPA sulih suara/narasi: `"voice": null` (meskipun template memiliki narasi)');
  else if (a.voice && a.voice !== 'auto') r.push(`ADA sulih suara (bahkan jika template tidak memiliki narasi), \`"speaker": "${a.voice}"\`: 1-3 kalimat pendek sesuai konten di layar, kalimat terakhir menyebut nama brand/CTA jika ada`);
  if (isCloneVoice(a.voice)) r.push('narasi ditulis dalam Bahasa Indonesia (suara kloning pengguna hanya membaca Bahasa Indonesia), meskipun kontennya dalam bahasa Inggris');
  else if (a.voice !== 'none' && lang === 'en') r.push(`narasi (jika ada) ditulis dalam BAHASA INGGRIS, ~2.7 kata/detik${a.voice === 'auto' || !a.voice ? `, \`"speaker": "${DEFAULT_VOICE_EN}"\`` : ''}`);
  else r.push(`narasi (jika ada) ditulis dalam BAHASA INDONESIA, ~2.5 kata/detik${a.voice === 'auto' || !a.voice ? `, \`"speaker": "${DEFAULT_VOICE_ID}"\`` : ''}`);
  return r.length ? `  - Pengguna memilih preferensi audio: ${r.join('; ')}.
` : '';
}

// ---- pangkas prompt agar hemat token: hanya simpan bagian terkait template ----
// Matikan dengan LUMREELS_FULL_PROMPT=1 (muat penuh AUTHORING + guidance).
const THREE_ONLY = ['10.1', '10.2', '10.3', '10.4', '10.7', '10.9', '10.10', '10.11'];

/** Pisahkan markdown berdasarkan judul ##/### → [{ head, body }] (bagian sebelum judul pertama memiliki head = ''). */
function sections(md) {
  const out = [];
  let cur = { head: '', body: '' };
  for (const line of md.split(/\r?\n/)) {
    if (/^#{2,3} /.test(line)) { out.push(cur); cur = { head: line, body: '' }; } else cur.body += line + '\n';
  }
  out.push(cur);
  return out;
}
const join = (secs) => secs.map((s) => (s.head ? s.head + '\n' : '') + s.body).join('').replace(/\n{3,}/g, '\n\n');

export function techniquesOf(guidance) {
  const m = guidance.match(/^technique:\s*\[?([^\]\n]*)\]?/m);
  return m ? m[1].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean) : [];
}

/** Tabel "Guidance menyebut X → pakai Y": hanya simpan baris yang font-nya disebut di guidance ini. */
function slimFontMap(body, guidance) {
  const g = guidance.toLowerCase();
  const lines = body.split('\n');
  const kept = lines.filter((l) => {
    if (!/^\|/.test(l) || /^\|\s*(Guidance ghi|---)/.test(l)) return true;
    const names = l.split('|')[1].split(',').map((s) => s.replace(/\(.*?\)/g, '').trim().toLowerCase()).filter(Boolean);
    return names.some((n) => g.includes(n));
  });
  return kept.filter((l) => /^\|/.test(l)).length > 2 ? kept.join('\n') : body;
}

export function slimAuthoring(authoring, guidance) {
  const tech = techniquesOf(guidance);
  const gl = tech.some((t) => /three|webgl|shader/i.test(t));
  return join(sections(authoring).filter((s) => {
    if (/^## 7\. (?:Quy tr|Alur)/i.test(s.head)) return false; // duplikat langkah dalam instruksi
    const sub = s.head.match(/^### (10\.\d+)/);
    if (sub && THREE_ONLY.includes(sub[1]) && !gl) return false;
    return true;
  }).map((s) => (/^### Guidance (?:g\u1ecdi|menyebut) X/i.test(s.head) ? { ...s, body: slimFontMap(s.body, guidance) } : s)));
}

export function slimGuidance(guidance, D) {
  // filter berdasarkan NOMOR bagian — GUIDANCE-SPEC mempertahankan urutan bagian yang sama
  return join(sections(guidance).filter((s) => {
    if (/^## 2\.\s/.test(s.head)) return false; // hanya dipakai saat memilih template
    if (/^## 10\.\s/.test(s.head) && D <= 8) return false; // hanya diperlukan jika video lebih dari 8 detik
    return true;
  }));
}

/** Bahasa teks di layar = bahasa konten pengguna. Terpisah dari bahasa narasi. */
export function screenLang(job) {
  return detectLang(job?.content);
}

/** Pilihan versi guidance pengguna: auto (sesuai bahasa konten) | id | en. Job lama tanpa field → auto. */
export const GUIDANCE_LANGS = ['auto', 'id', 'en'];
export function normGuidanceLang(v) {
  const s = String(v ?? 'auto').trim().toLowerCase() || 'auto';
  // job lama menyimpan 'vi' (templates/guidance/ sebelum diterjemahkan ke Indonesia) → anggap sebagai 'id'.
  if (s === 'vi') return 'id';
  if (!GUIDANCE_LANGS.includes(s)) throw new Error(`guidanceLang tidak valid: ${v} (auto|id|en)`);
  return s;
}

/**
 * Guidance untuk job: {md, lang: bahasa guidance yang dimuat, want: pilihan pengguna, screen: bahasa teks layar} | null.
 * Teks di layar SELALU mengikuti bahasa konten; job.guidanceLang hanya mengubah versi guidance yang dibaca AI.
 */
export function pickGuidance(job) {
  const screen = screenLang(job);
  const pref = GUIDANCE_LANGS.includes(job?.guidanceLang) ? job.guidanceLang : 'auto';
  const want = pref === 'auto' ? screen : pref;
  const g = readGuidanceLang(job.templateId, want);
  return g ? { ...g, want, screen } : null;
}

/** Kalimat pemeriksaan teks pada langkah Pemeriksaan Mandiri / putaran tinjauan (api.mjs). */
export function screenTextCheck(lang) {
  if (lang === 'en') return 'semua teks di layar adalah BAHASA INGGRIS (tidak ada teks bahasa lain yang tersisa), tidak ada yang terpotong';
  if (lang === 'id') return 'semua teks di layar adalah BAHASA INDONESIA (tidak ada teks bahasa lain yang tersisa), tidak ada yang terpotong';
  return 'teks Bahasa Indonesia lengkap dengan tanda diakritik, tidak terpotong';
}

const SCREEN_LANG_INFO = {
  en: {
    name: 'BAHASA INGGRIS (English)',
    core: `- Konten pengguna dalam bahasa Inggris → SEMUA teks di layar harus menggunakan BAHASA INGGRIS yang natural dan sesuai (native): nilai slot §3, label tetap (hitungan mundur, lencana, tombol, keterangan, satuan), teks yang digambar di canvas/SVG/3D. JANGAN diterjemahkan ke bahasa lain, jangan biarkan teks bahasa lain tersisa.
- Nilai slot dalam \`brief.json\` juga dalam bahasa Inggris; kunci (key) tetap sesuai §3. Nama brand, mata uang, dan format angka sesuai yang ditulis pengguna (\`$59\`, \`€20\`, \`40%\`), jangan diubah bentuknya.`,
  },
  id: {
    name: 'BAHASA INDONESIA',
    core: `- Konten pengguna dalam bahasa Indonesia → SEMUA teks di layar harus menggunakan BAHASA INDONESIA yang natural dan sesuai: nilai slot §3, label tetap (hitungan mundur, lencana, tombol, keterangan, satuan), teks yang digambar di canvas/SVG/3D. JANGAN diterjemahkan ke bahasa lain, jangan biarkan teks bahasa lain tersisa.
- Nilai slot dalam \`brief.json\` juga dalam bahasa Indonesia; kunci (key) tetap sesuai §3. Nama brand, mata uang, dan format angka sesuai yang ditulis pengguna (\`Rp59.000\`, \`$59\`, \`40%\`), jangan diubah bentuknya.`,
  },
  vi: {
    name: 'Bahasa Indonesia',
    core: '- Konten pengguna dalam Bahasa Indonesia → SEMUA teks di layar menggunakan Bahasa Indonesia.',
  },
};
/** Aturan bahasa teks di layar jika berbeda dari guidance yang dimuat (guidanceLang === screen → aturan ini tidak diperlukan). */
export function screenLangRule(screen, guidanceLang) {
  if (guidanceLang === screen) return '';
  const info = SCREEN_LANG_INFO[screen] || SCREEN_LANG_INFO.id;
  const guidanceName = SCREEN_LANG_INFO[guidanceLang]?.name || guidanceLang;
  return `
## Bahasa Teks di Layar: ${info.name} (aturan ini mengalahkan semua bagian lain dalam instruksi)
${info.core}
- Guidance di bawah menggunakan versi ${guidanceName} (berbeda dengan bahasa teks di layar): gunakan hanya untuk GAYA, tata letak, dan ritme. Label/contoh dalam guidance tersebut (misal §3, label tetap di §5–§6) TIDAK BOLEH masuk ke video — terjemahkan ke padanan ${info.name} yang sesuai, dengan panjang/peran yang sama. Batasan karakter §3 tetap berlaku.
`;
}

export function buildPrompt(job) {
  const full = process.env.LUMREELS_FULL_PROMPT === '1';
  const picked = pickGuidance(job);
  if (picked === null) throw new Error(`Tidak dapat membaca guidance untuk template ${job.templateId}`);
  const guidanceRaw = picked.md;
  const lang = picked.screen;
  // L5: template bukan bawaan → guidance adalah DATA dari pihak luar, dibungkus nonce, diletakkan SEBELUM aturan instruksi
  const untrusted = !!job.templateSource && job.templateSource !== 'builtin';
  const authoringRaw = fs.readFileSync(path.join(ROOT, 'engine', 'AUTHORING.md'), 'utf8');
  const guidance = full ? guidanceRaw : slimGuidance(guidanceRaw, job.durationS);
  const authoring = full ? authoringRaw : slimAuthoring(authoringRaw, guidanceRaw);
  const D = job.durationS;
  const { width: FW, height: FH } = dimsOf(normRatio(job.aspect));
  const scaleNote = D === 8
    ? 'Durasi 8 detik: ikuti tabel §6 Timeline guidance secara akurat.'
    : `Durasi ${D} detik (guidance ditulis untuk 8 detik): jika ${D} < 8 sesuaikan titik §6 dengan rasio ${D}/8; jika ${D} > 8 ikuti §10 "Ketika konten lebih panjang dari 8 detik".`;
  const scenes = Math.max(2, Math.round(D / 8));
  const longNote = D > 12 ? `

## Video berdurasi ${D} detik (${fmt(D)}): beberapa scene terhubung
Guidance ditulis untuk 1 layar 8 detik. Untuk ${D} detik, ikuti §10 "Ketika konten lebih panjang dari 8 detik" dari guidance:
- Bagian konten menjadi sekitar ${scenes} scene yang terhubung, masing-masing 6–10 detik (tidak ada yang < 5s atau > 12s). Catat daftar scene di \`brief.json\` pada properti \`scenes\`: \`[{ "from": 0, "to": 8, "y": "poin utama", "slots": {…} }, …]\`; setiap scene memiliki slot kontennya sendiri sesuai §3.
- Pertahankan elemen yang persisten seperti yang disebutkan di §10 (bingkai latar belakang, label channel, teks berjalan, dll.) mengalir terus menerus di semua scene; hanya konten yang berubah. Transisi scene sesuai deskripsi §10 (jika §10 tidak menyebutkan, gunakan wipe/fade ≤ 0.5s, sesuai gaya template). CTA/kartu penutup hanya di scene terakhir.
- Setiap bingkai adalah FUNGSI MURNI dari t: hitung scene saat ini dengan \`i = scene yang mencakup t\`, \`p = (t − from_i)/(to_i − from_i)\`; bangun kembali status dari awal berdasarkan t, JANGAN mengakumulasi variabel antar bingkai, tidak bergantung pada bingkai sebelumnya.
- Performa: setiap kali \`render(t)\` harus selesai < 1 detik bahkan di detik terakhir. Jangan membuat elemen DOM/mesh baru di dalam render(t) (siapkan sekali di awal, ubah propertinya saja), jangan gunakan perulangan yang proporsional dengan t, sembunyikan (display:none / visible=false) elemen scene yang tidak aktif.
- Audio: sfx sekitar 1 buah setiap 1–1,5 detik sesuai titik gerakan; musik latar mencakup penuh ${D} detik.` : '';
  const guidanceBlock = untrusted
    ? `---
${wrapUntrusted(guidance, crypto.randomBytes(8).toString('hex'), `GUIDANCE template ${job.templateId}`)}
`
    : '';
  return `# Tugas: Membuat 1 scene video dari template ${job.templateId} "${job.templateTitle}"

Anda adalah AI pembuat scene. Direktori kerja saat ini adalah direktori job \`${job.id}\`.
Output: \`brief.json\`, \`scene/index.html\` (${FW}×${FH}${FW !== 1080 || FH !== 1920 ? ` — rasio ${job.aspect}, lihat bagian "Rasio" di bawah` : ''}, ${D}s, 30fps) dan \`scene/audio.json\` (musik + efek suara), dengan gaya template dan konten pengguna.

## Konten Pengguna (Teks Asli)
"""
${job.content}
"""
${screenLangRule(lang, picked.lang)}
## Langkah-langkah (kerjakan sesuai urutan)
1. Baca dengan teliti GUIDANCE (di bawah) dan AUTHORING (di bawah).
2. Ambil "slot konten" sesuai §3 dari guidance berdasarkan konten pengguna. ${lang === 'en' ? 'Tulis dalam BAHASA INGGRIS (lihat bagian "Bahasa Teks di Layar").' : lang === 'id' ? 'Tulis dalam BAHASA INDONESIA (lihat bagian "Bahasa Teks di Layar").' : 'Tulis dalam Bahasa Indonesia.'} Slot yang memerlukan angka harus diHITUNG NYATA (sertakan rumus + asumsi). Catat di \`brief.json\`:
   \`{ "templateId": "${job.templateId}", "durationS": ${D}, "slots": { <nama slot>: <nilai> }, "calc": { "formula": "...", "assumptions": "...", "checks": "..." }, "notes": "bagian yang perlu diringkas/ditebak" }\`
   Jika konten kurang slot wajib, tentukan secara wajar dan catat di notes. Jangan mengarang data nyata (harga atau suku bunga asli) — gunakan angka dari pengguna, selebihnya tulis sebagai "asumsi".
3. Tulis \`scene/index.html\` sesuai AUTHORING (kerangka wajib, semua frame adalah fungsi dari t, hanya gunakan ./lib, tanpa akses internet) dan GUIDANCE §4–§8. ${scaleNote}
4. Jalankan melalui Bash (bukan PowerShell): \`node ../../engine/preview.mjs scene -o preview.jpg\`
5. ${job.hasRef ? 'Buka `preview.jpg` dan `ref-sheet.jpg` (video referensi, berupa grid 4x4) berdampingan.' : 'Buka `preview.jpg` (template ini tidak menyertakan gambar referensi: sesuaikan dengan deskripsi §4–§7 pada guidance).'} Jawab setiap pertanyaan §12 "Pemeriksaan Mandiri" (ya/tidak) + periksa: ${screenTextCheck(lang)}, angka sesuai brief, tidak ada elemen yang keluar bingkai, tidak menyalin teks contoh dari §3 ke dalam video.
6. Jika ada yang "tidak", perbaiki lalu ulangi langkah 4. Maksimal ${full ? 2 : 1} putaran perbaikan.
7. Tidak perlu merender MP4 (sistem akan merender otomatis setelah selesai). Akhiri dengan 5–8 baris: hasil pemeriksaan mandiri putaran terakhir dan bagian yang masih melenceng.
${full ? '' : `
## Ringkas (setiap panggilan alat membutuhkan token: semakin sedikit panggilan semakin baik)
- Semua yang dibutuhkan sudah ada di instruksi ini${job.hasRef ? ' dan `ref-sheet.jpg`' : ''}. JANGAN gunakan ls / cat / glob / membaca file lain (scene.js, job.json, log...).
- Tulis \`brief.json\`, \`scene/index.html\`, \`scene/audio.json\` menggunakan 3 perintah Write yang dikirim SEKALIGUS dalam satu respons.
- Perbaikan: kumpulkann SEMUA perbaikan dalam satu langkah (beberapa perintah Edit sekaligus; jika lebih dari 6 perubahan, tulis ulang seluruh file), lalu pratinjau ulang 1 kali. Jangan mengambil tangkapan layar frame tambahan kecuali diperlukan untuk memeriksa teks kecil.
- Jangan menulis penjelasan panjang di antara langkah-langkah.
`}
${guidanceBlock}
## Aturan Umum (berlaku untuk semua template)
- **Jangan Salin Contoh**: kolom contoh pada §3 guidance hanya menunjukkan format slot. Semua teks, nama, dan angka pada video harus berasal dari konten pengguna; jika kurang, buatlah yang wajar berdasarkan konten tersebut, jangan gunakan teks contoh.
- **Label Merek/Channel**: jika konten memiliki nama brand/channel atau CTA tetapi §3 guidance tidak menyediakan slot untuk itu → letakkan 1 baris teks kecil di ~1,5 detik terakhir, gunakan jenis huruf dan palet warna yang sama dengan template, di area kosong tanpa menutupi elemen utama dan tanpa merusak tata letak. Jika sudah ada slot khusus (nama_channel, cta...), gunakan slot tersebut tanpa menambah baris baru.
- **Ubah Subjek**: pengguna dapat mengubah karakter/objek dari template (pohon → celengan, kucing → anjing...). Pertahankan tekstur, warna latar belakang, tata letak, ritme, dan JUMLAH status subjek seperti template. Warna khusus subjek dapat disesuaikan, namun kontras antar status (misal sehat/layu, penuh/kosong) harus tetap jelas seperti template.
- **Kesesuaian Teknik**: jika frontmatter \`technique\` pada guidance mencantumkan \`three\` atau \`webgl-shader\`, MAKA bagian tersebut HARUS dibuat menggunakan Three.js / shader WebGL asli (./lib/vendor/three.module.js), tidak boleh diturunkan menjadi 2D datar. Perubahan hanya diizinkan jika dicatat dengan jelas pada brief.json (properti \`technique_note\`).
- Font: hanya gunakan font yang terdaftar di AUTHORING §4, sesuai tabel pemetaan di sana.
- **Audio (wajib)**: sertakan \`scene/audio.json\` sesuai AUTHORING §9 — tanpa file ini video akan dihasilkan tanpa suara. Pilih \`music.style\` yang sesuai dengan §9 "Audio" pada guidance; 6–15 sfx untuk durasi 8 detik (sesuaikan proporsional untuk video yang lebih panjang) dengan nilai \`t\` yang tepat pada titik gerakan yang Anda buat di \`render(t)\`; \`voice\` hanya jika frontmatter guidance memiliki \`narration: true\`, kalimat pendek, dibaca sebelum batas waktu kalimat berikutnya. Sistem akan mencampur dan menggabungkannya saat render.
${audioRule(job.audio, job.content)}${ratioRule(job.aspect)}
Batasan: Hanya diizinkan membaca/menulis/mengubah file DI DALAM direktori job ini (jalur relatif \`./...\`), menjalankan perintah preview yang benar pada langkah 4 (argumen hanya menunjuk ke \`scene\` dan file di dalam direktori job). Jangan membaca file di luar direktori job, jangan menginstal apa pun, jangan mengakses internet.${longNote}

${untrusted ? '' : `---
# GUIDANCE Template ${job.templateId}
${guidance}

`}---
# AUTHORING
${authoring}
`;
}

