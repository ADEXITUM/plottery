# Plottery — рабочий контекст Codex

Основной продукт — локальная веб-студия Vue с Go/WASM. Веб-мастер загружает Worker при подключении SIM или Web Serial. IndexedDB хранит работы. Сервис-воркер готовит статическую сборку для работы без сети. Один Go-модуль также используется для desktop, CLI и отдельной браузерной пробы. В desktop-режиме Go создаёт окно Wails, встраивает собранную Vue-студию и владеет портом. В CLI тот же модуль проверяет файлы и управляет сеансом из консоли. В пробе Web Serial портом владеет браузер, отдельный Worker запускает Go/WASM. Слова «агент плоттера» в старых материалах относятся к Go-программе.

Начни с [указателя проекта](docs/README.md) и открой только разделы по задаче. Для сквозной диагностики есть проектный навык [$plottery-trace](.agents/skills/plottery-trace/SKILL.md). Источники текущего поведения — исполняемый код, тесты и наблюдение в нужном режиме. [Итерации](docs/iterations.md) и `research/` описывают условия конкретных опытов.

## Планирование изменений

[OpenSpec и Codex](docs/openspec.md) связывает [очередь задач](docs/roadmap.md) с проверяемыми изменениями. Для новой функции или изменения контракта найди соответствующий раздел `openspec/specs/` и активный план через `.\scripts\openspec.cmd list`. Если план есть, продолжай его. Изменения поведения фиксируй в `openspec/changes/`, сверяй шаги с тестами. Для небольших правок без изменения поведения отдельный план не нужен.

В Windows вместо команды `openspec` из навыков используй `.\scripts\openspec.cmd` из корня. В конце проверь `.\scripts\openspec.cmd validate --all --strict --no-interactive` и `node scripts/check-docs.mjs`. Основные спецификации отражают принятое поведение. Активный план не заменяет документацию и не означает готовность функции.

## Маршруты изменений

Пути Vue ниже относительно `apps/vue/src/`, Go относительно `apps/go/`.

