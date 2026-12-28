// The tree page (docs/codebase/whatif-branches.md): its html, and the pieces the page asks for as a search goes on. Every figure is model.mjs's; this file only words and draws.
import { esc, num, pmHtml, paybackText, localizeDesc, namesFrom, stageLabel, changeReason } from '../../../src/whatif/panel.mjs';
import { WORDS } from './words.mjs';
import { stageOf, aboutOf } from './model.mjs';

export const LANGUAGES = { en: 'English', pt: 'Português', zh: '中文' };

// The words of one language: `w` the page's own (words.mjs), `t` the What-if window's (locales/<lng>/common.json, whatIf), `names` the game's.
// locales, bundles: { en, pt, zh } each.
export function wordsOf(lng, locales, bundles) {
    const l = WORDS[lng] ? lng : 'en', at = (o, key) => key.split('.').reduce((a, k) => a?.[k], o?.whatIf);
    const t = (key, params = {}) => { const s = at(locales[l], key) ?? at(locales.en, key); return typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k] ?? '')) : key; };
    const w = (key, params = {}) => WORDS[l][key].replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
    const trig = Object.fromEntries(['trigger', 'always', 'and', 'then', 'gameDefault', 'drop', 'add', 'kept', 'copied'].map((k) => [k, t('trig.' + k, { x: '{x}' })]));
    const ability = bundles[l]?.abilitySlot?.ability ?? bundles.en?.abilitySlot?.ability;
    return { lng: l, t, w, names: namesFrom(bundles[l], bundles.en, { empty: t('rounds.slotEmpty'), ability, trig }) };
}

const descOf = (desc, words, players) => esc(localizeDesc(desc, words.names, players)).replace(/-&gt;/g, '→');
const costText = (cost, { w }) => (cost > 0 ? `${w('cost')} ${num(cost)}` : Number.isFinite(cost) ? w('free') : '');
const paysText = (days, { w, t }) => (Number.isFinite(days) && days > 0 ? w('pays', { x: esc(paybackText(days, t, true)) }) : '');
// A gain with its 99 % range, its plus sign written.
const gainHtml = (f) => (f.v > 0 && !(f.pm >= f.v) ? pmHtml(f.v, f.pm).replace('>', '>+') : pmHtml(f.v, f.pm));
const dots = (parts) => parts.filter(Boolean).join(' · ');
const isRunning = (column) => column.status === 'deciding' || column.status === 'checking';

function cardHtml(c, model, column, words, players) {
    const { w, t } = words, each = model.goal === 'exp' ? w('eachExp') : w('each'), f = c.gain ?? c.net;
    const next = () => esc(stageLabel(stageOf(column.index + 1), t));
    const tag = c.kind === 'weighed' ? (c.lead ? w('lead') : c.status === 'paused' ? w('aside') : w('weighed'))
        : c.kind === 'close' ? dots([w('close'), c.goesOn ? w('still', { x: next() }) : '']) : c.asIs ? w('asIs') : '';
    const whole = c.whole && column.index > 0 ? `<div class="whole"><span>${w('whole')}</span> ${gainHtml(c.whole.gain)} ${each}<br>${dots([costText(c.whole.cost, words), paysText(c.whole.payback, words)])}</div>` : '';
    return `<div class="node"><div class="card ${c.kind}" data-id="${esc(c.id)}"><div class="what">${c.desc.map((d, i) => (i ? '+ ' : '') + descOf(d, words, players)).join('<br>')}</div>`
        + `<div class="gain">${f ? `${gainHtml(f)} ${each}${c.desc.length > 1 ? ', ' + w('together') : ''}` : `<span class="dim">${w('noFigure')}</span>`}</div>`
        + `<div class="dim">${dots([tag, costText(c.cost, words), paysText(c.payback, words)])}</div>${whole}</div></div>`;
}

