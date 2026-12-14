# Go от точки входа до парковки

[Указатель](../README.md) · [Архитектура](architecture.md) · [Протокол печати](printing.md) · [Работа из консоли](../../apps/go/README.md)

Откройте [main.go](../../apps/go/main.go), если команда пришла из консоли. Для кнопки в студии начните с [cmd/plottery/main.go](../../apps/go/cmd/plottery/main.go) и [bridge.go](../../apps/go/cmd/plottery/bridge.go). Чтобы разобраться только в ходе печати, перейдите прямо в [page.go](../../apps/go/internal/plotter/page.go). Читайте его сверху вниз до `writeAndPark`. Разбирать формулы для этого не требуется.

Для [пробы без Wails](../flows/web-trial.md) начните с [main_js.go](../../apps/go/cmd/webtrial/main_js.go). Этот вход собирается под `GOOS=js GOARCH=wasm` и отдельно проверяется в Chrome.

## Как связаны пакеты

```mermaid
flowchart TD
  C["main.go · CLI"] --> A["internal/cli"]
  W["cmd/plottery · Wails"] --> P["internal/plotter"]
  B["cmd/webtrial · WASM"] --> P
  A --> P
  A --> S["internal/sheet"]
  A --> G["internal/grbl"]
  P --> S
  P --> M["internal/motion"]
  P --> G
  M --> S
  M --> G
```

Стрелка показывает импорт. `motion` использует типы координат и статуса GRBL. В нём нет чтения порта. `sheet` зависит только от стандартной библиотеки. Из корня можно проверить граф и доступные функции.

```sh
go -C apps/go list -f '{{.Name}} {{.Imports}}' ./internal/...
go -C apps/go doc ./internal/plotter Service
go -C apps/go doc ./internal/motion Planner
```

| Что меняется | Где смотреть | Как убедиться |
| --- | --- | --- |
| Флаг CLI, порядок файлов, ошибка без порта | [cli.Run](../../apps/go/internal/cli/run.go), [sheetCommand](../../apps/go/internal/cli/sheet.go), [setup.go](../../apps/go/internal/cli/setup.go) | `TestRepeatedInvocations` и `TestSheetChecksWholeQueueOffline` |
| Поля задания, зажим, допуск, нужно ли переворачивать лист | [sheet.Read и Job.Validate](../../apps/go/internal/sheet/job.go), [spread.go](../../apps/go/internal/sheet/spread.go), [модель](../../apps/go/internal/sheet/bed_model.go) | `go -C apps/go test ./internal/sheet` и Vue `sheet-job.test.mjs` |
| Координаты, высота, скорость, порядок сегментов | [Origin.Target и Planner](../../apps/go/internal/motion/planner.go), [Path.Move](../../apps/go/internal/motion/path.go) | [Тесты без устройства](../../apps/go/internal/motion/planner_test.go) |
| Полученный статус выглядит невозможным | [grbl.ParseStatus](../../apps/go/internal/grbl/status.go) → [motion.CheckStatus](../../apps/go/internal/motion/status.go) | `TestStatusMustLieOnAnAlreadySentSegment` проверяет всю тройку XYZ и границу уже отправленных команд |
| Порт, прошивка, пропало устройство | [ports.go](../../apps/go/internal/plotter/ports.go), [connection.go](../../apps/go/internal/plotter/connection.go), [grbl.Probe](../../apps/go/internal/grbl/probe.go), [controller.go](../../apps/go/internal/plotter/controller.go) | `TestDesktopBusyAndIdleDisconnect` и [ответы контроллера](../../apps/go/internal/grbl/probe_test.go) |
| Повторное подключение и настройки пера | [desktop_position.go](../../apps/go/internal/plotter/desktop_position.go), [desktop_calibration.go](../../apps/go/internal/plotter/desktop_calibration.go), [contact.go](../../apps/go/internal/plotter/contact.go), [pen_setting.go](../../apps/go/internal/plotter/pen_setting.go) | `TestDesktopSamePlotterOnNewPort` и `TestForeignPlotterCannotInheritRestingPosition` |
| Стоп, потеря отсчёта, выход из приложения | [stop.go](../../apps/go/internal/plotter/stop.go), [shutdown.go](../../apps/go/internal/plotter/shutdown.go), [lifecycle.go](../../apps/go/cmd/plottery/lifecycle.go) | `TestDesktopStopOnlyActiveMotion` и `TestCloseConfirmation` |

## Одна страница из Wails

