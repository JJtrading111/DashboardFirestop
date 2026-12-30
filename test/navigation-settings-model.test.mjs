import test from 'node:test';
import assert from 'node:assert/strict';
import {navigationSections,orderedNavigation,hasRouteAccess,hasSectionAccess,hasAccessRestrictions,isNavigationAdmin,isAccessOwner} from '../public/model.mjs';

const routes=navigationSections.flatMap(section=>section.items.map(([route])=>route));
const user=(role='verkoper',extra={})=>({id:'person',companyId:'c-noord',role,...extra});

test('menu order is deterministic, non-mutating and appends sections and items missing from saved preferences',()=>{
 const original=JSON.stringify(navigationSections),settings={navigationOrder:{sections:['calculator','management'],items:{sales:['reports','dashboard','calls'],management:['settings','team']}}};
 const result=orderedNavigation(settings);
 assert.deepEqual(result.map(section=>section.key),['home','calculator','management','calls','sales','nieuw','offers','projects','onderhoud','uren']);
 assert.equal(result[0].directRoute,'dashboard');
 assert.deepEqual(result.find(section=>section.key==='sales').items.map(([route])=>route),['reports','leads','kanban','callbacks','feed']);
 const callSection=result.find(section=>section.key==='calls');
 assert.equal(callSection.title,'Bellijst');assert.equal(callSection.directRoute,undefined);
 assert.deepEqual(callSection.items.map(([route])=>route),['calls','upcoming-calls']);
 const saved={navigationOrder:{sections:['home','sales','management'],items:{sales:['calls','leads']}}},before=structuredClone(saved);
 assert.deepEqual(orderedNavigation(saved).slice(0,4).map(section=>section.key),['home','calls','sales','management']);
 assert.deepEqual(saved,before);
 assert.deepEqual(result[2].items.slice(0,2).map(([route])=>route),['settings','team']);
 assert.equal(JSON.stringify(navigationSections),original);
 assert.equal(result.flatMap(section=>section.items).length,routes.length);
});

test('old, malformed or partially stale stored menu order safely falls back to known routes',()=>{
 for(const settings of [undefined,null,{}, {navigationOrder:null},{navigationOrder:{sections:'invalid',items:[]}}])assert.deepEqual(orderedNavigation(settings).map(section=>section.key),navigationSections.map(section=>section.key));
 const result=orderedNavigation({navigationOrder:{sections:['unknown','management','home','management',null],items:{sales:['calls','unknown','calls',3],management:['calculator','settings']}}});
 assert.deepEqual(result.map(section=>section.key),['home','management','calls','sales','nieuw','calculator','offers','projects','onderhoud','uren']);
 assert.equal(result[2].items[0][0],'calls');assert.equal(result[1].items[0][0],'settings');
 assert.equal(new Set(result.flatMap(section=>section.items.map(([route])=>route))).size,routes.length);
});

test('legacy account defaults and coarse access blocks remain compatible',()=>{
 for(const role of ['verkoper','bedrijfsbeheerder']){
  const person=user(role);
  for(const route of ['dashboard','leads','kanban','calls','callbacks','feed','reports','sources','team','settings','customers'])assert.equal(hasRouteAccess(person,route),true,role+' '+route);
  for(const route of ['seller-overview','logbook','all-companies','deleted-leads','calculator','customer-fields','dv-products','maintenance','maintenance-inspect'])assert.equal(hasRouteAccess(person,route),false,role+' '+route);
 }
 const blocked=user('hoofdbeheerder',{sectionAccess:{leads:false,sources:false,people:false,settings:false,calculator:false,customers:false,'dv-products':false,uren:false,onderhoud:false}});
 for(const route of routes)assert.equal(hasRouteAccess(blocked,route),false,route);
 for(const area of ['leads','sources','people','settings','calculator'])assert.equal(hasSectionAccess(blocked,area),false,area);
});

