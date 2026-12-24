# Plottery — рабочий контекст Codex

Основной продукт — локальная веб-студия Vue с Go/WASM. Веб-мастер загружает Worker при подключении Web Serial. SIM доступен во внутренней тестовой сборке. IndexedDB хранит работы. Сервис-воркер готовит статическую сборку для работы без сети. Общий Go-модуль используется также в CLI и отдельной HTML-пробе. Портом в браузере владеет Web Serial.

Начни с [указателя проекта](docs/README.md) и открой только разделы по задаче. Для сквозной диагностики есть проектный навык [$plottery-trace](.agents/skills/plottery-trace/SKILL.md). Источники текущего поведения — исполняемый код, тесты и наблюдение в нужном режиме. [Итерации](docs/iterations.md) и `research/` описывают условия конкретных опытов.

## Работа с задачей

Общайся по-русски. Перед работой коротко объясни, что затронешь и как проверишь результат. При просьбе обсудить, оценить или предложить варианты работай в чате без правок. Разделяй предложения и принятые решения. Если пользователь попросил сначала показать список или ТЗ, дождись явного согласования перед реализацией. Не запрашивай повторно уже данное разрешение.

Выбирай навыки по задаче. Для одной задачи веди один согласованный перечень требований и проверок.

| Задача | Навык |
| --- | --- |
| Обсудить идею, подготовить или пересмотреть ТЗ, разбить работу на этапы | [$plottery-planning](.agents/skills/plottery-planning/SKILL.md) |
| Определить поведение функции, условия доступа и последствия для других сценариев | [$plottery-design](.agents/skills/plottery-design/SKILL.md) |
| Спроектировать экран, внести точечную правку или сравнить результат с макетом | [$plottery-ui](.agents/skills/plottery-ui/SKILL.md) |
| Подобрать и согласовать названия, подсказки, ошибки и обучение | [$plottery-writing](.agents/skills/plottery-writing/SKILL.md) |
| Сравнить параметры, проверить геометрию, прогноз времени или лимиты | [$plottery-calculations](.agents/skills/plottery-calculations/SKILL.md) |
| Составить план проверок, проверить требования и регрессии | [$plottery-testing](.agents/skills/plottery-testing/SKILL.md) |
| Воспроизвести сбой, установить причину и проверить исправление | [$plottery-debugging](.agents/skills/plottery-debugging/SKILL.md) |

Для новой задачи с правками проверь состояние Git и до первой правки создай отдельную ветку от локальной `main` в каждом затронутом репозитории, если пользователь не попросил иначе. Продолжай начатую задачу в её ветке. Береги чужие изменения. Согласование ТЗ само по себе не разрешает коммит, слияние или отправку изменений.

После правки проследи прямые и косвенные зависимости. Сверь логику, интерфейс, обучение, тексты, данные и тесты в затронутых сценариях. Проверь итоговый diff и новые файлы. Сообщи результат, расхождения и что осталось непроверенным. Сторонние проблемы опиши отдельно без расширения задачи.

## Планирование изменений

[OpenSpec и Codex](docs/openspec.md) связывает [очередь задач](docs/roadmap.md) с проверяемыми изменениями. Для новой функции или изменения контракта найди соответствующий раздел `openspec/specs/` и активный план через `.\scripts\openspec.cmd list`. Если план есть, продолжай его. Изменения поведения фиксируй в `openspec/changes/`, сверяй шаги с тестами. Для небольших правок без изменения поведения отдельный план не нужен.

В Windows вместо команды `openspec` из навыков используй `.\scripts\openspec.cmd` из корня. В конце проверь `.\scripts\openspec.cmd validate --all --strict --no-interactive` и `node scripts/check-docs.mjs`. Основные спецификации отражают принятое поведение. Активный план не заменяет документацию и не означает готовность функции.

## Маршруты изменений

Пути Vue ниже относительно `apps/vue/src/`, Go относительно `apps/go/`.

