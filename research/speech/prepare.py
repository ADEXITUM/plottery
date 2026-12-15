"""Download pinned browser inference assets into the ignored local directory."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256, sha512
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from tarfile import open as tar
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[2]/'local/speech-demo'
REV = '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c'
MODEL = 'onnx-community/whisper-base/'
ASSETS = {
    'encoder_model_quantized.onnx':'5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46',
    'decoder_model_merged_quantized.onnx':'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b'
}
CONFIGS = ['config','generation_config','preprocessor_config','tokenizer','tokenizer_config']
FILES = [MODEL+n+'.json' for n in CONFIGS]+[MODEL+'onnx/'+n for n in ASSETS]
RUNTIME = ['transformers.min.js','ort-wasm-simd-threaded.jsep.wasm','ort-wasm-simd-threaded.jsep.mjs']


def download(url):
    for attempt in range(4):
        try:
            with urlopen(url,timeout=90) as res:
                return res.read()
        except OSError:
            if attempt == 3:
                raise


def load(path):
    target = ROOT/path
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.exists() and (target.name not in ASSETS or sha256(target.read_bytes()).hexdigest()==ASSETS[target.name]):
        return
    data = download('https://huggingface.co/'+MODEL+'resolve/'+REV+'/'+path[len(MODEL):])
    if target.name in ASSETS and sha256(data).hexdigest()!=ASSETS[target.name]:
        raise ValueError(path)
    target.write_bytes(data)
    print(path,len(data),flush=True)


def audio_decoder():
    cache = ROOT/'mediabunny.tgz'
    data = cache.read_bytes() if cache.exists() else download('https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.7.tgz')
    if b64encode(sha512(data).digest()).decode()!='5/3j+YXAq0/SfF8jkaCNC9GMoukCGe/hPZxlzGYDubp275Tn3SE8OqfvcESXc5eWCEMBISYz8rSDXCUzfjEJiA==':
        raise ValueError('Unexpected Mediabunny package')
    with tar(fileobj=BytesIO(data),mode='r:gz') as package:
        (ROOT/'mediabunny.mjs').write_bytes(package.extractfile('package/dist/bundles/mediabunny.min.mjs').read())
        (ROOT/'Mediabunny-LICENSE').write_bytes(package.extractfile('package/LICENSE').read())


def bundle():
    data = download('https://registry.npmjs.org/@huggingface/transformers/-/transformers-3.8.1.tgz')
    if b64encode(sha512(data).digest()).decode()!='tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA==':
        raise ValueError('Unexpected browser bundle')
    with tar(fileobj=BytesIO(data),mode='r:gz') as package:
        print([n for n in package.getnames() if 'ort-wasm' in n], flush=True)
        for path in RUNTIME:
            (ROOT/path).write_bytes(package.extractfile('package/dist/'+path).read())


if __name__ == '__main__':
    ROOT.mkdir(parents=True,exist_ok=True)
    audio_decoder()
    with ThreadPoolExecutor(5) as pool:
        job=pool.submit(bundle)
        list(pool.map(load,FILES))
        job.result()
