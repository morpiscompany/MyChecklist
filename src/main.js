function uid(){return crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)}
const KEY='my-checklist-v1';let state=JSON.parse(localStorage.getItem(KEY)||'null')||{lists:[{id:uid(),name:'Minha primeira lista',recurrence:'Permanente',items:[{id:uid(),title:'Toque em ⋯ para editar',done:false,children:[]}]}]};let filter='all',query='';
const DISCLOSURE_KEY = 'my-checklist-disclosure-v1';
function loadDisclosure() {
  try {
    return JSON.parse(localStorage.getItem(DISCLOSURE_KEY)) ?? {};
  } catch {
    return {};
  }
}
const savedDisclosure = loadDisclosure();
const savedCollapsedItems = new Set(Array.isArray(savedDisclosure.items) ? savedDisclosure.items : []);
const collapsed = new Set(savedCollapsedItems);
function saveDisclosure() {
  localStorage.setItem(DISCLOSURE_KEY, JSON.stringify({
    items: [...savedCollapsedItems],
    lists: [...collapsedLists],
  }));
}
const save=()=>localStorage.setItem(KEY,JSON.stringify(state));
function duplicateItem(item, resetChecks = false) {
  const copy = structuredClone(item);
  const pending = [copy];
  while (pending.length) {
    const node = pending.pop();
    node.id = uid();
    if (resetChecks) {
      node.done = false;
      delete node.doneFromChildren;
      if (node.reminder) delete node.reminder.checkedAt;
    }
    for (const child of node.children) pending.push(child);
  }
  return copy;
}

function duplicateList(list) {
  return {
    ...list,
    id: uid(),
    name: list.name + ' (cópia)',
    items: list.items.map(item => duplicateItem(item, true)),
  };
}

function repairItemIds() {
  const items = [];
  const pending = state.lists.flatMap(list => list.items).reverse();
  while (pending.length) {
    const item = pending.pop();
    items.push(item);
    for (let i = item.children.length - 1; i >= 0; i--) pending.push(item.children[i]);
  }

  const reserved = new Set(items.map(item => item.id));
  const seen = new Set();
  let changed = false;
  for (const item of items) {
    const oldId = item.id;
    if (!seen.has(oldId)) {
      seen.add(oldId);
      continue;
    }
    do {
      item.id = uid();
    } while (reserved.has(item.id));
    reserved.add(item.id);
    if (savedCollapsedItems.has(oldId)) {
      savedCollapsedItems.add(item.id);
      collapsed.add(item.id);
    }
    changed = true;
  }
  if (changed) {
    saveDisclosure();
    save();
  }
}
const find=(id,nodes=state.lists.flatMap(l=>l.items))=>{for(const n of nodes){if(n.id===id)return n;const x=find(id,n.children);if(x)return x}};const parentOf=(id,nodes)=>{for(const n of nodes){if(n.children.some(c=>c.id===id))return n;const p=parentOf(id,n.children);if(p)return p}};const remove=(id,nodes)=>{const i=nodes.findIndex(n=>n.id===id);if(i>=0){nodes.splice(i,1);return true}return nodes.some(n=>remove(id,n.children))};
const commentDialog = document.querySelector('#commentDialog');
const commentForm = commentDialog.querySelector('form');
const commentField = commentForm.elements.comment;
let commentItem;

function fitCommentDialog() {
  const viewport = window.visualViewport;
  if (!viewport || !commentDialog.open) return;
  const keyboardOpen = window.innerHeight - viewport.height > 120;
  commentDialog.classList.toggle('keyboard-inset', keyboardOpen);
  if (!keyboardOpen) return;
  const height = Math.max(1, viewport.height - 88);
  commentDialog.style.setProperty('--comment-top', viewport.offsetTop + 8 + height / 2 + 'px');
  commentDialog.style.setProperty('--comment-height', height + 'px');
}

window.visualViewport?.addEventListener('resize', fitCommentDialog);
window.visualViewport?.addEventListener('scroll', fitCommentDialog);

function openComment(item) {
  commentItem = item;
  commentField.value = item.comment ?? '';
  commentDialog.showModal();
  fitCommentDialog();
}

commentForm.querySelector('[data-cancel-comment]').onclick = () => commentDialog.close();
commentForm.onsubmit = event => {
  event.preventDefault();
  const comment = commentField.value.trim();
  if (comment) commentItem.comment = comment;
  else delete commentItem.comment;
  save();
  commentDialog.close();
};

const reminderDialog = document.querySelector('#reminderDialog');
const reminderForm = reminderDialog.querySelector('form');
const reminderNotice = document.querySelector('#reminderNotice');
let reminderItem;

for (const dialog of [commentDialog, reminderDialog]) {
  let pressedOutside = false;
  function isOutside(event) {
    if (event.target !== dialog) return false;
    const { top, right, bottom, left } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right ||
      event.clientY < top || event.clientY >= bottom;
  }
  dialog.addEventListener('pointerdown', event => {
    pressedOutside = isOutside(event);
  });
  dialog.addEventListener('click', event => {
    if (pressedOutside && isOutside(event)) dialog.close();
    pressedOutside = false;
  });
}

function latestReminderCycle(reminder, now) {
  const first = new Date(reminder.start);
  if (!Number.isFinite(+first) || first > now) return null;
  const step = reminder.repeat === 'weekly' ? 7 : reminder.repeat === 'daily' ? 1 : 0;
  if (!step) return +first;
  const day = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  let cycle = Math.floor((day(now) - day(first)) / (86400000 * step));
  const atCycle = index => {
    const date = new Date(first);
    date.setDate(first.getDate() + index * step);
    return +date;
  };
  if (atCycle(cycle) > +now) cycle--;
  return cycle < 0 ? null : atCycle(cycle);
}

function refreshReminders(now = new Date()) {
  let changed = false;
  const due = [];
  const stack = state.lists.flatMap(list => list.items);
  while (stack.length) {
    const item = stack.pop();
    for (const child of item.children) stack.push(child);
    const reminder = item.reminder;
    if (!reminder) continue;
    const cycle = latestReminderCycle(reminder, now);
    if (cycle === null || cycle <= (reminder.lastCycle ?? -Infinity)) continue;
    reminder.lastCycle = cycle;
    changed = true;
    if (reminder.repeat !== 'once' && reminder.reset && item.done && (reminder.checkedAt ?? 0) < cycle) item.done = false;
    if (!item.done) due.push(item.title);
  }
  if (due.length) {
    reminderNotice.querySelector('span').textContent = 'Lembrete: ' + due.join(', ');
    reminderNotice.hidden = false;
  }
  return changed;
}

function openReminder(item) {
  reminderItem = item;
  reminderForm.elements.start.value = item.reminder?.start ?? '';
  reminderForm.elements.repeat.value = item.reminder?.repeat ?? 'once';
  reminderForm.elements.reset.checked = item.reminder?.reset ?? true;
  reminderForm.querySelector('[data-remove-reminder]').hidden = !item.reminder;
  updateReminderReset();
  reminderDialog.showModal();
}

function updateReminderReset() {
  const once = reminderForm.elements.repeat.value === 'once';
  reminderForm.elements.reset.disabled = once;
  reminderForm.elements.reset.closest('label').hidden = once;
}

