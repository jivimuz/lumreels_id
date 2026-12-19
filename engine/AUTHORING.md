# AUTHORING — luật tulis 1 cảnh video

Đọc hết sebelum tulis. Cảnh = 1 folder có `index.html` tự chứa. Engine (HyperFrames + Chromium) buka trang, seek tới từng thời điểm t, chụp khung, ghép MP4 H.264 1080×1920 30fps.

## 1. Cấu trúc folder
```
<job>/scene/
  index.html        ← mày tulis (1 file, CSS + JS nội tuyến)
  lib/              ← engine tự chép vào mỗi lần preview/render, KHÔNG ubah, KHÔNG tự buat
    runtime/scene.js     (VideoScene: define, rng, ease, prog, lerp, clamp, fmtNum)
    vendor/gsap.min.js   (wajib nạp: cầu hubungkan seek của HyperFrames)
    vendor/three.module.js (+ three.core.js) — Three.js, nạp bằng ES module
    fonts/fonts.css      (5 họ font có đủ dấu tiếng Việt)
```
Được phép tambah file của riêng mày cạnh index.html (ảnh SVG tự vẽ, JSON data). KHÔNG panggil mạng: cấm `http(s)://`, CDN, Google Fonts, `fetch` ra ngoài. Engine sẽ từ chối render.

## 2. Khung wajib
```html
<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<link rel="stylesheet" href="./lib/fonts/fonts.css" />
<script src="./lib/vendor/gsap.min.js"></script>
<script src="./lib/runtime/scene.js"></script>
<style>
  html, body { margin:0; width:1080px; height:1920px; overflow:hidden; background:#000; }
  #root { position:relative; width:1080px; height:1920px; overflow:hidden; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="8" data-fps="30" data-width="1080" data-height="1920">
  <!-- DOM / SVG / <canvas> của cảnh -->
</div>
<script>
  VideoScene.define({
    duration: 8, fps: 30, width: 1080, height: 1920,   // PHẢI khớp data-* của #root
    setup() { /* opsional: dựng DOM/hình 1 lần, ĐỒNG BỘ (không await) */ },
    render(t) { /* vẽ TOÀN BỘ khung ở detik t */ },
  });
</script>
</body>
</html>
```
- Durasi/fps/ukuran khai ở 2 chỗ: `data-*` trên `#root` (engine baca tĩnh) và `VideoScene.define` (jalankan). Hai chỗ phải giống nhau.
- Dùng Three.js: `<script type="module"> import * as THREE from './lib/vendor/three.module.js'; ... VideoScene.define({...}) </script>`. `define` panggil trong module vẫn được.

## 3. Luật thời gian (quan trọng nhất)
- **Mọi khung là hàm thuần của t.** `render(t)` phải atur lại mọi thứ nó đụng tới (style, text, transform, canvas) chỉ dựa vào t. Engine seek nhảy cóc, lùi, song song nhiều tab.
- Cấm: `Math.random()` (pakai `const r = VideoScene.rng(42)`, buat mảng acak MỘT lần ở ngoài render), `Date.now()`, `performance.now()`, `setTimeout/setInterval` để buat gerakan, `requestAnimationFrame` tự jalankan vòng, CSS `animation`/`transition` (không seek được), `<video>` tự phát.
- Hiệu ứng tích luỹ (hạt bay, vệt mờ): tính lại từ t (posisi = p0 + v·t), không cộng dồn qua khung.
- `VideoScene.rng(seed)` nhận 1 số nguyên, kembalikan về **một hàm** `r()`; mỗi lần panggil `r()` ra số thực trong [0, 1), cùng seed thì luôn ra cùng chuỗi số. Gọi trong setup (hoặc ngoài render) để sinh data cố định:
  ```js
  const r = VideoScene.rng(1234);
  const stars = Array.from({ length: 200 }, () => ({ x: r() * 1080, y: r() * 1920, s: 1 + r() * 3, ph: r() * Math.PI * 2 }));
  // trong render(t): nhấp nháy là hàm của t, không panggil r() nữa
  // const a = 0.5 + 0.5 * Math.sin(t * 3 + star.ph);
  ```
  Đừng panggil `r()` trong render(t): số ra sẽ phụ thuộc urutan seek.
- Tiện ích: `VideoScene.prog(t, start, dur)` → 0..1; `VideoScene.ease.outCubic/inOutCubic/outBack/outExpo/linear`; `VideoScene.lerp(a,b,k)`; `VideoScene.fmtNum(n, '.')` → `1.234.567`.
- GSAP: được pakai timeline riêng nhưng phải `paused: true` và trong `render(t)` panggil `myTl.seek(t)`. Đơn giản nhất: tự tính trong render.
- Canvas: `clearRect` đầu mỗi render. WebGL/Three: `new THREE.WebGLRenderer({ canvas, antialias:true, preserveDrawingBuffer:true })`, panggil `renderer.render(scene, camera)` trong render(t).
- Shader: truyền `uTime = t` qua uniform, không pakai đồng hồ.

