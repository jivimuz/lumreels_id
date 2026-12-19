# LumReels — dokumentasi detail

[← Về README](../README.md)

## Phạm vi jalankan
Chạy cục bộ trên 1 máy (đang pakai trên Windows 11). Server chỉ bind 127.0.0.1.

## Cài và jalankan
Cần: Node ≥ 22, ffmpeg/ffprobe trong PATH, Google Chrome.
```
npm install          # postinstall: chép three/gsap vào engine/vendor, 25 họ font OFL có tiếng Việt vào engine/fonts
npm start            # UI + API ở http://127.0.0.1:4400 (chỉ bind 127.0.0.1)
```
`.env` ở gốc (opsional, không commit):
| Biến | Ý nghĩa |
|---|---|
| `ANTHROPIC_API_KEY` | aktifkan mode `api` (app tự tulis cảnh bằng Claude API) |
| `GEN_MODEL` / `REVIEW_MODEL` / `REVIEW_ROUNDS` | model tulis cảnh (default `claude-haiku-5-5`) / model nhìn preview và ubah (`claude-opus-5-5`) / số vòng duyệt (≤ 2) |
| `OUTPUT_DIR` | render xong chép MP4 vào đây, vd folder Google Drive for Desktop |
| `PORT`, `VIDEOAI_MODE` | cổng; mode default của web (`auto`) |
| `CLAUDE_BIN` | path `claude` nếu tidak ada trong PATH |
| `REWRITE_MODEL` / `REWRITE_ENGINE` | model cho nút "Viết lại naskah" ở mode api (default `claude-haiku-5-5`) / ép engine `api` hoặc `claude` (default `auto`) |
| `LUMREELS_HF_SLOTS` | số HyperFrames jalankan song song trên máy (default 3) |
| `VIDEOAI_FONTCHECK=0` | matikan periksa font lúc preview/render |
| Model theo job | ô "Model tulis cảnh" trên UI, `model` trong `POST /api/jobs` / MCP `create_video`, CLI `--model`: `auto` (default: Opus cho mẫu 3D/shader, Sonnet cho mẫu 2D), `opus`, `sonnet`, `haiku`. Áp cho mode `claude` và `api` (api pakai thay `GEN_MODEL`). Đo mẫu 010 (2D): Opus 1,25 USD → Sonnet 0,67 USD quy giá API |
| `LUMREELS_FULL_PROMPT=1` | nạp nguyên AUTHORING + guidance và cho 2 vòng ubah như versi lama (default: đề đã gọt theo kỹ thuật/font của mẫu, 1 vòng ubah, gom thao tác vào ít lượt; đo trên 3 mẫu: murah hơn ~20%) |

Hướng dẫn hubungkan agent (có hình): [docs/HUONG-DAN-KET-NOI-AGENT.md](HUONG-DAN-KET-NOI-AGENT.md).

## Luồng
```
job {templateId, content, durationS=8 (3 detik → 10 menit; "90" hoặc "1:30"), aspect=9:16, mode, runAt?}
  ├─ runAt ở tương lai → scheduled; server (15 detik/lần) hoặc `node cli.mjs run-due` jalankan khi tới giờ
  └─ generator/prompt.mjs : PROMPT.md = konten + templates/guidance/<id>.md + engine/AUTHORING.md + luật chung
      ├─ auto   : api (có khoá) → claude (có lệnh claude) → manual
      ├─ api    : Anthropic Messages API: GEN_MODEL tulis brief.json + scene; REVIEW_MODEL nhìn preview.jpg (+ ref-sheet.jpg nếu máy có),
      │           đối chiếu §12 Tự periksa, ubah ≤ 2 vòng. Token + chi phí tulis vào job.json (usage)
      ├─ claude : claude -p trong jobs/<id>/, chỉ được Read/Write/Edit + 2 lệnh node preview/render
      └─ manual (= agent) : hentikan ở waiting_agent; agent ngoài tulis cảnh (submit_scene / tulis file) rồi render
  └─ engine/preview.mjs → preview.jpg (lưới 4×4 khung 0,0 / 0,5 / … / 7,5s) + periksa font + bắt galat shader
  └─ engine/render.mjs  → out.mp4 (H.264, yuv420p, 1080×1920, 30fps) → chép ra OUTPUT_DIR
```
Status: `scheduled → queued → generating → (waiting_agent) → previewing → rendering → done | error`.

**Video panjang** (> 12 detik): PROMPT dặn AI chia thành nhiều cảnh 6–10 detik hubungkan nhau theo §10 của guidance, giữ elemen xuyên suốt, mỗi khung là hàm thuần của t, `render(t)` < 1 detik. Render tăng theo rasio (video 8 detik ≈ 20–60 detik render → 1:30 ≈ 4–11 menit; 10:00 ≈ 25–75 menit). Mỗi lượt HyperFrames được batas 10 menit + 2 menit cho mỗi 8 detik video (trần 3 giờ); Claude Code tulis cảnh được 25 menit, video > 1 menit tambah 5 menit mỗi menit (trần 90 menit).

