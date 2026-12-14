import type { BetaCheck } from '../types';

export const SETTINGS_CHECKS: readonly BetaCheck[] = [
	{
		id: 'settings_1',
		category: { uk: 'Оформлення', en: 'Themes' },
		text: {
			uk: 'Відкрийте «Налаштування гри» й перемкніть по черзі всі 4 кольорові теми. У кожній темі текст, кнопки й рамки мають лишатися контрастними та розбірливими.',
			en: 'Open “Game Settings” and switch through all 4 color themes. Text, buttons, and borders must stay clear and legible in every theme.'
		},
		steps: {
			uk: [
				'У верхній панелі натисніть кнопку налаштувань (шестерня), перейдіть на вкладку «Інтерфейс».',
				'Виберіть послідовно «Темна (Графіт)», «Світла», «Помаранчева» та «Зелена» — перевірте, що жоден напис не зливається з фоном.'
			],
			en: [
				'Open “Game Settings” from the header and switch to the “Interface” tab.',
				'Cycle through “Dark (Graphite)”, “Light”, “Orange”, and “Green” — verify every label stays readable against its surface.'
			]
		},
		coverage: 'covered',
		test: 'src/theme-contrast.test.ts',
		testid: 'settings-theme-*'
	},
	{
		id: 'settings_2',
		category: { uk: 'Мова', en: 'Language' },
		text: {
			uk: 'На вкладці «Мова» перемкніть інтерфейс на English і назад на Українську. Меню й підписи кнопок не мають лишати неперекладених рядків.',
			en: 'On the “Language” tab switch interface language to English and back to Ukrainian. Menus and button captions must translate without leftover strings.'
		},
		steps: {
			uk: [
				'У «Налаштуваннях гри» відкрийте вкладку «Мова» та натисніть «English».',
				'Перегляньте меню й заголовки модального вікна, потім поверніть «Українська».'
			],
			en: [
				'In “Game Settings” open the “Language” tab and select “English”.',
				'Inspect menus and modal headings for leftover text from the previous language, then switch back to Ukrainian.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/i18n/i18n.test.ts',
		testid: 'settings-lang-en'
	},
	{
		id: 'settings_3',
		category: { uk: 'Звук', en: 'Audio' },
		text: {
			uk: 'На вкладці «Звук» вимкніть «Звукові ефекти (SFX)» і натисніть кнопки меню або будівництва. Сторонніх звуків лунати НЕ мусить.',
			en: 'On the “Audio” tab disable “Sound Effects (SFX)” and click menu or build controls. No SFX audio must play.'
		},
		steps: {
			uk: [
				'Відкрийте «Налаштування гри» → вкладка «Звук» і вимкніть перемикач «Звукові ефекти (SFX)».',
				'Поклацайте по кнопках навігації або арени — звук ефектів не повинен відтворюватися.'
			],
			en: [
				'Open “Game Settings” → “Audio” tab and toggle “Sound Effects (SFX)” off.',
				'Click around navigation and arena controls — confirm no SFX clips trigger.'
			]
		},
		coverage: 'manual',
		testid: 'settings-sound-toggle',
		negative: true
	},
	{
		id: 'settings_4',
		category: { uk: 'Оновлення сторінки', en: 'App update' },
		text: {
			uk: 'Коли виходить нова версія гри, в інтерфейсі має з’являтися пропозиція оновитися без раптового перезавантаження під час активного бою.',
			en: 'When a new build ships, an update prompt must appear without forcibly reloading the page during active battle.'
		},
		coverage: 'covered',
		test: 'src/lib/pwa/serviceWorkerUpdate.test.ts',
		negative: true
	},
	{
		id: 'settings_5',
		category: { uk: 'Зміна розміру і скрол', en: 'Viewport & scroll' },
		text: {
			uk: 'Звузьте вікно браузера до ширини телефона (375 px) і пройдіть головну, налаштування та онлайн-лобі. Горизонтальної прокрутки бути НЕ мусить.',
			en: 'Narrow the browser window to phone width (375 px) across Home, Settings, and Online Lobby. Horizontal scrolling must NOT appear.'
		},
		steps: {
			uk: [
				'Відкрийте режим вузького екрана (приблизно 375 px завширшки) на головній і в розділі «Онлайн».',
				'Спробуйте прокрутити сторінку вбік — контент має вміщатися по ширині без горизонтальної смуги прокрутки.'
			],
			en: [
				'Resize the viewport to ~375 px wide on Home and Online screens.',
				'Try scrolling sideways — confirm all cards and buttons fit cleanly without horizontal overflow.'
			]
		},
		coverage: 'manual',
		negative: true
	},
	{
		id: 'settings_6',
		category: { uk: 'Закриття вікон', en: 'Modal closing' },
		text: {
			uk: 'Відкрийте «Налаштування гри» і натисніть клавішу Escape. Вікно має закритися одразу й повернути керування сторінці.',
			en: 'Open “Game Settings” and press the Escape key. The dialog must close immediately and restore page interaction.'
		},
		steps: {
			uk: [
				'Відкрийте «Налаштування гри» через верхню панель.',
				'Натисніть Escape на клавіатурі — модальне вікно має закритися без додаткових кліків.'
			],
			en: [
				'Open “Game Settings” from the header.',
				'Press Escape on your keyboard — verify the modal closes right away.'
			]
		},
		coverage: 'manual',
		key: 'Escape'
	}
];
