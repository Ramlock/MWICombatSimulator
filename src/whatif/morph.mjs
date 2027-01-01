// The window's live boxes (the progress rows, the search rounds) are redrawn at every status poll. Replacing their nodes, or moving a kept node out
// of the document and back, drops the hover of whatever is under the pointer: a button then shows its plain look until the browser's next hover update
// and fades back in through its transition (the stage button flicker), and a help mark's tooltip blinks. So the redraw is made in place: the new
// markup is parsed apart and compared with the box, node by node at the same place; a node of the same kind (the same tag, or text) is kept and only
// its changed attributes and text are written; only a node that differs is replaced. A control whose markup did not change is not touched at all,
// and one whose state changed (disabled, its label, its classes) shows the change at once, in the same node.

// Two marks: a node with data-morph-key is matched by its key and not by its place, so one that comes or goes (the open part under a row of Search progress) leaves the nodes around it alone;
// the children of a node with data-morph-own are the window's own (a chart, its list) and are never touched.

// Brings `box`'s children to the markup `html`.
export function morphInto(box, html) {
    const tpl = box.ownerDocument.createElement('template');
    tpl.innerHTML = html;
    morphChildren(box, tpl.content);
}

const keyOf = (node) => node?.dataset?.morphKey;
function morphChildren(old, neu) {
    const b = [...neu.childNodes], keys = new Set(b.map(keyOf).filter((k) => k !== undefined));
    for (const o of [...old.childNodes]) if (keyOf(o) !== undefined && !keys.has(keyOf(o))) o.remove();
    let o = old.firstChild;
    for (const n of b) {
        const key = keyOf(n);
        if (key !== keyOf(o)) {
            const own = key === undefined ? null : [...old.childNodes].find((x) => keyOf(x) === key);
            if (!own) { old.insertBefore(n, o); continue; }
            while (o !== own) { const next = o.nextSibling; o.remove(); o = next; } // what stood before it is gone from the new markup
        }
        if (!o) { old.appendChild(n); continue; }
        const next = o.nextSibling;
        if (o.nodeType === n.nodeType && o.nodeName === n.nodeName) morphNode(o, n); else old.replaceChild(n, o);
        o = next;
    }
    while (o) { const next = o.nextSibling; o.remove(); o = next; }
}

function morphNode(o, n) {
    if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    if (!n.hasAttribute('data-morph-own')) morphChildren(o, n);
}
