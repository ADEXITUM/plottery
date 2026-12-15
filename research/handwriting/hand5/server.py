"""Local-only, stateless HAND-5 demo. No remote inference or persistent uploads."""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
from threading import Lock
import sys
from statistics import median

writer = None
if '--diffusion' in sys.argv:
    from models import Writer
    writer = Writer()
from ocr import DATA, ROOT, Reader, Image, np
from benchmark import distance

HERE = Path(__file__).resolve().parent
RUNTIME = ROOT / 'apps/vue/src/handwriting/runtime'
PARTS = ('priority', 'other', 'latin', 'symbols', 'ru-forms', 'latin-digit-forms', 'styles', 'accents', 'variation', 'pen')
PEN = b'\n;\n'.join((RUNTIME/(name+'.js')).read_bytes() for name in PARTS)
PORT = 4318 if writer else 4319
ORIGIN = f'127.0.0.1:{PORT}'
readers = {key: Reader(key) for key in ('tiny','medium')}
lock = Lock()
notebooks = DATA / 'notebooks'
examples = {i:notebooks/f'crop-{i}.png' for i in (17,0,19,23,41,48) if (notebooks/f'crop-{i}.png').exists()}
index = notebooks / 'results.json'
samples = {str(row['id']):{key:row[key] for key in ('id','kind','page','label')}
           for row in json.loads(index.read_text(encoding='utf8'))} if index.exists() else {}
latest = {}


def evaluate(raw):
    """Always re-read the public crops. No predictions from the initial run enter scoring."""
    marks = json.loads(raw)
    if not isinstance(marks,dict) or not marks or not marks.keys() <= samples.keys():
        raise ValueError('Отметьте фрагменты для проверки.')
    rows = []
    for key,mark in marks.items():
        row = samples[key].copy()
        quality = mark['quality']
        label = mark.get('label',row['label']).strip()
        if quality not in ('clear','hard','unreadable','crop') or not 1 <= len(label) <= 200:
            raise ValueError('Проверьте подпись и оценку.')
        row.update(quality=quality,reference=label)
        if quality in ('clear','hard'):
            with Image.open(notebooks/f'crop-{key}.png') as im:
                for name,reader in readers.items():
                    out = reader.read(im)
                    out['errors'] = distance(label,out['text'])
                    row[name] = out
        rows.append(row)
    summary = []
    for kind in ('word','line'):
        for quality in ('clear','hard'):
            group = [row for row in rows if row['kind']==kind and row['quality']==quality]
            if not group:
                continue
            result = dict(kind=kind,quality=quality,n=len(group),chars=sum(len(r['reference']) for r in group))
            for name in readers:
                result[name] = dict(errors=sum(r[name]['errors'] for r in group),
                                    exact=sum(r[name]['errors']==0 for r in group),
                                    ms=round(median(r[name]['ms'] for r in group),1))
            summary.append(result)
    global latest
    latest = dict(summary=summary,rows=rows)
    return latest


def estimate(image):
    # Estimate dominant upright stroke direction by the sharpness of column projections.
    gray = np.asarray(image.convert('L').resize((min(1600, max(1, round(image.width*80/image.height))),80)),float)
    dark, bg = np.percentile(gray, [2,65])
    if bg-dark < 14:
        return None
    y,x = np.where(gray < dark + .39*(bg-dark))
    if len(x) < 50:
        return None
    def score(deg):
        projected = np.rint(x + (y-40)*np.tan(np.radians(deg))).astype(int)
        counts = np.bincount(projected-projected.min())
        return np.square(np.convolve(counts,[1,2,1])).sum()
    slope = max(range(-8,23), key=score)
    w = np.diff(np.percentile(x,[1,99]))[0]
    h = np.diff(np.percentile(y,[1,99]))[0]
    return dict(slant=slope,ratio=round(w/max(1,h),3))


def read(raw):
    with Image.open(BytesIO(raw), formats=['PNG']) as im:
        if im.width*im.height > 5_000_000:
            raise ValueError('Уменьшите фрагмент.')
        return dict(fit=estimate(im), **{k:r.read(im) for k,r in readers.items()})


def write(raw):
    args = json.loads(raw)
    name = args['model']
    if name not in writer.models or not isinstance(args.get('word'),str):
        raise ValueError('Проверьте слово и модель.')
    with lock:
        seed = int(args['seed']) % 2**32
        steps = 1000 if name in writer.gpu else 150
        im, seconds = writer.write(args['word'].strip(),name,seed,steps)
        # Keep the original pixels. The OCR check is an independent estimate, not a label.
        stream = BytesIO()
        im.save(stream,'PNG')
        return dict(png=base64.b64encode(stream.getvalue()).decode(),seconds=seconds,steps=steps,
                    check=readers['medium'].read(im)['text'])


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def respond(self,body,mime='application/json',status=200):
        if not isinstance(body,bytes):
            body = json.dumps(body,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host') != ORIGIN:
            return self.send_error(403)
        if self.path == '/':
            return self.respond((HERE/'index.html').read_bytes(),'text/html; charset=utf-8')
        if self.path == '/demo.js':
            return self.respond((HERE/'demo.js').read_bytes(),'text/javascript; charset=utf-8')
        if self.path == '/pen.js':
            return self.respond(PEN,'text/javascript; charset=utf-8')
        if self.path == '/info':
            return self.respond(dict(samples=list(examples),gpu=list(writer.gpu) if writer else [],diffusion=bool(writer)))
        if self.path == '/review':
            return self.respond((HERE/'review.html').read_bytes(),'text/html; charset=utf-8')
        if self.path == '/review.js':
            return self.respond((HERE/'review.js').read_bytes(),'text/javascript; charset=utf-8')
        if self.path == '/set':
            return self.respond(list(samples.values()))
        if self.path == '/latest':
            return self.respond(latest)
        if self.path.startswith('/crop/') and self.path[6:] in samples:
            return self.respond((notebooks/f'crop-{self.path[6:]}.png').read_bytes(),'image/png')
        for i,path in examples.items():
            if self.path == f'/sample/{i}':
                return self.respond(path.read_bytes(),'image/png')
        self.send_error(404)

    def do_POST(self):
        if self.headers.get('Host') != ORIGIN or self.headers.get('Origin') != 'http://'+ORIGIN:
            return self.send_error(403)
        if self.path not in ('/read','/write','/evaluate') or self.path=='/write' and not writer:
            return self.send_error(404)
        try:
            size = int(self.headers.get('Content-Length','0'))
            if not 0 < size <= {'/read':16_000_000,'/evaluate':200_000,'/write':2048}[self.path]:
                raise ValueError('Проверьте размер фрагмента.')
            raw = self.rfile.read(size)
            if self.path=='/evaluate':
                with lock:
                    result=evaluate(raw)
            elif self.path=='/read':
                with lock:
                    result=read(raw)
            else:
                result=write(raw)
            self.respond(result)
        except (ValueError, OSError, KeyError, TypeError) as e:
            self.respond(dict(error=str(e)),status=400)
        except Exception:
            self.respond(dict(error='Модель не смогла обработать пример.'),status=500)


if __name__=='__main__':
    http = ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    print('HAND-5 http://'+ORIGIN, 'DirectML:',list(writer.gpu) if writer else [],'torch:', 'torch' in sys.modules,flush=True)
    http.serve_forever()
