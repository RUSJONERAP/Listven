<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/dark.png">
  <img src="docs/brand/light.png" alt="Listven — заметки для Windows" width="100%">
</picture>

<p align="center">
  <strong>Записывайте идеи, собирайте материалы и возвращайтесь к ним без подключения к сети.</strong>
</p>

<p align="center">
  <a href="https://github.com/RUSJONERAP/Listven/releases/download/v0.4.1/Listven-0.4.1-x64.msi"><strong>Скачать для Windows x64</strong></a>
  &nbsp; · &nbsp;
  <a href="https://github.com/RUSJONERAP/Listven/releases/download/v0.4.1/Listven-0.4.1-x64-portable.zip">Версия без установки</a>
  &nbsp; · &nbsp;
  <a href="docs/GUIDE.md">Руководство</a>
  &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Что нового</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/dark.png">
  <img src="docs/light.png" alt="Окно Listven с тегами, списком заметок и редактором" width="100%">
</picture>

## Первая заметка

Нажмите <kbd>Ctrl</kbd> + <kbd>N</kbd> и начните печатать. Первая строка станет заголовком. Listven сохранит текст автоматически. Добавьте к записи `#поездки`, и тег появится слева.

| Задача | Как это сделать |
| --- | --- |
| Записать мысль поверх другого окна | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>N</kbd>, пока Listven запущен |
| Найти фрагмент в заметке | <kbd>Ctrl</kbd> + <kbd>F</kbd>, затем <kbd>Enter</kbd> для следующего совпадения |
| Найти заметку по тексту, тегу или имени файла | <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd> |
| Собрать все незаконченные списки | Внизу боковой панели выберите «Умная папка» и включите «Незавершённые» |
| Вернуть предыдущую редакцию | Откройте «Ещё» → «История изменений» |

## Детали интерфейса

<table>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/format-dark.png"><img alt="Панель форматирования" src="docs/format-light.png"></picture></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/smart-dark.png"><img alt="Условия умной папки" src="docs/smart-light.png"></picture></td>
  </tr>
  <tr>
    <td><strong>Редактор</strong><br>Выделяйте главное, вставляйте ссылки и код, ведите списки и таблицы.</td>
    <td><strong>Умные папки</strong><br>Сочетайте теги, даты, вложения и состояние задач в одном фильтре.</td>
  </tr>
</table>

[Светлая тема](docs/light.png) · [Тёмная тема](docs/dark.png) · [Настройки](docs/settings.png) · [История версий](docs/history.png)

## Установка и данные

**[Listven 0.4.1](https://github.com/RUSJONERAP/Listven/releases/tag/v0.4.1)** работает на Windows x64 с Microsoft Edge WebView2 Runtime. Закройте Listven перед обновлением MSI. Для запуска без установки распакуйте ZIP и оставьте оба EXE в одной папке. Откройте `Listven.exe`. Сборка без цифровой подписи. [Перенос и откат](docs/MIGRATION.md).

## Подключение ИИ

В **Настройки → MCP** можно разрешить Codex и другим локальным клиентам находить, читать и создавать заметки. Для каждой правки существующей записи Listven показывает предложение и ждёт подтверждения. Подключение выключено по умолчанию. [Настройка и разрешения](docs/MCP.md).

<p align="center"><img src="docs/mcp-settings.png" width="75%" alt="Разрешения MCP в Listven"></p>

Заметки, вложения и история хранятся на компьютере в `%LOCALAPPDATA%\Listven`. Обе версии используют один профиль. Регистрация не требуется. Удалённые заметки доступны в корзине 30 дней.

> [!TIP]
> Перед обновлением создайте резервную копию через **Настройки → Данные → Создать копию**. Для переноса на другой компьютер используйте эту копию. Данные и резервные копии не зашифрованы.

## Что ускорили в 0.4.1

На тестовой базе из 50 000 записей медиана переключения заметок снизилась с 70 до 10 мс, а открытия быстрой заметки — с 488 до 220 мс. На небольших коллекциях разница скромнее. [Методика и результаты аудита](docs/PERFORMANCE-AUDIT.md).

## Разработка 0.4.1

Интерфейс написан на React и TypeScript. Редактор работает на Tiptap, оболочка Windows — на Rust, Tauri 2 и WebView2. За хранение и полнотекстовый поиск отвечает SQLite с FTS5.

<details>
<summary><strong>Сборка из исходников и тесты</strong></summary>

Нужны Windows x64, Node.js 24, Rust stable MSVC, инструменты C++ MSVC, Windows SDK, WebView2 Runtime и PowerShell 7.4+. WiX нужен только для MSI.

```powershell
npm.cmd ci
npm.cmd run build
cargo build --release --locked
.\target\release\listven.exe --test ([guid]::NewGuid().ToString())
```

Команда `npm.cmd test` выполняет сборку и тесты. Для создания MSI запустите `./build.ps1`. Полная процедура описана в [руководстве](docs/GUIDE.md#для-разработчика).

</details>

[Архитектура](docs/ARCHITECTURE.md) · [Замеры](docs/PERFORMANCE.md) · [Проверки и ограничения](docs/PROGRESS.md) · [История изменений](CHANGELOG.md)
