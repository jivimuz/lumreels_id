# Thiết kế: potong klip panjang thành nhiều reels

Status: bản thiết kế, chưa code. Ngày 2026-12-07. Người làm theo: coder (Opus).
Đề của founder: "Tool tự lihat clip → cắt ra thành các đoạn reels + edit tambah nếu gốc chưa sẵn."

## 0. Kết luận pendek

- Thêm một loại hồ sơ baru **"long"** (`longs/<id>/`) đứng TRƯỚC pipeline Edit tampilkan có. Long chỉ làm 3 việc: quét clip panjang sekali, pilih ứng viên, xếp hàng dựng. Mỗi reel ra là **một edit normal** (`edits/<id>/`) nên Studio, ubah bằng lời, chỉnh tay pakai lại nguyên.
- Không đưa clip 2–3 giờ qua `ingest → proxy 1080p → analyze` saat ini (proxy PCM 1080p cho 3 giờ cỡ chục GB, dò mặt mọi khung ~28 menit, whisper tidak ada tiến độ và không resume). Thay bằng **pratinjau ringan 540p** pakai chung cho chép lời, quét hình và màn duyệt.
- Mỗi ứng viên được cắt ra thành một file nguồn pendek (có đệm 1 s hai đầu) rồi jalankan `editVideo` như thường, kèm 2 tham số baru: `keepRange` (bỏ teks ngoài ranh giới bằng cơ chế `exclude` sẵn có) và `treat` (quy tắc "edit tambah nếu gốc chưa sẵn").
- MVP jalankan 1 reel sesaat (khoá toàn máy sẵn có). Số đo thật trong log: 1 edit 35 s mất khoảng 2–2,5 menit, vậy 10 reels khoảng 25–35 menit.

## 1. Hiện trạng và chỗ vướng (dẫn file:dòng)

| Việc | Hiện tại | Vướng với clip panjang |
|---|---|---|
| Giới hạn panjang | `edit/jobs.mjs:94` blokir > 30 menit | Giữ nguyên cho edit thường; long có đường riêng |
| Upload | `edit/http.mjs:38` 2 GB, cần trống 5× (`:41`) | File 5–20 GB: cần impor theo path (sudah ada JSON `{path}` ở `http.mjs:239`) |
| Proxy | `edit/ingest.mjs:293–320` CFR 30, cạnh pendek 1080, tiếng PCM | 3 giờ: rất nặng đĩa và thời gian, không cần cho việc pilih đoạn |
| Chép lời | `edit/askeditor/fx/core/words.py:283` baca CẢ tiếng vào RAM, 1 lượt, `language=LANG` cố định (`:256`), không tiến độ | 3 giờ: không resume, không tiến độ; bahasa lấy từ `FX_LANG` default `vi` (`edit/env.mjs:66`) |
| Dò mặt | `face.py:207` jalankan MỌI khung, chỉ giữ mặt to nhất | Đo thật: 1 050 khung mất ~5,4 s (~195 khung/s) → 3 giờ ≈ 28 menit; không biết có mấy người |
| Người nói | `speakers.py` (ai đang nói khi 2 người trong hình) và `shots.py` (cảnh cắt) CÓ trong gói nhưng `lumedit.py:137–153` không pakai: reframe chỉ bám mặt to nhất | Podcast 2 người khung rộng sẽ bám salah người |
| Chọn đoạn | `edit/graphics.mjs:138` `selectSegments`: 1 lượt LLM, in `[i]teks` cho cả clip | 3 giờ ≈ 30–36 nghìn teks, kèm chỉ số thì terlalu panjang cho 1 lượt, CLI timeout 6 menit (`planner.mjs:17`) |
| LLM | Edit chỉ panggil Claude Code CLI (`planner.mjs:146`), chưa pakai `generator/llm.mjs` | Đề permintaan "CLI hoặc API" |
| Ngôn ngữ | `planner.mjs`, `pipeline.mjs`, `jobs.mjs` tidak ada tham số bahasa; prompt tulis cứng "tiếng Việt" | Clip tiếng Anh cần truyền `lang` xuyên suốt |
| Giữ nguyên | `pipeline.mjs:182` `keepWhole` (impor từ reel): không cắt, subtitle matikan, không zoom | Đúng khuôn cho "gốc đã edit sẵn", chỉ cần total quát hoá |
| Hàng tunggu | `jobs.mjs:160` khoá toàn máy, 1 edit sesaat; `:47` tự dọn job chết | Dùng lại nguyên cho dựng hàng loạt |

## 2. Phương án

**Đề ekspor (A): long đứng ngoài, mỗi reel là một edit thường từ file nguồn pendek.**
Ưu: pipeline 9 langkah không đổi cấu trúc; mọi tính năng Studio pakai được ngay; hỏng 1 reel không ảnh hưởng reel khác; hapus long không làm hỏng reel. Nhược: mỗi reel mã hoá tambah 1 lần (file nguồn pendek CRF 14, mất chất lượng không đáng kể) và ở MVP chép lời lại 20–60 s (đo thật 16–27 s mỗi reel, khoảng 12–18% thời gian 1 reel).

**Thay thế (B): cho pipeline Edit nhận `range` trên nguồn panjang** (proxy cắt thẳng từ nguồn, EDL giữ detik nguồn gốc). Ưu: không mã hoá tambah, không chép lời lại. Nhược: phá bất biến "proxy cùng trục thời gian với nguồn" (`ingest.mjs:3`), đụng `makeProxy`, dựng lại proxy khi ubah (`cleanupEdit` hapus proxy), `lumedit` cache theo file proxy. Rủi ro hồi quy cao trên luồng sedang berjalan tốt. Không pilih.

Tái pakai chép lời (không chép lại cho từng reel) vẫn làm được trong A, ở giai đoạn 2: tulis sẵn cache teks cạnh proxy của reel (mục 7.3).

## 3. Luồng data

