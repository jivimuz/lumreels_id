"""Transkripsi 1 file audio pendek dengan faster-whisper (untuk sampel suara kloning + pengecekan ulang).

  python engine/audio/whisper_ref.py <file.wav> [model] [lang]
Cetak 1 baris JSON: {"ok": true, "text": "...", "device": "cuda|cpu", "logprob": -0.2} atau {"ok": false, "error": "..."}.
Coba GPU dulu, jika gagal (tidak ada CUDA/cuDNN) jalankan CPU int8. VAD aktif agar musik tidak dianggap kata.

  python engine/audio/whisper_ref.py --vad <file>
Hanya mendeteksi bagian ucapan manusia (Silero VAD bawaan faster-whisper, cepat, membedakan suara dan musik latar):
{"ok": true, "speech": [[detik_mulai, detik_selesai], ...]}.
"""
import json
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def run(path, model, lang, device, compute):
    from faster_whisper import WhisperModel

    m = WhisperModel(model, device=device, compute_type=compute)
    segs, _info = m.transcribe(path, language=lang or None, beam_size=5, vad_filter=True, condition_on_previous_text=False)
    segs = list(segs)
    text = " ".join(s.text.strip() for s in segs).strip()
    lp = sum(s.avg_logprob for s in segs) / len(segs) if segs else None
    return text, lp


def vad(path):
    from faster_whisper import decode_audio
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    sr = 16000
    audio = decode_audio(path, sampling_rate=sr)
    ts = get_speech_timestamps(audio, VadOptions(threshold=0.5, min_silence_duration_ms=250, speech_pad_ms=30), sampling_rate=sr)
    print(json.dumps({"ok": True, "speech": [[round(t["start"] / sr, 3), round(t["end"] / sr, 3)] for t in ts]}), flush=True)


def main():
    if sys.argv[1] == "--vad":
        try:
            vad(sys.argv[2])
        except Exception as e:  # noqa: BLE001
            print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False), flush=True)
            sys.exit(1)
        return
    path = sys.argv[1]
    model = sys.argv[2] if len(sys.argv) > 2 else "large-v3"
    lang = sys.argv[3] if len(sys.argv) > 3 else "vi"
    err = None
    for device, compute in (("cuda", "float16"), ("cpu", "int8")):
        try:
            text, lp = run(path, model, lang, device, compute)
            print(json.dumps({"ok": True, "text": text, "device": device, "logprob": lp}, ensure_ascii=False), flush=True)
            return
        except Exception as e:  # noqa: BLE001
            err = f"{device}: {e}"
    print(json.dumps({"ok": False, "error": err}, ensure_ascii=False), flush=True)
    sys.exit(1)


if __name__ == "__main__":
    main()
