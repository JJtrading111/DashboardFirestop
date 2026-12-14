const maxTexts=40;
const maxLength=2000;

export async function mountDvOfferTexts(root,{api,companyId}){
  root.innerHTML=`
    <div class="page-heading"><div><h1>Offerteteksten DV</h1><p>Beheer de standaardteksten voor DV Zelf invullen per bedrijf.</p></div></div>
    <section class="panel">
      <label class="field">Calculator-bedrijf<select data-company disabled><option value="">Kies een bedrijf</option></select></label>
      <form hidden>
        <div data-texts></div>
        <div class="actions">
          <button type="button" class="button secondary" data-add>Tekst toevoegen</button>
          <button type="button" class="button secondary" data-reload>Opnieuw laden</button>
          <button type="submit" class="button primary" disabled>Opslaan</button>
        </div>
      </form>
      <p class="muted" role="status">Bedrijven laden…</p>
    </section>`;
  const picker=root.querySelector('[data-company]');
  const form=root.querySelector('form');
  const rows=root.querySelector('[data-texts]');
  const add=root.querySelector('[data-add]');
  const reload=root.querySelector('[data-reload]');
  const save=form.querySelector('button[type="submit"]');
  const status=root.querySelector('[role="status"]');
  const request=(action,data={})=>api('/api/steel/action',{
    method:'POST',body:{action,company:companyId,...data}
  });
  let busy=false,original=null,selected='',texts=[];
  const dirty=()=>!!original&&JSON.stringify(texts)!==JSON.stringify(original.texts);

  function sync(){
    picker.disabled=busy||picker.options.length<2;
    form.hidden=!original;
    save.disabled=busy||!dirty();
    add.disabled=busy||texts.length>=maxTexts;
    reload.disabled=busy;
    for(const input of rows.querySelectorAll('textarea,button'))input.disabled=busy;
  }

  function renderRows(){
    rows.replaceChildren();
    if(!texts.length){
      const empty=document.createElement('p');
      empty.className='muted';
      empty.textContent='Dit bedrijf heeft nog geen standaardteksten.';
      rows.append(empty);
    }
    texts.forEach((value,index)=>{
      const row=document.createElement('div');
      const label=document.createElement('label');
      const field=document.createElement('textarea');
      const remove=document.createElement('button');
      label.className='field';
      label.textContent=`Standaardtekst ${index+1}`;
      field.value=value;
      field.rows=3;
      field.maxLength=maxLength;
      field.required=true;
      field.oninput=()=>{texts[index]=field.value;sync();};
      label.append(field);
      remove.type='button';
      remove.className='button secondary small';
      remove.textContent='Verwijderen';
      remove.setAttribute('aria-label',`Standaardtekst ${index+1} verwijderen`);
      remove.onclick=()=>{texts.splice(index,1);renderRows();};
      row.append(label,remove);
      rows.append(row);
    });
    sync();
  }

  async function load(){
    selected=picker.value;
    original=null;
    texts=[];
    status.textContent=selected?'Standaardteksten laden…':'Kies een bedrijf om de teksten te beheren.';
    busy=!!selected;
    renderRows();
    if(!selected)return;
    try{
      original=await request('dvOfferTexts',{profileId:Number(selected)});
      texts=[...original.texts];
      status.textContent='';
    }catch(error){status.textContent=error.message;}
    finally{busy=false;renderRows();}
  }

  const discard=()=>!dirty()||window.confirm('Wil je de wijzigingen voor dit bedrijf verwerpen?');
  picker.onchange=()=>{if(discard())void load();else picker.value=selected;};
  reload.onclick=()=>{if(discard())void load();};
  add.onclick=()=>{
    texts.push('');
    renderRows();
    rows.querySelector('div:last-child textarea')?.focus();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!dirty()||busy)return;
    if(texts.some(value=>!value.trim())){status.textContent='Vul elke tekst in of verwijder de lege regel.';return;}
    busy=true;
    status.textContent='Opslaan…';
    sync();
    try{
      original=await request('dvOfferTexts',{profileId:Number(selected),texts,version:original.version});
      texts=[...original.texts];
      status.textContent='Standaardteksten opgeslagen.';
    }catch(error){status.textContent=error.message;}
    finally{busy=false;renderRows();}
  };
  try{
    const companies=await request('catalog');
    for(const company of companies)picker.add(new Option(company.name,String(company.id)));
    if(companies.length===1){picker.value=String(companies[0].id);await load();}
    else status.textContent=companies.length?'Kies een bedrijf om de teksten te beheren.':'Er zijn nog geen Calculator-bedrijven.';
  }catch(error){status.textContent=error.message;}
  finally{sync();}
}