```
nguồn panjang (path hoặc upload)
  └─ S1 nạp: ffprobe, teks ký cepat (cỡ + mtime + băm 1 MB đầu/cuối)                    → source.json
  └─ S2 pratinjau: 540p (cạnh pendek), CFR 30, H.264 CRF 28, GOP 2 s, AAC 96k, faststart → preview.mp4
        + tiếng 16 kHz mono s16le thô                                                    → audio.pcm (hapus sau S3)
  └─ S3 chép lời theo khối ~5 menit (cắt khối ở chỗ lặng), tự nhận bahasa              → words/part-NNN.json → transcript.json
  └─ S4 quét hình trên preview.mp4 ở 5 khung/s: maksimal 4 mặt/khung, cảnh cắt, viền đen   → visual.json
  └─ S5 pilih ứng viên: tách câu → chia khúc → LLM từng khúc → khử duplikat → LLM xếp hạng   → candidates.json
  └─ (người duyệt: chỉnh vào/ra, pilih/bỏ, kiểu, tulis đè cách xử lý)
  └─ S6 dựng: mỗi ứng viên đã pilih → cắt file nguồn pendek → createEdit + runEditJob        → edits/<id>/ (edit thường)
```

S2 không cần khoá. S3 jalankan dưới khoá toàn máy `withLock` (whisper large-v3 chiếm phần lớn 8 GB VRAM của máy; không jalankan chung với edit đang dựng). S4 jalankan song song S3 (CPU). Mỗi langkah tulis `stages.<tên>.done` vào `long.json`; jalankan ulang thì lewati langkah telah selesalah.

## 4. Module và file

### Mới
| File | Nhiệm vụ |
|---|---|
| `edit/long.mjs` | Hồ sơ long: `createLong`, `runLongScan`, `findCandidates`, `patchCandidate`, `addCandidate`, `buildReels`, `cancelBuild`, `longView`, `listLongs`, `deleteLong`, `markStaleLongs`. Ghi `long.json` kiểu atomic như `writeJob` (`jobs.mjs:33`). |
| `edit/long-scan.mjs` | S1–S4: `probeLong`, `makePreview`, `extractPcm`, panggil `lumedit scan`, gộp `transcript.json`. |
| `edit/long-select.mjs` | S5: `toSentences`, `chunkSentences`, `buildMapPrompt`, `checkMap`, `dedupe`, `buildRankPrompt`, `snapEdges`. Hàm thuần, test không cần LLM. |
| `edit/long-treat.mjs` | `decideTreat(source, visualWindow, override)` và `applyTreat(edl, treat, ing, range)`. |
| `edit/llm-text.mjs` | `callText(prompt, {log})`: pilih API (`createLLM().message`, `generator/llm.mjs:337`) khi `llmReady()`, không thì Claude Code CLI (`callClaude`). Trả `{text, usage, costUSD}`. Dùng luật pilih engine như `generator/rewrite.mjs:90`. |
| `edit/long-http.mjs` | REST `/api/longs…` và file tĩnh `/longs/<id>/…` (có Range, như `server.mjs:101`). |
| `server/public/studio/long.js` (+ CSS, khoá i18n) | Tab "Cắt clip panjang": impor → tiến độ → duyệt → dựng. |
| `edit/test/long-*.test.mjs` | Test hàm thuần (tách câu, chia khúc, khử duplikat, bắt mép, quy tắc xử lý). |

### Sửa (nhỏ, có điểm chạm rõ)
| File | Sửa |
|---|---|
| `edit/py/lumedit.py` | Lệnh baru `scan` (S3 + S4). Giai đoạn 2: `seed-words`, `textscan`. Không đổi lệnh lama. |
| `edit/pipeline.mjs` | `editVideoIn`: nhận `opts.keepRange`, `opts.treat`, `opts.lang`; simpan vào `state`; `buildEdl` panggil `applyTreat` ngay sau chỗ `keepWhole` (`:276`). `treat.cut === 'keep'` và `captions === 'off'` thì bỏ langkah LLM như nhánh `keepAll` (`:107`). |
| `edit/jobs.mjs` | `createEdit` nhận `long: {id, cand}`, `keepRange`, `treat`, `lang`; `runEditJob` truyền xuống. `editView` kembalikan `long` để Studio có link "↩ Clip panjang". |
| `edit/env.mjs` | `runLumedit(args, {env})` đã nhận `env`; tambah `FX_LANG` theo job ở mọi chỗ pipeline panggil (analyze, render, hear). Cách ít đụng nhất: pipeline giữ `const pyLang = {FX_LANG: lang}` và truyền vào `env` của từng lần panggil. |
| `edit/http.mjs` | Galat "> 30 menit" (`jobs.mjs:94`) đổi câu: gợi ý sang tab Cắt clip panjang. Gắn `handleLong` cạnh `handleEdit`. |
| `mcp/server.mjs`, `cli.mjs` | Tool và lệnh baru (mục 9). |
| `server/public/index.html` | Thêm tab `data-tab="long"`. |
| `.gitignore` | `longs/`. |

## 5. Quét clip panjang (S2–S4)

### 5.1 Bản pratinjau
`ffmpeg -i <nguồn> -vf "scale=-2:'min(540,ih)',fps=30,format=yuv420p" (ngang) | "scale='min(540,iw)':-2,…" (dọc) -c:v h264 (NVENC nếu có, `edit/encoder.mjs`) -crf/-cq 28 -g 60 -c:a aac -b:a 96k -movflags +faststart preview.mp4`, bersamaan ekspor tambah `-map 0:a:0 -ac 1 -ar 16000 -f s16le audio.pcm`. HDR: pakai lại chuỗi tonemap của `ingest.mjs:304`. Trục thời gian: như proxy (t = PTS nguồn − start_time).
Dung lượng ước tính: ~0,3 GB/giờ preview + 115 MB/giờ pcm. Tốc độ: CHƯA XÁC MINH (phụ thuộc giải kode sumber; kỳ vọng 10–20× thời gian thật với 1080p H.264).

