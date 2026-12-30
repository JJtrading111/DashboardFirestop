// Server en browser lezen dezelfde, per bedrijf berekende rechten.
export function can(user,key,cid){
 const map=user?.rbac?.byCompany;
 if(!map)return false;
 return cid===undefined?Object.values(map).some(entry=>entry.permissions.includes(key)):
   !!map[cid]?.permissions?.includes(key);
}
export const scopeFor=(user,area,cid)=>user?.rbac?.byCompany?.[cid]?.scopes?.[area]??'none';
export const levels={none:'Geen toegang',own:'Alleen eigen',company:'Eigen bedrijf',selected:'Geselecteerde bedrijven',all:'Alle bedrijven'};
export const areas=Object.entries({leads:'Leads en bellijst',calculator:'Calculator',offers:'Offertes',projects:'Projecten',hours:'Urenregistratie',maintenance:'Onderhoud',admin:'Beheer en gebruikers',finance:'Financiële gegevens'}).map(([id,label])=>({id,label}));
export const routeArea=id=>{
 if(['calculator','nieuw'].includes(id))return 'calculator';
 if(['offers','archive'].includes(id))return 'offers';
 if(['projects','waiting-orders'].includes(id))return 'projects';
 if(['maintenance','maintenance-inspect'].includes(id))return 'maintenance';
 if(id==='uren')return 'hours';
 if(['dashboard','leads','calls','upcoming-calls','kanban','callbacks','feed','reports','seller-overview','all-companies','deleted-leads'].includes(id))return 'leads';
 return 'admin';
};
export function permissionGroups(navigation){
 const section=(id,label,items,area=id)=>({id,label,items:Object.entries(items).map(([key,label])=>({key:id+'.'+key,label,area}))});
 return [{id:'menu',label:'Menu',items:navigation.flatMap(group=>group.items.map(([id,title])=>{const label=title+(['bug-reports','dv-offer-texts'].includes(id)?' (alleen hoofdbeheer)':'');return {key:'menu.'+id,label:group.key==='management'?'Beheer · '+label:group.key==='onderhoud'?'Onderhoud · '+label:label,area:routeArea(id)}}))},
 section('dashboard','Controlekamer',{health:'Bedrijfsstatus',actions:'Nu doen',kpis:'Kerncijfers',hours:'Activiteit per uur',timeline:'Tijdlijn',calls:'Belactiviteit',team:'Team',companies:'Per bedrijf',signals:'Gesprekssignalen',pipeline:'Pijplijn',steel:'Offertes per bedrijf','offer-notes':'Offertenotities'},'leads'),
 section('leads','Leads en bellijst',{create:'Leads toevoegen',edit:'Leads en contactgegevens bewerken',delete:'Leads voor alle bedrijven verwijderen',assign:'Leads toewijzen',note:'Notities toevoegen en gesprekken registreren',callback:'Terugbelafspraken maken en wijzigen',export:'Rapportages exporteren'}),
 section('calculator','Calculator',{create:'Calculaties aanmaken',editOwn:'Eigen calculaties bewerken',editOthers:'Calculaties van collega’s bewerken',delete:'Calculaties verwijderen',duplicate:'Dupliceren',transfer:'Overdragen',projectPrices:'Projectprijzen aanpassen',standardPrices:'Standaard materiaalprijzen aanpassen',laborPrices:'Arbeidsprijzen aanpassen',editMargins:'Marges aanpassen'}),
 section('offers','Offertes',{request:'Calculatie aanvragen',create:'Offertes aanmaken',edit:'Offertes bewerken',download:'Offertes downloaden',send:'Offertes verzenden',delete:'Offertes verwijderen (nog niet beschikbaar)',archive:'Offertes archiveren',note:'Notities toevoegen',callback:'Terugbelafspraken instellen',chance:'Kans aanpassen',status:'Gewonnen of verloren zetten',convert:'Omzetten naar project'}),
 section('projects','Projecten',{create:'Projecten aanmaken',edit:'Projecten bewerken',plan:'Projecten plannen',staff:'Medewerkers inplannen',editBudget:'Budgetten en ramingen aanpassen',approveBudget:'Begroting en extra planningsuren goedkeuren',close:'Financieel afsluiten',alerts:'Budgetmeldingen afhandelen',purchase:'Inkooporders aanmaken',complete:'Projecten afronden',delete:'Projecten verwijderen (nog niet beschikbaar)'}),
 section('hours','Urenregistratie',{register:'Eigen uren registreren',editOwn:'Eigen uren aanpassen',viewOthers:'Uren van collega’s bekijken',editOthers:'Uren van collega’s aanpassen',approve:'Uren goedkeuren',plan:'Planning beheren',export:'Uren exporteren',editRates:'Uurtarieven aanpassen',manage:'Ureninstellingen en overeenkomsten beheren'}),
 section('maintenance','Onderhoud',{create:'Onderhoudsprojecten aanmaken',inspect:'Inspecties uitvoeren',review:'Inspecties beoordelen',report:'Rapportages genereren',send:'Rapportages en klantlinks versturen',contracts:'Onderhoudscontracten beheren'}),
 section('finance','Financiële gegevens bekijken',{purchase:'Inkoop- en materiaalprijzen',sale:'Verkoopprijzen',margins:'Marges',hourly:'Uurtarieven',results:'Projectresultaten',budget:'Projectbudgetten'}),
 section('admin','Beheer',{companies:'Bedrijven beheren',invite:'Gebruikers uitnodigen',users:'Gebruikers bewerken en rollen toewijzen',deleteUsers:'Gebruikers verwijderen',roles:'Gebruikersrollen beheren',notifications:'Meldingsregels instellen',readDossiers:'Gebruikersdossiers bekijken',editDossiers:'Gebruikersdossiers aanpassen',customers:'Gedeeld klantenbestand beheren',email:'E-mailinstellingen beheren',offers:'Offerte-instellingen beheren',sources:'Gedeelde bronnen en koppelingen beheren',settings:'Systeeminstellingen beheren'})];
}
