import * as L from '/home/user/tiflis/supabase/functions/tiflis-telegram-bot/logic.ts';
const out = {
  today: L.formatToday([
    {name:'Оксана М.',shift:'Р',department:'Офіціанти'},{name:'Андрій К.',shift:'СН',department:'Офіціанти'},{name:'Ірина С.',shift:'Р/Б',department:'Офіціанти'},
    {name:'Тарас Г.',shift:'Р',department:'Бар'},{name:'Наталія Л.',shift:'Р',department:'Кухня'},{name:'Олег Р.',shift:'Р',department:'Кухня'}]),
  lunch: L.formatLunch('вівторок, 15 грудня', [{name:'Суп-харчо',kind:'Перше',emoji:'🍲'},{name:'Чахохбілі з рисом',kind:'Друге',emoji:'🍗'},{name:'Салат з овочів',kind:'Салат',emoji:'🥗'},{name:'Компот',kind:'Напій',emoji:'🥤'}]),
  birthdays: L.formatBirthdays([{name:'Ірина Савчук',month:12,day:15},{name:'Тарас Гнатюк',month:12,day:21},{name:'Юлія Шевчук',month:1,day:4}], '2026-12-15'),
  stats: L.formatStats({ total: 1284, people: 14, top: [{name:'Оксана М.',count:212},{name:'Денис К.',count:188},{name:'Ірина С.',count:151},{name:'Тарас Г.',count:97}], hours: {'11':80,'12':140,'21':260,'22':190}, weekdays: {'5':300,'6':280,'1':120} }, L.parseStatsPeriod('тиждень')),
  best: L.formatBest('Ірина Савчук', 'demo'),
};
console.log(JSON.stringify(out));
