# Разработка и выпуск

[Справочник](../README.md) · [Архитектура](architecture.md) · [Первый запуск](../flows/setup.md)

## Инструменты

Используйте Node.js 24, npm и Go 1.26+. В Windows [studio.cmd](../../scripts/studio.cmd) ищет инструменты в PATH и в локальном каталоге Plottery. Из корня доступны `install`, `dev`, `check`, `test`, `test-go`, `build`, `web`. Команды [Makefile](../../Makefile) используют те же исходники.

## Пилот с аккаунтами

[Запуск стенда, четыре сборки и восстановление](pilot.md) · [Доступ и SQLite](access.md). Нужен Node 24. Основная команда `.\scripts\studio.cmd` без аргументов или `make run` собирает и запускает весь стенд на 4320. Для разработки фронтенда используйте `.\scripts\studio.cmd dev`. Автономная студия на 4317 запускается отдельно через `.\scripts\studio.cmd web` или `make run-studio`.

## Веб-сборка и SIM

```sh
npm --prefix apps/vue ci
npm --prefix apps/vue run build
npm --prefix apps/vue run preview -- --port 4317 --strictPort
```

Для разработки используйте `npm --prefix apps/vue run dev` на отдельном адресе. Перед dev и build [сборщик движка](../../scripts/build-web-engine.mjs) компилирует Go/WASM. После сборки [автономный кэш](../../scripts/build-offline.mjs) получает контрольную версию по содержимому файлов, включая шрифты, Worker и WASM. Публикуйте весь `apps/vue/dist/` через HTTPS или localhost. Для получения новой версии закройте все вкладки после завершения печати. Смена адреса создаёт отдельное хранилище.

## Проверки

```sh
npm --prefix apps/vue test
go -C apps/go test ./...
go -C apps/go vet ./...
node scripts/check-web-motion.mjs
node scripts/check-docs.mjs
```

[CI](../../.github/workflows/web.yml) сохраняет полный комплект сайта для Linux с API и шлюзом в `plottery-site`, автономную студию в `plottery-web`. Сравнение нативного и WASM SIM проверяет SHA-256 и команды на проводе. `.\tests\plotter\run.cmd -Check` проверяет файлы без порта. [Валидация OpenSpec](../openspec.md) выполняется отдельно.

Для [браузерных тестов](../../apps/vue/tests/browser/) нужен установленный Chrome. Пакет `playwright-core` входит в зависимости разработки. После сборки запустите `npm --prefix apps/vue run test:browser` из корня. [Сценарий](../../apps/vue/tests/browser/run.mjs) запускает собственный preview на свободном порту и временные профили. Сначала sample-usb проверяет обычный dist. Затем скрипт собирает dist-internal с VITE_INTERNAL_SIM=1 и отдельным офлайн-манифестом. Для отдельных сценариев ниже используйте этот каталог, например npm --prefix apps/vue run preview -- --outDir dist-internal --port 4317 при свободном порте. Обычная сборка скрывает SIM, URL и настройки профиля его не включают. Проверка автономной HTML-пробы запускается отдельно.

```sh
node apps/vue/tests/browser/studio.mjs http://localhost:4317/
node apps/vue/tests/browser/sample-workshop.mjs http://localhost:4317/
node apps/vue/tests/browser/sample-geometry.mjs http://localhost:4317/
node apps/vue/tests/browser/sample-data.mjs http://localhost:4317/
node apps/vue/tests/browser/sample-sim.mjs http://localhost:4317/
node apps/vue/tests/browser/web-print.mjs http://localhost:4317/
node apps/vue/tests/browser/web-series.mjs http://localhost:4317/
node apps/vue/tests/browser/web-usb.mjs http://localhost:4317/
node apps/vue/tests/browser/web-data.mjs http://localhost:4317/
node apps/vue/tests/browser/offline.mjs
node scripts/build-web-trial.mjs
node apps/vue/tests/browser/webtrial.mjs
```

Пять сценариев `sample-*` входят в общий прогон. Они проверяют [мастерскую на образце](../flows/personal-sample.md), видимую геометрию, изоляцию данных, локальный подбор и офлайн-повтор на настоящем Go/WASM SIM. Для проверки сбоя отдельно вызывается событие ошибки Worker. [Результаты и журнал](../../research/ux/personal-sample/README.md).

`studio` проверяет интерфейс с управляемой имитацией Worker. `web-print` и `web-series` выполняют Go SIM, `web-usb` подменяет Web Serial. `web-data` проверяет перенос, `offline` поднимает собственный сервер. Для изменения сообщений синхронно правьте [типы](../../apps/vue/src/plotter/protocol.ts), [адаптер](../../apps/vue/src/plotter/web.ts), [диспетчер Go](../../apps/go/cmd/webstudio/main_js.go) и проверки.