## Viết lại naskah
Nút **Viết lại naskah** cạnh ô Konten (và `POST /api/rewrite {templateId, content, durationS}` → `{script, notes, engine, usage}`, CLI `node cli.mjs rewrite`, MCP `rewrite_script`): AI baca §1–§3 và §10 guidance của mẫu, tulis lại konten thành các ô konten benar batas karakter, chia cảnh theo durasi; giữ ý, data angka, merek, CTA; không bịa data angka thật. Konten ≤ 4000 karakter, maksimal 90 detik/lượt, server chỉ jalankan 1 lượt sesaat (cách nhau ≥ 3 detik). Lõi: `generator/rewrite.mjs`.
Engine: `api` (có `ANTHROPIC_API_KEY`, model `REWRITE_MODEL`) → `claude` (Claude Code headless `claude -p --tools ""`, không tool, không MCP, jalankan trong folder tạm trống) → belum ada cả hai thì báo "Belum dikonfigurasi AI". Ở `auto`, khoá API ditolak (401/403) mà máy có Claude Code thì tự chuyển sang `claude` và tulis rõ trong hasil (`fallbackFrom`).

## Chọn nhiều mẫu bersamaan
Bật công tắc **Chọn nhiều mẫu** cạnh bộ filter, klik các mẫu (maksimal 12; thẻ đang pilih có số urutan), gõ konten sekali, klik **Dựng N video**: app buat **1 job cho mỗi mẫu**, cùng konten, durasi, audio, mode, model, giờ hẹn. Model "Tự pilih" thì mỗi job tự pilih theo mẫu của nó (3D/shader → Opus, 2D → Sonnet). Khung di kanan tampilkan dải ảnh các mẫu đã pilih (× để bỏ từng mẫu, "Bỏ pilih hết"). "Viết lại naskah" chỉ pakai khi pilih 1 mẫu (mỗi mẫu có ô konten khác nhau). Tắt công tắc thì quay về pilih 1 (giữ mẫu đầu tiên).
Cả lô được periksa **trước** khi buat (`validateBatch` trong `generator/jobs.mjs`): 1 id salah hoặc belum memiliki guidance thì không buat job nào và báo rõ id nào. Job buat xong xếp hàng như job đơn (mỗi lúc jalankan 1 job).
- REST: `POST /api/jobs/batch {templateIds:["009","045"], content, durationS, mode, model, runAt, audio}` → `201 {jobs:[...]}`; galat → `400 {error, badIds}`.
- CLI: `node cli.mjs make --template 009,045,062 --content nd.txt [--mode manual …]` — buat hết rồi jalankan lần lượt, in từng job (`--json` → `{jobs:[...]}`).
- MCP: `create_video` nhận `templateIds` (mảng, maksimal 12) thay cho `templateId`, kembalikan `{count, jobs:[{jobId, templateId, status, promptFile?}]}` (mode agent: baca `promptFile` của từng job).

## Edit video (dựng lại video tự quay)
Người pakai đưa video tự quay (nói trước máy), pilih **thẻ gaya edit**; LumReels tự cắt chỗ keraguan/pengulangan, tambah subtitle tiếng Việt, zoom, reframe 9:16, musik tự hạ khi nói, efek suara, chỉnh −14 LUFS. Có tab **Edit video của bạn** trên antarmuka, CLI, REST và MCP; ubah bằng lời rồi render lại mà không analisis lại.

