# Разработка, сборка и проверка

[Справочник](../README.md) · [Архитектура](architecture.md) · [Приёмка печати](printing.md#проверка-изменений)

Все команды приведены для **корня репозитория**. Если уже находитесь в `apps/vue`, опустите `--prefix apps/vue`. В `apps/go` опустите `-C apps/go`. Для Windows PowerShell при запрете запуска `npm.ps1` используйте `npm.cmd`.

Для [пробы USB в HTML](../flows/web-trial.md) есть отдельная сборка и тест подменённого порта. Планы и спецификации проверяются через [OpenSpec](../openspec.md).

## Инструменты

- [package.json](../../apps/vue/package.json) допускает Node.js `^22.12.0 || >=24`. Для повторения CI используйте 24. npm устанавливает зависимости по [package-lock.json](../../apps/vue/package-lock.json).
- [go.mod](../../apps/go/go.mod) задаёт Go 1.26.0, workflow использует 1.27.4. Команды сборки вызывают Go напрямую. Отдельная установка CLI Wails для них не требуется.
- Windows-скрипты проверяют PATH и локальные инструменты Plottery под `%LOCALAPPDATA%\Plottery\toolchain`. На обеих платформах [cmd/studio-assets](../../apps/go/cmd/studio-assets/main.go) упаковывает `dist` стандартной библиотекой Go. Для окна нужен WebView2.
- На Mac нужны Xcode Command Line Tools, доступный SDK и системные инструменты упаковки. На Linux из предусмотренных целей сборки приложения доступна веб-версия.

## Веб-сборка и SIM

Из корня с Go и Node в PATH выполните `npm --prefix apps/vue run build` и `npm --prefix apps/vue run preview`. На Windows с инструментами Plottery используйте `.\scripts\studio.cmd build` и `.\scripts\studio.cmd preview`. Для неизменного адреса `http://localhost:4317/` используйте `.\scripts\studio.cmd web`. Эта команда собирает студию при отсутствии `dist/sw.js`, а при обновлении кода сначала запустите build. Перед dev и build [сборщик](../../scripts/build-web-engine.mjs) готовит WASM и среду исполнения одной версии Go. После изменения Go перезапустите dev. В браузер модуль попадает при подключении плоттера. Публикуйте весь каталог `apps/vue/dist/` по HTTPS либо на localhost.

Сравнение байтов задания и всех строк движения после проверки старта выполняет `node scripts/check-web-motion.mjs`. Оно запускает один тест с Go SIM нативно и в Node с WASM. Отдельно проверьте статическую сборку командой `node apps/vue/tests/browser/web-print.mjs http://localhost:4173/` с [инструментами Chrome](../ux-review.md#воспроизводимая-проверка).

[Сборщик офлайн-версии](../../scripts/build-offline.mjs) после Vite перечисляет файлы и вычисляет SHA-256. [Service Worker](../../apps/vue/dev/offline-worker.js) проверяет каждый ответ, сохраняет статику только текущей области и ждёт закрытия вкладок перед обновлением. Запускать `node apps/vue/tests/browser/offline.mjs` после сборки. Тест поднимает временный сервер, меняет сеть и проверяет ожидание активации во время паузы в Go SIM.

## Обычный цикл

```sh
npm --prefix apps/vue ci
npm --prefix apps/vue run dev
```

Откройте адрес Vite. Процесс остаётся запущенным до Ctrl+C. Для проверки собранной версии выполните `npm --prefix apps/vue run build`, затем `npm --prefix apps/vue run preview`. И dev, и preview подключают локальный обработчик передачи в приложение.

| Из корня с GNU Make | Windows без Make | Остальные системы |
| --- | --- | --- |
| `make install` | `.\scripts\studio.cmd install` | `npm --prefix apps/vue ci` |
| `make dev` | `.\scripts\studio.cmd dev` | `npm --prefix apps/vue run dev` |
| `make check` | `.\scripts\studio.cmd check` | `npm --prefix apps/vue run check` |
| `make test-web` | `.\scripts\studio.cmd test` | `npm --prefix apps/vue test` |
| `make test-go` | `.\scripts\build-desktop.cmd test` | `go -C apps/go test ./...` |
| `make test-desktop` | `.\scripts\build-desktop.cmd test-desktop` | На Mac выполняется полная сборка с тестами |
| `make build-web`, `make preview` | `.\scripts\studio.cmd build`, `.\scripts\studio.cmd preview` | `npm --prefix apps/vue run build`, `npm --prefix apps/vue run preview` |
| `make dev-desktop` | `.\scripts\build-desktop.cmd dev` | Только Windows |
| `make build-desktop` | `.\scripts\build-desktop.cmd` | На Mac `sh scripts/build-macos.sh` |
| `make run` | `.\build\Plottery.exe` | На Mac `open build/Plottery.app` |

`make test` объединяет веб-тесты и обычные Go-тесты. `make build` выбирает нативную сборку на Windows и Mac, на остальных системах — веб-сборку. Полный список в [Makefile](../../Makefile).

## Что попадает в приложение

```mermaid
flowchart LR
    V["apps/vue"] --> T["vue-tsc и vite build"]
    T --> D["dist: index.html, assets, excalidraw"]
    D --> P["cmd/studio-assets"]
    P --> Z["cmd/plottery/studio.zip"]
    Z --> E["go:embed"]
    E --> G["go build с тегами desktop,production"]
    I["plottery.png"] -->|Windows| P
    P -->|значок .syso| G
    G --> W["build/Plottery.exe"]
    G --> M["build/Plottery.app"]
    S["turn-page.wav"] --> M
```

[Конфигурация Vite](../../apps/vue/vite.config.ts) задаёт относительный `base` и копирует шрифты Excalidraw. При [сборке Windows](../../scripts/build-desktop.cmd) та же команда `studio-assets` [создаёт ресурс значка](../../apps/go/cmd/studio-assets/icon.go) из PNG студии. Линкер Go подхватывает `icon_windows_*.syso` из каталога `cmd/plottery`. Wails загружает группу значков 3. В поставку входит один `Plottery.exe`. Скрипт [macOS](../../scripts/build-macos.sh) устанавливает npm-зависимости, проверяет теги, собирает bundle, копирует звук, создаёт Info.plist и проверяет локальную подпись. Для публичного распространения на Mac остаются подпись Developer ID, нотарификация и проверка на устройстве.

**Если в окне старая версия интерфейса**, пересоберите приложение целиком. `test-desktop` на Windows создаёт архив, только если тот отсутствует. Простая веб-сборка обновляет `apps/vue/dist`. В собранном экземпляре Wails остаются байты архива на момент компиляции.

Для локального выпуска используйте `scripts/build-desktop.cmd`. В `build/` сохраняется один `Plottery.exe`. Закройте работающую копию перед обновлением. Если она запущена, скрипт останавливается до сборки.

При запуске `scripts/build-desktop.cmd dev` Node собирает `./cmd/plottery` с тегами `dev,desktop` во временном каталоге Windows без архива и предварительной сборки Vue. После выхода процесс Node удаляет временный исполняемый файл. Окно Windows использует Vite на `127.0.0.1:4180`, Wails на порту `4181`, `PLOTTERY_DESKTOP_DEV=1` и профиль `WebView-dev`. Скрипт [desktop-dev.mjs](../../apps/vue/dev/desktop-dev.mjs) закрывает сервер при выходе. Правки Go требуют перезапуска. Если запускаете сценарий передачи из браузера, [плагин печати](../../apps/vue/dev/desktop-print.mjs) ищет обычную сборку в `build/`.

## Изменение моста Wails

Публичные методы [Desktop](../../apps/go/cmd/plottery/bridge.go) доступны через `window.go.main.Desktop`. События и упорядочивание снимков живут в [desktop.ts](../../apps/vue/src/plotter/desktop.ts). Проверка [TestBridgeContract](../../apps/go/cmd/plottery/bridge_test.go) сверяет методы, типы, имена аргументов и поля JSON с [bridge.d.ts](../../apps/vue/src/plotter/bridge.d.ts). После осознанного изменения Go API выполните из корня на Windows или macOS.

```sh
go -C apps/go test -tags dev,desktop ./cmd/plottery -run TestBridgeContract -update-bridge
git diff -- apps/vue/src/plotter/bridge.d.ts
npm --prefix apps/vue run build
go -C apps/go test -tags dev,desktop ./cmd/plottery
```

Если добавили метод в новый файл, внесите этот файл в `argumentNames`. Для нового DTO добавьте модель в тест. Прочитайте изменения и проверьте вызовы, сигналы и обработку ошибок в обоих направлениях. Сборка релиза запускает проверку без перезаписи типов.

## Что проверять после изменения

| Область | Быстрая проверка | Чем дополнить |
| --- | --- | --- |
| Текст, блоки, профили | `npm --prefix apps/vue test` | [document-layout](../../apps/vue/tests/document-layout.test.mjs), [placement](../../apps/vue/tests/placement.test.mjs), [editor-history](../../apps/vue/tests/editor-history.test.mjs). Проверить курсор в браузере |
| Геометрия, контуры, экспорт | [bed](../../apps/vue/tests/bed.test.mjs), [sheet-job](../../apps/vue/tests/sheet-job.test.mjs), [image-trace](../../apps/vue/tests/image-trace.test.mjs) | Обе стороны и длинный текст, проверка SVG в реальном DOM, чтение файла Go |
| Wails, статус, архив | [desktop.test.mjs](../../apps/vue/tests/desktop.test.mjs), `go -C apps/go test ./...` | Пересобрать приложение, запустить тесты с тегами, проверить в SIM |
| Сеанс и калибровка | `go -C apps/go test -count=1 ./...`, `go -C apps/go vet ./...` | [plotter_service_test.go](../../apps/go/internal/plotter/plotter_service_test.go), [sheet_test.go](../../apps/go/internal/plotter/sheet_test.go), пробы без порта |
| Перенос документа | Импорт [контрольного A4](../../tests/plotter/a4/control.plottery-doc.json) в тестовый профиль | Изменить, перезагрузить, скачать копию, импортировать, проверить разные ID |
| Пути и сборка | `npm --prefix apps/vue run build` и нативный скрипт | Проверить файлы в архиве, CI, загрузку `/research/handwriting/measure.js` и `/tests/plotter/scenarios.js` через Vite |

Прямой запуск одного набора из корня и офлайн-проверка задания выглядят так.

```sh
node --experimental-strip-types --test --test-name-pattern="routing" apps/vue/tests/image-trace.test.mjs
go -C apps/go test -count=1 -run 'TestSpreadTurnAfterParking|TestFinishedStrokesDoNotConfirmFailedParking' ./internal/plotter
go -C apps/go run . sheet ../../tests/plotter/jobs/text-lower.plottery.json
```

Для тестов, которые создают сервер Vite и используют `/src/...`, запускайте Node из `apps/vue`. В Windows `.\tests\plotter\run.cmd -Check` проверяет все 14 файлов без USB. Без `-Check` скрипт открывает интерактивный сценарий устройства. Для обычной программной проверки достаточно автономных команд.

## CI и выходные файлы

Для проверки документации выполните `node scripts/check-docs.mjs`. Скрипт использует Git и Node без npm-зависимостей. Он проверяет относительные Markdown-ссылки, регистр путей и простые якоря заголовков. Внешние адреса и содержимое диаграмм проверяются отдельно.

[Desktop builds](../../.github/workflows/desktop-builds.yml) запускается на push в `main`, теги `v*`, pull request и вручную. Ключи кэшей привязаны к `apps/vue/package-lock.json` и `apps/go/go.sum`. Результаты в Artifacts соответствующего запуска — Windows x64 `Plottery.exe` и два архива `Plottery-macos-arm64.zip`, `Plottery-macos-amd64.zip`.

`node_modules/`, `dist/`, `build/`, встроенный ZIP, нативные ресурсы сборки и бинарники тестов генерируются заново. Личные материалы храните в отдельном игнорируемом `local/` или за пределами репозитория.
