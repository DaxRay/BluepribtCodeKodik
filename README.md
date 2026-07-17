# Kodik Blueprint

IDA-подобный **blueprint / граф всего проекта** для [Kodik](https://kodik.ru/) и VS Code.

Расширение сканирует workspace и рисует раскрываемый чертёж кода: папки → файлы → классы / функции / типы + связи импортов. Нужно, чтобы читать большие репозитории без документации.

> Перед публикацией можно добавить скриншот: `docs/preview.png` и вставить `![Blueprint](docs/preview.png)`.

---

## Возможности

- Автооткрытие blueprint при старте расширения
- Иерархия: workspace → folder → file → symbol
- Рёбра импортов между файлами (relative imports)
- Парсеры: TypeScript/JavaScript, Python, Go, Rust, Java/Kotlin, C#, C/C++ и др.
- Панорамирование, zoom, expand/collapse, открытие символа в редакторе
- Боковая панель **Blueprint** + полноэкранная панель

## Требования

- [Kodik](https://kodik.ru/) **или** VS Code / Cursor / любой VS Code-совместимый редактор
- Node.js **18+** (для сборки)
- Открытая папка workspace (не одиночный файл)

---

## Быстрый старт (пользователь)

### Вариант A — установить VSIX

1. Скачайте `.vsix` из [Releases](../../releases) **или** соберите сами (см. ниже).
2. В Kodik / VS Code:
   - `Ctrl+Shift+P` → **Extensions: Install from VSIX…**
   - выберите файл `kodik-blueprint-0.1.0.vsix`
3. Откройте любой проект.
4. Команда: **Blueprint: Open Project Graph**  
   или иконка **Blueprint** на activity bar слева.

### Вариант B — разработка / Extension Host

```bash
git clone https://github.com/<YOUR_USER>/kodik-blueprint.git
cd kodik-blueprint
npm install
npm run compile
```

Дальше один из способов:

**Kodik**

```bash
# если бинарник называется kodik:
kodik --extensionDevelopmentPath="$PWD" /path/to/any/project

# AppImage:
./Kodik-*.AppImage --extensionDevelopmentPath="$PWD" /path/to/any/project
```

**VS Code**

```bash
code --extensionDevelopmentPath="$PWD" /path/to/any/project
```

**Из IDE**

1. Откройте папку `kodik-blueprint` в Kodik/VS Code
2. `F5` → **Run Extension**
3. В новом окне откройте интересующий репозиторий

---

## Управление графом

| Действие | Как |
|---|---|
| Панорама | Drag по пустому месту |
| Zoom | Колёсико мыши |
| Выбрать узел | Клик |
| Раскрыть / свернуть | Double-click |
| Открыть в редакторе | Inspector → **Open** |
| Глубина | Слайдер **Depth** (1–5) |
| Рёбра импортов | Чекбокс **Imports** |
| Перескан | Кнопка **Refresh** или команда **Blueprint: Refresh Graph** |

## Команды

| Команда | Описание |
|---|---|
| `Blueprint: Open Project Graph` | Открыть полноэкранный blueprint |
| `Blueprint: Refresh Graph` | Пересканировать проект |

## Настройки

В `settings.json` / UI Settings → **Kodik Blueprint**:

| Setting | Default | Описание |
|---|---|---|
| `kodikBlueprint.autoOpenOnStartup` | `true` | Открывать граф при активации |
| `kodikBlueprint.maxFiles` | `800` | Лимит файлов для анализа |
| `kodikBlueprint.exclude` | `node_modules`, `dist`, `.git`, … | Glob-исключения |

Пример:

```json
{
  "kodikBlueprint.autoOpenOnStartup": true,
  "kodikBlueprint.maxFiles": 1500,
  "kodikBlueprint.exclude": [
    "**/node_modules/**",
    "**/dist/**",
    "**/out/**",
    "**/.git/**",
    "**/vendor/**",
    "**/build/**"
  ]
}
```

---

## Сборка для GitHub / релиза

### 1. Клонировать и собрать

```bash
git clone https://github.com/<YOUR_USER>/kodik-blueprint.git
cd kodik-blueprint
npm install
npm run compile
```

Проверка: должен появиться `out/extension.js`.

### 2. Упаковать VSIX

```bash
npm install -g @vscode/vsce
# или разово:
npx @vscode/vsce package --no-dependencies
```

Получите файл вида `kodik-blueprint-0.1.0.vsix`.

### 3. Залить на GitHub

```bash
# один раз
git init   # если ещё не репозиторий
git add .
git commit -m "Initial release: Kodik Blueprint graph viewer"
git branch -M main
git remote add origin https://github.com/<YOUR_USER>/kodik-blueprint.git
git push -u origin main
```

Релиз с артефактом:

```bash
gh release create v0.1.0 kodik-blueprint-0.1.0.vsix \
  --title "v0.1.0" \
  --notes "First public blueprint viewer for Kodik/VS Code."
```

### 4. Что не коммитить

Уже в `.gitignore`:

- `node_modules/`
- `out/` — *опционально*: для open-source обычно коммитят исходники и собирают в CI; `out/` можно не пушить
- `*.vsix`
- `*.log`

Если хотите, чтобы клон работал без `npm run compile`, уберите `out/` из `.gitignore` и закоммитьте сборку (не рекомендуется).

### 5. Минимальный CI (опционально)

Создайте `.github/workflows/ci.yml`:

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - run: npm ci
      - run: npm run compile
```

---

## Структура репозитория

```
kodik-blueprint/
├── media/                 # UI blueprint (canvas CSS/JS)
├── src/
│   ├── extension.ts       # activate / commands
│   ├── analyzer/          # сканер проекта + парсеры
│   └── webview/           # HTML + WebviewViewProvider
├── out/                   # результат tsc (после compile)
├── package.json           # манифест расширения
├── tsconfig.json
└── README.md
```

## Совместимость

| Среда | Статус |
|---|---|
| Kodik | Целевая (VS Code Extension API) |
| VS Code | Да |
| Cursor | Да (как VS Code extension) |
| Open VSX / Marketplace | Можно опубликовать отдельно через `vsce publish` / `ovsx`

Kodik = AI-IDE на базе VS Code, поэтому обычные расширения ставятся как VSIX / через Extension Host.

---

## Troubleshooting

**Граф пустой**  
Откройте папку проекта (File → Open Folder), не одиночный файл.

**«truncated» в статистике**  
Увеличьте `kodikBlueprint.maxFiles` или сузьте `exclude`.

**Импорты не рисуются**  
Сейчас резолвятся в основном relative (`./`, `../`). Пакетные импорты (`lodash`, `react`) пока без рёбер.

**Расширение не активируется в Kodik**  
Убедитесь, что VSIX установлен и окно перезагружено: `Developer: Reload Window`.

**F5 не работает**  
Нужны `.vscode/launch.json` (уже в репо) и скомпилированный `out/`.

---

## Roadmap

- [ ] Call-graph (вызовы функций), не только imports
- [ ] Tree-sitter парсеры вместо regex
- [ ] Поиск / фильтр по символам
- [ ] Сохранение layout и закладок
- [ ] Автокластеризация пакетов

## License

MIT (или укажите свою перед публикацией).

## Автор

Сделано для Kodik IDE — blueprint-чтение больших кодовых баз без документации.