reminderForm.elements.repeat.addEventListener('change', updateReminderReset);
reminderForm.querySelector('[data-remove-reminder]').onclick = () => {
  delete reminderItem.reminder;
  reminderDialog.close();
  render();
};
reminderForm.addEventListener('submit', event => {
  event.preventDefault();
  const start = reminderForm.elements.start.value;
  const repeat = reminderForm.elements.repeat.value;
  if (!Number.isFinite(+new Date(start))) return;
  const now = new Date();
  const reminder = { start, repeat, reset: repeat !== 'once' && reminderForm.elements.reset.checked, checkedAt: +now };
  reminder.lastCycle = latestReminderCycle(reminder, now);
  if (repeat === 'once' && reminder.lastCycle !== null) {
    reminderForm.elements.start.setCustomValidity('Escolha uma data e hora futuras.');
    reminderForm.elements.start.reportValidity();
    return;
  }
  reminderItem.reminder = reminder;
  reminderDialog.close();
  render();
});
reminderForm.elements.start.addEventListener('input', () => reminderForm.elements.start.setCustomValidity(''));
reminderNotice.querySelector('button').onclick = () => { reminderNotice.hidden = true; };

function checkReminders() {
  if (!document.hidden && refreshReminders()) render();
}
document.addEventListener('visibilitychange', checkReminders);
window.addEventListener('pageshow', checkReminders);
setInterval(checkReminders, 15000);

function updateParentCompletion(ancestors, now) {
  const completed = [];
  for (const parent of ancestors) {
    if (parent.children.every(child => child.done)) {
      if (!parent.done) {
        parent.done = true;
        parent.doneFromChildren = true;
        if (parent.reminder) parent.reminder.checkedAt = now;
        completed.push(parent);
      }
    } else if (parent.doneFromChildren) {
      parent.done = false;
      delete parent.doneFromChildren;
    }
  }
  return completed;
}

function normalizeSearch(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ');
}

function matchesWord(term, word) {
  if (word.includes(term)) return true;
  if (term.length < 4) return false;

  const limit = term.length < 8 ? 1 : 2;
  const minLength = term.length - limit;
  const maxLength = Math.min(word.length, term.length + limit);
  if (maxLength < minLength) return false;

  let previousPrevious;
  let previous = Array.from({ length: maxLength + 1 }, (_, index) => index);
  for (let i = 1; i <= term.length; i++) {
    const current = [i];
    for (let j = 1; j <= maxLength; j++) {
      const substitution = term[i - 1] === word[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + substitution);
      if (i > 1 && j > 1 && term[i - 1] === word[j - 2] && term[i - 2] === word[j - 1]) {
        current[j] = Math.min(current[j], previousPrevious[j - 2] + 1);
      }
    }
    previousPrevious = previous;
    previous = current;
  }
  return previous.slice(minLength).some(distance => distance <= limit);
}

let searchTerms = [];
const searchTitles = new WeakMap();

function matchesSearch(item) {
  let indexed = searchTitles.get(item);
  if (indexed?.title !== item.title) {
    const normalized = normalizeSearch(item.title);
    indexed = { title: item.title, normalized, words: normalized.match(/[\p{L}\p{N}]+/gu) ?? [] };
    searchTitles.set(item, indexed);
  }
  return indexed.normalized.includes(query) ||
    (searchTerms.length > 0 && searchTerms.every(term => indexed.words.some(word => matchesWord(term, word))));
}

function visible(item) {
  return (filter === 'all' || (filter === 'done' ? item.done : !item.done)) &&
    (!query || matchesSearch(item));
}

function collectSearchResults(items) {
  const results = new Map();
  function visit(item) {
    const match = visible(item);
    let keep = match;
    for (const child of item.children) {
      if (visit(child)) keep = true;
    }
    if (keep) results.set(item, match);
    return keep;
  }
  items.forEach(visit);
  return results;
}

function renderList(list) {const results = query ? collectSearchResults(list.items) : null;
if (results?.size === 0) return;
const total=count(list.items,false,true),done=count(list.items,true,true),box=document.createElement('article');box.className='list';box.innerHTML=`<div class="listhead"><div class="list-heading"><button type="button" class="twisty list-toggle"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button><div><div class="listname">${esc(list.name)}</div><div class="meta">${done} de ${total} concluídos${list.recurrence && list.recurrence !== 'Permanente' ? ' · ' + esc(list.recurrence) : ''}</div><div class="progress"><i style="width:${total?done/total*100:0}%"></i></div></div></div><button class="iconbtn" data-list="${list.id}" aria-label="Adicionar afazer"><svg viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M12 5v14"/></svg></button></div><div class="children-group list-content"><div class="tree"></div></div>`;const tree=box.querySelector('.tree');const group=box.querySelector('.list-content');const toggle=box.querySelector('.list-toggle');
const updateListToggle = opening => {
  toggle.setAttribute('aria-expanded', String(opening));
  toggle.setAttribute('aria-label', (opening ? 'Recolher lista: ' : 'Expandir lista: ') + list.name);
};
list.items.forEach(n => draw(n, tree, 0, list, list.name, results));
const listCollapsed = collapsedLists.has(list.id) && !(query && tree.querySelector('.row'));
updateListToggle(!listCollapsed);
group.classList.toggle('collapsed', listCollapsed);
group.inert = listCollapsed;
const toggleList = () => {
  const opening = group.classList.contains('collapsed');
  if (!query) {
    collapsedLists[opening ? 'delete' : 'add'](list.id);
    saveDisclosure();
  }
  updateListToggle(opening);
  animateDisclosure(group, opening);
};
toggle.onclick = toggleList;
const header = box.querySelector('.listhead');
bindItemLongPress(header, pointer => openListMenu(list, header, pointer), query ? undefined : () => startListDrag(list, box), false, true);
box.addEventListener('click', event => {
  if (event.target.closest('button, .listname, .list-content')) return;
  const onCardBorder = event.target === box;
  const listIsCollapsed = toggle.getAttribute('aria-expanded') === 'false';
  if (!header.contains(event.target) && !(onCardBorder && (listIsCollapsed || event.clientY < header.getBoundingClientRect().bottom))) return;
  toggleList();
});
if (!tree.querySelector('.row')) {
  const message = document.createElement('div');
  message.className = 'empty';
  if (!total) message.append('Esta lista ainda está vazia.', document.createElement('br'), 'Toque em + para adicionar o primeiro item.');
  else if (filter === 'done') message.textContent = 'Nenhum item concluído ainda.';
  else if (filter === 'open') message.textContent = 'Nenhum item pendente.';
  tree.append(message);
}
return box;
}

function showEmptySearch(el) {
if (query && !el.childElementCount) {
  const message = document.createElement('div');
  message.className = 'empty';
  message.textContent = 'Nenhum item encontrado para esta busca.';
  el.append(message);
}
}

function render(persist = true) {
  const remindersChanged = refreshReminders();
  const el = document.querySelector('#lists');
  el.replaceChildren();
  for (const list of state.lists) {
    const box = renderList(list);
    if (box) el.append(box);
  }
  showEmptySearch(el);
  if (persist || remindersChanged) save();
}
const collapsedLists = new Set(Array.isArray(savedDisclosure.lists) ? savedDisclosure.lists : []);
const treeHeightAnimations = new WeakMap();

function toggleTreeNode(n, row, immediate = false, temporary = false) {
  const group = row.parentElement.querySelector(':scope > .children-group');
  if (!group) return;

  const opening = group.classList.contains('collapsed');
  if (!temporary && !query) {
    collapsed[opening ? 'delete' : 'add'](n.id);
    savedCollapsedItems[opening ? 'delete' : 'add'](n.id);
    saveDisclosure();
  }
  row.classList.toggle('expanded', opening);
  animateDisclosure(group, opening, immediate);
}

