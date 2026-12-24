// The globe: real NASA imagery, photo pins that slide apart, and one small vehicle on the lit trip's real route.
// Plain three.js and DOM, driven by Globe.tsx. Loaded only in the browser.
import { geoArea, geoCentroid } from 'd3-geo';
import type { Feature, FeatureCollection, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import * as T from 'three';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { Look } from '@/lib/look';
import type { TripRoute } from '@/lib/route';
import type { Mode } from '@/lib/types';

export interface GlobeTrip {
  key: string;
  name: string;
  /** what the pin says after the name, like "≈€147" */
  price: string;
  lat: number;
  lon: number;
  photo?: string;
  mode: Mode;
  route: TripRoute;
  /** just outside your settings: a gray dot, never a photo */
  dim?: boolean;
}
export interface GlobeHome { label: string; lat: number; lon: number }
interface Events { hot: (key: string | null) => void; pick: (key: string) => void }

const RAD = Math.PI / 180;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const ease = (f: number) => f * f * (3 - 2 * f);
const wrap = (l: number) => ((((l + 180) % 360) + 360) % 360) - 180;

function ll(lat: number, lon: number, r = 1) {
  const p = (lon + 180) * RAD;
  const t = (90 - lat) * RAD;
  return new T.Vector3(-r * Math.cos(p) * Math.sin(t), r * Math.cos(t), r * Math.sin(p) * Math.sin(t));
}

const VERT = `varying vec2 v;varying vec3 n,w;
void main(){v=uv;n=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.);w=normalize(-p.xyz);gl_Position=projectionMatrix*p;}`;
// a world picture, with sharper ones blended in over Europe and Italy
const FRAG = `uniform sampler2D day,night,eday,enight,iday,inight;uniform float dark,eu,it;varying vec2 v;varying vec3 n,w;
void main(){vec3 d=texture2D(day,v).rgb,k=texture2D(night,v).rgb;vec2 g=vec2(v.x*360.-180.,v.y*180.-90.);
vec2 e=(g-vec2(-15.,30.))/vec2(50.,32.),f=smoothstep(0.,.06,e)*smoothstep(0.,.06,1.-e),c=clamp(e,0.,1.);float a=f.x*f.y*eu;d=mix(d,texture2D(eday,c).rgb,a);k=mix(k,texture2D(enight,c).rgb,a);
e=(g-vec2(5.,36.))/vec2(18.,16.);f=smoothstep(0.,.05,e)*smoothstep(0.,.05,1.-e);c=clamp(e,0.,1.);a=f.x*f.y*it;d=mix(d,texture2D(iday,c).rgb,a);k=mix(k,texture2D(inight,c).rgb,a);
vec3 dd=pow(d,vec3(.66))*1.1;float l=dot(dd,vec3(.3,.6,.1));dd=mix(vec3(l),dd,1.12);vec3 nn=pow(k,vec3(1.1))*1.5+d*vec3(.14,.2,.4);
vec3 o=mix(dd,nn,dark);float r=pow(1.-max(dot(n,w),0.),3.5);o+=r*mix(vec3(.5,.72,.95),vec3(.12,.28,.65),dark);gl_FragColor=vec4(o,1.);}`;

type Tex = 'day' | 'night' | 'eday' | 'enight' | 'iday' | 'inight';
const FILES: Record<Tex, string> = { day: 'w-day', night: 'w-night', eday: 'eu-day', enight: 'eu-night', iday: 'it-day', inight: 'it-night' };
const DARK: Record<Look, number> = { light: 0, dusk: 0.5, dark: 1 };

interface Packed { p: string; n: string; c: string; i: string; s: number }
const PARTS: Record<Mode, string[]> = {
  train: ['train1', 'train2', 'train3'], bus: ['bus'], flight: ['plane'], ferry: ['ship'], rideshare: ['van'], drive: ['car'],
};

function bytes(s: string) {
  const b = atob(s);
  const q = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) q[i] = b.charCodeAt(i);
  return q;
}
function unpack(m: Packed): T.BufferGeometry {
  const g = new T.BufferGeometry();
  const raw = bytes(m.c);
  const col = new Float32Array(raw.length);
  const c = new T.Color();
  for (let i = 0; i < raw.length; i += 3) {
    c.setRGB(raw[i] / 255, raw[i + 1] / 255, raw[i + 2] / 255, T.SRGBColorSpace);
    col.set([c.r, c.g, c.b], i);
  }
  g.setAttribute('position', new T.BufferAttribute(Float32Array.from(new Int16Array(bytes(m.p).buffer), (v) => v * m.s), 3));
  g.setAttribute('normal', new T.BufferAttribute(new Int8Array(bytes(m.n).buffer), 3, true));
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(m.i).buffer), 1));
  g.computeBoundingBox();
  const b = g.boundingBox!;
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  return g;
}

