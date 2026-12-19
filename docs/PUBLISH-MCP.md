# Publikasi LumReels ke MCP Registry (dan direktori lain)

Paket rilis: **`lumreels-mcp`** di npm (folder `packages/lumreels-mcp/`), nama di Registry **`io.github.lumtekvn/lumreels`**.
Paket ini hanya berupa launcher: mencari instalasi LumReels di komputer lalu menjalankan `mcp/server.mjs` dari instalasi tersebut; jika belum terpasang, semua tool tetap terdaftar dan menjawab langkah instalasi. Paket tidak mengunduh atau memasang kode apa pun ke komputer pengguna.

```
packages/lumreels-mcp/
  package.json        nama lumreels-mcp, bin lumreels-mcp, mcpName io.github.lumtekvn/lumreels, tanpa dependency
  bin/lumreels-mcp.mjs   masuk: --where / --version / --help, sisanya jalankan MCP stdio
  lib/locate.mjs      cari instalasi: LUMREELS_DIR → %LOCALAPPDATA%\LumReels\app → ~/.lumreels/app
  lib/fallback.mjs    server cadangan (JSON-RPC stdio buatan sendiri, 0 dependensi)
  tools.json          snapshot tools/list aplikasi (dibuat otomatis)
  server.json         deklarasi untuk MCP Registry (dibuat otomatis, TIDAK masuk paket npm)
  mcpb/manifest.json  manifest MCPB 0.3 (paket 1 file untuk Claude Desktop)
  scripts/sync.mjs    sinkronkan version + tools.json + build dist/*.mcpb + tulis server.json
  scripts/check.mjs   uji end-to-end (schema, npm pack, pasang tarball, klien MCP SDK, mcpb)
  dist/               (gitignore) lumreels-mcp-<version>.mcpb
```

Versi paket = versi aplikasi (`package.json` root). `sync.mjs` menyalinnya ke semua tempat.

## Setiap rilis versi baru aplikasi (mis. 0.6.0)

Jalankan di root repo setelah `npm install` dan menaikkan versi aplikasi:

```powershell
node packages/lumreels-mcp/scripts/sync.mjs
node packages/lumreels-mcp/scripts/check.mjs     # harus berakhir "SEMUA PASS"
git add packages/lumreels-mcp ; git commit -m "chore(mcp): lumreels-mcp 0.6.0"
```

`check.mjs` mengunduh schema dari `static.modelcontextprotocol.io` (butuh jaringan). Tanpa jaringan: unduh schema terlebih dahulu lalu atur `SERVER_SCHEMA_FILE=<path>`.

Pesan instalasi pada mode cadangan merujuk ke pemasang satu perintah macOS/Linux (`main/install/unix/install.sh`, dari cabang growth-funnel) dan `releases/latest/download/LumReels-Setup.zip`. Publikasikan ke npm hanya setelah cabang tersebut di-merge dan tag berisi pemasang unix dibuat, agar tautan curl tidak 404.

Urutan wajib: **npm dulu, Registry kemudian** (Registry membaca `mcpName` pada paket npm untuk memverifikasi kepemilikan).

### 1. Publikasi paket npm (dilakukan founder)

```powershell
npm view lumreels-mcp            # pertama kali harus 404 (nama masih kosong; dicek 16/12/2026)
npm login                        # masuk ke akun npm Lumtek, masukkan OTP jika ada 2FA
cd packages/lumreels-mcp
npm publish --access public
npm view lumreels-mcp version    # harus menghasilkan 0.6.0
```

Coba cepat di mesin lokal: `npx -y lumreels-mcp --where`.

### 2. Unggah file .mcpb ke GitHub Release (dilakukan founder)

`server.json` memiliki 2 paket: npm dan MCPB. Paket MCPB mengarah ke
`https://github.com/lumtekvn/lumreels/releases/download/v0.6.0/lumreels-mcp-0.6.0.mcpb` disertai `fileSha256`. Registry tidak memeriksa hash sendiri, namun klien memeriksa sebelum memasang, jadi pastikan mengunggah **file persis hasil langkah sync**:

```powershell
gh release upload v0.6.0 packages/lumreels-mcp/dist/lumreels-mcp-0.6.0.mcpb --clobber
```

Jika tidak ingin merilis MCPB: hapus blok `"registryType": "mcpb"` di `packages/lumreels-mcp/server.json` sebelum langkah 3.

File `.mcpb` juga bisa langsung digunakan: seret ke Claude Desktop (Settings → Extensions) untuk memasang.

### 3. Publikasi ke MCP Registry resmi (dilakukan founder)

Pasang `mcp-publisher` (Windows PowerShell):

```powershell
$arch = if ([System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq "Arm64") { "arm64" } else { "amd64" }
Invoke-WebRequest -Uri "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_windows_$arch.tar.gz" -OutFile "mcp-publisher.tar.gz"
tar xf mcp-publisher.tar.gz mcp-publisher.exe ; rm mcp-publisher.tar.gz
# salin mcp-publisher.exe ke folder dalam PATH
```

(macOS: `brew install mcp-publisher`.)

Masuk dan publikasikan:

```powershell
mcp-publisher login github       # cetak kode perangkat → buka https://github.com/login/device, masukkan kode, setujui
cd packages/lumreels-mcp
mcp-publisher publish            # membaca server.json di folder ini
```

Masuk dengan akun GitHub **lumtekvn** (atau anggota organisasi lumtekvn). Nama `io.github.lumtekvn/...` hanya bisa diterbitkan oleh pemilik namespace tersebut.

Verifikasi:

```powershell
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.lumtekvn/lumreels"
```

Setiap versi hanya dapat diterbitkan 1 kali (di npm maupun Registry).

### 4. Smithery

Sejak 31/10/2026 Smithery (diakuisisi Arcade) **mematikan CLI, SDK, API, akun, dan proxy**; hanya menyisakan direktori publik terkurasi. Lewati langkah ini atau hubungi alamat pada https://smithery.ai/future dengan menyertakan tautan Registry + npm.

### 5. Direktori lain

- **PulseMCP**: Sub-Registry API mengambil langsung `server.json` dari Registry resmi, jadi langkah 3 sudah cukup.
- **Glama**: repo sudah memiliki `glama.json` di root; Glama membaca dari GitHub.
- **GitHub MCP Registry** (github.com/mcp): server yang terbit di registry komunitas open-source akan tampil otomatis.

## Sumber (dibaca 16/12/2026)

- Registry quickstart: https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx
- Package types: https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/package-types.mdx
- Schema server.json: https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json
- MCPB manifest 0.3: https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md
- Perubahan Smithery: https://smithery.ai/future
- PulseMCP Sub-Registry API: https://pulsemcp.com/api/docs/v0.1
- GitHub MCP Registry: https://github.blog/ai-and-ml/meet-the-github-mcp-registry-the-fastest-way-to-discover-mcp-servers