function animateDisclosure(group, opening, immediate = false) {
  const startHeight = group.getBoundingClientRect().height;
  treeHeightAnimations.get(group)?.cancel();
  treeHeightAnimations.delete(group);
  group.classList.toggle('collapsed', !opening);
  group.inert = !opening;

  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const endHeight = opening ? group.getBoundingClientRect().height : 0;
  const animation = group.animate(
    [{ height: startHeight + 'px' }, { height: endHeight + 'px' }],
    { duration: 350, easing: 'cubic-bezier(.25,1,.5,1)' }
  );
  treeHeightAnimations.set(group, animation);
  animation.onfinish = () => {
    if (treeHeightAnimations.get(group) === animation) {
      treeHeightAnimations.delete(group);
    }
  };
}
function itemProgress(item) {
  const { children } = item;
  if (!children.length) return '';
  return `${count(children, true, true)} de ${count(children, false, true)} concluídos`;
}
function searchPath(path) {
  return query ? `<small class="meta item-progress">${esc(path)}</small>` : '';
}
function updateCheckRow(row, item, completed) {
  const checkbox = row.querySelector('.check');
  checkbox.classList.toggle('done', item.done);
  checkbox.setAttribute('aria-pressed', String(item.done));
  row.querySelector('.label').classList.toggle('done', item.done);
  const progress = row.querySelector('.item-check-progress');
  if (progress) progress.textContent = itemProgress(item);
  row.classList.toggle('just-completed', completed);
}

function draw(n,parent,depth,list,path,results){if(results&&!results.has(n))return;const wrap=document.createElement('div');wrap.className='node-wrap';wrap.dataset.itemId=n.id;if(results ? results.get(n) : visible(n)){const progress=itemProgress(n);const row=document.createElement('div');row.dataset.itemId=n.id;row.className='row'+(n.children.length&&!collapsed.has(n.id)?' expanded':'');row.innerHTML=`<span class="indent" style="--indent:${depth*22}px"></span><button class="twisty" aria-label="Expandir ou recolher">${n.children.length?'<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>':''}</button><button class="check ${n.done?'done':''}" aria-label="Concluir item" aria-pressed="${n.done}"><svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M4 12l5 5 11-11"/></svg></button><span class="item-copy"><span class="label ${n.done?'done':''}"><span>${esc(n.title)}</span></span>${searchPath(path)}${progress ? `<small class="meta item-progress item-check-progress">${progress}</small>` : ''}</span>${itemIndicators(n)}<button class="rowmenu">⋯</button>`;row.querySelector('.twisty').onclick=e=>{e.stopPropagation();toggleTreeNode(n,row)};
if (n.children.length) {
  row.classList.add('row-expandable');
} else {
  row.classList.add('row-checkable');
}
row.addEventListener('click', event => {
  if (event.target.closest('button')) return;
  if (n.children.length) toggleTreeNode(n, row);
  else toggleCheck();
});
const bell = row.querySelector('.reminder-bell');
if (bell) bell.onclick = () => openReminder(n);
const commentButton = row.querySelector('.item-comment');
if (commentButton) commentButton.onclick = () => openComment(n);
const toggleCheck = () => {
  const done = !n.done;
  const now = Date.now();
  const stack = [n];
  const completed = new Set();
  const affected = [];
  while (stack.length) {
    const item = stack.pop();
    affected.push(item);
    if (done && !item.done) completed.add(item);
    item.done = done;
    delete item.doneFromChildren;
    if (item.reminder && done) item.reminder.checkedAt = now;
    for (const child of item.children) stack.push(child);
  }
  const ancestors = [];
  for (let parent = parentOf(n.id, list.items); parent; parent = parentOf(parent.id, list.items)) {
    ancestors.push(parent);
  }
  for (const parent of updateParentCompletion(ancestors, now)) completed.add(parent);

  let box = row.closest('.list');
  if (refreshReminders()) {
    render();
    box = document.querySelector('[data-list="' + CSS.escape(list.id) + '"]')?.closest('.list');
  } else {
    if (filter === 'all') {
      const total = count(list.items, false, true);
      const checked = count(list.items, true, true);
      box.querySelector('.list-heading .meta').textContent = checked + ' de ' + total + ' concluídos' +
        (list.recurrence && list.recurrence !== 'Permanente' ? ' · ' + list.recurrence : '');
      box.querySelector('.progress i').style.width = (total ? checked / total * 100 : 0) + '%';
    } else {
      const container = box.parentElement;
      const replacement = renderList(list);
      if (replacement) box.replaceWith(replacement);
      else box.remove();
      box = replacement;
      showEmptySearch(container);
    }
    save();
  }
  if (!box) return;
  for (const item of [...affected, ...ancestors]) {
    const entry = box.querySelector('[data-item-id="' + CSS.escape(item.id) + '"] > .row');
    if (entry) updateCheckRow(entry, item, item.done && completed.has(item));
  }
}
row.querySelector('.check').onclick = toggleCheck;row.querySelector('.rowmenu').onclick=e=>{e.stopPropagation();menu(n,list,e.currentTarget)};bindItemLongPress(row,()=>{const button=row.querySelector('.rowmenu');menu(n,list,button);const openedMenu=document.querySelector('.context-menu');return ()=>openedMenu?.remove()},pointer=>startItemDrag(n,list,row,pointer),true);wrap.append(row)}if(n.children.length){const group=document.createElement('div');group.className='children-group';n.children.forEach(c=>draw(c,group,depth+1,list,query ? path + ' › ' + n.title : path,results));const closed=collapsed.has(n.id)&&!(query&&group.querySelector('.row'));group.classList.toggle('collapsed',closed);group.inert=closed;wrap.querySelector(':scope > .row')?.classList.toggle('expanded',!closed);wrap.append(group)}parent.append(wrap)}
const deleteDialog = document.querySelector('#deleteItemDialog');
const undoNotice = document.querySelector('#deleteUndo');
let undoTimer;

let undoMotion;

function setUndoNoticeVisible(visible) {
  undoMotion?.cancel();
  if (visible) undoNotice.hidden = false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    undoNotice.hidden = !visible;
    return;
  }
  const offscreen = { transform: 'translate(-50%, 16px)', opacity: 0 };
  const onscreen = { transform: 'translate(-50%, 0)', opacity: 1 };
  undoMotion = undoNotice.animate(visible ? [offscreen, onscreen] : [onscreen, offscreen], {
    duration: visible ? 230 : 180,
    easing: 'ease-out',
    fill: 'both',
  });
  undoMotion.onfinish = () => {
    if (!visible) undoNotice.hidden = true;
    undoMotion.cancel();
    undoMotion = undefined;
  };
}

function offerUndo(message, restore, failure = 'Não foi possível desfazer.') {
  const undo = undoNotice.querySelector('button');
  const status = undoNotice.querySelector('span');
  clearTimeout(undoTimer);
  undo.hidden = false;
  status.textContent = message;
  setUndoNoticeVisible(true);
  undo.onclick = () => {
    if (!restore()) {
      status.textContent = failure;
      undo.hidden = true;
      return;
    }
    clearTimeout(undoTimer);
    setUndoNoticeVisible(false);
    render();
  };
  undoTimer = setTimeout(() => { setUndoNoticeVisible(false); }, 8000);
}

function offerDeleteUndo(list, parent, index, item) {
  offerUndo('Item excluído.', () => {
    if (!state.lists.includes(list) || (parent && find(parent.id, list.items) !== parent)) return false;
    const siblings = parent ? parent.children : list.items;
    siblings.splice(index, 0, item);
    return true;
  }, 'Não foi possível restaurar o item.');
}

function listItems(list) {
  const items = [...list.items];
  for (const item of items) {
    for (const child of item.children) items.push(child);
  }
  return items;
}

function clearListChecks(list) {
  const previous = listItems(list)
    .filter(item => item.done || item.doneFromChildren !== undefined)
    .map(item => ({ item, done: item.done, fromChildren: item.doneFromChildren }));
  if (!previous.some(entry => entry.done)) return;
  for (const { item } of previous) {
    item.done = false;
    delete item.doneFromChildren;
  }
  render();
  offerUndo('Lista desmarcada.', () => {
    if (!state.lists.includes(list)) return false;
    const remaining = new Set(listItems(list));
    for (const { item, done, fromChildren } of previous) {
      if (!remaining.has(item) || item.done) continue;
      item.done = done;
      if (fromChildren !== undefined) item.doneFromChildren = fromChildren;
    }
    return true;
  });
}

