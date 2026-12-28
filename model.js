import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const D = window.DATA, P = D.P, M = D.meta, W = M.W, H = M.H;
const CX = 215, CY = 205, BASE = 176;
let ex = 1, age = 1;

/* ---------- рельеф ---------- */
const bin = atob(D.dem), bytes = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
const q = new Uint16Array(bytes.buffer);
const Z0 = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) Z0[i] = q[i] ? M.zmin + (q[i] - 1) / 1000 : NaN;
const Z = Z0.slice();

function sample(A, x, y) {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const c = x | 0, r = y | 0, fx = x - c, fy = y - r;
  const v = [A[r*W+c], A[r*W+c+1], A[(r+1)*W+c], A[(r+1)*W+c+1]];
  const w = [(1-fx)*(1-fy), fx*(1-fy), (1-fx)*fy, fx*fy];
  let s = 0, ws = 0;
  for (let i = 0; i < 4; i++) if (!isNaN(v[i])) { s += v[i]*w[i]; ws += w[i]; }
  return ws ? s/ws : 179.5;
}
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length-1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1]) + a[0]) c = !c; } return c; };
function segDist(x, y, a, b) { const dx = b[0]-a[0], dy = b[1]-a[1], l = dx*dx+dy*dy; let u = l ? ((x-a[0])*dx + (y-a[1])*dy)/l : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x-a[0]-u*dx, y-a[1]-u*dy); }
const lineDist = (x, y, p) => { let m = 1e9; for (let i = 1; i < p.length; i++) m = Math.min(m, segDist(x, y, p[i-1], p[i])); return m; };
function cells(p, pad, fn) {
  const xs = p.map(a => a[0]), ys = p.map(a => a[1]);
  for (let r = Math.max(0, Math.floor(Math.min(...ys)-pad)); r <= Math.min(H-1, Math.ceil(Math.max(...ys)+pad)); r++)
    for (let c = Math.max(0, Math.floor(Math.min(...xs)-pad)); c <= Math.min(W-1, Math.ceil(Math.max(...xs)+pad)); c++)
      if (!isNaN(Z[r*W+c])) fn(c, r, r*W+c);
}
function dig(poly, level, depth) { // чаша пруда
  const ring = poly.concat([poly[0]]);
  cells(poly, 0, (c, r, i) => { if (inPoly(c, r, poly)) { const d = lineDist(c, r, ring); Z[i] = Math.min(Z[i], level - 0.15 - (depth-0.15)*Math.min(1, d/5)); } });
}

const resPoly = P.pond, pond2 = P.pond2.poly;
dig(resPoly, 181.0, 2.2);
dig(pond2, 181.0, 2.0);
for (const c of P.crays) dig(c.poly, c.W, 1.0);
// русло и канавы
for (const l of D.water) cells(l, 2, (c, r, i) => { const d = lineDist(c, r, l); if (d < 1.6) Z[i] -= 0.45*(1 - d/1.6); });
// валоканавы: канава и вал ниже по склону
for (const s of P.swales) {
  const Zs = Z.slice();
  cells(s.p, 4, (c, r, i) => {
    let best = 1e9, k = 1;
    for (let j = 1; j < s.p.length; j++) { const d = segDist(c, r, s.p[j-1], s.p[j]); if (d < best) { best = d; k = j; } }
    if (best > 3) return;
    const a = s.p[k-1], b = s.p[k], l = Math.hypot(b[0]-a[0], b[1]-a[1]) || 1, nx = -(b[1]-a[1])/l, ny = (b[0]-a[0])/l;
    const mx = (a[0]+b[0])/2, my = (a[1]+b[1])/2;
    const down = sample(Zs, mx+nx*4, my+ny*4) < sample(Zs, mx-nx*4, my-ny*4) ? 1 : -1;
    const side = Math.sign((c-mx)*nx + (r-my)*ny) * down;
    if (best < 0.9) Z[i] -= 0.45;
    else if (side > 0 && best < 2.6) Z[i] += 0.35;
  });
}
// площадка склада — насыпь
{ const poly = P.wh.poly, ring = poly.concat([poly[0]]);
  cells(poly, 3, (c, r, i) => { const t = inPoly(c, r, poly) ? 0 : lineDist(c, r, ring); if (t < 3) Z[i] = Math.max(Z[i], 179.4 - t*0.5); }); }

const gz = (x, y) => (sample(Z, x, y) - BASE) * ex;
const lv = z => (z - BASE) * ex;
const V = (x, y, h = 0) => new THREE.Vector3(x - CX, gz(x, y) + h, y - CY);

/* ---------- текстура земли: дороги, гряды, контуры ---------- */
function groundTexture() {
  const S = 6, cv = document.createElement('canvas'); cv.width = W*S; cv.height = H*S;
  const g = cv.getContext('2d'); g.scale(S, S);
  g.fillStyle = '#8fa866'; g.fillRect(0, 0, W, H);
  let seed = 7; const rnd = () => (seed = (seed*16807) % 2147483647) / 2147483647;
  const tones = ['#86a05c', '#98ae6c', '#7f9a57', '#a0b271', '#93a463'];
  for (let i = 0; i < 26000; i++) { g.fillStyle = tones[i%5]; g.globalAlpha = .55; g.beginPath(); g.arc(rnd()*W, rnd()*H, .5+rnd()*1.8, 0, 7); g.fill(); }
  g.globalAlpha = 1;
  const path = (p, close) => { g.beginPath(); p.forEach((a, i) => i ? g.lineTo(a[0], a[1]) : g.moveTo(a[0], a[1])); if (close) g.closePath(); };
  const stroke = (p, col, w, dash) => { path(p); g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.stroke(); g.setLineDash([]); };
  const fill = (p, col) => { path(p, true); g.fillStyle = col; g.fill(); };
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const r of P.ring) stroke(r, '#b4c98a', 6);
  for (const s of P.swales) { stroke(s.p, '#7b6a46', 3.4); stroke(s.p, '#4f7f96', 1); }
  for (const r of P.rows) stroke(r.p, r.c === 'blue' ? '#6a4d36' : '#8b7355', r.c === 'blue' ? 1.15 : .9);
  for (const s of P.shrubs) stroke(s.p, '#7c6a48', 1);
  for (const w of D.water) stroke(w, '#4a86a8', 1.3);
  for (const r of P.road) stroke(r, '#c8b48c', 4.5);
  stroke(P.spur, '#c8b48c', 4); stroke(P.sroad, '#c8b48c', 4); stroke(P.groad, '#c8b48c', 4);
  for (const p of [resPoly, pond2, ...P.crays.map(c => c.poly)]) { path(p, true); g.strokeStyle = '#a99a72'; g.lineWidth = 2.4; g.stroke(); g.fillStyle = '#6f6a4c'; g.fill(); }
  fill(P.wh.foot, '#b3a07a'); fill(P.wh.poly, '#cbbb94'); fill(P.hoz, '#c9b98f');
  for (const r of P.ring) stroke(r, '#2e9aa6', .25, [2.5, 1.5]);
  stroke(P.link, '#2e9aa6', .35, [2, 1]); stroke(P.intake, '#2e9aa6', .35, [2, 1]); stroke(P.inlet, '#2e9aa6', .35, [2, 1]);
  for (const s of P.crspill) stroke(s, '#4a86a8', .5, [1.5, 1]);
  stroke(D.parcel.concat([D.parcel[0]]), '#a8372c', .7, [5, 3]);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* ---------- сцена ---------- */