1. `Desktop.PrintPageAtSpeed` передаёт исходную JSON-строку и выбранную скорость в `Service.PrintPage`. `CheckStart` использует ту же проверку с отдельной фазой `preview`. В `startPage` проверяются формат, требуемая парковка и режим. Хеш вычисляется по входной строке.
2. [Service.start](../../apps/go/internal/plotter/plotter_service.go) под `mu` резервирует операцию и увеличивает `run`. `execute` получает `wire` на время работы с контроллером. Этот же замок нужен фоновому мониторингу. Возврат из метода Wails означает принятие запроса. Текущий результат приходит через `Status` и события.
3. `runPage` проверяет привязку и границы, выбирает подачу на время операции, загружает касание для нужной стороны и готовит движение. `publishPage` связывает страницу со статусом. Только совпадение с ранее проверенным заданием при поднятой ручке позволяет использовать проверенную точку.
4. `approachStart` подводит поднятую ручку. При проверке начала операция заканчивается здесь. При печати `writeAndPark` строит путь через `Planner.WritingPath`. Последняя точка этого пути находится **над последним штрихом**.
5. [stream](../../apps/go/internal/plotter/stroke.go) наполняет окно контроллера и проверяет отчёты. Затем отдельный `travelTo` подтверждает возврат. Увидеть `sent == strokes` можно ещё до парковки. При отказе возврата проверьте `TestFinishedStrokesDoNotConfirmFailedParking`.
6. `finishLocked` публикует результат. При парковке после печати [page_controls.go](../../apps/go/internal/plotter/page_controls.go) включает напоминание. `Job.NeedsPageTurn` отдельно определяет необходимость перелистнуть. Там же в `page_controls.go` ищите паузу на границе штрихов и продолжение. Vue сопоставляет задание с архивом и предлагает следующий шаг. [Работа с несколькими страницами](../flows/printing.md#несколько-страниц).

## Консоль и оператор

[cli/sheet.go](../../apps/go/internal/cli/sheet.go) читает **всю** очередь перед открытием порта. Без `-port` выполнение заканчивается проверкой файлов. С портом [Queue.Run](../../apps/go/internal/plotter/console_queue.go) создаёт [сеанс](../../apps/go/internal/plotter/sheet_session.go), загружает настройки и передаёт управление [console.run и dispatch](../../apps/go/internal/plotter/console.go).

| Команды | Обработчик |
| --- | --- |
| Текст меню, сокращённые сценарии | [console_menu.go](../../apps/go/internal/plotter/console_menu.go) |
| `B`, `H`, `1`, `4`, `7` и поправки касания | [console_calibration.go](../../apps/go/internal/plotter/console_calibration.go) |
| Загрузка листа, переезд, рамка, скорости | [console_navigation.go](../../apps/go/internal/plotter/console_navigation.go) |
| `2` и `3`, прогресс, переключение очереди | [console_print.go](../../apps/go/internal/plotter/console_print.go), [follow](../../apps/go/internal/plotter/sheet.go) |
| Пробы просвета, штриховки и осей | [gap.go](../../apps/go/internal/plotter/gap.go), [hatch.go](../../apps/go/internal/plotter/hatch.go), [trial.go](../../apps/go/internal/plotter/trial.go) |

Обычный режим ждёт команды на каждую страницу. Пара специальных заданий `-scenario` может выполняться в одном сеансе разворота. Сценарии для оператора работают с закрытым состоянием сеанса в пакете `plotter`. Для новой команды сначала определите, требуется ли ей доступ к физическому состоянию, или достаточно добавить разбор аргументов в `cli`.

## Решения по стеку

- **Один модуль, два процесса.** Обе программы используют общий код калибровки, проверки файла и движения. Запускать CLI как фоновый сервер для Wails не требуется. Два процесса не могут одновременно управлять одним портом. Единственная команда подготовки ресурсов [studio-assets](../../apps/go/cmd/studio-assets/main.go) создаёт архив Vue и на Windows встраиваемый ресурс значка.
- **Зависимости создаются при запуске.** `NewService` подключает открытие порта и определение USB, обработчик звука приходит из ОС. У пакета `plotter` нет импорта Wails. [SIM](../../apps/go/internal/plotter/simulator.go) и тестовые транспорты передают данные через те же интерфейсы чтения и записи. Для внедрения этих зависимостей достаточно функций и интерфейсов Go.
- **Wails v2 и Vite.** Пакет `main` настольного приложения сохраняет адрес `window.go.main.Desktop` при переносе файлов. `Bind` получает только адаптер. Релиз использует встроенный архив, разработка на Windows подключается к Vite с отдельным профилем. [Теги, сборка и проверка TypeScript](development.md#изменение-моста-wails).
- **Обычный браузер.** Передача документа из Vite через временный файл остаётся отдельным локальным сценарием. Получатель имеет один входящий слот. Пока предыдущая работа не открылась, следующую лучше не отправлять. [Граница процессов](printing.md).
