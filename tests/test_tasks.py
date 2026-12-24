"""Exercise the checker in disposable repositories, including the Git index."""

import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


class TaskChecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull,
                        PYTHONIOENCODING="utf-8")
        self.tasks = self.root / "docs/tasks"
        self.tasks.mkdir(parents=True)
        self.status = self.root / "docs/STATUS.md"
        self.ledger = self.root / "docs/task-revisions.tsv"
        (self.root / "tools").mkdir()
        shutil.copy(Path(__file__).resolve().parents[1] / "tools/check_tasks.py",
                    self.root / "tools")
        self.git("init", "-q")
        self.ledger.write_bytes("Файл\tSHA-256\tИзменения\n".encode())
        self.first = self.register("001-test.md", "Цена 1", "Первая редакция")
        self.git("add", "docs")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "commit", "-qm", "Fixture")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, env=self.env, check=True)

    def register(self, name, text, note):
        path = self.tasks / name
        path.write_bytes(text.encode("utf-8"))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        with self.ledger.open("a", encoding="utf-8", newline="\n") as output:
            print(name, digest, note, sep="\t", file=output)
        self.status.write_text(
            f"- **Текущая задача** — [ТЗ №1 · Проверка](tasks/{name}). "
            "Эта версия ТЗ утверждена автором.\n"
            "- **Статус** — Реализация\n- **Ветка** — test\n"
            "- **Выполнено** — Регистрация\n- **Осталось** — Проверки\n"
            "- **Блокеры** — нет\n- **Проверки** — нет\n"
            "- **Следующий шаг** — Проверить реестр\n", encoding="utf-8")
        return path

    def check(self, expected, *, fails=False, staged=False):
        command = [sys.executable, "tools/check_tasks.py"]
        if staged:
            command.append("--staged")
        result = subprocess.run(command, cwd=self.root, env=self.env,
                                capture_output=True, encoding="utf-8")
        self.assertEqual(result.returncode, int(fails), result.stderr or result.stdout)
        self.assertIn(expected, result.stderr if fails else result.stdout)

    def test_new_revisions_and_resume(self):
        (self.tasks / "TEMPLATE.md").write_bytes(b"template")
        self.check("001-test.md")
        self.register("001-test-v2.md", "Цена 2", "Цена выросла с 1 до 2")
        self.check("001-test-v2.md")
        self.register("001-test-v3.md", "Цена 3", "Цена выросла с 2 до 3")
        self.check("001-test-v3.md")
        self.assertEqual(self.first.read_text(encoding="utf-8"), "Цена 1")
        self.first.unlink()
        self.check("001-test.md — отсутствует", fails=True)

    def test_stages_and_revisions(self):
        for name, stage, note in [
                ("001-1-first.md", "1.1", "Первая редакция"),
                ("001-2-next.md", "1.2", "Первая редакция"),
                ("001-1-first-v2.md", "1.1", "Новая редакция")]:
            self.register(name, "Текст", note)
            self.check("нужна ссылка", fails=True)
            text = self.status.read_text(encoding="utf-8").replace("№1 ", "№" + stage + " ")
            self.status.write_text(text, encoding="utf-8")
            self.check(name)
            self.git("add", "docs")
            self.check(name, staged=True)

    def test_stage_gap(self):
        self.register("001-2-next.md", "Текст", "Первая редакция")
        self.register("001-2-next-v3.md", "Другой текст", "Правка")
        self.check("ожидается 001-2-next-v2.md", fails=True)

    def test_one_character(self):
        self.first.write_text("Цена 0", encoding="utf-8")
        self.check("контрольная сумма не совпадает", fails=True)

    def test_replaced_checksum(self):
        old = hashlib.sha256(self.first.read_bytes()).hexdigest()
        self.first.write_bytes(b"changed")
        new = hashlib.sha256(self.first.read_bytes()).hexdigest()
        self.ledger.write_bytes(self.ledger.read_bytes().replace(old.encode(), new.encode()))
        self.check("записи из HEAD", fails=True)

    def test_stale_status(self):
        previous = self.status.read_bytes()
        self.register("001-test-v2.md", "Цена 2", "Изменена цена")
        self.status.write_bytes(previous)
        self.check("нужна ссылка на 001-test-v2.md", fails=True)

    def test_unregistered_file(self):
        (self.tasks / "001-test-v2.md").write_bytes(b"unapproved")
        self.check("Нет записи", fails=True)

    def test_missing_revision(self):
        self.register("001-test-v3.md", "Цена 3", "Изменена цена")
        self.check("ожидается 001-test-v2.md", fails=True)

    def test_missing_description(self):
        self.register("001-test-v2.md", "Цена 2", "")
        self.check("описание изменений", fails=True)

    def test_git_line_endings(self):
        self.register("001-test-v2.md", "Строка\r\n", "Добавлена строка")
        self.check("нужны переносы LF", fails=True)

    def test_incomplete_index(self):
        self.register("001-test-v2.md", "Цена 2", "Изменена цена")
        self.git("add", "docs/STATUS.md", "docs/task-revisions.tsv")
        self.check("Индекс Git", fails=True, staged=True)
        self.git("add", "docs/tasks")
        self.check("001-test-v2.md", staged=True)

    def test_wrong_content_only_in_index(self):
        original = self.first.read_bytes()
        self.first.write_bytes(b"changed")
        self.git("add", "docs/tasks")
        self.first.write_bytes(original)
        self.check("Индекс Git", fails=True, staged=True)

    def test_deleted_history(self):
        self.first.unlink()
        self.ledger.write_bytes(self.ledger.read_bytes().splitlines(keepends=True)[0])
        self.check("записи из HEAD", fails=True)

    def test_swapped_versions(self):
        second = self.register("001-test-v2.md", "Новый текст", "Изменён текст")
        first, last = self.first.read_bytes(), second.read_bytes()
        self.first.write_bytes(last)
        second.write_bytes(first)
        self.check("контрольная сумма не совпадает", fails=True)

    def test_missing_approval(self):
        text = self.status.read_text(encoding="utf-8")
        self.status.write_text(text.replace("утверждена", "предложена"), encoding="utf-8")
        self.check("отметка об утверждении", fails=True)

    def test_resume_and_acceptance(self):
        text = self.status.read_text(encoding="utf-8")
        for stage in ("Реализация", "Проверка", "Ожидание приёмки", "Завершено"):
            self.status.write_text(text.replace("Реализация", stage), encoding="utf-8")
            self.check("001-test.md")
        self.status.write_text(text.replace("**Ветка**", "**Статус**"), encoding="utf-8")
        self.check("поле «Статус»", fails=True)
        self.status.write_text(text.replace("Проверить реестр", ""), encoding="utf-8")
        self.check("поле «Следующий шаг»", fails=True)

    def test_first_registration(self):
        # Simulate a repository without any previously committed tasks.
        self.git("rm", "--cached", "-qr", "docs")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "commit", "-qm", "Start without task history")
        self.check("001-test.md")
        self.check("Индекс Git", fails=True, staged=True)
        self.git("add", "docs")
        self.check("001-test.md", staged=True)


if __name__ == "__main__":
    unittest.main()
