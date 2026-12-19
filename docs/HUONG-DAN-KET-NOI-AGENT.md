# Nối AI agent vào LumReels

Tài liệu này chỉ cách để Claude, ChatGPT/Codex tự buat video bằng LumReels, hẹn giờ dựng, và tự đẩy video lên Google Drive.
Không cần biết code. Làm theo từng langkah, chép-dán benar khối lệnh.

Máy trong dokumentasi: Windows 11, LumReels nằm ở `F:\Video AI`. Máy khác thì thay path này.

---

## 1. Toàn cảnh

![Luồng: agent → MCP/CLI/REST → LumReels → MP4 → folder Drive](img/luong.svg)

(Trình lihat không tampilkan SVG thì buka [bản PNG](img/luong.png).)

- **Agent** là AI mày đang chat: Claude Desktop, Claude Code, Codex CLI.
- Agent panggil LumReels qua 1 trong 3 cổng:
  - **MCP**: agent thấy LumReels như một bộ alat. Dễ nhất.
  - **CLI**: agent jalankan lệnh `node cli.mjs …`.
  - **REST**: panggil web `http://127.0.0.1:4400/api/...`. Dùng cho script.
- LumReels pembuatan adegan, render MP4 1080×1920, rồi chép ra **folder ekspor**. Trỏ folder này vào Google Drive là video tự lên Drive.
- Semua jalankan trên máy mày. Server chỉ nghe `127.0.0.1`, máy khác không panggil vào được.

## 2. Chusembunyikan bị (làm 1 lần)

1. Cài Node 22+, ffmpeg, Google Chrome.
2. Mở PowerShell:
   ```powershell
   cd "F:\Video AI"
   npm install
   ```
3. Bật app:
   ```powershell
   npm start
   ```
   Mở browser vào **http://127.0.0.1:4400**.

![Lưới mẫu của LumReels, mẫu 009 đang được pilih](img/ui-luoi-mau.png)

Mẫu sáng màu là pakai được. Bấm nút ▶ trên ảnh để lihat video gốc của mẫu.

### File `.env` (ở `F:\Video AI\.env`)
Mở bằng Notepad. Mỗi dòng một thiết lập:
```ini
# Khoá Claude API, để app tự tulis cảnh. Tidak ada thì app pakai Claude Code hoặc tunggu agent.
ANTHROPIC_API_KEY=...

# Thư mục ekspor: render xong chép MP4 vào đây (lihat mục 6)
OUTPUT_DIR=G:\My Drive\LumReels

# Tuỳ pilih: model tulis cảnh / model duyệt ảnh preview
GEN_MODEL=claude-haiku-5-5
REVIEW_MODEL=claude-opus-5-5
```
Không kirim file `.env` cho ai. Không dán khoá vào chat với agent.

---

## 3. Nối Claude

### 3a. Claude Desktop
1. Mở Claude Desktop → **Settings** → **Developer** → **Edit Config**. Nó buka file:
   `%APPDATA%\Claude\claude_desktop_config.json`