- Cài (sekali, jalankan ulang được): `node edit/setup.mjs [--cpu]` → venv riêng `edit/.venv` (không đụng Python hệ thống; cần Python 3.10–3.12 + ffmpeg), gói Python (~670 MB), cuBLAS + cuDNN nếu có GPU NVIDIA (~2 GB), model mặt/người MediaPipe (21 MB, periksa SHA-256), font Be Vietnam Pro TTF (ghép từ `engine/fonts`), whisper **large-v3** (~3 GB, vào `~/.cache/huggingface`). Dòng cuối: `READY` / `NEED_PYTHON` / `NEED_FFMPEG` / `NEED_NETWORK` / `NEED_NPM`.
- Chạy: `node cli.mjs edit <video> --style sach-gon|phu-de-nay-mau|thong-tin-do-hoa [--music nhac.mp3] [--content "dặn tambah"] [--target 45] [--draft] [--llm off] [--json]` → `edits/<id>/`.
- Thẻ kiểu: `edit-styles/<id>.md` = khối `---json` (preset có version: ngưỡng lặng, số teks subtitle, zoom, mật độ, sfx, musik) + panduan cho LLM. Có `sach-gon` (cắt keraguan, subtitle 2–3 teks, zoom ringan), `phu-de-nay-mau` (từng teks nảy màu, zoom 1–2 detik/cú, sfx mỗi cú) và `thong-tin-do-hoa` (review phần cứng/giá: subtitle 2–4 teks ở 1/3 dưới, số tự tô màu, đồ hoạ bảng biểu, zoom đẩy ringan + whoosh/pop khi đồ hoạ vào, musik lofi ringan default).
- **Chọn đoạn hay** (`--target <detik>`, 15–180; REST/MCP `target`): clip nguồn panjang (5–20 menit) → LLM baca cả lời chép, pilih các đoạn (đoạn đầu `hook`, cuối `end`, theo urutan thời gian, trọn câu) sao cho total lời ≈ target (code tính, cho phép 0,8–1,3×; salah thì LLM ubah 1 vòng, vẫn terlalu panjang thì code bỏ bớt đoạn giữa). Chữ ngoài các đoạn → `removed` lý do `trim`; sau đó cắt keraguan như thường (LLM chỉ thấy phần đã pilih). Chưa đảo urutan đoạn (keep[] luôn tăng dần).
- **Lớp đồ hoạ** (`graphics[]` trong EDL, `edit/graphics.mjs`; thẻ kiểu có khối `graphics` baru aktifkan): `counter`, `bar_chart` (2–5 cột mọc theo lời), `compare` (A vs B, dòng tampilkan dần), `spec_table`, `checklist` (tick dần), `price_tag`/`sticker` (tem dập), `line_chart` (3–7 điểm, đường vẽ dần), `title_card`. Mỗi mục: `type`, `start/end` (detik nguồn, map qua vết cắt như subtitle), `data` (mốc `at` của từng dòng/cột/điểm lamang là detik nguồn), `estimate`, `box` (px bản ra, đã né mặt), `face` (hợp khung mặt lúc tampilkan).
  - LLM lập kế hoạch theo **chỉ số teks** (đồ hoạ tampilkan ở teks `at`, từng dòng ở teks người nói nhắc tới). Code periksa: loại/số mục/panjang teks; **mọi số trên đồ hoạ (value và số trong nhãn/ô) phải có trong lời** (`edit/numbers.mjs` baca cả teks số "12.990.000", "8GB", "6%" lẫn số baca bằng teks "mười hai triệu chín trăm", "1 triệu rưỡi", "9 rưỡi"; cho phép đổi đơn vị nghìn/triệu/tỷ), không thì phải `estimate: true` (đồ hoạ tulis "ước tính"); đồ hoạ lớn không chồng nhau, đồ hoạ nhỏ không chồng nhau. Sai → LLM ubah 1 vòng → vẫn salah thì bỏ mục hỏng.
  - Code giữ mỗi đồ hoạ ≥ 1,5 s bản ra (tambah 0,7 s sau teks cuối, maksimal 14 s, không lấn đồ hoạ cùng hạng sau; không đủ chỗ thì bỏ + peringatan), tambah zoom `push` 1,06× khi đồ hoạ lớn vào (zoom của LLM gần đó nhường), sfx whoosh/pop/stamp/tick.
  - Né mặt: `lumedit faces <edl>` kembalikan khung đầu (bản ra, sau reframe **và** zoom) mỗi 0,25 s; mỗi đồ hoạ lấy hợp khung trong lúc tampilkan (+28 px), pilih dải trống terbesar trên/dưới mặt trong vùng aman và trên subtitle, thu nhỏ ≥ 0,5× (không vừa → bỏ + peringatan). `validateEdl` periksa lại: trong keep, ≥ 1,5 s, ≤ 1 đồ hoạ lớn bersamaan, không tràn vùng aman, không đè mặt, không đè nhau.
  - Vẽ: cùng cảnh HyperFrames của subtitle (`render(t)` thuần theo t qua `VideoScene.define`, subtitle GSAP `tl.seek(t)`), kính tối bo góc 38 px + 1 màu nhấn (`graphics.accent`), Be Vietnam Pro + Manrope (số, `tabular-nums`), vào aktifkan nảy 0,35 s, ra 0,22 s. Phần "mờ" của kính do `lumedit render` làm mờ video ngay dưới khung đồ hoạ (cùng mốc vào/ra). Bản nháp (`--draft`) vẫn render lớp đồ hoạ.
  - Sửa bằng lời pertahankan kế hoạch đồ hoạ; đồ hoạ có teks terpotong thì bỏ.