// The tree as pieces: { sub, root, columns: [html] }; the page places the columns, as many beside each other as its width holds.
export function treeHtml(model, words, players = []) {
    const { w, t } = words, last = model.columns[model.columns.length - 1];
    const minutes = Number.isFinite(model.elapsed) ? w(model.state === 'running' ? 'minutes' : 'took', { n: Math.max(1, Math.round(model.elapsed / 60)) }) : '';
    const now = model.state !== 'running' ? w(model.state) : !last ? w('early') : isRunning(last) ? `${stageLabel(last.stage, t)}: ${w('running')}` : w('running');
    const { perUser, stocked } = model.root;
    const root = `<section class="col"><header><b>${w('setup')}</b></header><div class="node"><div class="card root"><div class="what">${w('setup')}</div>`
        + `<div class="gain">${Number.isFinite(perUser) ? `<span class="whatif-gain">${num(perUser)}</span> ${model.goal === 'exp' ? w('eachExp') : w('each')}` : `<span class="dim">${w('measuring')}</span>`}</div>${stocked ? `<div class="dim">${w('stocked')}</div>` : ''}</div></div></section>`;
    const statusWord = { taken: 'taken', deciding: 'deciding', checking: 'checking', stopped: 'stoppedHere', none: 'nothing' };
    const columns = model.columns.map((c) => `<section class="col" data-step="${c.index}" data-status="${c.status}"><header><b>${esc(stageLabel(c.stage, t))}</b><span class="dim">${w(statusWord[c.status])}</span></header>`
        + (c.cards.length ? c.cards.map((x) => cardHtml(x, model, c, words, players)).join('') : `<div class="node"><div class="card close dim">${w(isRunning(c) ? 'measuring' : 'allOut')}</div></div>`)
        + `<div class="counts">${c.more ? `<div class="dim">${w('more', { n: c.more })}</div>` : ''}<button type="button" class="ruled" data-list="${c.index}" aria-expanded="false">${w(isRunning(c) ? 'ruledSoFar' : 'ruled', { n: c.ruled })}</button></div></section>`);
    return { sub: dots([now, minutes]), root, columns };
}

// The list a step's "ruled out" count opens: every change of the step that is not drawn in its column, the best figure on top, each with its last figure and why it left.
export function listHtml(model, step, list, words, players = [], result = null) {
    const { w, t } = words, column = model.columns[step];
    if (!column) return '';
    const head = `<div class="list-head"><b>${w('listOf', { x: esc(stageLabel(column.stage, t)) })}</b><button type="button" class="ruled">${w('close_')}</button></div>`;
    if (isRunning(column)) return `${head}<p class="dim">${w('later')}</p>`; // a list there now is of before a Stop: this step's own comes at its end
    if (!list) return `${head}<p class="dim">${w('notKept')}</p>`;
    const drawn = new Set(column.cards.flatMap((c) => c.ids ?? [c.id])), byId = new Map(list.changes.map((e) => [e.id, e]));
    const name = (id) => (id === 'current' ? esc(t('result.ch.current')) : byId.has(id) ? descOf(byId.get(id).desc, words, players) : esc(id));
    const rows = list.changes.filter((e) => !e.taken && !drawn.has(e.id)).sort((a, b) => ((b.buyer ?? b.party)?.v ?? -Infinity) - ((a.buyer ?? a.party)?.v ?? -Infinity));
    // A change nothing ruled out by its figures: it goes on, or it left because another level or item for the same place joined.
    const joined = list.changes.filter((e) => e.taken), next = esc(stageLabel(stageOf(step + 1), t));
    const reason = (e) => {
        if (e.why || e.goesOn === undefined || !['leader', 'contending', 'paused'].includes(e.state)) return changeReason(e, { goal: model.goal, options: result?.options }, t, name);
        const instead = joined.find((j) => aboutOf(j.id) === aboutOf(e.id));
        return e.goesOn ? w('still', { x: next }) : instead ? w('instead', { x: name(instead.id) }) : w('noNext', { x: next });
    };
    const row = (e) => {
        const f = e.party ?? e.buyer;
        return `<tr data-id="${esc(e.id)}" data-state="${esc(e.state)}"><td>${descOf(e.desc, words, players)}</td><td class="n">${f ? gainHtml(f) : '—'}</td><td class="n">${e.cost > 0 ? num(e.cost) : w('free')}</td>`
            + `<td class="n">${Number.isFinite(e.payback?.v) ? esc(paybackText(e.payback.v, t, true)) : '—'}</td><td>${reason(e)}</td></tr>`;
    };
    return `${head}${list.unfinished ? `<p class="dim">${w('half')}</p>` : ''}<table><thead><tr><th>${w('change')}</th><th class="n">${w('gain')}</th><th class="n">${w('costCol')}</th><th class="n">${w('payback')}</th><th>${w('why')}</th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table>`;
}

