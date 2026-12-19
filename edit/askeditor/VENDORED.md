# Mã chép từ AskEditor (MIT)

- Nguồn: https://github.com/AskEditor/ai-video-editing-skills, commit `e20000b262fb5f2b7e0e87f9354d44bc00e545ca` (chép ngày 28/11/2026).
- Giấy phép: mã MIT (`LICENSE`, © AskEditor). Font OFL 1.1 (mỗi font có `OFL.txt` đi kèm). Model tải lúc pasang, mỗi model giữ lisensi riêng (`NOTICE.md`).
- Phần đã chép: `fx/core/` (toàn bộ), `fx/effects/{__init__,options,clean_cut,captions,qc_check}.py`, `fx/run.py`, `fx/meta.py`, `effects/{clean-cut,captions,qc-check}/effect.json`, `fonts/`, `requirements.txt`. 38 efek tersisa KHÔNG chép.
- LumReels panggil phần này qua `edit/py/lumedit.py` (không qua `fx/run.py`).

## Chỗ LumReels đã ubah (tandai `[LumReels]` trong mã)
1. `fx/core/words.py`
   - Ngôn ngữ và model chép lời lấy từ variabel lingkungan: `FX_LANG` (vd `vi`), `FX_WHISPER` (vd `large-v3`), `FX_DEVICE` (`auto|cuda|cpu`). Không atur thì pertahankan như gốc (`small.en`, tiếng Anh, CPU).
   - Chạy GPU khi có CUDA: `cuda_libraries()` nạp DLL cuBLAS/cuDNN từ wheel `nvidia-*` (Windows); Linux pakai `LD_LIBRARY_PATH` do `edit/env.mjs` atur; macOS jalankan CPU. GPU galat thì tự chuyển CPU.
   - Khoá cache teks (`model_key`) gồm model + bahasa, nên đổi model thì chép lại.
   - Không pakai câu mồi (`initial_prompt`) ngoài tiếng Anh (làm whisper bịa câu tiếng Việt).
   - Từ đệm tiếng Việt (ờ, ờm, ừm, ơ, hừm); câu whisper hay bịa ("hãy subscribe…", "tulisền mì gõ"…) bị bỏ ngay ở lượt nghe đầu.
   - Ghi thiết bị whisper thật (`DEVICE`: `cuda float16` hoặc `cpu int8 (lý do)`) vào cache teks (`device`), để log Edit thấy khi GPU âm thầm rơi về CPU.
2. `fx/core/text.py`: khi `FX_LANG=vi`, các mặt teks Poppins (kurang dấu Việt) vẽ bằng Be Vietnam Pro (OFL), do `node edit/setup.mjs` ghép từ `engine/fonts`.
3. `fx/core/models.py`: tambah lệnh `fetch-vision` (chỉ tải model mặt/người; model suara do `FX_WHISPER` lo).
4. Mọi `read_text()` tulis rõ `encoding="utf-8"`. Ngoài ra LumReels luôn jalankan Python với `-X utf8` / `PYTHONUTF8=1` vì Windows default cp1252 làm vỡ teks Việt ở các chỗ `write_text()`.
5. `fx/core/video.py`: `FrameWriter` baca `FX_VCODEC_ARGS` (danh sách JSON tham số ffmpeg, vd `h264_nvenc`) thay cho libx264 khi Node atur (`edit/encoder.mjs`); không atur thì giữ libx264 như gốc.