const renderer = new THREE.WebGLRenderer({antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
renderer.domElement.className = 'gl'; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#bcd4e6'); scene.fog = new THREE.Fog('#bcd4e6', 650, 1500);
const camera = new THREE.PerspectiveCamera(45, innerWidth/innerHeight, .5, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = Math.PI*.485; controls.minDistance = 6; controls.maxDistance = 900; controls.zoomToCursor = true; controls.screenSpacePanning = false;
scene.add(new THREE.HemisphereLight('#dfeeff', '#6d7a4f', 1.5));
const sun = new THREE.DirectionalLight('#fff3da', 2.1);
sun.position.set(-140, 260, 200); // солнце с юго-запада
sun.castShadow = true; const sm = innerWidth < 700 ? 2048 : 4096; sun.shadow.mapSize.set(sm, sm);
Object.assign(sun.shadow.camera, {left: -270, right: 270, top: 270, bottom: -270, near: 1, far: 800});
sun.shadow.bias = -.0004; sun.shadow.normalBias = .15; scene.add(sun);

const tex = groundTexture();
let root, groups, pickables, labels = [];
const mats = new Map();
const mat = (col, o) => { const k = col + JSON.stringify(o || {}); if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({color: col, ...o})); return mats.get(k); };

function mesh(geo, m, parent, info, shadow = true) {
  const o = new THREE.Mesh(geo, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o);
  if (info) { o.userData.info = info; pickables.push(o); }
  return o;
}
function tri(pos, m, parent, info, shadow) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return mesh(g, m, parent, info, shadow);
}
const quad = (a, a2, b, b2, out) => out.push(...a.toArray(), ...a2.toArray(), ...b.toArray(), ...a2.toArray(), ...b2.toArray(), ...b.toArray());

function resample(p, step) {
  const out = []; let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i-1], b = p[i], L = Math.hypot(b[0]-a[0], b[1]-a[1]); if (!L) continue;
    const ang = Math.atan2(b[1]-a[1], b[0]-a[0]);
    while (acc <= L) { out.push([a[0]+(b[0]-a[0])*acc/L, a[1]+(b[1]-a[1])*acc/L, ang]); acc += step; }
    acc -= L;
  }
  return out;
}
const center = p => [p.reduce((s, a) => s+a[0], 0)/p.length, p.reduce((s, a) => s+a[1], 0)/p.length];

function prism(poly, y0, y1, m, parent, info) {
  const pos = [], v = (a, y) => new THREE.Vector3(a[0]-CX, y, a[1]-CY);
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i+1)%poly.length]; quad(v(a, y0), v(a, y1), v(b, y0), v(b, y1), pos); }
  for (const t of THREE.ShapeUtils.triangulateShape(poly.map(a => new THREE.Vector2(a[0], a[1])), [])) for (const i of t) pos.push(...v(poly[i], y1).toArray());
  m.side = THREE.DoubleSide; return tri(pos, m, parent, info);
}
function box(x, y, ang, len, wid, h, y0, m, parent, info) {
  const o = mesh(new THREE.BoxGeometry(len, h, wid), m, parent, info); o.position.set(x-CX, y0+h/2, y-CY); o.rotation.y = -ang; return o;
}
function gableRoof(poly, base, rise, over, m, parent, info) { // poly: 4 угла прямоугольника
  const c = center(poly); let e = [[poly[0], poly[1]], [poly[1], poly[2]]].map(([a, b]) => ({l: Math.hypot(b[0]-a[0], b[1]-a[1]), d: [b[0]-a[0], b[1]-a[1]]}));
  if (e[1].l > e[0].l) e = [e[1], e[0]];
  const u = [e[0].d[0]/e[0].l, e[0].d[1]/e[0].l], n = [-u[1], u[0]], hl = e[0].l/2+over, hw = e[1].l/2+over;
  const p = (a, b, y) => new THREE.Vector3(c[0]+u[0]*a+n[0]*b-CX, y, c[1]+u[1]*a+n[1]*b-CY);
  const pos = [];
  for (const s of [-1, 1]) quad(p(-hl, s*hw, base), p(-hl, 0, base+rise), p(hl, s*hw, base), p(hl, 0, base+rise), pos);
  for (const s of [-1, 1]) pos.push(...p(s*(hl-over), -hw+over, base).toArray(), ...p(s*(hl-over), 0, base+rise-.15).toArray(), ...p(s*(hl-over), hw-over, base).toArray());
  m.side = THREE.DoubleSide; return tri(pos, m, parent, info);
}
function ribbon(line, width, hfn, m, parent, info, shadow) {
  const pts = resample(line, 2); if (pts.length < 2) return;
  const pos = [];
  const edge = (p, s) => { const x = p[0]-Math.sin(p[2])*s*width/2, y = p[1]+Math.cos(p[2])*s*width/2; return new THREE.Vector3(x-CX, hfn(p[0], p[1]), y-CY); };
  for (let i = 1; i < pts.length; i++) quad(edge(pts[i-1], -1), edge(pts[i-1], 1), edge(pts[i], -1), edge(pts[i], 1), pos);
  m.side = THREE.DoubleSide; return tri(pos, m, parent, info, shadow);
}
function dam(line, top, topW, slope, m, parent, info) { // земляная плотина трапецией
  const pts = resample(line, 2); if (pts.length < 2) return;
  const sec = p => { const nx = -Math.sin(p[2]), ny = Math.cos(p[2]); const yt = Math.max(lv(top), gz(p[0], p[1]) + .05);
    const h = Math.max(.1, (yt - Math.min(gz(p[0]+nx*4, p[1]+ny*4), gz(p[0]-nx*4, p[1]-ny*4)))/ex);
    return [-(topW/2+h*slope), -topW/2, topW/2, topW/2+h*slope].map((o, i) => new THREE.Vector3(p[0]+nx*o-CX, (i === 1 || i === 2) ? yt : gz(p[0]+nx*o, p[1]+ny*o)-.05, p[1]+ny*o-CY)); };
  const pos = []; let a = sec(pts[0]);
  for (let i = 1; i < pts.length; i++) { const b = sec(pts[i]); for (let k = 0; k < 3; k++) quad(a[k], a[k+1], b[k], b[k+1], pos); a = b; }
  m.side = THREE.DoubleSide; return tri(pos, m, parent, info);
}
function water(poly, level, parent, info) {
  const pos = [];
  for (const t of THREE.ShapeUtils.triangulateShape(poly.map(a => new THREE.Vector2(a[0], a[1])), [])) for (const i of t) pos.push(poly[i][0]-CX, lv(level), poly[i][1]-CY);
  mesh((() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; })(),
    new THREE.MeshPhongMaterial({color: '#3f86b0', transparent: true, opacity: .82, shininess: 90, specular: '#cfe6ff', side: THREE.DoubleSide}), parent, info, false);
}