## 4. Font (đủ dấu tiếng Việt, OFL)
CHỈ pakai 25 họ font dưới đây (đều có subset `vietnamese` thật, nằm trong `./lib/fonts/fonts.css`). Engine **từ chối render** cảnh khai báo font ngoài danh sách (galat `Font ngoài danh sách: "<tên>"`), và khi preview/render sẽ in peringatan `FONT_FALLBACK` / `FONT_OUTSIDE` / `FONT_WEIGHT` / `FONT_DIGITS` / `FONT_SMALL` / `FONT_DONG` nếu teks đang tampilkan bằng font hệ thống, kurang glyph, salah độ đậm, hoặc số tulis bằng font script/tulis tay. Luôn tulis fallback chung (`sans-serif`, `serif`, `monospace`) ở cuối, nhưng fallback tidak boleh là font chính.

| Loại | font-family | weight tersedia | pakai cho |
|---|---|---|---|
| sans đậm hẹp | `'Barlow Condensed'` | 500 600 700 800 | judul in hoa, data angka hẹp |
| sans hẹp | `'Oswald'` | 400 500 600 700 | kiểu Oswald / Bebas |
| poster hẹp | `'Anton'` | 400 (đã rất đậm, đừng atur 700/800) | poster, tít to |
| sans | `'Be Vietnam Pro'` | 400 500 600 700 800 | thân bài, subtitle |
| sans hình học | `'Montserrat'` | 400–900 | tít đậm hình học, khối teks đen |
| sans UI | `'Manrope'` | 400–800 | antarmuka app, Inter/DM Sans/Outfit |
| grotesk | `'Space Grotesk'` | 400 500 700 | công nghệ, kỹ thuật |
| tròn | `'Nunito'` | 400 600 700 800 900 | thân ttampilkan, giáo dục |
| tròn mập | `'Baloo 2'` | 500 600 700 800 | hoạt hình, tmurah em, sticker |
| serif tương phản | `'Playfair Display'` | 400 600 700 900, italic 400 700 | sang trọng, tít serif |
| serif baca | `'Lora'` | 400 600 700, italic 400 700 | trích dẫn, đoạn văn |
| serif cổ điển | `'Cormorant Garamond'` | 400 500 600 700, italic 400 600 | CHỈ teks không dấu/số trang trí — atur dấu mũ tiếng Việt salah (lihat §10.5); teks Việt pakai `'Playfair Display'` |
| slab | `'Alfa Slab One'` | 400 | poster slab, viễn tây |
| display khối | `'Bungee'` | 400 | biển hiệu, retro, neon |
| truyện tranh | `'Bangers'` | 400 | comic, meme, "BÙM!" |
| tulis tay dễ baca | `'Patrick Hand'` | 400 | catatan, bảng phấn |
| tulis tay tròn | `'Mali'` | 400 500 600 700 | sổ tay, nhật ký |
| script | `'Dancing Script'` | 400 700 | teks ký (KHÔNG cho số) |
| script đậm | `'Lobster'` | 400 | logo, tít retro (KHÔNG cho số) |
| script tròn | `'Pacifico'` | 400 | vui, mùa hè (KHÔNG cho số) |
| mono | `'JetBrains Mono'` | 400 500 700 | số đếm, terminal (tidak ada ▲▼★: vẽ bằng SVG/CSS) |
| mono kỹ thuật | `'IBM Plex Mono'` | 400 500 600 | hồ sơ, máy móc |
| mono retro | `'Space Mono'` | 400 700 | máy teks, retro |
| pixel | `'VT323'` | 400 | pixel, CRT, game lama |
| gothic | `'Grenze Gotisch'` | 400 500 600 700 800 | blackletter, bản thảo trung cổ, metal |

Đã loại vì **tidak ada subset tiếng Việt** (đừng pakai, engine báo galat): Bebas Neue, Fredoka, Poppins, DM Serif Display, DM Sans, Outfit, Rubik, Abril Fatface, Cinzel, Bodoni Moda, Archivo Black, Caveat, Kalam, Permanent Marker, Press Start 2P, Silkscreen, Pixelify Sans, Special Elite, Chewy, Monoton, Righteous, Titan One, Luckiest Guy, Bowlby One, Share Tech Mono, Varela Round. Inter, Roboto Mono, Itim, Noto Serif có tiếng Việt nhưng không đưa vào (sudah ada font cùng loại).