2. Dán (nếu file sudah ada `mcpServers` thì chỉ tambah khối `"lumreels"` vào trong):
   ```json
   {
     "mcpServers": {
       "lumreels": {
         "command": "node",
         "args": ["F:\\Video AI\\mcp\\server.mjs"]
       }
     }
   }
   ```
   Chú ý: trong JSON, dấu `\` phải tulis đôi `\\`.
3. Tắt hẳn Claude Desktop (cả biểu tượng dưới khay đồng hồ) rồi buka ulang.
4. Trong ô chat, klik biểu tượng alat. Thấy **lumreels** với 8 alat là xong.

(Tài liệu này tidak ada ảnh chụp cửa sổ pasang atur của Claude/ChatGPT, vì không chụp được antarmuka app hãng khác trên máy này. Làm theo teks là đủ.)

### 3b. Claude Code
Chạy 1 lệnh trong PowerShell:
```powershell
claude mcp add --scope user lumreels -- node "F:\Video AI\mcp\server.mjs"
```
Kiểm tra:
```powershell
claude mcp list
```
Thấy `lumreels: ... ✓ Connected` là xong. Trong Claude Code gõ `/mcp` lamang lihat được.

## 4. Nối ChatGPT / Codex

### 4a. Codex CLI (khuyên pakai)
Mở file `%USERPROFILE%\.codex\config.toml` (belum ada thì buat), tambah:
```toml
[mcp_servers.lumreels]
command = "node"
args = ["F:\\Video AI\\mcp\\server.mjs"]
startup_timeout_sec = 30
tool_timeout_sec = 180
```
Mở lại Codex, gõ `/mcp` để lihat `lumreels` sudah ada chưa.

### 4b. ChatGPT app (desktop/web)
Nói thẳng: lúc tulis dokumentasi này (11/2026), app ChatGPT chỉ nhận MCP **từ xa qua địa chỉ https**. Nó không jalankan được lệnh `node …` trên máy mày như Claude Desktop. LumReels cố ý chỉ nghe `127.0.0.1` nên ChatGPT trên mây không panggil vào được. Tao chưa buka app ChatGPT để coba lagi.
Muốn pakai ChatGPT thì:
- Dùng **Codex CLI** (mục 4a). Codex jalankan trên máy mày nên panggil được MCP.
- Hoặc nhờ ChatGPT tulis konten, rồi mày tự dán vào ô konten trên web app.
- Hoặc cho một agent jalankan trên máy panggil CLI/REST (mục 7).

## 5. Nói gì với agent

Sau khi hubungkan xong, nói normal. Ví dụ:

> Làm video mẫu 009 về: mỗi tháng bỏ 3 triệu vào quỹ chỉ số, lãi giả định 10%/năm, 20 năm có bao nhiêu. Kênh Lumfin, CTA "Theo dõi để biết tambah mẹo tiền".

> Liệt kê mẫu nhóm ads hợp với quảng cáo app keuangan, pilih 1 mẫu rồi buat video giới thiệu Lumfin 8 detik.

> Làm video mẫu 042 về 3 thói quen tiết kiệm, **hẹn 7h sáng mai** dựng.

> Tự tulis cảnh (mode agent) cho mẫu 009, lihat preview, ubah tới khi giống mẫu rồi baru render.

Agent sẽ pakai các alat:
| Công cụ | Làm gì |
|---|---|
| `list_templates` | Tìm mẫu theo nhóm/kata kunci, có độ khó |
| `get_template` | Đọc panduan gaya của mẫu + luật tulis cảnh |
| `rewrite_script` | Viết lại konten thô thành naskah benar ô konten của mẫu + durasi (giữ data angka, tên kênh, CTA). Mất 20–90 detik |
| `create_video` | Tạo job. `auto` = app tự dựng; `agent` = agent tự tulis cảnh. `durationS` 3 detik → 10 menit (`90` hoặc `"1:30"`, default 8). Có `runAt` để hẹn giờ |
| `submit_scene` | Agent nộp cảnh HTML (app periksa galat sebelum nhận) |
| `preview_job` | Trả ảnh 16 khung để agent tự nhìn, kèm ảnh mẫu gốc để so |
| `render_job` | Ra MP4, chép ra folder ekspor |
| `get_job` / `list_jobs` | Xem status, galat, chi phí |
| `list_packs` / `inspect_pack` | Xem gói mẫu `.lumpack` đã pasang (mã referensi `tac-gia.ten-goi/slug` pakai cho `create_video`, `edit_video`) / periksa 1 file gói trên máy. **Tidak ada tool pasang gói**: pengguna tự klik *Nhập gói* trên app |

Video panjang hơn 60 detik: AI chia thành nhiều cảnh 6–10 detik hubungkan nhau, render lâu theo rasio (video 8 detik mất 20–60 detik render, nên 1:30 mất khoảng 4–11 menit) và tốn token hơn.

`auto` pakai Claude API (tốn tiền theo token, chi phí tulis trong job). `agent` pakai chính gói Claude/ChatGPT của mày để tulis cảnh, app chỉ render.

## 6. Tự lên Google Drive

1. Cài **Google Drive for Desktop**, đăng impor. Drive tampilkan thành ổ, thường là `G:\My Drive`.
2. Tạo folder, contoh `G:\My Drive\LumReels`.
3. Trong `.env` tambah:
   ```ini
   OUTPUT_DIR=G:\My Drive\LumReels
   ```
4. Tắt app (Ctrl+C) rồi `npm start` lại.

Mỗi video render xong được chép vào đó với tên `<ngày>-<mẫu>-<vài teks đầu konten>.mp4`, contoh `2026-11-27-009-moi-thang-bo-3-trieu-vao-quy-chi-so-lai.mp4`. Drive tự đồng bộ lên mây. LumReels không giữ kata sandi hay token Google nào.

## 7. Hẹn giờ dựng

### Cách 1: ngay trong app (app phải đang aktifkan)
Trên web: điền konten, ô **Hẹn giờ dựng** pilih giờ, klik **Hẹn pembuatan video**.

![Form konten: durasi tự gõ 1:30 kèm peringatan video panjang, ô hẹn giờ 7:00 sáng mai](img/ui-form-hen-gio.png)

Ô **Durasi** nhận số detik (`90`) hoặc menit:detik (`1:30`, `10:00`), từ 3 detik tới 10 menit; nút 8s/15s/30s/60s để pilih cepat.

Nút **Viết lại naskah** (cạnh ô Konten): AI xếp konten mày gõ vào benar ô của mẫu đang pilih và durasi đang impor, pertahankan data angka, tên kênh, CTA. Xem trước rồi klik **Dùng bản này** (klik **Hoàn tác** để lấy lại versi lama).

![Bản tulis lại cho mẫu 009, 15 detik](img/ui-viet-lai.png)

Job tampilkan nhãn **Đã hẹn** kèm giờ. Tới giờ, app tự dựng (app periksa 15 detik sekali).

![Danh sách job: status, player, chi phí](img/ui-danh-sach-job.png)

Bằng lệnh:
```powershell
node cli.mjs make --template 009 --content "konten…" --at "2026-11-28T07:00"
```
Giờ tulis theo giờ máy. Agent qua MCP thì pakai `create_video` với `runAt`.

Mẹo: hẹn với `--mode agent`, agent nộp cảnh trước (`submit_scene`), tới giờ app chỉ render rồi chép lên Drive.

### Cách 2: Windows Task Scheduler (khi app không aktifkan)
Lệnh `node cli.mjs run-due` jalankan mọi job đã tới giờ rồi thoát. Cho Windows panggil nó 5 menit sekali.

**Nhanh, 1 lệnh** (PowerShell):
```powershell
schtasks /Create /TN "LumReels run-due" /SC MINUTE /MO 5 /F /TR "\"C:\Program Files\nodejs\node.exe\" \"F:\Video AI\cli.mjs\" run-due"
```

**Hoặc klik chuột:**
1. Mở Start, gõ **Task Scheduler**, buka.
2. Bên phải klik **Create Task…**
3. Tab **General**: Name `LumReels run-due`. Chọn *Run only when user is logged on* (cần cho Chrome và ổ Drive).
4. Tab **Triggers** → **New…** → *Daily*, tick **Repeat task every: 5 minutes**, *for a duration of: Indefinitely* → OK.
5. Tab **Actions** → **New…**:
   - Program/script: `C:\Program Files\nodejs\node.exe`
   - Add arguments: `cli.mjs run-due`
   - Start in: `F:\Video AI`
6. Tab **Conditions**: bỏ tick *Start the task only if the computer is on AC power* nếu pakai laptop.
7. OK. Chuột phải task → **Run** để thử. Cột *Last Run Result* là `0x0` là jalankan được.

App đang aktifkan lamang không sao. Hai bên tranh nhau một job thì chỉ một bên jalankan (có khoá trong folder job).

## 8. Gọi bằng CLI / REST (cho script, agent tidak ada MCP)

```powershell
node cli.mjs templates                       # mẫu nào pakai được
node cli.mjs rewrite --template 009 --content noidung.txt --duration 30   # in naskah tulis lại
node cli.mjs make --template 009 --content noidung.txt --mode agent --duration 1:30
#   → in path PROMPT.md; agent tulis jobs\<id>\scene\index.html
node cli.mjs render <jobId>                   # preview + MP4 (+ chép ra OUTPUT_DIR)
node cli.mjs list
```
REST (app đang aktifkan):
```powershell
$body = @{ templateId="009"; content="…"; mode="agent"; runAt="2026-11-28T07:00:00+07:00" } | ConvertTo-Json
Invoke-RestMethod -Method Post http://127.0.0.1:4400/api/jobs -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body))
```
| Lệnh | Việc |
|---|---|
| `GET /api/templates` | danh sách mẫu |
| `POST /api/jobs` | buat job `{templateId, content, durationS, mode, runAt}` (`durationS` 3–600 hoặc `"1:30"`) |
| `POST /api/rewrite` | tulis lại naskah `{templateId, content, durationS}` → `{script, notes, engine, usage}` |
| `POST /api/jobs/<id>/scene` | nộp cảnh `{html, brief}` |
| `POST /api/jobs/<id>/preview` | dựng preview.jpg |
| `POST /api/jobs/<id>/render` | render MP4 |
| `GET /api/jobs/<id>` | status + log |

## 9. Galat hay gặp

| Thấy gì | Vì sao | Làm gì |
|---|---|---|
| Claude Desktop không thấy `lumreels` | Sai JSON hoặc chưa matikan hẳn app | Kiểm dấu `\\` và dấu phẩy, thoát app ở khay đồng hồ rồi buka ulang |
| `spawn node ENOENT` | Máy không thấy lệnh `node` | Đổi `"command"` thành `"C:\\Program Files\\nodejs\\node.exe"` |
| Agent báo render quá giờ | Render lâu hơn ~110 detik (máy bận) | Render vẫn jalankan ở proses nền, kể cả khi matikan agent. Bảo agent panggil `get_job` lại sau 1 menit |
| `preview_job` báo hết giờ (timeout) | Máy đang render nhiều video, preview phải xếp hàng (mỗi lúc maksimal 3) | Đợi rồi panggil lại; Codex atur `tool_timeout_sec = 180` như mục 4a |
| Job hẹn giờ không jalankan | App matikan và belum ada Task Scheduler | Bật `npm start`, hoặc làm mục 7 cách 2 |
| Tidak ada file trong Drive | Chưa atur `OUTPUT_DIR`, hoặc chưa dimulai ulang app | Sửa `.env`, matikan app rồi `npm start` lại. Log job có dòng "đã chép ra OUTPUT_DIR" là được |
| `Font ngoài danh sách: "X"` | Cảnh pakai font máy tidak ada | Đổi theo bảng font trong `engine/AUTHORING.md` mục 4 |
| Dòng `FONT_FALLBACK …` trong log | Có karakter font tidak ada (▲, →, ★…) | Vẽ ký hiệu bằng SVG, hoặc đổi font |
| `Gọi mạng lúc render bị cấm` | Cảnh nạp file từ internet | Chỉ pakai `./lib/...` |
| `host tidak valid` (421) | Gọi bằng tên máy hoặc IP khác | Chỉ pakai `127.0.0.1:4400` hoặc `localhost:4400` |
| Mode "Claude API" bị mờ trên web | Chưa có `ANTHROPIC_API_KEY` trong `.env` | Thêm khoá, dimulai ulang app; hoặc pakai "Agent di luar" |
| Cổng 4400 bị chiếm | App sedang berjalan ở cửa sổ khác | Tắt cửa sổ đó, hoặc jalankan `$env:PORT=4410; npm start` |

Cửa sổ browser hẹp thì antarmuka tự xếp 1 cột, nút **Dựng video** nằm dưới đáy:

![Giao diện ở cửa sổ hẹp](img/ui-dien-thoai.png)