/* инстансы: items = [{p:Vector3, s:[sx,sy,sz], r, col, info}] */
const col = new THREE.Color(), dummy = new THREE.Object3D();
function inst(geo, items, parent, shadow = true, material) {
  if (!items.length) return;
  const m = new THREE.InstancedMesh(geo, material || mat('#ffffff'), items.length);
  items.forEach((it, i) => {
    dummy.position.copy(it.p); dummy.scale.set(...it.s); dummy.rotation.set(0, it.r || 0, 0); dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, col.set(it.col));
  });
  m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); parent.add(m);
  if (items[0].info) { m.userData.infos = items.map(i => i.info); pickables.push(m); }
}
const jit = i => { const x = Math.sin(i*127.1+311.7)*43758.5453; return x - Math.floor(x); };

/* геометрии: все в единичных габаритах, основание в нуле */
const gTrunk = new THREE.CylinderGeometry(.35, .5, 1, 6).translate(0, .5, 0);
const gCrown = new THREE.IcosahedronGeometry(.5, 1);
const gBush = new THREE.IcosahedronGeometry(.5, 0);
const gCone = new THREE.ConeGeometry(.5, 1, 9).translate(0, .5, 0);
const gStem = new THREE.CylinderGeometry(.5, .5, 1, 5).translate(0, .5, 0);

/* вид: [высота, крона, форма, цвет] — взрослое растение */
const SPEC = {
  'Черёмуха поздняя': [6.5, 4.5, 'b', '#4f7a34'], 'Груша уссурийская': [6.5, 4.5, 'b', '#6c8f3c'], 'Яблоня ягодная': [5.5, 5, 'b', '#739a44'],
  'Рябина невежинская': [6, 4, 'b', '#7a8f37'], 'Рябина обыкновенная': [6, 4, 'b', '#86963a'], 'Ирга': [3.5, 2.8, 's', '#6f8f56'], 'Арония': [2.3, 2.2, 's', '#5d6e2c'],
  'Айва низкая': [.9, 1.5, 's', '#94a338'], 'Боярышник': [3.5, 3, 's', '#5b7a35'], 'Калина обыкновенная': [3.5, 3, 's', '#678c39'],
  'Орех маньчжурский': [15, 10, 'b', '#6b9440'], 'Орех серый': [15, 10, 'b', '#7c9a5c'], 'Орех чёрный': [16, 10, 'b', '#557d2e'], 'Орех грецкий': [13, 12, 'b', '#5e8a3a'],
  'Яблоня': [6, 6.5, 'b', '#6f9a3e'], 'Груша': [8, 6, 'b', '#5f8c35'], 'Облепиха': [3.5, 2.8, 's', '#93a58a'], 'Акация жёлтая': [3, 2.6, 's', '#9bae45'],
  'Бузина чёрная': [3.5, 3, 's', '#4f7a42'], 'Смородина чёрная': [1.4, 1.6, 's', '#3f6b35'], 'Крыжовник': [1.2, 1.4, 's', '#7b9c44'], 'Жимолость': [1.4, 1.5, 's', '#6f9b78'],
  'Дуб черешчатый': [22, 13, 'b', '#47682b'], 'Дуб красный': [20, 12, 'b', '#8a5a2b'], 'Дуб крупноплодный': [18, 11, 'b', '#55732f'],
  'Липа мелколистная': [17, 9, 'b', '#7fa63f'], 'Лещина древовидная': [12, 7, 'b', '#678a34'],
  'Ива белая': [16, 10, 'b', '#a7b98e'], 'Ива пурпурная': [2.5, 3, 's', '#8d9a70'], 'Свидина белая': [2.5, 2.5, 's', '#7d8f4a'], 'Черёмуха обыкновенная': [7, 5, 'b', '#4c7a3c'],
  'Сосна румелийская': [16, 4.5, 'c', '#2d5a45'], 'Сосна жёлтая': [19, 5.5, 'p', '#46683a'], 'Сосна горная': [3.5, 3.5, 's', '#2f5436'], 'Сосна остистая': [6.5, 3.5, 'c', '#3c5e50'],
  'Сосна веймутова': [23, 8, 'p', '#4f7860'], 'Сосна корейская': [20, 7, 'p', '#35604a'], 'Кедр сибирский': [15, 6, 'c', '#234a33'],
  'Псевдотсуга тисолистная': [27, 8, 'c', '#2c5949'], 'Кипарис болотный': [20, 6, 'c', '#7d9446']
};
const KIND = {grove:'сосновая куртина у каскада прудов', swaleS:'ореховый ряд на южной валоканаве', swaleU:'вал южной валоканавы', nutT:'ореховый ряд сада', fruT:'плодовый ряд сада', orchU:'кустарник в ряду сада', low:'низкий ряд на южном склоне', swale:'ряд на валоканаве', swale2:'ряд на верхней валоканаве', contour:'нижний ряд на южном склоне', inter:'промежуточный ряд', belt1:'западная полоса, 1-й ряд', belt2:'западная полоса, 2-й ряд', rip1:'придорожный ряд у ручья', rip2:'прибрежный ряд', wet:'влажная низина', wetsh:'кустарник во влажной низине'};

const tall = h => h.toLocaleString('ru-RU');
function plants(list, parent) { // list: [x, y, вид, подпись]
  const trunks = [], crowns = [], cones = [], bushes = [];
  list.forEach(([x, y, name, where], i) => {
    const s = SPEC[name] || [5, 4, 'b', '#668844'];
    const k = age * (.88 + jit(i)*.24), h = s[0]*k, d = s[1]*Math.min(1, age*1.05)*(.9 + jit(i+9)*.2);
    const info = `<b>${name}</b>${where}<br>взрослая высота около ${tall(s[0])} м`;
    const at = (dy) => V(x, y, dy), r = jit(i+3)*6.28;
    if (s[2] === 's') bushes.push({p: at(h*.45), s: [d, h, d], r, col: s[3], info});
    else if (s[2] === 'b') {
      trunks.push({p: at(-.1), s: [Math.max(.12, h*.035), h*.45, Math.max(.12, h*.035)], col: '#6a5340'});
      crowns.push({p: at(h*.64), s: [d, h*.72, d], r, col: s[3], info});
    } else {
      const bare = s[2] === 'p' ? .28 : .1;
      trunks.push({p: at(-.1), s: [Math.max(.12, h*.028), h*(bare+.2), Math.max(.12, h*.028)], col: '#6d4c38'});
      cones.push({p: at(h*bare), s: [d, h*(1-bare), d], r, col: s[3], info});
    }
  });
  inst(gTrunk, trunks, parent); inst(gCrown, crowns, parent); inst(gCone, cones, parent); inst(gBush, bushes, parent);
}


