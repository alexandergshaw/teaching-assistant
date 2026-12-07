import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parse, HTMLElement } from 'node-html-parser';

export const facUrl = 'https://fac.strayer.edu/grading/needs-grading';
export const targetSections = [1, 2, 3, 4, 5, 6].map(n => `CIS376-00${n}-1268`);
const attempt = n => `https://canvas.strayer.edu/courses/12/gradebook/speed_grader?assignment_id=34&student_id=${n}`;
export const facRows = (count = 49, sections = targetSections) => Array.from({length:count}, (_, i) => ({
  courseCode:sections[i % sections.length], title:'Week 9 - Submit Extra Credit Quiz Results', url:attempt(1000 + i)
}));
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

// A DOM emulator for the inspected native FAC markup. Real click/change events
// drive the application state; each click replaces the DOM as a React render would.
// Checkbox property assignment is deliberately prohibited: FAC owns that state.
export function createFacDom(options = {}) {
  const sections = options.sections || targetSections;
  const inventory = ['CIS110-001-1268', 'CIS261-001-1268', ...sections];
  const courseCodes = [...new Set(inventory.map(section => section.split('-')[0]))];
  const targetCode = sections[0].split('-')[0];
  const state = {
    inventory,filterRows:options.filterRows||false,resetSelected:options.resetSelected||[],
    sectionChips:options.sectionChips||false,partialGroupIndeterminate:options.partialGroupIndeterminate!==false,
    selected:new Set(options.selected || []), open:options.open || false,
    rows:options.rows || facRows(49, sections), loading:false, chipTag:options.chipTag || 'ul',
    omitPicker:false, duplicatePicker:false, chipOverride:null, mutateMarkup:null,
    indeterminate:new Set(), disabled:new Set(), countOverride:null, events:[], renders:0,
    unmountClosed:options.unmountClosed || false, search:''
  };
  let root;
  function render() {
    const groups = courseCodes.map(code => {
      const own = inventory.filter(value => value.startsWith(code + '-'));
      const count = code === targetCode ? state.countOverride ?? own.length : own.length;
      return `<label class="course-group"><div><input type="checkbox" name="course" value="${code}">${code}</div><div>${count} sections</div></label>` +
        own.map(value => `<label class="course-section"><div><input type="checkbox" value="${value}">${value}</div><div>8</div></label>`).join('');
    }).join('');
    const picker = `<div class="course-filter"><button class="action-menu--toggle${state.open ? ' active' : ''}">  Courses  </button><div class="course-options"${state.open ? '' : ' hidden'}>${state.unmountClosed && !state.open ? '' : groups}</div></div>`;
    const chips = state.chipOverride ?? courseCodes.flatMap(code => {const own=inventory.filter(value=>value.startsWith(code+'-')),selected=own.filter(value=>state.selected.has(value));return !selected.length?[]:state.sectionChips&&selected.length<own.length?selected:[code];});
    const shownRows=state.filterRows&&state.selected.size?state.rows.filter(row=>state.selected.has(row.courseCode)):state.rows;
    const rows = shownRows.map(row => `<tr><td></td><td class="td-user td-learner"><button class="toggle-user">Example Learner <span class="fwn">${escape(row.courseCode)}</span></button></td><td></td><td><a href="${escape(row.url)}">${escape(row.title)}</a></td><td></td><td>Dec 6 at 2:01 PM</td><td></td><td></td><td></td></tr>`).join('');
    let markup = `${state.omitPicker ? '' : picker}${state.duplicatePicker ? picker : ''}<${state.chipTag} class="list--tags active-filter-list">${chips.map(code => `<li><button>${escape(code)}</button></li>`).join('')}</${state.chipTag}>
      <input type="checkbox" name="unrelated" value="do-not-touch"><input type="text" name="search" value="${escape(state.search)}"><button class="action-menu--toggle">Other menu</button>
      <table${state.loading ? ' aria-busy="true"' : ''}><thead><tr>${['', 'Name', 'Grade', 'Item', 'Prev', 'Submitted', 'Group', 'Tags', ''].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows || '<tr><td colspan="9">No submissions</td></tr>'}</tbody></table>
      <div class="tableSortable--pagination-wrapper"><span>${shownRows.length} results</span></div>`;
    if (state.mutateMarkup) markup = state.mutateMarkup(markup);
    root = parse(markup);
    state.renders++;
    for (const node of root.querySelectorAll('*')) {
      Object.defineProperty(node, 'innerText', {get:() => node.closest('[hidden]') ? '' : node.structuredText});
      node.getClientRects = () => node.closest('[hidden]') ? [] : [{}];
      node.value = node.getAttribute('value') || '';
      node.type = node.getAttribute('type') || '';
      if (node.hasAttribute('href')) node.href = node.getAttribute('href');
      const own = inventory.filter(value => value.startsWith(node.value + '-'));
      Object.defineProperty(node, 'checked', {get:() => own.length ? own.every(value => state.selected.has(value)) : state.selected.has(node.value), set:() => {throw Error('Checkbox state must change through a native click');}});
      Object.defineProperty(node, 'indeterminate', {get:() => state.indeterminate.has(node.value) || state.partialGroupIndeterminate && own.length > 0 && own.some(value => state.selected.has(value)) && !own.every(value => state.selected.has(value))});
      node.disabled = state.disabled.has(node.value);
      const listeners = new Map();
      node.addEventListener = (name, callback) => listeners.set(name, [...(listeners.get(name) || []), callback]);
      node.dispatchEvent = event => { for (const callback of listeners.get(event.type) || []) callback(event); return true; };
      node.addEventListener('click', event => {
        state.events.push({type:event.type, value:node.value || node.innerText.trim(), bubbles:event.bubbles});
        if (node.matches('.course-filter .action-menu--toggle')) state.open = !state.open;
        else if (node.matches('.course-filter input[type="checkbox"]')) {
          const next = !node.checked;
          for (const value of own.length ? own : [node.value]) next ? state.selected.add(value) : state.selected.delete(value);
          state.indeterminate.delete(node.value);
          node.dispatchEvent(new Event('change', {bubbles:true}));
        } else throw Error('Unrelated control clicked');
        render();
      });
      node.addEventListener('change', event => state.events.push({type:event.type, value:node.value, bubbles:event.bubbles}));
      node.click = () => { assert.ok(!node.disabled && node.getClientRects().length, 'only available native controls may be clicked'); node.dispatchEvent(new Event('click', {bubbles:true})); };
    }
    return root;
  }
  render();
  return {state, render, get document() {return root;}, reset() {state.selected.clear();for(const section of state.resetSelected)state.selected.add(section);state.open=false; render();}};
}

