// /world: every tree on the map, so anyone can find a stranger's tree and leave them something.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type GlobeTree, type TreeData } from './api';
import { Globe } from './globe/Globe';
import { sound } from './audio';

const ic = (d: string) => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: d }} />;
const I = {
  gift: ic('<rect x="3.5" y="9" width="17" height="11" rx="1.5" /><path d="M2.5 9h19M12 9v11" /><path d="M12 9c-1.5-3.5-6-4-6-1.5S10 9 12 9zm0 0c1.5-3.5 6-4 6-1.5S14 9 12 9z" />'),
  tree: ic('<path d="M12 2.8l4.5 6h-2.6l4.1 5.4h-2.8l3.8 5H5l3.8-5H6l4.1-5.4H7.5z" /><path d="M12 19.2v2" />'),
  dice: ic('<rect x="4" y="4" width="16" height="16" rx="3.5" /><circle cx="9" cy="9" r="1.1" fill="currentColor" /><circle cx="15" cy="15" r="1.1" fill="currentColor" /><circle cx="15" cy="9" r="1.1" fill="currentColor" /><circle cx="9" cy="15" r="1.1" fill="currentColor" />'),
};
const possessive = (n: string) => (/s$/i.test(n) ? `${n}’` : `${n}’s`);
const giftsText = (n: number) => (n === 0 ? 'No gifts yet' : n === 1 ? '1 gift' : `${n} gifts`);