### 5.2 `lumedit scan`
```
python lumedit.py scan <preview.mp4> --pcm audio.pcm --out-dir <longs/id> --lang auto|vi|en [--block 300]
  @progress {"step":"lang","lang":"vi","prob":0.97}
  @progress {"step":"words","done":7,"total":36,"sec":2100}
  @progress {"step":"visual","pct":40}
  @result  {"ok":true,"lang":"vi","words":31240,"blocks":36,"seconds":{...},"device":"cuda float16"}
```
- **Ngôn ngữ**: `--lang auto` → nghe 3 mẫu 30 s (đầu, 1/3, 2/3) bằng `detect_language` của faster-whisper, lấy đa số; chỉ nhận `vi`/`en`, khác thì báo galat rõ. Sau đó atur `words.LANG` cho cả proses (prompt, câu bịa, từ đệm theo bahasa sudah ada trong `words.py:44`).
- **Chép lời theo khối**: `np.memmap` file pcm (không nạp cả vào RAM), khối danh nghĩa 300 s, mép khối dời tới chỗ năng lượng terendah trong ±10 s. Mỗi khối panggil `words._hear(engine, samples)` (`words.py:278`), cộng offset, tulis `words/part-NNN.json`. Khối sudah ada file thì lewati (resume). Không làm "nghe lần hai" ở đây: việc đó pipeline của từng reel tự làm trên đoạn pendek.
- **Quét hình** (5 khung/s qua `ffmpeg -vf fps=5` baca ống): mediapipe FaceDetector lấy maksimal 4 mặt/khung; chênh lệch khung liên tiếp để cari cảnh cắt (ý tưởng của `shots.py`, ở 5 khung/s); `cropdetect` lấy mẫu để biết viền đen/khung dọc lồng trong ngang.
Tốc độ whisper cho clip panjang: CHƯA XÁC MINH. Log tampilkan có chỉ đo clip 35 s (16–27 s, gồm cả nạp model). Cần spike S1 (mục 12).

### 5.3 `transcript.json`
```json
{ "version": 1, "lang": "vi", "model": "large-v3:vi", "duration": 9423.1,
  "words": [ { "i": 0, "w": "Xin", "s": 12.34, "e": 12.52, "p": 0.98 } ],
  "sentences": [ { "id": 0, "from": 0, "to": 11, "s": 12.34, "e": 16.90, "pauseAfter": 0.62, "text": "Xin chào…" } ] }
```
Tách câu (`toSentences`, code, không LLM): kết câu khi teks có dấu `. ? !`, hoặc lặng sau ≥ 0,6 s, hoặc đủ 28 teks thì ngắt ở chỗ lặng terpanjang gần đó.

### 5.4 `visual.json`
```json
{ "version": 1, "fps": 5, "frame": [960, 540], "contentBox": [0, 0, 960, 540],
  "faces": [ [12.4, [[x, y, w, h, score], …]] ],
  "shots": [0, 41.2, 55.0],
  "sourceCaptions": { "value": null, "score": null, "by": null, "band": null } }
```

## 6. Chọn ứng viên (S5)

### 6.1 Chiến lược cho transcript rất panjang
1. **Câu, không phải teks.** LLM baca dòng `S412 (1:02:05) konten câu` và kembalikan về **id câu đầu/cuối**. Ranh giới vì thế luôn duplikat mép câu; không bao giờ cụt teks do LLM.
2. **Chia khúc** (`chunkSentences`): ~10 menit lời nói mỗi khúc, chồng 60 s, mép khúc ở chỗ lặng terpanjang. Clip ≤ 12 menit: 1 khúc.
3. **Map** (mỗi khúc 1 lượt, jalankan song song maksimal 3): kembalikan maksimal 4 ứng viên/khúc. Đầu vào có lời dặn pengguna, tên riêng, panjang min/max, bahasa konten, phần "Chọn đoạn" của thẻ kiểu (`style.guide` đoạn đầu, như `graphics.mjs:79`). Kết quả simpan `llm/map-NN.json`; khúc sudah ada file thì không panggil lại.
4. **Kiểm bằng code** (`checkMap`, khuôn 2 vòng báo galat như `selectSegments`): id hợp lệ, durasi NÓI (`speechSeconds`, `graphics.mjs:50`) trong [min, max × 1,25], câu buka không phải pertanyaan của người dẫn nếu thẻ kiểu cấm.
5. **Khử duplikat** (`dedupe`, code): hai ứng viên chồng thời gian IoU > 0,5 giữ điểm cao hơn; chồng 0,2–0,5 thì giữ cả hai nhưng tandai `overlaps`; duplikat konten ở vùng chồng khúc lamang rơi vào luật này.
6. **Rank** (1 lượt): đưa toàn văn các ứng viên tersisa (≤ 40) → điểm chung 0–100 đã cân giữa các khúc, loại ý lặp, đa dạng chủ đề, tulis lại judul và câu buka theo bahasa konten. Trả về N theo `params.count`, phần tersisa giữ ở `items` với `picked: false` để pengguna lấy tambah không tốn token.
7. **Bắt mép** (`snapEdges`, code): `start` = đầu teks đầu − 0,10 s, `end` = cuối teks cuối + 0,22 s (hằng số `LEAD`/`TAIL` của `planner.mjs:299`). Ghi `edges.in.pause`, `edges.out.pause`; lặng trước < 0,15 s hoặc sau < 0,25 s thì gắn cờ `tight` để UI peringatan. Việc cắt akurat ở chỗ ngắt suara thật do `compileEdl` của reel làm (theo đường bao âm, sudah ada).

Prompt map permintaan JSON:
```json
{ "candidates": [ { "from": 412, "to": 431, "hook": 412, "title": "…", "why": "…", "topic": "…",
    "scores": { "hook": 9, "standalone": 8, "payoff": 8, "emotion": 7 } } ] }
```
Tiêu chí tulis trong prompt: 3 detik đầu là nhận định kuat/câu gây tò mò của chính người nói; nghe riêng vẫn hiểu (không "như tôi vừa nói", không đại từ treo); có chốt; không phải quảng cáo kênh, chào tanya, baca bình luận.

### 6.2 Token ước tính (CHƯA XÁC MINH, cần đếm thật ở spike S1)
Tiếng Việt nói ~170–200 âm tiết/menit, khoảng 1,5–2 token/âm tiết → **~20–25 nghìn token/giờ** lời chép, cộng ~4 token/câu cho id và giờ.

| Clip | Lượt panggil | Token vào | Token ra |
|---|---|---|---|
| 30 menit | 3 map + 1 rank | ~25 nghìn | ~5 nghìn |
| 1 giờ | 7 map + 1 rank | ~50 nghìn | ~8 nghìn |
| 3 giờ | 20 map + 1 rank | ~130 nghìn | ~20 nghìn |

Tiếng Anh khoảng một nửa. Dựng từng reel vẫn tốn như 1 edit thường (đề ekspor cắt + đồ hoạ, 1–3 lượt). `candidates.json.usage` tulis số thật; qua CLI lấy `total_cost_usd` (`planner.mjs:168`), qua API pakai `createLLM().cost()` (kembalikan null khi tidak diketahui giá, không đoán).

