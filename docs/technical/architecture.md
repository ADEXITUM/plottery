# Архитектура и карта кода

[Справочник](../README.md) · [Сборка](development.md) · [Данные](data.md) · [Раскладка](rendering.md) · [Печать](printing.md)

В репозитории две части приложения. **Vue** хранит редактируемую работу, раскладывает страницы и строит траектории. **Go** предоставляет CLI, отвечает за соединение, команды и состояние плоттера. В режиме desktop Go запускает Wails, который открывает системный WebView и связывает JavaScript с методами Go.

[Веб-адаптер](../../apps/vue/src/plotter/web.ts) запускает [Go/WASM](../../apps/go/cmd/webstudio/main_js.go) при подключении симулятора или USB. Вне основной студии есть [браузерная проба BtWriter](../flows/web-trial.md). Она собирает ограниченный вход Go в WebAssembly и работает без Wails. Схема ниже показывает штатные пути.

```mermaid
flowchart TB
    subgraph Browser["Браузер"]
      V["Студия Vue"]
      V --> L["Хранилище сайта"]
    end
    V --> B["Worker · Go/WASM"]
    B --> SIM
    B -->|через окно Web Serial| USB
    subgraph App["Plottery в режиме desktop"]
      W["Go запускает Wails"] -->|studio.zip| UI["Vue в WebView"]
      UI --> D["Хранилище WebView"]
      UI -->|window.go.main.Desktop| G["Desktop и plotter.Service"]
      G -->|события Wails| UI
      G --> S["sheetSession"]
      G --> SIM["SIM"]
    end
    C["Отдельный процесс CLI"] -->|тот же код Go| H["Своя sheetSession"]
    S --> USB["USB / GRBL"]
    H --> USB
```

Стрелки к USB означают альтернативные сеансы. Порт принадлежит одному процессу. CLI и Wails делят исходники, модель стола и файлы настроек. Память процессов и текущие команды у них раздельны.

## Точки входа и разница режимов

| Запуск | Управление |
| --- | --- |
| [index.html](../../apps/vue/index.html) → [main.ts](../../apps/vue/src/main.ts) → [App.vue](../../apps/vue/src/App.vue) | Vue создаёт Pinia, подключает SCSS, читает хранилище и подписывается на события при наличии Wails |
| [main.go](../../apps/go/main.go) → [cli.Run](../../apps/go/internal/cli/run.go) | Консоль разбирает аргументы, проверяет файлы до открытия порта и запускает выбранную команду |
| [cmd/plottery/main.go](../../apps/go/cmd/plottery/main.go) | На Windows и macOS с тегом `desktop` запускается Wails. В релизе подключается `studio.zip`, при разработке работает Vite. `Bind` публикует методы `Desktop`. Повторный запуск активирует первое окно |
| [desktop-dev.mjs](../../apps/vue/dev/desktop-dev.mjs) | Запускает Vite и отладочную программу Windows. Горячие изменения Vue проходят через Vite. Новый Go-код требует перезапуска |
| [desktop-print.mjs](../../apps/vue/dev/desktop-print.mjs) | Прежний обработчик входящих документов. Веб-мастер работает независимо от него. Статический хостинг этого обработчика не содержит |

[shell.ts](../../apps/vue/src/plotter/shell.ts) изолирует объект Wails, буфер обмена, сохранение файла и приём внешних работ. Мастер и панель используют только команды плоттера и одну подписку на статус в [desktop.ts](../../apps/vue/src/plotter/desktop.ts). Подписка живёт вместе с редактором, включая время, когда мастер свёрнут.

## Где менять Vue

Пути в этом разделе даны от [apps/vue/src](../../apps/vue/src/).