### Guidance panggil X → pakai Y
Quét toàn bộ `templates/guidance/*.md` (lệnh `node scripts/scan-guidance-fonts.mjs`). Số trong ngoặc = số mẫu nhắc tới.
| Guidance tulis | Dùng |
|---|---|
| Nunito (21), Varela Round | `'Nunito'` cùng weight |
| Baloo 2 (15), Fredoka (13), Chewy, Titan One, Luckiest Guy, Bowlby One | `'Baloo 2'` (Fredoka 500–600 → 600; Chewy/Titan/Luckiest/Bowlby → 800) |
| Playfair Display (16), DM Serif Display (11), Abril Fatface, Bodoni Moda | `'Playfair Display'` (DM Serif → 700; Abril/Bodoni → 900) |
| Montserrat (11), Archivo Black, Josefin Sans, Futura | `'Montserrat'` (Archivo Black → 900; Josefin/Futura → 500–600) |
| Poppins (8) | `'Montserrat'` cùng weight (terbaru về dáng hình học) |
| Inter (9), Manrope (5), DM Sans (4), Outfit (4) | `'Manrope'` cùng weight (thân bài panjang → `'Be Vietnam Pro'`) |
| Be Vietnam Pro | `'Be Vietnam Pro'` |
| Space Grotesk | `'Space Grotesk'` |
| JetBrains Mono (8) | `'JetBrains Mono'` |
| IBM Plex Mono (6), Courier/Courier New (3), Share Tech Mono | `'IBM Plex Mono'` (Courier máy teks → `'Space Mono'`) |
| Space Mono (3), Special Elite | `'Space Mono'` |
| Oswald (8), Bebas Neue (5) | `'Oswald'` (Bebas → 600–700, in hoa, letter-spacing 0.02em) |
| Anton (5) | `'Anton'` 400 |
| Barlow Condensed, Roboto/Saira Condensed, League Gothic, Teko | `'Barlow Condensed'` |
| Cormorant Garamond (7), Cormorant (3), EB Garamond (2), Cinzel (3), Fraunces, Recoleta, Cooper | `'Playfair Display'` (Cormorant/Garamond 300–500 → 400; 600+ → 700; italic → italic 400/700; Cinzel → 700 in hoa, letter-spacing 0.08em; Fraunces/Recoleta/Cooper → 700–900). Không pakai Cormorant cho teks Việt (§10.5) |
| Jost | `'Montserrat'` 500 |
| Shrikhand, Bungee Shade | `'Bungee'` hoặc `'Lobster'` (tít trang trí, không cho số) |
| Rye, Ultra, Courier Prime | Rye/Ultra → `'Alfa Slab One'`; Courier Prime → `'Space Mono'` |
| Noto Serif JP, Shippori, teks Hán/Nhật/Hàn | KHÔNG có font CJK: tulis teks Việt (dọc thì `writing-mode: vertical-rl; text-orientation: upright`), con dấu/karakter Á Đông vẽ bằng SVG |
| DSEG7 / LED 7 đoạn | tự vẽ 7 thanh bằng SVG/canvas |
| Lora (5), Noto Serif, Merriweather, Georgia | `'Lora'` |
| Alfa Slab One (3), Rockwell | `'Alfa Slab One'` |
| Bungee (4), Monoton, Righteous | `'Bungee'` |
| Bangers | `'Bangers'` |
| Patrick Hand (3), Caveat (3), Kalam (2), Permanent Marker | `'Patrick Hand'` (Permanent Marker → `'Patrick Hand'` + `font-weight:400`, cỡ to) |
| Mali / Itim / tulis tay tròn | `'Mali'` |
| Dancing Script | `'Dancing Script'` |
| Pacifico | `'Pacifico'` |
| Lobster | `'Lobster'` |
| VT323 (3), Press Start 2P (3), Silkscreen (3), Pixelify Sans | `'VT323'` (Press Start/Silkscreen: cỡ teks ×1,6 vì VT323 nhỏ hơn) |
| Rubik (4) | `'Nunito'` 700–800 |
| Helvetica, Arial, Roboto, Open Sans, Lato | `'Be Vietnam Pro'` |
| Impact | `'Anton'` |
| gothic, Blackletter, Fraktur, UnifrakturMaguntia/Cook, Pirata One, MedievalSharp, New Rocker, Old English | `'Grenze Gotisch'` (tít 700–800; thân teks gothic panjang thì 500, kèm huruf đầu to). Các font gothic kia tidak ada tiếng Việt. |

### Chờ font sebelum vẽ lên canvas / WebGL
Font CSS chỉ tải khi có elemen DOM pakai nó. `VideoScene.define` tự tunggu font của các elemen DOM, nhưng teks vẽ bằng `ctx.fillText` hay texture Three.js thì phải tunggu bằng tay:
```js
// define panggil ĐỒNG BỘ ở đầu script (tidak ada await nào đứng trước nó); tunggu font TRONG setup async
VideoScene.define({
  duration: 8, fps: 30, width: 1080, height: 1920,
  async setup() {
    await VideoScene.fontsReady(["800 120px 'Barlow Condensed'", "700 64px 'Baloo 2'"]);
    // giờ ctx.font = "800 120px 'Barlow Condensed'"; ctx.fillText('ĐƯỢC', …) baru benar font, đủ dấu
  },
  render(t) { /* ... */ },
});
```
Đừng tulis `await VideoScene.fontsReady(...)` rồi baru panggil `define`: engine periksa khung cảnh ngay lúc trang nạp (StaticGuard), `define` đến muộn thì cảnh bị coi là tidak valid. `setup` kembalikan Promise thì runtime tự tunggu nó xong baru vẽ khung.
`VideoScene.fontsReady()` không tham số = tunggu mọi font mà các elemen teks trong DOM đang pakai. Texture teks Three.js: vẽ canvas setelah tunggu, rồi `new THREE.CanvasTexture(canvas)`; đổi teks theo t thì vẽ lại và atur `texture.needsUpdate = true`.

