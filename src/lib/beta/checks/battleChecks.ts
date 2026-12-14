import type { BetaCheck } from '../types';

export const BATTLE_CHECKS: readonly BetaCheck[] = [
	{
		id: 'battle_1',
		category: { uk: 'Будівництво', en: 'Building' },
		text: {
			uk: 'Натисніть кнопку зведення споруди на швидкій панелі, виберіть вільну клітинку й дочекайтеся завершення таймера. Споруда має стабільно випускати юнітів.',
			en: 'Click a build option in the quick dock, pick a free tile, and wait for the cooldown. The building must steadily spawn troops.'
		},
		steps: {
			uk: [
				'У бою натисніть одну з категорій швидкого будівництва на нижній панелі або виберіть будинок у командній картці робітника.',
				'Клікніть по зеленій вільній клітинці своєї половини арени й простежте появу військ після завершення таймера споруди.'
			],
			en: [
				'In battle open a build group in the bottom quick dock or select a structure from the worker command card.',
				'Place it on a valid green tile on your side and verify units spawn regularly after each timer cycle.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/engine/simulation.test.ts',
		testid: 'hud-quick-build-*-btn'
	},
	{
		id: 'battle_2',
		category: { uk: 'Зайнята клітинка', en: 'Occupied tile' },
		text: {
			uk: 'Спробуйте поставити нову споруду поверх уже збудованої або поза зоною будівництва. Будівля поставитися НЕ мусить, а золото НЕ мусить списатися.',
			en: 'Try placing a building on top of an existing one or outside the build zone. Construction must NOT happen and gold must NOT be deducted.'
		},
		steps: {
			uk: [
				'Активуйте режим будівництва будь-якої доступної споруди.',
				'Натисніть на клітинку, де вже стоїть споруда або на ворожу територію — має з’явитися підказка «Клітинка вже зайнята!», а кількість золота лишитися незмінною.'
			],
			en: [
				'Activate build mode for any affordable structure.',
				'Click an occupied tile or invalid zone — confirm the warning shows and your gold balance stays untouched.'
			]
		},
		coverage: 'manual',
		testid: 'hud-quick-build-*-btn',
		negative: true
	},
	{
		id: 'battle_3',
		category: { uk: 'Військова Кузня', en: 'War Forge' },
		text: {
			uk: 'Натисніть кнопку «Військова Кузня» й замовте покращення «Атака» або «Економіка». Рівень покращення має зрости, а золото списатися один раз.',
			en: 'Click the “War Forge” button and research “Attack” or “Economy”. The upgrade tier must advance and deduct gold once.'
		},
		steps: {
			uk: [
				'На верхній панелі бою натисніть кнопку «Військова Кузня» (або виберіть замок / кузню).',
				'Замовте покращення («Атака», «Броня» чи «Економіка») й перевірте, що лічильник рівня оновився.'
			],
			en: [
				'Click the “War Forge” button on the arena HUD.',
				'Purchase “Attack”, “Armor”, or “Economy” and confirm the tier counter increments.'
			]
		},
		coverage: 'manual',
		testid: 'hud-forge-btn'
	},
	{
		id: 'battle_4',
		category: { uk: 'Спасительний удар', en: 'Rescue Strike' },
		text: {
			uk: 'Натисніть кнопку Спасительного удару замку (клавіша E) і виберіть хвилю ворогів. Вороги в зоні мають загинути, а повторне використання бути заблокованим.',
			en: 'Press the castle Rescue Strike button (E key) and target an enemy wave. Enemies in radius must fall and a second charge must stay locked.'
		},
		steps: {
			uk: [
				'Дочекайтеся накопичення ворожої хвилі біля вашого замку.',
				'Натисніть кнопку Спасительного удару в швидкій панелі або клавішу E та вкажіть ціль — хвиля має загинути, а кнопка стати неактивною до кінця бою.'
			],
			en: [
				'Wait until enemy units gather near your castle.',
				'Click the Rescue Strike button in the quick dock or press E and target the wave — verify enemies perish and the ability becomes spent.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/engine/rescueStrike.test.ts',
		testid: 'hud-rescue-strike-btn'
	},
	{
		id: 'battle_5',
		category: { uk: 'Масовий бій', en: 'Performance' },
		text: {
			uk: 'У режимі «Пісочниця» заповніть арену спорудами до 200+ юнітів одночасно. Рух військ і прокрутка камери мають залишатися плавними без підвисань.',
			en: 'In “Sandbox” fill the arena with buildings until 200+ units clash simultaneously. Movement and camera panning must remain smooth without stalls.'
		},
		steps: {
			uk: [
				'Відкрийте «Грати» → «Пісочниця» й побудуйте 10+ казарм або вищих споруд.',
				'Коли на мостах збереться велика хвиля юнітів, порухайте камеру клавішами WASD чи дотиком і переконайтеся, що кадр не завмирає.'
			],
			en: [
				'Open “Play” → “Sandbox” and place 10+ barracks or production structures.',
				'Once 200+ units battle across lanes, pan the camera via WASD or touch and verify smooth framing without freezes.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/engine/dayNightAndPerformance.test.ts'
	},
	{
		id: 'battle_6',
		category: { uk: 'Вихід із бою', en: 'Leaving battle' },
		text: {
			uk: 'Натисніть «Покинути бій» і у вікні підтвердження оберіть «Залишитися в бою». Матч НЕ мусить перериватися або скидати прогрес.',
			en: 'Trigger “Leave Battle” and choose “Stay in Battle” inside the dialog. The match must NOT quit or reset progress.'
		},
		steps: {
			uk: [
				'Під час матчу натисніть кнопку виходу («Назад» у браузері або через меню паузи).',
				'У вікні «Покинути бій?» натисніть «Залишитися в бою» (або Esc) — бій має тривати з тими самими спорудами й золотом.'
			],
			en: [
				'During a match trigger exit (browser Back or pause menu leave).',
				'In the “Leave Battle?” modal click “Stay in Battle” (or press Esc) — verify the match continues intact.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/components/leaveGameModal.test.ts',
		testid: 'leave-cancel-btn',
		negative: true
	},
	{
		id: 'battle_7',
		category: { uk: 'Масштабування на телефоні', en: 'Touch zoom' },
		text: {
			uk: 'У бою на вузькому екрані натисніть кнопку збільшення камери на сенсорній панелі й прокрутіть арену. Інтерфейс керування не має налазити на кнопки команд.',
			en: 'On a narrow viewport tap the zoom-in button on the touch toolbar and pan around. Touch controls must stay clear of command cards.'
		},
		steps: {
			uk: [
				'Відкрийте арену в мобільній ширині екрана та натисніть кнопку збільшення («+») на сенсорній панелі.',
				'Перевірте читабельність ресурсів угорі й відсутність перекриття нижніх кнопок.'
			],
			en: [
				'Open the battle arena at mobile screen width and tap zoom-in on the touch toolbar.',
				'Verify top resource counters remain legible and bottom controls do not overlap.'
			]
		},
		coverage: 'testable',
		testid: 'arena-zoom-in'
	},
	{
		id: 'battle_8',
		category: { uk: 'Командир', en: 'Commander' },
		text: {
			uk: 'Натисніть кнопку «Командир» на верхній панелі бою та збудуйте Зал Командира або найміть героя. Поруч із замком має з’явитися керований командир.',
			en: 'Click the “Commander” button on the top arena dock and build the Commander Hall or summon the hero. Your controllable commander must appear near the castle.'
		},
		steps: {
			uk: [
				'Накопичіть достатньо золота й натисніть кнопку «Командир» угорі екрана.',
				'Оберіть будівництво Залу Командира або призов героя — після готовності командир з’явиться на арені.'
			],
			en: [
				'Gather enough gold and click “Commander” on the top action dock.',
				'Construct the Commander Hall or summon the hero — confirm the commander spawns onto the arena.'
			]
		},
		coverage: 'manual',
		testid: 'hud-commander-btn'
	},
	{
		id: 'battle_9',
		category: { uk: 'Крамниця артефактів', en: 'Artifact shop' },
		text: {
			uk: 'Натисніть кнопку крамниці предметів на верхній панелі та купіть предмет для робітника або командира. Предмет має з’явитися у слоті інвентарю.',
			en: 'Click the Shop button on the top arena dock and buy an item for your worker or commander. The item must fill an inventory slot.'
		},
		steps: {
			uk: [
				'На верхній панелі бою натисніть кнопку крамниці предметів.',
				'Придбайте доступний артефакт і перевірте появу його іконки у слотах інвентарю знизу.'
			],
			en: [
				'Click the item Shop button on the top arena dock.',
				'Purchase an affordable item and confirm its icon appears in the bottom inventory slots.'
			]
		},
		coverage: 'manual',
		testid: 'hud-shop-btn'
	}
];
