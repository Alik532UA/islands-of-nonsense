import type { BetaCheck } from '../types';

export const ONLINE_CHECKS: readonly BetaCheck[] = [
	{
		id: 'online_1',
		category: { uk: 'Створення кімнати', en: 'Room creation' },
		text: {
			uk: 'На сторінці «Онлайн Битви» натисніть «Створити кімнату». Згенерований код кімнати має бути коротким і не містити схожих на вигляд символів (0/O, 1/I/L).',
			en: 'On “Online Battles” click “Create Room”. The generated room code must be concise and avoid visually ambiguous characters (0/O, 1/I/L).'
		},
		steps: {
			uk: [
				'Відкрийте сторінку «Онлайн» і натисніть «Створити кімнату».',
				'Скопіюйте показаний код у лобі кнопкою «Копіювати код» і перевірте, що символи читаються однозначно.'
			],
			en: [
				'Open the Online page and click “Create Room”.',
				'Check the generated room code and use “Copy code” to verify every character is unambiguous.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/net/roomCode.test.ts',
		testid: 'online-create-room-btn'
	},
	{
		id: 'online_2',
		category: { uk: 'Вхід за кодом', en: 'Join by code' },
		text: {
			uk: 'Натисніть «Приєднатися за кодом» і введіть неіснуючий або вигаданий код. Кімната відкритися НЕ мусить — має з’явитися чітке повідомлення про помилку.',
			en: 'Click “Join by Code” and submit an invalid or nonexistent room code. No room must open — a clear error alert must display.'
		},
		steps: {
			uk: [
				'На сторінці «Онлайн Битви» натисніть «Приєднатися за кодом».',
				'Введіть довільний неіснуючий код із 4 символів та натисніть «Увійти» — переконайтеся, що з’являється повідомлення про недоступність кімнати.'
			],
			en: [
				'On “Online Battles” click “Join by Code”.',
				'Enter a nonexistent 4-character code and click “Join” — confirm an error message indicates the room is unavailable.'
			]
		},
		coverage: 'manual',
		testid: 'online-join-code-btn',
		negative: true
	},
	{
		id: 'online_3',
		category: { uk: 'Швидкий пошук', en: 'Quick match' },
		text: {
			uk: 'Натисніть «Швидкий пошук» і скасуйте пошук під час очікування. Стан лобі має повернутися назад до списку кімнат без завислого таймера.',
			en: 'Click “Quick Match” and press cancel while waiting. The lobby must return cleanly to the room list with no stuck spinner.'
		},
		steps: {
			uk: [
				'На сторінці «Онлайн Битви» натисніть «Швидкий пошук».',
				'Поки показується екран «Шукаємо суперника в мережі...», натисніть «Скасувати» і перевірте повернення до кнопок створення й входу.'
			],
			en: [
				'On “Online Battles” click “Quick Match”.',
				'While “Searching for an opponent online...” is shown, click “Cancel” and confirm clean return to lobby controls.'
			]
		},
		coverage: 'manual',
		testid: 'online-quick-search-btn'
	},
	{
		id: 'online_4',
		category: { uk: 'Присутність у лобі', en: 'Presence sync' },
		text: {
			uk: 'Відкрийте одну кімнату у двох вкладках і закрийте вкладку гостя. Індикатор гостя у господаря має перейти в офлайн протягом кількох секунд.',
			en: 'Open the same room in two tabs and close the guest tab. The host lobby must mark the guest offline within seconds.'
		},
		steps: {
			uk: [
				'Створіть приватну або публічну кімнату в першій вкладці й зайдіть за її кодом у другій.',
				'Закрийте другу вкладку та подивіться на список гравців у першій — бейдж «Онлайн» напроти гостя має зникнути.'
			],
			en: [
				'Create a room in tab 1 and join it by code in tab 2.',
				'Close tab 2 and watch the players list in tab 1 — confirm the guest’s “Online” badge clears.'
			]
		},
		coverage: 'covered',
		test: 'src/lib/net/onlineRoomUxAndSync.test.ts'
	}
];

export const ACCOUNT_CHECKS: readonly BetaCheck[] = [
	{
		id: 'account_1',
		category: { uk: 'Профіль', en: 'Profile' },
		text: {
			uk: 'На сторінці акаунта змініть «Ім’я в грі» та натисніть «Зберегти профіль». Після перезавантаження нове ім’я має лишитися в полі.',
			en: 'On the Account page edit “In-game Name” and click “Save Profile”. The updated name must persist after reloading the page.'
		},
		steps: {
			uk: [
				'Відкрийте сторінку «Акаунт та Профіль» і на вкладці «Профіль» введіть нове ім’я у поле «Ім’я в грі».',
				'Натисніть «Зберегти профіль», дочекайтеся «Збережено!» і натисніть F5 — поле має зберегти нове ім’я.'
			],
			en: [
				'Open “Account & Profile”, select the “Profile” tab, and type a new display name.',
				'Click “Save Profile”, wait for “Saved!”, and press F5 — verify the new name persists.'
			]
		},
		coverage: 'manual',
		testid: 'btn-save-profile'
	},
	{
		id: 'account_2',
		category: { uk: 'Статистика і рейтинг', en: 'Stats & leaderboard' },
		text: {
			uk: 'Перемкніться на вкладки «Статистика» і «Таблиця лідерів». Дані й перелік місць мають відкриватися без помилок консолі.',
			en: 'Switch between “Statistics” and “Leaderboard” tabs. Saved stats and leaderboard rows must render without console errors.'
		},
		steps: {
			uk: [
				'На сторінці «Акаунт» натисніть вкладку «Статистика» й перевірте показники «Зіграно матчів» та історію ігор.',
				'Перейдіть на вкладку «Таблиця лідерів» і переконайтеся, що таблиця рейтингу та стан поточного гравця показуються коректно.'
			],
			en: [
				'On Account click “Statistics” and verify match counters and history list render cleanly.',
				'Switch to “Leaderboard” and confirm the rankings and your current rank block render without errors.'
			]
		},
		coverage: 'manual',
		testid: 'tab-leaders'
	},
	{
		id: 'account_3',
		category: { uk: 'Видалення акаунта', en: 'Delete account' },
		text: {
			uk: 'Натисніть «Видалити акаунт» у зоні небезпеки. Акаунт НЕ мусить стертися з одного кліку — має спершу з’явитися крок підтвердження.',
			en: 'Click “Delete account” in the danger zone. The account must NOT be wiped in one click — a confirmation step must appear first.'
		},
		steps: {
			uk: [
				'Авторизуйтеся у профілі, прогорніть униз до блоку «Небезпечна зона» й натисніть «Видалити акаунт».',
				'Переконайтеся, що з’являється кнопка «Підтвердити видалення», а дані лишаються цілими без натискання підтвердження.'
			],
			en: [
				'Sign in on Account, scroll to the Danger Zone, and click “Delete account”.',
				'Confirm a separate “Confirm Deletion” step appears and nothing is deleted prematurely.'
			]
		},
		coverage: 'manual',
		testid: 'btn-delete-account-open',
		negative: true
	},
	{
		id: 'account_4',
		category: { uk: 'Вхід поштою', en: 'Email auth' },
		text: {
			uk: 'Натисніть на форму входу і спробуйте увійти з неправильним або коротким паролем. Сторінка має лишитися в робочому стані й показати зрозуміле повідомлення.',
			en: 'Open the sign-in form and submit an invalid or short password. The page must remain responsive and display a readable error.'
		},
		steps: {
			uk: [
				'На вкладці «Профіль» відкрийте блок входу та введіть пошту з коротким (менше 6 символів) чи невірним паролем.',
				'Натисніть кнопку входу й переконайтеся, що помилка показується в інтерфейсі без падіння сторінки.'
			],
			en: [
				'In “Profile” open the login form and enter an email with a short (<6 chars) or wrong password.',
				'Submit and confirm an inline error displays cleanly without crashing the page.'
			]
		},
		coverage: 'covered',
		test: 'src/routes/account/account-auth-form.test.ts',
		testid: 'login-submit-btn'
	}
];