### 6.3 `candidates.json`
```json
{ "version": 1, "long": "L261207-ab12",
  "params": { "minSec": 20, "maxSec": 60, "count": 12, "lang": "vi", "engine": "cli", "model": "…" },
  "usage": { "calls": 21, "inputTokens": 128400, "outputTokens": 19800, "costUSD": null },
  "items": [ {
    "id": "c07", "rank": 1, "score": 86, "scores": { "hook": 9, "standalone": 8, "payoff": 8, "emotion": 7 },
    "title": "Đừng mua nhà trước 30 tuổi", "hook": "Câu buka nguyên văn…", "why": "…", "topic": "…",
    "sent": [412, 431], "words": [5120, 5388],
    "start": 3725.42, "end": 3771.90, "seconds": 46.5, "speechSeconds": 41.2,
    "edges": { "in": { "pause": 0.62, "tight": false }, "out": { "pause": 0.48, "tight": false } },
    "origin": "llm", "chunk": 6, "overlaps": [], "edited": false,
    "visual": { "layout": "two", "faces": 2, "faceShare": 0.93, "faceHeight": 0.21, "shotsPerMin": 0,
                "captions": { "value": false, "score": 0.08, "by": "source" } },
    "treat": { "reframe": "face", "captions": "on", "graphics": "on", "zoom": "on", "cut": "tidy",
               "why": ["ngang 16:9 → 9:16 bám mặt", "belum ada subtitle"] },
    "override": {}, "style": null, "picked": true,
    "reel": { "editId": null, "status": null }
  } ] }
```
`origin`: `llm` hoặc `manual` (pengguna tự quét pilih câu). `style: null` = pakai kiểu chung. `treat` = máy quyết; `override` = pengguna tulis đè từng trường; giá trị pakai khi dựng = `{...treat, ...override}`.

## 7. "Edit tambah nếu gốc chưa sẵn"

### 7.1 Bảng quyết định (`decideTreat`), tính cho từng ứng viên trên cửa sổ [start, end] của `visual.json`

| Điều kiện (xét từ trên xuống) | reframe | captions | graphics | zoom | cut |
|---|---|---|---|---|---|
| Gốc sudah ada subtitle cháy hình, rasio đã benar khung ra | none | off | off | off | keep |
| Gốc sudah ada subtitle cháy hình, rasio khác khung ra | fill | off | off | off | keep |
| Tỉ lệ đã benar khung ra, chưa subtitle | none | on | on | on | tidy |
| Tidak ada mặt (`faceShare < 0,2`) hoặc mặt nhỏ (`faceHeight < 0,12`: quay layar + webcam góc) | fill | on | on | off | tidy |
| 1 người, hoặc nhiều máy quay mỗi cảnh 1 người | face | on | on | on | tidy |
| 2+ người cùng khung rộng | face (MVP, kèm cờ `multi`) → speaker (giai đoạn 3) | on | on | on | tidy |

- `keep` = chỉ cắt benar vào/ra + chusembunyikan âm −14 LUFS, không cắt keraguan di dalam (cắt trong sẽ làm subtitle cháy hình nhảy), không LLM.
- `fill` = cả hình atur trên nền mờ của chính nó, sudah ada trong `framing.plan` (`mode="fill"`) và EDL (`edl.schema.json:238`). Dùng khi cắt theo mặt sẽ xén mất subtitle hoặc konten layar.
- Zoom matikan khi có subtitle cháy hình (zoom xén teks) và khi tidak ada mặt.
- Cờ `multi`: UI tampilkan "2 người trong khung, máy bám mặt to nhất" để pengguna lihat lại hoặc đổi sang `fill`.

### 7.2 Phát tampilkan "sudah ada subtitle cháy hình"

Đề ekspor theo giai đoạn:
- **MVP: mức nguồn, pengguna konfirmasi.** Ô pilih khi impor: "Clip gốc sudah ada subtitle trên hình? Chưa / Có rồi". Với 1 clip panjang, subtitle cháy hình gần như luôn đồng nhất cả clip, nên 1 pertanyaan benar hơn 1 bộ dò chưa hiệu chỉnh. Mọi ứng viên berlebih hưởng (`captions.by = "user"`), tulis đè được từng đoạn ở màn duyệt (có bingkai để nhìn).
- **Giai đoạn 2: máy tự nhìn (`lumedit textscan`), jalankan tại máy, không kirim bingkai ra ngoài.** Dò VÙNG CHỮ (text detection, không cần baca teks nên không phụ thuộc tiếng Việt) bằng model DBNet ONNX qua `onnxruntime` (sudah ada trong venv), 1 khung/s trong cửa sổ ứng viên. Coi là subtitle khi: có hộp teks ở cùng một dải ngang (tâm dọc lệch ≤ 6% chiều cao) trong ≥ 50% khung có tiếng nói, bề rộng hộp đổi theo thời gian, và vắng ở khung lặng. Hộp teks đứng yên ≥ 90% khung = logo/judul cố định, không phải subtitle (tulis lại posisi để subtitle của mình né, giai đoạn 3). Điểm 0–1; ≥ 0,6 = có, ≤ 0,3 = không, giữa thì tanya LLM nhìn (dưới).
- **Thay thế / bổ trợ: cho LLM nhìn 1 ảnh ghép 3 khung của ứng viên** (qua API có `vision`, `generator/llm.mjs:305`). Rẻ (~0,5–1 nghìn token/ảnh) và menjawab được cả "đã edit bagus chưa", nhưng: bingkai rời máy, penyedia `vision: false` không pakai được, và đường Claude Code CLI với ảnh CHƯA XÁC MINH (`callClaude` đang matikan hết tool). Vì vậy chỉ pakai cho vùng điểm lưng chừng và chỉ khi engine hỗ trợ.

"Đã dọc bagus" không cần dò riêng: rasio benar khung + có subtitle → hàng 1 của bảng (chỉ cắt + chusembunyikan âm, không chồng subtitle).

