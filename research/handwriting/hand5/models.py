"""Russian word diffusion for the HAND-5 experiment."""
from pathlib import Path
import hashlib
import importlib.util
import os
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "local" / "hand5-demo"
sys.path.insert(0, str(DATA / "packages"))
if os.getenv("HAND5_CPU") != "1":
    sys.path.insert(0, str(DATA / "dml"))

import torch
import numpy as np
import onnxruntime as ort
from PIL import Image

torch.set_num_threads(min(6, os.cpu_count() or 2))
ort.set_default_logger_severity(3)


def architecture():
    source = DATA / "train.py"
    if hashlib.sha256(source.read_bytes()).hexdigest() != "5dc2069dc2e1a5818987d4a43c57798c60ca8d7648b2f844416fc0ec8039f4c6":
        raise ValueError("Неверная версия архитектуры")
    os.environ.update(PROJ=str(DATA), HW_FONT=str(Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/arial.ttf"))
    spec = importlib.util.spec_from_file_location("word_diffusion", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Writer:
    def __init__(self):
        self.m = m = architecture()
        self.models = {}
        self.gpu = {}
        for name in ("v9", "v9pre"):
            data = torch.load(DATA / f"{name}_fp16.pt", weights_only=True, map_location="cpu")
            assert list(data["chars"]) == list(m.chars)
            model = m.UNet()
            model.load_state_dict(data["e"])
            self.models[name] = model.to(device=m.dev, memory_format=torch.channels_last).eval()
            path = DATA / f"{name}.onnx"
            if path.exists() and "DmlExecutionProvider" in ort.get_available_providers():
                opts = ort.SessionOptions()
                opts.enable_mem_pattern = False
                opts.intra_op_num_threads = 2
                try:
                    session = ort.InferenceSession(str(path), opts, providers=["DmlExecutionProvider"])
                    if "DmlExecutionProvider" in session.get_providers():
                        self.gpu[name] = session
                except Exception as error:
                    print("DirectML unavailable", error, flush=True)

    @torch.inference_mode()
    def write(self, word, name="v9", seed=17, steps=1000):
        m = self.m
        if not 1 <= len(word) <= 15 or any(c.isspace() for c in word):
            raise ValueError("Введите одно слово до 15 знаков.")
        missing = set(word).difference(m.chars)
        if missing:
            raise ValueError("В алфавите модели нет знаков " + " ".join(sorted(missing)))
        model = self.models[name]
        start = perf_counter()
        content = m.render_content(word, len(word) * m.PPC)
        co = torch.tensor(np.asarray(content), device=m.dev, dtype=torch.float32)[None, None] / 127.5 - 1
        ids = torch.tensor([m.encode(word)], device=m.dev)
        co = torch.cat([torch.zeros_like(co), co])
        ids = torch.cat([torch.zeros_like(ids), ids])
        rng = torch.Generator(device=m.dev).manual_seed(seed)
        x = torch.randn(1, 1, m.H, m.W, generator=rng, device=m.dev)
        # Ancestral diffusion. Keep the first high-noise steps even for the short schedule.
        times = list(range(999,989,-1)) + np.linspace(989,0,steps-10,dtype=int).tolist()
        gpu = self.gpu.get(name)
        if gpu:
            inputs = {"co":co.cpu().numpy(),"ids":ids.cpu().numpy()}
        for i, j in zip(times, times[1:] + [-1]):
            a = m.abar[i]
            b = m.abar[j] if j >= 0 else torch.ones_like(a)
            t = torch.full((2,), i, dtype=torch.long, device=m.dev)
            if gpu:
                inputs.update(x=x.expand(2,-1,-1,-1).cpu().numpy(), t=t.cpu().numpy())
                uncond, cond = torch.from_numpy(gpu.run(None,inputs)[0]).to(m.dev).chunk(2)
            else:
                uncond, cond = model(x.expand(2, -1, -1, -1), co, ids, t).chunk(2)
            eps = uncond + 2 * (cond - uncond)
            beta = m.betas[i] if steps == 1000 else 1-a/b
            x = (x-beta/(1-a).sqrt()*eps)/(1-beta).sqrt()
            if j >= 0:
                x = x + beta.sqrt()*torch.randn(x.shape,generator=rng,device=m.dev)
        pixels = ((x[0, 0].clamp(-1, 1) + 1) * 127.5).byte().cpu().numpy()
        return Image.fromarray(pixels), round(perf_counter() - start, 2)
