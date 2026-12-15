<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/dark.png">
  <img src="docs/brand/light.png" alt="Listven — заметки для Windows" width="100%">
</picture>

<p align="center">
  <strong>Записывайте идеи, собирайте материалы и возвращайтесь к ним без подключения к сети.</strong>
</p>

<p align="center">
  <a href="https://github.com/RUSJONERAP/Listven/releases/download/v0.2.2/Listven-0.2.2-x64.msi"><strong>Скачать для Windows x64</strong></a>
  &nbsp; · &nbsp;
  <a href="https://github.com/RUSJONERAP/Listven/releases/download/v0.2.2/Listven-0.2.2-x64-portable.zip">Версия без установки</a>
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

Основной прототип в ветке `main` — **Listven 0.3.0 на Rust и Tauri 2**. Ссылки выше ведут на опубликованную 0.2.2. Для перехода и возврата к предыдущей версии см. [перенос профиля](docs/MIGRATION.md).

[Версия 0.2.2](https://github.com/RUSJONERAP/Listven/releases/tag/v0.2.2) доступна в виде MSI и ZIP. Для запуска из ZIP распакуйте всю папку и откройте `Listven.exe`. Оставьте каталог `web` рядом с программой. Нужен **Microsoft Edge WebView2 Runtime**. Среда .NET включена. Сборка пока без цифровой подписи.

Заметки, вложения и история хранятся на компьютере в `%LOCALAPPDATA%\Listven`. Обе версии используют один профиль. Регистрация не требуется. Удалённые заметки доступны в корзине 30 дней.

> [!TIP]
> Перед обновлением создайте резервную копию через **Настройки → Данные → Создать копию**. Для переноса на другой компьютер используйте эту копию. Данные и резервные копии не зашифрованы.

## Разработка 0.3.0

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
