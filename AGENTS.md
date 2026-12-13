# Інструкція для AI-агентів: Castle Fight Web

Проєкт: **Castle Fight Web (WC3 Tactical Auto-Battler)**
Канон: **selection_criteria/v10 та product_criteria/v10**

Цей файл є обов'язковим для прочитання AI-агентами перед виконанням будь-яких завдань у репозиторії.
Також див. [PROJECT-CONTEXT.md](PROJECT-CONTEXT.md) та каталог [.read_for_AI/](.read_for_AI/):

- [.read_for_AI/summary.md](.read_for_AI/summary.md) — короткий довідник кодової бази та модулів.
- [.read_for_AI/invariants.md](.read_for_AI/invariants.md) — обов'язкові інженерні інваріанти.

---

## 1. Загальна карта архітектури

```
src/
├── app.d.ts                     # Глобальні оголошення типів
├── app.html                     # HTML-каркас з CSP мета-тегами
├── security.test.ts             # Інваріанти безпеки (SECURITY-v10)
├── structure.test.ts            # Інваріанти структури репозиторію
├── csp-hash.test.ts             # Перевірка хешів інлайн-скриптів CSP
├── lib/
│   ├── assets/                  # SVG-іконки та статичні фавікони
│   ├── components/              # Svelte 5 UI-компоненти (BattleArena, ArenaTouchToolbar, online/{OnlineRoomHUD, OnlineRoomChatBox, OnlineSpectatorsPanel, OnlineHudPill})
│   ├── config/                  # Конфігурація гри, аватарів, досягнень та щоденних викликів
│   ├── controllers/             # Svelte 5 контролери (ідентичність гравця, тости)
│   ├── data/                    # JSON-дані юнітів, будівель, рас з WC3
│   ├── debug/                   # Режим відлагодження та монітор FPS
│   ├── engine/                  # Чистий рушій симуляції Castle Fight (Simulation, BotAI, SpatialGrid, ReplaySerializer)
│   ├── errors/                  # Доменні класи помилок
│   ├── i18n/                    # Двомовна система перекладів (uk, en)
│   ├── ltd/                     # Другий режим Legion TD X20 (рушій, рендерер, синхронізація, UI, аудіо)
│   ├── net/                     # Мережевий шар Firebase RTDB (MatchSync, rtdbRoom, lobby, seek, presence)
│   ├── pwa/                     # Логіка PWA та оновлення service worker
│   ├── renderer/                # PixiJS рендерер арени (ArenaRenderer, ArenaCameraController, arenaSelectionHitTest)
│   ├── services/                # Ізольовані сервіси (Safe Storage facade, Audio, Settings, LogService)
│   ├── ui/                      # Допоміжні UI-утиліти
│   └── utils/                   # Загальні утиліти (QR, focusTrap, netProblem, roomAvatars)
└── routes/
    ├── +layout.svelte           # Головний лейаут та <svelte:boundary>
    ├── +page.svelte             # Головне меню та вхід у режими
    ├── play/                    # Сторінки соло-матчів (/play, /play/battle, /play/legion)
    ├── online/                  # Лобі та матчмейкінг (/online)
    └── layout.css               # Стилі Tailwind CSS v4
```

---

## 2. Суворі правила та конвенції для агентів

1. **Svelte 5 Runes**:
   - Використовувати виключно синтаксис Runes: `$state()`, `$derived()`, `$props()`, `$effect()`.
   - Жодних старих Svelte 4 `export let` або `writable/readable` сторів для нового коду.
2. **Типізація TypeScript**:
   - `strict: true`. Категорично заборонено використання `: any`. Використовуйте суворі інтерфейси або `unknown` із тайпгардами.
3. **Ізоляція веб-сховища (STORAGE-NAMESPACE-v10)**:
   - Спільний домен: `https://alik532ua.github.io`.
   - Заборонено прямий доступ до `window.localStorage` або `window.sessionStorage`.
   - Усі операції виконуються виключно через `storage` фасад із `$lib/services/storage.ts` з обов'язковим префіксом `islandsofnonsense_` (legacy: `castlefight_`).
4. **Безпека (SECURITY-v10)**:
   - Заборонено використання необробленого `{@html}` та викликів `document.write`.
   - Усі дії підтверджуються в `src/security.test.ts`.
5. **Мовна політика (LANGUAGE-POLICY-v10)**:
   - Тексти інтерфейсу ведуться українською мовою (`uk`) та англійською (`en`) через модуль `$lib/i18n`.
   - Сувора заборона російської мови в інтерфейсі, коментарях та конфігураціях.
6. **Ігрова симуляція (Headless Engine)**:
   - Рушій симуляції (`Simulation.ts`) є чистим TypeScript-класом і не повинен імпортувати модулі DOM чи PixiJS.
   - Рендерер (`ArenaRenderer.ts`) лише візуалізує стан, наданий `Simulation`.
7. **Автоматизація версіонування:**
   - Pre-commit хук Husky автоматично піднімає patch-версію `+0.0.1` через `scripts/bump-version.mjs` після проходження тестів та перевірки типів.
8. **Канонічний список рас (12 грабельних фракцій):**
   - Єдине джерело істини — `PLAYABLE_RACES` у `$lib/engine/gameData.ts`: `Нежить`, `Орки`, `Демони`, `Техніки`, `Північ`, `Ельфи`, `Небожителі`, `Тролі`, `Елементалі`, `Тварини`, `Наги`, `Альянс`.
   - Заборонено жорстко хардкодити старі довідникові назви (`Люди`, `Хаос`, `Порча`, `Нічні ельфи`, `Збирачі`) в UI чи рендерері; для сумісності зі старими ID будівель використовуйте `formatRaceName()`.

---

## 3. Команди перевірки якості

Агент зобов'язаний виконувати верифікацію після внесення змін:

```bash
# 1. Перевірка типізації Svelte 5 та TypeScript (має бути 0 помилок)
npm run check

# 2. Перевірка лінтером та форматуванням
npm run lint

# 3. Запуск усіх юніт-тестів (симуляція, LTD, мережа, безпека, структура)
npm run test:unit

# 4. Перевірка правил Firebase RTDB на емуляторі
npm run check:rules

# 5. Перевірка збірки та бюджету бандлу
npm run check:build && npm run check:bundle
```