## 5. Chữ tiếng Việt
- Viết đủ dấu, benar chính tả. Kiểm teks có dấu trên/dưới (Ữ, Ặ, Ỷ, Ệ, Ọ) không terpotong hay đè dòng: judul in hoa nhiều dòng pakai `line-height ≥ 1.08` (dấu nặng của Ệ/Ọ dòng trên rơi benar vào đầu teks dòng dưới nếu dòng quá sát), chừa 0,15em trên dòng đầu. `overflow:hidden` trên khối teks hay cắt mất dấu.
- Tiếng Việt panjang hơn tiếng Anh ~20–30%: batas karakter trong guidance áp cho bản Việt; teks không vừa thì rút gọn câu, không bóp font dưới 32px.
- Tiền: `3.000.000đ`, `3 triệu` hoặc `VNĐ` — KHÔNG pakai ký hiệu `₫` (nhiều font vẽ salah, engine peringatan `FONT_DONG`); số lớn tròn hợp lý (`2,07 tỷ`). Dấu ngăn nghìn là dấu chấm, thập phân là dấu phẩy. Số đếm atur trong font mono để không giật bề ngang.
- Số liệu phải TÍNH THẬT theo công thức và tulis giả định; các phần cộng lại phải khớp total.
- **Cỡ teks minimal 28px** trên khung 1080 (teks chính ≥ 40px), tính cả khi bị scale nhỏ; engine peringatan `FONT_SMALL`.
- **Con số không pakai font script/tulis tay** (Dancing Script, Lobster, Pacifico, Patrick Hand, Mali): ngày tháng, giá, điểm số, đồng hồ → pakai sans/condensed/mono. Script chỉ cho teks ký, tên, câu pendek trang trí.
- **Chữ viền**: `-webkit-text-stroke` vẽ viền đè vào TRONG nét teks (teks mảnh đi, dấu tiếng Việt bị lấp). Luôn kèm `paint-order: stroke fill` và atur độ dày gấp đôi độ viền muốn thấy:
  ```css
  .vien { color:#fff; -webkit-text-stroke: 12px #000; paint-order: stroke fill; }  /* thấy viền ~6px di luar */
  ```
  Hoặc pakai `text-shadow` nhiều lớp (viền tròn, aman cho dấu): `text-shadow: 0 0 0 #000, 3px 0 #000, -3px 0 #000, 0 3px #000, 0 -3px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000, -2px -2px #000;`. Canvas: `ctx.lineJoin='round'; ctx.strokeText(...)` TRƯỚC rồi `ctx.fillText(...)` sau.
- Ký hiệu ngoài huruf (▲ ▼ ★ ✓ → ♥) nhiều font tidak ada: vẽ bằng SVG/CSS, đừng gõ karakter (engine báo `FONT_FALLBACK … kurang glyph`).

## 6. Khung 9:16 và vùng aman
- Khung 1080×1920. Lề trái/phải ≥ 54px (5%).
- Trên 0–8% (0–150px) và dưới 82–100% (từ ~1580px) là vùng app (TikTok/Reels/Shorts) dapat che bởi tên kênh, caption, nút. Chữ chính (judul, số chốt, CTA) nằm trong 8%–82%. Guidance của mẫu atur thứ gì ở mép (băng jalankan, nhãn kênh) thì giữ theo guidance, nhưng đừng để thông tin wajib chỉ nằm ở đó.
- Cột phải 85–100% chiều ngang ở nửa dưới bị nút like/share che: tránh atur số quan trọng ở đó.

## 7. Quy trình
1. Đọc guidance của mẫu: §3 Slot konten → rút ô từ konten pengguna, tulis `brief.json`.
2. Viết `scene/index.html` theo §4–§8 của guidance.
3. `node ../../engine/preview.mjs scene -o preview.jpg` (từ folder job) → lưới 4×4 16 khung cách đều (8s → 0,0 / 0,5 / … / 7,5s), cùng dạng `ref-sheet.jpg` của mẫu.
   Muốn periksa teks ở 1 khung cỡ thật: `node ../../engine/preview.mjs scene --frame 3.5 -o khung.jpg` (1080×1920). Dòng `FONT_…` trong output là galat font phải ubah.
4. Mở `preview.jpg` + `ref-sheet.jpg`, menjawab §12 "Periksa sendiri" của guidance từng câu có/không. Sai câu nào ubah câu đó.
5. Render: `node ../../engine/render.mjs scene -o out.mp4` (hệ thống tự jalankan setelah mày xong).

