export function projectMetrics(db,job){
  const shifts=db.prepare("SELECT id,day,starts,ends FROM planning_diensten WHERE project_id=? ORDER BY day").all(job);
  const records=db.prepare(`SELECT r.id,r.work_day,
    coalesce((SELECT c.minutes FROM correcties c WHERE c.registration_id=r.id AND c.status='approved' ORDER BY c.decided DESC,c.id DESC LIMIT 1),r.work_minutes) AS minutes,
    (SELECT rate.cents FROM uurtarieven rate WHERE rate.user_id=r.user_id AND rate.agency_id=r.agency_id AND rate.from_day<=r.work_day
      AND rate.from_day>=coalesce((SELECT max(h.from_day) FROM bemiddelaar_historie h WHERE h.user_id=r.user_id AND h.agency_id=r.agency_id AND h.from_day<=r.work_day),'0001-01-01')
      ORDER BY rate.from_day DESC LIMIT 1) AS rate
    FROM registraties r WHERE r.project_id=? AND r.stop_server IS NOT NULL AND r.demo=0`).all(job);
  return {shifts,records};
}
