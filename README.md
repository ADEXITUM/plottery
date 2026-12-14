# Plottery

Локальная студия рукописного текста для плоттера BtWriter. Можно набрать текст, настроить свой почерк, добавить схемы и рисунки, увидеть переносы на конкретной бумаге и напечатать выбранную страницу. Для проверки без устройства есть симулятор.

**[Справочник проекта](docs/README.md)** · [Первый запуск](docs/flows/setup.md) · [Печать и смена страниц](docs/flows/printing.md) · [Инструкции для Codex](AGENTS.md)

[Браузерная проба USB](docs/flows/web-trial.md) · [План развития](docs/roadmap.md) · [OpenSpec](docs/openspec.md)

## С чего начать

Для веб-студии в Windows выполните `.\scripts\studio.cmd web` и откройте `http://localhost:4317/`. После обновления исходников повторите [локальную сборку](docs/technical/development.md#веб-сборка-и-sim). Печатайте в браузере через Go/WASM. Симулятор доступен без USB, для BtWriter нужен Web Serial.

Если уже есть настольная сборка, откройте `build/Plottery.exe` на Windows или `build/Plottery.app` на Mac. В приветствии выберите «К печати примера» → «Симулятор» → «Подключить симулятор». В первом документе уже есть текст.

Для сборки из исходников команды ниже выполняются из корня. Рекомендуются Node.js 24 и Go 1.26+. На Windows нужен WebView2, на Mac для сборки нужны Xcode Command Line Tools.

| Задача | Windows | macOS |
| --- | --- | --- |
| Браузерная студия | `.\scripts\studio.cmd dev` | `npm --prefix apps/vue ci`, затем `npm --prefix apps/vue run dev` |
| Собрать приложение | `.\scripts\build-desktop.cmd` | `sh scripts/build-macos.sh` |
| Тесты без USB | `.\scripts\studio.cmd test` и `.\scripts\build-desktop.cmd test` | `npm --prefix apps/vue test` и `go -C apps/go test ./...` |

С GNU Make те же операции доступны через `make help`. [Все команды, горячая перезагрузка и CI](docs/technical/development.md).

## Как устроен репозиторий

| Каталог | Содержимое |
| --- | --- |
| [apps/vue](apps/vue/) | Редактор Vue, Pinia, почерк, раскладка, экспорт, интерфейс печати, Vite и веб-тесты |
| [apps/go](apps/go/) | Go-модуль, консоль, Wails, драйвер, симулятор и тесты устройства |
| [scripts](scripts/) | Точки запуска и сборки для Windows и macOS |
| [tests/plotter](tests/plotter/) | Общие контрольные задания, A4 и пробы на тетради |
| [docs](docs/) | Пользовательские сценарии, технические контракты, диагностика и история решений |
| [research](research/) | Измерения, исходники экспериментов и наблюдения на бумаге |

В настольном режиме Go создаёт окно Wails и отдаёт встроенную сборку Vue в системный WebView. CLI использует тот же Go-модуль. Обычный браузер открывает редактор отдельно. [Схема процессов и карта кода](docs/technical/architecture.md).

**После переноса папок** запускайте npm из `apps/vue` или с `--prefix apps/vue`. Скрипты из корня переехали в `scripts/`. Работы остаются в профиле того браузера или приложения, в котором вы их создавали. [Как найти старую работу и перенести её](docs/flows/setup.md#перенос-работы).
