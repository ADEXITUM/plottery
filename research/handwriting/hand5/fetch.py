"""One-time download of pinned public model files. No file is uploaded."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

DATA = Path(__file__).resolve().parents[3] / "local" / "hand5-demo"
GEN = "https://raw.githubusercontent.com/Levos06/handwriting-diffusion/3f65c0fee358b5de313aa45f8b78e82db853d7d4/"
FILES = {
    "train.py": ("src/train.py", "5dc2069dc2e1a5818987d4a43c57798c60ca8d7648b2f844416fc0ec8039f4c6"),
    "charset.json": ("src/charset.json", "cab348a9205b419381f391189e4257d4c3422c8eba2751c69d86db10810ccfef"),
    "v9_fp16.pt": ("checkpoints/v9_fp16.pt", "1733163a4f14cb6513c6b0a066bfe00ce53e9a39b5279f3db8f33ff715fff752"),
    "v9pre_fp16.pt": ("checkpoints/v9pre_fp16.pt", "b0ff47b0d0b0d2aff75e9c9a2c85fd7a8205f18cec6ee74f85462318afa4d487"),
    "LICENSE": ("LICENSE", "3e964d0db3ffd01bda6c427748654bf968ac059aaa6e5027a4fc243762eeea33"),
}
OCR = {
    "tiny": ("c17584a38bcdc966eb70e333ec458840213497bc",
             "865649b6bdf99456597646dcca5dcc04f1cda1e66e54dde46f65a2b3b0a1cc15",
             "eba45b9eb2de5ebd81524208742aa2dd680e70db4d4bb491d94416affad3e444"),
    "medium": ("ec1ce04049f2ef20125e9d0b2f38177b2a87d79e",
               "7783d40db0a9a09a6c8bdd35bc707132b1308d6ad03e03e5ec174b8c14ca0920",
               "a47360afa550306ae66dff3cfba14d703d47c87596a07fc683bf51c577ee9cf8"),
}


def download(url):
    for attempt in range(3):
        try:
            with urlopen(url, timeout=90) as reply:
                return reply.read()
        except OSError:
            if attempt == 2:
                raise


def fetch(item):
    name,url,checksum=item
    dest = DATA / name
    if dest.exists() and (not checksum or hashlib.sha256(dest.read_bytes()).hexdigest() == checksum):
        return
    data = download(url)
    if checksum and hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError("SHA-256 mismatch " + name)
    dest.write_bytes(data)
    print(name,len(data),flush=True)


def examples():
    base = DATA / "notebooks"
    base.mkdir(exist_ok=True)
    if not (base/'ann.json').exists():
        fetch(("notebooks/ann.json","https://huggingface.co/datasets/ai-forever/school_notebooks_RU/resolve/main/annotations_test.json",None))
    url = "https://datasets-server.huggingface.co/rows?dataset=zimka/school_notebooks_prepared&config=default&split=test&offset=0&length=24"
    rows = json.loads(download(url))['rows']
    tasks = []
    for row in rows:
        link = row['row'].pop('image')['src']
        if not link.startswith("https://datasets-server.huggingface.co/"):
            raise ValueError("Unexpected dataset endpoint")
        tasks.append((f"notebooks/{row['row_idx']}.png",link,None))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(fetch,tasks))
    (base/'metadata.json').write_text(json.dumps(rows,ensure_ascii=False),encoding="utf8")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--examples",action="store_true")
    p.add_argument("--diffusion",action="store_true")
    args = p.parse_args()
    DATA.mkdir(exist_ok=True,parents=True)
    tasks = [(name,GEN+path,sha) for name,(path,sha) in FILES.items()] if args.diffusion else []
    for key,(rev,graph,dictionary) in OCR.items():
        base = f"https://huggingface.co/metrika-labs/PP-OCRv6_{key}_rec_cyrillic_onnx/resolve/{rev}/"
        for name,checksum in [("inference.onnx",graph),("inference.yml",dictionary),("NOTICE",None),("LICENSE",None)]:
            tasks.append((key+'-'+name,base+name,checksum))
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(fetch,tasks))
    if args.examples:
        examples()