## 8. Galat hay gặp
- Khung 0,0s trống: elemen đầu tiên phải tampilkan ở t=0 (hook), đừng để mọi thứ fade-in từ 0.
- Quên atur lại style ở nhánh else → khi seek lùi elemen vẫn còn status lama.
- Đặt gerakan bằng CSS transition/animation → render ra đứng im hoặc giật.
- Font chưa nạp: luôn pakai benar tên họ trong bảng §4. Đừng đo ukuran teks (offsetWidth) trong setup rồi giữ lại: font dapat nạp sau; đo lại trong render.
- `render` bị panggil sebelum setup xong → galat `null.setAttribute`: dựng mọi elemen trong setup (đồng bộ) hoặc sẵn trong HTML.
- Canvas mờ: atur thuộc tính `width/height` = ukuran px thật (1080×1920 hoặc ukuran vùng), không chỉ CSS.
- SVG `stroke-dashoffset` cần panjang path: lấy `path.getTotalLength()` trong setup, không đoán.
- `text-shadow`/`filter: blur` lớn trên nhiều elemen làm render lambat: giữ ≤ 20 elemen có glow.
- Viết `NaN`/`undefined` ra layar khi t ngoài khoảng: luôn batasi tiến độ bằng `prog()`.

## 9. Audio (`scene/audio.json`)
Video tidak ada file này thì ra **không tiếng**. Viết kèm `audio.json` cạnh `index.html`; engine tự total hợp musik + efek suara (DSP thuần JS, không file unduh), baca lời bằng VieNeu (tiếng Việt) hoặc Kokoro (tiếng Anh), dự phòng edge-tts, trộn, chusembunyikan hoá −14 LUFS, ghép AAC 192k vào MP4 lúc render. Đã render rồi thì chỉ cần `node cli.mjs audio <jobId>` (không render lại hình).
```json
{
  "music": { "style": "upbeat", "gain": -8 },
  "sfx": [
    { "t": 0.4, "name": "pop", "gain": -9 },
    { "t": 5.2, "name": "ding", "gain": -6 }
  ],
  "voice": null
}
```
- `t` = detik, **duplikat mốc gerakan thật trong `render(t)`** (lấy từ hằng số / `prog(t, start, …)` của cảnh: elemen aktifkan vào, số chốt, chuyển cảnh). Không rải sfx theo cảm tính.
- **6–15 sfx cho 8 detik.** Mỗi mốc chính 1 tiếng; không atur 2 tiếng nổi aktifkan cách nhau < 0,15s. Tiếng lặp (tick, pop) để gain thấp hơn tiếng chốt.
- `gain` (dB, opsional): sfx default −6 (tiếng nền nhỏ −12…−14, tiếng chốt −4…−6); musik 0 = ngang narasi, default −6 khi không lời, −12 khi có lời (musik còn tự hạ tambah lúc có suara).
- `riser` panjang 1,5s và dâng tới cuối: atur `t` = mốc chốt − 1,5. `boom`/`impact`/`braam` có đuôi panjang: maksimal 2–3 lần mỗi video.
- `seed` (opsional) ở `music` đổi giai điệu; ở từng sfx đổi biến thể nhiễu.

**Tiếng động** (`name`): `whoosh` (gió lướt, quét trái→phải) · `swoosh` (lướt cepat, sáng) · `swipe` (quẹt layar) · `pop` (pốp bong bóng chat) · `bubble` (bloop đi lên) · `water-drop` · `click` (nút klik) · `tick` (đồng hồ/đếm số) · `typing` (gõ phím 7 nhịp, 0,75s) · `ding` (chuông trong) · `chime` (chuông 3 nốt) · `coin` · `notification` · `success` (hợp âm đi lên) · `error` · `riser` (dâng căng 1,5s) · `impact` (nổ trầm điện ảnh) · `boom` (panjang, trầm hơn) · `thud` (rơi vật nặng) · `punch` · `stamp` (tutup dấu) · `glitch` · `sparkle` (lấp lánh) · `paper` · `page-flip` · `heartbeat` · `camera-shutter` · `zap` · `braam` (kèn trailer) · `hiss` (xì hơi) · `beep`. Nghe thử: `engine/audio/samples/sfx-all.wav` (mốc từng tiếng trong `sfx-all.txt`).

**Nhạc nền** (`music.style`), pilih theo §9 "Audio" của guidance:
| style | hợp với |
|---|---|
| `chill` | lofi/piano ấm, lambat: chuyện đời thường, tin nhắn, cảm xúc ringan |
| `upbeat` | pop sáng 4 phách đều: data angka, mẹo, produk, synth nhịp đều |
| `tense` | drone căng + nhịp tim: bí sembunyikan, peringatan, đếm ngược, true crime |
| `playful` | marimba tung tăng: hoạt hình, tmurah em, hài, sticker |
| `epic` | dàn dây + trống trận: trailer, ra mắt, chiến thắng |
| `retro-8bit` | game 8-bit: pixel, CRT, game lama |
Guidance tulis "không musik" thì bỏ `music` (để `null`).