export function WorldMap(props: { go: (p: string) => void; mine: string | null; flash: (t: string) => void; onReady?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const globe = useRef<Globe | null>(null);
  const [trees, setTrees] = useState<GlobeTree[] | null>(null);
  const [totals, setTotals] = useState({ trees: 0, gifts: 0 });
  const [picked, setPicked] = useState<GlobeTree | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!canvas.current) return;
    let g: Globe;
    try { g = new Globe(canvas.current); } catch { setFailed(true); props.onReady?.(); return; }
    globe.current = g;
    if (import.meta.env.DEV) (window as unknown as { __globe: Globe }).__globe = g;
    g.ready.then(() => requestAnimationFrame(() => { setOn(true); props.onReady?.(); }), () => { setOn(true); props.onReady?.(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { g.dispose(); globe.current = null; };
  }, []);

  useEffect(() => {
    let alive = true;
    const pull = () => api.globe().then((r) => {
      if (!alive) return;
      setTrees(r.trees); setTotals(r.totals);
      globe.current?.setPins(r.trees.map((t) => ({ slug: t.slug, lat: t.lat, lon: t.lon, gifts: t.gifts, given: t.given })));
    }).catch(() => alive && setTrees((t) => t ?? []));
    void pull();
    const i = setInterval(() => document.visibilityState === 'visible' && void pull(), 30000);
    return () => { alive = false; clearInterval(i); };
  }, []);

  const bySlug = useMemo(() => new Map((trees ?? []).map((t) => [t.slug, t])), [trees]);
  const others = useMemo(() => (trees ?? []).filter((t) => t.slug !== props.mine), [trees, props.mine]);
  const score = (t: GlobeTree) => t.given * 2 - t.gifts;
  const waiting = useMemo(() => [...others].sort((a, b) => score(b) - score(a) || b.at - a.at).slice(0, 6), [others]);

  const pick = (t: GlobeTree | null, fly = false) => {
    setPicked(t);
    globe.current?.setHot(t?.slug ?? null);
    if (t) { sound.tick(); if (fly) globe.current?.flyTo(t.lat, t.lon); }
  };

  useEffect(() => {
    const g = globe.current;
    if (!g) return;
    g.events.pick = (s) => pick(s ? bySlug.get(s) ?? null : null);
    g.events.hover = (s) => setHover(s);
  });

  // a stranger, picked at random: the fewer gifts they have and the more they've given, the likelier
  const surprise = () => {
    if (!others.length) return;
    const w = others.map((t) => (1 + t.given) / (1 + t.gifts));
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    pick(others[Math.max(0, w.findIndex((x) => (r -= x) <= 0))] ?? others[0], true);
  };

  const hovered = hover && hover !== picked?.slug ? bySlug.get(hover) : null;

  return (
    <div className={`worldmap ${on ? 'is-on' : ''}`}>
      {!failed && <canvas ref={canvas} className="worldmap__globe" aria-label="The Earth at night with a lit tree for every person on the map. Drag to turn it." />}

      <div className="worldmap__head">
        <p className="eyebrow">Trees around the world</p>
        <h2>Give to a stranger.<br />The more you give, the brighter you shine.</h2>
        <p className="small">
          {trees == null ? 'Finding trees…' : <><b>{totals.trees.toLocaleString()}</b> {totals.trees === 1 ? 'tree' : 'trees'} planted · <b>{totals.gifts.toLocaleString()}</b> {totals.gifts === 1 ? 'gift' : 'gifts'} waiting under them</>}
        </p>
      </div>

      {hovered && <div className="worldmap__hover">{possessive(hovered.name)} tree{hovered.place ? ` · ${hovered.place}` : ''}</div>}

      <div className="dock dock--map">
        {picked ? (
          <div className="panel mapcard" key={picked.slug}>
            <button className="mapcard__x" onClick={() => pick(null)} aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
            <p className="eyebrow">{picked.place || 'Somewhere on Earth'}</p>
            <h3>{possessive(picked.name)} tree</h3>
            <p className="small">{giftsText(picked.gifts)}{picked.gifts === 0 ? '. Be the first.' : ' under it so far.'}</p>
            {picked.given > 0 && <p className="mapcard__given">✦ Has gifted {picked.given} {picked.given === 1 ? 'stranger' : 'strangers'}</p>}
            <div className="mapcard__row">
              {picked.slug === props.mine
                ? <button className="cta" onClick={() => props.go(`/t/${picked.slug}`)}>{I.tree}<span>That’s your tree</span></button>
                : <button className="cta" onClick={() => props.go(`/t/${picked.slug}?gift`)}>{I.gift}<span>Leave {picked.name} a gift</span></button>}
              <button className="btn2" onClick={() => props.go(`/t/${picked.slug}`)}>{I.tree}<span>Visit</span></button>
            </div>
          </div>
        ) : (
          <section className="panel panel--map">
            <button className="cta" onClick={surprise} disabled={!others.length}>{I.dice}<span>Gift a stranger</span></button>
            {waiting.length > 0 && (
              <div className="waiting">
                <p className="panel__label">Waiting under their trees <span>✦ gives to others</span></p>
                <ul>
                  {waiting.map((t) => (
                    <li key={t.slug}>
                      <button onClick={() => pick(t, true)}>
                        <span className="waiting__name">{t.given > 0 && <i className="waiting__star" title={`Has gifted ${t.given}`}>✦</i>}{t.name}</span>
                        <span className="waiting__where">{t.place || 'Somewhere'}</span>
                        <span className="waiting__n">{t.gifts} {I.gift}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {trees != null && others.length === 0 && <p className="panel__hint">No one else is on the map yet. Plant yours and share it: you could be the first light.</p>}
            <div className="panel__foot">
              {props.mine
                ? <button className="chip" onClick={() => props.go(`/t/${props.mine}`)}>{I.tree}<span>My tree</span></button>
                : <button className="chip" onClick={() => props.go('/')}>{I.tree}<span>Plant your own</span></button>}
              <span className="panel__note">Drag to turn the Earth</span>
            </div>
          </section>
        )}
      </div>
      {failed && <p className="nogl">Your browser blocked 3D, but you can still pick a tree from the list.</p>}
    </div>
  );
}

/** owner: show or hide this tree on the world map */
export function MapToggle(props: { slug: string; data: TreeData; flash: (t: string) => void; onChange: (o: { globe: boolean; place: string | null }) => void; go: (p: string) => void }) {
  const [busy, setBusy] = useState(false);
  const o = props.data.owner!;
  const flip = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.setGlobe(props.slug, !o.globe);
      props.onChange(r);
      props.flash(r.globe ? `Your tree is on the world map${r.place ? ` near ${r.place}` : ''}. Strangers can gift you now.` : 'Your tree is off the world map. Only people with your link can find it.');
    } catch (e) { props.flash((e as Error).message); }
    setBusy(false);
  };
  return (
    <label className={`switch switch--row ${busy ? 'is-busy' : ''}`}>
      <input type="checkbox" checked={o.globe} onChange={flip} disabled={busy} />
      <span className="switch__track" aria-hidden><i /></span>
      <span className="switch__text">
        <b>On the world map</b>
        <small>{o.globe ? (o.place ? `Showing near ${o.place}` : 'Strangers can find you') : 'Off: only people with your link find it'}</small>
      </span>
      {o.globe && <a className="switch__link" href="/world" onClick={(e) => { e.preventDefault(); props.go('/world'); }}>View</a>}
    </label>
  );
}
