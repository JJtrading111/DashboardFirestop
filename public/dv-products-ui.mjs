const escape = value => String(value ?? '').replace(/[<>&"']/g, char => ({'<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'}[char]));
const ordered = new Intl.Collator('nl-NL',{numeric:true,sensitivity:'base'});
const euros = new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const price = cents => cents == null ? '–' : euros.format(cents / 100);
const formPrice = cents => cents == null ? '' : (cents / 100).toFixed(2).replace('.',',');

export function mountDvProducts(root, {api,editRate=true,editProducts=true}) {
  let products = [], selected = null, loading = false, busy = false;
  root.innerHTML = `<div class="page-heading customer-heading"><div><h1>Producten DV</h1><p>Artikelbestand voor doorvoeringen.</p></div>
    <button class="button primary" type="button" data-product-new hidden>Nieuw artikel</button></div>
    <section class="panel dv-rate">
      <form data-rate-form hidden>
        <label class="field"><span>Uurtarief excl. btw</span><input name="hourlyRate" inputmode="decimal" maxlength="13" autocomplete="off"></label>
        <button class="button primary" type="submit">Uurtarief opslaan</button>
      </form>
      <p class="dv-rate-note">De Calculator vult dit tarief in bij de regel "Verwachte arbeid" van de werkwijze Doorvoeringen. Per calculatie is het daar nog aan te passen.</p>
      <p class="customer-feedback" role="status" data-rate-status></p>
    </section>
    <section class="panel customer-list">
      <div class="toolbar customer-toolbar"><input type="search" aria-label="Zoek een artikel" placeholder="Zoek op artikelnummer, artikelnaam, maatvoering of eenheid"></div>
      <p class="customer-status" role="status">Artikelen laden.</p>
      <div class="table-wrap customer-table" role="region" aria-label="Producten DV" tabindex="0"></div>
    </section>
    <dialog class="customer-dialog product-dv-dialog" aria-labelledby="product-dialog-title"></dialog>`;
  const search = root.querySelector('input[type=search]'), table = root.querySelector('.customer-table');
  const dialog = root.querySelector('dialog'), status = root.querySelector('.customer-list [role=status]'), newButton = root.querySelector('[data-product-new]');
  const rateForm = root.querySelector('[data-rate-form]'), rateStatus = root.querySelector('[data-rate-status]');
  function drawTable() {
    const query = search.value.trim().toLocaleLowerCase('nl-NL');
    const list = products.filter(product => !query || [product.articleNumber,product.name,product.dimensions ?? '',product.unit].some(
      value=>value.toLocaleLowerCase('nl-NL').includes(query),
    )).sort((a,b)=>ordered.compare(a.articleNumber,b.articleNumber));
    status.textContent = list.length ? `${list.length} ${list.length===1?'artikel':'artikelen'}` :
      (query?'Geen artikelen gevonden.':'Er zijn nog geen artikelen toegevoegd.');
    table.innerHTML = list.length ? `<table><thead><tr>
      <th scope="col">Artikelnummer</th><th scope="col">Artikelnaam</th><th scope="col">Maatvoering</th><th scope="col">Eenheid</th>
      <th scope="col" class="product-price">Inkoopprijs excl. btw</th><th scope="col" class="product-price">Verkoopprijs excl. btw</th>
      </tr></thead><tbody>${list.map(product=>`<tr><td><button class="text-link" type="button" data-product-open="${escape(product.id)}">${escape(product.articleNumber)}</button></td>
        <td>${escape(product.name)}</td><td>${escape(product.dimensions)}</td><td>${escape(product.unit)}</td><td class="product-price">${price(product.purchaseCents)}</td><td class="product-price">${product.priceType && product.priceType !== 'Vaste prijs' ? escape(product.priceType) : price(product.saleCents)}</td></tr>`).join('')}</tbody></table>`:'';
  }
  async function refresh() {
    if (loading || busy || dialog.open || !root.isConnected) return;
    loading = true;
    try {
      const answer = await api('/api/dv-products');
      ({products} = answer);
      if (!root.isConnected || dialog.open) return;
      // Niet overschrijven terwijl iemand het tarief aan het typen is.
      if (document.activeElement !== rateForm.elements.hourlyRate) {
        rateForm.elements.hourlyRate.value = formPrice(answer.settings?.hourlyRateCents ?? null);
      }
      rateForm.hidden = false;
      newButton.hidden = !editProducts;
      rateForm.elements.hourlyRate.readOnly = !editRate;
      rateForm.querySelector('button').hidden = !editRate;
      drawTable();
    } catch (error) {
      if (root.isConnected) {
        status.textContent = error.message;
        if (error.status===403) { products=[]; table.replaceChildren(); newButton.hidden=true; rateForm.hidden=true; }
      }
    } finally { loading = false; }
  }
  function ruleFields(rule={}) {
    const choice=(key,label,options)=>`<label class="field"><span>${label}</span><select data-rule="${key}">${options.map(o=>`<option${o===rule[key]?' selected':''}>${o}</option>`).join('')}</select></label>`;
    const number=(key,label,min=0,required=true)=>`<label class="field"><span>${label}</span><input type="number" min="${min}" max="${key==='minutes'?600:10000}" data-rule="${key}" ${required?'required':''} value="${escape(rule[key])}"></label>`;
    return `<fieldset data-ifc-rule class="form-grid customer-field-grid">
      ${choice('kind','Installatie',['Leiding','Kanaal','Brandklep','Geluiddemper','Kabelgoot','Kabel'])}
      ${choice('host','Scheiding',['Wand','Vloer'])}${choice('shape','Sparing',['Rond','Rechthoekig'])}
      <label class="field"><span>Materiaal</span><input maxlength="100" placeholder="Alle" data-rule="material" value="${escape(rule.material)}"></label>
      ${number('min','Sparing vanaf (mm)')}${number('max','T/m (mm)',1)}
      ${number('pipe','Buis Ø (mm)',1,false)}${number('iso','Isolatie (mm)',0,false)}
      ${number('minutes','Brandwerendheid (min)',1)}${number('work','Arbeid per stuk (min)')}
      <button class="button secondary" type="button" data-remove-rule>Regel verwijderen</button></fieldset>`;
  }
  function open(product) {
    selected = product;
    dialog.innerHTML = `<div class="customer-dialog-head"><h2 id="product-dialog-title">${product?(editProducts?'Bewerk artikel':'Artikel bekijken'):'Nieuw artikel'}</h2>
      <button class="button secondary" type="button" data-product-close aria-label="Sluiten">×</button></div>
      <form><div class="form-grid customer-field-grid">
        <label class="field"><span>Artikelnummer</span><input name="articleNumber" placeholder="Automatisch" maxlength="80" value="${escape(product?.articleNumber)}"></label>
        <label class="field"><span>Artikelnaam *</span><input name="name" required maxlength="180" value="${escape(product?.name)}"></label>
        <label class="field"><span>Maatvoering</span><input name="dimensions" maxlength="180" placeholder="Bijv. Ø125 mm of tube 310 ml" value="${escape(product?.dimensions)}"></label>
        <label class="field"><span>Eenheid *</span><input name="unit" list="dv-product-units" required maxlength="30" value="${escape(product?.unit ?? 'stuk')}"></label>
        <datalist id="dv-product-units"><option value="stuk"><option value="meter"><option value="m²"><option value="kg"><option value="set"><option value="verpakking"></datalist>
        <label class="field"><span>Inkoopprijs excl. btw <small>optioneel</small></span><input name="purchasePrice" inputmode="decimal" maxlength="13" value="${formPrice(product?.purchaseCents)}"></label>
        <label class="field"><span>Prijsafspraak</span><select name="priceType">${['Vaste prijs','Op aanvraag','In overleg'].map(type => `<option${type === product?.priceType ? ' selected' : ''}>${type}</option>`).join('')}</select></label>
        <label class="field"><span>Verkoopprijs excl. btw <small>optioneel</small></span><input name="salePrice" inputmode="decimal" maxlength="13" value="${formPrice(product?.saleCents)}"></label>
      </div>
      <details><summary>IFC-voorstellen voor doorvoeringen</summary>
        <p>Gebruik de diameter of langste zijde. Laat materiaal, buis of isolatie leeg voor alle waarden. Een voorstel rekent één eenheid per sparing.</p>
        <div data-rules>${(product?.ifcRules??[]).map(ruleFields).join('')}</div>
        <button type="button" class="button secondary" data-add-rule>IFC-regel toevoegen</button>
      </details>
      <div class="customer-actions">${product?'<button class="button secondary customer-remove" type="button" data-product-delete>Artikel verwijderen</button>':''}
        <button class="button primary" type="submit">Artikel opslaan</button></div>
      <p class="customer-feedback has-error" role="status"></p></form>`;
    const {priceType,salePrice} = dialog.querySelector('form').elements;
    function updatePriceField() {
      salePrice.disabled = priceType.value !== 'Vaste prijs';
      salePrice.closest('label').hidden = salePrice.disabled;
    }
    priceType.addEventListener('change',updatePriceField);
    updatePriceField();
    dialog.querySelector('form').addEventListener('invalid',e=>{if(e.target.dataset.rule)dialog.querySelector('details').open=true;},true);
    if(!editProducts){
      for(const field of dialog.querySelectorAll('input,select,textarea'))field.disabled=true;
      for(const action of dialog.querySelectorAll('.customer-actions,[data-add-rule],[data-remove-rule]'))action.remove();
    }
    dialog.showModal();
  }
  async function mutate(control, body) {
    const deleted = !body;
    busy = true;
    control.disabled = true;
    try {
      const result = await api('/api/dv-products' + (deleted?'/'+encodeURIComponent(selected.id):''),{
        method:deleted?'DELETE':'POST',body:body??{version:selected.version},
      });
      if (!root.isConnected) return;
      products = products.filter(product=>product.id!==result.id);
      if (!deleted) products.push(result);
      dialog.close();
      drawTable();
      status.textContent = deleted?'Artikel verwijderd.':'Artikel opgeslagen.';
      (table.querySelector(`[data-product-open="${result.id}"]`)??newButton).focus();
    } catch (error) {
      if (root.isConnected) dialog.querySelector('[role=status]').textContent=error.message;
    } finally { busy = false; control.disabled = false; }
  }
  search.addEventListener('input',drawTable);
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  root.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control||busy||(!editProducts&&!control.dataset.productOpen&&!control.hasAttribute('data-product-close')))return;
    if(control.hasAttribute('data-add-rule'))dialog.querySelector('[data-rules]').insertAdjacentHTML('beforeend',ruleFields());
    if(control.hasAttribute('data-remove-rule'))control.closest('fieldset').remove();
    if(control.hasAttribute('data-product-new'))open(null);
    if(control.dataset.productOpen)open(products.find(product=>product.id===control.dataset.productOpen));
    if(control.hasAttribute('data-product-close'))dialog.close();
    if(control.hasAttribute('data-product-delete')&&selected&&confirm(`${selected.articleNumber} uit Producten DV verwijderen?`))void mutate(control,null);
  });
  async function saveRate(control, hourlyRate) {
    busy = true;
    control.disabled = true;
    try {
      const saved = await api('/api/dv-products/uurtarief',{method:'POST',body:{hourlyRate}});
      if (!root.isConnected) return;
      rateForm.elements.hourlyRate.value = formPrice(saved.hourlyRateCents);
      rateStatus.textContent = 'Uurtarief opgeslagen.';
      rateStatus.classList.remove('has-error');
    } catch (error) {
      if (!root.isConnected) return;
      rateStatus.textContent = error.message;
      rateStatus.classList.add('has-error');
    } finally { busy = false; control.disabled = false; }
  }
  root.addEventListener('submit',event=>{
    event.preventDefault();
    if(busy||(event.target===rateForm?!editRate:!editProducts))return;
    const form=event.target,values=Object.fromEntries(new FormData(form));
    if(form===rateForm){void saveRate(form.querySelector('[type=submit]'),values.hourlyRate);return;}
    values.ifcRules=Array.from(form.querySelectorAll('[data-ifc-rule]'),row=>Object.fromEntries(Array.from(row.querySelectorAll('[data-rule]'),el=>[el.dataset.rule,el.value])));
    void mutate(form.querySelector('[type=submit]'),{...values,id:selected?.id,version:selected?.version});
  });
  void refresh();
  return {refresh};
}