/* ---------- теплица (этап 5 проекта; позиция задаётся на генплане) ---------- */
const GH_DEF = {x: 311.4, y: 183.6, rot: 0};
const GH = Object.assign({}, GH_DEF);
try { Object.assign(GH, JSON.parse(localStorage.getItem('radutino.gh.v2') || '{}')); } catch (e) {}
let ghGroup = null;
const GH_CU = 11.55, GH_CV = 3.255; // точка привязки на генплане: центр построенного с валами
function buildGreenhouse(parent) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner); inner.position.set(-GH_CU, 0, GH_CV);
  const O = [2.9399, -1.5998], a0 = 139.4622*Math.PI/180, a1 = 90.5716*Math.PI/180;
  const arc = (r, n = 40) => Array.from({length: n+1}, (_, i) => { const a = a0+(a1-a0)*i/n; return [O[0]+r*Math.cos(a), O[1]+r*Math.sin(a)]; });
  const info = '<b>Теплица-оранжерея 23,1 × 3,6 м</b>гнутоклеёные арки через 1,05 м, поликарбонат 16 мм; северная кровля — PIR 100; вокруг земляные валы с армогрунтом (южный +0,5, северный +1,4); котельная 15 кВт у западного торца. Позицию меняют на генплане.';
  const add = (geo, m, shadow = true, i = info) => { const o = mesh(geo, m, inner, i, shadow); return o; };
  const ext = (pts, u0, u1) => { const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); const geo = new THREE.ExtrudeGeometry(sh, {depth: u1-u0, bevelEnabled: false}); geo.rotateY(Math.PI/2); geo.translate(u0, 0, 0); return geo; };
  const wallM = mat('#b9bdb8'), bermM = mat('#7e9559'), pirM = mat('#e4e8ea');
  // валы
  add(ext([[-3.39,-1.5],[-3.39,0],[-2.39,.5],[-.2,.5],[-.2,-1.5]], -.3, 23.4), bermM);
  add(ext([[3.8,-1.5],[3.8,1.4],[7.1,1.4],[9.9,0],[9.9,-1.5]], -.3, 23.4), bermM);
  // стены
  add(ext([[-.2,0],[0,0],[0,1],[-.2,1]], 0, 23.1), wallM);
  add(ext([[3.6,0],[3.8,0],[3.8,1.7],[3.6,1.7]], 0, 23.1), wallM);
  // торцы
  const ridge = arc(4).reverse(); // от конька к югу
  const gable = [[-.2,0],[3.8,0],[3.8,1.968], ...ridge, [-.2,1]];
  add(ext(gable, -.2, 0), pirM); add(ext(gable, 23.1, 23.3), pirM);
  { const d = new THREE.Mesh(new THREE.BoxGeometry(.05, 2, .9), mat('#3d4a52')); d.position.set(23.33, 1, -.9); inner.add(d); }
  // северная кровля PIR
  add(ext([[2.9,2.4],[4.49,1.637],[4.49,1.537],[2.9,2.3]], -.1, 23.2), pirM);
  // арки
  const outer = arc(4.12), innerA = arc(3.88).reverse();
  const ribShape = new THREE.Shape(outer.concat(innerA).map(p => new THREE.Vector2(p[0], p[1])));
  const ribs = [];
  for (let i = 0; i <= 22; i++) { const geo = new THREE.ExtrudeGeometry(ribShape, {depth: .07, bevelEnabled: false}); geo.rotateY(Math.PI/2); geo.translate(i*1.05-.035, 0, 0); ribs.push(geo); }
  add(mergeGeometries(ribs), mat('#d9b88f'));
  // поликарбонат
  { const r = arc(4.14), pos = []; for (let i = 1; i < r.length; i++) { const a = r[i-1], b = r[i]; const P = (u, p) => new THREE.Vector3(u, p[1], -p[0]); quad(P(0, a), P(23.1, a), P(0, b), P(23.1, b), pos); }
    tri(pos, mat('#bfe3ee', {transparent: true, opacity: .38, side: THREE.DoubleSide, depthWrite: false}), inner, info, false); }
  // пол и гряда с деревьями
  add(new THREE.BoxGeometry(23.1, .06, 3.6), mat('#d9d2c0'), false).position.set(11.55, .03, -1.8);
  add(new THREE.BoxGeometry(23.1, .12, 2.6), mat('#6a8a45'), false).position.set(11.55, .06, -2.3);
  for (let i = 0; i < 15; i++) { const t = mesh(new THREE.SphereGeometry(.5, 10, 8), mat('#4f7a3c'), inner, null, false); t.position.set(1+i*1.5, 1.1, -2.3); t.scale.y = 1.3; }
  // котельная и навес для пеллет
  { const bi = '<b>Котельная</b>3,25 × 3,8 м, котёл 15 кВт, буфер 500 л';
    const b = mesh(new THREE.BoxGeometry(3.25, 2.6, 3.8), mat('#c9825f'), inner, bi); b.position.set(-1.975, 1.3, -1.9);
    const r = mesh(new THREE.BoxGeometry(3.5, .15, 4.05), mat('#5d6a74'), inner, bi); r.position.set(-1.975, 2.68, -1.9);
    const n = mesh(new THREE.BoxGeometry(.55, .12, 2.2), mat('#5d6a74'), inner, '<b>Навес для пеллет</b>'); n.position.set(-3.875, 2.2, -1.9);
    for (const z of [-.9, -2.9]) { const p = mesh(new THREE.BoxGeometry(.08, 2.2, .08), mat('#b0855a'), inner, null, false); p.position.set(-4.1, 1.1, z); } }
  // пандус
  { const rp = mesh(new THREE.BoxGeometry(3.6, .1, 1.2), mat('#d8d4c8'), inner, '<b>Пандус 1:6</b>', false); rp.position.set(25.2, .05, -.9); }
  g.userData.base = parent;
  parent.add(g); ghGroup = g; placeGreenhouse();
}
function placeGreenhouse() {
  if (!ghGroup) return;
  let s = 0; const th = GH.rot*Math.PI/180;
  for (const [u, v] of [[0,0],[23,0],[0,3.6],[23,3.6],[11.5,1.8]]) { const du = u-GH_CU, dv = v-GH_CV; s += sample(Z, GH.x+du*Math.cos(th)+dv*Math.sin(th), GH.y+du*Math.sin(th)-dv*Math.cos(th)); }
  ghGroup.position.set(GH.x-CX, (s/5-BASE)*ex, GH.y-CY); ghGroup.rotation.y = -th;
  const lb = labels.find(l => l.gh); if (lb) { lb.xy[0] = GH.x; lb.xy[1] = GH.y; }
}
function setGH(p) {
  if (!p) return; if (isFinite(p.x)) GH.x = +p.x; if (isFinite(p.y)) GH.y = +p.y; if (isFinite(p.rot)) GH.rot = +p.rot;
  VIEWS['Теплица'] = [GH.x, GH.y, 0, .45, 75]; placeGreenhouse(); renderer.shadowMap.needsUpdate = true; req();
}
addEventListener('message', e => { if (e.data && e.data.gh) setGH(e.data.gh); });
try { const bc = new BroadcastChannel('radutino-gh'); bc.onmessage = e => { if (e.data && e.data.gh) setGH(e.data.gh); }; } catch (e) {}
addEventListener('storage', e => { if (e.key === 'radutino.gh.v2') { try { setGH(JSON.parse(e.newValue)); } catch (_) {} } });