const CSS = `:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#1b1d21;color:#e8eaed;font:14px/1.5 "Segoe UI",system-ui,sans-serif;padding:16px 24px 32px}
.top{display:flex;align-items:baseline;gap:16px;flex-wrap:wrap;margin-bottom:16px}h1{font-size:21px;margin:0}#pick{margin-left:auto;max-width:460px}
select{background:#24272c;color:#e8eaed;border:1px solid #4a4f57;border-radius:5px;padding:3px 8px;font:inherit}.dim{color:#9aa0a8}#sub{color:#8fa3bd}
.row{display:flex;gap:44px;align-items:flex-start;margin-bottom:28px}.row.on{padding-left:44px}.from{color:#9aa0a8;font-size:13px;margin:0 0 6px}
.col{flex:0 0 var(--w);width:var(--w);min-width:0}.col header{display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:15px}.col header .dim{font-size:13px}
.node{position:relative}.node+.node{padding-top:26px}.card{position:relative;border:1.5px solid #6b717a;border-radius:7px;background:#24272c;padding:8px 12px;min-height:74px;overflow-wrap:anywhere}
.card.taken{border:2px solid #4cc38a}.card.taken .what{font-weight:600}.card.weighed{border-color:#6b9bea}.card.close{border-style:dashed;border-color:#5a6068;color:#b3b8bf}.card .dim,.whole{font-size:13px}
.whole{border-top:1px solid #3a3f46;margin-top:5px;padding-top:5px;color:#b3b8bf}.whole>span:first-child{color:#e8eaed}
.whatif-gain{color:#5fce98}.whatif-loss{color:#ef7d7d}.whatif-pm,.whatif-dim{color:#9aa0a8}
.col[data-step]{--line:#5a6068}.col[data-status=deciding],.col[data-status=checking],.col[data-status=stopped]{--line:#6b9bea}
.col[data-step] .card::before{content:"";position:absolute;top:36px;right:100%;width:22px;border-top:1.5px solid var(--line)}.col[data-step] header+.node .card::before{width:45px}.col[data-step] .card.taken::before{border-top:2px solid #4cc38a}
.col[data-step] .node::before,.col[data-step] .node::after{position:absolute;left:-22px;border-left:1.5px solid var(--line)}
.col[data-step] .node+.node::before{content:"";top:0;height:63px}.col[data-step] .node:has(+.node)::after{content:"";top:37px;bottom:0}
.counts{padding:6px 0 0 12px;font-size:13px}.ruled{background:none;border:0;color:#b3b8bf;font:inherit;font-size:13px;padding:2px 0;cursor:pointer}.ruled:hover,.ruled:focus-visible{color:#fff;text-decoration:underline}
.ruled[data-list]::before{content:"▸ "}.ruled[aria-expanded=true]::before{content:"▾ "}
.list{border:1px solid #3a3f46;border-radius:7px;background:#202327;padding:10px 14px;margin:-12px 0 28px}.list-head{display:flex;justify-content:space-between}.list p{margin:6px 0}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:4px 18px 4px 0;border-top:1px solid #31353b;vertical-align:top;overflow-wrap:anywhere}thead th{border:0;color:#9aa0a8;font-weight:400}th.n,td.n{text-align:right;white-space:nowrap}
.legend{border:1px solid #3a3f46;border-radius:7px;background:#202327;padding:10px 18px;display:grid;grid-template-columns:auto auto 1fr;gap:6px 14px;align-items:center}
.legend i{width:30px;height:18px;border:2px solid #4cc38a;border-radius:5px}.legend i.b{border-color:#6b9bea}.legend i.d{border:1.5px dashed #5a6068}.legend i.x{border:0;font-style:normal;text-align:right}.legend i.x::before{content:"▸"}.legend p{grid-column:1/-1;margin:4px 0 0;color:#9aa0a8}`;

