import {fail} from './core.mjs';

// Het profiel (medewerker/beheer) kiest de weergave. Een beheerweergave
// verleent op zichzelf geen inzage in uren, tarieven of bevoegdheid tot wijzigen.
const readActions={
  session:'session',dashboard:'admin',worker:'worker','work-drawing':'worker',
  'worker/agreement-preview':'register',export:'export',rates:'rates',
  'admin/home':'manage','admin/operations':'manage','admin/documents':'manage',
  'admin/agreement-template':'manage','admin/document-signature':'manage'
};
const writeActions={
  'auth/pin':'worker','auth/lock':'worker','planning/read':'worker','planning/preferences':'worker',
  'worker/consent':'register','worker/clock':'register','worker/correction':'editOwn',
  'worker/agreement-profile':'register','worker/home':'register','worker/home-search':'register',
  'planning/save':'plan','planning/cancel':'plan','planning/copy':'plan','planning/publish':'plan',
  'admin/project':'plan','admin/geocode':'plan','admin/read':'viewOthers','rates/save':'editRates',
  'admin/approve-week':'approve','admin/confirm-auto':'approve','admin/correction':'editOthers',
  'admin/agreement-activate':'manage','admin/document':'manage','admin/agreement':'manage',
  'admin/agency':'manage','admin/travel':'manage','admin/travel-remove':'manage',
  'admin/push-rule':'manage','admin/push-rule-remove':'manage',
  'push/subscribe':'session','push/unsubscribe':'session'
};

export function requireHoursAction(user,path,read) {
  const rights=user?.rights;
  if (!rights) return;
  const worker=user.role==='worker';
  if (read&&path==='planning'&&(worker?rights.worker:rights.plan)) return;
  if (read&&['agreement-signed','project-document'].includes(path)&&(worker?rights.worker:rights.manage)) return;
  if (!read&&['admin/report','admin/recipient','admin/recipient-remove','admin/jobs'].includes(path)
    &&rights.manage&&rights.export) return;
  const actions=read?readActions:writeActions;
  if (Object.hasOwn(actions,path)) {
    const key=actions[path];
    if (key==='session'||rights[key]===true) return;
  }
  fail(403,'Je hebt voor dit bedrijf geen toegang tot deze urenfunctie.');
}

export function hoursOverview(user,data) {
  const rights=user?.rights;
  if (!rights) return data;
  if (!rights.viewOthers) {
    // Een planner heeft de namen van planbare medewerkers nodig, geen
    // registraties, facturen, locatiegegevens of persoonsgegevens uit uren.
    return {week:data.week,projects:data.projects,
      workers:data.workers.filter(w=>w.active).map(({id,name,active})=>({id,name,active})),
      agencies:rights.manage?data.agencies:[],accounts:rights.manage?data.accounts:[],
      rates:[],records:[],projectHours:[],notices:[],unread:0,assignments:[],invoices:[],weeks:[],corrections:[],changes:[]};
  }
  if (!rights.rates) {
    data.rates=[];
    for (const row of data.records) delete row.rate_cents;
  }
  if (!rights.manage) {
    data.accounts=[];
    data.workers=data.workers.map(({id,name,active,agency,anonymized})=>({id,name,active,agency,anonymized}));
  }
  return data;
}