/* ---------- теплица-купол «Спираль» Ø30 (отдельный проект) ---------- */
const DM_DEF = {x: 303.5, y: 234, rot: 0};
const DM = Object.assign({}, DM_DEF);
try { Object.assign(DM, JSON.parse(localStorage.getItem('radutino.dome.v2') || '{}')); } catch (e) {}
const holeU = {value: new THREE.Vector4(0, 0, 0, 0)};
let domeGroup = null;
function domeLevel(r, phi) { // отметка террасы спирали
  const R0 = 14.124, Pp = 2.185, m = (R0-r)/Pp - phi/(2*Math.PI);
  const idx = Math.max(0, Math.min(5, Math.floor(m)+1));
  return 3 - 1.2*idx;
}
function buildDome(parent) {
  const g = new THREE.Group(); g.userData.dome = true;
  const info = '<b>Теплица-купол «Спираль» Ø30</b>геодезический купол GoodKarma 18V (¼ сферы R 16,9 м, высота 9,3 м) на кольцевой насыпи +3,00; внутри пять витков террас спускаются к пруду Ø6 м; в насыпи на севере хозпомещение с котельной; вход — на юго-востоке. Позицию меняют на генплане.';
  const add = (geo, m, shadow = true, i = info) => mesh(geo, m, g, i, shadow);
  const ext = (pts, u0, u1) => { const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))); const geo = new THREE.ExtrudeGeometry(sh, {depth: u1-u0, bevelEnabled: false}); geo.rotateY(Math.PI/2); geo.translate(u0, 0, 0); return geo; };
  const grass = mat('#7e9559');
  // кольцевая насыпь: лента от r=15.1 вверх и вниз по откосу к подошве 20.4
  { const pts = [[15.1, -6.5], [15.1, 3], [15.87, 3], [20.37, 0], [20.37, -.5]]; const lg = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), 96); add(lg, mat('#7e9559', {side: THREE.DoubleSide})); }
  // дно котлована под спиралью
  { const d = new THREE.Mesh(new THREE.CircleGeometry(15.1, 48), mat('#4a3f2e')); d.rotation.x = -Math.PI/2; d.position.y = -3.7; g.add(d); }
  // спираль террас (полярная сетка)
  { const NA = 1440, NR = 130, R1 = 3.0, R2 = 15.1, pos = [], col = [], idx = [];
    const cT = new THREE.Color('#8fae62'), cW = new THREE.Color('#b5a58a');
    for (let a = 0; a <= NA; a++) { const phi = a/NA*2*Math.PI; for (let r = 0; r <= NR; r++) { const rr = R1+(R2-R1)*r/NR; const lv0 = domeLevel(rr, phi);
        const lvN = domeLevel(rr+.12, phi), steep = Math.abs(lv0-lvN) > .1;
        pos.push(rr*Math.cos(phi), lv0, rr*Math.sin(phi)); const c = steep ? cW : cT; col.push(c.r, c.g, c.b); } }
    for (let a = 0; a < NA; a++) for (let r = 0; r < NR; r++) { const i = a*(NR+1)+r, j = (a+1)*(NR+1)+r; idx.push(i, j, i+1, i+1, j, j+1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}); add(geo, m); }
  // пруд
  { const p = new THREE.Mesh(new THREE.CircleGeometry(3, 32), mat('#5aa0c8')); p.rotation.x = -Math.PI/2; p.position.y = -3.3; g.add(p); }
  // цоколь
  add(new THREE.CylinderGeometry(15.12, 15.12, 1.4, 64, 1, true), mat('#b9b4a7', {side: THREE.DoubleSide})).position.y = 3.65;
  // каркас купола: 18V, ¼ сферы
  { const ico = new THREE.IcosahedronGeometry(16.9, 17), p = ico.attributes.position, keep = [];
    const zc = -4.558;
    for (let i = 0; i < p.count; i += 3) { let cy = 0; for (let k = 0; k < 3; k++) cy += p.getY(i+k)/3; if (cy+zc >= 3.0) for (let k = 0; k < 3; k++) keep.push(p.getX(i+k), p.getY(i+k)+zc, p.getZ(i+k)); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); cg.computeVertexNormals();
    mesh(cg, mat('#bfe3ee', {transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false}), g, info, false);
    const wf = new THREE.LineSegments(new THREE.WireframeGeometry(cg), new THREE.LineBasicMaterial({color: '#c3924b'})); g.add(wf); }
  // хозпомещение в насыпи (север) и дымоходы
  { const bi = '<b>Хозпомещение в насыпи</b>12 × 6 м: котельная, дровяник, фильтрация пруда; снаружи видны фасад и два дымохода';
    add(ext([[14, -1.5], [14, 3], [21, 3], [24.5, 0], [24.5, -1.5]], -7.5, 7.5), grass, true, bi);
    const f = mesh(new THREE.BoxGeometry(6, 2.2, .15), mat('#e2d7c0'), g, bi); f.position.set(0, 1.9, -21.2); f.rotation.x = .25;
    for (const x of [-2, 2]) { const c = mesh(new THREE.CylinderGeometry(.2, .2, 3.4, 10), mat('#5d6a74'), g, bi); c.position.set(x, 4.5, -19.5); } }
  // вход: лестница в цоколе, юго-восток
  { const st = new THREE.Group(); st.rotation.y = -Math.PI*3/4; // «север» ext → юго-восток
    mesh(ext([[15, 1.55], [15, 1.65], [20.4, 0], [20.4, -.1]], -1.25, 1.25), mat('#c8c0ae'), st, '<b>Вход</b>11 ступеней с земли на +1,65, затем проём на первый виток'); g.add(st); }
  parent.add(g); domeGroup = g; placeDome();
}
function placeDome() {
  if (!domeGroup) return; const th = DM.rot*Math.PI/180;
  let s = 0; for (const [u, v] of [[0,0],[12,0],[-12,0],[0,12],[0,-12]]) s += sample(Z, DM.x+u, DM.y+v);
  domeGroup.position.set(DM.x-CX, (s/5-BASE)*ex, DM.y-CY); domeGroup.rotation.y = -th;
  holeU.value.set(DM.x-CX, DM.y-CY, 15.1, 0);
  const lb = labels.find(l => l.dome); if (lb) { lb.xy[0] = DM.x; lb.xy[1] = DM.y; }
}
function setDome(p) {
  if (!p) return; if (isFinite(p.x)) DM.x = +p.x; if (isFinite(p.y)) DM.y = +p.y; if (isFinite(p.rot)) DM.rot = +p.rot;
  VIEWS['Купол'] = [DM.x, DM.y, 0, .5, 110]; placeDome(); renderer.shadowMap.needsUpdate = true; req();
}
addEventListener('message', e => { if (e.data && e.data.dome) setDome(e.data.dome); });
try { const bc2 = new BroadcastChannel('radutino-dome'); bc2.onmessage = e => { if (e.data && e.data.dome) setDome(e.data.dome); }; } catch (e) {}
addEventListener('storage', e => { if (e.key === 'radutino.dome.v2') { try { setDome(JSON.parse(e.newValue)); } catch (_) {} } });