| Запрос | Ищи в коде | Сначала прочитай |
| --- | --- | --- |
| Первый вход, профиль, документ исчез, импорт | `App.vue` → `data/store.ts` → `repository.ts` или `document-file.ts` | [Данные](docs/technical/data.md) |
| Курсор, перенос, вставки, отмена | `editor/SheetWriting.vue` → `data/paragraphs.ts` → `rendering/document-layout.ts`, `editor/document-history.ts` → `editor/history.ts` | [Раскладка](docs/technical/rendering.md) |
| Почерк, начертания, мастерская | `handwriting/HandDropdown.vue`, `handwriting/engine.ts`, `runtime/pen.js`, `ProfilePanel.vue`, `workshop.ts` | [Редактор](docs/flows/editor.md) |
| Лекция из ИИ, промпт, Markdown, Mermaid | `editor/LectureImport.vue` → `editor/lecture.ts` → `App.vue` | [Формат](docs/flows/lectures.md) |
| Пауза, смена версии, прогноз | `plotter/print-session.ts`, `print-steps.ts`, `timing.ts`, `PrintStatus.vue` → `internal/plotter/page_controls.go` | [Время](docs/technical/timing.md) и [протокол](docs/technical/printing.md) |
| Фото, схема, SVG, PDF | `editor/image/trace.worker.ts` → `labels.ts`, `trace.ts` → `rendering/image-strokes.ts`, `editor/sketch/` → `rendering/` → `exports.ts` | [Вывод](docs/technical/rendering.md#ветки-вывода) |
| Поля, A4, сгиб, смещение | `data/notebook-paper.ts` → `plotter/notebook-layout.ts` → `bed.ts` → `bed-export.ts` | [Бумага](docs/flows/paper.md) |
| Печать, повтор, смена страницы | `plotter/PrintAction.vue` → `BedDialog.vue` → `DesktopControls.vue` → `desktop.ts` → `cmd/plottery/bridge.go` → `internal/plotter/page.go` | [Сценарий](docs/flows/printing.md) и [контракт](docs/technical/printing.md) |
| Веб-мастер, перенос профиля и автономная загрузка | `plotter/web.ts` → `cmd/webstudio/`, `data/library-file.ts`, `offline.ts` | [Веб-печать](docs/flows/printing.md#подключение-в-браузере) и [данные](docs/technical/data.md) |
| Изолированный HTML для BtWriter | `cmd/webtrial/` → `internal/plotter/serial_trial.go`, `scripts/build-web-trial.mjs` от корня | [Проба Web Serial](docs/flows/web-trial.md) |
| Обрыв USB, остановка, смена порта | `internal/plotter/` → `stop.go`, `desktop_position.go`, `desktop_calibration.go`, `stroke.go` | [Диагностика](docs/flows/troubleshooting.md) |
| Сборка или перенос пути | `scripts/`, `Makefile`, `.github/workflows/desktop-builds.yml`, `apps/vue/dev/` | [Карта](docs/technical/architecture.md) и [команды](docs/technical/development.md) |

## Работа с Go

- [Карта Go](docs/technical/go.md) ведёт от `main.go` через `internal/cli` и от `cmd/plottery/main.go` через Wails. `internal/plotter` владеет сеансом. Формат листа в `internal/sheet`, расчёт траектории в `internal/motion`, протокол устройства в `internal/grbl`.
- Точечный тест печати запускай в `./internal/plotter` относительно модуля. При изменении API [обнови и проверь типы](docs/technical/development.md#изменение-моста-wails). Методы для Vue принадлежат `Desktop`. Служебные методы `Service` напрямую не публикуются.
- Для правок интерфейса воспроизведи нужную строку [проверки UX](docs/ux-review.md). Проверь новый и существующий профиль и переход с компактного экрана.

## Инварианты

- По умолчанию используется «Студия». «Классика» выбирается в профиле. Макет не должен менять печатную геометрию. При изменении хранилища проверь [восстановление записей](docs/technical/data.md#что-происходит-при-сбое-записи) до первого `syncDocument`.
- `.plottery-doc.json` переносит редактируемые `Records`. `.plottery.json` описывает физические штрихи одной страницы. У браузерного сообщения поле `page` с нуля, у задания `page.number` и истории номер с единицы.
- Разворот определяется первой стороной и индексом. Слева `lower`, справа `upper`. Для прямой тетради `upright-left/right`. Поправка задаётся в координатах читаемой страницы до поворота. Модель стола одна — [internal/sheet/bed-model.json](apps/go/internal/sheet/bed-model.json).
- Предпросмотр и печать используют общую раскладку. Проверяй реальную SVG-геометрию в DOM. Ввод хранит позиции UTF-16, перо обрабатывает NFC. Не теряй исходные позиции при изменении нормализации.
- Один запуск печатает одну страницу. Подтверждение укладки, проверка старта и запуск различаются. Прогресс `sent === strokes` ещё допускает движение. Успех требует подтверждённой парковки. При `paused` запуск остаётся активным. После парковки `reminder` напоминает о готовности каждой страницы. `turnPage` просит перелистнуть после правой при наличии следующей страницы. Одиночная печать сохраняет номер и сторону, `page.single` в задании и `singlePage` в статусе исключают переход дальше.
- Для сопоставления статуса и архива используется SHA-256 точных байтов задания. Сверяй `run`, `phase`, `busy` и `jobDigest`. При смене Wails API обновляй TypeScript и Go совместно.
- Загруженные через `import.meta.glob` скрипты, `go:embed`, файлы с тегами сборки и суффиксами ОС, данные CLI и исследовательские импорты проверяй до удаления. Не редактируй сгенерированные `dist/`, `studio.zip` и `build/` вручную.
- Для проверки кода используй временный профиль, SIM или файлы без порта. `scripts/plottery-sheet.cmd` по умолчанию открывает COM3. Физические пробы выполняются по отдельному запросу с оператором. Не удаляй пользовательские работы, калибровки и личные файлы из `local/`.

## Проверки из корня

```sh
npm --prefix apps/vue test
npm --prefix apps/vue run build
go -C apps/go test ./...
go -C apps/go vet ./...
node scripts/check-docs.mjs
```

`npm --prefix apps/vue ci` нужен при первом развёртывании. В Windows без инструментов в PATH используй `.\scripts\studio.cmd test`, `.\scripts\studio.cmd build` и `.\scripts\build-desktop.cmd test`. В `build/` поддерживай один `Plottery.exe` без копий с суффиксами. Для изменения настольного пути пересобери `.\scripts\build-desktop.cmd`, затем запусти `.\scripts\build-desktop.cmd test-desktop`. Файлы заданий проверяет `.\tests\plotter\run.cmd -Check` без подключения.

При пользовательском изменении обнови соответствующий сценарий и проверку. При изменении формата или границы процессов обнови техническую страницу. При новой теме добавь вход в [индекс](docs/README.md). В результате различай проверки браузера, имитацию моста, настоящий Go SIM, сборку и наблюдение на бумаге.