```
video ─ edit/ingest.mjs   : ffprobe đủ (xoay, VFR, HDR, start_time) + SHA-256 → proxy.mov CFR 30 fps, H.264 SDR BT.709,
                            đã xoay, GOP 1 s, tiếng PCM 48 kHz, cùng trục thời gian với nguồn (t = PTS − start_time)
      ─ lumedit analyze   : whisper large-v3 tiếng Việt (GPU) + nghe lại chỗ ntulis ngờ + canh mốc theo tiếng (AskEditor),
                            jeda hening, mặt (BlazeFace) → analysis.json
      ─ edit/planner.mjs  : Claude (Sonnet, không tool, `--tools ""`) baca lời chép đánh số + thẻ kiểu → ĐỀ XUẤT NGỮ NGHĨA
                            (bỏ khoảng teks nào, teks nhấn, zoom/sfx ở teks nào, ubah chính tả). Code periksa; salah → LLM ubah 1 vòng;
                            vẫn salah → bỏ mục hỏng. Code dựng EDL: biên cắt (+0,22 s sau teks vì whisper hay báo hết teks sớm, −0,10 s trước teks), rút lặng,
                            mật độ zoom, sfx theo zoom → edl.json (periksa bằng edit/edl.mjs)
      ─ lumedit stills    : preview.jpg (lưới 16 khung, subtitle nháp)
      ─ lumedit render    : 1 lượt: Timeline (đoạn giữ, tiếng gốc hubungkan crossfade 20 ms) + Framing (cửa sổ 9:16 theo mặt) + zoom
                            (+ subtitle PIL nếu --draft) → base.mp4; rồi NGHE LẠI bản cắt, so từng teks (lẹm/mất teks ở vết cắt)
      ─ edit/captions-hf  : subtitle bản chính = cảnh HyperFrames nền trong suốt → captions.webm (VP9 alpha)
      ─ edit/audio.mjs    : suara gốc + musik pengguna (sidechain theo suara, fade cuối) + sfx engine/audio/sfx.mjs → −14 LUFS, ≤ −1,5 dBTP
      ─ ffmpeg            : base + subtitle + tiếng → out.mp4 (1080×1920, 30 fps, H.264 + AAC)
      ─ periksa              : ffprobe ukuran/fps, đo LUFS, qc-check (AskEditor: khung đen/đứng, lặng, clipping, vùng aman…),
                            preview-final.jpg (lưới 16 khung bản ra) → result.json
```
- **EDL** (`edit/edl.schema.json`, nguồn sự thật là zod trong `edit/edl.mjs`; `node edit/edl.mjs <edl.json>` để periksa): `version`, `source` (sha256, xoay, VFR, HDR…), `proxy`, `output`, `keep[]` (đoạn giữ, detik nguồn), `removed[]` (lý do + teks bị bỏ), `reframe`, `zooms[]`, `captions{style, renderer, maxWords, position, words[], highlights[]}`, `sfx[]`, `music`, `audio{crossfadeMs: 20, keepSourceAudio}`. Mọi mốc là **detik của nguồn**.
- Mã AskEditor (MIT) chép vào `edit/askeditor/` (chỉ lõi + clean-cut/captions/qc-check); chỗ ubah tulis trong `edit/askeditor/VENDORED.md`. Python luôn jalankan với `-X utf8` (Windows cp1252 làm vỡ teks Việt). Biến: `LUMEDIT_WHISPER` (default `large-v3`), `FX_DEVICE` (`auto|cuda|cpu`; thiết bị whisper thật tulis trong log langkah analisis và `checks.whisperDevice`), `LUMREELS_ENCODER` (`auto|gpu|cpu`, default `auto`: có NVENC thì proxy, nền và langkah ghép mã hoá `h264_nvenc`, galat thì tự quay về libx264; `edit/encoder.mjs`), `LUMREELS_CAPTION_LAYER` (`png|webm|webm-fast|mov`, default `png`: chuỗi PNG RGBA, cepat hơn WebM VP9 ~30%), `EDIT_MODEL` (model Claude, default Sonnet), `LUMEDIT_PYTHON` (Python pakai để buat venv).
- Clip thử total hợp (khi belum ada clip người thật): `node edit/test/make-synth.mjs edits/_synth/synth.mp4 [--wide]` (hubungkan hình + suara sạch của vài job, chèn 1 jeda hening 1,6 s và 1 câu nói dở rồi pengulangan; tulis kèm `.truth.json`).
- **Giao diện**: tab "Edit video của bạn" cạnh "Dựng từ mẫu": kéo thả video (≤ 2 GB), pilih kiểu, musik (total hợp tersedia hoặc tải file), ô "tên riêng" (AI pakai để ubah teks máy nghe salah, ngoài các tên này chỉ ubah teks vô nghĩa jelas), ô dặn tambah, bản nháp; thanh tiến độ theo 9 langkah, video ra, **danh sách teks AI đã ubah** để penonton lại, ô ubah bằng lời + nút Render lại, các lần ubah, nhật ký. Chưa pasang `edit/setup.mjs` thì tab tampilkan lệnh pasang.
- **REST** (`edit/http.mjs`, cùng chống DNS rebinding qua Host như các route khác, tambah blokir `Origin` lạ cho lệnh tulis):
  `GET /api/edit-options` (đã pasang chưa, gaya edit, musik) · `GET /api/edits` · `POST /api/edits` multipart (`video` ≤ 2 GB, `music`?, `style`, `musicStyle`?, `content`?, `names`?, `draft`?; tulis thẳng ra `edits/<id>/source.*`, không giữ trong RAM) hoặc JSON `{path, style, music?, content?, names?, draft?}` khi panggil từ máy · `GET /api/edits/:id` (status, langkah, %, log, `fixes`, `revisions`, `checks`) · `POST /api/edits/:id/revise {instruction}` · `GET /api/edits/:id/manual` (bảng chỉnh tay) · `POST /api/edits/:id/manual` (bản vá JSON, lihat dưới) · `POST /api/edits/:id/music` (multipart `music` ≤ 200 MB → `{file, name}`) · `DELETE /api/edits/:id` (hapus hẳn; sedang berjalan → 409) · file `/edits/:id/(out.mp4|out-r<n>.mp4|preview.jpg|preview-final.jpg|edl.json)`.
  Upload: phải có `Content-Length`, ổ đĩa phải trống ≥ 5× cỡ upload (507 nếu không), mỗi lúc nhận 1 upload (429), bộ đệm multipart luôn ≤ 64 KB + 1 chunk (trước dấu phân cách đầu, đầu phần, trường teks, sau dấu selesalah; quá thì 400 và tutup kết hubungkan); galat nào setelah đã tulis file lamang hapus cả folder `edits/<id>`. Video và musik được ffprobe ngay khi buat (tidak memiliki gambar/tiếng, < 1 s, > 30 menit → 422) sebelum jalankan whisper/LLM.