function build() {
  if (root) { scene.remove(root); root.traverse(o => { if (o.geometry && ![gTrunk, gCrown, gBush, gCone, gStem].includes(o.geometry)) o.geometry.dispose(); }); }
  root = new THREE.Group(); scene.add(root); pickables = [];
  const names = ['terrain','trees','berries','film','net','water','build','fence','wild'];
  groups = {}; for (const n of names) { groups[n] = new THREE.Group(); root.add(groups[n]); }
  const G = groups;

  /* земля */
  const pos = new Float32Array(W*H*3), uv = new Float32Array(W*H*2), idx = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const i = r*W+c; pos.set([c-CX, isNaN(Z[i]) ? 0 : lv(Z[i]), r-CY], i*3); uv.set([(c+.5)/W, 1-(r+.5)/H], i*2);
  }
  const ok = i => !isNaN(Z[i]);
  for (let r = 0; r < H-1; r++) for (let c = 0; c < W-1; c++) {
    const a = r*W+c, b = a+1, d = a+W, e = d+1;
    if (ok(a) && ok(d) && ok(b)) idx.push(a, d, b);
    if (ok(b) && ok(d) && ok(e)) idx.push(b, d, e);
  }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); tg.setIndex(idx); tg.computeVertexNormals();
  const tmat = new THREE.MeshLambertMaterial({map: tex});
  tmat.onBeforeCompile = sh => { sh.uniforms.uHole = holeU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform vec4 uHole;').replace('void main() {', 'void main() {\n if (uHole.z > 0. && distance(vWp.xz, uHole.xy) < uHole.z) discard;'); };
  mesh(tg, tmat, G.terrain, null, false);

  /* деревья */
  plants(P.trees.map(t => [t[0], t[1], t[2], KIND[t[3]] || '']), G.trees);
  // существующие деревья
  const old = (xy, name, h, d, c, trunk, note) => { if (!xy) return; const [x, y] = xy;
    const info = `<b>${name}</b>${note}`;
    inst(gTrunk, [{p: V(x, y, -.1), s: [d*.07, h*.5, d*.07], col: trunk}], G.trees);
    inst(gCrown, [[0,0,0,1], [.22,.08,-.06,.6], [-.2,.14,.05,.62], [.04,-.22,.08,.55], [-.06,.2,.14,.55]].map(([a, b, e, k], i) =>
      ({p: V(x, y, h*(.66+e)).add(new THREE.Vector3(a*d, 0, b*d)), s: [d*k*(i?1:.85), h*.6*k, d*k*(i?1:.85)], r: i, col: c, info})), G.trees); };
  old(P.oak, 'Старинный дуб', 22, 20, '#3f5f27', '#5a4632', 'существующее дерево, сохраняется; крона около 20 м');
  old(P.birch, 'Большая берёза', 22, 14, '#8fb05a', '#e8e6dc', 'существующее дерево у пасеки, крона около 14 м');
  old(P.wildpear, 'Дикая груша', 9, 8, '#5d7f33', '#5a4632', 'существующее дерево, крона около 8 м');
  // кустарники у валоканав
  const sh = [];
  for (const s of P.shrubs) for (const q of s.pl) sh.push([q[0], q[1], s.c === 'curr' ? 'Смородина чёрная' : 'Жимолость', s.c === 'curr' ? 'смородина чёрная и красная у валоканавы' : 'жимолость съедобная, полутень']);
  plants(sh, G.trees);
  inst(gBush, D.wild.map((q, i) => ({p: V(q[0], q[1], .7), s: [1.6+jit(i)*1.4, 1.4+jit(i+1)*1.2, 1.6+jit(i)*1.4], r: i, col: ['#5f7a45','#6c8450','#56703f'][i%3], info: '<b>Существующая растительность</b>куст по топосъёмке'})), G.wild);

  /* ягодники */
  const blue = [], rasp = [], posts = [], arms = [], filmPos = [], netPosts = [];
  let blueIdx = 0;
  const bk = age < .4 ? .35 : age < .8 ? .75 : 1;
  for (const r of P.rows) {
    const isBlue = r.c === 'blue';
    const info = `<b>${isBlue ? 'Голубика' : 'Малина'}, ряд № ${r.id}</b>${Math.round(r.len)} пог. м, ${r.n} растений`;
    if (isBlue) {
      resample(r.p, .8).forEach((p, i) => { const k = bk*(.85+jit(i+r.id*31)*.3);
        blue.push({p: V(p[0], p[1], .15+.6*k), s: [.95*k, 1.45*k, .95*k], r: i, col: ['#5c7f86','#678b7a','#4f7672'][(r.id/3|0)%3], info}); });
      ribbon(r.p, 1.1, (x, y) => gz(x, y)+.28, mat('#7a563a'), G.berries, info, false);
      // навес: полоса над рядом и опоры в каждом третьем ряду
      ribbon(r.p, 3.05, (x, y) => gz(x, y)+3.15, mat('#2f3a33', {transparent: true, opacity: .23, depthWrite: false}), G.net, null, false);
      if (blueIdx++ % 3 === 0) { const line = resample(r.p, 11);
        const l = r.p[r.p.length-1]; line.push([l[0], l[1], 0]);
        line.forEach(p => netPosts.push({p: V(p[0], p[1]), s: [.18, 3.25, .18], col: '#8a6b47', info: '<b>Опора сетчатого навеса</b>навес над голубикой, высота 3,0–3,3 м'}));
        for (let j = 1; j < line.length; j++) { const a = V(line[j-1][0], line[j-1][1], 3.22), b = V(line[j][0], line[j][1], 3.22);
          const g = new THREE.BufferGeometry().setFromPoints([a, b]); G.net.add(new THREE.Line(g, new THREE.LineBasicMaterial({color: '#39423c'}))); }
      }
    } else {
      resample(r.p, .5).forEach((p, i) => { const k = bk*(.8+jit(i+r.id*17)*.4);
        rasp.push({p: V(p[0], p[1], .72*k), s: [.55*k, 1.5*k, .55*k], r: i, col: r.id % 2 ? '#4e7f35' : '#5c8c3b', info}); });
      const line = resample(r.p, 5);
      line.forEach(p => { posts.push({p: V(p[0], p[1]), s: [.12, 2.5, .12], col: '#8a6b47', info});
        for (const [h, w] of [[.9, .7], [1.5, .9], [2.2, 1.9]]) arms.push({p: V(p[0], p[1], h), s: [.07, .07, w], r: -p[2], col: h > 2 ? '#2c2f31' : '#8a6b47'}); });
      const fine = resample(r.p, 2);
      for (let j = 1; j < fine.length; j++) {
        const a = fine[j-1], b = fine[j], ahead = fine[Math.min(fine.length-1, j+2)];
        if (Math.abs(Math.atan2(Math.sin(ahead[2]-a[2]), Math.cos(ahead[2]-a[2]))) > .6) continue; // на крутых поворотах шпалера разрывается
        const pt = (p, s) => V(p[0]-Math.sin(p[2])*s*.95, p[1]+Math.cos(p[2])*s*.95, s ? 2.2 : 2.5);
        for (const s of [-1, 1]) quad(pt(a, s), pt(a, 0), pt(b, s), pt(b, 0), filmPos);
      }
    }
  }
  inst(gBush, blue, G.berries); inst(gBush, rasp, G.berries);
  inst(gStem, posts, G.berries);
  inst(new THREE.BoxGeometry(1, 1, 1), arms, G.berries, false);
  tri(filmPos, mat('#eef6fb', {transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false, emissive: '#3a4448'}), G.film, '<b>Плёночное укрытие малины</b>двускатное над каждым рядом: конёк 2,5 м, ширина 1,9 м', false);
  inst(gStem, netPosts, G.net);

  /* пруды и плотины */
  water(resPoly, 181.0, G.water, `<b>Пруд-накопитель</b>зеркало ${Math.round(P.pondInfo.water || 1068).toLocaleString('ru-RU')} м², полезный объём около ${Math.round(P.pondInfo.useful).toLocaleString('ru-RU')} м³, глубина до 2,2 м`);
  water(pond2, 181.0, G.water, '<b>Пруд у домов</b>около 2 200 м², глубина до 2 м');
  P.crays.forEach(c => water(c.poly, c.W, G.water, `<b>Пруд для раков № ${c.n}</b>зеркало ${c.area} м², урез ${String(c.W).replace('.', ',')} м`));
  const earth = mat('#8d8a55');
  for (const r of P.pondInfo.embRuns) dam(r, 181.3, 3, 2.5, earth, G.water, '<b>Плотина пруда-накопителя</b>гребень 3 м, высота до 0,9 м');
  dam(P.pond2.dam, 181.3, 3, 3, earth, G.water, '<b>Плотина пруда у домов</b>гребень 3 м, высота до 0,6 м');
  for (const c of P.crays) dam(c.dam, c.W+.3, 2.5, 2.5, earth, G.water, '<b>Перемычка пруда</b>гребень 2,5 м');

  /* постройки */
  const wood = mat('#b0855a'), roofC = mat('#6b3a30'), deck = mat('#c9a878'), metal = mat('#5d6a74');
  for (const h of P.houses) {
    const info = `<b>${h.name}</b>брус, 10,8 × 8,4 м, терраса к западу`;
    const y = Math.max(...h.body.map(a => gz(a[0], a[1]))) + .35;
    prism(h.body, y-1, y+3.1, wood, G.build, info); gableRoof(h.body, y+3.1, 2.3, .5, roofC, G.build, info);
    prism(h.terrace, y-1, y, deck, G.build, info); prism(h.porch, y-1, y, deck, G.build, info);
    for (const [x, z] of h.posts) box(x, z, 0, .15, .15, 2.8, y, wood, G.build);
    gableRoof(h.terrace, y+2.8, .35, .15, roofC, G.build, info);
    const c = center(h.body);
    for (let i = 0; i < 4; i++) { const a = h.body[i], b = h.body[(i+1)%4], ang = Math.atan2(b[1]-a[1], b[0]-a[0]), L = Math.hypot(b[0]-a[0], b[1]-a[1]);
      for (const t of L > 9 ? [.22, .5, .78] : [.3, .7]) { const x = a[0]+(b[0]-a[0])*t, z = a[1]+(b[1]-a[1])*t, ox = x-c[0], oz = z-c[1], l = Math.hypot(ox, oz);
        box(x+ox/l*.03, z+oz/l*.03, ang, 1.2, .1, 1.2, y+1, mat('#37566b'), G.build); } }
  }
  for (const h of P.sheds) {
    const info = '<b>Хозблок</b>брус, 6 × 6 м';
    const y = Math.max(...h.body.map(a => gz(a[0], a[1]))) + .2;
    prism(h.body, y-1, y+2.6, wood, G.build, info); gableRoof(h.body, y+2.6, 1.5, .4, roofC, G.build, info);
  }
  const WH = P.wh, fl = lv(179.4)+.05;
  const rect = p => { const xs = p.map(a => a[0]), ys = p.map(a => a[1]); return [(Math.min(...xs)+Math.max(...xs))/2, (Math.min(...ys)+Math.max(...ys))/2, Math.max(...xs)-Math.min(...xs), Math.max(...ys)-Math.min(...ys)]; };
  const block = (p, y0, h, m, info) => { const [x, y, a, b] = rect(p); return box(x, y, 0, a, b, h, y0, m, G.build, info); };
  { const info = '<b>Навес-склад 14 × 9 м</b>открыт на юг: кладовая, мини-трактор, тара, сортировка, приёмка';
    for (const [x, y] of WH.cols) box(x, y, 0, .2, .2, 3, fl, wood, G.build, info);
    for (const w of WH.shedWalls) for (let i = 1; i < w.length; i++) { const a = w[i-1], b = w[i]; box((a[0]+b[0])/2, (a[1]+b[1])/2, Math.atan2(b[1]-a[1], b[0]-a[0]), Math.hypot(b[0]-a[0], b[1]-a[1]), .15, 2.9, fl, mat('#a8a08e'), G.build, info); }
    gableRoof(WH.shedRoof, fl+3, 1.4, 0, metal, G.build, info);
    const cold = '<b>Холодильник 9 × 9 м</b>предохлаждение на 4 паллеты, хранение на 14 паллет при 0…+1 °С, экспедиция';
    block(WH.cold, fl, 3.2, mat('#e9eef2'), cold); block([[127.8,286.8],[137.2,286.8],[137.2,296.2],[127.8,296.2]], fl+3.2, .2, mat('#9aa7b0'), cold);
    for (const d of WH.doors) { const a = d.p[0], b = d.p[1]; box((a[0]+b[0])/2, (a[1]+b[1])/2, Math.atan2(b[1]-a[1], b[0]-a[0]), 1.2, .18, 2.2, fl, metal, G.build, cold); }
    block(WH.canopy, fl+2.8, .12, mat('#dfe5ea'), '<b>Козырёк-переход</b>');
    block(WH.kkb, fl, 1.6, metal, '<b>Компрессорно-конденсаторный блок</b>');
    block(WH.ramp, fl, .2, mat('#9a9a94'), '<b>Рампа</b>');
    const rf = '<b>Место рефрижератора</b>';
    const [rx, ry, rw, rl] = rect(WH.reefer);
    box(rx, ry+.9, 0, rw, rl-2.2, 2.5, fl+1.1, mat('#f4f6f7'), G.build, rf); box(rx, ry+rl/2-.8, 0, rw, 1.6, 2.4, fl+.5, mat('#2f6f8f'), G.build, rf);
    for (const o of [-2.4, -1.2, 2.4]) box(rx, ry+o, 0, rw+.1, .9, .9, fl, mat('#222222'), G.build);
  }
  // насосная и ёмкости
  const HG = P.hozG, HZ = (a, b) => [HG.c[0]+HG.u[0]*a+HG.p[0]*b, HG.c[1]+HG.u[1]*a+HG.p[1]*b];
  { const body = [HZ(-6.5,-4), HZ(-1.5,-4), HZ(-1.5,1), HZ(-6.5,1)], y = Math.max(...body.map(a => gz(a[0], a[1])))+.1, info = '<b>Насосная</b>узел водоподготовки';
    prism(body, y-.8, y+2.5, mat('#8f7a5c'), G.build, info); gableRoof(body, y+2.5, 1.1, .3, metal, G.build, info);
    for (const a of [1.5, 5]) { const [x, z] = HZ(a, -1.5); const t = mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.6, 20), mat('#5aa0c8'), G.build, '<b>Ёмкость 10 м³</b>'); t.position.copy(V(x, z, 1.3)); } }
  // пасека
  { const a = P.apiary; [[-2.4,-1.2],[0,-1.2],[2.4,-1.2],[-1.2,1.2],[1.2,1.2]].forEach((o, i) => { const x = a[0]+o[0], y = a[1]+o[1], info = '<b>Пасека</b>5 ульев';
      box(x, y, 0, .7, .6, .75, gz(x, y)+.2, mat(['#e2b93b','#6f9ec4','#e9e4d4','#c96a4a','#86a86a'][i]), G.build, info); box(x, y, 0, .85, .75, .15, gz(x, y)+.95, metal, G.build, info); }); }

  /* забор и ворота */
  const fp = P.posts.map(q => ({p: V(q[0], q[1]), s: [.12, 1.9, .12], col: '#565c55'}));
  inst(gStem, fp, G.fence);
  for (const f of P.fence) { const pts = resample(f, 2), pos2 = [];
    for (let j = 1; j < pts.length; j++) { const a = pts[j-1], b = pts[j]; if (Math.hypot(b[0]-a[0], b[1]-a[1]) > 3) continue; quad(V(a[0], a[1], .15), V(a[0], a[1], 1.75), V(b[0], b[1], .15), V(b[0], b[1], 1.75), pos2); }
    tri(pos2, mat('#3d463f', {transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false}), G.fence, '<b>Забор</b>сетка на столбах, около 1 550 м', false); }
  { const a = P.gate.a, b = P.gate.b, ang = Math.atan2(b[1]-a[1], b[0]-a[0]), L = Math.hypot(b[0]-a[0], b[1]-a[1]), x = (a[0]+b[0])/2, y = (a[1]+b[1])/2;
    box(x, y, ang, L, .12, 1.5, gz(x, y)+.25, mat('#a8372c'), G.fence, '<b>Западные ворота</b>ширина 4 м'); }

  buildGreenhouse(G.build); buildDome(G.build);
  applyLayers(); renderer.shadowMap.needsUpdate = true; render();
}