test('menu grants preserve the chief-only routes without changing role or company',()=>{
 for(const role of ['verkoper','bedrijfsbeheerder','hoofdbeheerder']){
  const person=user(role,{urenRole:'worker',sectionAccess:{leads:false,sources:false,people:false,settings:false,calculator:false,customers:false,'dv-products':false,uren:false,onderhoud:false},menuAccess:Object.fromEntries(routes.map(route=>[route,true]))});
  for(const route of routes)assert.equal(hasRouteAccess(person,route),route==='notifications'?role!=='verkoper':!['bug-reports','dv-offer-texts'].includes(route)||role==='hoofdbeheerder',role+' '+route);
  for(const area of ['leads','sources','people','settings','calculator'])assert.equal(hasSectionAccess(person,area),true,role+' '+area);
  assert.equal(person.role,role);assert.equal(person.companyId,'c-noord');
 }
 assert.equal(hasRouteAccess(user('hoofdbeheerder',{menuAccess:{unknown:true}}),'unknown'),false);
 assert.equal(hasRouteAccess(null,'leads'),false);
});

test('DV templates are administered by a chief with access to settings and all companies',()=>{
 assert.equal(hasRouteAccess(user('hoofdbeheerder'),'dv-offer-texts'),true);
 assert.equal(hasRouteAccess(user('hoofdbeheerder',{visibleCompanyIds:['c-noord']}),'dv-offer-texts'),true);
 assert.equal(hasRouteAccess(user('hoofdbeheerder',{menuAccess:{settings:false,'dv-offer-texts':true}}),'dv-offer-texts'),false);
});

test('individual route revocation is independent of sibling routes and legacy category overrides',()=>{
 const person=user('verkoper',{menuAccess:{leads:false,calls:false,reports:true,calculator:true}});
 assert.equal(hasRouteAccess(person,'leads'),false);assert.equal(hasRouteAccess(person,'calls'),false);
 assert.equal(hasRouteAccess(person,'reports'),true);assert.equal(hasRouteAccess(person,'kanban'),true);assert.equal(hasRouteAccess(person,'calculator'),true);
 const onlyReport=user('verkoper',{sectionAccess:{leads:false},menuAccess:{reports:true}});
 assert.equal(hasSectionAccess(onlyReport,'leads'),true);assert.equal(hasRouteAccess(onlyReport,'leads'),false);
 assert.equal(hasRouteAccess(onlyReport,'reports'),true);
});

test('a chief with a disabled default route cannot administer the menu or regain access through account editing',()=>{
 assert.equal(isNavigationAdmin(user('hoofdbeheerder')),true);
 for(const route of routes){const person=user('hoofdbeheerder',{urenRole:'admin',menuAccess:{[route]:false}});assert.equal(hasAccessRestrictions(person),true,route);assert.equal(isNavigationAdmin(person),false,route);}
 assert.equal(isNavigationAdmin(user('verkoper',{menuAccess:Object.fromEntries(routes.map(route=>[route,true]))})),false);
 assert.equal(isNavigationAdmin(user('bedrijfsbeheerder')),false);
});

test('the original administrator keeps access even when old or injected preference values deny every route',()=>{
 const owner=user('hoofdbeheerder',{id:'u-admin',sectionAccess:{leads:false,sources:false,people:false,settings:false,calculator:false,customers:false,'dv-products':false,uren:false,onderhoud:false},menuAccess:Object.fromEntries(routes.map(route=>[route,false]))});
 assert.equal(isAccessOwner(owner),true);assert.equal(isNavigationAdmin(owner),true);assert.equal(hasAccessRestrictions(owner),false);
 for(const route of routes)assert.equal(hasRouteAccess(owner,route),true,route);
});

test('saved standalone links move into Beheer once and keep their original permissions',()=>{
 const moved=['customers','dv-products','archive'];
 const groups=orderedNavigation({navigationOrder:{sections:[...moved,'management'],items:{management:['users']}}});
 const management=groups.find(group=>group.key==='management');
 for(const route of moved){
  assert.equal(groups.some(group=>group.key===route),false);
  assert.equal(management.items.filter(([id])=>id===route).length,1);
 }
 const seller=user('verkoper',{sectionAccess:{settings:false,customers:true,'dv-products':true,offers:false}});
 assert.equal(hasRouteAccess(seller,'customers'),true);
 assert.equal(hasRouteAccess(seller,'dv-products'),true);
 assert.equal(hasRouteAccess(seller,'archive'),false);
});