// The page's script: it asks for the tree, places its columns in rows as wide as the window (the page scrolls one way only, down), and asks again while the search goes on.
const SCRIPT = `const W=JSON.parse(document.getElementById('w').textContent),$=(id)=>document.getElementById(id),q=new URLSearchParams(location.search),GAP=44,MIN=290,MAX=460;
let all=[],seen='',id=q.get('id'),tree=null,v='',open=null,list='',timer=0,turn=0,width=0;
const get=async(p)=>{const r=await fetch('/branches/'+p);if(!r.ok)throw new Error(r.status);return r.json();};
const args=()=>'id='+encodeURIComponent(id)+'&lng='+W.lng;
function draw(){
  if(!tree)return;
  const cols=[tree.root,...tree.columns],full=$('tree').clientWidth;let html='',at=0;
  while(at<cols.length){
    const on=at>0,room=full-(on?GAP:0),per=Math.max(1,Math.floor((room+GAP)/(MIN+GAP))),w=Math.min(MAX,Math.floor((room-GAP*(per-1))/per)),first=at-1;
    if(on)html+='<p class="from">↳ '+W.from.replace('{x}',tree.names[at-2]??W.setup)+'</p>';
    html+='<div class="row'+(on?' on':'')+'" style="--w:'+w+'px">'+cols.slice(at,at+per).join('')+'</div>';
    if(open!==null&&open>=first&&open<first+per)html+='<div class="list">'+list+'</div>';
    at+=per;
  }
  $('tree').innerHTML=html;
  for(const b of document.querySelectorAll('[data-list]'))b.setAttribute('aria-expanded',String(Number(b.dataset.list)===open));
}
async function loadList(){if(open===null)return;const mine=open,r=await get('step?'+args()+'&step='+mine);if(mine===open)list=r.html;}
async function poll(){
  clearTimeout(timer);const mine=++turn;let wait=5000;
  try{
    const r=await get('tree?'+args()+'&v='+encodeURIComponent(v));if(mine!==turn)return;
    $('sub').textContent=r.sub;
    if(r.state!==seen){await fill();if(mine!==turn)return;seen=r.state;}
    if(!r.same){v=r.v;tree=r;await loadList();if(mine!==turn)return;draw();}
    if(r.state==='running')wait=2000;
  }catch{if(mine!==turn)return;$('sub').textContent=W.gone;}
  timer=setTimeout(poll,wait);
}
const stateOf=()=>all.find((s)=>s.id===id)?.state;
async function fill(){
  all=await get('list');if(!all.length)return;
  if(!all.some((s)=>s.id===id)){if(tree)return;id=all[0].id;}
  $('pick').replaceChildren(...all.map((s)=>new Option([s.when?new Date(s.when).toLocaleString(W.lng,{dateStyle:'medium',timeStyle:'short'}):'',W[s.state],s.players.join(', ')].filter(Boolean).join(' · '),s.id,false,s.id===id)));
}
async function start(){
  try{await fill();}catch{$('sub').textContent=W.gone;setTimeout(start,5000);return;}
  if(!all.length){$('sub').textContent=W.none;setTimeout(start,5000);return;}
  seen=stateOf();poll();
}
$('pick').onchange=(e)=>{id=e.target.value;seen=stateOf();v='';open=null;list='';q.set('id',id);history.replaceState(null,'','?'+q);poll();};
$('lng').onchange=(e)=>{if(id)q.set('id',id);q.set('lng',e.target.value);location.search=q;};
$('tree').onclick=async(e)=>{const b=e.target.closest('.ruled');if(!b)return;const s=b.dataset.list===undefined?null:Number(b.dataset.list);open=s===open?null:s;list='';await loadList().catch(()=>{});draw();};
new ResizeObserver(()=>{const w=$('tree').clientWidth;if(w!==width){width=w;draw();}}).observe($('tree'));start();`;

export function pageHtml({ w, lng }) {
    const client = { lng, ...Object.fromEntries(['from', 'setup', 'gone', 'none', 'running', 'done', 'stopped'].map((k) => [k, WORDS[lng][k]])) };
    const line = (cls, k) => `<i class="${cls}"></i><b>${w(k + 'Name')}</b><span>${w(k)}</span>`;
    return `<!doctype html><html lang="${lng}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${w('title')}</title><style>${CSS}</style></head><body>
<div class="top"><h1>${w('title')}</h1><span id="sub">${w('loading')}</span><select id="pick" aria-label="${w('pick')}"></select><select id="lng" aria-label="Language">${Object.entries(LANGUAGES).map(([k, name]) => `<option value="${k}"${k === lng ? ' selected' : ''}>${name}</option>`).join('')}</select></div>
<div id="tree"></div><div class="legend">${line('g', 'green')}${line('b', 'blue')}${line('d', 'dashed')}${line('x', 'out')}<p>${w('margin')}</p></div>
<script type="application/json" id="w">${JSON.stringify(client)}</script><script>${SCRIPT}</script></body></html>`;
}