/* ---------- подписи ---------- */
const lbox = document.getElementById('labels');
const LB = [['Пруд-накопитель', center(resPoly), 3], ['Пруд у домов', center(pond2), 3], ['Пруды для раков', center(P.crays[1].poly), 4], ['Дома', center(P.houses[0].body.concat(P.houses[1].body)), 9], ['Хозблок', P.sheds[0].c, 7], ['Склад и холодильник', [124, 292], 8], ['Пасека', P.apiary, 4], ['Старинный дуб', P.oak, 27], ['Берёза', P.birch, 27], ['Дикая груша', P.wildpear, 12], ['Голубика', [175, 140], 5], ['Малина', center(P.rows.find(r => r.id === 30).p), 5], ['Ручей', [282, 269], 3], ['Сад', [190, 320], 14], ['Ворота', P.gate.b, 4]];
for (const [t, xy, h] of LB) { const el = document.createElement('div'); el.className = 'lbl'; el.textContent = t; lbox.append(el); labels.push({el, xy, h}); }
labels.push({el: (() => { const el = document.createElement('div'); el.className = 'lbl'; el.textContent = 'Теплица'; lbox.append(el); return el; })(), xy: [GH.x, GH.y], h: 6, gh: true});
labels.push({el: (() => { const el = document.createElement('div'); el.className = 'lbl'; el.textContent = 'Купол «Спираль»'; lbox.append(el); return el; })(), xy: [DM.x, DM.y], h: 12, dome: true});
let showLabels = true;
const tmp = new THREE.Vector3();
function render() {
  renderer.render(scene, camera);
  const ui = ['.panel', '.north', '.info'].map(q => document.querySelector(q)).filter(e => e && !e.hidden).map(e => e.getBoundingClientRect());
  for (const l of labels) {
    tmp.copy(V(l.xy[0], l.xy[1], l.h*(l.h > 8 ? Math.max(age, .4) : 1))).project(camera);
    const vis = showLabels && tmp.z < 1 && Math.abs(tmp.x) < 1 && Math.abs(tmp.y) < 1;
    l.el.style.display = vis ? '' : 'none';
    if (vis) {
      l.el.style.left = (tmp.x+1)/2*innerWidth+'px'; l.el.style.top = (1-tmp.y)/2*innerHeight+'px';
      const r = l.el.getBoundingClientRect();
      if (ui.some(u => r.left < u.right && r.right > u.left && r.top < u.bottom && r.bottom > u.top)) l.el.style.display = 'none';
    }
  }
  const d = camera.getWorldDirection(tmp);
  document.getElementById('needle').style.transform = `rotate(${-Math.atan2(d.x, -d.z)}rad)`;
}
let raf = 0; const req = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
controls.addEventListener('change', req);

