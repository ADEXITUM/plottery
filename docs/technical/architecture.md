# Архитектура и карта кода

[Справочник](../README.md) · [Сборка](development.md) · [Данные](data.md) · [Раскладка](rendering.md) · [Печать](printing.md)

В репозитории две части приложения. **Vue** хранит редактируемую работу, раскладывает страницы и строит траектории. **Go** предоставляет CLI, отвечает за соединение, команды и состояние плоттера. В режиме desktop Go запускает Wails, который открывает системный WebView и связывает JavaScript с методами Go.

```mermaid
flowchart TB
    subgraph Browser["Браузер"]
      V["Студия Vue"]
      V --> L["Хранилище сайта"]
    end
    V -->|локальный Vite| T["POST /api/desktop-print"]
    T -->|временный JSON и UUID| W
    subgraph App["Plottery в режиме desktop"]
      W["Go запускает Wails"] -->|studio.zip| UI["Vue в WebView"]
      UI --> D["Хранилище WebView"]
      UI -->|window.go.main.Desktop| G["Desktop и plotterService"]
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
| [cli.go](../../apps/go/cli.go) → [main.go](../../apps/go/main.go) | Без `plottery_desktop` функция `main` вызывает `run`. Здесь разбор команд диагностики, файлов листа, углов и ручного управления |
| [desktop_app.go](../../apps/go/desktop_app.go) | Тег `plottery_desktop` на Windows и macOS выбирает альтернативный `main`. Через `go:embed` читается `studio.zip`, методы `Desktop` публикуются через `Bind`. При повторном запуске активируется первое окно |
| [desktop-dev.mjs](../../apps/vue/dev/desktop-dev.mjs) | Запускает Vite и отладочную программу Windows. Горячие изменения Vue проходят через Vite. Новый Go-код требует перезапуска |
| [desktop-print.mjs](../../apps/vue/dev/desktop-print.mjs) | Плагин Vite для локального браузера. Передаёт документ настольному процессу. Статический хостинг этого обработчика не содержит |

## Где менять Vue

Пути в этом разделе даны от [apps/vue/src](../../apps/vue/src/).

| Область | Начните здесь | Что проследить дальше |
| --- | --- | --- |
| Состояние экрана | [App.vue](../../apps/vue/src/App.vue) | `selectPaper`, `changeText`, `turnPage`, `printCurrent`, `resumePrint`, `download`. Основные стили в [studio.scss](../../apps/vue/src/studio.scss) |
| Модель и запись | [data](../../apps/vue/src/data/) | `model.ts` описывает форму, `store.ts` управляет жизненным циклом, `repository.ts` вводом-выводом, `document-file.ts` переносом |
| Знакомство и библиотека | [editor](../../apps/vue/src/editor/) | `StudioGuide.vue`, `StudioLibrary.vue`, `DocumentFiles.vue` и обработчики открытия в `App.vue` |
| Ввод и курсор | [SheetWriting.vue](../../apps/vue/src/editor/SheetWriting.vue), [SheetPreview.vue](../../apps/vue/src/editor/SheetPreview.vue) | `paragraphs.ts` меняет текст и привязки, `history.ts` хранит отмену, `document-layout.ts` возвращает координаты |
| Бумага | [notebook-paper.ts](../../apps/vue/src/data/notebook-paper.ts) | `NotebookProfiles`, `FirstNotebookPage`, `CellMeasurements`, `PaperMargins`, `PrintAlignment` → `notebook-layout.ts` |
| Буквы | [handwriting](../../apps/vue/src/handwriting/) | `StylePicker` и `LetterChoices` редактируют выбор, `ProfilePanel` встраивает мастерскую, `engine.ts` подключает JS |
| Объекты | [BlockEditor.vue](../../apps/vue/src/editor/BlockEditor.vue) | `ObjectSettings`, `ObjectHandles`, `PlacementOverlay`, `DiagramInspector`. Импорт в [image](../../apps/vue/src/editor/image/), Excalidraw в [sketch](../../apps/vue/src/editor/sketch/) |
| Вывод | [rendering](../../apps/vue/src/rendering/) | `pages.ts` и `document-layout.ts`, затем `scanner.ts`, `exports.ts` или `plotter/bed-export.ts` |
| Мастер | [plotter](../../apps/vue/src/plotter/) | `BedDialog` готовит геометрию и состояние шагов. `DesktopControls` вызывает Go. `PrintStatus` отображает состояние. `print-archive.ts` пишет историю |

## Где менять Go

Пути от [apps/go](../../apps/go/). Имя модуля `plottery.local/agent` сохранено. В корне модуля один пакет `main`. Подкаталог [cmd/app-icon](../../apps/go/cmd/app-icon/main.go) содержит отдельную программу сборки ресурса Windows.

| Ответственность | Файлы и функции |
| --- | --- |
| Окно, приём из браузера, сохранение файла, завершение | [desktop_app.go](../../apps/go/desktop_app.go) — `receivePrint`, `startup`, `beforeClose`, `shutdown` |
| Владелец порта и операции | [plotter_service.go](../../apps/go/plotter_service.go) — `start`, `connectWithSettings`, `pageAtSpeed`, `monitor`, `halt` и `recoverStop` |
| Положение и калибровка | [desktop_position.go](../../apps/go/desktop_position.go), [desktop_calibration.go](../../apps/go/desktop_calibration.go), `pen_setting.go`, `corners.go`, `manual.go` |
| Движение | [sheet.go](../../apps/go/sheet.go) разбирает и проверяет файл, строит путь. [stroke.go](../../apps/go/stroke.go) передаёт его. [sheet_session.go](../../apps/go/sheet_session.go) содержит сеанс и интерактивный сценарий CLI |
| Устройство и пробы | `main.go` читает контроллер, `trial.go`, `gap.go` и `hatch.go` обслуживают специальные пробы. [simulator.go](../../apps/go/simulator.go) даёт виртуальный транспорт |
| ОС | `clipboard_image.go` и `clipboard_{windows,darwin}.go`, `page_turn_{windows,darwin}.go` и `turn-page.wav` |

## Зависимости, которые легко пропустить

- [internal/sheet/bed-model.json](../../apps/go/internal/sheet/bed-model.json) импортируется в Vue и встраивается в Go. [Иконка Vue](../../apps/vue/src/assets/plottery.png) используется генератором Windows. Полная сборка требует обеих папок.
- `workshop.ts` собирает HTML из сырых файлов по порядку в `template.html`. Исследования читают часть тех же скриптов. React и ReactDOM загружаются для Excalidraw. Статический поиск обычных импортов не видит всех потребителей.
- Имена методов и JSON-полей на границе Wails согласуются вручную. Проверьте `desktop.ts`, `Desktop`, `PlotterStatus` и вызывающий компонент вместе.
- [Траектории проб](../../tests/plotter/jobs/) читают Go-тесты из рабочей директории модуля. [scenarios.js](../../tests/plotter/scenarios.js) и [эксперименты](../../research/handwriting/) загружаются через алиасы Vite. Перенос любой из этих папок проверяйте и в браузере.
