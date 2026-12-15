"""Fetch only selected page scans from the public HWR200 archive using byte ranges."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[3] / 'local/hand5-demo/authors'
URL = 'https://huggingface.co/datasets/AntiplagiatCompany/HWR200/resolve/366a882a2b8d043d437126d2878bd3812ec55a94/hwr200_0_19.zip'
SIZE = 4200691737
TAIL = 640000


def chunk(start, end):
    for attempt in range(5):
        try:
            with urlopen(Request(URL, headers={'Range': f'bytes={start}-{end-1}'}),timeout=25) as r:
                if r.headers.get('Content-Range') != f'bytes {start}-{end-1}/{SIZE}':
                    raise OSError('Expected a partial archive')
                data = r.read(end-start)
                if len(data) == end-start:
                    return data
        except OSError:
            if attempt == 4:
                raise
    raise OSError('Short read')


if __name__ == '__main__':
    ROOT.mkdir(parents=True, exist_ok=True)
    if not (ROOT/'tail').exists():
        (ROOT/'tail').write_bytes(chunk(SIZE-TAIL,SIZE))
    with ZipFile(ROOT/'tail') as archive:
        entries = archive.infolist()
    def download(i):
        target = ROOT/f'{i}.jpg'
        if target.exists():
            return
        name = f'hw_dataset/{i}/original{i}/Сканы/1.jpg'
        j = next(j for j,e in enumerate(entries) if e.filename.lower()==name.lower())
        start, end = [SIZE-TAIL+e.header_offset for e in entries[j:j+2]]
        payload = chunk(start,end)
        # Locate the entry with the original central directory and verify its CRC.
        with ZipFile(BytesIO(payload+(ROOT/'tail').read_bytes())) as archive:
            entry = archive.infolist()[j]
            entry.header_offset = 0
            entry._end_offset = len(payload)
            data = archive.read(entry)
        target.write_bytes(data)
        print(i,len(data),flush=True)
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(download, range(14)))
