"""Benchmark pre-annotated word and line rectangles separately, without auto-detection."""
from collections import defaultdict
import json
import re
from statistics import median
from ocr import DATA, Reader, Image

folder = DATA / 'notebooks'


def distance(a, b):
    prev = list(range(len(b)+1))
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(row[-1]+1, prev[j]+1, prev[j-1]+(x != y)))
        prev = row
    return prev[-1]


def samples():
    data = json.loads((folder/'ann.json').read_text(encoding='utf8'))
    metadata = json.loads((folder/'metadata.json').read_text(encoding='utf8'))
    for item in metadata:
        page = item['row_idx']
        image = Image.open(folder/f'{page}.png')
        info = data['images'][page]
        assert image.size == (info['width'], info['height']) and info['id'] == page
        groups = defaultdict(list)
        words = []
        source = item['row']['image_text']
        for ann in data['annotations']:
            if ann['image_id'] != page or ann['category_id'] != 0:
                continue
            text = (ann['attributes'].get('translation') or '').strip()
            if not text or text not in source:
                continue
            p = ann['segmentation'][0]
            x, y = p[0::2], p[1::2]
            word = (min(x), min(y), max(x), max(y), text)
            if ann.get('group_id') is not None:
                groups[ann['group_id']].append(word)
            if re.fullmatch('[А-Яа-яЁё]{5,12}', text):
                words.append([word])
        lines = [sorted(g) for g in groups.values() if 3 <= len(g) <= 7
                 and ' '.join(w[-1] for w in sorted(g)) in source]
        for kind, collection in [('word', words), ('line', lines)]:
            for g in sorted(collection, key=lambda g: (min(w[1] for w in g), g[0][0]))[:2]:
                x, y, r, b = min(w[0] for w in g), min(w[1] for w in g), max(w[2] for w in g), max(w[3] for w in g)
                box = (max(0,int(x)-6),max(0,int(y)-6),min(image.width,int(r)+7),min(image.height,int(b)+7))
                yield kind, page, ' '.join(w[-1] for w in g), image.crop(box)


if __name__ == '__main__':
    readers = {k: Reader(k) for k in ('tiny', 'medium')}
    results = []
    for i, (kind, page, label, crop) in enumerate(samples()):
        crop.save(folder/f'crop-{i}.png')
        row = dict(id=i, kind=kind, page=page, label=label)
        for name, reader in readers.items():
            out = reader.read(crop)
            out['errors'] = distance(label, out['text'])
            row[name] = out
        results.append(row)
    (folder/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf8')
    for kind in ('word','line'):
        rows = [r for r in results if r['kind'] == kind]
        n = sum(len(r['label']) for r in rows)
        for name in readers:
            errors = sum(r[name]['errors'] for r in rows)
            correct = sum(r[name]['errors']==0 for r in rows)
            print(kind, name, f'{correct}/{len(rows)} exact, CER {errors}/{n} = {errors/n:.1%}, median {median(r[name]["ms"] for r in rows):.1f} ms')