interface Item {
  t: GlobeTrip; p: T.Vector3; w: number; order: number;
  pts: T.Vector3[]; at: number[]; len: number;
  pin: HTMLButtonElement; thin: SVGElement; tie: SVGElement; dot: SVGElement;
  tx: number; ty: number; sx: number; sy: number; ox: number; oy: number; px: number; py: number; seen: boolean;
  /** has room for its photo */
  big: boolean;
}

export interface GlobeHandle {
  setTrips(trips: GlobeTrip[], homes: GlobeHome[]): void;
  light(key: string | null, move?: boolean): void;
  look(l: Look): void;
  zoom(f: number): void;
  whole(): void;
  /** fly down to a place; resolves with where it is on screen */
  dive(key: string): Promise<{ x: number; y: number }>;
  /** back up to where you were */
  surface(): void;
  dispose(): void;
}

export function createGlobe(box: HTMLElement, on: Events, startLook: Look): GlobeHandle {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const phone = () => innerWidth <= 900;
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
    const e = document.createElement(tag);
    e.className = cls;
    box.append(e);
    return e;
  };
  const cv = add('canvas', 'g-earth');
  const namesBox = add('div', 'g-names');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'g-lines');
  svg.setAttribute('aria-hidden', 'true');
  box.append(svg);
  const el = (n: string, c = '') => {
    const e = document.createElementNS(NS, n);
    if (c) e.setAttribute('class', c);
    svg.append(e);
    return e;
  };
  const cv2 = add('canvas', 'g-vehicles');
  const homesBox = add('div', 'g-homes');
  const pinsBox = add('div', 'g-pins');
  cv.setAttribute('aria-hidden', 'true');
  cv2.setAttribute('aria-hidden', 'true');

  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  const R2 = new T.WebGLRenderer({ canvas: cv2, antialias: true, alpha: true });
  for (const r of [R, R2]) r.setPixelRatio(Math.min(devicePixelRatio, 2));
  const sc = new T.Scene();
  const sv = new T.Scene();
  const cam = new T.PerspectiveCamera(34, 1, 0.005, 40);
  const probe = cam.clone();
  const blank = new T.DataTexture(new Uint8Array([20, 60, 110, 255]), 1, 1);
  blank.needsUpdate = true;
  const u = {
    day: { value: blank as T.Texture }, night: { value: blank as T.Texture }, eday: { value: blank as T.Texture },
    enight: { value: blank as T.Texture }, iday: { value: blank as T.Texture }, inight: { value: blank as T.Texture },
    eu: { value: 0 }, it: { value: 0 }, dark: { value: DARK[startLook] },
  };
  sc.add(new T.Mesh(new T.SphereGeometry(1, 160, 120), new T.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG })));

  let gone = false;
  const loader = new T.TextureLoader();
  const load = (k: Tex) =>
    new Promise<void>((ok) => {
      if (u[k].value !== blank) return ok();
      loader.load(`/globe/${FILES[k]}.webp`, (tex) => {
        if (gone) { tex.dispose(); return; }
        let use: T.Texture = tex;
        const im = tex.image as HTMLImageElement;
        if (phone() && im.width > 2048) {
          const c = document.createElement('canvas');
          c.width = 2048;
          c.height = Math.round((im.height * 2048) / im.width);
          c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
          tex.dispose();
          use = new T.CanvasTexture(c);
        }
        use.anisotropy = 8;
        u[k].value = use;
        ok();
      }, undefined, () => ok());
    });
  const loadNight = () => { void load('night'); void load('enight'); void load('inight'); };

  sv.add(new T.HemisphereLight(0xffffff, 0xc8c0b8, 2.2));
  const sun = new T.DirectionalLight(0xffffff, 2.4);
  sv.add(sun);
  const toy = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const cars = new Map<Mode, T.Group>();
  const shade = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ color: 0x04101c, transparent: true, opacity: 0.22, depthWrite: false }));
  shade.visible = false;
  sv.add(shade);

  /* ---- camera ---- */
  let W = 1, H = 1;
  let items: Item[] = [];
  let homes: { h: GlobeHome; p: T.Vector3; el: HTMLElement; dot: SVGElement }[] = [];
  let hot: Item | null = null;
  let touched = false;
  let settled = false; // the opening zoom has finished
  let under: { view: View; touched: boolean } | null = null;
  interface View { lat: number; lon: number; d: number; tilt: number }
  const view: View = { lat: 30, lon: -25, d: 4.2, tilt: 0 };
  const want: View = { ...view };
  const tiltFor = (d: number) => clamp(9 - (d - 1.3) * 8, 0, 8) * clamp((d - 1) / 0.35);
  /** how close you can get before the imagery turns to mush */
  const floor = (lat: number, lon: number) =>
    lon > 5 && lon < 23 && lat > 36 && lat < 52 ? 1.068 : lon > -15 && lon < 35 && lat > 30 && lat < 62 ? 1.14 : 1.4;
  const go = (o: View) => Object.assign(want, o, { lon: wrap(o.lon) });
  const place = (c: T.PerspectiveCamera, o: View) => {
    c.position.copy(ll(Math.max(-89, o.lat - o.tilt), o.lon, o.d));
    c.up.set(0, 1, 0);
    c.lookAt(ll(o.lat, o.lon));
    c.updateMatrixWorld();
  };
  const V = new T.Vector3();
  /** the closest view that keeps every point on screen with room for its pin */
  const frameAll = (pts: T.Vector3[], far = 3.4): View => {
    const mid = pts.reduce((a, p) => a.add(p), new T.Vector3()).normalize();
    let lat = Math.asin(clamp(mid.y, -1, 1)) / RAD;
    let lon = wrap(Math.atan2(mid.z, -mid.x) / RAD - 180);
    probe.aspect = cam.aspect;
    probe.updateProjectionMatrix();
    const px = phone() ? 34 : 74;
    const [l, r, t, b] = [px, px, phone() ? 34 : 60, phone() ? 46 : 84];
    let d = far;
    for (let pass = 0; pass < 3; pass++) {
      let lo = floor(lat, lon), hi = far;
      const spread = (dd: number) => {
        place(probe, { lat, lon, d: dd, tilt: tiltFor(dd) });
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, hidden = false;
        for (const p of pts) {
          if (p.dot(probe.position) < 1.03) hidden = true;
          V.copy(p).project(probe);
          const x = ((V.x + 1) / 2) * W, y = ((1 - V.y) / 2) * H;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        return { x0, x1, y0, y1, hidden };
      };
      for (let i = 0; i < 14; i++) {
        const m = (lo + hi) / 2;
        const s = spread(m);
        if (s.hidden || s.x1 - s.x0 > W - l - r || s.y1 - s.y0 > H - t - b) lo = m; else hi = m;
      }
      d = hi;
      // slide so what's framed sits in the middle
      const s = spread(d);
      if (s.hidden || pass === 2) break;
      const per = ((d - 1) * 35) / H;
      lon = wrap(lon + (((s.x0 + s.x1) / 2 - (l + W - r) / 2) * per) / Math.max(0.3, Math.cos(lat * RAD)));
      lat = clamp(lat - ((s.y0 + s.y1) / 2 - (t + H - b) / 2) * per, -70, 78);
    }
    return { lat, lon, d, tilt: tiltFor(d) };
  };
  const everything = (): View => {
    const pts = [...homes.map((h) => h.p), ...items.filter((x) => !x.t.dim).map((x) => x.p)];
    if (!pts.length) return { lat: 34, lon: 12, d: 2.9, tilt: 0 };
    if (pts.length === 1) return { lat: homes[0]?.h.lat ?? 30, lon: homes[0]?.h.lon ?? 0, d: 1.6, tilt: 6 };
    return frameAll(pts);
  };
  const around = (x: Item): View => {
    const step = Math.max(1, Math.floor(x.pts.length / 24));
    const all = everything();
    const v = frameAll([...x.pts.filter((_, i) => i % step === 0).map((p) => p.clone().normalize()), x.p]);
    return v.d > all.d - 0.02 ? all : { ...v, d: 1 + (v.d - 1) * 1.12 };
  };
  const scr = (p: T.Vector3): [number, number] => {
    V.copy(p).project(cam);
    return [((V.x + 1) / 2) * W, ((1 - V.y) / 2) * H];
  };
  const front = (p: T.Vector3) => p.dot(cam.position) > 1.002;
  const fit = () => {
    W = Math.max(1, box.clientWidth);
    H = Math.max(1, box.clientHeight);
    R.setSize(W, H, false);
    R2.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  };

  /* ---- one place lit at a time ---- */
  const touches = new Map<number, [number, number]>();
  let pinch = 0;
  let dragged = false;
  let from: [number, number] = [0, 0];
  let rest: ReturnType<typeof setTimeout> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const light = (key: string | null, move = true) => {
    const x = items.find((i) => i.t.key === key) ?? null;
    clearTimeout(timer);
    if (hot !== x) {
      hot?.pin.classList.remove('on');
      hot = x;
      hot?.pin.classList.add('on');
      sortPins();
    }
    if (move && !under) {
      touched = false;
      timer = setTimeout(() => { if (!under && !touched) go(x ? around(x) : everything()); }, x ? 320 : 600);
    }
  };
  /** The best few get a photo, as long as it can sit by its real spot. The rest are dots until you zoom in. */
  const choosePins = () => {
    const room = phone() ? 9 : 14;
    const kept: Item[] = [];
    let changed = false;
    for (const x of [...items].sort((a, b) => a.order - b.order)) {
      let big = !x.t.dim && kept.length < room && front(x.p) && x.tx > -40 && x.tx < W + 40 && x.ty > -40 && x.ty < H + 40;
      // a pin that's already out needs less room to stay, so nothing blinks at the edge
      const ease = x.big ? 0.82 : 1;
      if (big) {
        big = !kept.some((o) => Math.abs(o.tx - x.tx) < (phone() ? 30 : ((o.w + x.w) / 2) * 0.88) * ease && Math.abs(o.ty - x.ty) < (phone() ? 30 : 72) * ease)
          && !homes.some((h) => { const [a, b] = scr(h.p); return Math.hypot(a - x.tx, b - x.ty) < (phone() ? 16 : 52) * ease; });
      }
      if (big) kept.push(x);
      if (big !== x.big) { x.big = big; changed = true; }
    }
    if (changed) sortPins();
  };
  function sortPins() {
    for (const x of items) {
      const photo = x === hot || x.big;
      x.pin.classList.toggle('mini', !photo);
      const im = x.pin.querySelector('img');
      if (photo && im && !im.src && x.t.photo) im.src = x.t.photo;
    }
  }

  /* ---- country names, biggest first, only where there's room ---- */
  let names: { e: HTMLElement; p: T.Vector3; size: number }[] = [];
  const buildMap = (topo: Topology<{ countries: GeometryCollection<{ name: string }> }>) => {
    const line = mesh(topo, topo.objects.countries, (a, b) => a !== b) as MultiLineString;
    const pos: number[] = [];
    for (const l of line.coordinates) for (let i = 1; i < l.length; i++) pos.push(...ll(l[i - 1][1], l[i - 1][0], 1.0006), ...ll(l[i][1], l[i][0], 1.0006));
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    sc.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })));
    const all = feature(topo, topo.objects.countries) as FeatureCollection<Polygon | MultiPolygon, { name: string }>;
    names = all.features
      .map((f) => {
        // name the largest piece, so France isn't labeled in the Atlantic
        const rings = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        let best: Feature<Polygon> | null = null;
        let size = 0;
        for (const r of rings) {
          const one: Feature<Polygon> = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: r } };
          const a = geoArea(one);
          if (a > size) { size = a; best = one; }
        }
        if (!best) return null;
        const [lon, lat] = geoCentroid(best);
        const e = document.createElement('span');
        e.textContent = f.properties.name;
        namesBox.append(e);
        return { e, p: ll(lat, lon), size: Math.sqrt(size) };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => b.size - a.size);
  };

  /* ---- trips ---- */
  const lit2 = el('path', 'b');
  const lit = el('path', 'd');
  const shapeItem = (x: Item) => {
    x.pts = x.t.route.pts.map(([lon, lat], i) => ll(lat, lon, 1.0005 + x.t.route.lift[i]));
    x.at = [0];
    for (let i = 1; i < x.pts.length; i++) x.at.push(x.at[i - 1] + x.pts[i].distanceTo(x.pts[i - 1]));
    x.len = x.at[x.at.length - 1] || 1e-6;
  };
  const setTrips = (trips: GlobeTrip[], hs: GlobeHome[]) => {
    const old = new Map(items.map((x) => [x.t.key, x]));
    const homeWas = homes.map((h) => h.h.label).join();
    const were = new Set(items.map((x) => x.t.name));
    items = trips.map((t, order) => {
      let x = old.get(t.key);
      old.delete(t.key);
      if (!x) {
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.tabIndex = -1; // the list beside the map has the same trips in reading order
        pin.className = 'g-pin mini';
        const i = document.createElement('i');
        if (t.photo) {
          const im = document.createElement('img');
          im.alt = '';
          im.draggable = false; // or the browser drags the photo and not the map
          im.referrerPolicy = 'no-referrer';
          i.append(im);
        }
        const label = document.createElement('span');
        label.append(t.name, document.createElement('b'));
        pin.append(i, label);
        pinsBox.append(pin);
        const thin = document.createElementNS(NS, 'path');
        thin.setAttribute('class', 'a');
        svg.insertBefore(thin, lit2);
        const dot = el('circle');
        dot.setAttribute('r', '3.5');
        const made: Item = {
          t, p: ll(t.lat, t.lon), w: 0, order, pts: [], at: [], len: 0, pin, thin, tie: el('line'), dot,
          tx: 0, ty: 0, sx: 0, sy: 0, ox: 0, oy: 0, px: 0, py: 0, seen: false, big: false,
        };
        pin.onclick = () => { if (!dragged) on.pick(made.t.key); };
        // light it once the pointer rests there, not on the way past
        pin.onpointerenter = (e) => {
          if (e.pointerType !== 'mouse' || touches.size) return;
          clearTimeout(rest);
          rest = setTimeout(() => { if (!touches.size) on.hot(made.t.key); }, 130);
        };
        pin.onpointerleave = () => clearTimeout(rest);
        x = made;
        shapeItem(x);
      } else if (x.t.route !== t.route) {
        x.t = t;
        shapeItem(x);
      }
      x.t = t;
      x.order = order;
      x.w = Math.max(62, (t.name.length + t.price.length) * 7.4 + 22);
      x.pin.querySelector('b')!.textContent = t.price;
      x.pin.setAttribute('aria-label', `${t.name}, ${t.price}`);
      x.pin.classList.toggle('dim', !!t.dim);
      x.thin.setAttribute('class', t.dim ? 'a dim' : 'a');
      return x;
    });
    for (const x of old.values()) { x.pin.remove(); x.thin.remove(); x.tie.remove(); x.dot.remove(); if (hot === x) hot = null; }
    for (const h of homes) { h.el.remove(); h.dot.remove(); }
    homes = hs.map((h) => {
      const e = document.createElement('div');
      const s = document.createElement('span');
      s.textContent = h.label;
      e.append(s);
      homesBox.append(e);
      const dot = el('circle');
      dot.setAttribute('r', '6.5');
      return { h, p: ll(h.lat, h.lon), el: e, dot };
    });
    sortPins();
    // once you've moved the map it stays put, unless this is a different search altogether
    const same = items.filter((x) => were.has(x.t.name)).length;
    const fresh = homeWas !== homes.map((h) => h.h.label).join() || same < Math.min(were.size, items.length) / 2;
    if (!under && (fresh || (!touched && (same !== items.length || were.size !== items.length)))) { touched = false; go(everything()); }
  };

  const point = (x: Item, f: number) => {
    const w = clamp(f) * x.len;
    let a = 0, b = x.at.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (x.at[m] <= w) a = m; else b = m; }
    return x.pts[a].clone().lerp(x.pts[b], (w - x.at[a]) / (x.at[b] - x.at[a] || 1));
  };
  const path = (x: Item) => {
    let d = '';
    let pen = false;
    for (const p of x.pts) {
      if (!front(p)) { pen = false; continue; }
      const [a, b] = scr(p);
      d += `${pen ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  /* ---- the vehicle: seen from a raised three-quarter angle, nose along the line as drawn ---- */
  const CX = new T.Vector3(), CY = new T.Vector3(), CZ = new T.Vector3();
  const gz = new T.Vector3(), vx = new T.Vector3(), vy = new T.Vector3(), vz = new T.Vector3(), size = new T.Vector3();
  const up = new T.Vector3(0, 0, 1);
  const drive = (x: Item, n: number) => {
    const mode = x.t.mode;
    const group = cars.get(mode);
    if (!group) return;
    const [m0, m1] = x.t.route.main.map((i) => x.at[i] / x.len);
    const len = Math.max(1e-6, (m1 - m0) * x.len);
    const at = (f: number) => point(x, m0 + (m1 - m0) * clamp(f));
    const c = ((calm ? 1500 : n) % 11000) / 11000;
    const back = c >= 0.5;
    const q = (c % 0.5) * 2;
    // on a short hop it shrinks, so it doesn't hide the places at both ends
    const full = (view.d - 1) * (phone() ? 0.0135 : 0.0098) * (mode === 'train' ? 0.72 : 1.05);
    const s0 = clamp(len / 14, full * 0.55, full);
    const gap = (2.72 * s0) / len;
    const half = clamp((1.7 * s0) / len, 0, 0.2);
    const tail = gap * (group.children.length - 1);
    const run = half + tail / 2 + (1 - 2 * half - tail) * ease(clamp((q - 0.05) / 0.9));
    const mid = back ? 1 - run : run;
    const pop = calm ? 1 : ease(clamp(q / 0.05)) * ease(clamp((1 - q) / 0.05));
    const e = (mode === 'flight' ? 58 : 42) * RAD;
    CX.setFromMatrixColumn(cam.matrixWorld, 0);
    CY.setFromMatrixColumn(cam.matrixWorld, 1);
    CZ.setFromMatrixColumn(cam.matrixWorld, 2);
    gz.copy(CY).multiplyScalar(Math.sin(e)).addScaledVector(CZ, -Math.cos(e));
    vy.copy(CZ).multiplyScalar(Math.sin(e)).addScaledVector(CY, Math.cos(e));
    const s = s0 * pop + 1e-7;
    group.children.forEach((m, i) => {
      const f = mid + (back ? 1 : -1) * (i * gap - tail / 2);
      const p = at(f);
      const w = Math.max(half, 0.004);
      const [x1, y1] = scr(at(f - w));
      const [x2, y2] = scr(at(f + w));
      const k = back ? -1 : 1;
      const dx = (x2 - x1) * k, dy = (y1 - y2) * k, l = Math.hypot(dx, dy) || 1;
      vz.copy(CX).multiplyScalar(dx / l).addScaledVector(gz, dy / l / Math.sin(e)).normalize();
      vx.crossVectors(vy, vz).normalize();
      m.matrixAutoUpdate = false;
      m.matrix.makeBasis(vx, vy, vz).scale(size.set(s, s, s)).setPosition(p.addScaledVector(p.clone().normalize(), 0.0006));
      m.matrixWorldNeedsUpdate = true;
    });
    sun.position.copy(cam.position).addScaledVector(CY, 0.8);
    const g0 = at(mid).normalize();
    shade.position.copy(g0).multiplyScalar(1.0004);
    shade.quaternion.setFromUnitVectors(up, g0);
    shade.scale.setScalar(s0 * pop * (mode === 'flight' ? 0.95 : 0.01) + 1e-7);
  };

  /* ---- every frame ---- */
  let last = performance.now();
  let darkTo = DARK[startLook];
  let raf = 0;
  let chose = 0;
  const frame = (n: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (n - last) / 1000);
    last = n;
    if (under && Math.abs(view.d - want.d) < 0.004) return; // hidden behind the trip page
    // your own hand moves it right away; flights between views are slow
    const f = calm ? 1 : 1 - Math.exp(-dt * (under ? 4.2 : touches.size ? 40 : touched ? 11 : 2.9));
    view.lat += (want.lat - view.lat) * f;
    view.d += (want.d - view.d) * f;
    view.tilt += (want.tilt - view.tilt) * f;
    view.lon = wrap(view.lon + wrap(want.lon - view.lon) * f);
    u.dark.value += (darkTo - u.dark.value) * (calm ? 1 : Math.min(1, dt * 3));
    if (Math.abs(view.d - want.d) < 0.25) settled = true;
    place(cam, view);

    const ph = phone();
    const gx = ph ? 39 : 84, gy = ph ? 39 : 80;
    const wide = (a: number, b: number) => (ph ? 39 : (a + b) / 2 + 6);
    const hs = homes.map((h) => {
      const [x, y] = scr(h.p);
      const v = front(h.p);
      h.el.style.transform = `translate(${x}px,${y}px)`;
      h.el.style.opacity = v ? '1' : '0';
      h.dot.setAttribute('transform', `translate(${x},${y})`);
      (h.dot as SVGElement).style.opacity = v ? '1' : '0';
      // the name moves above the dot when the lit photo sits just below it
      let up = false;
      if (hot && v && front(hot.p)) {
        const [a, b] = scr(hot.p);
        up = Math.abs(a - x) < (ph ? 70 : 100) && b >= y && b - y < (ph ? 80 : 120);
      }
      h.el.classList.toggle('up', up);
      return { x, y, v, up };
    });
    const hub = hs[0];

    // photo pins slide apart so none cover each other; a line ties each to its real spot
    const q: Item[] = [];
    for (const x of items) {
      [x.tx, x.ty] = scr(x.p);
      x.sx = x.tx;
      x.sy = x.ty;
      if ((!x.big && x !== hot) || !front(x.p)) continue;
      if (hub) {
        const l = Math.hypot(x.tx - hub.x, x.ty - hub.y) || 1, o = ph ? 14 : 26;
        x.sx += ((x.tx - hub.x) / l) * o;
        x.sy += ((x.ty - hub.y) / l) * o;
      }
      // a dot that's only lit for now stays on its spot and pushes nobody
      if (x.big) q.push(x);
    }
    if (n - chose > 150) { chose = n; choosePins(); }
    for (let z = 0; z < 60; z++) {
      let moved = false;
      for (let i = 0; i < q.length; i++) {
        const m = q[i];
        for (const h of hs) {
          const dx = m.sx - h.x, dy = m.sy - (h.y + (ph ? 8 : 14) * (h.up ? -1 : 1));
          const ox = wide(m.w, 70) - Math.abs(dx), oy = gy * 0.78 - Math.abs(dy);
          if (h.v && ox > 0 && oy > 0) { moved = true; if (ox < oy) m.sx += Math.sign(dx || 1) * ox * 0.5; else m.sy += Math.sign(dy || 1) * oy * 0.5; }
        }
        for (let j = i + 1; j < q.length; j++) {
          const o = q[j];
          const dx = o.sx - m.sx, dy = o.sy - m.sy;
          const ox = wide(m.w, o.w) - Math.abs(dx), oy = gy - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          moved = true;
          if (ox < oy) { const s = Math.sign(dx || 1) * ox * 0.25; m.sx -= s; o.sx += s; } else { const s = Math.sign(dy || 1) * oy * 0.25; m.sy -= s; o.sy += s; }
        }
      }
      if (!moved) break;
    }
    // the lit photo is bigger, so it steps clear of home by itself
    if (hot && front(hot.p)) {
      const far = ph ? 40 : 54;
      for (const h of hs) {
        if (!h.v || Math.abs(hot.sx - h.x) > (ph ? 60 : 80) || Math.abs(hot.sy - h.y) >= far) continue;
        hot.sy = h.y + (hot.ty >= h.y ? far : -far);
      }
    }
    const k = calm ? 1 : 1 - Math.exp(-dt * 14);
    for (const x of items) {
      const v = settled && front(x.p);
      const jump = !x.seen ? 1 : k;
      x.seen = v;
      x.ox = mix(x.ox, x.sx - x.tx, jump);
      x.oy = mix(x.oy, x.sy - x.ty, jump);
      x.px = x.tx + x.ox;
      x.py = x.ty + x.oy;
      x.pin.style.transform = `translate(${x.px}px,${x.py}px)`;
      x.pin.style.opacity = v ? '' : '0';
      x.pin.style.visibility = v ? '' : 'hidden';
      const photo = !x.pin.classList.contains('mini');
      x.pin.classList.toggle('up', x.py > H - (ph ? 40 : 58) || (x === hot && !!hub && x.py < hub.y && hub.y - x.py < (ph ? 64 : 92) && Math.abs(x.px - hub.x) < x.w * 0.5 + 40));
      x.tie.style.display = x.dot.style.display = v && photo ? '' : 'none';
      x.thin.style.display = v && (photo || x === hot) && x !== hot ? '' : 'none';
      if (!v || !photo) continue;
      x.tie.setAttribute('x1', `${x.tx}`); x.tie.setAttribute('y1', `${x.ty}`);
      x.tie.setAttribute('x2', `${x.px}`); x.tie.setAttribute('y2', `${x.py}`);
      x.dot.setAttribute('cx', `${x.tx}`); x.dot.setAttribute('cy', `${x.ty}`);
      if (x !== hot) x.thin.setAttribute('d', path(x));
    }
    const show = !!hot && settled;
    const line = show ? path(hot!) : '';
    lit.setAttribute('d', line);
    lit2.setAttribute('d', line);
    lit.classList.toggle('guess', show && !hot!.t.route.real);

    // names: only countries big enough on screen, clear of pins and of each other
    const put: [number, number][] = [];
    const need = ph ? 62 : 84;
    const perRad = H / (0.61 * (view.d - 1));
    for (const { e, p, size: s } of names) {
      let v = settled && s * perRad > need && front(p) && put.length < (ph ? 7 : 16);
      if (v) {
        const [a, b] = scr(p);
        v = a > 40 && a < W - 60 && b > 16 && b < H - 20
          && !q.some((o) => Math.abs(o.px - a) < gx * 0.9 && Math.abs(o.py + 8 - b) < gy * 0.72)
          && !hs.some((h) => Math.abs(a - h.x) < 80 && Math.abs(b - h.y) < 40)
          && !put.some(([c, d]) => Math.abs(c - a) < 110 && Math.abs(d - b) < 24);
        if (v) { put.push([a, b]); e.style.transform = `translate(${a}px,${b}px) translate(-50%,-50%)`; }
      }
      const o = v ? '' : '0';
      if (e.style.opacity !== o) e.style.opacity = o;
    }
    for (const [m, g] of cars) g.visible = show && hot!.t.mode === m;
    shade.visible = show;
    if (show) drive(hot!, n);
    R.render(sc, cam);
    R2.render(sv, cam);
  };

  /* ---- hands on ---- */
  const per = () => ((want.d - 1) * 35) / H;
  const slide = (dx: number, dy: number) => {
    want.lon = wrap(want.lon - dx / Math.max(0.3, Math.cos(want.lat * RAD)));
    want.lat = clamp(want.lat + dy, -75, 80);
  };
  /** zoom about a point on screen, so what's under the pointer stays there */
  const zoom = (f: number, x = W / 2, y = H / 2) => {
    touched = true;
    clearTimeout(timer);
    const was = per();
    want.d = clamp(1 + (want.d - 1) * f, floor(want.lat, want.lon), 4.2);
    want.tilt = tiltFor(want.d);
    const by = clamp(was - per(), -0.05, 0.05);
    slide((W / 2 - x) * by, (H / 2 - y) * by);
  };
  // on the whole map, pins included, so a drag or a scroll can start anywhere
  box.onpointerdown = (e) => {
    if (e.button) return;
    clearTimeout(rest);
    if (!touches.size) { dragged = false; from = [e.clientX, e.clientY]; }
    touches.set(e.pointerId, [e.clientX, e.clientY]);
  };
  box.onpointermove = (e) => {
    const p = touches.get(e.pointerId);
    if (!p) return;
    if (!dragged) {
      // a small wobble is still a click
      if (touches.size < 2 && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) return;
      dragged = true;
      clearTimeout(timer);
      box.classList.add('held');
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      for (const id of touches.keys()) box.setPointerCapture(id);
      return;
    }
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    touched = true;
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const r = box.getBoundingClientRect();
      if (pinch) zoom(pinch / d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      pinch = d;
      return;
    }
    slide(dx * per(), dy * per());
  };
  box.onpointerup = box.onpointercancel = box.onlostpointercapture = (e) => {
    // a touch that began on a pin is handed to the map: that isn't the end of it
    if (e.type === 'lostpointercapture' && e.target !== box) return;
    touches.delete(e.pointerId);
    pinch = 0;
    if (!touches.size) box.classList.remove('held');
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = box.getBoundingClientRect();
    // mice send big steps and trackpads many small ones; a trackpad pinch comes with ctrlKey and tiny ones
    const step = clamp(e.deltaY * (e.deltaMode === 1 ? 30 : 1) * (e.ctrlKey ? 6 : 1), -90, 90);
    zoom(Math.exp(step * 0.0009), e.clientX - r.left, e.clientY - r.top);
  };
  box.addEventListener('wheel', wheel, { passive: false });
  const ro = new ResizeObserver(() => { fit(); sortPins(); if (!under && !touched) go(hot && phone() ? around(hot) : everything()); });
  ro.observe(box);
  fit();
  go(everything());
  if (calm) Object.assign(view, want);

  void (async () => {
    const [topo, models] = await Promise.all([
      import('world-atlas/countries-50m.json').then((m) => (m.default ?? m) as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>),
      fetch('/globe/models.json').then((r) => r.json() as Promise<Record<string, Packed>>),
      load('day'),
    ]);
    if (gone) return;
    buildMap(topo);
    for (const [mode, parts] of Object.entries(PARTS) as [Mode, string[]][]) {
      const g = new T.Group();
      for (const p of parts) g.add(new T.Mesh(unpack(models[p]), toy));
      g.visible = false;
      sv.add(g);
      cars.set(mode, g);
    }
    last = performance.now();
    raf = requestAnimationFrame(frame);
    box.dataset.ready = 'true';
    if (startLook !== 'light') loadNight();
    await load('eday');
    u.eu.value = u.eday.value === blank ? 0 : 1;
    await load('iday');
    u.it.value = u.iday.value === blank ? 0 : 1;
  })().catch(() => { box.dataset.ready = 'failed'; });

  return {
    setTrips,
    light,
    look(l) { darkTo = DARK[l]; if (l !== 'light') loadNight(); },
    zoom: (f) => zoom(f),
    whole() { touched = false; go(everything()); },
    dive(key) {
      const x = items.find((i) => i.t.key === key);
      const r = box.getBoundingClientRect();
      if (!x) return Promise.resolve({ x: r.left + W / 2, y: r.top + H / 2 });
      light(key, false);
      under ??= { view: { ...want }, touched };
      const wasOpen = Math.abs(view.d - want.d) < 0.01 && want.d < 1.45;
      const d = Math.max(1.09, floor(x.t.lat, x.t.lon));
      go({ lat: x.t.lat, lon: x.t.lon, d, tilt: 1 });
      return new Promise((ok) => setTimeout(() => {
        const [a, b] = scr(x.p);
        ok({ x: r.left + clamp(a, 0, W), y: r.top + clamp(b, 0, H) });
      }, calm || wasOpen ? 0 : 850));
    },
    surface() {
      if (!under) return;
      const back = under;
      under = null;
      touched = back.touched;
      go(back.view);
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      clearTimeout(rest);
      box.onpointerdown = box.onpointermove = box.onpointerup = box.onpointercancel = box.onlostpointercapture = null;
      box.removeEventListener('wheel', wheel);
      ro.disconnect();
      for (const s of [sc, sv]) s.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose(); });
      for (const k of Object.keys(FILES) as Tex[]) u[k].value.dispose();
      toy.dispose();
      for (const r of [R, R2]) { r.dispose(); r.forceContextLoss(); }
      box.replaceChildren();
    },
  };
}