### 7.3 Vào pipeline thế nào (đoạn mấu chốt)
```js
// edit/long-treat.mjs
/** treat: {reframe:'face'|'fill'|'none', captions:'on'|'off', graphics, zoom, cut:'tidy'|'keep'}; range: {start,end} detik trên file nguồn pendek */
export function applyTreat(edl, treat, ing, range) {
  const e = { ...edl };
  if (treat.reframe) e.reframe = { mode: treat.reframe };
  if (treat.captions === 'off') { e.captions = { ...e.captions, off: true }; e.hookText = null; e.quote = null; }
  if (treat.graphics === 'off') e.graphics = [];
  if (treat.zoom === 'off') e.zooms = [];
  if (treat.cut === 'keep') {
    const a = Math.max(0, range.start - 0.10); const b = Math.min(ing.source.duration, range.end + 0.22);
    e.keep = [{ start: +a.toFixed(3), end: +b.toFixed(3) }]; e.removed = []; e.hook = null; e.sfx = [];
  }
  return e;
}
```
- `state.treat` và `state.keepRange` phải simpan trong `state.json` vì `buildEdl` jalankan ulang ở mỗi lần ubah bằng lời/chỉnh tay (như `state.keepAll` tampilkan nay).
- `keepRange` (khi `cut: 'tidy'`): sau langkah analisis, mọi teks có tâm ngoài `[start, end]` đưa vào `state.exclude`; `propose` và `compileEdl` đã hiểu `exclude` (`pipeline.mjs:117`, `:273`). Không panggil `selectSegments` (`target = null`).
- Không pakai lại cờ `keepAll`: nó mang nghĩa "impor từ reel" ở Studio (`jobs.mjs:309`).
- **Tái pakai chép lời (giai đoạn 2)**: cache teks hợp lệ khi khớp `version`, `model`, `bytes` của file (`words.py:153`). Lệnh `lumedit seed-words <proxy.mov> --from transcript.json --offset <t0> --end <t1>` tulis `<proxy>.words.json` benar khuôn (teks thô đã trừ offset) ngay sau langkah nạp, trước `analyze`. `Clip.words` sẽ baca cache, không jalankan whisper. Dò mặt từng khung của reel vẫn jalankan trên proxy pendek (≈ 9 s cho 60 s, cần cho reframe mượt).

### 7.4 Nhiều người nói (giai đoạn 3)
Thêm `reframe.mode = "speaker"`: trong `lumedit.build` (`lumedit.py:150`) panggil `speakers.find/people/talk` rồi truyền `faces=` và `cuts=` vào `framing_mod.plan` (tham số sudah ada, `framing.py:370`). Khi `speakers` báo không phân biệt được thì rơi về mặt to nhất (hành vi gói đã mô tả). Cần tambah `"speaker"` vào enum của `edl.schema.json`. Phương án hình khác (xếp 2 người trên/dưới) là quyết định của founder (mục 13).

## 8. Màn duyệt

Tab baru **"Cắt clip panjang"** (`#long`, hồ sơ `#long/<id>`), 4 status trên cùng một trang:
1. **Nhập**: kéo thả hoặc dán path file trên máy (không chép file); bahasa (Tự nhận / Việt / Anh); panjang reel (thanh kép min–max, default 20–60 s); số reel muốn có (default 12); gaya edit chung (default `podcast-trich-doan`); khung ra; "Clip gốc sudah ada subtitle?"; lời dặn; tên riêng. Hiện ước tính thời gian và ukuran sebelum klik.
2. **Đang quét**: thanh 4 langkah (pratinjau → chép lời → quét hình → pilih đoạn) với phần trăm; tutup tab được, buka ulang vẫn thấy.
3. **Duyệt**: trái là danh sách thẻ ứng viên (điểm, judul, câu buka, lý do, panjang, huy hiệu cách xử lý, ô pilih); phải là trình phát `preview.mp4` jalankan lặp benar [vào, ra] (`#t=`) kèm dải câu quanh đoạn. Bấm vào mép câu để dời điểm vào/ra (bắt theo câu); phím `[` `]` nhích ±0,1 s (bắt theo teks terbaru, không cho cắt giữa teks). Mỗi thẻ: đổi gaya edit riêng, tulis đè Khung (Otomatis / Bám mặt / Cả hình / Giữ nguyên) và Subtitle (Otomatis / Thêm / Không). "Thêm đoạn": quét pilih câu trong lời chép. "Tìm tambah": jalankan ulang rank/map với lời dặn baru, không quét lại.
4. **Dựng**: hàng đợi từng reel (tunggu / đang dựng + langkah / xong + nút "Mở trong Studio" / galat + "Dựng lại"), nút "Dừng sau reel này".

Sửa điểm vào/ra đi qua `PATCH`, server jalankan `snapEdges` và kembalikan cờ peringatan; client không tự tính.

## 9. Dựng hàng loạt (S6)

- `buildReels(id, {ids})`: với từng ứng viên theo urutan `rank`:
  1. Cắt nguồn: `ffmpeg -ss <start−1> -i <nguồn> -t <dur+2>` mã hoá lại H.264 CRF 14 (NVENC nếu có) + AAC 256k → `edits/<editId>/source.mp4`. Mã hoá lại để cắt benar khung, không lệ thuộc keyframe.
  2. `createEdit({video, style, ratio, content, names, long:{id,cand}, keepRange:{start:1, end:1+dur}, treat, lang, sourceName: "<judul> · <tên clip>"})`.
  3. `await runEditJob(editId)` (tự tunggu khoá toàn máy), tulis `reel.status`.
- **Song song**: MVP = 1. Lý do: máy 8 GB VRAM (whisper + NVENC), langkah nặng nhất là subtitle HyperFrames (đo thật 36–100 s cho 35 s) ăn CPU; khoá saat ini là toàn máy cho mọi proses (server, CLI, MCP). Tách khoá GPU/CPU để jalankan 2 luồng chỉ làm khi đã đo được lợi ích (giai đoạn 3).
- **Resume**: `long.json.build` giữ `queue/current/done/failed`. Server khởi động panggil `markStaleLongs()` (như `markStaleEdits`): long đang `scanning`/`building` mà pid chết → `interrupted`. "Tiếp tục" jalankan ulang benar langkah dang dở: quét lewati langkah/khối telah selesalah; dựng lewati reel `done`, reel dở thì `runEditJob` lại (edit đã tersedia cơ chế "Dựng lại").
- **Đĩa**: periksa sebelum quét: trống ≥ 0,45 GB × số giờ + 2 GB. Kiểm sebelum dựng: trống ≥ số reel × 0,4 GB + 2 GB (đo thật: 1 edit sau dọn còn 100–130 MB, cộng file nguồn pendek và đỉnh lúc đang dựng). Không đủ thì từ chối với con số cụ thể (mã 507 như `http.mjs:199`). `audio.pcm` hapus sau S3. Xoá long không hapus reel; có nút "Xoá pratinjau" để lấy lại chỗ khi đã dựng xong (mất khả năng duyệt tambah).
- **Huỷ**: `cancel` atur cờ, hentikan sau reel sedang berjalan (không giết giữa chừng).

