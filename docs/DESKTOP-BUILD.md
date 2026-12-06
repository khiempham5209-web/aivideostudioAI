# Build bản desktop (exe) — bộ cài tách 2 phần

Một lệnh duy nhất:

```powershell
node scripts/build-desktop.mjs
```

Cần có trên máy build: Node + `npm install` ở repo, `desktop/node/node.exe`, `.vieneu-venv`, `hf-cache`,
7-Zip (`C:\Program Files\7-Zip`) và Inno Setup 6 (`winget install JRSoftware.InnoSetup`).

## Hai phần của bộ cài

| Phần | Nội dung | Khi nào build lại |
|---|---|---|
| **Gói nền** `base-<id>.7z` | Electron (exe + DLL + icon), node, `node_modules` production, `.vieneu-venv`, `hf-cache` (voice) | Tự động, chỉ khi một trong các thứ đó đổi |
| **Setup.exe** (vài MB) | `dist`, `public`, `templates`, `assets`, `scripts`, `version.json`, `electron-main.cjs`… | Mỗi lần build |

`<id>` là dấu vân tay tính từ: thư viện npm production (package-lock), phiên bản Electron, `desktop/icon.ico`,
`desktop/node/node.exe`, ffmpeg, danh sách file `.vieneu-venv` và `hf-cache`. Đổi devDependencies (vitest, tsx…)
không làm đổi id. Nếu id chưa có gói nền tương ứng trong `desktop/build/`, script tự build gói nền
(`--force-base` để ép build lại).

## Setup.exe làm gì trên một máy

- Máy đã có gói nền đúng id (`resources/app/base-id.txt`) → chỉ thay code, vài giây.
- Máy mới hoặc gói nền cũ → cài gói nền trước: lấy `base-<id>.7z` nằm cạnh Setup.exe nếu có (cài offline),
  nếu không thì tải từ GitHub Release `base-<id>`; kiểm tra SHA-256 trong cả hai trường hợp.
- Dừng app đang chạy (tray, server node, python voice) trước khi thay file.
- Không bao giờ xoá/ghi đè dữ liệu: `data`, `storage`, `output`, `logs`, `.env.local`, `.edge-tts-venv`, `.piper-voices`.

## Kết quả build (`desktop/dist-installer/`)

- `AI-Video-Studio-Setup.exe` — file phát hành.
- `base-<id>.7z` — gói nền (để cài offline, hoặc upload lên GitHub khi id mới).
- `release.json` — version, id gói nền, SHA-256, URL.

## Phát hành

1. Nếu id gói nền là mới: tạo release GitHub tag `base-<id>` (đánh dấu **pre-release** để không thành "latest"),
   upload `base-<id>.7z`.
2. Tạo release `v<version>` (latest), upload `AI-Video-Studio-Setup.exe`.
3. Sau khi 2 release đã lên mới push `desktop/version.json` — backend đọc file này để báo app cập nhật.
