export async function mountPreparation(root, viewer, start) {
  const key='calculation-preparation:'+viewer;
  let draft={};
  try { draft=JSON.parse(sessionStorage.getItem(key))||{}; } catch {}
  root.innerHTML=`<div class="panel-head"><h1>Nieuw</h1></div>
    <form class="panel-body form-grid">
      <label class="field">Soort<select name="kind" required><option value="">Kies ST of DV</option><option>ST</option><option>DV</option></select></label>
      <label class="field">Projectnaam<input name="name" required minlength="2" maxlength="254"></label>
      <label class="field">Aanvrager<select name="customerId" required><option value="">Kies een bedrijf</option></select></label>
      <label class="field">Datum binnenkomst<input type="date" name="received" required></label>
      <label class="field">Indieningsdatum<input type="date" name="deadline" required></label>
      <p role="status">Klanten laden…</p>
      <button type="button" class="button secondary" hidden>Opnieuw laden</button>
      <button class="button primary" type="submit" disabled>Calculatie starten</button>
    </form>`;
  const form=root.querySelector('form'), fields=form.elements;
  const status=form.querySelector('[role=status]'), retry=form.querySelector('[type=button]');
  for(const name of ['kind','name','received','deadline'])fields.namedItem(name).value=draft[name]||'';
  const values=()=>Object.fromEntries(new FormData(form));
  const validate=()=>{
    fields.deadline.min=fields.received.value;
    fields.namedItem('name').setCustomValidity(fields.namedItem('name').value.trim().length<2?'Vul minstens twee tekens in.':'');
  };
  validate();
  form.oninput=()=>{
    validate();
    try { sessionStorage.setItem(key,JSON.stringify({...values(),customerId:fields.customerId.value||draft.customerId||''})); } catch {}
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(!form.reportValidity()||!fields.customerId.value)return;
    const data=values();
    data.name=data.name.trim();
    start(data);
    try { sessionStorage.removeItem(key); } catch {}
  };
  async function load(){
    retry.hidden=true;
    try {
      const response=await fetch('/api/calculation-applicants',{cache:'no-store'});
      if(!response.ok)throw Error('Het klantenbestand kon niet worden geladen.');
      const customers=await response.json();
      for(const c of customers.sort((a,b)=>a.name.localeCompare(b.name,'nl')))fields.customerId.add(new Option(c.city?c.name+' · '+c.city:c.name,c.id));
      fields.customerId.value=draft.customerId||'';
      status.textContent=customers.length?'':'Er staan nog geen bedrijven in het klantenbestand.';
      form.querySelector('[type=submit]').disabled=!customers.length;
    } catch(error){status.textContent=error.message;retry.hidden=false;}
  }
  retry.onclick=load;
  await load();
}