/* ---------- интерфейс ---------- */
const LAYERS = [['trees','Деревья и кусты',true], ['berries','Ягодники и шпалеры',true], ['film','Плёнка над малиной',true], ['net','Сетчатый навес над голубикой',true], ['water','Пруды и плотины',true], ['build','Постройки и пасека',true], ['fence','Забор',true], ['wild','Кусты по топосъёмке',true], ['labels','Подписи',true]];
const state = Object.fromEntries(LAYERS.map(l => [l[0], l[2]]));
function applyLayers() { for (const k in state) if (groups[k]) groups[k].visible = state[k]; showLabels = state.labels; }
for (const [k, name] of LAYERS) {
  const l = document.createElement('label'), c = document.createElement('input'); c.type = 'checkbox'; c.checked = state[k];
  c.onchange = () => { state[k] = c.checked; applyLayers(); renderer.shadowMap.needsUpdate = true; req(); };
  l.append(c, name); document.getElementById('layers').append(l);
}
function press(box, b) { for (const x of box.children) x.setAttribute('aria-pressed', x === b); }
for (const b of document.querySelectorAll('#ages button')) b.onclick = () => { age = +b.dataset.age; press(b.parentNode, b); build(); };
for (const b of document.querySelectorAll('#relief button')) b.onclick = () => { ex = +b.dataset.ex; press(b.parentNode, b); build(); };
// ракурс: цель (x, y), азимут (откуда смотрим, 0 = с юга), высота, расстояние
const VIEWS = {'Общий': [205,200,0,.75,500], 'Сверху': [205,205,0,1.56,560], 'Ягодники': [170,170,.5,.42,150], 'Дома': [385,150,-1.1,.42,85], 'Склад': [122,293,2.55,.62,58], 'Пруды': [285,100,.9,.55,140], 'Сад и раки': [200,320,.2,.5,170], 'Теплица': [GH.x, GH.y, 0, .45, 75], 'Купол': [DM.x, DM.y, 0, .5, 110]};
function view(name) {
  const [x, y, az, el, dist] = VIEWS[name], far = name === 'Общий' || name === 'Сверху' ? Math.max(1, 1.25/camera.aspect) : 1;
  controls.target.copy(V(x, y, 0));
  camera.position.set(Math.sin(az)*Math.cos(el), Math.sin(el), Math.cos(az)*Math.cos(el)).multiplyScalar(dist*far).add(controls.target);
  controls.update(); req();
}
for (const n in VIEWS) { const b = document.createElement('button'); b.textContent = n; b.onclick = () => view(n); document.getElementById('views').append(b); }

const ray = new THREE.Raycaster(), info = document.getElementById('info'); let down = null;
renderer.domElement.addEventListener('pointerdown', e => down = e.isPrimary ? [e.clientX, e.clientY] : null);
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX-down[0], e.clientY-down[1]) > 5) return;
  ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2-1, 1-e.clientY/innerHeight*2), camera);
  const hit = ray.intersectObjects(pickables.filter(o => o.parent.visible), false)[0];
  const html = hit && (hit.object.userData.infos ? hit.object.userData.infos[hit.instanceId] : hit.object.userData.info);
  info.hidden = !html; if (html) info.innerHTML = html;
});
addEventListener('orientationchange', () => setTimeout(() => dispatchEvent(new Event('resize')), 300));
addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); req(); });

if (innerWidth < 640) document.getElementById('det').open = false;
build(); view('Общий');
document.getElementById('msg').remove();
window.__app = {view, render, setGH, GH, setDome, DM};
try { parent !== window && parent.postMessage({ghReady: true}, '*'); } catch (e) {}