const source = readFileSync(new URL('./strayer-companion/submission-queue.js', import.meta.url), 'utf8');
const context = vm.createContext({URL, URLSearchParams, Event, HTMLElement, location:{href:facUrl}});
vm.runInContext(source, context);
function call(dom, name, ...args) {context.document=dom.document; return context[name](facUrl, ...args);}
function settle(dom) {
  for (let i=0; i<40; i++) {
    const before=dom.state.events.filter(event => event.type === 'click').length;
    const result=call(dom, 'reconcileFacCourseFilter');
    assert.equal(result.ok, true, result.error);
    assert.ok(dom.state.events.filter(event => event.type === 'click').length-before <= 1, 'one native click per fresh observation');
    if(result.value.ready) return result.value;
  }
  assert.fail('Filter did not converge');
}
for (const [name, selected] of [
  ['unfiltered', []], ['partially selected', targetSections.slice(0, 3)],
  ['other courses selected', ['CIS110-001-1268','CIS261-001-1268']],
  ['all courses selected', ['CIS110-001-1268','CIS261-001-1268',...targetSections]],
  ['already correct', targetSections]
]) {
  const dom=createFacDom({selected});
  const result=settle(dom);
  assert.deepEqual(Array.from(result.sections), targetSections);
  assert.deepEqual([...dom.state.selected].sort(), targetSections);
  assert.equal(dom.state.open,false,'the native picker must be closed after verification');
  const eventCount=dom.state.events.filter(event=>event.type==='change').length;
  settle(dom); settle(dom);
  assert.equal(dom.state.events.filter(event=>event.type==='change').length,eventCount,'idempotency must not toggle already correct checkboxes');
  assert.equal(dom.state.open,false);
  const queue=call(dom,'readFacQueue',result.sections);
  assert.equal(queue.ok,true,queue.error);
  assert.equal(queue.value.rows.length,49);
  assert.deepEqual([...new Set(queue.value.rows.map(row=>row.courseCode))].sort(),targetSections);
  if (selected !== targetSections) assert.ok(dom.state.renders>1,'native clicks must survive replacement DOM');
  console.log(`PASS native FAC Courses reconciliation: ${name}, rerender, 49 rows, idempotency`);
}
const dynamic=['CIS376-042-1270','CIS376-103-1270','CIS376-121-1270'];
assert.deepEqual(Array.from(settle(createFacDom({sections:dynamic})).sections),dynamic);
for(const unmountClosed of [false,true]) {
  const dom=createFacDom({selected:targetSections,chipTag:'div',unmountClosed});
  dom.state.chipOverride=['CIS376','Overdue'];dom.render();
  const selection=settle(dom);
  assert.equal(dom.state.open,false);
  assert.equal(dom.state.events.filter(event=>event.type==='change').length,0);
  assert.equal(call(dom,'readFacQueue',selection.sections).ok,true,'closed picker reads label children even when whole label textContent is concatenated, or options unmount');
}
for(const [name, mutate] of [
  ['missing Courses picker', dom=>{dom.state.omitPicker=true;}],
  ['duplicate Courses picker', dom=>{dom.state.duplicatePicker=true;}],
  ['incomplete section inventory', dom=>{dom.state.countOverride=7;}],
  ['ambiguous course label', dom=>{dom.state.mutateMarkup=html=>html.replace('>CIS376</div>','>CIS376 CIS110</div>');}],
  ['malformed section inventory', dom=>{dom.state.mutateMarkup=html=>html.replaceAll('CIS376-001-1268','CIS376-unknown');}],
  ['duplicate section inventory', dom=>{dom.state.mutateMarkup=html=>html.replaceAll('CIS376-002-1268','CIS376-001-1268');}],
  ['missing course chip', dom=>{dom.state.chipOverride=[];}],
  ['mixed course chips', dom=>{dom.state.chipOverride=['CIS376','CIS110'];}]
]) {
  const dom=createFacDom({selected:targetSections,open:true}); mutate(dom); dom.render();
  assert.equal(call(dom,'reconcileFacCourseFilter').ok,false,name);
  assert.equal(dom.state.events.length,0,`${name}: no uncertain controls clicked`);
}
for(const [name, courseCode] of [['another course','CIS110-001-1268'],['unknown section','CIS376-099-1268'],['ambiguous row','CIS376-001-1268 CIS261-001-1268']]) {
  const dom=createFacDom({selected:targetSections});
  const result=settle(dom);dom.state.rows.push({...facRows(1)[0],courseCode});dom.render();
  assert.equal(call(dom,'readFacQueue',result.sections).ok,false,name);
}
console.log('PASS dynamic section inventory and refusal of unknown, mixed, incomplete and ambiguous FAC state');
