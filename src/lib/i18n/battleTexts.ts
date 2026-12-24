import { BOSS_DEFINITIONS } from '$lib/engine/bosses';
import { COMMANDERS, getCommanderName } from '$lib/engine/commanders';
import { CASTLE_ITEMS_LIST } from '$lib/engine/items';
import { RACE_ABILITIES } from '$lib/engine/raceAbilities';
import { localizeEntityName } from './entityNames';
import type { Locale } from './index';
import { translatePhrase } from './phrases';

/** Short texts that float over the battlefield. The simulation writes them in Ukrainian. */
const BATTLE_PHRASES: Record<string, string> = {
	// Building
	'Не можна будувати тут!': "Can't build here!",
	'Дім командира вже збудовано!': 'Commander Hall already built!',
	'Кузня вже збудована!': 'Forge already built!',
	'Магазин вже збудовано!': 'Shop already built!',
	'Потрібна Їжа! Купіть Сир у замку': 'Food needed! Buy Cheese at the castle',
	'Режим -na: артилерія заборонена!': 'Mode -na: artillery is banned!',
	'Режим -nl: легендарні споруди заборонені!': 'Mode -nl: legendary buildings are banned!',
	'Режим -nu: особливі споруди заборонені!': 'Mode -nu: unique buildings are banned!',
	'У черзі': 'Queued',
	'Ліміт споруд (#/#)!': 'Building limit (#/#)!',
	'Потрібна Деревина! (#)': 'Lumber needed! (#)',
	'+# Деревини': '+# Lumber',
	'-#g (Апгрейд)': '-#g (Upgrade)',
	'+#g (Скасовано)': '+#g (Cancelled)',
	'+#g (Знесено)': '+#g (Demolished)',
	'+Готово!': '+Done!',
	'Відремонтовано!': 'Repaired!',
	'Міст відбудовано!': 'Bridge rebuilt!',
	'Міст відремонтовано!': 'Bridge repaired!',
	'Ремонт мосту...': 'Repairing the bridge...',
	'Потрібно # деревини для ремонту!': '# lumber needed for the repair!',
	'Немає золота!': 'No gold!',
	'Телепорт!': 'Teleport!',
	// Combat
	'*Оглушення!*': '*Stun!*',
	'*Розтрощення!*': '*Crush!*',
	Отрута: 'Poison',
	Холод: 'Frost',
	'Переродження! (#% HP)': 'Reborn! (#% HP)',
	'Воскресіння!': 'Resurrected!',
	'Промах! (Прокляття)': 'Miss! (Curse)',
	'Ухилення!': 'Evaded!',
	'Щит мани': 'Mana Shield',
	'!#! Відбиття': '!#! Reflected',
	'+#g за Боса!': '+#g for the Boss!',
	'+#g Брухт': '+#g Scrap',
	'+Велика Збірка (+#% AS)': '+Great Assembly (+#% AS)',
	'+Уламки (+#% AS)': '+Scraps (+#% AS)',
	'Невразливий!': 'Invulnerable!',
	'Дружній вогонь!': 'Friendly fire!',
	'Цілей не знайдено!': 'No targets found!',
	'Гармата замку покращена! (КД #с)': 'Castle cannon upgraded! (CD #s)',
	// Spells
	'*Громовий удар!*': '*Thunder Strike!*',
	'Астрал!': 'Banished!',
	'Блискавка!': 'Lightning!',
	'Вибух трупа!': 'Corpse Explosion!',
	'Вогонь віри!': 'Inner Fire!',
	'Громовий тупіт!': 'War Stomp!',
	'Лють! (+#% шв.)': 'Bloodlust! (+#% speed)',
	'Очищення!': 'Purge!',
	'Перетворення!': 'Polymorph!',
	'Прокляття!': 'Curse!',
	'Підняття мерця!': 'Raise Dead!',
	'Розвіювання!': 'Dispel!',
	'Смерч!': 'Cyclone!',
	'Сітка!': 'Net!',
	'Уповільнення!': 'Slow!',
	'+# HP Пожирання': '+# HP Cannibalize',
	'Спалення мани (-#)': 'Mana Burn (-#)',
	// Special buildings
	'+Паладин!': '+Paladin!',
	'Цунамі!': 'Tsunami!',
	'+Прилив': '+Tide',
	'Пісня Сирен': 'Siren Song',
	Промінь: 'Beam',
	Хаос: 'Chaos',
	Очищення: 'Cleanse',
	'Стирання!': 'Erase!',
	'Метеор!': 'Meteor!',
	'Світло!': 'Light!',
	'Щит!': 'Shield!',
	'+Аватар!': '+Avatar!',
	Благословення: 'Blessing',
	'+Скелети!': '+Skeletons!',
	'Чума!': 'Plague!',
	'+# Вартових!': '+# Guards!',
	'Отрута!': 'Poison!',
	'Мороз!': 'Frost!',
	'Льодопад!': 'Icefall!',
	'Витяжка!': 'Drain!',
	'Буря!': 'Storm!',
	'Зорепад!': 'Starfall!',
	'+Ремонт': '+Repair',
	'+Щит': '+Shield',
	'Розряд!': 'Discharge!',
	Розморозка: 'Thaw',
	// Economy, shop and commanders
	'+#g Домінування': '+#g Domination',
	'+#g Монета!': '+#g Coin!',
	'+#g Випадкова раса!': '+#g Random race!',
	'+#g (Рятівний удар ×#!)': '+#g (Rescue Strike ×#!)',
	'РЯТІВНИЙ УДАР! (-#)': 'RESCUE STRIKE! (-#)',
	'Робітник прямує до зони удару...': 'The worker is heading to the strike zone...',
	'Тільки на своєму острові!': 'Only on your own island!',
	'Спочатку збудуйте Кузню!': 'Build a Forge first!',
	'Кузня +#': 'Forge +#',
	'Спочатку збудуйте Дім командира (#g, #w)!': 'Build a Commander Hall first (#g, #w)!',
	'Для зміни потрібно #g та #w!': 'Changing costs #g and #w!',
	'Раса вже зайнята (-ur)!': 'Race already taken (-ur)!',
	'Раса заблокована (-ban)!': 'Race is banned (-ban)!',
	'+# HP Ремонт!': '+# HP Repair!',
	'Бойовий Ріг! (+#% Біг, +#% Атака)': 'War Horn! (+#% Move, +#% Attack)',
	'Бойові Барабани! (+#% Шкоди)': 'War Drums! (+#% Damage)',
	'Лазурний купол! (Невразливість)': 'Azure Dome! (Invulnerable)',
	'МІНА! (# шкоди)': 'MINE! (# damage)',
	'Подвійна шкода! (+#%)': 'Double Damage! (+#%)',
	'Почетверена шкода! (+#%)': 'Quad Damage! (+#%)',
	'Руна Могутності! (х# Шкоди гармат)': 'Rune of Might! (x# cannon damage)',
	'ТАКТИЧНИЙ ЯДЕРНИЙ УДАР!': 'TACTICAL NUCLEAR STRIKE!',
	'Дисперсійний Жезл! (# розвіяно)': 'Dispersion Wand! (# dispelled)',
	'Сувій Слабкості! (# ворогів)': 'Scroll of Weakness! (# enemies)',
	'Куля блискавок! (# цілей)': 'Lightning Orb! (# targets)',
	'Куля блискавок у торбі!': 'Lightning Orb is in the bag!',
	'Чарівний жезл отримано!': 'Magic Wand received!',
	'Покращений жезл отримано!': 'Improved Wand received!',
	'+# Їжа! (Сир)': '+# Food! (Cheese)',
	'Торба заповнена!': 'The bag is full!',
	'Інвентар союзника заповнений!': "The ally's bag is full!",
	'Немає ворогів поруч!': 'No enemies nearby!',
	'Перезарядка: #с': 'Cooldown: #s',
	// What follows the name of a race ability
	'+#% HP, дикий біг': '+#% HP, wild run',
	'+#% швидкості, регенерація': '+#% speed, regeneration',
	'+#% шкоди': '+#% damage',
	'+#% ухилення': '+#% evasion',
	'+# броні': '+# armor',
	'+Велика збірка': '+Great Assembly',
	'+Швидкість атаки': '+Attack speed',
	'-#% HP ворогам': '-#% enemy HP',
	'-#% швидкості ворога': '-#% enemy speed',
	Зараження: 'Infection',
	'Зцілення та очищення': 'Healing and cleansing',
	'Шок та стихія': 'Shock and elements'
};