## 10. Tích hợp

### 10.1 Thư mục data
```
longs/<id>/            id: L<yymmddhhmmss>-<4 hex>
  long.json            hồ sơ + tiến độ (mục 10.2)
  source.json          ffprobe + teks ký
  preview.mp4          540p, pakai cho quét và màn duyệt
  words/part-NNN.json  chép lời từng khối (resume)
  transcript.json      teks + câu
  visual.json          mặt, cảnh cắt, khung konten
  llm/map-NN.json, llm/rank.json
  candidates.json
  thumbs/<cid>.jpg
  log.txt
edits/<editId>/        mỗi reel: edit thường + source.mp4; job.json có "long": {"id","cand"}
```

### 10.2 `long.json`
```json
{ "id": "L261207153012-ab12", "status": "scanning", "stage": "transcribe", "pct": 41, "note": "khối 15/36",
  "source": { "file": "D:/video/podcast-42.mp4", "name": "podcast-42.mp4", "bytes": 8123456789, "sig": "…",
              "duration": 9423.1, "width": 1920, "height": 1080, "fps": 29.97, "uploaded": false },
  "lang": { "want": "auto", "detected": "vi", "prob": 0.97 },
  "params": { "minSec": 20, "maxSec": 60, "count": 12, "style": "podcast-trich-doan", "ratio": "9:16",
              "sourceCaptions": "no", "content": "", "names": [] },
  "stages": { "preview": { "done": true, "seconds": 612 }, "transcribe": { "done": false, "blocks": 36, "blocksDone": 14 },
              "visual": { "done": true }, "select": { "done": false } },
  "build": { "queue": [], "current": null, "done": [], "failed": [], "cancel": false },
  "pid": 1234, "createdAt": "…", "updatedAt": "…", "error": null }
```
`status`: `queued | scanning | ready | building | done | interrupted | error`.

### 10.3 REST (cùng lớp blokir Origin như `/api/edits`)
| Lệnh | Việc |
|---|---|
| `POST /api/longs` | multipart `video` hoặc JSON `{path}`; trường: `lang, minSec, maxSec, count, style, ratio, sourceCaptions, content, names` → 202 hồ sơ, mulai quét |
| `GET /api/longs`, `GET /api/longs/:id` | danh sách; hồ sơ + tiến độ + ứng viên + status từng reel |
| `POST /api/longs/:id/resume` | jalankan tiếp setelah bị ngắt |
| `POST /api/longs/:id/find` | `{count?, minSec?, maxSec?, instruction?}` pilih lại, không quét lại |
| `POST /api/longs/:id/candidates` | `{start, end}` tambah đoạn tay → ứng viên đã bắt mép |
| `PATCH /api/longs/:id/candidates/:cid` | `{start?, end?, picked?, style?, title?, override?}` → ứng viên baru + peringatan |
| `POST /api/longs/:id/build` | `{ids?: [], top?: N, style?, ratio?}` → 202, vào hàng |
| `POST /api/longs/:id/cancel` | hentikan sau reel sedang berjalan |
| `DELETE /api/longs/:id` | hapus hồ sơ long (409 nếu sedang berjalan); không hapus reel |
| `GET /longs/:id/preview.mp4`, `/thumbs/*.jpg` | tĩnh, có Range |

Kiểm đầu vào: `id`/`cid` theo regex, `path` phải là file có đuôi trong `VIDEO_EXT`, `minSec` 10–120, `maxSec` 15–180 và > min, `count` 1–40; panjang maksimal 4 giờ. Upload cho long: trần 20 GB, cần trống ≥ 1,3× (không phải 5×, vì không dựng proxy lengkap).

### 10.4 CLI
```
node cli.mjs long <video> [--lang auto|vi|en] [--count 12] [--min 20] [--max 60] [--style <id>] [--ratio 9:16] [--has-captions] [--content "…"] [--names "…"]
node cli.mjs long-show <id>                 # bảng ứng viên: hạng, điểm, giờ, panjang, judul, cách xử lý
node cli.mjs long-build <id> [--top 8 | --pick c07,c02] [--style <id>]
node cli.mjs long-resume <id> · long-rm <id>
```

### 10.5 MCP
- `cut_long_video` `{path, lang?, count?, minSec?, maxSec?, style?, ratio?, hasCaptions?, content?, names?}` → `{id}` (jalankan nền).
- `get_long` `{id}` → status, tiến độ, ứng viên (rút gọn: id, điểm, giờ, judul, câu buka, treat), reel đã dựng.
- `build_reels` `{id, picks?: [{cand, start?, end?, style?, override?}], top?}` → danh sách `editId`; pantau bằng `get_edit` sẵn có.

## 11. Các langkah triển khai

Mỗi langkah tự jalankan được và có periksa chứng riêng; không langkah nào đổi hành vi edit thường.

**Giai đoạn 0 — spike (nửa ngày, không vào produk)**
- S1: quét 1 clip 60 menit thật: thời gian pratinjau, whisper theo khối, quét hình; đếm token map/rank thật. Điền lại các ô CHƯA XÁC MINH.
- S2: thử `seed-words` trên 1 đoạn 45 s: cache có được nhận, hasil cắt có khớp bản chép lại không.

**Giai đoạn 1 — MVP (tiếng Việt, 1 người hoặc đa máy quay, pengguna khai subtitle)**
1. `lumedit scan` + `edit/long-scan.mjs` + `long.json` + CLI `long` chỉ tới `transcript.json`/`visual.json`. Xong khi: clip 60 menit quét hết, ngắt giữa chừng rồi `long-resume` jalankan tiếp không chép lại khối telah selesalah.
2. `edit/long-select.mjs` + `edit/llm-text.mjs` + `long-show`. Xong khi: test hàm thuần xanh; clip thật ra ≥ 10 ứng viên, 100% ranh giới duplikat mép câu.
3. `keepRange` + `treat` trong pipeline/jobs + `long-build`. Xong khi: reel dựng ra buka được trong Studio, ubah bằng lời vẫn giữ `treat`; test hồi quy edit thường không đổi.
4. REST + tab UI (impor, tiến độ, duyệt, dựng). 
5. MCP + dokumentasi (`README`, `docs/CHI-TIET.md`).

