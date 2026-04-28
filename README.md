# Million ID Selector

Тестовое fullstack-приложение на Express.js: список из 1 000 000 виртуальных ID, два окна, выбор элементов, сортировка выбранных через Drag&Drop, infinity-scroll и серверное хранение состояния без БД.

## Запуск

```bash
npm install
npm start
```

После запуска приложение доступно на `http://localhost:3000`.

Тесты:

```bash
npm test
npm run test:e2e
```

Если порт уже занят:

```powershell
netstat -ano | findstr :3000
Stop-Process -Id <PID> -Force
```

Или запустите на другом порте:

```powershell
$env:PORT=3001; npm start
```

## Структура проекта

```text
server/index.js            Точка входа Express-сервера
server/app.js              Express app, static files и API routes
server/store.js            In-memory состояние, пагинация, выбор, сортировка
server/validation.js       Валидация API payload перед store layer
public/index.html          Разметка двух окон
public/styles.css          Стили интерфейса
public/app.js              Точка входа фронтенда
public/js/config.js        Константы батчинга и пагинации
public/js/requestQueue.js  Очередь запросов, дедупликация, батчинг
public/js/main.js          Связка UI, состояния и API-очереди
public/js/render.js        Отрисовка таблиц и статусов
public/js/dragDrop.js      Drag&Drop выбранного списка
public/js/state.js         Состояние списков на клиенте
public/js/dom.js           DOM-ссылки
public/js/utils.js         Утилиты форматирования
test/store.test.js         Unit-тесты бизнес-логики
test/app.test.js           API-тест Express app
test/e2e.test.js           Full-stack e2e сценарий через HTTP
test/run-tests.js          Единая точка запуска тестов
```

## Что реализовано

- Левое окно показывает все элементы, кроме выбранных.
- Правое окно показывает выбранные элементы.
- В обоих окнах есть фильтр по ID.
- В обоих окнах infinity-scroll: сервер отдает максимум 20 элементов за запрос.
- Уже загруженные строки виртуализируются на клиенте, чтобы DOM не разрастался при длинном скролле.
- Поиск по начальному миллиону ID использует lazy LRU-index: первый запрос по фильтру строит typed-array индекс, следующие страницы этого фильтра переиспользуют его.
- В левом окне можно добавить новый ID вручную.
- В правом окне работает Drag&Drop-сортировка, включая отфильтрованный список.
- Выбор и порядок хранятся в памяти Express-сервера и переживают обновление страницы.
- Поиск не сохраняется между обновлениями страницы.
- Данные общие для всех посетителей, учетные записи не используются.

## Очереди, дедупликация и батчинг

Фронтенд не ходит в API напрямую из UI-действий:

- получение списков и изменение выбора/порядка отправляются через очередь раз в 1 секунду на `POST /api/batch`;
- добавление новых ID отправляется через отдельную очередь раз в 10 секунд на `POST /api/additions`;
- одинаковые запросы чтения дедуплицируются по ключу `list + filter + offset + limit`;
- одинаковые ID в очереди добавления схлопываются на клиенте;
- сервер повторно проверяет дубли и не добавляет уже существующий ID;
- сервер не добавляет один и тот же ID в выбранные повторно;
- при временной ошибке сети клиент возвращает неуспешный батч обратно в очередь;
- retry выполняется с exponential backoff до 15 секунд.

## Валидация

API валидирует payload до применения к in-memory store:

- `POST /api/additions` принимает только объект с массивом `ids`;
- `POST /api/batch` принимает только массивы `reads` и `mutations`;
- `read.list` ограничен значениями `left` и `selected`;
- `mutation.type` ограничен значениями `select`, `unselect`, `move`;
- ID не может быть пустым и ограничен длиной 128 символов.

## API

`POST /api/batch`

```json
{
  "reads": [
    { "requestId": "read-1", "list": "left", "filter": "10", "offset": 0, "limit": 20 }
  ],
  "mutations": [
    { "type": "select", "ids": ["10"] },
    { "type": "move", "id": "10", "beforeId": "2" }
  ]
}
```

`POST /api/additions`

```json
{
  "ids": ["custom-1", "1000001"]
}
```

`GET /api/health` возвращает состояние сервера.

## Деплой

Проект готов для Render/Railway/Fly.io или любого Node-хостинга:

- команда сборки: `npm install`;
- команда запуска: `npm start`;
- healthcheck: `/api/health`;
- переменная `PORT` поддерживается автоматически.

В репозитории также есть `Dockerfile`, `Procfile` и `render.yaml`.