async function deleteItem(item, list, anchor) {
  if (item.children.length) {
    const descendants = count(item.children);
    const label = descendants === 1 ? '1 subitem' : descendants + ' subitens';
    deleteDialog.querySelector('p').textContent = 'Excluir este item e seus ' + label + '?';
    deleteDialog.returnValue = '';
    deleteDialog.showModal();
    await new Promise(resolve => deleteDialog.addEventListener('close', resolve, { once: true }));
    if (deleteDialog.returnValue !== 'delete') {
      anchor.focus();
      return;
    }
  }

  const parent = parentOf(item.id, list.items);
  const siblings = parent ? parent.children : list.items;
  const index = siblings.indexOf(item);
  if (index < 0) return;
  const branch = anchor.closest('.node-wrap');
  siblings.splice(index, 1);
  save();

  if (branch.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    branch.inert = true;
    branch.style.overflow = 'hidden';
    const exitAnimation = branch.animate(
      [{ height: branch.getBoundingClientRect().height + 'px', opacity: 1 },
       { height: '0px', opacity: 0 }],
      { duration: 200, easing: 'cubic-bezier(.25,1,.5,1)', fill: 'forwards' }
    );
    await exitAnimation.finished;
  }
  if (branch.isConnected) render();
  offerDeleteUndo(list, parent, index, item);
}

function addItem(siblings, title) {
  const item = { id: uid(), title, done: false, children: [] };
  siblings.push(item);
  return item;
}

