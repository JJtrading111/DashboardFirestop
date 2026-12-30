export function projectMetrics(db,job,{summary=false}={}){
  const shifts=db.prepare("SELECT d.id,d.day,d.starts,d.ends,u.name AS worker FROM planning_diensten d LEFT JOIN gebruikers u ON u.id=d.user_id WHERE d.project_id=? ORDER BY d.day").all(job);
  const records=db.prepare(`SELECT r.id,r.work_day,u.name AS worker,
    coalesce((SELECT c.minutes FROM correcties c WHERE c.registration_id=r.id AND c.status='approved' ORDER BY c.decided DESC,c.id DESC LIMIT 1),r.work_minutes) AS minutes,
    (SELECT rate.cents FROM uurtarieven rate WHERE rate.user_id=r.user_id AND rate.agency_id=r.agency_id AND rate.from_day<=r.work_day
      AND rate.from_day>=coalesce((SELECT max(h.from_day) FROM bemiddelaar_historie h WHERE h.user_id=r.user_id AND h.agency_id=r.agency_id AND h.from_day<=r.work_day),'0001-01-01')
      ORDER BY rate.from_day DESC LIMIT 1) AS rate
    FROM registraties r LEFT JOIN gebruikers u ON u.id=r.user_id WHERE r.project_id=? AND r.stop_server IS NOT NULL AND r.demo=0`).all(job);
  const {openRegistrations,pendingCorrections}=db.prepare(`SELECT
    count(*) FILTER(WHERE r.stop_server IS NULL OR (r.auto_closed=1 AND r.auto_confirmed IS NULL)) AS openRegistrations,
    count(*) FILTER(WHERE EXISTS(SELECT 1 FROM correcties c WHERE c.registration_id=r.id AND c.status='open')) AS pendingCorrections
    FROM registraties r WHERE r.project_id=? AND r.demo=0`).get(job);
  const logs=summary?[]:db.prepare(`SELECT a.id,a.at,a.action AS event,coalesce(u.name,a.actor,'Systeem') AS actor
    FROM auditlog a LEFT JOIN gebruikers u ON u.id=a.actor WHERE
    a.target=? OR EXISTS(SELECT 1 FROM registraties r WHERE r.id=a.target AND r.project_id=?)
    OR EXISTS(SELECT 1 FROM planning_diensten d WHERE d.id=a.target AND d.project_id=?)
    OR EXISTS(SELECT 1 FROM json_tree(CASE WHEN json_valid(a.old) THEN a.old ELSE 'null' END) j WHERE j.value=?)
    OR EXISTS(SELECT 1 FROM json_tree(CASE WHEN json_valid(a.value) THEN a.value ELSE 'null' END) j WHERE j.value=?)
    OR (a.action='Planningweek gepubliceerd' AND NOT EXISTS(SELECT 1 FROM auditlog own WHERE own.target=? AND own.at=a.at AND own.action=a.action) AND EXISTS(SELECT 1 FROM planning_diensten d WHERE d.project_id=? AND d.published_at=a.at))
    ORDER BY a.at DESC,a.id DESC`).all(job,job,job,job,job,job,job);
  const appointments=db.prepare(`SELECT s.*,u.name AS worker FROM (
    SELECT id,user_id,day,starts,ends,removed,'draft' AS status FROM planning_concepten WHERE project_id=?
    UNION ALL SELECT d.id,d.user_id,d.day,d.starts,d.ends,0 AS removed,'published' AS status FROM planning_diensten d
    WHERE d.project_id=? AND NOT EXISTS(SELECT 1 FROM planning_concepten c WHERE c.id=d.id)
  ) s LEFT JOIN gebruikers u ON u.id=s.user_id ORDER BY s.day,s.starts,u.name,s.id`).all(job,job);
  return {shifts,records,logs,appointments,openRegistrations,pendingCorrections};
}