- **Hàng tunggu**: mỗi lúc 1 edit jalankan trên cả máy (khoá `edits/.edit.lock` buat độc quyền `wx`, có pid; khoá của proses đã chết được hapus dưới khoá phụ `.edit.lock.break` lamang `wx`, nên 2 proses tidak dapat cùng hapus/cùng giữ). Hồ sơ `edits/<id>/job.json`: `queued → running → done | error`, `step/pct`. Mỗi lần baca job (UI, REST, MCP, CLI): job `queued/running` mà pid đã chết → tự chuyển `error` (dựng pertama kali) hoặc `done` + `reviseError` (lần ubah), kèm lý do.
- **Dọn đĩa**: xong mỗi lượt (được hay galat) hapus `proxy.mov`, `captions/lib`, `audio/` trừ `mix.wav`; giữ nguồn, `edl.json`, `out*.mp4`, `base.mp4` (nền), lớp teks (`captions-png/`), `audio/mix.wav`, `captions/index.html`, log và các JSON nhỏ (analisis, chép lời, mặt) — chỉnh tay pakai lại nền/lớp teks/bản trộn khi teks ký trong `render.sig.json` khớp. Sửa bằng lời dựng lại proxy từ nguồn (~5 s; cùng thông số nên ra benar file lama, cache teks/mặt pakai lại). Xoá hẳn: nút "Xoá bản dựng này" trên UI, `DELETE /api/edits/:id`, `node cli.mjs edit-rm <id>`.
- **Đã pasang chưa** (`setupStatus`): python trong venv + dấu `edit/.venv/.lumedit-ready.json` do setup tulis setelah import thử đủ gói, kèm danh sách file phải còn (model whisper, model mặt/người, font). Thiếu gì UI/REST/MCP báo benar cái kurang.
- **Sửa bằng lời** (`reviseEdit`): LLM baca lời chép kèm mốc detik BẢN HIỆN TẠI + đề ekspor saat ini → kembalikan đề ekspor baru, `cut_output` (detik bản saat ini, code đổi sang detik nguồn theo keep và nới mép cho trọn teks) và núm kiểu (`zoomScale`, `zoomMinGap`, `captionsMaxWords`, `musicGainDb`, `pause`, `sfxOff`). Code dựng lại EDL, render từ langkah "pratinjau". Mỗi lần ubah n ra file MỚI `out-r<n>.mp4` (Windows khoá file đang phát nên không tulis đè), bản trước pertahankan; EDL trước lần ubah n ở `versions/edl-<n>.json`; `state.json.out` = versi baru nhất. Galat giữa chừng → kembalikan `edl.json` về bản trước. LLM salah 2 vòng → báo galat, versi lama pertahankan.
- **Chỉnh tay** (`edit/manual.mjs`, `manualEdit`): không LLM. Bản vá JSON periksa chặt (khoá lạ → 400): `captions {lines: [{start, end, text}] (detik BẢN RA, *teks* = teks nhấn), highlights: bool, look: id kiểu}`, `music {source: keep|none|synth:<tên>|upload:music-up-<n>.<đuôi>, gainDb −40…0, duck: bool, fadeOut 0…10, start detik bài musik}`, `voice {gainDb −12…12}`, `sfx {on}`, `zooms {remove: [số urutan]}`, `graphics {remove: [id]}`. Chỉ dựng lại lớp cần: subtitle/look/teks nhấn → lớp teks + ghép; musik/suara/sfx → trộn tiếng + ghép (không render hình); hapus zoom/đồ hoạ → nền (không nghe lại) + ghép. Ra `out-r<n>.mp4` như ubah bằng lời, EDL trước ở `versions/edl-<n>.json`; chỉnh tay simpan ở `state.manual` và được giữ khi ubah bằng lời (dòng subtitle tay chỉ giữ khi phần cắt không đổi). Bản nháp (subtitle PIL trong nền) không ubah subtitle tay được (409).
- **CLI**: `node cli.mjs edit <video> … [--names "Lumfin, …"]`, `edit-revise <id> "<lời>"` (hoặc `--file <f>`: MCP truyền lời ubah qua file, không qua argv), `edit-rm <id>`, `edit-show <id> [--json]`, `edit-run <id>`. **MCP**: `edit_video {path, style, music?, notes?, names?, draft?}` (jalankan nền, kembalikan editId), `revise_edit {editId, instruction}`, `get_edit {editId?}`.
- **Subtitle không chồng nhau**: luật thời gian nhóm teks (giống nhau ở `captions-hf.mjs` và `lumedit.py`): hubungkan khe < 0,4 s, minimal 0,25 s nhưng không bao giờ quá điểm mulai của nhóm sau, nhóm bị ép < 0,1 s gộp vào nhóm sau; periksa `cardOverlaps` — có chồng là hentikan. (Galat lama: teks nói cepat 0,22 s bị kéo lên 0,25 s nên "TRÀ" đè "SỮA".)
- **Tốc độ subtitle HyperFrames** (đo trên 23,8 s, 80 nhóm): 1080p 61 s; `-w 10` 59 s; dựng ở 720p rồi phóng 51 s / 47 s (teks mờ hơn, chưa pakai). Hướng tăng tốc thật (để sau): chỉ chụp khung có gerakan (0,2 s đầu mỗi nhóm + khung đổi màu), giữ các khung tĩnh bằng ffmpeg.
- Giới hạn: 1 người nói, tiếng Việt; footage có musik latar to làm langkah nghe lại loại nhiều teks; reframe từ 1080p ngang phóng cửa sổ 608×1080 lên 1080×1920 (mờ hơn).

