<p align="center">
  <a href="https://reels.lumtek.net"><img src="docs/img/readme/banner.jpg" alt="LumReels: ketik konten, pilih template gaya, AI menulis adegan dengan kode dan mengekspor video vertikal 9:16" width="100%"></a>
</p>

<p align="center"><a href="README.md">English</a> · <b>Bahasa Indonesia</b></p>

<p align="center">
  <a href="https://reels.lumtek.net"><img alt="Lihat template" src="https://img.shields.io/badge/lihat_template-reels.lumtek.net-ff4f6d?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-a46bff?style=for-the-badge"></a>
  <img alt="Node 22+" src="https://img.shields.io/badge/node-22%2B-3c873a?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-siap-111?style=for-the-badge">
  <a href="https://pahadiji.github.io/star-catcher/r/lumtekvn/lumreels/"><img alt="Star Catcher" src="https://pahadiji.github.io/star-catcher/badge/lumtekvn/lumreels/trending.svg"></a>
</p>

<p align="center">
  <b>LumReels mengubah sepotong teks menjadi video vertikal sesuai salah satu dari 160+ template gaya: AI menulis adegan animasi baru dengan kode untuk konten Anda lalu mengekspor MP4 dengan musik dan narasi.</b>
</p>

<p align="center">
  <img src="docs/img/readme/demo.webp" alt="6 video buatan LumReels: lubang hitam, sepuluh material, poster risograph, gurun mutiara, game PS1, jejak cahaya" width="100%">
  <br><sub>Lubang hitam hipotetis · Sepuluh material · Poster risograph · Gurun mutiara · Game 3D PS1 · Jejak cahaya</sub>
</p>

**Instalasi**