const NAMES_EN = new Map<string, string>([
	...[...CASTLE_ITEMS_LIST, ...Object.values(RACE_ABILITIES), ...BOSS_DEFINITIONS].map(
		(item) => [item.nameUk.toLowerCase(), item.nameEn] as const
	),
	...COMMANDERS.map((cmd) => [cmd.name.toLowerCase(), getCommanderName(cmd, 'en')] as const)
]);

const nameEn = (name: string) => NAMES_EN.get(name.toLowerCase()) ?? localizeEntityName(name, 'en');

/** Texts around the name of an item, a building or a person. */
const WITH_NAME: [RegExp, (name: string, rest: string) => string][] = [
	[/^Зруйновано: (.+)$/, (name) => `Destroyed: ${name}`],
	[/^Підібрано: (.+)$/, (name) => `Picked up: ${name}`],
	[/^Передано: (.+)$/, (name) => `Handed over: ${name}`],
	[/^(.+) викладено$/, (name) => `${name} dropped`],
	[/^Торба повна! (.+) на землі$/, (name) => `Bag full! ${name} is on the ground`],
	[/^БОС: (.+)!$/, (name) => `BOSS: ${name}!`],
	[/^Командир: (.+) (\(\d+%\))$/, (name, rest) => `Commander: ${name} ${rest}`],
	[
		/^Випадковий командир ×2: (.+) (\(\d+%\)!)$/,
		(name, rest) => `Random commander ×2: ${name} ${rest}`
	],
	[
		/^(.+)! \((.+)\)$/,
		(name, rest) => `${name}! (${translatePhrase(BATTLE_PHRASES, rest) ?? rest})`
	],
	[/^(.+)!$/, (name) => `${name}!`]
];

function toEnglish(text: string): string {
	const phrase = translatePhrase(BATTLE_PHRASES, text);
	if (phrase !== null) return phrase;
	for (const [pattern, build] of WITH_NAME) {
		const match = pattern.exec(text);
		if (match) return build(nameEn(match[1]), match[2] ?? '');
	}
	return text;
}

const cache = new Map<string, string>();

/** Runs for every text on every frame, hence the cache; it starts over when it grows. */
export function localizeBattleText(text: string, locale: Locale): string {
	if (locale === 'uk') return text;
	let translated = cache.get(text);
	if (translated === undefined) {
		if (cache.size > 500) cache.clear();
		translated = toEnglish(text);
		cache.set(text, translated);
	}
	return translated;
}