**Giai đoạn 2 — tự nhìn và tiết kiệm**
- `textscan` (tự phát tampilkan subtitle cháy hình, theo từng ứng viên).
- `seed-words` (không chép lời lại từng reel).
- Tiếng Anh trọn luồng: truyền `lang` vào prompt cắt/đồ hoạ, format số (`numbers.mjs` đang là kiểu Việt), periksa 3 thẻ kiểu chính với clip Anh.
- Kiểm mép sau dựng: nghe lại 1,5 s đầu và cuối `out.mp4` (`lumedit hear`), so 2 teks đầu/cuối với ứng viên → `checks.edges`.

**Giai đoạn 3 — nhiều người, cepat hơn**
- `reframe: speaker` (mục 7.4). Subtitle né logo/teks cố định. Chạy 2 luồng nếu đo thấy lợi. LLM nhìn ảnh cho vùng lưng chừng.

## 12. Rủi ro và cách thử

| Rủi ro | Mức | Giảm thiểu / quay lui |
|---|---|---|
| Whisper clip panjang lambat hơn dự tính hoặc trôi mốc giờ | Cao (chưa đo) | Spike S1 sebelum code; khối 5 menit có tiến độ + resume; mốc giờ mỗi khối tính từ offset khối nên không cộng dồn salah số |
| RAM khi baca tiếng 3 giờ | Trung bình | `np.memmap` pcm, không pakai `video.read_audio` cho cả clip |
| LLM pilih đoạn nhạt hoặc duplikat ý | Trung bình | Điểm thành phần + lý do tampilkan ra cho người duyệt; rank chung; giữ ứng viên dự bị; "Tìm tambah" với lời dặn |
| Cụt teks ở mép | Trung bình | LLM chỉ kembalikan id câu; đệm 1 s + `exclude` để `compileEdl` cắt theo đường bao âm; cờ `tight`; periksa mép giai đoạn 2 |
| Bám salah người khi 2 người cùng khung | Trung bình (MVP chấp nhận) | Cờ `multi` + nút đổi sang "Cả hình"; giai đoạn 3 làm `speaker` |
| Khai salah "sudah ada subtitle" → chồng subtitle hoặc kurang subtitle | Thấp | Ghi đè từng đoạn có bingkai để nhìn; reel đã dựng aktifkan/matikan subtitle được trong Studio |
| Đầy đĩa giữa lô | Trung bình | Kiểm trước theo công thức; hentikan lô với galat rõ, reel telah selesalah pertahankan |
| Tranh GPU với edit sedang berjalan | Trung bình | S3 jalankan dưới `withLock`; dựng reel đã pakai khoá sẵn |
| Lời chép chứa câu lệnh lừa LLM | Thấp | Kết quả LLM chỉ được pakai sau `checkMap` (id trong khoảng, số hợp lệ); judul hiển thị như huruf kecil (không chèn HTML) |
| Dữ liệu rời máy | Ghi nhận | Chỉ lời chép kirim tới penyedia AI đang pilih (như edit tampilkan nay); bingkai không rời máy ở MVP và giai đoạn 2 |
| Hồi quy edit thường | Thấp | Tham số baru đều opsional, default matikan; jalankan ulang `edit/test` + 1 edit mẫu trước/sau |

Quay lui: tính năng nằm sau tab và route riêng; hapus = bỏ tab + route. Ba tham số baru của pipeline vô hại khi không truyền.

**Clip thử (cần founder đưa file; repo tampilkan chỉ có clip 35 s):**
1. Podcast Việt 2 người, ngang 1080p, 60–90 menit (khung rộng + đa máy quay).
2. Livestream bán hàng dọc 2 giờ, ồn, chưa subtitle.
3. Video YouTube tiếng Anh 20 menit, sudah ada subtitle cháy hình và b-roll.
4. Quay layar panduan 45 menit có webcam góc.
5. File nặng: 3 giờ, HEVC 4K hoặc MKV quay OBS (VFR).

**Tiêu chí "xong" MVP:**
- Clip 1 (60 menit) từ lúc impor tới có ứng viên: không cần người can thiệp; ngắt 1 lần giữa chừng vẫn jalankan tiếp được.
- ≥ 10 ứng viên; người duyệt chấm ≥ 6/10 "đăng được setelah chỉnh ringan"; 0 ứng viên duplikat nhau > 50% thời gian.
- 10/10 reel dựng xong buka được trong Studio; nghe đầu và cuối không cụt teks ở ≥ 9/10.
- Clip 3 khai "sudah ada subtitle": reel ra tidak ada lớp subtitle của mình, âm lượng −14 LUFS ±1.
- Clip 5: quét xong, RAM proses Python < 4 GB, không đầy đĩa bất ngờ.
- `edit/test` tampilkan có vẫn xanh.

## 13. Quyết định cần founder chốt

1. **Nguồn từ link YouTube**: MVP chỉ nhận file trên máy (pengguna tự tải). Có muốn dán link để tool tự tải không? (tambah phụ thuộc yt-dlp, rủi ro điều khoản nền tảng và bản quyền konten người khác).
2. **Có mode otomatis hoàn toàn không**: default thiết kế là hentikan ở màn duyệt. Thêm pilihan "tự dựng N đoạn điểm tertinggi, không cần duyệt" (tốn thời gian dựng cho đoạn dapat bị bỏ)?
3. **Khung rộng 2 người**: giai đoạn 3 làm kiểu "cắt qua lại theo người đang nói" (sudah ada nền trong gói) hay kiểu "xếp 2 người trên/dưới" (phải tulis tambah phần dựng hình)?

## 14. Số đo thật (7/12/2026, máy RTX 3070 Ti + NVENC, Windows)

Clip thử 60,4 menit: ghép 6 lần `_final/27-thu-giong/drive/rog-astral.mp4` (4K 3840×2160, HDR, tiếng Việt, 1 người nói; 10,2 GB). Vì là 1 clip lặp 6 lần nên lời duplikat nhau: pakai để đo kecepatan và thử khử duplikat, không pakai để chấm chất lượng pilih đoạn.