## Cắt clip panjang thành reels
Video panjang (podcast, livestream, buổi nói chuyện; tới 4 giờ; tiếng Việt hoặc Anh) → AI nghe hết, pilih các đoạn đứng riêng được, chấm điểm 0–100 kèm lý do → pengguna duyệt → mỗi đoạn dựng thành 1 **edit thường** (buka/ubah trong Studio như mọi edit). Thiết kế: `docs/design/cat-clip-dai.md`.
- **Nguồn**: path file trên máy (không chép file), link YouTube (youtube.com / youtu.be, tải bằng yt-dlp, maksimal 1080p, có tiến độ và nút Dừng; chỉ tải video pengguna có quyền pakai), hoặc unggah (≤ 20 GB). yt-dlp là phụ thuộc opsional: nút "Cài yt-dlp" trong tab, hoặc `node edit/setup.mjs --ytdlp`; panggil bằng mảng tham số (không qua shell), `--ignore-config --no-plugin-dirs --no-playlist`, periksa versi ≥ 2025.11.12 và báo khi quá 120 ngày.
- **Quét** (`longs/<id>/`): pratinjau 540p + tiếng 16 kHz trong 1 lượt ffmpeg (NVENC nếu có) → whisper large-v3 theo khối 5 menit (`words/part-NNN.json`, ngắt giữa chừng thì **Chạy tiếp** lewati khối telah selesalah) song song với quét hình 5 khung/detik (mặt, cảnh cắt, viền đen) → tách câu → AI baca từng khúc ~10 menit (≤ 3 lượt song song, có cache) kembalikan **id câu đầu/cuối** (ranh giới luôn duplikat mép câu) → khử duplikat → AI xếp hạng chung → bắt mép theo teks (đệm 0,10 s / 0,22 s, cờ `tight` khi sát câu bên cạnh) → pilih cách xử lý từng đoạn (bám mặt / lấp khung / giữ khung, subtitle, đồ hoạ, cắt jeda hening hay pertahankan lời) → ảnh nhỏ.
- **AI**: pakai penyedia đang pilih trong "Pemeriksaan mesin" (Anthropic chính chủ: Sonnet); belum dikonfigurasi, hoặc khoá ditolak (401/403), thì pakai Claude Code CLI như Edit. `LONG_LLM=auto|api|cli`, `LONG_MODEL=<id>`.
- **Duyệt**: thẻ đoạn (điểm, hạng, giờ, judul, câu buka, lý do, huy hiệu cách xử lý, peringatan), lihat đoạn trên pratinjau, dải câu quanh đoạn (klik câu để nghe, "Đầu"/"Cuối" dời mép tới câu đó, nút ← → nhích 1 teks), gaya edit riêng từng đoạn, tulis đè cách xử lý, tambah đoạn tự pilih (menit:detik), "Tìm tambah đoạn" (jalankan ulang AI với lời dặn baru, không quét lại).
- **Dựng**: "Dựng N đoạn đã pilih" hoặc "Tự dựng N đoạn điểm tertinggi"; ô "Quét xong tự dựng luôn" ở màn impor (không hentikan ở màn duyệt). Mỗi reel: cắt nguồn đoạn ±1 s (cạnh pendek ≤ 1080, HDR → SDR), buat edit với `keepRange` (chỉ giữ lời trong đoạn) + `treat`, jalankan pipeline Edit normal; dựng lần lượt, Dừng = hentikan sau reel đang dựng.
- **REST**: `GET /api/long-options`, `GET|POST /api/long-ytdlp`, `GET|POST /api/longs`, `GET|DELETE /api/longs/:id`, `GET /api/longs/:id/transcript?from=&to=`, `POST /api/longs/:id/(resume|cancel|find|build|candidates|drop-preview)`, `PATCH|DELETE /api/longs/:id/candidates/:cid` (`edit/long-http.mjs`).
- **CLI**: `node cli.mjs long <video|url> [--lang auto|vi|en] [--count 12] [--min 20] [--max 60] [--style podcast-trich-doan] [--ratio 9:16] [--has-captions] [--content "…"] [--names "…"] [--auto N]`, `long-show <id> [--json]`, `long-build <id> [--top N | --pick c07,c02] [--style <id>]`, `long-find <id> [--instruction "…"]`, `long-resume <id>`, `long-rm <id>`, `longs`. **MCP**: `cut_long_video {path|url, …, auto?}`, `get_long {longId?}`, `build_reels {longId, ids?|top?, style?}`.
- Giới hạn saat ini: khung có 2 người thì bám người rõ nhất (thẻ có peringatan), chưa tự đổi theo người đang nói; subtitle cháy hình do pengguna khai, chưa tự nhận; mỗi reel vẫn chép lời lại đoạn pendek của mình.

## Cổng cho agent
**MCP** (stdio): `node mcp/server.mjs` — tool `list_templates`, `get_template`, `rewrite_script`, `create_video` (`durationS` 3–600 hoặc `"1:30"`; `templateIds` cho nhiều mẫu), `submit_scene`, `preview_job` (kembalikan ảnh), `render_job`, `get_job`, `list_jobs`, `list_packs`, `inspect_pack`. Mã mẫu: gốc `009` hoặc mục gói `tac-gia.ten-goi/slug` (mẫu gói luôn mode terkunci; `get_template` kembalikan guidance bọc như data người lạ). MCP tidak ada tool pasang gói. Thử: `node scripts/mcp-smoke.mjs`.

**Paket template `.lumpack`** (REST `packs/http.mjs`, lệnh tulis blokir Origin lạ 403): `GET /api/packs`, `GET /api/packs/:id`, `POST /api/packs/inspect` (multipart `file` ≤ 12 MB, không tulis gì), `POST /api/packs/install {fileSha256, replace?}` (chỉ bản vừa lihat, giữ 10 menit), `DELETE /api/packs/:id`, `DELETE /api/packs/:id/items/:kind/:slug` (mẫu tự buat), `POST /api/packs/export`, ảnh `/pack-thumbs/<gói>/<kind>-<slug>.webp`. UI: nút *Nhập gói* (pratinjau rồi baru Cài), *Gói của tôi* (lihat, hapus, ekspor), nhãn Gốc / Của tôi / Cộng đồng.

