# Go от точки входа до парковки

[Указатель](../README.md) · [Архитектура](architecture.md) · [Протокол печати](printing.md) · [Работа из консоли](../../apps/go/README.md)

[CLI](../../apps/go/main.go) и [диспетчер Worker](../../apps/go/cmd/webstudio/main_js.go) используют общий пакет операций плоттера. [NewBrowserService](../../apps/go/internal/plotter/browser.go) получает транспорт и сигнал напоминания на одно подключение.

Для [автономной пробы](../flows/web-trial.md) начните с [main_js.go](../../apps/go/cmd/webtrial/main_js.go). Этот вход собирается под `GOOS=js GOARCH=wasm` и отдельно проверяется в Chrome.

## Как связаны пакеты

```mermaid
flowchart TD
  C["main.go · CLI"] --> A["internal/cli"]
  W["cmd/webstudio · WASM"] --> P["internal/plotter"]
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
| Порт и прошивка | [connection.go](../../apps/go/internal/plotter/connection.go) и [web.ts](../../apps/vue/src/plotter/web.ts) | Подмена USB в Chrome |
| Привязка и касания | [positioning.go](../../apps/go/internal/plotter/positioning.go) и [calibration.go](../../apps/go/internal/plotter/calibration.go) | TestWebSessionLimitsAndFaces |
| Остановка и обрыв | [stop.go](../../apps/go/internal/plotter/stop.go) | TestNoPreviousReferenceAfterUnpluggingDuringMotion |

## Одна страница из браузера

1. `PrintPageAtSpeed` передаёт исходную JSON-строку и выбранную скорость в `Service.PrintPage`. `CheckStart` использует ту же проверку с отдельной фазой `preview`. В `startPage` проверяются формат, требуемая парковка и режим. Хеш вычисляется по входной строке.
2. [Service.start](../../apps/go/internal/plotter/plotter_service.go) под `mu` резервирует операцию и увеличивает `run`. `execute` получает `wire` на время работы с контроллером. Этот же замок нужен фоновому мониторингу. Возврат из диспетчера Worker означает принятие запроса. Текущий результат приходит через `Status` и события.
3. `runPage` проверяет привязку и границы, выбирает подачу на время операции, загружает касание для нужной стороны и готовит движение. `publishPage` связывает страницу со статусом. Только совпадение с ранее проверенным заданием при поднятой ручке позволяет использовать проверенную точку.
4. `approachStart` подводит поднятую ручку. При проверке начала операция заканчивается здесь. При печати `writeAndPark` строит путь через `Planner.WritingPath`. Последняя точка этого пути находится **над последним штрихом**.
5. [stream](../../apps/go/internal/plotter/stroke.go) наполняет окно контроллера и проверяет отчёты. Затем отдельный `travelTo` подтверждает возврат. Увидеть `sent == strokes` можно ещё до парковки. При отказе возврата проверьте `TestFinishedStrokesDoNotConfirmFailedParking`.
6. После подтверждённой парковки [page_controls.go](../../apps/go/internal/plotter/page_controls.go) включает напоминание. `Job.NeedsPageTurn` отдельно определяет необходимость перелистнуть. Уведомление слышно через Web Audio.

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

Go владеет проверкой задания, планировщиком и подтверждением парковки. Диспетчер передаёт исходную строку страничного задания. Сравнение Go SIM с WASM описано в [проверках](development.md#проверки).