function animateNewItem(item) {
  if (!item || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const branch = document.querySelector(`[data-item-id="${CSS.escape(item.id)}"]`);
  const height = branch?.getBoundingClientRect().height;
  if (!height) return;
  branch.animate(
    [{ height: '0px', opacity: 0, overflow: 'hidden' },
     { height: height + 'px', opacity: 1, overflow: 'hidden' }],
    { duration: 220, easing: 'cubic-bezier(.25,1,.5,1)' }
  );
}

let menuAtPress;
let itemMenuAwaitingTouch;
let menuTouchOrigin;
const menuDismissDistance = 34;
const menuScrollOrigins = new WeakMap();

document.addEventListener('touchstart', event => {
  menuTouchOrigin = event.touches.length === 1 ? event.touches[0] : null;
}, { capture: true, passive: true });
document.addEventListener('touchmove', event => {
  if (!menuTouchOrigin) return;
  const touch = Array.from(event.changedTouches).find(part => part.identifier === menuTouchOrigin.identifier);
  if (touch && Math.hypot(touch.clientX - menuTouchOrigin.clientX, touch.clientY - menuTouchOrigin.clientY) > menuDismissDistance) {
    document.querySelector('.context-menu')?.remove();
  }
}, { capture: true, passive: true });
window.addEventListener('scroll', () => {
  const menu = document.querySelector('.context-menu');
  if (!menu) return;
  const origin = menuScrollOrigins.get(menu);
  if (!matchMedia('(pointer: coarse)').matches || Math.abs(window.scrollY - origin) >= menuDismissDistance) {
    menu.remove();
  }
}, { passive: true });


function rememberMenuAtPress() {
  menuAtPress = document.querySelector('.context-menu');
}

document.addEventListener('pointerdown', rememberMenuAtPress, true);
document.addEventListener('touchstart', () => {
  itemMenuAwaitingTouch = null;
  rememberMenuAtPress();
}, { capture: true, passive: true });
document.addEventListener('click', event => {
  const openMenu = document.querySelector('.context-menu');
  const menuWasOpen = menuAtPress === openMenu;
  menuAtPress = null;
  if (!openMenu) return;
  // A click generated on release belongs to the gesture that opened the menu.
  if (event.detail !== 0 && (!menuWasOpen || itemMenuAwaitingTouch === openMenu)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    return;
  }
  const bounds = openMenu.getBoundingClientRect();
  const hitBackdrop = event.target === openMenu && (
    event.clientX < bounds.left || event.clientX >= bounds.right ||
    event.clientY < bounds.top || event.clientY >= bounds.bottom
  );
  if (openMenu.contains(event.target) && !hitBackdrop) return;
  openMenu.remove();
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

/* Lucide SVGs. See LICENSE-LUCIDE.txt for attribution. */
const menuIconPaths = {
  "clear-checks": '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12h8"/>',
  "pencil": "<path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z\" /><path d=\"m15 5 4 4\" />",
  "plus": "<path d=\"M5 12h14\" /><path d=\"M12 5v14\" />",
  "share-2": "<circle cx=\"18\" cy=\"5\" r=\"3\" /><circle cx=\"6\" cy=\"12\" r=\"3\" /><circle cx=\"18\" cy=\"19\" r=\"3\" /><line x1=\"8.59\" x2=\"15.42\" y1=\"13.51\" y2=\"17.49\" /><line x1=\"15.41\" x2=\"8.59\" y1=\"6.51\" y2=\"10.49\" />",
  "trash": "<path d=\"M10 11v6\" /><path d=\"M14 11v6\" /><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\" /><path d=\"M3 6h18\" /><path d=\"M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\" />",
  "list-plus": "<path d=\"M16 5H3\" /><path d=\"M11 12H3\" /><path d=\"M16 19H3\" /><path d=\"M18 9v6\" /><path d=\"M21 12h-6\" />",
  "message-square": "<path d=\"M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z\" />",
  "bell": "<path d=\"M10.268 21a2 2 0 0 0 3.464 0\" /><path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\" />",
  "copy": "<rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\" /><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\" />"
};
const menuIcons = {
  batch: 'list-plus',
  clear: 'clear-checks',
  "rename": "pencil",
  "add": "plus",
  "share": "share-2",
  "delete": "trash",
  "edit": "pencil",
  "sub": "list-plus",
  "comment": "message-square",
  "reminder": "bell",
  "dup": "copy",
  "del": "trash"
};
function lucideIcon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${menuIconPaths[name]}</svg>`;
}

function itemIndicators(item) {
  const bell = item.reminder ? `<button type="button" class="reminder-bell" title="Editar lembrete" aria-label="Editar lembrete">${lucideIcon('bell')}</button>` : '';
  const comment = item.comment ? `<button type="button" class="item-comment" title="Abrir comentário" aria-label="Abrir comentário">${lucideIcon('message-square')}</button>` : '';
  return bell + comment;
}
function menuAction(action, label, danger = false) {
  return `<button type="button" data-action="${action}"${danger ? ' class="danger"' : ''}>${lucideIcon(menuIcons[action])}${label}</button>`;
}
function openListMenu(list, header, pointer) {
  document.querySelector('.context-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.innerHTML = [
    menuAction('rename', 'Renomear'),
    menuAction('add', 'Adicionar Item'),
    menuAction('batch', 'Adicionar Vários Itens'),
    menuAction('share', 'Compartilhar Lista'),
    menuAction('dup', 'Duplicar Lista'),
    listItems(list).some(item => item.done) ? menuAction('clear', 'Desmarcar Todos') : '',
    menuAction('delete', 'Excluir Lista', true),
  ].join('');
  document.body.append(menu);menuScrollOrigins.set(menu, window.scrollY);

  const bounds = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(pointer.clientX, window.innerWidth - bounds.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(pointer.clientY + 6, window.innerHeight - bounds.height - 8)) + 'px';

  const listeners = new AbortController();
  const close = () => {
    listeners.abort();
    menu.remove();
  };
  const options = { signal: listeners.signal };
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) close();
  }, options);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  }, options);
  menu.addEventListener('click', async event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    close();
    if (action === 'rename') header.querySelector('.listname').click();
    if (action === 'add') requestItemName(list);
    if (action === 'batch') requestItemName(list, null, true);
    if (action === 'share') shareList(list);
    if (action === 'dup') {
      state.lists.splice(state.lists.indexOf(list) + 1, 0, duplicateList(list));
      render();
    }
    if (action === 'clear') clearListChecks(list);
    if (action === 'delete') {
      const heading = deleteDialog.querySelector('h2');
      const originalHeading = heading.textContent;
      const total = count(list.items);
      heading.textContent = 'Excluir lista?';
      deleteDialog.querySelector('p').textContent = total
        ? 'Excluir “' + list.name + '” e ' + total + (total === 1 ? ' item?' : ' itens?')
        : 'Excluir “' + list.name + '”?';
      deleteDialog.returnValue = '';
      deleteDialog.showModal();
      await new Promise(resolve => deleteDialog.addEventListener('close', resolve, { once: true }));
      heading.textContent = originalHeading;
      const index = state.lists.indexOf(list);
      if (deleteDialog.returnValue === 'delete' && index !== -1) {
        state.lists.splice(index, 1);
        collapsedLists.delete(list.id);
        saveDisclosure();
        render();
      }
    }
  }, options);
  return close;
}

function dropShiftRange(from, to, length) {
  if (from === to) return [length, length];
  const start = Math.min(from ?? length, to ?? length);
  const end = from === null || to === null ? length : Math.max(from, to);
  return [start, end];
}

function startItemDrag(item, list, row, pointer) {
  const bounds = row.getBoundingClientRect();
  const preview = row.cloneNode(true);
  const source = row.parentElement;
  const siblings = parentOf(item.id, list.items)?.children ?? list.items;
  const sourceIndex = siblings.indexOf(item);
  const previousSibling = siblings[sourceIndex - 1];
  const nextSibling = siblings[sourceIndex + 1];
  const slot = document.createElement('div');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const offsetX = pointer.clientX - bounds.left;
  const offsetY = pointer.clientY - bounds.top;
  const wasExpanded = row.classList.contains('expanded');
  const touchDrag = pointer.pointerType === 'touch';
  const previousMinHeight = document.body.style.minHeight;
  const animations = new Map();
  const rows = [...document.querySelectorAll('.list-content:not(.collapsed) .node-wrap > .row')]
    .filter(entry => !entry.closest('.children-group.collapsed') && !source.contains(entry));
  let targetRow;
  let destination;
  let position;
  let lastX, lastY, lastScrollY;

  preview.classList.add('item-drag-preview');
  preview.setAttribute('aria-hidden', 'true');
  preview.inert = true;
  preview.style.width = bounds.width + 'px';
  preview.style.transform = 'translate3d(' + bounds.left + 'px,' + bounds.top + 'px,0)';
  document.body.append(preview);

  slot.className = 'item-drop-slot';
  slot.setAttribute('aria-hidden', 'true');
  slot.style.height = bounds.height + 'px';
  const originSlot = slot.cloneNode();
  originSlot.classList.add('item-origin-slot');
  source.before(originSlot);
  row.classList.add('item-dragging');
  source.classList.add('item-drag-source');
  if (touchDrag) {
    document.body.style.minHeight = document.body.getBoundingClientRect().height + 'px';
    document.documentElement.classList.add('item-touch-drag');
  }
  if (wasExpanded) {
    toggleTreeNode(item, row, true, true);
    preview.classList.remove('expanded');
  }

  // Keep the hit zones fixed while the preview slot moves the rows.
  const hitZones = rows.map(entry => {
    const { left, right, top } = entry.parentElement.getBoundingClientRect();
    return { entry, left, right, top: top + window.scrollY, height: entry.offsetHeight };
  });

  const rowIndices = new Map(rows.map((entry, index) => [entry, index]));
  const itemsById = new Map();
  for (const entry of state.lists) {
    for (const node of listItems(entry)) itemsById.set(node.id, node);
  }
  let slotIndex = null;

  function afterBranch(candidate, index) {
    const branch = candidate.parentElement;
    let low = index + 1;
    let high = rows.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (branch.contains(rows[mid])) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  function updateTarget(candidate, node, nextPosition) {
    if (candidate === targetRow && nextPosition === position) return;
    const samePosition = (nextPosition === 'before' && node === nextSibling) ||
      (nextPosition === 'after' && node === previousSibling);
    const insert = !samePosition && (nextPosition === 'before' || nextPosition === 'after');
    const index = rowIndices.get(candidate);
    const nextSlotIndex = !insert ? null : nextPosition === 'before' ? index : afterBranch(candidate, index);
    const [start, end] = dropShiftRange(slotIndex, nextSlotIndex, rows.length);
    const shifted = [];
    if (!reduceMotion) {
      // The slot can shift a row by at most its own height.
      const top = window.scrollY - bounds.height;
      const bottom = window.scrollY + window.innerHeight + bounds.height;
      for (let i = start; i < end; i++) {
        const zone = hitZones[i];
        if (zone.top + zone.height < top) continue;
        if (zone.top > bottom) break;
        shifted.push([zone.entry, zone.entry.getBoundingClientRect().top]);
      }
      for (const [entry] of shifted) {
        animations.get(entry)?.cancel();
        animations.delete(entry);
      }
    }

    targetRow?.classList.remove('drop-child');
    targetRow = candidate;
    destination = samePosition ? undefined : node;
    position = nextPosition;
    slotIndex = nextSlotIndex;
    if (nextSlotIndex === null) slot.remove();
    else if (position === 'before') targetRow.parentElement.before(slot);
    else targetRow.parentElement.after(slot);
    if (position === 'child') targetRow.classList.add('drop-child');

    const offsets = shifted.map(([entry, before]) => before - entry.getBoundingClientRect().top);
    shifted.forEach(([entry], index) => {
      const y = offsets[index];
      if (Math.abs(y) < .5) return;
      const animation = entry.animate([{ translate: '0 ' + y + 'px' }, { translate: 'none' }],
        { duration: 160, easing: 'cubic-bezier(.25,1,.5,1)' });
      animations.set(entry, animation);
      animation.onfinish = () => {
        if (animations.get(entry) === animation) animations.delete(entry);
      };
    });
  }

  return {
    move(y, x) {
      if (x === lastX && y === lastY && window.scrollY === lastScrollY) return;
      lastX = x;
      lastY = y;
      lastScrollY = window.scrollY;
      preview.style.transform = 'translate3d(' + (x - offsetX) + 'px,' + (y - offsetY) + 'px,0)';
      const pageY = y + window.scrollY;
      const zone = hitZones.find(({ left, right, top, height }) =>
        x >= left && x < right && pageY >= top && pageY < top + height
      );
      const origin = originSlot.getBoundingClientRect();
      const overOrigin = x >= origin.left && x < origin.right && y >= origin.top && y < origin.bottom;
      const node = zone && itemsById.get(zone.entry.dataset.itemId);
      if (overOrigin) {
        updateTarget();
      } else if (node) {
        const ratio = (pageY - zone.top) / zone.height;
        const sameTarget = zone.entry === targetRow;
        const beforeEdge = sameTarget ? (position === 'before' ? .34 : .26) : .3;
        const afterEdge = sameTarget ? (position === 'after' ? .66 : .74) : .7;
        const nextPosition = ratio < beforeEdge ? 'before' : ratio > afterEdge ? 'after' : 'child';
        updateTarget(zone.entry, node, nextPosition);
      } else {
        const gap = slot.getBoundingClientRect();
        if (x < gap.left || x >= gap.right || y < gap.top || y >= gap.bottom) updateTarget();
      }
      if (!destination) return;
      if (y < 60) window.scrollBy(0, -12);
      else if (y > window.innerHeight - 60) window.scrollBy(0, 12);
    },
    finish(commit) {
      const target = destination;
      const previous = new Map();
      if (commit && target && !reduceMotion) {
        for (const entry of rows) previous.set(entry.dataset.itemId, entry.getBoundingClientRect());
        previous.set(item.id, preview.getBoundingClientRect());
      }
      for (const animation of animations.values()) animation.cancel();
      targetRow?.classList.remove('drop-child');
      preview.remove();
      originSlot.remove();
      slot.remove();
      row.classList.remove('item-dragging');
      source.classList.remove('item-drag-source');
      if (touchDrag) {
        document.body.style.minHeight = previousMinHeight;
        document.documentElement.classList.remove('item-touch-drag');
      }

      const restoreOriginalBranch = () => {
        if (wasExpanded && row.isConnected) toggleTreeNode(item, row, false, true);
      };
      if (!commit || !target) {
        restoreOriginalBranch();
        return;
      }

      const targetList = state.lists.find(entry => find(target.id, entry.items) === target);
      if (!targetList) {
        restoreOriginalBranch();
        return;
      }
      if (!remove(item.id, list.items)) {
        restoreOriginalBranch();
        return;
      }
      if (position === 'child') {
        target.children.push(item);
        collapsed.delete(target.id);
        savedCollapsedItems.delete(target.id);
        saveDisclosure();
      } else {
        const parent = parentOf(target.id, targetList.items);
        const siblings = parent ? parent.children : targetList.items;
        siblings.splice(siblings.indexOf(target) + (position === 'after' ? 1 : 0), 0, item);
      }
      render();
      if (reduceMotion) return;
      for (const entry of document.querySelectorAll('.list-content:not(.collapsed) .node-wrap > .row')) {
        if (entry.closest('.children-group.collapsed')) continue;
        const before = previous.get(entry.dataset.itemId);
        if (!before) continue;
        const after = entry.getBoundingClientRect();
        const isMovedItem = entry.dataset.itemId === item.id;
        const x = isMovedItem ? before.left - after.left : 0;
        const y = before.top - after.top;
        if (x || y || isMovedItem) entry.animate([
          { translate: x + 'px ' + y + 'px', opacity: isMovedItem ? .82 : 1 },
          { translate: 'none', opacity: 1 },
        ], { duration: 200, easing: 'cubic-bezier(.25,1,.5,1)' });
      }
    },
  };
}

function findListInsertIndex(length, draggedIndex, precedes) {
  let low = 0;
  let high = length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const index = mid < draggedIndex ? mid : mid + 1;
    if (precedes(index)) high = mid;
    else low = mid + 1;
  }
  return low < draggedIndex ? low : low + 1;
}

function startListDrag(list, card) {
  const container = card.parentElement;
  let pointerY;
  let frame;
  card.classList.add('list-dragging');

  const slideAnimations = new WeakMap();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const cards = container.children;
  let draggedIndex = Array.prototype.indexOf.call(cards, card);

  function placeCard() {
    const localY = pointerY - container.getBoundingClientRect().top;
    const nextIndex = findListInsertIndex(cards.length, draggedIndex, index => {
      const other = cards[index];
      return localY < other.offsetTop + other.offsetHeight / 2;
    });
    const finalIndex = nextIndex > draggedIndex ? nextIndex - 1 : nextIndex;
    if (finalIndex === draggedIndex) return;

    // Only the dragged card and the cards it crosses can change position.
    const affected = [];
    if (!reduceMotion) {
      const first = Math.min(draggedIndex, finalIndex);
      const last = Math.max(draggedIndex, finalIndex);
      for (let i = first; i <= last; i++) {
        const other = cards[i];
        affected.push([other, other.getBoundingClientRect().top]);
      }
      for (const [other] of affected) {
        slideAnimations.get(other)?.cancel();
        slideAnimations.delete(other);
      }
    }

    container.insertBefore(card, cards[nextIndex] ?? null);
    draggedIndex = finalIndex;
    const offsets = affected.map(([other, top]) => top - other.getBoundingClientRect().top);
    affected.forEach(([other], index) => {
      const offset = offsets[index];
      if (!offset) return;
      const animation = other.animate(
        [{ transform: 'translateY(' + offset + 'px)' }, { transform: 'translateY(0)' }],
        { duration: 220, easing: 'cubic-bezier(.25,1,.5,1)' }
      );
      slideAnimations.set(other, animation);
      animation.onfinish = () => {
        if (slideAnimations.get(other) === animation) slideAnimations.delete(other);
      };
    });
  }

  function scrollNearEdge() {
    const edge = 60;
    if (pointerY < edge) window.scrollBy(0, -12);
    else if (pointerY > window.innerHeight - edge) window.scrollBy(0, 12);
    else {
      frame = undefined;
      return;
    }
    placeCard();
    frame = requestAnimationFrame(scrollNearEdge);
  }

  return {
    move(y) {
      pointerY = y;
      placeCard();
      if (frame === undefined) frame = requestAnimationFrame(scrollNearEdge);
    },
    finish(commit) {
      cancelAnimationFrame(frame);
      card.classList.remove('list-dragging');
      if (commit && card.isConnected) {
        const index = [...container.children].indexOf(card);
        const original = state.lists.indexOf(list);
        if (original < 0) return;
        state.lists.splice(original, 1);
        state.lists.splice(index, 0, list);
      }
      render();
    },
  };
}

function bindItemTouchDrag(row, openMenu, startDrag) {
  let gesture;

  function reset() {
    if (!gesture) return;
    clearTimeout(gesture.timer);
    gesture = undefined;
  }

  row.addEventListener('touchstart', event => {
    if (event.touches.length !== 1 || event.target.closest('button')) return;
    gesture?.drag?.finish(false);
    reset();
    const touch = event.changedTouches[0];
    const start = { identifier: touch.identifier, clientX: touch.clientX, clientY: touch.clientY, pointerType: 'touch' };
    gesture = {
      start,
      timer: setTimeout(() => {
        if (row.isConnected) {
          gesture.readyToDrag = true;
          gesture.closeMenu = openMenu(start);
          itemMenuAwaitingTouch = document.querySelector('.context-menu');
        }
      }, 500),
    };
  }, { passive: true });

  row.addEventListener('touchmove', event => {
    if (!gesture) return;
    if (event.touches.length !== 1) {
      gesture.drag?.finish(false);
      reset();
      return;
    }
    const touch = Array.from(event.changedTouches).find(entry => entry.identifier === gesture.start.identifier);
    if (!touch) return;
    const { clientX, clientY } = touch;
    const distance = Math.hypot(clientX - gesture.start.clientX, clientY - gesture.start.clientY);
    if (!gesture.readyToDrag) {
      if (distance > 8) reset();
      return;
    }
    if (!startDrag || (!gesture.drag && distance <= menuDismissDistance)) return;
    if (event.cancelable) event.preventDefault();
    if (!event.defaultPrevented) {
      gesture.closeMenu?.();
      gesture.drag?.finish(false);
      reset();
      return;
    }
    if (!gesture.drag) {
      clearTimeout(gesture.timer);
      gesture.closeMenu?.();
      gesture.drag = startDrag(gesture.start);
    }
    gesture.drag.move(clientY, clientX);
  }, { passive: false });

  row.addEventListener('touchend', event => {
    if (!gesture) return;
    const touch = Array.from(event.changedTouches).find(entry => entry.identifier === gesture.start.identifier);
    if (!touch) return;
    const { drag, closeMenu } = gesture;
    reset();
    if ((drag || closeMenu) && event.cancelable) event.preventDefault();
    if (drag) {
      drag.move(touch.clientY, touch.clientX);
      drag.finish(true);
    }
  }, { passive: false });

  row.addEventListener('touchcancel', () => {
    gesture?.drag?.finish(false);
    reset();
  });
}

function bindItemLongPress(row, openMenu, startDrag, dragBeforeHold = false, useTouchEvents = dragBeforeHold) {
  if (useTouchEvents) bindItemTouchDrag(row, openMenu, startDrag);
  let gesture;
  let opened = false;
  let clearClick;

  row.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || (useTouchEvents && event.pointerType === 'touch')) return;
    gesture?.cancel();
    clearTimeout(clearClick);
    opened = false;
    if (event.target.closest('button, .listname')) return;

    const { pointerId, clientX, clientY } = event;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let closeMenu;
    let drag;
    let moveFrame;
    let latestMove;
    const cancel = () => {
      if (moveFrame !== undefined) cancelAnimationFrame(moveFrame);
      clearTimeout(timer);
      listeners.abort();
      gesture = undefined;
    };
    const timer = setTimeout(() => {
      if (!row.isConnected) {
        cancel();
        return;
      }
      opened = true;
      closeMenu = openMenu({ clientX, clientY });
    }, 500);
    gesture = { cancel };

    window.addEventListener('pointermove', move => {
      if (move.pointerId !== pointerId) return;
      if (Math.hypot(move.clientX - clientX, move.clientY - clientY) <= (opened && event.pointerType === 'touch' ? menuDismissDistance : 8) && !drag) return;
      if (!opened && !dragBeforeHold) {
        cancel();
        return;
      }
      if (!startDrag) return;
      if (!drag) {
        clearTimeout(timer);
        closeMenu?.();
        opened = true;
        drag = startDrag({ clientX, clientY, pointerType: event.pointerType });
        if (!dragBeforeHold) row.setPointerCapture(pointerId);
      }
      if (!dragBeforeHold || event.pointerType !== 'mouse') {
        drag.move(move.clientY, move.clientX);
        return;
      }
      latestMove = move;
      if (moveFrame === undefined) {
        moveFrame = requestAnimationFrame(() => {
          moveFrame = undefined;
          drag.move(latestMove.clientY, latestMove.clientX);
        });
      }
    }, options);
    const finish = release => {
      if (release.pointerId !== pointerId) return;
      cancel();
      if (opened) clearClick = setTimeout(() => { opened = false; }, 450);
      if (drag && dragBeforeHold && release.type === 'pointerup') {
        drag.move(release.clientY, release.clientX);
      }
      drag?.finish(release.type === 'pointerup');
    };
    window.addEventListener('pointerup', finish, options);
    window.addEventListener('pointercancel', finish, options);
    window.addEventListener('scroll', () => {
      if (!drag) cancel();
    }, { ...options, capture: true });
    window.addEventListener('blur', () => {
      cancel();
      drag?.finish(false);
    }, options);
  });

  row.addEventListener('dragstart', event => {
    gesture?.cancel();
    if (opened) event.preventDefault();
  }, true);
  row.addEventListener('contextmenu', event => {
    if (gesture || opened || (dragBeforeHold && event.target.closest('.row'))) event.preventDefault();
  });
  row.addEventListener('click', event => {
    if (!opened || event.detail === 0) return;
    opened = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

const itemMenusByTrigger = new WeakMap();

function positionItemMenu(menu, anchor) {
  const viewport = window.visualViewport;
  const margin = 12;
  const left = (viewport?.offsetLeft ?? 0) + margin;
  const top = (viewport?.offsetTop ?? 0) + margin;
  const right = left + (viewport?.width ?? window.innerWidth) - 2 * margin;
  const bottom = top + (viewport?.height ?? window.innerHeight) - 2 * margin;
  const bounds = anchor.getBoundingClientRect();
  const availableHeight = Math.max(1, bottom - top);
  if (menu.offsetHeight > availableHeight) {
    menu.style.maxHeight = availableHeight + 'px';
    menu.style.overflowY = 'auto';
  }
  const y = bounds.bottom + 6 + menu.offsetHeight <= bottom
    ? bounds.bottom + 6
    : bounds.top - 6 - menu.offsetHeight;
  menu.style.left = Math.max(left, Math.min(bounds.right - menu.offsetWidth, right - menu.offsetWidth)) + 'px';
  menu.style.top = Math.max(top, Math.min(y, bottom - menu.offsetHeight)) + 'px';
}

function menu(n,list,anchor){
  const previousMenu = document.querySelector('.context-menu');
  previousMenu?.remove();
  if (previousMenu && itemMenusByTrigger.get(anchor) === previousMenu) return;
  const m=document.createElement('div');
  itemMenusByTrigger.set(anchor, m);
  m.className='context-menu';m.innerHTML = [
    menuAction('edit', 'Editar'),
    menuAction('sub', 'Adicionar Subitem'),
    menuAction('batch', 'Adicionar Vários Subitens'),
    menuAction('comment', 'Comentário'),
    menuAction('reminder', 'Lembrar-me'),
    menuAction('dup', 'Duplicar'),
    menuAction('del', 'Excluir', true),
  ].join('');document.body.append(m);menuScrollOrigins.set(m, window.scrollY);positionItemMenu(m, anchor);m.onclick=e=>{const act=e.target.closest('[data-action]')?.dataset.action;if(!act)return;if(act==='edit'){
  m.remove();
  openNameDialog({
    label: 'Editar item',
    heading: 'Alterar nome do item',
    button: 'Salvar',
    example: 'Ex.: Comprar frutas',
    value: n.title,
    accept(name) {
      n.title = name;
      render();
    },
  });
  return;
} else if(act==='sub'){m.remove();requestItemName(list,n);return}else if(act==='batch'){m.remove();requestItemName(list,n,true);return}else if(act==='comment'){m.remove();openComment(n);return}else if(act==='reminder'){m.remove();openReminder(n);return}else if(act==='dup'){list.items.push(duplicateItem(n))}else if(act==='del'){m.remove();deleteItem(n,list,anchor);return}m.remove();render()};setTimeout(()=>{const close=e=>{if(!m.contains(e.target)){m.remove();document.removeEventListener('click',close)}};document.addEventListener('click',close);document.addEventListener('keydown',e=>{if(e.key==='Escape')m.remove()},{once:true})},0)}
const modal = document.querySelector('#listModal');
const nameInput = document.querySelector('#listName');
const confirmName = document.querySelector('#confirmList');
const batchInput = document.querySelector('#batchItemNames');
let acceptName;

function parseItemLines(text) {
  return text.split(/\r\n|[\r\n]/).map(line => line.trim()).filter(Boolean);
}

function fitNameDialog() {
  const viewport = window.visualViewport;
  if (!viewport || modal.hidden) return;
  modal.style.setProperty('--name-dialog-top', viewport.offsetTop + 'px');
  modal.style.setProperty('--name-dialog-height', viewport.height + 'px');
  modal.classList.toggle('keyboard-inset', window.innerHeight - viewport.height > 120);
}

window.visualViewport?.addEventListener('resize', fitNameDialog);
window.visualViewport?.addEventListener('scroll', fitNameDialog);


function openNameDialog({ label, heading, button, example, value = '', accept, batch = false }) {
  acceptName = accept;
  modal.querySelector('.modal-kicker').textContent = label;
  modal.querySelector('h2').textContent = heading;
  confirmName.textContent = button;
  nameInput.placeholder = example;
  nameInput.value = value;
  nameInput.hidden = batch;
  batchInput.hidden = !batch;
  batchInput.value = '';
  modal.hidden = false;
  fitNameDialog();
  if (batch) batchInput.focus();
  else {
    nameInput.focus();
    nameInput.select();
  }
}

function closeNameDialog() {
  modal.hidden = true;
  acceptName = undefined;
}

function requestItemName(list, parent, batch = false) {
  openNameDialog({
    batch,
    label: batch ? (parent ? 'Novos subitens' : 'Novos itens') : (parent ? 'Novo subitem' : 'Novo item'),
    heading: batch ? 'Cole ou digite um por linha' : (parent ? 'Como você quer chamar este subitem?' : 'Como você quer chamar este item?'),
    button: batch ? (parent ? 'Criar Subitens' : 'Criar Itens') : (parent ? 'Criar Subitem' : 'Criar Item'),
    example: parent ? 'Ex.: Maçã' : 'Ex.: Comprar frutas',
    accept(name) {
      const siblings = parent ? parent.children : list.items;
      const items = (batch ? name : [name]).map(title => addItem(siblings, title));
      render();
      if (parent && collapsed.has(parent.id)) {
        const row = document.querySelector('[data-item-id="' + CSS.escape(parent.id) + '"] > .row');
        if (row) toggleTreeNode(parent, row);
      } else if (collapsedLists.has(list.id)) {
        document.querySelector('[data-list="' + CSS.escape(list.id) + '"]').closest('.list').querySelector('.list-toggle').click();
      } else {
        if (items.length === 1) animateNewItem(items[0]);
      }
    },
  });
}

document.querySelector('#addList').onclick = () => openNameDialog({
  label: 'Nova lista',
  heading: 'Como você quer chamar esta lista?',
  button: 'Criar Lista',
  example: 'Ex.: Compras da semana',
  accept(name) {
    state.lists.push({ id: uid(), name, recurrence: 'Permanente', items: [] });
    render();
  },
});
document.querySelector('#lists').addEventListener('click', event => {
  const title = event.target.closest('.listname');
  if (!title) return;
  const id = title.closest('.list').querySelector('[data-list]').dataset.list;
  const list = state.lists.find(entry => entry.id === id);
  if (!list) return;
  openNameDialog({
    label: 'Editar lista',
    heading: 'Alterar nome da lista',
    button: 'Salvar',
    example: 'Ex.: Compras da semana',
    value: list.name,
    accept(name) {
      list.name = name;
      render();
    },
  });
});
modal.addEventListener('click', event => {
  if (event.target === modal) closeNameDialog();
});
document.querySelector('#cancelList').onclick = closeNameDialog;
confirmName.onclick = () => {
  if (!batchInput.hidden) {
    const names = parseItemLines(batchInput.value);
    if (!names.length) {
      batchInput.focus();
      return;
    }
    const accept = acceptName;
    closeNameDialog();
    accept?.(names);
    return;
  }
  const name = nameInput.value.trim().replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('pt-BR'));
  if (!name) {
    nameInput.focus();
    return;
  }
  const accept = acceptName;
  closeNameDialog();
  accept?.(name);
};
modal.addEventListener('keydown', event => {
  if (event.isComposing) return;
  if (event.key === 'Escape') closeNameDialog();
  if (event.key === 'Enter' && event.target === nameInput) confirmName.click();
});
document.querySelector('#theme').onclick=()=>{document.body.classList.toggle('dark');localStorage.setItem('my-checklist-theme',document.body.classList.contains('dark')?'dark':'light');document.querySelector('#theme').innerHTML='';document.querySelector('#theme').innerHTML=document.body.classList.contains('dark')?'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>':'<svg viewBox="0 0 24 24"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3 6.7 6.7 0 0 0 21 12.8z"/></svg>'};if(localStorage.getItem('my-checklist-theme')==='dark')document.body.classList.add('dark');document.querySelector('#lists').addEventListener('click',e=>{const b=e.target.closest('[data-list]');if(!b)return;const list=state.lists.find(x=>x.id===b.dataset.list);if(list)requestItemName(list)});document.querySelector('#search').oninput=e=>{query=normalizeSearch(e.target.value);searchTerms=query.match(/[\p{L}\p{N}]+/gu)??[];render(false)};document.querySelectorAll('.filter').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('.filter').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b))});render()});document.querySelector('#backup').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(state)],{type:'application/json'}));a.download='my-checklist-backup.json';a.click()};document.querySelector('#restore').onclick=()=>document.querySelector('#file').click();document.querySelector('#file').onchange=e=>{const r=new FileReader();r.onload=()=>{state=JSON.parse(r.result);repairItemIds();render()};r.readAsText(e.target.files[0])};function count(nodes, done = false, leavesOnly = false) {
  return nodes.reduce((total, node) => {
    const ownCount = (!leavesOnly || !node.children.length) && (!done || node.done) ? 1 : 0;
    return total + ownCount + count(node.children, done, leavesOnly);
  }, 0);
}function esc(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
repairItemIds();
render();
document.querySelector('.footer').hidden = false;

document.querySelector('#refreshApp').addEventListener('click', () => {
  const url = new URL(window.location.href);
  url.searchParams.set('refresh', Date.now().toString());
  window.location.replace(url.href);
});

function shareListData(list) {
  const pack = item => [item.title, item.children.map(pack)];
  return { name: list.name, items: list.items.map(pack) };
}

function readSharedList(data) {
  if (!data || typeof data.name !== 'string' || !data.name.trim() || !Array.isArray(data.items)) {
    throw new Error('Lista inválida');
  }
  const unpack = (entry, depth) => {
    if (depth > 100 || !Array.isArray(entry) || typeof entry[0] !== 'string' || !Array.isArray(entry[1])) {
      throw new Error('Item inválido');
    }
    return { id: uid(), title: entry[0], done: false, children: entry[1].map(child => unpack(child, depth + 1)) };
  };
  return { id: uid(), name: data.name, items: data.items.map(entry => unpack(entry, 0)) };
}

const sharePrefix = '#lista-v1=';
const shareDialog = document.querySelector('#shareListDialog');
const sharedListDialog = document.querySelector('#sharedListDialog');
let incomingList;

function shareList(list) {
  const link = new URL('./', location.href);
  link.hash = sharePrefix + encodeURIComponent(JSON.stringify(shareListData(list)).toWellFormed());
  if (link.hash.length > 64000) {
    alert('Esta lista é grande demais para compartilhar por link.');
    return;
  }
  const field = shareDialog.querySelector('input');
  const copyButton = shareDialog.querySelector('[data-copy-link]');
  field.value = link.href;
  copyButton.textContent = 'Copiar Link';
  shareDialog.querySelector('a').href = 'https://wa.me/?text=' + encodeURIComponent(link.href);
  shareDialog.showModal();
}

shareDialog.querySelector('[data-copy-link]').onclick = async event => {
  const field = shareDialog.querySelector('input');
  try {
    await navigator.clipboard.writeText(field.value);
    event.target.textContent = 'Link Copiado';
  } catch {
    field.focus();
    field.select();
  }
};

function previewSharedList() {
  if (!location.hash.startsWith(sharePrefix) || sharedListDialog.open) return;
  const payload = location.hash.slice(sharePrefix.length);
  const message = sharedListDialog.querySelector('p');
  const add = sharedListDialog.querySelector('[value="add"]');
  try {
    if (payload.length > 64000) throw new Error('Link longo demais');
    incomingList = readSharedList(JSON.parse(decodeURIComponent(payload)));
    message.textContent = 'Adicionar “' + incomingList.name + '”?';
  } catch {
    incomingList = undefined;
    message.textContent = 'Este link de lista é inválido ou está incompleto.';
  }
  add.hidden = !incomingList;
  sharedListDialog.returnValue = '';
  sharedListDialog.showModal();
}

function dismissOnBackdropClick(dialog) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
      dialog.close();
    }
  });
}

dismissOnBackdropClick(shareDialog);
dismissOnBackdropClick(sharedListDialog);

sharedListDialog.addEventListener('close', () => {
  if (sharedListDialog.returnValue === 'add' && incomingList) {
    state.lists.push(incomingList);
    save();
    render();
  }
  incomingList = undefined;
  if (location.hash.startsWith(sharePrefix)) history.replaceState(history.state, '', location.pathname + location.search);
});
window.addEventListener('hashchange', previewSharedList);
previewSharedList();