| Область | Начните здесь | Что проследить дальше |
| --- | --- | --- |
| Состояние экрана | [App.vue](../../apps/vue/src/App.vue) | `selectPaper`, `changeText`, `turnPage`, `download`. [document-history.ts](../../apps/vue/src/editor/document-history.ts) ведёт историю правок. [print-session.ts](../../apps/vue/src/plotter/print-session.ts) управляет сеансом и версиями через `printCurrent` и `resumePrint`, [print-steps.ts](../../apps/vue/src/plotter/print-steps.ts) переключает шаги мастера. Основные стили в [studio.scss](../../apps/vue/src/studio.scss). [DesignSwitch](../../apps/vue/src/components/DesignSwitch.vue) меняет `data-design` через `App.vue`, макет «Студия» определён в [new-design.scss](../../apps/vue/src/new-design.scss) |
| Модель и запись | [data](../../apps/vue/src/data/) | `model.ts` описывает форму, `store.ts` управляет жизненным циклом, `repository.ts` вводом-выводом, `document-file.ts` переносом |
| Знакомство и библиотека | [editor](../../apps/vue/src/editor/) | `StudioGuide.vue`, `StudioLibrary.vue`, `DocumentFiles.vue` и обработчики открытия в `App.vue` |
| Ввод и курсор | [SheetWriting.vue](../../apps/vue/src/editor/SheetWriting.vue), [SheetPreview.vue](../../apps/vue/src/editor/SheetPreview.vue) | `paragraphs.ts` меняет текст и привязки, `history.ts` хранит отмену, `zoom.ts` выбирает экранный масштаб, `document-layout.ts` возвращает координаты |
| Бумага | [notebook-paper.ts](../../apps/vue/src/data/notebook-paper.ts) | `NotebookProfiles`, `FirstNotebookPage`, `CellMeasurements`, `PaperMargins`, `PrintAlignment` → `notebook-layout.ts` |
| Буквы | [handwriting](../../apps/vue/src/handwriting/) | `StylePicker` и `LetterChoices` редактируют выбор, `ProfilePanel` встраивает мастерскую, `engine.ts` подключает JS |
| Объекты | [BlockEditor.vue](../../apps/vue/src/editor/BlockEditor.vue) | `ObjectSettings`, `ObjectHandles`, `PlacementOverlay`, `DiagramInspector`. Импорт в [image](../../apps/vue/src/editor/image/), Excalidraw в [sketch](../../apps/vue/src/editor/sketch/) |
| Вывод | [rendering](../../apps/vue/src/rendering/) | `pages.ts` и `document-layout.ts`, затем `scanner.ts`, `exports.ts` или `plotter/bed-export.ts` |
| Мастер | [plotter](../../apps/vue/src/plotter/) | `BedDialog` готовит геометрию и состояние шагов. `DesktopControls` вызывает Go. `PrintStatus` отображает состояние. `print-archive.ts` пишет историю |

## Где менять Go

Один модуль `plottery.local/agent`, два штатных входа приложения, изолированная браузерная проба и утилита сборки. [Подробный путеводитель по Go](go.md) объясняет зависимости и изменения по шагам.

| Задача | Открыть |
| --- | --- |
| Окно, файлы и контракт с Vue | [cmd/plottery](../../apps/go/cmd/plottery/), `main.go`, `bridge.go`, `lifecycle.go` и `browser_print.go` |
| Проба Web Serial | [cmd/webtrial](../../apps/go/cmd/webtrial/), `main_js.go` и `trial.js` |
| Флаги и предварительная проверка очереди | [cli](../../apps/go/internal/cli/), `run.go` и `sheet.go` |
| Геометрия листа и разворот | [sheet](../../apps/go/internal/sheet/), `job.go` и `spread.go` |
| Перемещения и вычислительная геометрия | [motion](../../apps/go/internal/motion/), `planner.go`, `path.go` и `status.go` |
| Операции, положение, калибровка, захват порта и SIM | [plotter](../../apps/go/internal/plotter/), `plotter_service.go`, `page.go`, `connection.go`, `stroke.go` и `stop.go` |
| Последовательный протокол | [grbl](../../apps/go/internal/grbl/), `probe.go` и `status.go` |

## Зависимости, которые легко пропустить

- [internal/sheet/bed-model.json](../../apps/go/internal/sheet/bed-model.json) импортируется в Vue и встраивается в Go. [Иконка Vue](../../apps/vue/src/assets/plottery.png) используется генератором Windows. Полная сборка требует обеих папок.
- `workshop.ts` собирает HTML из сырых файлов по порядку в `template.html`. Исследования читают часть тех же скриптов. React и ReactDOM загружаются для Excalidraw. Статический поиск обычных импортов не видит всех потребителей.
- Типы [bridge.d.ts](../../apps/vue/src/plotter/bridge.d.ts) сверяются с Go в настольном тесте. [Обновление контракта](development.md#изменение-моста-wails) требует просмотра изменений и проверки клиента.
- [Траектории проб](../../tests/plotter/jobs/) читают Go-тесты из директории пакета `internal/plotter`. [scenarios.js](../../tests/plotter/scenarios.js) и [эксперименты](../../research/handwriting/) загружаются через алиасы Vite. Перенос любой из этих папок проверяйте и в браузере.