**Lời baca** (`voice`): CHỈ tulis khi frontmatter guidance có `narration: true` (hoặc pengguna permintaan); tersisa `"voice": null`.
```json
"voice": { "speaker": "Hải Đăng", "lines": [ { "t": 0.4, "text": "Giữa tháng, tiền bay mất." }, { "t": 6.0, "text": "Lumfin. Tải ngay." } ] }
```
- Mỗi dòng 1 câu pendek, baca mulai benar `t`. Ước lượng ~4,5 âm tiết/detik: câu phải baca xong trước `t` của dòng sau và trước hết video (engine peringatan nếu lấn).
- Chữ tulis normal (`Lumfin`, `5 triệu`); engine tự đổi cách baca tên riêng ("Lum phin"). Cần baca khác teks thì tambah `"say": "..."`.
- `speaker` tiếng Việt (VieNeu): nam `Hải Đăng` (default), `Ttampilkan Minh` (kể chuyện, trầm), `Xuân Vĩnh`, `Quốc Tuấn`; nữ `Trúc Ly`, `Ngọc Huyền`, `Đoan Trang`, `Mai Anh` (tin tức). `"engine": "edge"` để pakai edge-tts (cần mạng).
- **Konten tiếng Anh** (tidak ada teks có dấu tiếng Việt): tulis lời bằng tiếng Anh (~2,7 từ/detik), `speaker` tiếng Anh (Kokoro): nữ `af_heart` (US, default), `af_bella` (US), `bf_emma` (UK); nam `am_michael` (US, trầm), `am_fenrir` (US, khoẻ), `bm_george` (UK, kể chuyện). Bỏ `speaker` thì engine tự pilih theo bahasa của lời. Số, `%`, `$`, năm tulis normal (`$4.99`, `12%`, `2024`), engine tự baca kiểu Anh. Cài: `pip install kokoro soundfile`; kurang hoặc galat thì tự chuyển edge-tts tiếng Anh.

## 10. Bài học từ 104 cảnh thử
Rút từ đợt uji render toàn bộ thư viện mẫu (mỗi mẫu 1 cảnh 8 detik, render trên máy tidak ada GPU rời). Guidance của mẫu nào còn tulis khác mục này thì làm theo mục này.

### 10.1 Màu Three.js bị tối / bạc
- Texture vẽ từ canvas (teks, hoạ tiết): `tex.colorSpace = THREE.SRGBColorSpace` ngay sau `new THREE.CanvasTexture(canvas)`. Thiếu dòng này màu nhạt và bạc.
- `ShaderMaterial` tự tulis: cuối fragment shader tambah `#include <colorspace_fragment>` (sau dòng gán `gl_FragColor`), nếu không cả cảnh tối hẳn so với vật liệu chusembunyikan. Dùng tone mapping thì tambah `#include <tonemapping_fragment>` trước nó.
- `RawShaderMaterial` tidak ada các chunk này: tự đổi `pow(c, vec3(1.0/2.2))` hoặc pakai `ShaderMaterial`.

### 10.2 Bloom murah (thay UnrealBloomPass)
`engine/vendor` chỉ có Three.js lõi (`three.module.js` + `three.core.js`), KHÔNG có `examples/jsm` (không UnrealBloomPass, BokehPass, EffectComposer, Reflector, RoomEnvironment, RoundedBoxGeometry, TextGeometry, Line2, mergeGeometries, ContactShadows). Đừng import chúng. Bloom làm thế này:
- **Three.js**: buat `WebGLRenderTarget` bằng ¼ ukuran khung (270×480). Mỗi khung: sembunyikan vật không phát sáng (hoặc đổi sang vật liệu đen), render cảnh vào target đó; tampilkan lại, render cảnh chính; rồi vẽ 1 mặt phẳng phủ khung lấy texture target (`LinearFilter`, phóng to = tự nhoè), `blending: THREE.AdditiveBlending`, `depthTest:false`, cường độ 0,6–1,2. Muốn quầng rộng hơn: làm tambah 1 target ⅛ và cộng cả hai.
- **Canvas 2D**: vẽ các vật phát sáng lên 1 canvas nhỏ (¼ khung), rồi `ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(nho, 0, 0, 1080, 1920)` (phóng to là nhoè). Quầng neon của nét: vẽ chồng 3 nét cùng đường, rộng dần (×1, ×3, ×6) và mờ dần (alpha 1 / 0,25 / 0,08), không pakai `shadowBlur` hay `filter: blur()` mỗi khung.
- Sprite quầng: 1 texture gradient tròn vẽ 1 lần trong setup, atur sau mỗi đèn với `AdditiveBlending`.

### 10.3 DOF giả theo độ sâu (thay BokehPass)
- Chia cảnh thành 2–3 tầng (xa / giữa / gần). Tầng xa render vào target ½ hoặc ¼ độ phân giải rồi phóng to (mờ tự nhiên), tầng nét render đủ độ phân giải đè lên.
- Vật đơn lẻ (lá, hạt bụi, đèn mờ phía trước): vẽ sẵn bản mờ thành texture trong setup (canvas `filter='blur(12px)'` panggil 1 lần), mỗi khung chỉ pilih bản theo độ sâu.
- 2D/DOM: lớp xa atur sẵn `filter: blur()` tĩnh (không đổi theo t) hoặc vẽ trước lên canvas nhỏ.

