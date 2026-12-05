# Islands of Nonsense (Castle Fight Web)

Браузерний тактичний авто-батлер, натхненний класичною картою Warcraft III _Castle Fight (v37 / 1.17)_. Гравці зводять будівлі на своїх островах, формують армії на трьох лініях із мостами, керують робітниками, кузнею, крамницею, здібностями командира та змагаються проти ШІ або онлайн до **7v7**.

🌐 **Продакшн**: https://alik532ua.github.io/islands-of-nonsense/

## Технології

- **SvelteKit 3** + **Svelte 5 (Runes)** + **TypeScript (`strict: true`)**
- **PixiJS 8** (WebGL/WebGPU рендерер арени, відокремлений від чистого рушія `Simulation`)
- **Tailwind CSS v4**
- **Firebase Auth & Realtime Database** (лобі, швидкий пошук `seek`, детермінований lockstep-мультиплеєр із відновленням десинків, глядачі, чат, друзі)
- **GitHub Pages** (`@sveltejs/adapter-static`)

## Маршрути

- `/` — головне меню, вибір командира та швидкий старт
- `/play` — налаштування локальної гри проти ботів та щоденні виклики
- `/online` — онлайн-лобі, швидкий пошук, створення/приєднання за кодом або QR, чат та друзі
- `/account` — профіль гравця, прив'язка акаунта (Email/Google), досягнення, статистика та реплеї
- `/assets-showcase`, `/audio-showcase`, `/beta-test-checklists` — допоміжні вітрини та чеклисти

## Розробка

```bash
npm install
npm run dev        # локальний сервер на http://localhost:5174
```

## Перевірки та гейти

```bash
npm run check         # svelte-check + TypeScript
npm run lint          # prettier --check + eslint
npm test              # Vitest юніт- та інваріантні тести
npm run check:i18n    # паритет ключів uk / en
npm run check:rules   # перевірка правил Firebase RTDB (статично + емулятор)
npm run test:balance  # headless-прогін балансу
npm run build         # production-збірка
npm run check:build   # перевірка зібраного build/
npm run check:bundle  # перевірка бюджетів бандлу
npm run test:e2e      # Playwright E2E та axe-core a11y
```

## Спільний origin

Застосунок живе на спільному домені `alik532ua.github.io`, тому:

- production `base` дорівнює `/islands-of-nonsense` (у dev — `''`);
- усі ключі Web Storage ізольовані префіксом `islandsofnonsense_` через фасад `src/lib/services/storage.ts`.
