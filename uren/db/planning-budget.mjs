import {effectiveShifts,publishedShifts} from './planning.mjs';

function totals(sqlite,project=null){
  const rows=sqlite.prepare(`SELECT project_id,kind,
    sum(CASE WHEN starts IS NULL OR ends IS NULL THEN 1 ELSE 0 END) AS days,
    sum(CASE WHEN starts IS NULL OR ends IS NULL THEN 0 ELSE
      (substr(ends,1,2)-substr(starts,1,2))*60+substr(ends,4,2)-substr(starts,4,2) END) AS timed
    FROM (SELECT project_id,starts,ends,'effective' AS kind FROM (${effectiveShifts}) WHERE removed=0
      UNION ALL SELECT project_id,starts,ends,'published' AS kind FROM (${publishedShifts}))
    WHERE (? IS NULL OR project_id=?) GROUP BY project_id,kind`).all(project,project);
  return new Map(rows.map(row=>[row.kind+':'+row.project_id,row]));
}

export function plannedMinutes(sqlite,project,kind,dayMinutes){
  return minutes(totals(sqlite,project).get(kind+':'+project),dayMinutes);
}
function minutes(row,dayMinutes){return row?row.timed+row.days*dayMinutes:0;}
const hours=n=>(n/60).toLocaleString('nl-NL',{maximumFractionDigits:2});

// Called inside the SQLite write transaction. A rejection rolls back the whole batch.
export function guardPlanningWrite(sqlite,lookup,write){
  const before=totals(sqlite);
  const result=write();
  for(const [key,row] of totals(sqlite)){
    const old=before.get(key);
    if(old&&old.days===row.days&&old.timed===row.timed)continue;
    const rule=lookup(row.project_id);
    const dayMinutes=Math.round((rule?.hoursPerDay??8)*60);
    const next=minutes(row,dayMinutes),previous=minutes(old,dayMinutes);
    if(next<=previous)continue;
    if(!(rule?.budget>0))throw Object.assign(new Error('Vul eerst de begrote uren voor deze klus in.'),{status:409});
    const other=rule.otherMinutes(row.kind,dayMinutes);
    if(rule.closed)throw Object.assign(new Error(rule.name+' is financieel afgesloten. Je kunt geen extra uren inplannen.'),{status:409});
    const maximum=Math.floor(rule.budget*rule.percent/100);
    if(next+other>maximum){
      const message=rule.name+': maximaal '+hours(maximum)+' uur ('+rule.percent+'% van '+hours(rule.budget)+' begrote uren). Met deze wijziging zou '+hours(next+other)+' uur zijn ingepland.';
      throw Object.assign(new Error(message),{status:409});
    }
    // Eén goedgekeurd totaal geldt samen voor de centrale en de bedrijfsplanning.
    // Reeds gewerkte uren worden buiten deze planningscontrole geregistreerd.
    const approved=Math.max(rule.budget,rule.approvedMinutes||0);
    if(rule.controlled&&next+other>approved){
      throw Object.assign(new Error(rule.name+' komt op '+hours(next+other)+' geplande uren. Er zijn '+hours(approved)+' uur toegestaan. Vraag eerst toestemming voor extra uren bij Projecten → Prognose.'),{status:409});
    }
  }
  return result;
}