### 10.4 Phản chiếu sàn bằng lật trục (thay Reflector)
- Three.js: `const refl = vat.clone(); refl.scale.y = -1; refl.position.y = 2*sanY - vat.position.y;` (pembaruan mỗi khung theo vật thật), atur dưới một mặt sàn bán trong (`MeshBasicMaterial` màu sàn, `transparent:true, opacity:0.7–0.85`) và tambah mặt phẳng gradient mờ dần theo khoảng cách. Vật liệu bản lật atur `side: THREE.DoubleSide` (lật trục đảo pháp tuyến).
- Canvas: `ctx.save(); ctx.translate(0, 2*sanY); ctx.scale(1, -1); veVat(); ctx.restore();` rồi phủ gradient màu sàn từ alpha 0,4 → 1.

### 10.5 Font
- **Cormorant Garamond atur dấu salah**: dấu mũ của ê/ô/â (và dấu chồng ế, ộ, ẩ…) lệch hẳn lên cao. Chữ tiếng Việt pakai `'Playfair Display'` (400 thay Cormorant 300–500, 700 thay 600+). Playfair pakai số kiểu cổ: data angka atur `font-variant-numeric: lining-nums`.
- Playfair Display tidak ada 900 italic: pakai italic 700. Be Vietnam Pro tidak ada 900 và tidak ada italic trong bộ: pakai `'Baloo 2'` 800 hoặc `transform: skewX(-10deg)`.
- VT323 là font pixel duy nhất (nét mảnh): làm đậm bằng `text-shadow: 2px 0 currentColor, 0 2px currentColor, 2px 2px currentColor`.
- Patrick Hand là font cọ/tulis tay duy nhất (mảnh): làm dày bằng viền `paint-order: stroke fill` cùng màu teks.
- Tít in hoa có dấu nhiều dòng (Á, Í, Ỗ, Ế): `line-height ≥ 1.05` với font hẹp, `≥ 1.12` với serif.
- Tidak ada font CJK, tidak ada font slab ngoài Alfa Slab One, tidak ada glyph ▲▼★✓→¡ trong đa số font: vẽ bằng SVG.

### 10.6 Thứ tự khởi buat
- `VideoScene.define({...})` panggil đồng bộ ở đầu script, tidak ada `await` đứng trước. Mọi việc phải tunggu (font cho canvas/texture, dựng texture teks) atur trong `async setup()` (lihat §4).
- Vẽ WebGL rồi pakai lại làm ảnh cho canvas 2D/DOM: renderer aktifkan `preserveDrawingBuffer:true` và `ctx.drawImage(glCanvas, …)` ngay trong render(t). Đừng pakai `toDataURL()` làm `background-image` (bất đồng bộ, hay chụp ra khung trống).
- Hiệu ứng "vệt tích luỹ" (vẽ đè nền alpha nhỏ qua nhiều khung) trái luật §3: tính lại vệt từ lịch sử quỹ đạo — vẽ N posisi trước đó `p(t - k·dt)` với alpha giảm dần.

### 10.7 Shader nhiều chất liệu / nhiều cảnh
- Mỗi pixel chỉ tính chất liệu đang tampilkan: rẽ nhánh bằng uniform (`if (uScene < 0.5) {...} else {...}`), lúc chuyển cảnh chỉ tính 2 chất liệu ở dải chuyển, không panggil cả 8 hàm rồi `mix`.
- Texture nguồn (canvas vẽ teks/hình đưa vào shader) để ½ độ phân giải và chỉ upload lại (`needsUpdate = true`) khi konten đổi, không phải mọi khung.
- Nhiễu toàn khung: baca 1 texture nhiễu 256×256 dựng sẵn thay cho nhiều tầng `sin`/fbm tính tại chỗ.

