# Usulan potongan README (belum ditempel ke README.md / README.vi.md)

Tempel SETELAH `lumreels-mcp` tayang di npm dan Registry (badge npm akan menampilkan "not found" jika ditempel lebih awal).
Tombol Cursor / VS Code: uji klik 1 kali setelah ditempel, format deeplink kedua pihak dapat berubah.

## 1. Badge (tambahkan ke baris badge di awal README, di samping "MCP ready")

```html
<a href="https://www.npmjs.com/package/lumreels-mcp"><img alt="npm lumreels-mcp" src="https://img.shields.io/npm/v/lumreels-mcp?style=for-the-badge&label=npm%20lumreels-mcp&color=111"></a>
<a href="https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.lumtekvn/lumreels"><img alt="MCP Registry" src="https://img.shields.io/badge/MCP%20Registry-io.github.lumtekvn%2Flumreels-111?style=for-the-badge"></a>
```

## 2. Ganti blok awal bagian "Try it with your agent" (README.md, bahasa Inggris)

````markdown
## Try it with your agent

Install LumReels first (see [Install](#install)), then add the MCP server. The `lumreels-mcp` package finds your install by itself
(`%LOCALAPPDATA%\LumReels\app`, `~/.lumreels/app`, or the folder in `LUMREELS_DIR`):

[![Install in Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](cursor://anysphere.cursor-deeplink/mcp/install?name=lumreels&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImx1bXJlZWxzLW1jcCJdfQ==)
[![Install in VS Code](https://img.shields.io/badge/VS_Code-Install_LumReels_MCP-0098FF?style=flat-square&logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=lumreels&config=%7B%22type%22%3A%22stdio%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22lumreels-mcp%22%5D%7D)

**Claude Code**
```bash
claude mcp add --scope user lumreels -- npx -y lumreels-mcp
```

**Codex CLI**
```bash
codex mcp add lumreels -- npx -y lumreels-mcp
```

**Claude Desktop**: download `lumreels-mcp-<version>.mcpb` from the [latest release](https://github.com/lumtekvn/lumreels/releases/latest) and drag it into Settings → Extensions. Or add to any MCP client config:

```json
{
  "mcpServers": {
    "lumreels": { "command": "npx", "args": ["-y", "lumreels-mcp"] }
  }
}
```

Check which install it uses: `npx -y lumreels-mcp --where`. Not installed yet? The server still starts and every tool answers with install steps.

The old way still works: `node /path/to/lumreels/mcp/server.mjs`.
````

## 3. Versi Bahasa Indonesia (README.vi.md, bagian terkait)

````markdown
Instal LumReels terlebih dahulu (lihat bagian Instalasi), lalu tambahkan MCP server. Paket `lumreels-mcp` otomatis mencari instalasi Anda
(`%LOCALAPPDATA%\LumReels\app`, `~/.lumreels/app`, atau folder di variabel `LUMREELS_DIR`):

```bash
claude mcp add --scope user lumreels -- npx -y lumreels-mcp
codex mcp add lumreels -- npx -y lumreels-mcp
```

Claude Desktop: unduh file `lumreels-mcp-<version>.mcpb` di [rilis terbaru](https://github.com/lumtekvn/lumreels/releases/latest) lalu seret ke Settings → Extensions.

Cek instalasi mana yang dipakai: `npx -y lumreels-mcp --where`. Jika LumReels belum terpasang, server tetap berjalan dan setiap tool akan menjawab langkah instalasi.
Cara lama tetap berlaku: `node <folder LumReels>/mcp/server.mjs`.
````
