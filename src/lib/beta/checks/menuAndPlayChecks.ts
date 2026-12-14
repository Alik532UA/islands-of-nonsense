import type { BetaCheck } from '../types';

export const MENU_CHECKS: readonly BetaCheck[] = [
	{
		id: 'menu_1',
		category: { uk: 'Головне меню', en: 'Main menu' },
		text: {
			uk: 'Натисніть «Грати» на головній сторінці. Має відкритися вибір режимів без порожніх карток і зайвого горизонтального скролу.',
			en: 'Click “Play” on the home page. Mode selection must open with full cards and no horizontal scrolling.'
		},
		steps: {
			uk: [
				'Відкрийте головну сторінку гри й натисніть кнопку «Грати».',
				'Перевірте наявність карток «Бій проти комп’ютера», «Пісочниця», «Битва комп’ютерів», «Випадкові раси (All Random)» та блоку «Виклик дня».'
			],
			en: [
				'Open the home page and click “Play”.',
				'Verify “Battle vs Computer”, “Sandbox”, “Bot vs Bot”, “All Random (AR)”, and the Daily Challenge banner are rendered.'
			]
		},
		coverage: 'manual',
		testid: 'menu-play-link'
	},
	{
		id: 'menu_2',
		category: { uk: 'Налаштування бою', en: 'Match setup' },
		text: {
			uk: 'Натисніть кнопку налаштування картки «Бій проти комп’ютера», виберіть іншу складність бота й почніть матч. Вибрані параметри мають доїхати до арени.',
			en: 'Open customization on “Battle vs Computer”, pick another bot difficulty, and launch the match. Selected options must carry over into the arena.'
		},
		steps: {
			uk: [
				'На сторінці вибору режимів натисніть іконку налаштувань на картці «Бій проти комп’ютера».',
				'Змініть расу або складність супротивника, підтвердіть запуск бою й переконайтеся, що на арені активна саме вибрана конфігурація.'
			],
			en: [
				'On the play screen click the customize button on the “Battle vs Computer” card.',
				'Change bot race or difficulty, start the battle, and confirm those exact settings are active in the arena.'
			]
		},
		coverage: 'manual',
		testid: 'customize-btn-vsBot'
	},
	{
		id: 'menu_3',
		category: { uk: 'Режим Легіону', en: 'Legion mode' },
		text: {
			uk: 'Натисніть запуск режиму Легіону на сторінці режимів. Екран хвиль і підготовки військ має відкритися без зависання.',
			en: 'Launch Legion mode from the play screen. Wave setup and army preparation must load without freezing.'
		},
		steps: {
			uk: [
				'На сторінці вибору режимів прокрутіть до банера «Легіон» і натисніть кнопку запуску.',
				'Перевірте, що арена Легіону відкрилася, сітка підготовки видна й таймер хвилі запускається.'
			],
			en: [
				'On the play screen scroll to the Legion banner and click its launch button.',
				'Confirm the Legion screen opens with the deployment grid and active wave timer.'
			]
		},
		coverage: 'manual',
		testid: 'play-legion-btn'
	},
	{
		id: 'menu_4',
		category: { uk: 'Щоденний виклик', en: 'Daily challenge' },
		text: {
			uk: 'Запустіть «Виклик дня» й завершіть бій. Очки й умови виклику НЕ мусять скидатися на довільні після перезапуску тієї ж доби.',
			en: 'Start the Daily Challenge and play. Challenge seed and modifiers must NOT reset randomly on reload during the same day.'
		},
		steps: {
			uk: [
				'На екрані «Грати» натисніть кнопку запуску щоденного виклику.',
				'Запам’ятайте умови матчу, перезавантажте сторінку й переконайтеся, що набір раси та параметри цього дня лишилися незмінними.'
			],
			en: [
				'On the Play page click the Daily Challenge play button.',
				'Note the daily rules, reload the page, and confirm today’s daily challenge seed remains unchanged.'
			]
		},
		coverage: 'manual',
		testid: 'play-daily-btn',
		negative: true
	}
];
