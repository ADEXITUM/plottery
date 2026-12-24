# Архитектура и карта кода

[Справочник](../README.md) · [Сборка](development.md) · [Данные](data.md) · [Раскладка](rendering.md) · [Печать](printing.md)

## Точки входа и разница режимов

[Vue](../../apps/vue/src/main.ts) открывает [редактор](../../apps/vue/src/App.vue), [локальную библиотеку](data.md) и мастер печати. На этапе сборки вместе со студией поставляются шрифты и Go/WASM. [Service Worker](../../apps/vue/src/offline.ts) готовит автономную версию.

Видимая вкладка проверяет сборку каждые пять минут, при возвращении в окно с интервалом от 30 секунд и после восстановления сети. [Обработчик установки](../../apps/vue/dev/offline-worker.js) проверяет SHA-256 каждого файла перед активацией. При расхождении остаётся предыдущая версия. В Cache Storage хранится соответствие открытых клиентов и их прежних сборок. Это сохраняет доступ к отложенным модулям даже при перезапуске обработчика. При следующей активации освобождаются кэши, которые уже никто не использует. Новая навигация открывает готовую сборку. [Кнопка обновления](../../apps/vue/src/editor/StudioUpdate.vue) доступна после отключения плоттера и сохраняет документ перед перезагрузкой.

```mermaid
flowchart LR
  UI[Vue] --> DB[IndexedDB]
  UI --> A[web.ts]
  A <-->|сообщения| W[Worker с Go/WASM]
  W --> S[Go SIM]
  A <-->|Web Serial| U[BtWriter]
```

[Контроллер](../../apps/vue/src/plotter/controller.ts) принимает статус. [Адаптер](../../apps/vue/src/plotter/web.ts) запрашивает порт из действия пользователя, удерживает блокировку, передаёт байты между [Worker](../../apps/vue/src/plotter/engine.worker.js) и Web Serial. Через тот же Worker идёт SIM. [CLI](../../apps/go/main.go) и [изолированная проба](../flows/web-trial.md) запускаются отдельно.

## Где менять Vue

Пути в этом разделе даны от [apps/vue/src](../../apps/vue/src/).

| Область | Начните здесь | Что проследить дальше |
| --- | --- | --- |
| Состояние экрана | [App.vue](../../apps/vue/src/App.vue) | `selectPaper`, `changeText`, `turnPage`, `download`. [document-history.ts](../../apps/vue/src/editor/document-history.ts) ведёт историю правок. [print-session.ts](../../apps/vue/src/plotter/print-session.ts) управляет сеансом и версиями через `printCurrent` и `resumePrint`, [print-steps.ts](../../apps/vue/src/plotter/print-steps.ts) переключает шаги мастера. Основные стили в [studio.scss](../../apps/vue/src/studio.scss). Студия использует [единый макет](../../apps/vue/src/new-design.scss) |
| Модель и запись | [data](../../apps/vue/src/data/) | `model.ts` описывает форму, `store.ts` управляет жизненным циклом, `repository.ts` вводом-выводом, `document-file.ts` переносом |
| Главная Студии, знакомство и библиотека | [editor](../../apps/vue/src/editor/) | `StudioHome.vue`, `StudioGuide.vue`, `StudioLibrary.vue`, `DocumentFiles.vue` и обработчики открытия в `App.vue` |
| Ввод и курсор | [SheetWriting.vue](../../apps/vue/src/editor/SheetWriting.vue), [SheetPreview.vue](../../apps/vue/src/editor/SheetPreview.vue) | `paragraphs.ts` меняет текст и привязки, `history.ts` хранит отмену, `zoom.ts` выбирает экранный масштаб, `document-layout.ts` возвращает координаты |
| Бумага | [notebook-paper.ts](../../apps/vue/src/data/notebook-paper.ts) | `NotebookProfiles`, `FirstNotebookPage`, `CellMeasurements`, `PaperMargins`, `PrintAlignment` → `notebook-layout.ts` |
| Буквы | [handwriting](../../apps/vue/src/handwriting/) | `StylePicker` объединяет `HandComparison`, `HandAlphabet` и `HandReview`. `GlyphEditor` редактирует личные штрихи, `engine.ts` подключает перо |
| Объекты | [BlockEditor.vue](../../apps/vue/src/editor/BlockEditor.vue) | `ObjectSettings`, `ObjectHandles`, `PlacementOverlay`, `DiagramInspector`. Импорт в [image](../../apps/vue/src/editor/image/), Excalidraw в [sketch](../../apps/vue/src/editor/sketch/) |
| Вывод | [rendering](../../apps/vue/src/rendering/) | `pages.ts` и `document-layout.ts`, затем `scanner.ts`, `exports.ts` или `plotter/bed-export.ts` |
| Мастер | [plotter](../../apps/vue/src/plotter/) | `BedDialog` готовит геометрию и состояние шагов. `PlotterControls` вызывает Go. `PrintStatus` отображает состояние. `print-archive.ts` пишет историю |

## Где менять Go

Один модуль Go объединяет веб-студию, консоль и изолированную пробу.

| Задача | Открыть |
| --- | --- |
| Диспетчер Worker и операции Vue | [cmd/webstudio](../../apps/go/cmd/webstudio/), [webserial](../../apps/go/internal/webserial/) |
| Проба Web Serial | [cmd/webtrial](../../apps/go/cmd/webtrial/), `main_js.go` и `trial.js` |
| Флаги и предварительная проверка очереди | [cli](../../apps/go/internal/cli/), `run.go` и `sheet.go` |
| Геометрия листа и разворот | [sheet](../../apps/go/internal/sheet/), `job.go` и `spread.go` |
| Перемещения и вычислительная геометрия | [motion](../../apps/go/internal/motion/), `planner.go`, `path.go` и `status.go` |
| Операции, положение, калибровка, захват порта и SIM | [plotter](../../apps/go/internal/plotter/), `plotter_service.go`, `page.go`, `connection.go`, `stroke.go` и `stop.go` |
| Последовательный протокол | [grbl](../../apps/go/internal/grbl/), `probe.go` и `status.go` |

## Зависимости, которые легко пропустить

- [internal/sheet/bed-model.json](../../apps/go/internal/sheet/bed-model.json) импортируется в Vue и встраивается в Go. [Иконка Vue](../../apps/vue/src/assets/plottery.png) используется генератором Windows. Полная сборка требует обеих папок.
- Модуль `handwriting/runtime/passages.js` читают исследования длинных текстов. React и ReactDOM загружаются для Excalidraw. Статический поиск обычных импортов не видит всех потребителей.
- [Типы сообщений](../../apps/vue/src/plotter/protocol.ts) меняются вместе с диспетчером Go и статусом Service.
- [Траектории проб](../../tests/plotter/jobs/) читают Go-тесты из директории пакета `internal/plotter`. [scenarios.js](../../tests/plotter/scenarios.js) и [эксперименты](../../research/handwriting/) загружаются через алиасы Vite. Перенос любой из этих папок проверяйте и в браузере.