**Quét (S1–S4), clip 60,4 menit**

| Bước | Spike | Chạy thật trong produk |
|---|---|---|
| Bản pratinjau 540p + pcm 16 kHz (1 lượt ffmpeg, NVENC, tonemap HDR) | 186 s (~19× thời gian thật) | 204,6 s; preview 469 MB, pcm 116 MB |
| Chép lời whisper large-v3 (cuda float16), 12 khối × 5 menit | 324 s (nạp model 7,4 s, ~25 s/khối); 12 744 teks, nhận ra `vi` 0,996 | ngắt bằng cách giết proses ở khối 11/12 → `long-resume`: chỉ chép khối tersisa + gộp, **34,6 s**; 11 khối telah selesalah không chép lại |
| Quét hình 5 khung/s (jalankan song song với chép lời) | 42,3 s; 18 110 khung, 10 098 có mặt, 265 cảnh cắt | 44,7 s |
| Tách câu | — | 1 066 câu |
| Chọn đoạn (map 7 khúc + 1 lượt xếp hạng) | — | **83,5 s**, 8 lượt AI, **91 969 token vào / 14 349 token ra** (Sonnet qua Claude Code CLI; CLI báo tương đương $0,49) → 18 ứng viên |
| Tổng từ lúc impor tới màn duyệt | — | ~10,5 menit (≈ 205 + 325 + 84 s) |

Bộ xếp hạng tự nhận ra lời lặp: các bản duplikat bị hạ điểm và tulis lý do "Lặp ý với c14" (hạng 1 điểm 88, bản duplikat 30–50). 100% ranh giới duplikat mép câu (LLM chỉ kembalikan id câu).

**Dựng reel (S6)**, 9:16, kiểu `podcast-trich-doan`, khung "bám mặt":

| Reel | Đoạn | Dài bản ra | Cắt nguồn | Dựng (pipeline Edit) | Tổng |
|---|---|---|---|---|---|
| c14 (hạng 1, 88 điểm) | 39:16–39:50 | 33,5 s | 6,2 s | 300,3 s (analisis 60 s, LLM lập EDL 24 s, render nền 49 s, subtitle 98,5 s, periksa 25,8 s) | 306,5 s |
| c19 (hạng 2, 82 điểm) | 58:19–59:04 | 43,8 s | 6,6 s | 450 s (jalankan bersamaan với quét clip khác nên lambat hơn) | 456,6 s |

Ra `edits/261207212935-883f/out.mp4` và `edits/261207213442-1262/out.mp4` (1080×1920), buka được trong Studio, nút "về" của Studio quay lại benar hồ sơ clip panjang.

**Mode tự dựng** (`node cli.mjs long "test/VGA ngáo giá.mp4" --count 4 --auto 2`, clip 5,5 menit): preview 43 s, quét hình 7,7 s, chép lời 99,9 s (1 khối, tunggu chung GPU với reel đang dựng), pilih đoạn 33,1 s (2 lượt AI, 14 537 vào / 2 858 ra) → 5 ứng viên → tự dựng 2 đoạn điểm tertinggi không hentikan ở màn duyệt: c01 (1:13–1:53) 462,6 s (dựng chung GPU với reel khác), c04 (4:12–4:39) 298,7 s → `edits/261207214433-cdda/out.mp4`, `edits/261207215216-c5a1/out.mp4`.

**Link YouTube**: video publik pendek (Blender "Caminandes 2", CC-BY, 146 s) tải 1080p AV1 29 MB trong 14 s; hồ sơ hentikan benar với galat "clip gần như tidak ada lời nói (11 teks)" vì phim hoạt hình không thoại. Hồ sơ thử telah dihapus setelah đo.

**Khác thiết kế ban đầu**: khoá API trong "Pemeriksaan mesin" ditolak (401) thì `llm-text` tự chuyển sang Claude Code CLI và tulis 1 dòng log (Edit vốn pakai CLI). Nút nhích ← → đi theo **teks**; dời theo **câu** bằng nút "Đầu"/"Cuối" trong dải câu.

## 15. Sửa sau QA (7/12/2026)

- **Mép reel**: bỏ đệm lần 2 trong `applyTreat`; `snapEdges` atur mép di tengah jeda hening ngoài câu đầu/cuối (`gapPad`, maksimal 0,4 s). Lúc cắt nguồn đo lại mép trên **tiếng thật** của file vừa cắt (`refineEdges`, khung 20 ms): whisper báo "5070T" mulai 1,40 s nhưng suara có từ 0,95 s, nên mép theo mốc teks vẫn lẹm "Năm". Reel tự chép lời lại thì khớp teks đầu/cuối theo **konten** lời clip panjang (`alignRange`: "5070" ↔ "50 70", không giữ "Đó" của câu sau). Mode gọn: giữa đoạn vẫn cắt lặng như edit thường, 2 mép ngoài lấy benar mép đã đo.
- **Độ panjang**: `maxSec` blokir panjang thật từ đầu câu đầu tới cuối câu cuối (cả jeda hening), trần cứng 180 s; bỏ dung salah 1,25.
- **Chọn đoạn**: câu buka bằng từ hubungkan ("Và…", "Thì…", "So…") bị trừ 2 điểm hook/đứng riêng và prompt dặn tránh; xếp hạng kembalikan `dupOf`, "Tự dựng N" bỏ đoạn cùng ý (dupOf, cùng chủ đề, judul duplikat teks ≥ 50%).
- **REST**: JSON chỉ nhận benar 1 nguồn path/url + opsional (upload chỉ từ multipart); path phải là file video cục bộ có thật (từ chối URL, UNC); body > 32 KB → 413 không cắt kết hubungkan; tulis `candidates.json` luôn baca versi baru nhất, thao tác có await xếp hàng theo hồ sơ.
- **Kết quả dựng**: done / partial (có reel galat) / failed (`status: error`); reel galat sebelum buat edit thì hapus `edits/<id>/` mồ côi. Tải YouTube periksa chỗ trống trước (2 × ukuran ước + 1 GB).
- **AI**: khoá API ditolak → pakai Claude Code 10 menit hoặc tới khi đổi khoá/penyedia; `candidates.json` tulis engine thật (`cli`), antarmuka báo "Khoá API galat, đang pakai Claude Code". Chi phí cộng dồn qua các lần "Tìm tambah".