### 10.8 Ngân sách hiệu năng
Máy render là CPU (WebGL phần mềm). Mỗi khung phải chụp xong **dưới 1 detik ở 1080×1920**; cảnh 8 detik = 240 khung, render bị hentikan ở 10 menit. Những thứ đã làm cảnh vượt batas trong đợt thử:
| Đừng | Làm thay |
|---|---|
| `feTurbulence` / `feDisplacementMap` đổi tham số theo t | dựng 3–4 bản nhiễu/nét sôi tĩnh trong setup, mỗi khung pilih 1 bản (đổi 8–12 lần/detik) hoặc rung toạ độ |
| `<pattern>` SVG xoay/dời theo t, tram chấm bằng pattern SVG | canvas `createPattern` vẽ 1 lần, xoay bằng `ctx.rotate` |
| `mix-blend-mode`, `filter`, `backdrop-filter` trên lớp toàn khung | vẽ sẵn lớp texture/lão hoá lên canvas 1 lần; trộn màu bằng gradient thường hoặc trong shader |
| `filter: blur()`, `shadowBlur`, `text-shadow` lớn đổi theo t | bản mờ vẽ sẵn (§10.3), quầng chồng nét (§10.2), ≤ 20 elemen có glow |
| Shadow map 2048 + `PCFSoftShadowMap`, `PointLight` đổ bóng cho từng đèn | shadow map 1024 + `PCFShadowMap`, maksimal 1 đèn đổ bóng; bóng tiếp đất = đĩa gradient tối dưới vật; đèn nhỏ thì nướng sáng vào vertex color/`MeshBasicMaterial` |
| Hàng chục lớp vỏ (lông, len) × nhiều vật | ≤ 18 lớp vỏ cho cả cảnh |
| Hàng nghìn nét canvas vẽ lại mỗi khung | vẽ phần telah selesalah lên canvas đệm 1 lần (cache theo mốc), mỗi khung chỉ vẽ phần đang mọc; hoặc 1 lệnh vẽ WebGL (`InstancedMesh`/`Points`) |
| Upload 2 canvas 1080×1920 vào texture mỗi khung | texture ½ độ phân giải, chỉ upload khi đổi |
Kiểm cepat: `node ../../engine/preview.mjs scene --frame 4 -o k.jpg` — 1 khung mất quá vài detik là cảnh sẽ render quá giờ.

### 10.9 Thay các addon Three.js khác
| Guidance lama panggil | Làm bằng Three.js lõi |
|---|---|
| RoomEnvironment / PMREM từ HDR | `scene.environment = pmrem.fromScene(phongTuDung).texture` với `const pmrem = new THREE.PMREMGenerator(renderer)` và `phongTuDung` = 1 hộp `BoxGeometry` mặt trong (`side: BackSide`) + 2–3 tấm `MeshBasicMaterial` sáng làm softbox; dựng 1 lần trong setup. Hoặc bỏ environment, pakai `HemisphereLight` + 1 `DirectionalLight` |
| RoundedBoxGeometry / CapsuleGeometry addon | `THREE.CapsuleGeometry` tersedia trong lõi; hộp bo góc = `ExtrudeGeometry` từ `Shape` hình teks nhật bo góc (`bevelEnabled:true, bevelSize` nhỏ) |
| TextGeometry / FontLoader | teks 3D giả: vẽ teks lên canvas → `CanvasTexture` trên `PlaneGeometry`, xếp 6–10 lớp plane lùi dần màu tối hơn để ra độ dày đùn; hoặc teks DOM chồng trên canvas WebGL |
| Line2 / nét dày | dải `PlaneGeometry`/`TubeGeometry` theo đường cong, hoặc vẽ nét trên canvas 2D rồi làm texture |
| mergeGeometries | `InstancedMesh` cho vật lặp lại; vật khác nhau thì để nhiều mesh (vài chục mesh vẫn ringan) |
| ContactShadows | đĩa `CircleGeometry` + texture gradient tròn tối, atur sát sàn dưới vật, co giãn theo độ cao vật |

### 10.10 Shader GLSL hỏng lặng lẽ
- Đừng atur tên biến/hàm GLSL duplikat kata kunci hoặc từ dành riêng của GLSL ES 3.0 (Three.js biên dịch shader ở WebGL2): `patch`, `sample`, `input`, `output`, `filter`, `active`, `common`, `partition`, `smooth`, `flat`, `centroid`, `buffer`, `shared`, `resource`, `texture` (đã là hàm), `half`, `fixed`, `superp`, `namespace`, `using`. Shader không biên dịch thì Three.js chỉ in galat ra console, preview vẫn jalankan nhưng vật đó biến mất hoặc đen — efek mất mà không ai báo.
- Đặt tên có tiền tố (`vPatch`, `uSample`, `colIn`) cho aman. Preview/fontcheck in dòng `CẢNH BÁO SHADER_ERROR …` khi bắt được galat biên dịch: thấy dòng này là phải ubah.

### 10.11 Môi trường phản chiếu giả (tidak ada HDR)
Vật kim loại/kính/men bóng cần thứ để phản chiếu. Dựng 1 "phòng softbox" nhỏ trong setup rồi nướng ra environment:
```js
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x202024, side: THREE.BackSide })));
for (const [x, y, z, w, h, c] of [[0, 4.9, 0, 6, 2, 0xffffff], [-4.9, 1, 0, 3, 4, 0xffe2c0], [4.9, 0, 1, 2, 5, 0xc0d8ff]]) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  p.position.set(x, y, z); p.lookAt(0, 0, 0); envScene.add(p);   // tấm phẳng phát sáng = softbox
}
scene.environment = pmrem.fromScene(envScene, 0.02).texture;     // 1 lần, không làm lại mỗi khung
```
Đổi màu/posisi tấm softbox để đổi "ánh phòng" phản chiếu trên vật; nền thật của cảnh vẫn là `scene.background` riêng.
