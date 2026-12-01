// The query string is the shareable record. A tab-local history key also lets
// native Back revisit an earlier step without rolling back later selections.
const store = 'journey-wizard:';
function local(key, value) {
  try {
    if (value === undefined) return sessionStorage.getItem(store+key);
    if (value === null) sessionStorage.removeItem(store+key);
    else sessionStorage.setItem(store+key,value);
  } catch { /* URL navigation still works when storage is disabled. */ }
}
export function navigation() {
  const transfer = local('next');
  local('next',null);
  const [nextKey, target] = transfer ? JSON.parse(transfer) : [];
  const record = history.state?.journeyDraft;
  const key = record || (target === location.href && nextKey) || crypto.randomUUID();
  function restore() {
    const query = local(key);
    if (query == null || location.search === query) return false;
    history.replaceState({journeyDraft:key},'',location.pathname+query+location.hash);
    return true;
  }
  if (record && performance.getEntriesByType('navigation')[0]?.type === 'back_forward') restore();
  window.addEventListener('pageshow',e=>{if(e.persisted && restore()) location.reload();});
  const files = new Map([...document.querySelectorAll('.step-nav a[data-go]')].map(a=>[a.dataset.go,a.getAttribute('href')]));
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[data-go][href]');
    if (a && e.button===0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) local('next',JSON.stringify([key,a.href]));
  });
  return {
    save(url,state) {
      if (url.href!==location.href || history.state?.journeyDraft!==key) history.replaceState({journeyDraft:key},'',url);
      local(key,url.search);
      for(const a of document.querySelectorAll('a[data-go]')){
        const step=a.dataset.go;
        if ((step!=='hero' && !state.unit) || ((step==='events' || step==='skills') && !state.deck.every(Boolean))) {
          a.removeAttribute('href'); a.setAttribute('aria-disabled','true'); continue;
        }
        a.removeAttribute('aria-disabled');
        a.setAttribute('href',files.get(step)+url.search+(a.dataset.anchor ? '#'+a.dataset.anchor : ''));
      }
    },
    redirect(step) {
      const dest=new URL(files.get(step)+location.search,location.href);
      local('next',JSON.stringify([key,dest.href])); location.replace(dest.href);
    }
  };
}