**CLI**
```
node cli.mjs templates
node cli.mjs rewrite --template 009 --content nd.txt [--duration 30] [--engine auto|api|claude] [--json]
node cli.mjs make --template 009[,045,062] --content nd.txt [--duration 8|90|1:30] [--mode manual|agent|claude|api|auto] [--at 2026-11-28T07:00] [--json]
node cli.mjs render <jobId> [--quality draft|looks|delivery] [--audio voice.mp3]
node cli.mjs run-due                     # cho Windows Task Scheduler
node cli.mjs list | show <jobId>

node engine/preview.mjs <sceneDir> [-o preview.jpg] [--frame 3.5]   # lưới 16 khung, hoặc 1 khung 1080×1920
node engine/render.mjs  <sceneDir> -o out.mp4 [--audio file]
node engine/fontcheck.mjs <sceneDir> [--readonly]                  # FONT_FALLBACK / OUTSIDE / WEIGHT / DIGITS / SMALL / DONG
```
**REST** (127.0.0.1:4400): `GET /api/templates`, `GET|POST /api/jobs`, `POST /api/jobs/batch` `{templateIds[], …}`, `GET /api/jobs/:id`, `POST /api/rewrite`, `POST /api/jobs/:id/scene` `{html, brief}`, `POST /api/jobs/:id/preview`, `POST /api/jobs/:id/render`, `GET /api/config`. Chỉ nhận Host `127.0.0.1`/`localhost`.

## Cây folder
```
engine/      AUTHORING.md (contract tulis cảnh), preview.mjs, render.mjs, fontcheck.mjs, lib.mjs, setup.mjs
             runtime/scene.js (VideoScene + cầu hubungkan seek HyperFrames + __fontReport), vendor/ & fonts/ (sinh)
generator/   jobs.mjs (lõi pakai chung), rewrite.mjs (tulis lại naskah), prompt.mjs, api.mjs, claude.mjs, config.mjs
mcp/         server.mjs (MCP stdio)
server/      server.mjs, public/ (UI 1 trang, không framework)
scripts/     sync-catalog.mjs, make-thumbs.mjs, mcp-smoke.mjs, font-audit.mjs, scan-guidance-fonts.mjs, docs-shots.mjs
docs/        HUONG-DAN-KET-NOI-AGENT.md, img/
templates/   catalog.json (danh mục mẫu), GUIDANCE-SPEC.md, guidance/<id>.md, thumbs/<id>.webp (gambar mini 360×640)
             ref/<id>/, private/ (video referensi riêng của mày — không commit)
site/        build.mjs + src/ (trang giới thiệu), dist/media (video demo, pakai làm ảnh/video mẫu trong UI nếu có)
tools/       fetch_refs.py, batch-lumfin.mjs
jobs/<id>/   job.json, PROMPT.md, brief.json, scene/index.html, preview.jpg, out.mp4, log.txt (không commit)
cli.mjs
```

## Thư viện mẫu
`templates/catalog.json` liệt kê hơn 100 mẫu gaya (id, tên, nhóm faceless/ads/multi-style, genre, kỹ thuật, độ khó, có lời baca hay không). Mỗi mẫu có 1 file `templates/guidance/<id>.md` mô tả **gaya bằng teks**: palet warna, font, chất liệu, bố cục theo % khung, dòng thời gian theo detik, gaya edit bằng code, audio, câu Tự periksa. AI pembuatan adegan chỉ baca teks này, không cần lihat video nào.

Repo **không kèm video referensi**. Ví dụ trong guidance (tên quán, khẩu hiệu, giá…) là contoh trung tính chỉ để hiểu format ô konten; mọi teks trên video lấy từ konten của mày. Ảnh trong lưới mẫu của UI lấy theo urutan: poster video demo (`site/dist/media/<id>.webp`, có setelah jalankan `node site/build.mjs`) → `templates/thumbs/<id>.webp` (khung keyframe do chính LumReels dựng, tersedia trong repo nên máy vừa clone vẫn thấy ảnh) → khung video referensi riêng trên máy → poster SVG tự sinh. Video lihat thử chỉ có khi máy có demo hoặc video referensi riêng.

## Thêm mẫu baru
1. Chọn video referensi của chính mày: tự quay, tự dựng, hoặc video mày có quyền pakai. Ghi vào `templates/private/refs.json` (folder riêng, không commit): `[{"id": "106", "file": "D:/quay/mau.mp4"}]` (hoặc `"url"`).
2. `python tools/fetch_refs.py 106` (hoặc `python tools/fetch_refs.py --file D:/quay/mau.mp4 106`) → `templates/ref/106/` có video.mp4, frames/f_01..16.jpg, sheet.jpg.
3. Viết `templates/guidance/106.md` benar khuôn `templates/GUIDANCE-SPEC.md`: tả gaya bằng số đo, contoh ô konten trung tính, chỉ pakai font trong AUTHORING §4 (`node scripts/scan-guidance-fonts.mjs`) và kỹ thuật jalankan được với engine (AUTHORING §10).
4. `node scripts/sync-catalog.mjs` → tambah mẫu vào `templates/catalog.json` (tên lấy từ `title` của guidance; tự tulis tambah `blurb` 1 câu). Mẫu tự tampilkan trong UI.
5. Dựng thử 1 job `agent`, so `preview.jpg` với `ref/106/sheet.jpg`, ubah guidance chỗ AI hiểu salah.
6. Render xong, buat gambar mini cho lưới mẫu: `node scripts/make-thumbs.mjs 106 <jobId>` → `templates/thumbs/106.webp` (khung detik 5,5; đổi bằng `--at 4`, tulis đè bằng `--force`). Commit file này cùng guidance. `sync-catalog.mjs` liệt kê mẫu nào còn kurang ảnh.

