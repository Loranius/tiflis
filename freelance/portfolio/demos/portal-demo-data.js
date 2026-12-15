// Demo data only: invented people, invented numbers.
const staff = [
  ['1','Оксана Мельник','waiter'], ['2','Андрій Коваль','waiter'], ['3','Ірина Савчук','waiter'],
  ['4','Марко Бондар','waiter'], ['5','Софія Ткач','hostess'], ['6','Тарас Гнатюк','bar'],
  ['7','Наталія Лисенко','chef'], ['8','Олег Руденко','cook'], ['9','Юлія Шевчук','cook'],
  ['10','Денис Кравець','admin'], ['11','Віра Остапчук','waiter'], ['12','Роман Зінченко','runner'],
].map(([id,name,role]) => ({ id, name, role, role2: null, avatar: null }));
const WT=[{code:'',label:'Не призначено',tone:'neutral'},{code:'Р',label:'Робоча',tone:'work'},{code:'Х',label:'Вихідний',tone:'off'},{code:'О',label:'Відпустка',tone:'leave'},{code:'СН',label:'Сніданки',tone:'breakfast'},{code:'Б',label:'Бар',tone:'bar'},{code:'С',label:'Сомельє',tone:'neutral'},{code:'Р/Б',label:'Робоча + бар',tone:'mixed'},{code:'СН/Б',label:'Сніданки + бар',tone:'mixed'},{code:'С/Р',label:'Сомельє + робоча',tone:'mixed'},{code:'С/Б',label:'Сомельє + бар',tone:'mixed'}];
const DT=[{code:'',label:'Не призначено',tone:'neutral'},{code:'Р',label:'Робоча',tone:'work'},{code:'Х',label:'Вихідний',tone:'off'},{code:'О',label:'Відпустка',tone:'leave'},{code:'Д',label:'Позначка Д',tone:'neutral'}];
const PW=['Р','Р','Х','Р','СН','Х','Р','Р/Б','Х','Х','Р','СН','Р','Х'];
const PD=['Р','Р','Х','Р','Р','Х','Х','Р','Р','Х','Р','Р','Х','Х'];
function entries(month) {
  const [y,m] = month.split('-').map(Number); const days = new Date(y, m, 0).getDate(); const out = [];
  staff.forEach((s, i) => { for (let d = 1; d <= days; d++) out.push({ user_id: s.id, date: `${month}-${String(d).padStart(2,'0')}`, shift: (s.role==='waiter'?PW:PD)[(d + i*3) % 14] }); });
  return out;
}
const today = '2026-12-15';
const dutiesAll = [['tables','Сервірування столів'],['bar','Підготувати барну станцію'],['terrace','Перевірити зал і терасу'],['menu','Протерти й розкласти меню'],['close','Закриття залу']];
const zones = [['hall','Основна зала'],['booths','Кабінки'],['veranda','Веранда']];
const working = staff.filter(s=>['waiter','runner'].includes(s.role)).slice(0,4).map(s=>({id:s.id,name:s.name,shift:'Р',avatar:null,telegramLinked:true}));
function plan(planType, date) {
  return { ok:true, planType, date, definitions: dutiesAll.map(([key,title])=>({key,title})), zones: zones.map(([key,title])=>({key,title})),
    workingWaiters: working,
    assignments: dutiesAll.slice(0, planType==='handover'?2:4).map(([key],i)=>({ id:i+1+(date===today?0:100)+(planType==='handover'?200:0), plan_type:planType, work_date:date, duty_key:key, assignee_id:working[(i+(planType==='handover'?1:0))%4].id, assignee_name:working[(i+(planType==='handover'?1:0))%4].name, assignee_shift:'Р', assignee_working:true, status: i<2?'done':'pending', completed_by:i<2?working[i%4].id:null, completed_at:i<2?date+'T10:15:00Z':null })),
    zoneAssignments: zones.map(([key],i)=>({ id:i+1, work_date:date, zone_key:key, slot:i===1?1:0, assignee_id:working[i].id, assignee_name:working[i].name, assignee_shift:'Р', assignee_working:true })),
    zoneBookings: [{zone_key:'booths',slot:2,booked_time:'19:00',guests:6,children:1,guest_name:'Бронювання 6 осіб',has_menu:true,advance:1500,fully_paid:false}],
    publication: { plan_type:planType, work_date:date, published_by:'10', published_at:date+'T09:00:00Z', telegram_sent:4, telegram_skipped:0 },
    me: { id:'1', name:'Оксана Мельник', shift:'Р' }, permissions:{ canManage:true } };
}
const R = {
  schedule_bootstrap: (b) => ({ ok:true, me:{legacyUserId:'1',canEditAll:false}, month:b.month, users: staff, entries: entries(b.month), orders:{}, shiftTypes:{waiter:WT,default:DT} }),
  birthdays_bootstrap: () => ({ ok:true, people: [ {id:1,full_name:'Ірина Савчук',birthday_month:12,birthday_day:15,user_id:'3'}, {id:2,full_name:'Тарас Гнатюк',birthday_month:12,birthday_day:21,user_id:'6'}, {id:3,full_name:'Юлія Шевчук',birthday_month:1,birthday_day:4,user_id:'9'} ] }),
  planner_bootstrap: (b) => plan(b.plan_type, b.date),
  today_cash_get: () => ({ ok:true, date: today, canUseCash:true, entry:{ cash: 18450, tips: 1320 } }),
  today_reservations_get: () => ({ ok:true, canView:true, publication:true, reservations:[
    {id:1,time:'13:00',durationMinutes:90,guests:2,guestName:'Олена',note:null,menuNote:null,status:'occupied',tableLabel:'4',mergedTables:[]},
    {id:2,time:'18:30',durationMinutes:120,guests:4,guestName:'Максим',note:'День народження',menuNote:null,status:'booked',tableLabel:'7',mergedTables:['8']},
    {id:3,time:'19:00',durationMinutes:150,guests:6,guestName:'Ігор',note:'Дитячий стілець',menuNote:'Банкетне меню',status:'booked',tableLabel:'К2',mergedTables:[]} ] }),
};
module.exports = (url, body, user) => {
  const p = url.pathname;
  if (p.startsWith('/auth/v1/user')) return user;
  if (p.startsWith('/rest/v1/staff_profiles')) return { legacy_user_id: '1', display_name: 'Оксана Мельник', role: global.DEMO_ROLE || 'waiter', role2: null, active: true, can_notify: true };
  if (p.startsWith('/rest/v1/rpc/')) return null;
  const h = body && R[body.action];
  return h ? h(body) : undefined;
};
