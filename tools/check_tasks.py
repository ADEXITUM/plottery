"""Read-only verification of approved task revisions and the current task."""

import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
LEDGER = "docs/task-revisions.tsv"
STATUS = "docs/STATUS.md"
TASKS = "docs/tasks"
NAME = re.compile(r"([0-9]+)-([^/\\]+?)(?:-v([0-9]+))?\.md")
FIELDS = ("Текущая задача", "Статус", "Ветка", "Выполнено", "Осталось",
          "Блокеры", "Проверки", "Следующий шаг")


def task_number(number, slug):
    stage = re.match(r"([1-9][0-9]*)-.+", slug)
    return str(int(number)) + ("." + stage[1] if stage else "")


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def read_ledger():
    data = (ROOT / LEDGER).read_bytes()
    if b"\r" in data:
        raise ValueError(f"{LEDGER} — нужны переносы LF, чтобы Git сохранил точные байты")
    if git("ls-tree", "--name-only", "HEAD", "--", LEDGER):
        original = git("show", f"HEAD:{LEDGER}")
        if not data.startswith(original):
            raise ValueError(f"{LEDGER} — изменены или удалены записи из HEAD")
    else:
        # The first installation must also protect tasks predating the ledger.
        changed = git("diff", "--no-renames", "--name-only", "--diff-filter=DMT",
                      "HEAD", "--", TASKS, f":(exclude){TASKS}/TEMPLATE.md")
        if changed:
            raise ValueError(f"Изменены исходные ТЗ из HEAD — {changed.decode().strip()}")

    lines = data.decode("utf-8").splitlines()
    if len(lines) < 2 or lines[0] != "Файл\tSHA-256\tИзменения" or not data.endswith(b"\n"):
        raise ValueError(f"{LEDGER} — пустой или неполный реестр")

    entries = {}
    latest = {}
    for line_no, line in enumerate(lines[1:], 2):
        fields = line.split("\t")
        if len(fields) != 3 or not fields[2].strip():
            raise ValueError(f"{LEDGER}:{line_no} — нужны имя, сумма и описание изменений")
        name, digest, changes = fields
        match = NAME.fullmatch(name)
        if not match or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"{LEDGER}:{line_no} — неверное имя или сумма")
        number, slug, version = match.groups()
        key = task_number(number, slug)
        if key in latest:
            base, previous = latest[key]
            expected = f"{base}-v{previous + 1}.md"
            if name != expected or changes.strip() == "Первая редакция":
                raise ValueError(f"{name} — ожидается {expected} с описанием изменений")
            latest[key] = (base, previous + 1)
        else:
            if version is not None:
                raise ValueError(f"{name} — отсутствует первая редакция")
            if changes != "Первая редакция":
                raise ValueError(f"{name} — нужна отметка «Первая редакция»")
            latest[key] = (f"{number}-{slug}", 1)
        entries[name] = digest
    return entries


def check(staged):
    for name in (LEDGER, STATUS, TASKS):
        if (ROOT / name).is_symlink():
            raise ValueError(f"{name} — недопустимая символическая ссылка")
    entries = read_ledger()
    folder = ROOT / TASKS
    files = {p.name for p in folder.glob("*.md") if p.name != "TEMPLATE.md"}
    for name, digest in entries.items():
        path = folder / name
        if name not in files or not path.is_file() or path.is_symlink():
            raise ValueError(f"{name} — отсутствует обычный файл ТЗ")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"{name} — контрольная сумма не совпадает")
        if b"\r" in data:
            raise ValueError(f"{name} — нужны переносы LF, чтобы Git сохранил точные байты")
    unknown = files - entries.keys()
    if unknown:
        raise ValueError("Нет записи в реестре — " + ", ".join(sorted(unknown)))

    current = next(reversed(entries))
    number = task_number(*NAME.fullmatch(current).groups()[:2])
    lines = (ROOT / STATUS).read_text(encoding="utf-8").splitlines()
    tasks = [line for line in lines if "**Текущая задача**" in line]
    if len(tasks) != 1 or not re.fullmatch(
        rf"- \*\*Текущая задача\*\* — \[ТЗ №{re.escape(number)}\b(?!\.\d)[^\]]*\]"
        rf"\(tasks/{re.escape(current)}\)\. Эта версия ТЗ утверждена автором\.", tasks[0]
    ):
        raise ValueError(f"{STATUS} — нужна ссылка на {current} и отметка об утверждении")
    for field in FIELDS:
        prefix = f"- **{field}** — "
        values = [line[len(prefix):].strip() for line in lines if line.startswith(prefix)]
        if len(values) != 1 or not values[0]:
            raise ValueError(f"{STATUS} — нужно одно заполненное поле «{field}»")

    if staged:
        paths = (LEDGER, STATUS, TASKS, f":(exclude){TASKS}/TEMPLATE.md")
        changed = git("diff", "--name-only", "--", *paths)
        missing = git("ls-files", "--others", "--", *paths)
        if changed or missing:
            raise ValueError("Индекс Git отличается от проверенных файлов — "
                             + (changed + missing).decode().strip())

    print(f"Проверено редакций ТЗ — {len(entries)}. Действующая — {current}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="сверить также индекс Git")
    args = parser.parse_args()
    try:
        check(args.staged)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Проверка ТЗ не пройдена. {error}")
