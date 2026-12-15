"""CPU-only recognition. No PyTorch, CUDA or DirectML imports."""
from pathlib import Path
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "local" / "hand5-demo"
sys.path.insert(0, str(DATA / "packages"))

import numpy as np
import onnxruntime as ort
from PIL import Image

ort.set_default_logger_severity(3)


class Reader:
    def __init__(self, name):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.model = ort.InferenceSession(str(DATA / f"{name}-inference.onnx"), options,
                                          providers=["CPUExecutionProvider"])
        # Both pinned dictionaries are lists of single characters, some quoted in YAML.
        cfg = (DATA / f"{name}-inference.yml").read_text(encoding="utf8")
        tokens = cfg.split("  character_dict:\n")[1].strip().splitlines()
        letters = [line.strip()[2:] for line in tokens]
        self.alphabet = [""] + [v if len(v) == 1 else v[1] for v in letters] + [" "]
        assert len(self.alphabet) == self.model.get_outputs()[0].shape[-1]
        embedded = self.model.get_modelmeta().custom_metadata_map.get("character")
        if embedded:
            assert embedded.split("\n") == self.alphabet[1:-1]

    def read(self, image):
        start = perf_counter()
        width = min(3000, max(1, round(48 * image.width / image.height)))
        rgb = image.convert("RGB").resize((width, 48), Image.Resampling.BILINEAR)
        batch = np.zeros((1, 3, 48, max(640, (width * 3 // 2 + 31) // 32 * 32)), np.float32)
        batch[0, :, :, :width] = np.asarray(rgb, dtype=np.float32).transpose(2, 0, 1)[::-1] / 127.5 - 1
        logits = self.model.run(None, {"x": batch})[0][0]
        ids = logits.argmax(-1)
        chosen = (ids != 0) & (ids != np.roll(ids, 1))
        chosen[0] = ids[0] != 0
        text = "".join(self.alphabet[i] for i in ids[chosen]).strip()
        return dict(text=text, ms=round(1000 * (perf_counter() - start), 1))