| Запрос | Ищи в коде | Сначала прочитай |
| --- | --- | --- |
| Локальный пилот, email, тарифы, панель, автономный повтор | `pilot/` → `admin/Admin.vue` → `deploy/web.mjs` → `apps/server/internal/httpapi/` → `service/` → `store/` | [Пилот](docs/technical/pilot.md) и [Учёт](docs/technical/access.md) |
| Первый вход, профиль, документ исчез, импорт | `App.vue` → `data/store.ts` → `repository.ts` или `document-file.ts` | [Данные](docs/technical/data.md) |
| Курсор, перенос, вставки, отмена | `editor/SheetWriting.vue` → `data/paragraphs.ts` → `rendering/document-layout.ts`, `editor/document-history.ts` → `editor/history.ts` | [Раскладка](docs/technical/rendering.md) |
| Почерк, начертания, мастерская | `handwriting/HandDropdown.vue`, `handwriting/engine.ts`, `runtime/pen.js`, `ProfilePanel.vue`, `workshop.ts` | [Редактор](docs/flows/editor.md) |
| Лекция из ИИ, промпт, Markdown, Mermaid | `editor/LectureImport.vue` → `editor/lecture.ts` → `App.vue` | [Формат](docs/flows/lectures.md) |
| Пауза, смена версии, прогноз | `plotter/print-session.ts`, `print-steps.ts`, `timing.ts`, `PrintStatus.vue` → `internal/plotter/page_controls.go` | [Время](docs/technical/timing.md) и [протокол](docs/technical/printing.md) |
| Фото, схема, SVG, PDF | `editor/image/trace.worker.ts` → `labels.ts`, `trace.ts` → `rendering/image-strokes.ts`, `editor/sketch/` → `rendering/` → `exports.ts` | [Вывод](docs/technical/rendering.md#ветки-вывода) |
| Поля, A4, сгиб, смещение | `data/notebook-paper.ts` → `plotter/notebook-layout.ts` → `bed.ts` → `bed-export.ts` | [Бумага](docs/flows/paper.md) |
| Печать, повтор, смена страницы | `plotter/PrintAction.vue` → `BedDialog.vue` → `PlotterControls.vue` → `controller.ts` → `web.ts` → `cmd/webstudio/main_js.go` → `internal/plotter/page.go` | [Сценарий](docs/flows/printing.md) и [контракт](docs/technical/printing.md) |
| Веб-мастер, перенос профиля и автономная загрузка | `plotter/web.ts` → `cmd/webstudio/`, `data/library-file.ts`, `offline.ts` | [Веб-печать](docs/flows/printing.md#подключение-в-браузере) и [данные](docs/technical/data.md) |
| Изолированный HTML для BtWriter | `cmd/webtrial/` → `internal/plotter/serial_trial.go`, `scripts/build-web-trial.mjs` от корня | [Проба Web Serial](docs/flows/web-trial.md) |
| Обрыв USB, остановка, смена порта | `internal/plotter/` → `stop.go`, `positioning.go`, `calibration.go`, `stroke.go` | [Диагностика](docs/flows/troubleshooting.md) |
| Сборка или перенос пути | `scripts/`, `Makefile`, `.github/workflows/web.yml` | [Карта](docs/technical/architecture.md) и [команды](docs/technical/development.md) |

## Работа с Go

- [Карта Go](docs/technical/go.md) ведёт от `main.go` через `internal/cli` и от `cmd/webstudio/main_js.go` через Worker. `internal/plotter` владеет сеансом. Формат листа в `internal/sheet`, расчёт траектории в `internal/motion`, протокол устройства в `internal/grbl`.
- Точечный тест печати запускай в `./internal/plotter` относительно модуля. При изменении сообщений обновляй диспетчер, `plotter/protocol.ts` и `plotter/web.ts` вместе.
- Для правок интерфейса воспроизведи нужную строку [проверки UX](docs/ux-review.md). Проверь новый и существующий профиль и переход с компактного экрана.

## Инварианты

- По умолчанию используется «Студия». «Классика» выбирается в профиле. Макет не должен менять печатную геометрию. При изменении хранилища проверь [восстановление записей](docs/technical/data.md#что-происходит-при-сбое-записи) до первого `syncDocument`.
- `.plottery-doc.json` переносит редактируемые `Records`. `.plottery.json` описывает физические штрихи одной страницы. В редакторе индекс с нуля, у задания `page.number` и истории номер с единицы.
- Разворот определяется первой стороной и индексом. Слева `lower`, справа `upper`. Для прямой тетради `upright-left/right`. Поправка задаётся в координатах читаемой страницы до поворота. Модель стола одна — [internal/sheet/bed-model.json](apps/go/internal/sheet/bed-model.json).
- Предпросмотр и печать используют общую раскладку. Проверяй реальную SVG-геометрию в DOM. Ввод хранит позиции UTF-16, перо обрабатывает NFC. Не теряй исходные позиции при изменении нормализации.
- Обычный запуск печатает одну страницу. «Печатать разворот» отдельно подтверждает пару lower → upper на неподвижной тетради. Проверка обеих сторон до движения, переход только после парковки левой внутри одного запуска Go. При ошибке или остановке продолжение запрещено. Подтверждение укладки, проверка старта и запуск различаются. Прогресс `sent === strokes` ещё допускает движение. Успех требует подтверждённой парковки. При `paused` запуск остаётся активным. После парковки `reminder` напоминает о готовности страницы или всей пары. `turnPage` просит перелистнуть после правой при наличии следующей страницы. Одиночная печать сохраняет номер и сторону, `page.single` в задании и `singlePage` в статусе исключают переход дальше.
- Для сопоставления статуса и архива используется SHA-256 точных байтов задания. Сверяй `run`, `phase`, `busy` и `jobDigest`.
- Загруженные через `import.meta.glob` скрипты, `go:embed`, файлы с тегами сборки и суффиксами ОС, данные CLI и исследовательские импорты проверяй до удаления. Не редактируй сгенерированные `dist/`, `build/` вручную.
- Для проверки кода используй временный профиль, SIM или файлы без порта. `scripts/plottery-sheet.cmd` по умолчанию открывает COM3. Для согласованных проб на устройстве используй указанное в задаче положение каретки и состояние пера. Не запрашивай повторное подтверждение уже разрешённой пробы. Не удаляй пользовательские работы, калибровки и личные файлы из `local/`.

## Проверки из корня

```sh
npm --prefix apps/vue test
npm --prefix apps/vue run build
npm --prefix apps/vue run test:browser
npm --prefix apps/vue run build:pilot
npm --prefix apps/vue run test:pilot
go -C apps/go test ./...
go -C apps/go vet ./...
go -C apps/server test ./...
go -C apps/server vet ./...
node scripts/check-docs.mjs
```

`npm --prefix apps/vue ci` нужен при первом развёртывании. В Windows без инструментов в PATH используй `.\scripts\studio.cmd test`, `.\scripts\studio.cmd build` и `.\scripts\studio.cmd test-go`. Для проверки сайта используй `.\scripts\studio.cmd web` на localhost:4317, временный профиль Chrome и [сценарии проверки](docs/technical/development.md#проверки). Файлы заданий проверяет `.\tests\plotter\run.cmd -Check` без подключения.

При пользовательском изменении обнови соответствующий сценарий и проверку. При изменении формата или границы процессов обнови техническую страницу. При новой теме добавь вход в [индекс](docs/README.md). В результате различай проверки браузера, имитацию Worker и USB, настоящий Go SIM, сборку и наблюдение на бумаге.