## Audio
Cảnh kèm `scene/audio.json` (AUTHORING §9): engine tự total hợp musik latar + efek suara (DSP thuần JS), baca lời tiếng Việt (VieNeu, dự phòng edge-tts) hoặc tiếng Anh (Kokoro, dự phòng edge-tts), trộn −14 LUFS rồi ghép vào MP4 lúc render. Đã render rồi: `node cli.mjs audio <jobId>`. Ghép file tersedia: `render.mjs --audio file`.

Nhạc và efek suara không cần pasang gì tambah (chỉ ffmpeg). **Giọng baca là opsional**, cần Python 3.10+:
```
pip install vieneu      # suara Việt jalankan trên máy (default, ~1 GB mô hình tải pertama kali; máy yếu baca 1 câu mất 1–10 menit)
pip install kokoro soundfile   # suara Anh jalankan trên máy (Kokoro-82M, Apache-2.0, ~330 MB tải pertama kali; CPU baca 1 câu vài detik)
pip install edge-tts    # dự phòng khi belum ada VieNeu/Kokoro hoặc chúng galat (cần mạng)
```
Thiếu VieNeu thì UI tulis "Cài narasi: pip install vieneu", kurang Kokoro thì tulis "Cài suara Anh: pip install kokoro soundfile", và tự pakai edge-tts cùng bahasa, cùng giới. Kokoro không cần pasang espeak-ng riêng (gói `espeakng-loader` kèm sẵn); lần jalankan đầu tự tải mô hình từ Hugging Face và gói `en_core_web_sm`. Máy có torch lama (< 2.6) thì giữ `transformers<4.48` (`pip install "transformers>=4.40,<4.48"`), vì transformers 5 matikan torch lama và Kokoro không jalankan. `LUMREELS_PYTHON` = path python nếu không phải `python`.

Chọn audio khi buat job: `{ audio: { music: <style>|"auto"|"none", voice: <tên suara>|"auto"|"none", sfx: true|false } }` (REST `POST /api/jobs`, MCP `create_video`, CLI `make --music chill --voice "Trúc Ly" --no-sfx`). `auto` = AI pilih theo §9 guidance.
Đổi tiếng video đã dựng (không dựng lại hình): UI "Audio · đổi musik, narasi" trong mỗi video, REST `POST /api/jobs/:id/audio {music, voice, sfx}`, MCP `set_audio`, CLI `node cli.mjs audio <jobId> --music epic --voice "Ttampilkan Minh"`. `out.mp4` luôn là versi baru nhất, versi lama ở `versions/out-<n>.mp4` (+ `audio-<n>.json`), hình không tiếng ở `out.silent.mp4`. Chọn suara mà belum ada lời → AI tulis lời pendek (api → claude, như "Viết lại naskah").
**Giọng Anh** (`lang: "en"`, Kokoro): `af_heart` Heart (US, nữ, default) · `af_bella` Bella (US, nữ) · `am_michael` Michael (US, nam) · `am_fenrir` Fenrir (US, nam) · `bf_emma` Emma (UK, nữ) · `bm_george` George (UK, nam). Giọng Kokoro khác lamang nhận (`am_puck`…). Dự phòng edge-tts: `af_*` → `en-US-AvaMultilingualNeural`, `am_*` → `en-US-AndrewNeural`, `bf_*` → `en-GB-SoniaNeural`, `bm_*` → `en-GB-RyanNeural`; pilih thẳng được bằng `edge:en-US-AvaMultilingualNeural`…
Mỗi suara trong `GET /api/audio/options` có `lang: "vi"|"en"`; UI nhóm theo Tiếng Việt / English. `voice: "auto"` đoán bahasa từ konten (có teks có dấu tiếng Việt → vi, không thì en); en thì AI tulis lời baca tiếng Anh, suara default `af_heart`. Chọn suara khác bahasa với lời đang có (vd lời Việt, pilih `am_michael`) → bỏ lời lama, AI tulis lại benar bahasa suara. Lời tiếng Anh: engine tự baca số kiểu Anh (`12%` → twelve percent, `$4.99` → four dollars and ninety-nine cents, `$1.5M` → one point five million dollars, `2024` → twenty twenty-four, `1st`, `the 1990s`).
Lựa pilih + nghe thử: `GET /api/audio/options`, `GET /api/audio/preview?style=chill`, `GET /api/audio/preview?voice=Hải Đăng&text=...`, `?voice=af_heart` (câu mẫu tiếng Anh) (cache trong `engine/audio/samples/`). Nghe toàn bộ efek suara: `engine/audio/samples/sfx-all.wav` (sinh lại: `node engine/audio/samples.mjs`).
## Engine
HyperFrames (npm `hyperframes`, Apache-2.0) jalankan bằng CLI cục bộ, matikan telemetry/periksa pembaruan. Khoá render toàn máy của HyperFrames được matikan và thay bằng hàng tunggu riêng (`LUMREELS_HF_SLOTS`). Runtime `scene.js` đăng ký `window.__timelines.main` cho HyperFrames và ekspor `window.__scene.seek(t)` để dapat đổi bộ chụp nếu cần.
