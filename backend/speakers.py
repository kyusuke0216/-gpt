"""Stateless speaker embeddings for short, mono 16 kHz PCM samples."""
import hashlib
import os
import threading
import urllib.request
from pathlib import Path

MODEL = Path(__file__).with_name("wespeaker_en_voxceleb_resnet34_LM.onnx")
URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/" + MODEL.name
SHA256 = "ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b"
_lock = threading.Lock()
_extractor = None


def install():
    if MODEL.exists() and hashlib.sha256(MODEL.read_bytes()).hexdigest() == SHA256:
        return
    with urllib.request.urlopen(URL, timeout=90) as response:
        data = response.read(32_000_000)
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("WeSpeaker model checksum mismatch")
    tmp = MODEL.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.chmod(0o644)
    os.replace(tmp, MODEL)


def embedding(pcm: bytes):
    import numpy as np
    import sherpa_onnx

    global _extractor
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    samples -= samples.mean()
    # Skip quiet frames rather than matching an arbitrary voice in silence.
    frames = samples[:len(samples)//320*320].reshape(-1, 320)
    active = np.mean(frames**2, axis=1) > 0.003**2
    if active.sum() < max(20, len(frames) * 0.22):
        return None
    with _lock:
        if _extractor is None:
            if hashlib.sha256(MODEL.read_bytes()).hexdigest() != SHA256:
                raise RuntimeError("invalid model")
            config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=str(MODEL), num_threads=1)
            _extractor = sherpa_onnx.SpeakerEmbeddingExtractor(config)
        stream = _extractor.create_stream()
        stream.accept_waveform(16000, samples)
        stream.input_finished()
        if not _extractor.is_ready(stream):
            return None
        vector = np.asarray(_extractor.compute(stream))
    norm = np.linalg.norm(vector)
    if not np.isfinite(norm) or norm == 0:
        return None
    return (vector / norm).tolist()


if __name__ == "__main__":
    install()