- **macOS / Linux:** `curl -fsSL https://raw.githubusercontent.com/lumtekvn/lumreels/main/install/unix/install.sh | bash` lalu ketik `lumreels`
- **Windows:** unduh [`LumReels-Setup.zip`](https://github.com/lumtekvn/lumreels/releases/latest/download/LumReels-Setup.zip), ekstrak, klik ganda `LumReels-Setup.cmd`

Setelah itu tempel kunci Anthropic, atau gunakan Claude Code maupun model lokal, lalu buat video pertama. Lihat semua template bersuara di **[reels.lumtek.net](https://reels.lumtek.net)** · [Detail instalasi](#instalasi)

---

## Yang bisa dilakukan

Tanpa memotong footage stok, tanpa template seret-lepas: AI membaca deskripsi gaya lalu **menulis adegan HTML/SVG/WebGL baru** untuk konten Anda, memeriksa frame pratinjau sendiri, lalu merender ke MP4 1080×1920 dengan musik, efek suara, dan narasi.

|  |  |
|---|---|
| 🎬 **160+ template gaya** | Faceless, iklan, multi-gaya, budaya Vietnam: shader luar angkasa, 3D low-poly, kertas gunting, pixel 8-bit, risograph, terminal… Setiap template berupa file teks deskripsi (warna, font, tata letak, ritme per detik), tanpa video asli. |
| ✍️ **AI menulis adegan, bukan menempel template** | Claude menulis adegan baru untuk setiap konten, memeriksa pratinjau sendiri, dan memperbaikinya. Tombol **Tulis ulang naskah** menyusun teks Anda ke slot template yang sesuai. |
| 🔊 **Audio lengkap** | 6 gaya musik latar, ~30 efek suara selaras gerak, narasi bahasa Vietnam (VieNeu) dan Inggris (Kokoro), keduanya berjalan lokal dengan cadangan edge-tts; dinormalisasi ke −14 LUFS. Ganti musik/suara tanpa merender ulang visual. |
| 🧩 **Banyak template sekaligus** | Aktifkan **Pilih banyak template**, pilih hingga 12 template, ketik konten sekali: setiap template menghasilkan 1 video (`POST /api/jobs/batch`, `--template 009,045`, MCP `templateIds`). |
| 🤖 **Siap dipanggil AI agent** | Server MCP, CLI, dan REST. Claude, Codex, atau agent mana pun: buat video, kirim adegan, pratinjau, render, jadwalkan, salin MP4 ke Google Drive. |
| ⏱️ **3 detik hingga 10 menit** | Ketik `90` atau `1:30`. Video panjang otomatis dibagi menjadi adegan, setiap frame adalah fungsi murni terhadap waktu sehingga render stabil. |
| 🔤 **Tipografi rapi** | 25 keluarga font dengan dukungan diakritik lengkap, pengecekan otomatis font kurang glif, teks meluber, atau teks terlalu kecil sebelum render. |
| ✂️ **Edit video rekaman sendiri** (beta) | Jatuhkan klip berbicara di depan kamera, pilih gaya edit: LumReels mentranskripsi (Whisper large-v3), Claude memotong jeda, salah ucap, dan pengulangan, lalu menambahkan subtitle per kata, zoom penekanan, reframe 9:16 mengikuti wajah, musik yang mengecil otomatis saat bicara, efek suara, dinormalisasi ke −14 LUFS. Revisi dengan kalimat biasa ("buang 3 detik pertama", "kurangi zoom") tanpa analisis ulang. Instal sekali: `node edit/setup.mjs` (Python 3.10–3.12, ~6 GB termasuk model suara). Tab UI, `node cli.mjs edit`, REST `/api/edits`, MCP `edit_video`. |
| 🎞️ **Potong klip panjang jadi reels** (beta) | Tempel path file atau tautan YouTube (yt-dlp, hanya video yang boleh Anda gunakan) dari podcast atau livestream hingga 4 jam: LumReels mentranskripsi per blok 5 menit (bisa dilanjutkan jika terputus), Claude memilih segmen yang berdiri sendiri, memberi skor 0–100 beserta alasannya. Tinjau, geser tepi, pilih gaya per segmen lalu bangun menjadi reel 9:16 yang bisa diedit lanjut di Studio. Tab UI, `node cli.mjs long`, REST `/api/longs`, MCP `cut_long_video`. |
| 🎥 **B-roll** (beta) | Di Edit, LumReels membaca transkrip lalu menyarankan klip selingan yang cocok: klip gratis dari Pexels, Pixabay (kunci API gratis Anda), klip sendiri di **Pustaka klip saya** (beri label agar otomatis tersisip), atau potongan YouTube yang dipilih langsung di aplikasi (default CC, maks 60 detik). Studio memiliki baris B-roll tersendiri di timeline. CLI `broll-lib`, MCP `add_broll`. |

## Galeri template

<p align="center">
  <a href="https://reels.lumtek.net"><img src="docs/img/readme/mau.jpg" alt="Grid template gaya LumReels" width="100%"></a>
  <br><sub>Semua template telah diuji render langsung dengan LumReels. Klik untuk menonton video bersuara di <a href="https://reels.lumtek.net">reels.lumtek.net</a>.</sub>
</p>

## Instalasi

### macOS / Linux: satu perintah

```bash
curl -fsSL https://raw.githubusercontent.com/lumtekvn/lumreels/main/install/unix/install.sh | bash
lumreels        # jalankan aplikasi dan buka http://127.0.0.1:4400
```

1. Pemasang memeriksa **Node 22+**, **ffmpeg**, **Chrome atau Chromium**, dan **git**. Di macOS, paket yang kurang dipasang lewat Homebrew jika tersedia. Di Linux menggunakan `apt`, `dnf`, atau `pacman` dengan konfirmasi `y`.
2. Meng-clone LumReels ke `~/.lumreels/app` pada **tag rilis terbaru** (`v*`), menjalankan `npm install`, dan membuat perintah `lumreels` di `~/.local/bin`.
3. Saat pertama kali dibuka, layar **Pemeriksaan mesin** muncul: tempel kunci Anthropic atau masuk ke Claude Code, lalu klik **Buat video pertama**.

- Cek saja tanpa mengubah apa pun: `curl -fsSL …/install.sh | bash -s -- --dry-run`.
- Opsi: `--ref v0.6.0`, `--dir <folder>`, `--bin <folder>`, `--yes`, `--no-deps`.
- Aman dijalankan ulang untuk memperbarui. `lumreels update` melakukan hal yang sama.
- `lumreels <perintah>` menjalankan CLI, misalnya `lumreels templates` atau `lumreels make --template 009 --content "…"`.
- Hapus: pindahkan video yang ingin disimpan dari `~/.lumreels/app/jobs`, lalu `rm -rf ~/.lumreels/app ~/.local/bin/lumreels`.

### Windows: satu file, klik ganda

1. Unduh [`LumReels-Setup.zip`](https://github.com/lumtekvn/lumreels/releases/latest/download/LumReels-Setup.zip) dari [rilis terbaru](https://github.com/lumtekvn/lumreels/releases/latest), ekstrak, lalu klik ganda `LumReels-Setup.cmd`.
2. Pemasang memeriksa dan memasang paket yang kurang lewat `winget`: **Node 22+**, **ffmpeg**, **Google Chrome**, **Git**, mengunduh LumReels ke `%LOCALAPPDATA%\LumReels\app`, menjalankan `npm install`, membuat pintasan **LumReels**, lalu membuka aplikasi.
3. Saat pertama kali dibuka, layar **Pemeriksaan mesin** muncul: tempel kunci Anthropic atau masuk ke Claude Code, lalu klik **Buat video pertama**.

Atau jalankan di PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/lumtekvn/lumreels/main/install/windows/install.ps1 | iex"
```

- Log: `%LOCALAPPDATA%\LumReels\install.log`.
- Hapus: `powershell -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\LumReels\app\install\windows\uninstall.ps1"`.

### Instalasi manual (semua OS)

Memerlukan **Node 22+**, **ffmpeg**, dan **Google Chrome**.

```bash
git clone https://github.com/lumtekvn/lumreels.git
cd lumreels
npm install      # menyalin three/gsap dan 25 keluarga font
npm start        # buka http://127.0.0.1:4400
```

`npm start` memeriksa pembaruan di GitHub terlebih dahulu. Lewati dengan `LUMREELS_SKIP_UPDATE=1`; setujui otomatis dengan `LUMREELS_AUTO_UPDATE=1`.

Pilih template → ketik konten → pilih durasi, musik, suara → **Buat video**. Antarmuka mendukung bahasa Indonesia dan Inggris melalui tombol switch di pojok kanan atas.

<p align="center"><img src="docs/img/ui-luoi-mau.png" alt="Antarmuka LumReels: grid template di kiri, konten, durasi, dan audio di kanan" width="88%"></p>

**AI mana yang membangun adegan?** LumReels memilih otomatis berdasarkan urutan:

1. `api`: kunci Anthropic tersedia.
2. `claude`: [Claude Code](https://claude.com/claude-code) sudah login (`claude auth login`).
3. `agent`: job menunggu agent eksternal menulis adegan lewat MCP/REST lalu merender.

**Kunci Anthropic.** Tempel di menu **Pemeriksaan mesin** → *Tempel kunci Anthropic* → **Simpan & uji**. Kunci disimpan di `~/.lumreels/credentials.json` (izin `chmod 600` di macOS/Linux, `icacls` di Windows), tidak pernah ditulis ke `.env` atau log. Urutan prioritas:

1. kunci dari aplikasi (`~/.lumreels/credentials.json`);
2. variabel lingkungan `ANTHROPIC_API_KEY`;
3. `ANTHROPIC_API_KEY` di file `.env`.

**Penyedia AI lain (opsional).** Engine `api` juga mendukung **OpenRouter**, **DeepSeek**, **Gemini**, **Ollama**, **LM Studio**, atau **Kustom** (kompatibel OpenAI `/chat/completions` atau Anthropic `/v1/messages`).

**Pemeriksaan mesin** (`GET /api/doctor`) menampilkan Node, ffmpeg, Chrome, ruang disk, AI pembuat adegan (wajib) serta kunci API, Claude Code, suara, Git, Ollama (opsional) beserta langkah perbaikannya.

**Suara narasi** opsional: `pip install vieneu` (Vietnam), `pip install kokoro soundfile` (Inggris), keduanya lokal; `pip install edge-tts` untuk cadangan daring.

## Coba dengan agent Anda

LumReels menyertakan MCP server (stdio) di `mcp/server.mjs`.

**Claude Code**

```bash
claude mcp add --scope user lumreels -- node /path/ke/lumreels/mcp/server.mjs
claude mcp list    # lumreels Connected
```

**Codex CLI**

```bash
codex mcp add lumreels -- node /path/ke/lumreels/mcp/server.mjs
```

Atau tambahkan ke `~/.codex/config.toml`:

```toml
[mcp_servers.lumreels]
command = "node"
args = ["/path/ke/lumreels/mcp/server.mjs"]
startup_timeout_sec = 30
tool_timeout_sec = 180
```

**Claude Desktop atau klien MCP lain**

```jsonc
{
  "mcpServers": {
    "lumreels": { "command": "node", "args": ["/path/ke/lumreels/mcp/server.mjs"] }
  }
}
```

Tool yang tersedia: `list_templates`, `rewrite_script`, `create_video`, `submit_scene`, `preview_job`, `render_job`, `set_audio`…

```bash
node cli.mjs make --template 009 --content nd.txt --duration 30 --at 2026-12-01T07:00
node cli.mjs make --template 009 --content nd.txt --ratio 16:9   # 9:16 (default) · 16:9 · 4:3 · 3:4
```

Panduan langkah demi langkah: **[docs/HUONG-DAN-KET-NOI-AGENT.md](docs/HUONG-DAN-KET-NOI-AGENT.md)**.

## Cara kerja

```
konten + template ──► PROMPT (guidance template + aturan adegan)
                       │
                       ▼
              AI menulis scene/index.html ──► pratinjau 16 frame + cek font ──► AI perbaiki
                       │
                       ▼
        HyperFrames (Chrome headless) render 1080×1920 30fps ──► campur musik · efek · suara ──► out.mp4
```

Setiap adegan berupa halaman HTML yang mendeklarasikan `VideoScene.define({ duration, render(t) })`: frame adalah fungsi murni dari `t`, sehingga mendukung DOM, SVG, Canvas, shader WebGL, dan Three.js dengan render yang konsisten.

## Dokumentasi

| | |
|---|---|
| [docs/CHI-TIET.md](docs/CHI-TIET.md) | Variabel `.env`, alur job, CLI/REST/MCP lengkap, struktur folder, audio, **tambah template baru** |
| [docs/HUONG-DAN-KET-NOI-AGENT.md](docs/HUONG-DAN-KET-NOI-AGENT.md) | Hubungkan Claude, ChatGPT/Codex, penjadwalan, ekspor Google Drive |
| [engine/AUTHORING.md](engine/AUTHORING.md) | Aturan penulisan adegan untuk AI (maupun manusia) |
| [templates/GUIDANCE-SPEC.md](templates/GUIDANCE-SPEC.md) | Struktur 12 bagian untuk mendeskripsikan gaya |

## Lisensi

[MIT](LICENSE). Dirender dengan [HyperFrames](https://www.npmjs.com/package/hyperframes) (Apache-2.0); font OFL. Repo tidak menyertakan video referensi: setiap template hanyalah deskripsi gaya dalam bentuk teks, dan seluruh teks video berasal dari konten Anda. Lisensi pihak ketiga (GSAP bukan MIT): [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<p align="center"><sub>Dibuat oleh Lumtek · Vietnam</sub></p>
