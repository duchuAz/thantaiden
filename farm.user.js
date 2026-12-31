// ==UserScript==
// @name         Last Dig Farm Bot
// @namespace    duchuAz/thantaiden
// @version      1.2.2
// @description  Farm gold/xp tren lastdig.com (ban farm.txt): auto start, auto Play, auto reconnect
// @author       duchuAz
// @match        https://lastdig.com/*
// @match        https://www.lastdig.com/*
// @run-at       document-idle
// @grant        none
// @inject-into  page
// @noframes
// ==/UserScript==

(async () => {
  console.log('[LastDigFarm] userscript v1.2 start', location.href);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const toast = (msg) => { try { const d = document.createElement('div'); d.id='ld-farm-err'; d.style.cssText='position:fixed;left:8px;bottom:8px;z-index:2147483647;background:#a00;color:#fff;padding:8px 12px;font:12px monospace;border-radius:6px;max-width:80vw'; d.textContent = msg; document.body.appendChild(d); } catch(e){} };
  try {
    // Tab moi/da dong: khong co th-visit thi ld-visit cu vo dung -> xoa de bootstrap tu bam Play
    if (!sessionStorage.getItem('th-visit')) { try { localStorage.removeItem('ld-visit'); } catch (e) {} }
    const ready = () => !!(sessionStorage.getItem('th-visit') || [...document.querySelectorAll('button')].some(b => b.offsetParent !== null && /^Play/.test((b.innerText || '').trim())));
    for (let i = 0; i < 60 && !ready(); i++) await sleep(250);
    await sleep(100);
    /* ===== BEGIN farm.txt ===== */
/* =====================================================================
 * LAST DIG — BOT v2 (bản dán vào Console trình duyệt)
 * Cách dùng: mở https://lastdig.com/ (đã đăng nhập), F12 -> Console,
 *            dán TOÀN BỘ file này -> Enter.  Bot tự kết nối (resume) + tự đào.
 * Lệnh sau khi dán:  LD.stop() | LD.status() | LD.hunt() | LD.mode("farm"|"hunt") | LD.state
 * Mode "hunt": tự lọc vùng đào theo clue/note + tự đi 4 site (harbour,mills,temple,wreck) lấy note
 *              khi clue mở (clue đầu tiên mở ở mốc 120k digs toàn server). Chưa có clue → đào như farm.
 * ===================================================================== */
try { if (window.LD && window.LD.stop) window.LD.stop(); } catch (e) {}
/* =====================================================================
 * Last Dig — bot tự đào (chạy trong tab lastdig.com)
 *
 *   LD.start()      vào round (resume phiên sẵn có) + bắt đầu đào
 *   LD.stop()       dừng
 *   LD.status()     xem trạng thái
 *   LD.mode("hunt"|"farm"|"notes")
 *   Bản farm (đang chạy): bỏ clue/vùng, đào liên tục lấy gold/xp, vừa chạy vừa ấn đào,
 *   tránh vùng quá dày hố, tự roam xa tới vùng hố vừa phải; PvP: chạy vùng ít người đào + vung xẻng.
 *   LD.box(x0,z0,x1,z1)   vùng quét (mặc định: cả đảo)
 *
 * Ghi chú kỹ thuật đã đo được trên server:
 *   - tốc độ đi tối đa ~6.2 m/s (quá sẽ bị "back" trả về vị trí thật)
 *   - đào phải cách vị trí server < 2.05m, cách hố cũ >= 1.45m
 *   - chu kỳ đào >= 3.7s; server trả dug{ok,why: dug|blocked|far|fast}
 *   - tọa độ đào phải làm tròn 2 chữ số
 * ===================================================================== */
(function () {
  if (window.LD && window.LD.alive) return window.LD;

  const V = 8;                       // protocol version
  const DIG_REACH = 1.15 + 0.9;      // Un + nee
  const COOLDOWN = 3700 + 400;       // df + Vo
  const STEP_LEN = 0.55;             // m/bước (<=0.6 để through() bỏ qua check vật cản giữa đường)
  const STEP_MIN = 0.15;
  const SPEED = 5.0;                 // m/s (server cho tối đa ~6.2)
  const PATH_MS = 250;
  const STEP = 1.6;                  // lưới quét: mọi điểm đất cách nút gần nhất <= 1.13m < tầm đào 2.05
  const ISLAND = [-912, -762, 912, 1214]; // biên đảo (bo=1824, zo=1976, un=-762)

  /* Mốc địa danh (mảng mh trong bundle) — cơ sở suy vùng kho báu */
  const LAND = {
    village:[-52,-42], lighthouse:[72,-86], bay:[-14,-24], wood:[28,-28],
    farm:[-14,106], mills:[210,27], bridge:[151,133], tower:[128,248],
    wreck:[288,292], camp:[24,338], alley:[-46,156], temple:[-72,214],
    harbour:[-184,213], fold:[-150,336], shrine:[70,618], circle:[214,536],
    ship:[-214,552], pine:[22,540], lagoon:[-92,526], southmill:[132,486],
    olives:[-186,44], chapel:[-264,-116], hives:[-276,146], cape:[318,204],
    ridge:[-340,-468], valley:[-60,-325], abbey:[290,-508], eastmill:[575,-96],
    springs:[660,198], cove:[558,555], orchard:[-600,-119], westgate:[-558,212],
    fort:[-580,540], pines:[-290,902], oasis:[30,835], sanctuary:[284,997],
    yellow:[-122,66],
  };
  const SITES = [[-180,217],[213,35],[-72,224],[280,292]]; // 4 trạm thư (Ar trong bundle, bán kính đọc 10 m)
  const LT = [["springs","temple"],["westgate","harbour"],["lighthouse","lagoon"],["circle","olives"]];

  const leq = (p,a,b) => ((p[0]-a[0])**2+(p[1]-a[1])**2) <= ((p[0]-b[0])**2+(p[1]-b[1])**2);
  /* clue i có đúng với điểm p không (port Ug từ bundle) */
  function clueOK(p, i, riddles, got) {
    if (riddles && i >= 4 && LT[i-4]) return leq(p, LAND[LT[i-4][0]], LAND[LT[i-4][1]]) === got;
    const o = (a,b) => leq(p, LAND[a], LAND[b]);
    switch (i) {
      case 0: return (p[1] <= LAND.tower[1]) === got;
      case 1: return (p[0] >= LAND.farm[0]) === got;
      case 2: { const c = clueOK(p,0,0,true) ? ["valley","farm"] : ["oasis","camp"]; return o(c[0],c[1]) === got; }
      case 3: { const c = clueOK(p,1,0,true) ? ["springs","tower"] : ["westgate","temple"]; return o(c[0],c[1]) === got; }
      case 4: return o("chapel","wreck") === got;
      case 5: return (p[1] <= LAND.temple[1]) === got;
      case 6: return o("lighthouse","lagoon") === got;
      case 7: return o("circle","olives") === got;
    }
    return true;
  }
  function regionOK(p, hunt) {
    if (!hunt) return true;
    const cl = hunt.clues || [];
    for (let i = 0; i < cl.length; i++) if (!clueOK(p, i, 0, cl[i])) return false;
    const nt = hunt.notes || [];
    for (let i = 0; i < nt.length; i++) {
      if (nt[i] === null || nt[i] === undefined) continue;
      if (!clueOK(p, i+4, hunt.riddles || 0, nt[i])) return false;
    }
    return true;
  }

  function huntInfo() {
    const h = S.scene && S.scene.hunt;
    if (!h) return null;
    const cl = h.clues || [], nt = h.notes || [];
    const ready = [];
    for (let e = 0; e < 4; e++) if (!h.riddles || e < cl.length) ready.push(e);
    const todo = ready.filter(e => nt[e] == null);
    let inR = 0, n = 0, i = 0;
    const step = Math.max(1, Math.floor((S.holeMap.size || 1) / 400));
    for (const pt of S.holeMap.values()) { if ((i++ % step) !== 0) continue; n++; if (regionOK(pt, h)) inR++; }
    return { round: h.round, riddles: h.riddles, clues: cl, notes: nt, sitesReady: ready, notesTodo: todo,
             regionPct: n ? +(inR / n * 100).toFixed(1) : null, noClue: cl.length === 0 };
  }
  function huntFilter() {                              // hunt + đã có clue/note
    if (S.mode !== "hunt" || !S.scene || !S.scene.hunt) return null;
    const h = S.scene.hunt;
    const on = (h.clues && h.clues.length) || (h.notes || []).some(v => v != null);
    return on ? h : null;
  }

  /* ---- từ điển nhóm cho anti-bot check "word that doesn't belong" ---- */
  const CATS = {
    animals:"ant bat bee bird calf camel cat caterpillar chicken cobra cow crab cub deer dinosaur dog donkey duck elephant firefly fish flock fly foal fox frog goat goose herd horse hyena jackalope kangaroo kitten koala ladybug lamb llama lobster mole monkey moose mouse octopus owl panda pegasus phoenix pig pony puppy rabbit rat seahorse shark sheep snail spider squirrel starwhale swan tiger tortoise turkey turtle whale wolf worm zebra",
    birds:"chicken crane duck eagle goose hawk heron owl parrot penguin pigeon raven robin sparrow swan turkey",
    sea:"anchor coral crab dolphin fish lobster octopus pearl seahorse seal shark shell squid whale",
    fruits:"apple apricot avocado banana berry cherry coconut date fig grape kiwi lemon lime mango melon orange peach pear pineapple plum pomegranate prune raisin strawberry watermelon",
    veg:"acorn artichoke asparagus beet broccoli cabbage carrot cauliflower celery corn cucumber eggplant garlic leaf leek lettuce mushroom onion pea pepper pinecone potato pumpkin radish root spinach squash tomato turnip zucchini",
    tools:"anvil axe brush chisel clamp drill file hammer hoe knife latch mallet nail needle net peg pickaxe plane pliers pot rake saw scissors screwdriver shovel spade spool stapler tap trowel vice wedge whisk wrench",
    vehicles:"airplane balloon barge bicycle biplane boat bus cab canoe car ferry glider helicopter kart kayak locomotive moped motorbike raft rocket sailboat scooter segway ship skate sledge submarine tank tractor train tram truck van wagon yacht",
    colors:"amber beige black blue bronze brown crimson cyan gold golden green grey indigo ivory lavender magenta maroon olive orange pink purple red salmon silver teal violet white yellow",
    weather:"blizzard breeze cloud cyclone dew drizzle drought flood fog frost hail haze humidity hurricane ice lightning mist rain rainbow sleet smog snow storm sun sunshine thunder thunderhead tornado wind",
    sky:"comet constellation eclipse galaxy meteor moon nebula orbit planet satellite saturn star sun universe",
    furniture:"armchair armoire bed bench bookcase cabinet chair couch cradle cupboard desk drawer dresser futon ottoman shelf sofa stool table wardrobe",
    clothes:"apron belt blouse boot boots bow cap cloak coat collar corset costume dress frock glove gloves goggles gown hat hoodie jacket jersey kimono mitten mittens necktie pajamas pants poncho robe sandal sari scarf shirt shoe shoes skirt sock socks suit sweater tie tricorn trousers tunic uniform veil vest wig",
    body:"abdomen ankle arm beard belly bone bones brain cheek chest chin ear elbow eye face feather finger flesh foot hair hand head heart heel hip intestine joint knee knuckle lip liver lung mouth muscle nail neck nerve nose palm rib shoulder sinew skin skull spine stomach temple thigh throat thumb toe tongue tooth waist wrist",
    places:"abbey bay beach camp castle cave chapel church city coast commons dell desert farm field forest garden glen grove harbour hill hives hollow isle jungle lagoon lighthouse marsh meadow mill moor mountain oasis orchard pine pines pond port ravine reef ridge river ruin sanctuary shore shrine spring springs temple tower town valley village westgate wood woods",
    music:"accordion bagpipes banjo bell bouzouki bugle cello clarinet cowbell cymbal drum fiddle flute gong gramophone guitar harmonica harp horn kazoo mandola mandolin maracas oboe organ piano piccolo pipes recorder saxophone sitar tabla tambourine triangle trombone trumpet tuba ukulele viola violin whistle xylophone",
    weapons:"arrow blade bomb bow cannon dagger grenade gun lance mace musket pistol shield spear sword",
    kitchen:"bottle bowl cup fork glass jug kettle knife ladle mug pan plate pot saucer skillet spoon teacup teapot tray whisk",
    writing:"book chalk diary drawing envelope folio ink journal letter manuscript map notebook novel page paper parchment pen pencil print script stamp tablet volume",
    toys:"ball balloon bat bear blocks die doll hoop jack jigsaw kite marble pinwheel puzzle rattle teddy top yoyo",
    nature:"acorn amber branch briar brook bush cactus cedar coral daisy fern flower grass grove heather herb iris ivy leaf lily moss mushroom oak palm pine pinecone pond reed root rose seed shrub soil stem stone thicket thorn tree vine willow",
    gems:"amber amethyst beryl diamond emerald garnet jade jasper opal pearl peridot quartz ruby sapphire topaz turquoise",
    coins:"cent denar dime dollar euro farthing florin franc levs mark penny peso shilling sovereign taler tin yuan",
    containers:"bag barrel basket bin bottle box bucket can case chest crate flask jar jug pail sack tub vase vat",
    roles:"adventurer alchemist astronaut bandit bard chef diver doctor dwarf explorer farmer guard king knight mage miner monk navigator pirate poet priest robot sailor shepherd spy thief viking wanderer wizard",
    magic:"amulet charm curse elixir glyph hex potion rune sigil spell talisman wand",
    time:"calendar century clock decade eternity hourglass minute moment second sundial watch",
    fishing:"bobber float hook line lure net reel sinker worm",
    days:"christmas dawn dusk easter friday holiday midnight monday noon saturday sunday thursday tuesday wednesday weekday weekend",
    objects:"anchor bell birdhouse bottle button camera candle candy clock comb compass costume crown detector door fossil glass horseshoe hourglass key lamp lantern lock mirror ornament phone pin rope sail scarecrow screw string telescope tile trophy umbrella vane vase whistle",
    sweets:"cake candy chocolate cookie doughnut honey jam pie pudding sugar"
  };

  const ALIAS = { paperplane:"plane", papercut:"paper" };
  const catsOf = (w) => {
    const k = (w || "").toLowerCase().replace(/[^a-z]/g, "") ;
    const n = ALIAS[k] || k;
    const out = [];
    for (const c in CATS) if ((" " + CATS[c] + " ").indexOf(" " + n + " ") >= 0) out.push(c);
    return out;
  };
  function oddPick(words) {
    const ws = (words || []).map(w => Array.isArray(w) ? (w[1] || w[0]) : w);
    const sets = ws.map(catsOf);
    let best = null;
    for (const cat in CATS) {
      const inC = sets.map(s => s.includes(cat));
      const cnt = inC.filter(Boolean).length;
      const outs = inC.map((v,i) => v ? -1 : i).filter(i => i >= 0);
      if (outs.length === 1 && cnt >= ws.length - 1) {
        const margin = cnt - sets.filter((s,i) => i !== outs[0] && s.length === 0).length;
        if (!best || cnt > best.cnt) best = { i: outs[0], cat, cnt, unknown: margin, other: sets[outs[0]] };
      }
    }
    return best;
  }
  const TS_SITE = "0x4AAAAAAHDC7f9Z9rbbEvb1";
  function loadTurnstile() {
    return new Promise((res) => {
      if (globalThis.turnstile && globalThis.turnstile.render) return res(true);
      const sc = document.createElement("script");
      sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      sc.onload = () => res(!!(globalThis.turnstile && globalThis.turnstile.render));
      sc.onerror = () => res(false);
      document.head.append(sc);
      setTimeout(() => res(!!(globalThis.turnstile && globalThis.turnstile.render)), 12000);
    });
  }
  async function tsToken(sitekey, action) {
    if (!await loadTurnstile()) { say("không tải được Turnstile"); return null; }
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:8px;bottom:8px;width:300px;height:78px;z-index:2147483647;background:#fff";
    document.body.append(host);
    return await new Promise(res => {
      let done=false, wid=null;
      const fin = (v) => { if (done) return; done=true; clearTimeout(t); try{ wid!==null && globalThis.turnstile.remove(wid); }catch{} host.remove(); res(v); };
      const t = setTimeout(()=>fin(null), 45000);
      try {
        wid = globalThis.turnstile.render(host, {
          sitekey: sitekey || TS_SITE, action: action || "check", appearance: "always",
          size: "flexible", theme: "light", "response-field": false,
          callback: fin, "error-callback": () => (fin(null), true), "unsupported-callback": () => fin(null),
        });
      } catch(e) { fin(null); }
    });
  }
  /* ---- tính biểu thức số học trong câu hỏi check ("How much is 4 + 9 + 3?") ---- */
  function calcExpr(str) {
    const t = String(str).toLowerCase()
      .replace(/multiplied by/g, "*").replace(/divided by/g, "/")
      .replace(/\bplus\b/g, "+").replace(/\bminus\b/g, "-").replace(/\btimes\b/g, "*")
      .replace(/[×÷]/g, m => m === "×" ? "*" : "/")
      .replace(/\sx\s/g, " * ")
      .replace(/[^0-9+\-*/().]/g, "");
    if (!/\d/.test(t) || !/[+\-*/]/.test(t)) return null;
    let i = 0;
    const factor = () => {
      if (t[i] === "(") { i++; const v = expr(); if (t[i] !== ")") throw 0; i++; return v; }
      if (t[i] === "-") { i++; return -factor(); }
      if (t[i] === "+") { i++; return factor(); }
      const j = i; while (i < t.length && /[0-9.]/.test(t[i])) i++;
      if (j === i) throw 0; return parseFloat(t.slice(j, i));
    };
    const term = () => {
      let v = factor();
      while (t[i] === "*" || t[i] === "/") { const op = t[i++]; const r = factor(); v = op === "*" ? v * r : v / r; }
      return v;
    };
    const expr = () => {
      let v = term();
      while (t[i] === "+" || t[i] === "-") { const op = t[i++]; const r = term(); v = op === "+" ? v + r : v - r; }
      return v;
    };
    try { const v = expr(); return i === t.length && isFinite(v) ? v : null; } catch (e) { return null; }
  }
  /* ---- trả lời câu hỏi anti-bot mới (ask + words + list) ---- */
  function askPick(c) {
    const ask = c.ask || {};
    const q = String(ask.en || ask.el || "").toLowerCase();
    const wRaw = c.words || [];
    const W = wRaw.map(w => Array.isArray(w) ? String(w[1] || w[0]) : String(w));
    const W2 = wRaw.map(w => Array.isArray(w) ? [String(w[1] || w[0]), String(w[0])] : [String(w), String(w)]);
    const L = (c.list || []).map(w => Array.isArray(w) ? String(w[1] || w[0]) : String(w));
    const lc = x => String(x).toLowerCase().trim();
    if (!q || !W.length) return -1;
    const am = q.match(/(?:how much is|how much does|what is|what's|calculate|compute|how much)\s+(.+?)\??$/);
    const av = calcExpr(am ? am[1] : q);
    if (av != null) for (let i = 0; i < W.length; i++) { const n = Number(W[i]); if (isFinite(n) && Math.abs(n - av) < 1e-6) return i; }
    const idxOfWord = (target) => {
      const t = lc(target);
      for (let i = 0; i < W.length; i++) if (lc(W[i]) === t || lc(W2[i][1]) === t) return i;
      return -1;
    };
    if (W.every(x => /^-?\d+(\.\d+)?$/.test(x.trim()))) {
      const nums = W.map(x => Number(x));
      if (/largest|biggest|greatest|highest|maximum|\bmax\b/.test(q)) return nums.indexOf(Math.max(...nums));
      if (/smallest|least|lowest|minimum|\bmin\b/.test(q)) return nums.indexOf(Math.min(...nums));
      if (/\beven\b/.test(q)) return nums.findIndex(n => n % 2 === 0);
      if (/\bodd\b/.test(q)) { const k = nums.findIndex(n => Math.abs(n % 2) === 1); if (k >= 0) return k; }
      const gt = q.match(/(?:than|over)\s+(-?\d+)/);
      if (gt && /more|greater|larger|bigger/.test(q)) { const k = nums.findIndex(n => n > +gt[1]); if (k >= 0) return k; }
      if (gt && /less|smaller|under/.test(q)) { const k = nums.findIndex(n => n < +gt[1]); if (k >= 0) return k; }
      const cl = q.match(/(?:closest|nearest)\s+to\s+(-?\d+)/);
      if (cl) { let bi = 0; for (let i = 1; i < nums.length; i++) if (Math.abs(nums[i] - +cl[1]) < Math.abs(nums[bi] - +cl[1])) bi = i; return bi; }
      if (/next|following|sequence|pattern/.test(q)) {
        const seq = (q.match(/-?\d+/g) || []).map(Number);
        if (seq.length >= 2) { const dd = seq[1] - seq[0]; let ok = true; for (let i = 2; i < seq.length; i++) if (seq[i] - seq[i-1] !== dd) ok = false;
          if (ok) { const k = nums.indexOf(seq[seq.length-1] + dd); if (k >= 0) return k; } }
      }
    }
    if (L.length && !/alphabet/.test(q)) {
      if (/second|third|fourth|fifth|sixth|seventh|first|1st|2nd|3rd|4th|5th|6th|last/.test(q)) {
        const ord = {first:0,"1st":0,second:1,"2nd":1,third:2,"3rd":2,fourth:3,"4th":3,fifth:4,"5th":4,sixth:5,"6th":5,seventh:6,last:L.length-1};
        let pos = -1;
        for (const k in ord) if (new RegExp("\\b" + k + "\\b").test(q)) { pos = ord[k]; break; }
        if (pos < 0) {
          const m = q.match(/(?:after|before|following|preceding)\s+([a-z\u0370-\u03ff\-]+)/);
          if (m) { const j = L.map(lc).indexOf(m[1]); if (j >= 0) pos = /before|preceding/.test(q) ? j - 1 : j + 1; }
        }
        if (/not in the list/.test(q)) { for (let i = 0; i < W.length; i++) if (!L.map(lc).includes(lc(W[i]))) return i; }
        else if (/in the list/.test(q) && pos < 0) { for (let i = 0; i < W.length; i++) if (L.map(lc).includes(lc(W[i]))) return i; }
        else if (pos >= 0 && pos < L.length) { const k = idxOfWord(L[pos]); if (k >= 0) return k; }
      }
      if (/how many\s+(?:words|items|entries|things)/.test(q)) { const k = W.findIndex(x => Number(x) === L.length); if (k >= 0) return k; }
      const ml = q.match(/how many letters.*?(?:word\s+|\bin\s+|does\s+)([a-z]+)/);
      if (ml) { const k = W.findIndex(x => Number(x) === ml[1].length); if (k >= 0) return k; }
      const mc = q.match(/how many\s+(.+?)\s+(?:are\s+)?(?:in|on)\s+the list/);
      if (mc) {
        const what = mc[1];
        const DAYS = 'monday tuesday wednesday thursday friday saturday sunday';
        const MONTHS = 'january february march april may june july august september october november december';
        let pool = null, cnt = null;
        if (/day|week/.test(what)) pool = DAYS;
        else if (/month/.test(what)) pool = MONTHS;
        else if (/vowel/.test(what)) cnt = L.join('').replace(/[^aeiou]/gi, '').length;
        else if (/instrument|music/.test(what)) pool = CATS.music;
        else if (/tool/.test(what)) pool = CATS.tools;
        else if (/vehicle|transport/.test(what)) pool = CATS.vehicles;
        else { const w1 = what.replace(/s$/, ''); for (const cat in CATS) if (cat === w1 || cat === what.trim()) { pool = CATS[cat]; break; } }
        if (pool) cnt = L.filter(x => (' ' + pool + ' ').includes(' ' + lc(x) + ' ')).length;
        if (cnt != null) {
          const NUMW = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
          for (let i = 0; i < W.length; i++) { const v = lc(W[i]); if (v === String(cnt) || v === NUMW[cnt]) return i; }
        }
      }
    }
    if (/alphabet|comes? first|comes? last/.test(q)) {
      const sorted = W.map((w, i) => [lc(w), i]).sort((a, b) => a[0] < b[0] ? -1 : 1);
      return /last/.test(q) ? sorted[sorted.length - 1][1] : sorted[0][1];
    }
    if (/longest|most letters|most characters/.test(q)) { let bi = 0; W.forEach((w, i) => { if (w.length > W[bi].length) bi = i; }); return bi; }
    if (/shortest|fewest letters|fewest characters/.test(q)) { let bi = 0; W.forEach((w, i) => { if (w.length < W[bi].length) bi = i; }); return bi; }
    const mc2 = q.match(/which (?:word |one )?is (?:a|an) ([a-z ]+?)(?:\?|$)/);
    if (mc2) {
      const cat = mc2[1].trim().replace(/s$/, '');
      let key = null; for (const k in CATS) if (k === cat || k === cat + 's') { key = k; break; }
      if (key) {
        const neg = /not/.test(q);
        for (let i = 0; i < W.length; i++) { const has = catsOf(W[i]).includes(key); if (neg ? !has : has) return i; }
      }
    }
    return -1;
  }
  async function solveCheck() {
    const c = S.check; if (!c || !c.id || S.answered.has(c.id)) return;
    if (c.words) {
      const ws = c.words.map(w => w[1] || w[0]);
      let i = askPick(c);
      let how = "ask";
      if (i < 0) {
        const p = oddPick(c.words);
        if (p) { i = p.i; how = "nhóm " + p.cat; }
      }
      if (i < 0) {                                   // heuristic chưa chắc → chờ LD.pick 6s, không thì đoán
        await new Promise(r => setTimeout(r, 6000));
        if (S.check !== c) return;
        const un = ws.map((w,k) => [catsOf(w).length, k]).sort((a,b)=>a[0]-b[0]);
        i = un[0][1]; how = "đoán";
        say("check: không chắc " + JSON.stringify(ws) + " ask=" + JSON.stringify((c.ask||{}).en||"") + " → đoán «" + ws[i] + "»");
      }
      const tok = (c.site && globalThis.turnstile && globalThis.turnstile.render) ? await tsToken(c.site) : null;
      if (S.check !== c) return;
      S.answered.add(c.id); send({t:"answer", id:c.id, x:i, ...(tok?{token:tok}:{})});
      say("check: trả lời «" + ws[i] + "» (" + how + ") token=" + (tok?"có":"KHÔNG"));
      S.tried.push(i);
      return;
    }
    if (c.board || c.sand) { if (S.answered.has(c.id)) return; S.answered.add(c.id); send({t:"other", id:c.id}); say("check " + (c.sand?"sand":"board") + " → xin đổi sang chữ (other)"); return; }
    const tok = (c.site && globalThis.turnstile && globalThis.turnstile.render) ? await tsToken(c.site) : null;
    send({t:"answer", id:c.id, ...(tok?{token:tok}:{})}); say("check: chỉ cần Continue token=" + (tok?"có":"KHÔNG"));
  }

  // server bỏ qua dig có n đã dùng trong phiên (kể cả sau resume) -> n phải luôn mới
  const nextNBase = () => {
    let v = 0;
    try { v = +localStorage.getItem("ld-nextN") || 0; } catch (e) {}
    return Math.max(v, Date.now() % 100000000);
  };
  const S = {
    alive:false, ws:null, id:null, round:null, scene:null, clock:0, t0:0, put:0,
    pos:{x:0,z:0,yaw:0}, digs:0, ok:0, blocked:0, taken:0, far:0, fast:0, finds:0, gold:0, xp:0,
    nextN:nextNBase(), lastDigAt:0, lastOkAt:Date.now(), pending:new Map(), grid:new Map(), why:{}, dugLog:[],
    target:null, queue:[], qi:0, mode:"farm", log:[], errors:[], box:ISLAND.slice(), step:STEP,
    won:null, siteIdx:0, lastSceneAt:0, stall:0, cap:80000, holeMap:new Map(), holeIdx:new Map(), holeCnt:0, ovCells:new Set(), ovByTile:new Map(), tileRows:new Set(), cands:[], candAt:0, candN:0, probeK:0, blockRun:0, wander:0, wanderAt:0, visit:new Map(), noDig:new Set(), holeFill:false, holeFillT:0,
    stepLen:STEP_LEN, pauseUntil:0, digWait:0, barren:0, roam:null, pausedN:0, obs:[], blockPts:[], stuckN:0, stuckFrom:null, walk:new Map(), plan:null, planTick:0, lastSent:null, pins:[], pinAt:0, backAt:0, dirTurn:0, backs:0,
    check:null, checks:0, hudT:0, answered:new Set(), locked:false, lockedN:0, restUntil:0, tried:[], unknown:{}, lastRound:null,
  };
  const Q02 = (t) => Math.round(t*50)/50;          // server Hs(t)=Math.round(t/Z0)/(1/Z0), Z0=0.02 -> round(t*50)/50 (đúng bit-level)
  const key = (x,z) => Math.round(x*50)+","+Math.round(z*50);   // khóa điểm chính xác (0.02)
  const say = (m) => { S.log.push([new Date().toISOString().slice(11,19), m]); if (S.log.length>300) S.log.shift(); };
  const d2 = (a,p) => (a.x-p[0])**2 + (a.z-p[1])**2;
  const bkey = (x,z) => Math.round(x)+","+Math.round(z);
  function markBlocked(x,z) { for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) S.noDig.add((Math.round(x)+i)+","+(Math.round(z)+j)); }

  /* ------- sinh danh sách ô cần đào (ưu tiên ô thoả clue) ------- */
  /* giới hạn theo clue dạng so sánh đơn giản để không phải duyệt cả đảo */
  function clueBox(box, hunt) {
    const b = box.slice();
    const cl = (hunt && hunt.clues) || [];
    if (cl[0] === true) b[3] = Math.min(b[3], LAND.tower[1]);
    if (cl[0] === false) b[2] = Math.max(b[2], LAND.tower[1]);
    if (cl[1] === true) b[0] = Math.max(b[0], LAND.farm[0]);
    if (cl[1] === false) b[2] = Math.min(b[2], LAND.farm[0]);
    return b;
  }
  function buildQueue() {
    const st = S.step;
    const hunt = S.scene && S.scene.hunt;
    const useClue = (S.mode === "hunt") && hunt;
    let b = useClue ? clueBox(S.box, hunt) : S.box.slice();
    b = b.map(v => +Q02(v).toFixed(2));
    // cửa sổ quanh vị trí hiện tại
    const W = 180;
    const cl = [Math.max(b[0], S.pos.x - W), Math.max(b[1], S.pos.z - W), Math.min(b[2], S.pos.x + W), Math.min(b[3], S.pos.z + W)];
    if (cl[2] >= cl[0] && cl[3] >= cl[1]) b = cl.map(v => +Q02(v).toFixed(2));   // pos ngoài box (vd ngoài vùng clue) → dùng cả box
    const nx = Math.max(1, Math.floor((b[2] - b[0]) / st + 1e-6) + 1);
    const nz = Math.max(1, Math.floor((b[3] - b[1]) / st + 1e-6) + 1);
    const r0 = Math.max(0, Math.min(nz - 1, Math.round((S.pos.z - b[1]) / st)));
    // thứ tự hàng: từ hàng gần người chơi nhất đi 1 chiều, rồi chiều còn lại
    const rows = [];
    for (let r = r0; r < nz; r++) rows.push(r);
    for (let r = r0 - 1; r >= 0; r--) rows.push(r);
    const arr = [];
    const cStart = Math.max(0, Math.min(nx - 1, Math.round((S.pos.x - b[0]) / st)));
    let dir = (S.pos.x - b[0]) <= (b[2] - S.pos.x) ? 1 : -1;
    let fromEdge = false;
    outer:
    for (let k = 0; k < rows.length; k++) {
      const z = +Q02(b[1] + rows[k] * st).toFixed(2);
      if (!fromEdge) {
        for (let c = cStart; c >= 0 && c < nx; c += dir) {
          const x = +Q02(b[0] + c * st).toFixed(2);
          if (!S.grid.get(key(x, z)) && (!useClue || regionOK([x, z], hunt)) && !nearOv(x, z, 1.7) && (S.holeCnt < 200 || (holeDensity(x, z, 12) > 0 && holeDensity(x, z, 8) <= 9))) {
            arr.push([x, z]); if (arr.length >= S.cap) break outer;
          }
        }
        fromEdge = true;
      } else {
        const c0 = dir > 0 ? 0 : nx - 1, c1 = dir > 0 ? nx - 1 : 0;
        for (let c = c0; ; c += dir) {
          const x = +Q02(b[0] + c * st).toFixed(2);
          if (!S.grid.get(key(x, z)) && (!useClue || regionOK([x, z], hunt)) && !nearOv(x, z, 1.7) && (S.holeCnt < 200 || (holeDensity(x, z, 12) > 0 && holeDensity(x, z, 8) <= 9))) {
            arr.push([x, z]); if (arr.length >= S.cap) break outer;
          }
          if (c === c1) break;
        }
      }
      dir = -dir;
    }
    S.queue = arr; S.qi = 0;
    const ql = arr.length + "|" + S.mode + "|" + (useClue ? 1 : 0) + "|" + JSON.stringify(S.box || 0);
    if (S.lastQLog !== ql) { S.lastQLog = ql; say("lập bản đồ: " + arr.length + " ô (" + S.mode + (useClue ? ", lọc theo clue" : "") + ")"); }
  }
  function nextTarget() {
    if (S.qi >= S.queue.length) { buildQueue(); S.qi = 0; }
    while (S.qi < S.queue.length) {
      const p = S.queue[S.qi++];
      if (!S.grid.get(key(p[0],p[1]))) return p;
    }
    return null;
  }

  /* ---------------- mạng ---------------- */
  const nowT = () => +(S.clock + (Date.now()-S.t0)/1000).toFixed(2);
  const send = (o) => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); };

  const wkey = (x,z) => Math.round(x) + "," + Math.round(z);
  /* chọn hướng đi ngẫu nhiên, tránh ô bị chặn (walk=2) và ô vừa đi qua (visited) */
  function pickDir() {
    const now = Date.now();
    if (S.wander && now < S.wanderAt) return S.wander;
    let ba = Math.random()*Math.PI*2, bs = -1e9;
    for (let i = 0; i < 14; i++) {
      const a = Math.random()*Math.PI*2; let sc = Math.random()*2;
      for (const st of [1.2, 2.4, 3.6, 4.8, 6.0]) {
        const cx = Math.round(S.pos.x + Math.sin(a)*st), cz = Math.round(S.pos.z + Math.cos(a)*st);
        const w = S.walk.get(cx+","+cz);
        if (w === 2) { sc -= 60; break; }
        const vt = S.visit.get(cx+","+cz);
        if (vt && now - vt < 25000) sc -= 4;
      }
      // đổi hướng nhiều: thưởng cho hướng lệch khỏi hướng hiện tại
      const da = Math.abs(Math.atan2(Math.sin(a-S.pos.yaw), Math.cos(a-S.pos.yaw)));
      sc += da * 0.8;
      if (sc > bs) { bs = sc; ba = a; }
    }
    S.wander = ba; S.wanderAt = now + 900 + Math.random()*1200;
    return ba;
  }

  /* BFS trên lưới đã học (1m): 1 = đi được, 2 = server từ chối */
  function planPath(gx, gz) {
    const R = 85, sx = Math.round(S.pos.x), sz = Math.round(S.pos.z), tx = Math.round(gx), tz = Math.round(gz);
    const prev = new Map([[sx+","+sz, null]]); const q = [[sx,sz]]; let head = 0, n = 0;
    const NB = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
    const pathTo = (c) => { const path = []; let cur = c; while (cur) { path.push(cur); const pv = prev.get(cur[0]+","+cur[1]); cur = pv || null; } return path.reverse(); };
    let best = [sx, sz], bd = (sx-tx)**2 + (sz-tz)**2;
    while (head < q.length && n < 24000) {
      const c = q[head++]; n++;
      if (c[0] === tx && c[1] === tz) return pathTo(c);
      for (const [dx, dz] of NB) {
        const nx = c[0]+dx, nz = c[1]+dz;
        if (Math.abs(nx-sx) > R || Math.abs(nz-sz) > R) continue;
        const k = nx+","+nz;
        if (prev.has(k) || S.walk.get(k) === 2) continue;
        if (dx && dz && (S.walk.get(c[0]+dx+","+c[1]) === 2 || S.walk.get(c[0]+","+c[1]+dz) === 2)) continue;
        prev.set(k, c); q.push([nx, nz]);
        const dd = (nx-tx)**2 + (nz-tz)**2;
        if (dd < bd) { bd = dd; best = [nx, nz]; }
      }
    }
    // không tới đích trong bán kính BFS → đi tới ô gần đích nhất đã thăm (dẫn đường dần về phía đích)
    if (best[0] !== sx || best[1] !== sz) { const path = pathTo(best); if (path.length > 1) return path; }
    return null;
  }
  function holeDensity(x, z, r) {
    let n = 0; const c = Math.ceil(r/4);
    const i0 = Math.floor((x-r)/4), i1 = Math.floor((x+r)/4), j0 = Math.floor((z-r)/4), j1 = Math.floor((z+r)/4);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = S.holeIdx.get(i + "," + j); if (!a) continue;
      for (const h of a) if ((h[0]-x)**2 + (h[1]-z)**2 <= r*r) n++;
    }
    return n;
  }
  function nearBlk(x, z, r) {
    // có điểm dig vừa trả "blocked" (đất không đào được) trong bán kính r không
    const bp = S.blockPts || [], now = Date.now(), r2 = r*r;
    for (let i = bp.length - 1; i >= 0; i--) { const b = bp[i]; if (now - b[2] > 300000) break; if ((b[0]-x)*(b[0]-x) + (b[1]-z)*(b[1]-z) <= r2) return true; }
    return false;
  }
  function nearestRegionPoint() {
    // điểm gần nhất nằm trong vùng thoả clue/note (dùng khi pos hiện tại ở ngoài vùng)
    const hh = huntFilter(); if (!hh) return null;
    const b = clueBox(S.box, hh);
    let best = null, bd = 1e18;
    for (let x = b[0]; x <= b[2]; x += 6) for (let z = b[1]; z <= b[3]; z += 6) {
      if (!regionOK([x, z], hh)) continue;
      const d = (x-S.pos.x)*(x-S.pos.x) + (z-S.pos.z)*(z-S.pos.z);
      if (d < bd) { bd = d; best = [x, z]; }
    }
    if (!best) for (let i = 0; i < 4000; i++) {
      const x = ISLAND[0]+8 + Math.random()*(ISLAND[2]-ISLAND[0]-16), z = ISLAND[1]+8 + Math.random()*(ISLAND[3]-ISLAND[1]-16);
      if (regionOK([x, z], hh)) return [x, z];
    }
    return best;
  }
  /* chọn điểm gần (14..55 m) để đổi chỗ nhanh: ưu tiên quanh hố có sẵn (đất đào được), tránh chỗ vừa blocked */
  function farRoamPoint() {
    // tìm vùng có hố vừa phải (đất đào được, còn chỗ trống) — ưu tiên gần, tránh nhảy xa vô ích
    const hh = huntFilter();
    const cx = S.pos.x, cz = S.pos.z;
    const scan = (maxD) => {
      const cand = [];
      for (let x = ISLAND[0]+20; x <= ISLAND[2]-20; x += 20) for (let z = ISLAND[1]+20; z <= ISLAND[3]-20; z += 20) {
        if (hh && !regionOK([x, z], hh)) continue;
        const d = Math.hypot(x-cx, z-cz);
        if (d > maxD) continue;
        const d12 = holeDensity(x, z, 12);
        if (d12 < 3) continue;
        const d8 = holeDensity(x, z, 8);
        if (d8 > 8) continue;
        if (nearHoles(x, z, 2.0).length || nearOv(x, z, 2.0)) continue;
        if (nearBlk(x, z, 5)) continue;
        const sc = Math.min(d12, 20) - d8 * 2 - d * 0.03;
        cand.push([sc, x, z]);
      }
      return cand;
    };
    let cand = scan(300);
    if (!cand.length) cand = scan(3000);
    if (!cand.length) return roamPoint();
    cand.sort((a,b)=>b[0]-a[0]);
    const k = Math.min(cand.length, 8);
    const pick = cand[Math.floor(Math.random()*k)];
    say("roam xa: vùng hố vừa phải " + Math.round(pick[1]) + "," + Math.round(pick[2]) + " (d12=" + holeDensity(pick[1], pick[2], 12) + ", ~" + Math.round(Math.hypot(pick[1]-cx, pick[2]-cz)) + "m)");
    return [+(pick[1] + (Math.random()-.5)*6).toFixed(1), +(pick[2] + (Math.random()-.5)*6).toFixed(1)];
  }
  function farRoamActive() {
    return !!(S.roamFar && S.roam && S.target && S.target[0] === S.roam[0] && S.target[1] === S.roam[1]
      && Date.now() - (S.roamFarAt || 0) < 240000
      && Math.hypot(S.roam[0]-S.pos.x, S.roam[1]-S.pos.z) > 3);
  }
  function startFarRoam(why) {
    S.roam = farRoamPoint(); S.target = S.roam; S.queue = []; S.qi = 0; S.plan = null; S.roamFar = true; S.roamFarAt = Date.now(); S.lastFarRoam = Date.now();
    say((why || "roam xa") + " → " + S.roam.map(v=>Math.round(v)).join(","));
  }
  function nearRoamPoint() {
    const hh = huntFilter();
    const cx = S.pos.x, cz = S.pos.z;
    const bp = (S.blockPts || []).filter(b => Date.now() - b[2] < 120000);
    const blkNear = (x, z, r) => { let n = 0; for (const b of bp) if ((b[0]-x)*(b[0]-x) + (b[1]-z)*(b[1]-z) <= r*r) n++; return n; };
    let best = null, bs = -1e9;
    for (let k = 0; k < 48; k++) {
      const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 41;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (x < ISLAND[0]+8 || x > ISLAND[2]-8 || z < ISLAND[1]+8 || z > ISLAND[3]-8) continue;
      if (hh && !regionOK([x, z], hh)) continue;
      if (blkNear(x, z, 5) > 0) continue;
      const dh = holeDensity(x, z, 12);
      if (dh < 3) continue;                            // cần cụm hố đủ lớn quanh 12m = đất đào được
      const d8 = holeDensity(x, z, 8);
      if (d8 > 8) continue;                            // vùng quá dày hố → hết chỗ đào
      if (nearHoles(x, z, 2.0).length || nearOv(x, z, 2.0)) continue;       // không đứng đúng chỗ có hố
      const sc = Math.min(dh, 24) - d8 * 2 - Math.abs(r - 28) * 0.12 - blkNear(x, z, 16) * 8;
      if (sc > bs) { bs = sc; best = [x, z]; }
    }
    if (!best) { const rp = roamPoint(); return rp; }
    return [+(best[0] + (Math.random()-.5)*4).toFixed(1), +(best[1] + (Math.random()-.5)*4).toFixed(1)];
  }
  function roamPoint() {
    // tìm vành đai GẦN NHẤT (24..140 m) có hố (đất đào được) với mật độ vừa phải (chưa nát)
    const hh = huntFilter();
    const cx = S.pos.x, cz = S.pos.z;
    if (hh && !regionOK([cx, cz], hh)) { const np = nearestRegionPoint(); if (np) return [+np[0].toFixed(1), +np[1].toFixed(1)]; }
    const bp = (S.blockPts || []).filter(b => Date.now() - b[2] < 300000);
    const blkNear = (x, z, r) => { let n = 0; for (const b of bp) if ((b[0]-x)*(b[0]-x) + (b[1]-z)*(b[1]-z) <= r*r) n++; return n; };
    // ưu tiên quanh điểm vừa đào được (đất đào được thường thành cụm)
    const okp = (S.okPts || []).filter(o => Date.now() - o[2] < 1800000);
    for (let i = okp.length - 1; i >= 0; i--) {
      const o = okp[i];
      if (Math.hypot(o[0]-cx, o[1]-cz) > 140) continue;
      for (let k = 0; k < 14; k++) {
        const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 20;
        const x = o[0] + Math.cos(a) * r, z = o[1] + Math.sin(a) * r;
        if (hh && !regionOK([x, z], hh)) continue;
        if (blkNear(x, z, 4)) continue;
        if (holeDensity(x, z, 10) === 0) continue;
        return [+x.toFixed(1), +z.toFixed(1)];
      }
    }
    for (let r = 16; r <= 150; r += 14) {
      let best = null, bs = -1e9;
      for (let k = 0; k < 16; k++) {
        const a = k * 0.3927 + Math.random() * 0.35;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (x < ISLAND[0]+8 || x > ISLAND[2]-8 || z < ISLAND[1]+8 || z > ISLAND[3]-8) continue;
        if (hh && !regionOK([x, z], hh)) continue;
        const d12 = holeDensity(x, z, 12);
        if (d12 === 0) continue;
        const d8 = holeDensity(x, z, 8);
        if (d8 > 9) continue;                           // vùng quá dày hố → hết chỗ đào
        if (nearHoles(x, z, 2.0).length || nearOv(x, z, 2.0)) continue;
        if (blkNear(x, z, 4)) continue;                 // sát điểm vừa blocked → đất không đào được
        const sc = Math.min(d12, 30) - d8 * 1.6 - blkNear(x, z, 14) * 6;
        if (sc > bs) { bs = sc; best = [x, z]; }
      }
      if (best && bs >= 2) return [+(best[0] + (Math.random()-.5)*6).toFixed(1), +(best[1] + (Math.random()-.5)*6).toFixed(1)];
    }
    // random địa điểm bất kỳ trên đảo (25%) → khám phá vùng mới, tránh chỉ quanh cụm hố cũ
    const randIsland = () => {
      for (let i = 0; i < 120; i++) {
        const x = ISLAND[0]+10 + Math.random()*(ISLAND[2]-ISLAND[0]-20);
        const z = ISLAND[1]+10 + Math.random()*(ISLAND[3]-ISLAND[1]-20);
        if (hh && !regionOK([x, z], hh)) continue;
        if (S.holeCnt >= 200 && holeDensity(x, z, 16) === 0) continue;   // tránh vùng không có hố (đất chết)
        return [x, z];
      }
      return null;
    };
    if (Math.random() < 0.08) { const rp = randIsland(); if (rp) { say("roam: random địa điểm trên đảo " + rp.map(v=>Math.round(v)).join(",")); return [+rp[0].toFixed(1), +rp[1].toFixed(1)]; } }
    // fallback: điểm ngẫu nhiên 60-320m
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2, r = 60 + Math.random() * 260;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (x < ISLAND[0]+8 || x > ISLAND[2]-8 || z < ISLAND[1]+8 || z > ISLAND[3]-8) continue;
      if (hh && !regionOK([x, z], hh)) continue;
      if (holeDensity(x, z, 12) > 0 && !blkNear(x, z, 4)) return [+x.toFixed(1), +z.toFixed(1)];
    }
    { const rp = randIsland(); if (rp) return [+rp[0].toFixed(1), +rp[1].toFixed(1)]; }
    return [+(cx + 25).toFixed(1), +cz.toFixed(1)];
  }

  /* ---- ground book (binary type 4): tile 32m, hole packed 32-bit (mới 30/12) ---- */
  function addHolePt(x, z) {
    const pt = [Math.round(x*50)/50, Math.round(z*50)/50];
    const k = key(pt[0], pt[1]);
    if (S.holeMap.has(k)) return;
    S.holeMap.set(k, pt);
    const ck = Math.floor(pt[0]/4) + "," + Math.floor(pt[1]/4);
    let a = S.holeIdx.get(ck); if (!a) S.holeIdx.set(ck, a = []); a.push(pt);
    S.holeCnt++;
  }
  function decodePackedHole(tile, v, ar) {
    const col = tile % ar.columns, row = Math.floor(tile / ar.columns);
    const ox = v & 2047, oz = (v >>> 11) & 2047;
    if (ox >= 1600 || oz >= 1600) return null;
    return [ar.x + col * 32 + ox * 0.02, ar.z + row * 32 + oz * 0.02];
  }
  const ovKey = (i,j) => i * 4096 + j;
  function clearOvTile(tile) { const a = S.ovByTile.get(tile); if (a) { for (const k of a) S.ovCells.delete(k); S.ovByTile.delete(tile); } S.tileRows.add(tile); }
  function addOvCell(tile, i, j) { const k = ovKey(i,j); if (S.ovCells.has(k)) return; S.ovCells.add(k); let a = S.ovByTile.get(tile); if (!a) S.ovByTile.set(tile, a = []); a.push(k); }
  function nearOv(x, z, r) {
    const ar = S.scene && S.scene.area; if (!ar || !S.ovCells.size) return false;
    const r2 = r*r;
    const i0 = Math.floor((x - ar.x - r) / 2) - 1, i1 = Math.floor((x - ar.x + r) / 2) + 1;
    const j0 = Math.floor((z - ar.z - r) / 2) - 1, j1 = Math.floor((z - ar.z + r) / 2) + 1;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      if (!S.ovCells.has(ovKey(i,j))) continue;
      const cx = ar.x + i * 2, cz = ar.z + j * 2;
      const dx = Math.max(cx - x, 0, x - (cx + 2)), dz = Math.max(cz - z, 0, z - (cz + 2));
      if (dx*dx + dz*dz <= r2) return true;
    }
    return false;
  }
  function onGround(ab) {
    try {
      const dv = new DataView(ab), o = ab.byteLength;
      if (o < 4 || dv.getUint8(0) !== 4) return;
      const flags = dv.getUint8(1), mode = flags & 12, cnt = dv.getUint16(2);
      const ar = S.scene && S.scene.area; if (!ar) return;
      let r = 4;
      if (mode === 0) {
        for (let l = 0; l < cnt; l++) {
          if (r + 6 > o) break;
          const tile = dv.getUint16(r), c = dv.getUint16(r + 4); r += 6;
          if (r + c * 4 > o) break;
          clearOvTile(tile);
          for (let d = 0; d < c; d++) { const p = decodePackedHole(tile, dv.getUint32(r + d*4), ar); if (p) addHolePt(p[0], p[1]); }
          r += c * 4;
        }
        if (cnt > 0) {
          S.groundN = (S.groundN || 0) + 1;
          clearTimeout(S.gotT);
          S.gotT = setTimeout(() => { try { send({ t: "got", n: S.groundN }); } catch (e) {} }, 200);
        }
      } else if (mode === 4) {
        for (let l = 0; l < cnt; l++) {
          if (r + 34 > o) break;
          const tile = dv.getUint16(r); r += 2;
          if (!S.tileRows.has(tile)) {
            const tc = tile % ar.columns, tr = Math.floor(tile / ar.columns);
            for (let m = 0; m < 256; m++) if (dv.getUint8(r + (m >> 3)) & (1 << (m & 7))) addOvCell(tile, tc * 16 + (m & 15), tr * 16 + (m >> 4));
          }
          r += 32;
        }
      } else if (mode === 8) {
        if (r + 6 > o) return;
        const c = dv.getUint16(r + 4); r += 6;
        for (let d = 0; d < c && r + 6 <= o; d++, r += 6) {
          const p = decodePackedHole(dv.getUint16(r), dv.getUint32(r + 2), ar); if (p) addHolePt(p[0], p[1]);
        }
      }
      // mode 4 = overview bitset tiles (bỏ qua)
    } catch (e) {}
  }
  /* ---- đọc binary beat: danh sách tất cả hố đã đào (server stream 6000+1500 mỗi gói) ---- */
  function onBeat(ab) {
    try {
      const dv = new DataView(ab); const o = ab.byteLength;
      if (o < 18 || dv.getUint8(0) !== 3) return;
      const np = dv.getUint16(9), sEnd = 11 + np * 8;
      if (sEnd + 7 > o) return;
      const ne = dv.getUint8(sEnd), l = sEnd + 1 + ne * 10;
      if (l + 6 > o) return;
      const cnt = dv.getUint16(l + 4);
      if (l + 6 + cnt * 8 !== o) return;
      if (cnt < 1500) S.holeFill = true;
      for (let p = l + 6; p < o; p += 8) {
        const g = dv.getUint8(p + 7);
        const x = dv.getUint16(p) * (g & 64 ? -0.02 : 0.02);
        const z = dv.getUint16(p + 2) * (g & 128 ? -0.02 : 0.02) + 226;
        const k = key(x, z);
        if (S.holeMap.has(k)) continue;
        const pt = [Math.round(x*50)/50, Math.round(z*50)/50];
        S.holeMap.set(k, pt);
        const ck = Math.floor(pt[0]/4) + "," + Math.floor(pt[1]/4);
        let a = S.holeIdx.get(ck); if (!a) S.holeIdx.set(ck, a = []); a.push(pt);
        S.holeCnt++;
      }
    } catch (e) {}
  }
  function nearHoles(x, z, r) {
    const out = [];
    const i0 = Math.floor((x-r)/4), i1 = Math.floor((x+r)/4), j0 = Math.floor((z-r)/4), j1 = Math.floor((z+r)/4);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = S.holeIdx.get(i + "," + j); if (!a) continue;
      for (const h of a) if (Math.hypot(h[0]-x, h[1]-z) <= r) out.push(h);
    }
    return out;
  }
  function rebuildCands() {
    S.candAt = Date.now();
    const hh = huntFilter();
    const W = 42;
    const seen = new Set(), arr = [];
    const i0 = Math.floor((S.pos.x-W)/4), i1 = Math.floor((S.pos.x+W)/4), j0 = Math.floor((S.pos.z-W)/4), j1 = Math.floor((S.pos.z+W)/4);
    const RAD = [1.8, 2.0, 2.2, 2.4, 1.9, 2.1, 2.6, 2.3];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const a = S.holeIdx.get(i + "," + j); if (!a) continue;
      for (const h of a) {
        for (let q = 0; q < 12; q++) {
          const ang = q * Math.PI / 6, r = RAD[q % RAD.length];
          const x = Math.round((h[0] + Math.cos(ang)*r)*50)/50, z = Math.round((h[1] + Math.sin(ang)*r)*50)/50;
          if (x < ISLAND[0] || x > ISLAND[2] || z < ISLAND[1] || z > ISLAND[3]) continue;
          const kk = key(x, z);
          if (seen.has(kk) || S.grid.has(kk)) continue;
          if (nearHoles(x, z, 1.75).length) continue;
          if (S.noDig.has(bkey(x,z))) continue;
          if (nearBlk(x, z, 1.8)) continue;
          if (holeDensity(x, z, 8) > 9) continue;          // vùng quá dày hố → hết chỗ đào, bỏ qua
          if (hh && !regionOK([x, z], hh)) continue;
          seen.add(kk);
          arr.push([x, z]);
        }
      }
    }
    arr.sort((u, v) => d2(S.pos, u) - d2(S.pos, v));
    S.cands = arr; S.candN = arr.length;
  }

  function inStorm() {
    const st = S.storm; if (!st || !st.ends) return false;
    const now = Date.now();
    return now >= st.starts && now < st.ends;
  }
  function inPvp() {
    if (inStorm()) return true;
    return Date.now() - (S.pvpAt || 0) < 5000;        // server trả dug noWhy / chat báo PvP
  }
  function pvpRoamPoint() {
    // PvP: chạy về vùng đất ít người đào (mật độ hố 16m thấp), cách 40-150m, né điểm blocked
    const cx = S.pos.x, cz = S.pos.z;
    let best = null, bs = -1e9;
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * Math.PI * 2, r = 35 + Math.random() * 115;
      const x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
      if (x < ISLAND[0]+15 || x > ISLAND[2]-15 || z < ISLAND[1]+15 || z > ISLAND[3]-15) continue;
      if (nearBlk(x, z, 4)) continue;
      const hd16 = holeDensity(x, z, 16);
      const sc = -hd16 * 1.2 - Math.abs(r - 80) * 0.05;
      if (sc > bs) { bs = sc; best = [+x.toFixed(1), +z.toFixed(1), hd16]; }
    }
    return best ? [best[0], best[1]] : roamPoint();
  }
  function probeNear() {
    if (S.over) return;
    if (S.locked || Date.now() < S.restUntil) return;
    if (!S.holeFill && Date.now() - (S.holeFillT||0) < 1500) return;    // chờ beat đầu tiên nạp danh sách hố
    if (!S.holeFill) S.holeFill = true;
    if ((S.pending && S.pending.size) >= 1) return;
    if (inPvp()) {                                           // PvP: vừa chạy vừa ấn đào để vung xẻng (server tạm dừng đào)
      if (Date.now() - S.lastDigAt < 800) return;
      S.probeK = (S.probeK || 0) + 1;
      const a = S.probeK * 2.399963, r = 0.5 + (S.probeK % 5) * 0.22;
      const x = +Q02(S.pos.x + Math.sin(a) * r).toFixed(2), z = +Q02(S.pos.z + Math.cos(a) * r).toFixed(2);
      tryDig(x, z); return;
    }
    if (Date.now() - S.lastDigAt < (S.digWait || 0)) return;
    if (Date.now() - S.lastDigAt < 300) return;           // luôn ấn đào liên tục (~3 lần/s) kể cả khi blocked
    let best = null, bd = 99;
    const C = S.cands;
    for (let i = 0; i < C.length && i < 400; i++) {
      const p = C[i]; if (!p) break;
      if (S.grid.has(key(p[0], p[1]))) continue;
      if (holeDensity(p[0], p[1], 8) > 9) continue;        // tránh vùng quá dày hố
      if (nearBlk(p[0], p[1], 0.9) || S.noDig.has(bkey(p[0], p[1]))) continue;  // sát điểm blocked → khỏi phí
      if (nearOv(p[0], p[1], 1.7)) continue;
      if (nearHoles(p[0], p[1], 1.75).length) continue;           // sát hố → server trả "dug"
      const d = Math.hypot(p[0]-S.pos.x, p[1]-S.pos.z);
      if (d <= 1.6 && d < bd) { bd = d; best = p; }
    }
    if (best) { tryDig(best[0], best[1]); return; }
    const hh = huntFilter();
    const few = S.holeCnt < 200;                          // đầu round mới: chưa có hố nào → đào mò quanh vị trí
    if (!few && S.blockRun >= 6) return;                  // vừa blocked liên tiếp → đổi chỗ (roam ngay ở dug handler)
    // vừa đi vừa đào: đất trống trên đường đi cũng thử đào luôn (bỏ điều kiện "quanh đây phải có hố")
    // spam đào quanh vị trí hiện tại: luôn ấn đào; ưu tiên điểm chưa có hố / chưa biết blocked
    let safeBest = null, safeSc = -1e9, riskyBest = null, riskySc = -1e9;
    for (let q = 0; q < 24; q++) {
      S.probeK = (S.probeK || 0) + 1;
      const ang = S.probeK * 2.399963 + (S.probeK % 3) * 0.31;     // góc vàng → phân bố đều mọi hướng
      const r = 0.45 + ((S.probeK * 7) % 23) / 23 * 1.12;          // 0.45..1.57 m
      const x = Math.round((S.pos.x + Math.sin(ang)*r)*50)/50, z = Math.round((S.pos.z + Math.cos(ang)*r)*50)/50;
      if (x < ISLAND[0] || x > ISLAND[2] || z < ISLAND[1] || z > ISLAND[3]) continue;
      const kk = key(x, z);
      if (S.grid.has(kk)) continue;
      if (S.noDig.has(bkey(x,z))) continue;                        // vùng blocked đã biết
      if (nearHoles(x, z, 1.75).length) continue;                  // sát hố cũ → server trả "dug", phí
      if (nearOv(x, z, 1.7)) continue;
      const nb1 = nearBlk(x, z, 1.1), nb3 = nearBlk(x, z, 3.2);
      const soft = !nb1 && holeDensity(x, z, 8) <= 9 && (!hh || regionOK([x, z], hh));
      const sc = (soft ? 10 : -5) + (holeDensity(x, z, 2.3) > 0 ? 5 : 0) + (holeDensity(x, z, 12) > 0 ? 1 : 0)
               - (nb1 ? 8 : 0) - (nb3 ? 3 : 0) - holeDensity(x, z, 8) * 0.08;
      if (soft && !nb3 && sc > safeSc) { safeSc = sc; safeBest = [x, z]; }  // điểm an toàn: đào ngay (300ms)
      else if (sc > riskySc) { riskySc = sc; riskyBest = [x, z]; }          // vùng nghi blocked: giãn nhịp ~0.9s
    }
    if (safeBest) { tryDig(safeBest[0], safeBest[1]); return; }     // đất tốt: vừa đi vừa đào liên tục
    if (riskyBest) {                                                // vùng blocked/khó: vẫn ấn nhưng không spam blocked
      if (Date.now() - S.lastDigAt >= 900) { tryDig(riskyBest[0], riskyBest[1]); return; }
      return;
    }
    if (few && !S.roam && Date.now() - (S.blindMoveAt || 0) > 1500) {
      // bản đồ chưa có hố mà quanh pos hết chỗ mới → dời chỗ vài mét rồi đào mò tiếp
      S.blindMoveAt = Date.now();
      const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 3;
      const nx = Math.max(ISLAND[0]+8, Math.min(ISLAND[2]-8, S.pos.x + Math.sin(a)*r));
      const nz = Math.max(ISLAND[1]+8, Math.min(ISLAND[3]-8, S.pos.z + Math.cos(a)*r));
      S.roam = [+nx.toFixed(1), +nz.toFixed(1)]; S.target = S.roam; S.plan = null; S.queue = []; S.qi = 0;
      say("chưa có hố → đào mò, dời chỗ " + S.roam.join(","));
    }
  }

  /* né vật cản cục bộ: thử lệch hướng dần (~20°) quanh hướng muốn đi, tránh điểm vừa bị server trả back.
     Trả về góc đi an toàn nhất (nếu mọi hướng đều tệ thì đi thẳng như cũ). */
  function avoidTurn(base) {
    const now = Date.now(), len = S.stepLen;
    const curK = wkey(S.pos.x + Math.sin(base)*len, S.pos.z + Math.cos(base)*len);
    const offs = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.45, -1.45, 1.9, -1.9, 2.4, -2.4, 2.9, -2.9, Math.PI];
    for (const d of offs) {
      const a = base + d;
      const px = S.pos.x + Math.sin(a) * len, pz = S.pos.z + Math.cos(a) * len;
      if (px < ISLAND[0] || px > ISLAND[2] || pz < ISLAND[1] || pz > ISLAND[3]) continue;
      const ck = wkey(px, pz);
      if (ck !== curK && S.walk.get(ck) === 2) continue;
      let bad = false;
      for (const o of S.obs) if (now - o[2] < 45000 && (o[0]-px)*(o[0]-px) + (o[1]-pz)*(o[1]-pz) < 0.16) { bad = true; break; }
      if (!bad) return a;
    }
    return base;
  }

  function tick() {
    S.lastTickAt = Date.now();
    try { tick1(); } catch (e) { if ((S.errors||[]).length < 40) S.errors.push(String(e)); say("tick lỗi: " + e); }
    if (S.alive) { clearTimeout(S.tickT); S.tickT = setTimeout(tick, PATH_MS); }
  }
  function tick1() {
    if (!S.alive) return;
    if (S.pending.size) {
      const now = Date.now();
      for (const [n, p] of S.pending) if (now - (p[2] || 0) > 3200) { S.pending.delete(n); const k = key(p[0], p[1]); if (S.grid.get(k) === 4) S.grid.delete(k); }
    }
    if (S.over) return;                          // round đã kết thúc → chờ round/scene mới
    if (inPvp()) {
      S.roamFar = false;
      if (!S.pvpTarget || Date.now() - (S.pvpAt2 || 0) > 20000 || Math.hypot(S.pvpTarget[0]-S.pos.x, S.pvpTarget[1]-S.pos.z) < 2.5) {
        S.pvpTarget = pvpRoamPoint(); S.pvpAt2 = Date.now();
        say("PvP → chạy vùng ít đào " + S.pvpTarget.map(v=>Math.round(v)).join(","));
      }
      if (S.target !== S.pvpTarget) { S.roam = S.pvpTarget; S.target = S.pvpTarget; S.queue = []; S.qi = 0; S.plan = null; }
    } else if (S.pvpTarget) {
      S.pvpTarget = null;
      if (S.roam && S.target && S.target[0] === S.roam[0] && S.target[1] === S.roam[1]) { S.roam = null; S.target = null; S.plan = null; S.queue = []; S.qi = 0; }
      say("hết PvP → đào tiếp");
    }
    if (Date.now() - S.backAt > 1200) { S.dirTurn = 0; S.stall = 0; S.stepLen = Math.min(STEP_LEN, S.stepLen*1.25); }
    // watchdog: đứng yên lâu mà không đào được → reset đường đi + roam
    if (Date.now() - (S.wdAt||0) > 10000) {
      S.wdAt = Date.now();
      const w = S.wd = S.wd || {};
      if (w.ok !== S.ok) { w.ok = S.ok; w.x = S.pos.x; w.z = S.pos.z; w.t = Date.now(); }
      else if (!S.over && !inPvp() && !S.locked && !farRoamActive() && S.lastDigAt && Date.now() - S.lastDigAt > 60000 && Math.hypot(S.pos.x-(w.x||S.pos.x), S.pos.z-(w.z||S.pos.z)) < 2) {
        w.t = Date.now(); w.x = S.pos.x; w.z = S.pos.z;
        S.plan = null; S.planTick = 0; S.obs = []; S.walk.clear(); S.blockPts = []; S.stuckN = 0; S.stuckFrom = null;
        if (S.holeCnt >= 200) startFarRoam("kẹt cứng 60s");
        else { const rp = roamPoint(); S.roam = rp; S.target = rp; S.queue = []; S.qi = 0; say("kẹt cứng 60s → roam " + S.roam.map(v=>Math.round(v)).join(",")); }
      }
    }
    if (S.holeCnt >= 200 && !S.over && !inPvp() && !farRoamActive() && Date.now() - (S.lastOkAt || 0) > 45000 && Date.now() - (S.lastFarRoam || 0) > 50000) {
      startFarRoam("45s không đào ok");
    }
    if (S.holeFill && !S.roam && Date.now() - (S.holeChk||0) > 4000) {
      S.holeChk = Date.now();
      if (S.holeCnt < 200) { /* đầu round: chưa có bản đồ hố → cứ đào mò tại chỗ */ }
      else if (!nearHoles(S.pos.x, S.pos.z, 18).length) { S.roam = roamPoint(); S.target = S.roam; S.plan = null; say("vùng không có hố → roam tới " + S.roam.map(v=>Math.round(v)).join(",")); }
    }
    // hunt: đang ở ngoài vùng clue/note → đi vào điểm gần nhất trong vùng
    if (S.mode === "hunt" && S.scene && S.scene.hunt && !S.roam) {
      const hh0 = huntFilter();
      if (hh0 && !regionOK([S.pos.x, S.pos.z], hh0)) {
        if (!S.outAt || Date.now() - S.outAt > 8000) {
          S.outAt = Date.now();
          const np = nearestRegionPoint();
          if (np) { S.roam = [+np[0].toFixed(1), +np[1].toFixed(1)]; S.target = S.roam; S.plan = null; S.queue = []; S.qi = 0;
            say("ngoài vùng clue → đi vào " + S.roam.map(v=>Math.round(v)).join(",")); }
        }
      }
    }
    // hunt: tự đi tới site đã mở để lấy note (đi vào <10 m là server tự set)
    if (S.mode === "hunt" && S.scene && S.scene.hunt) {
      const h = S.scene.hunt, cl = h.clues || [], nt = h.notes || [];
      let want = -1;
      for (let e = 0; e < 4; e++) if ((!h.riddles || e < cl.length) && nt[e] == null) { want = e; break; }
      const noCl = (h.clues || []).length === 0;
      if (S.huntNoClue !== noCl) { S.huntNoClue = noCl; if (noCl) say("hunt: chưa có clue nào → đào như farm tới khi clue mở"); }
      if (want !== S.siteWant) {
        if (S.siteWant >= 0 && S.siteWant < 4 && nt[S.siteWant] != null) {
          say("hunt: đã lấy note site " + S.siteWant + " = " + nt[S.siteWant]);
          if (S.siteE === S.siteWant) { S.roam = null; S.target = null; S.plan = null; S.siteE = -1; }
        }
        S.siteWant = want;
        if (S.siteE !== want) { S.roam = null; S.target = null; S.plan = null; S.queue = []; S.qi = 0; S.siteLog = -1; }
      }
      if (want < 0) { S.siteE = -1; S.siteLog = -1; }
      else if (Date.now() > (S.siteWaitAt || 0)) {
        if (S.siteE !== want) { S.roam = null; S.target = null; S.plan = null; S.siteLog = -1; S.siteE = want; }
        if (!S.roam) {                       // chỉ đặt đích khi đang rảnh (detour do kẹt đường thì để nó đi hết)
          const sp = SITES[want];
          S.roam = [sp[0], sp[1]]; S.target = S.roam; S.plan = null; S.queue = []; S.qi = 0;
          if (S.siteLog !== want) { S.siteLog = want; say("hunt: đi lấy note site " + want + " (" + sp[0] + "," + sp[1] + ")"); }
        }
      }
    } else { S.siteWant = -1; S.siteE = -1; }
    // xin vị trí những người chơi khác mỗi 25s (để biết vùng đào tốt)
    if (Date.now() - (S.pinAt || 0) > 25000) { S.pinAt = Date.now(); send({t:"pins"}); }
    // 0) danh sách điểm ứng viên quanh các hố đã đào (đất chắc chắn đào được)
    if (Date.now() - (S.candAt || 0) > 1200) rebuildCands();
    // 1) probe cơ hội: điểm ứng viên đã nằm trong tầm với -> đào luôn
    probeNear();
    // 2) đi tới mục tiêu (hoặc roam xa khi vùng này cằn)
    if (S.roam && Date.now() - (S.qAt || 0) > 4000) { S.qAt = Date.now(); rebuildCands(); }
    if (!S.target) S.target = S.roam || S.cands[0] || nextTarget();
    if (!S.target && !S.over && S.holeCnt >= 200 && Date.now() - (S.tgtAt || 0) > 3000) { S.tgtAt = Date.now(); S.roam = roamPoint(); S.target = S.roam; say("hết target → roam " + S.roam.map(v=>Math.round(v)).join(",")); }
    if (S.target) {
      const tx = S.target[0], tz = S.target[1];
      const d = Math.hypot(tx-S.pos.x, tz-S.pos.z);
      if (S.roam) {
        if (d <= 1.5) {
          if (S.siteE >= 0 && S.siteE === S.siteWant) {
            const sp = SITES[S.siteE];
            if (Math.abs(tx-sp[0]) < 0.6 && Math.abs(tz-sp[1]) < 0.6) { S.siteWaitAt = Date.now() + 6000; S.siteLog = -1; S.siteE = -1; say("hunt: tới site, chờ server gửi note…"); }
          }
          S.roam = null; S.target = null; S.plan = null; S.queue = []; S.qi = 0; S.roamFar = false; S.blkStreak = 0; S.blockRun = 0; buildQueue();
          if (!(S.siteE >= 0 && S.siteE === S.siteWant)) say("roam: tới vùng mới " + S.pos.x.toFixed(0) + "," + S.pos.z.toFixed(0));
        }
      } else if (d <= 1.55) { S.target = null; }
      if (Date.now() >= S.pauseUntil && (S.roam || S.target)) {
        let ax = tx, az = tz;
        S.planTick = (S.planTick || 0) + 1;
        if (!S.plan || S.planTick % 10 === 0) { S.plan = planPath(tx, tz); S.planTick = 1; }
        if (S.plan && S.plan.length > 1) {
          while (S.plan.length > 2 && Math.hypot(S.plan[1][0]-S.pos.x, S.plan[1][1]-S.pos.z) < 1.0) S.plan.shift();
          // tới waypoint cuối của đường cụt (BFS không tới đích) → bỏ plan để tick sau tính lại, tránh dao động qua-lại
          if (S.plan.length === 2 && Math.hypot(S.plan[1][0]-S.pos.x, S.plan[1][1]-S.pos.z) < 0.7) { S.plan = null; S.planTick = 0; }
        }
        if (S.plan && S.plan.length > 1) {
          const w = S.plan[1] || S.plan[0]; ax = w[0]; az = w[1];
        } else {
          // không có đường BFS → đi lang thang theo hướng ngẫu nhiên (đổi hướng liên tục, tránh ngõ cụt)
          const a = pickDir();
          ax = S.pos.x + Math.sin(a)*3; az = S.pos.z + Math.cos(a)*3;
        }
        const base = avoidTurn(Math.atan2(ax-S.pos.x, az-S.pos.z));
        S.pos.yaw = base;
        S.pos.x += Math.sin(base) * S.stepLen;
        S.pos.z += Math.cos(base) * S.stepLen;
        S.walk.set(wkey(S.pos.x, S.pos.z), S.walk.get(wkey(S.pos.x, S.pos.z)) === 2 ? 2 : 1);
        S.visit.set(wkey(S.pos.x, S.pos.z), Date.now());
        if (S.visit.size > 30000) S.visit.clear();
        S.lastSent = [S.pos.x, S.pos.z];
      }
    }
    if (Date.now() - (S.lookAt || 0) > 1200) { S.lookAt = Date.now(); send({ t: "look", at: [Math.round(S.pos.x), Math.round(S.pos.z), 90, 90] }); }
    send({t:"path", p:[[nowT(), +Q02(S.pos.x).toFixed(2), +Q02(S.pos.z).toFixed(2), +S.pos.yaw.toFixed(3)]], put:S.put});
  }
  function tryDig(x,z) {
    if (S.locked || Date.now() < S.restUntil) return;                // đang chờ anti-bot check / đang nghỉ
    // chỉ chờ lâu sau khi đào THÀNH CÔNG (server đặt free+df); blocked trả lời tức thì -> probe nhanh
    if (Date.now() - S.lastDigAt < (S.digWait || 0)) return;
    if (S.okSent && Date.now() - S.okSent < 1800) return;   // tránh fast: server cho phép sớm nhất ~1.7s sau ok
    const n = S.nextN++;
    try { localStorage.setItem("ld-nextN", String(S.nextN)); } catch (e) {}
    S.lastDigAt = Date.now();
    const qx = +Q02(x).toFixed(2), qz = +Q02(z).toFixed(2);
    S.grid.set(key(qx,qz), 4);
    S.pending.set(n, [qx,qz,Date.now(), nearHoles(qx,qz,1.5).length]);
    send({t:"dig", n, x:qx, z:qz});
  }

  function resetRound(why) {                    // sang round mới: bản đồ hố/grid/ứng viên của round cũ đều sai
    S.holeMap = new Map(); S.holeIdx = new Map(); S.holeCnt = 0; S.ovCells = new Set(); S.ovByTile = new Map(); S.tileRows = new Set();
    S.grid = new Map(); S.noDig = new Set(); S.visit = new Map(); S.walk = new Map();
    S.cands = []; S.candN = 0; S.candAt = 0; S.queue = []; S.qi = 0;
    S.roam = null; S.target = null; S.plan = null; S.planTick = 0;
    S.siteWant = -2; S.siteE = -1; S.siteLog = -1; S.siteWaitAt = 0; S.huntNoClue = undefined;
    S.barren = 0; S.blockRun = 0; S.blkStreak = 0; S.stall = 0; S.lastOkAt = Date.now(); S.roamFar = false; S.lastFarRoam = 0; S.dirTurn = 0; S.obs = []; S.blockPts = []; S.stuckN = 0; S.stuckFrom = null; S.locked = false; S.check = null; S.tried = [];
    S.lastDigAt = 0; S.okSent = 0; S.digWait = 0; S.pending = new Map(); S.lastSent = null;
    S.holeFill = false; S.holeFillT = Date.now(); S.holeChk = 0; S.qAt = 0; S.pinAt = 0; S.groundN = 0; clearTimeout(S.gotT); S.lookAt = 0;
    S.over = false; S.sceneRound = null; S.dugLog = []; S.won = null;
    say("round mới → reset map hố/grid/ứng viên (" + why + ")");
  }
  function onJSON(o) {
    switch (o.t) {
      case "round":
        S.holeFill = false; S.holeFillT = Date.now();
        const oldRound = S.lastRound;
        S.round=o; S.id=o.id; S.clock=o.clock; S.t0=Date.now(); S.lastOkAt=Date.now(); if (o.name) S.name=o.name;
        if (oldRound && oldRound !== o.id) resetRound("round id");
        S.lastRound = o.id;
        S.over = !!o.over;
        localStorage.setItem("ld-visit", o.id);
        say("vào round " + o.id + " (clock " + Math.round(o.clock) + "s, " + (o.resumed?"resume":"enter") + ")");
        break;
      case "scene": case "first": {
        const s = o.s || o;
        if (S.sceneRound && s.round && s.round !== S.sceneRound) resetRound("scene round");
        if (s.round) S.sceneRound = s.round;
        S.over = !!s.over;
        const prev = S.scene && S.scene.hunt ? S.scene.hunt : null;
        S.scene = s; S.put = s.put;
        if (s.at) S.pos = {x:s.at.x, z:s.at.z, yaw:s.at.yaw};
        if (s.means) { S.gold=s.means.gold; S.digs=s.means.digs; S.finds=s.means.finds; }
        S.xp = s.xp ?? S.xp;
        if (!prev || JSON.stringify(prev.notes) !== JSON.stringify(s.hunt?.notes)) {
          say("notes: " + JSON.stringify(s.hunt?.notes) + " clues: " + JSON.stringify(s.hunt?.clues));
          S.queue = []; S.qi = 0;                // vùng ứng viên đổi → dựng lại
        }
        if (!S.queue.length) buildQueue();
        if (S.alive && !S.loops) startLoops();
        break;
      }
      case "chat": { const nm = o.name || o.nm || "?"; if (o.id === -1 || o.name === "Last Dig") { say("server chat: " + (o.text || "")); if (/digging is paused|pvp is on/i.test(o.text || "")) { S.pvpMsg = Date.now(); S.pvpAt = Date.now(); } } break; }
      case "storm": {
        const st = o.state;
        if (st && st.ends) {
          S.storm = st;
          if (S.stormLogged !== st.starts) { S.stormLogged = st.starts; say("storm: đánh " + new Date(st.starts).toISOString().slice(11,19) + " → " + new Date(st.ends).toISOString().slice(11,19)); }
        } else { if (S.storm) say("storm kết thúc"); S.storm = null; }
        break;
      }
      case "dug": {
        const p = S.pending.get(o.n); S.pending.delete(o.n);
        if (S.target && p && Math.hypot(S.target[0]-p[0], S.target[1]-p[1]) < 2.5) S.target = null;
        const k = p ? key(p[0],p[1]) : null;
        if (o.why !== "blocked") { S.blockRun = 0; S.blkStreak = 0; }
        if (o.ok) S.lastOkAt = Date.now();
        const wk = o.why || (o.ok ? "ok" : "noWhy");
        S.why[wk] = (S.why[wk]||0)+1;
        S.dugLog.push({n:o.n, why:wk, ok:o.ok, end:o.end||null, x:p?p[0]:null, z:p?p[1]:null, nh:p?p[3]:null});
        if (S.dugLog.length>40) S.dugLog.shift();
        if (o.ok) {
          if (p) addHolePt(p[0], p[1]);                     // hố vừa đào chính là điểm mình vừa đào → ghi vào bản đồ để không đào lại
          S.ok++; S.okPts = S.okPts || []; S.okPts.push([p ? p[0] : S.pos.x, p ? p[1] : S.pos.z, Date.now()]); if (S.okPts.length > 8) S.okPts.shift(); S.digWait = 3650; S.okSent = S.lastDigAt; S.lastOkEnd = o.end || null; S.barren = 0; S.blockRun = 0; if (k) S.grid.set(k,1);
          if (o.found) { S.won = o.found; say("*** KHO BÁU: " + o.found.x + "," + o.found.z + " win=" + o.found.win + " prize=" + o.found.prize); if (o.found.win) { send({t:"claim", id:o.found.win}); say("đã gửi claim " + o.found.win); } }
        } else if (o.why === "blocked") { S.blocked++; if (k) S.grid.set(k,2); if (p) { markBlocked(p[0], p[1]); S.blockPts.push([p[0], p[1], Date.now()]); if (S.blockPts.length > 200) S.blockPts.splice(0, 50); }
          if (++S.blockRun >= 6) { S.blockRun = 0; S.blkStreak = (S.blkStreak || 0) + 1;
            const heading = S.target && !inPvp() && Math.hypot(S.target[0]-S.pos.x, S.target[1]-S.pos.z) > 4;
            if (farRoamActive() || inPvp() || heading) { /* đang đi tới đích / PvP → giữ nguyên, không đổi target liên tục */ }
            else {
              const wantFar = S.blkStreak >= 2 || (Date.now() - (S.lastOkAt || 0) > 40000 && Date.now() - (S.lastFarRoam || 0) > 45000);
              if (wantFar && Date.now() - (S.lastFarRoam || 0) > 45000) { startFarRoam("blocked liên tiếp " + S.blkStreak + " lần"); }
              else {
                S.roam = S.blkStreak >= 2 ? roamPoint() : nearRoamPoint(); S.target = S.roam; S.queue = []; S.qi = 0; S.plan = null; S.roamFar = false;
                say("6 ô blocked liền → đổi chỗ gần " + S.roam.map(v=>Math.round(v)).join(","));
              }
            }
          } }
        else if (o.why === "locked") { S.lockedN++; S.lastDigAt = Date.now()+3000;
          if (S.lockedN % 20 === 1) say("shovel locked " + S.lockedN + " lần (chờ check)" );
          if (S.lockedN % 25 === 0 && !S.check) { say("locked lâu mà không có check → mở lại socket"); try{S.ws.close();}catch{} } }
        else if (o.why === "dug") { S.taken++; if (k) S.grid.set(k,3);
          if (++S.barren >= 25) { S.barren = 0; S.roam = roamPoint(); S.target = S.roam; S.queue = []; S.qi = 0; say("25 ô đã có hố → roam tới " + S.roam.map(v=>Math.round(v)).join(",")); } }
        else if (o.why === "far") { S.far++; if (k) S.grid.delete(k);
          if (o.x != null) { S.pos.x = o.x; S.pos.z = o.z; }
          else if (Date.now() - (S.nearAt || 0) > 1500) { S.nearAt = Date.now(); send({ t: "near" }); } }
        else if (o.why === "fast") { S.fast++; S.digWait = 300; }
        else if (!o.ok && !o.why) {
          // server không kèm lý do -> PvP đang đánh nhau: thử lại mỗi 0.8s, xong fight là đào tiếp ngay
          S.pausedN = (S.pausedN || 0) + 1; S.pvpAt = Date.now();
          if (S.pausedN === 1) say("dig bị chặn (PvP) → chạy vùng ít đào + vung xẻng mỗi 0.8s");
          S.digWait = 800;
          if (k) S.grid.delete(k);
        }
        if (o.ok || o.why) S.pausedN = 0;
        if (!o.ok && !o.why) { /* digWait đã đặt 800 */ }
        else if (o.why === "fast") { S.lastDigAt = Date.now(); }
        else if (o.why === "locked") { /* giữ */ }
        else if (!o.ok) { S.digWait = 0; }
        S.candAt = 0;
        break;
      }
      case "back":
        // server trả về vị trí hợp lệ cuối (đụng vật cản / bước lỗi) → ghi nhớ điểm bị chặn + né cục bộ
        if (o.hit) { S.pos.x=o.x; S.pos.z=o.z; S.put=o.put; S.plan=null; S.stall=0; break; }   // bị đẩy (PvP) → chỉ sync lại vị trí
        S.stall++; S.backAt = Date.now(); S.backs++;
        if (S.lastSent) {
          S.walk.set(wkey(S.lastSent[0], S.lastSent[1]), 2);
          S.obs.push([+S.lastSent[0].toFixed(2), +S.lastSent[1].toFixed(2), Date.now()]);
          if (S.obs.length > 400) S.obs.splice(0, 100);
        }
        S.pos.x=o.x; S.pos.z=o.z; S.put=o.put;
        S.walk.delete(wkey(S.pos.x, S.pos.z));        // ô đang đứng là đi được
        S.plan = null;
        S.stepLen = Math.max(0.4, S.stepLen*0.9);
        S.wander = 0; S.wanderAt = 0;
        if (S.stall % 4 === 0) send({t:"jump"});
        if (S.stall >= 5) {
          S.stall = 0; S.dirTurn = 0; S.pauseUntil = Date.now()+250;
          S.plan = null; S.wander = 0; S.wanderAt = 0;
          if (S.siteE >= 0 && S.siteE === S.siteWant) {
            const sp = SITES[S.siteE];
            const a = Math.atan2(sp[0]-S.pos.x, sp[1]-S.pos.z) + (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random()*0.8);
            const r = 8 + Math.random()*8;
            const dx = Math.max(ISLAND[0]+8, Math.min(ISLAND[2]-8, S.pos.x + Math.sin(a)*r));
            const dz = Math.max(ISLAND[1]+8, Math.min(ISLAND[3]-8, S.pos.z + Math.cos(a)*r));
            S.roam = [+dx.toFixed(1), +dz.toFixed(1)]; S.target = S.roam; S.plan = null; S.queue = []; S.qi = 0;
            say("site kẹt → vòng qua " + S.roam.join(","));
          } else {
            if (!S.stuckFrom || Math.hypot(S.pos.x-S.stuckFrom[0], S.pos.z-S.stuckFrom[1]) > 3) { S.stuckFrom=[S.pos.x,S.pos.z]; S.stuckN=1; }
            else S.stuckN = (S.stuckN||0)+1;
            if (S.stuckN >= 3) {
              S.stuckN = 0; S.stuckFrom = [S.pos.x, S.pos.z];
              if (S.roam) { S.roam = roamPoint(); S.target = S.roam; say("roam kẹt lâu → đổi điểm " + S.roam.join(",")); }
              else { S.barren = 0; S.roam = roamPoint(); S.target = S.roam; S.queue = []; S.qi = 0; say("kẹt đường → roam tới " + S.roam.map(v=>Math.round(v)).join(",")); }
            } else {
              // kẹt cục bộ → né ngang/lùi 2.5–4 m rồi đi tiếp, chưa bỏ đích
              const tx0 = S.target ? S.target[0] : S.pos.x, tz0 = S.target ? S.target[1] : S.pos.z;
              const a = Math.atan2(tx0-S.pos.x, tz0-S.pos.z) + (Math.random() < 0.5 ? -1 : 1) * (1.4 + Math.random()*0.9);
              const r = 2.5 + Math.random()*1.5;
              const dx = Math.max(ISLAND[0]+8, Math.min(ISLAND[2]-8, S.pos.x + Math.sin(a)*r));
              const dz = Math.max(ISLAND[1]+8, Math.min(ISLAND[3]-8, S.pos.z + Math.cos(a)*r));
              S.roam = [+dx.toFixed(1), +dz.toFixed(1)]; S.target = S.roam; S.plan = null; S.queue = []; S.qi = 0;
              say("kẹt → né sang " + S.roam.join(","));
            }
          }
        }
        break;
      case "claimed": case "win": case "wins":
        say("server: " + JSON.stringify(o).slice(0,160)); break;
      case "pins":
        S.pins = o.spots || []; break;
      case "hunt": {
        const h = o.hunt;
        if (!h) break;
        if (h.round && S.scene && S.scene.round && h.round !== S.scene.round) break;
        const old = S.scene && S.scene.hunt;
        if (S.scene) S.scene.hunt = h;
        const oc = old ? JSON.stringify([old.clues, old.notes]) : "";
        if (oc !== JSON.stringify([h.clues, h.notes])) {
          S.candAt = 0;
          const hi = huntInfo();
          say("hunt: clues " + JSON.stringify(h.clues) + " notes " + JSON.stringify(h.notes) + " · vùng clue " + (hi ? hi.regionPct : "?") + "%");
        }
        break;
      }
      case "progress":
        if (o.means) { S.gold=o.means.gold; S.digs=o.means.digs; S.finds=o.means.finds; }
        S.xp = o.xp ?? S.xp; break;
      case "near": S.pos.x=o.x; S.pos.z=o.z; S.put=o.put; say("near " + o.x+","+o.z); break;
      case "prize": case "wins": say("event " + o.t + ": " + JSON.stringify(o).slice(0,120)); break;
      case "over": S.over = true; say("round kết thúc (over): " + JSON.stringify(o).slice(0,120) + " → chờ round mới"); break;
      case "elsewhere": S.fastRe = 1; say("bị đá elsewhere → resume lại ngay"); try { S.ws && S.ws.close(); } catch (e) {} break;
      case "error":
        S.errors.push(o.why); say("LỖI: " + o.why);
        if (o.why === "elsewhere" || o.why === "busy") { S.fastRe = 1; break; }
        if (o.why === "gone" || o.why === "name" || o.why === "idle" || o.why === "old") {
          localStorage.removeItem("ld-visit"); S.id = null;
          try { sessionStorage.removeItem("th-visit"); } catch (e) {}
          try { S.ws && S.ws.close(); } catch (e) {}
          S.ws = null; S.pending && S.pending.clear();
          S.scene = null; S.sceneRound = null; S.over = false; S.locked = false; S.check = null; S.tried = [];
          if (S.onT) { clearTimeout(S.onT); S.onT = 0; }
          scheduleOnline("session " + o.why, 300);
        }
        break;
      case "check": {
        S.checks++; S.check = o.c || null; S.locked = true; S.tried = []; if (S.check) S.answered.delete(S.check.id);
        say("CHECK#" + S.checks + " " + JSON.stringify(S.check).slice(0,420));
        solveCheck();
        break;
      }
      case "checked":
        say("checked ok=" + o.ok + " tries=" + o.tries + " wait=" + (o.wait ?? "-"));
        if (o.ok) { S.locked = false; S.check = null; S.tried = []; say("xong check → đào tiếp"); }
        else if (!(o.tries > 0)) { S.restUntil = Date.now() + ((o.wait ?? 30) * 1000); say("slip → nghỉ " + (o.wait ?? 30) + "s"); }
        else setTimeout(solveCheck, 900);
        break;
      case "free":
        S.locked = false; S.check = null; S.tried = [];
        break;
      case "unknown": case "online": case "release": case "searched": case "close": case "chatHistory": case "blows": case "petAct": case "poll": case "names": case "wish": case "air": break;
      default:
        if (!S.unknown[o.t]) { S.unknown[o.t] = 1; say("loại chưa biết: " + o.t + " " + JSON.stringify(o).slice(0,160)); }
        else S.unknown[o.t]++;
        break;
    }
  }

  function wsShim() {
    // Chặn client của trang tự mở WebSocket mới (site mới auto-reconnect → đá session "elsewhere" qua lại với bot).
    // Chỉ socket do bot tạo (có cờ __botWS) mới đi ra thật; socket của trang trả về object câm.
    if (window.__wsShim) return;
    const Orig = window.WebSocket;
    const Fake = function () { this.readyState = 0; this.send = function(){}; this.close = function(){}; this.addEventListener = function(){}; this.removeEventListener = function(){}; this.dispatchEvent = function(){}; };
    Fake.CONNECTING = 0; Fake.OPEN = 1; Fake.CLOSING = 2; Fake.CLOSED = 3;
    function W(url, proto) {
      if (window.__botWS) { window.__botWS = 0; return proto ? new Orig(url, proto) : new Orig(url); }
      return new Fake();
    }
    W.CONNECTING = 0; W.OPEN = 1; W.CLOSING = 2; W.CLOSED = 3; W.prototype = Orig.prototype;
    window.WebSocket = W; window.__wsShim = 1;
  }
  function connect() {
    if (S.ws && (S.ws.readyState===0 || S.ws.readyState===1)) return;
    wsShim(); window.__botWS = 1;
    const ws = new WebSocket("wss://lastdig.com/play");
    S.ws = ws; ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      if (S.ws !== ws) return;
      const CAPS = { lands: ["island","bay","snow","canyon","jungle","volcano","pharaoh","test","large"], finds: true, mail: true, voice: true };
      if (S.enter) { const e = S.enter; S.enter = null; send({ t: "enter", name: e.name, turnstile: e.tok, v: V, area: 1, ...CAPS, pvp: true, blows: true, polls: true, solid: true, scenes: true, maps: true, signs: true, deals: true, channel: "en" }); }
      else send({t:"resume", id: S.id || localStorage.getItem("ld-visit"), v:V, page:true, area:1, ...CAPS, pvp:true, blows:true, polls:true, solid:true, scenes:true, maps:true, signs:true, deals:true, channel:"en"});
    };
    ws.onmessage = (ev) => {
      if (S.ws !== ws) return;
      if (typeof ev.data === "string") { let o; try{o=JSON.parse(ev.data);}catch{return;} onJSON(o); }
      else if (ev.data && ev.data.byteLength) { const b0 = new Uint8Array(ev.data, 0, 1)[0]; if (b0 === 4) onGround(ev.data); else onBeat(ev.data); }
      // tab nền: Chrome bóp setTimeout/setInterval (1s → 1/phút) nhưng message WS vẫn về → đẩy tick theo message
      if (S.alive && Date.now() - (S.lastTickAt || 0) >= PATH_MS - 25) tick();
    };
    ws.onclose = () => { if (S.ws !== ws) return; if (S.alive) { const fast = S.fastRe; S.fastRe = 0; if (!fast) say("mất kết nối → resume sau 3s");
      setTimeout(() => { if (!S.alive) return;
        if (S.id || localStorage.getItem("ld-visit") || S.enter) { if (!(S.ws && (S.ws.readyState===0||S.ws.readyState===1))) connect(); }
        else scheduleOnline("mất kết nối", 0);
      }, fast ? 180 : 3000); } };
    ws.onerror = () => {};
  }

  function scheduleOnline(why, ms) {
    if (!S.alive || S.scene || S.renewing || S.onT) return;
    S.onT = setTimeout(async () => {
      S.onT = 0;
      if (!S.alive || S.scene) return;
      const ok = await reenter(why);
      if (!ok && S.alive && !S.scene) scheduleOnline("thử lại", 5000);
    }, ms || 0);
  }
  async function reenter(why) {
    if (S.renewing) return false;
    S.renewing = true;
    try {
      say("re-enter (" + why + ") → lấy turnstile + enter mới");
      const tok = await tsToken(TS_SITE, "enter");
      if (!tok) { say("re-enter: không có turnstile token"); try { S.renewing=false; } catch(e){} const b = await bootstrap(); S.renewing=false; return !!b; }
      localStorage.removeItem("ld-visit"); S.id = null;
      S.enter = { name: S.name || "azzz", tok };
      try { S.ws && S.ws.close(); } catch (e) {}
      S.ws = null; S.scene = null; S.sceneRound = null; S.over = false; S.locked = false; S.restUntil = 0;
      S.pending && S.pending.clear();
      connect();
      for (let i = 0; i < 60 && !S.scene; i++) await new Promise(r => setTimeout(r, 300));
      if (S.scene) { say("re-enter: vào round mới " + (S.id || "")); startLoops(); return true; }
      say("re-enter: không nhận được scene");
      return false;
    } catch (e) { say("re-enter lỗi: " + e); return false; }
    finally { S.renewing = false; }
  }
  function startLoops() {
    if (S.loops) return;
    S.loops = true;
    clearInterval(S.hudT); S.hudT = setInterval(hud, 1000);
    clearInterval(S.probeT); S.probeT = setInterval(() => { if (S.alive) probeNear(); }, 60);
    tick();
    say("vòng lặp chạy (tick + probe)");
  }

  /* Cần 1 lần bấm Play ở trang để có Turnstile + th-visit, rồi bot chiếm phiên. */
  async function bootstrap() {
    if (S.booting) return false;
    S.booting = true;
    try { return await bootstrap1(); } catch (e) { say("bootstrap lỗi: " + e); return false; } finally { S.booting = false; }
  }
  async function bootstrap1() {
    let id = localStorage.getItem("ld-visit") || sessionStorage.getItem("th-visit");
    if (!id) {
      const btns = [...document.querySelectorAll("button")].filter(b=>b.offsetParent!==null);
      const play = btns.find(b=>/^Play/.test((b.innerText||"").trim()) && !/without/i.test(b.innerText))
                || btns.find(b=>/^Play here$/i.test((b.innerText||"").trim()));
      if (play) { play.click(); say("bấm Play để xin phiên…"); }
      for (let i=0;i<50 && !id && !S.scene;i++) { await new Promise(r=>setTimeout(r,500)); id = sessionStorage.getItem("th-visit"); }
    }
    if (!id) { say("KHÔNG lấy được th-visit — mở lastdig.com, bấm Play 1 lần"); return false; }
    S.id = id; localStorage.setItem("ld-visit", id);
    connect();
    for (let i=0;i<30 && !S.scene;i++) await new Promise(r=>setTimeout(r,400));
    return !!S.scene;
  }

  /* ---------------- HUD ---------------- */
  function hud() {
    let el = document.getElementById("ld-bot-hud");
    if (!el) {
      el = document.createElement("div"); el.id="ld-bot-hud";
      el.style.cssText="position:fixed;right:8px;bottom:8px;z-index:99999;background:#111c;color:#e8f0d8;"+
        "font:12px/1.45 ui-monospace,monospace;padding:8px 10px;border:1px solid #33503f;border-radius:10px;max-width:340px;white-space:pre-wrap";
      document.body.append(el);
    }
    el.textContent =
      "LAST DIG BOT " + (S.alive?"● chạy":"○ dừng") + " [" + S.mode + "]\n" +
      "pos " + S.pos.x.toFixed(1) + "," + S.pos.z.toFixed(1) + " → " +
        (S.target ? S.target.map(v=>v.toFixed(0)).join(",") : "-") +
        "  d=" + (S.target ? Math.hypot(S.target[0]-S.pos.x,S.target[1]-S.pos.z).toFixed(1) : "-") + "m\n" +
      "ok " + S.ok + " · chặn " + S.blocked + " · có hố " + S.taken + " · xa " + S.far + " · nhanh " + S.fast +
        (S.lockedN ? " · khoá " + S.lockedN : "") + "\n" +
      (S.locked ? ("⚠ CHECK chờ: " + JSON.stringify(S.check && (S.check.words ? S.check.words.map(w=>w[1]||w[0]) : S.check)).slice(0,150) + " → LD.pick(i)\n") : "") +
      "digs " + S.digs + " · finds " + S.finds + " · gold " + S.gold + " · xp " + S.xp + " · hàng đợi " + S.queue.length + "\n" +
      (() => { const hi = huntInfo(); if (!hi) return ""; return "hunt: clues " + JSON.stringify(hi.clues) + " notes " + JSON.stringify(hi.notes) + " · vùng " + hi.regionPct + "%" + (hi.notesTodo.length ? " · cần note site " + hi.notesTodo.join(",") : "") + "\n"; })() +
      S.log.slice(-4).map(l=>l[0]+" "+l[1]).join("\n");
  }

  const LD = {
    alive:false, state:S, clueOK, regionOK, LAND, SITES, hunt: huntInfo,
    async start(mode) {
      if (mode) S.mode = mode;
      if (S.alive) return "đã chạy";
      S.alive=true; LD.alive=true;
      S.queue=[]; S.qi=0;
      clearInterval(S.hudT); S.hudT=setInterval(hud,1000);
      say("bắt đầu tự đào (" + S.mode + ")");
      const ok = await bootstrap();
      if (!ok) { say("chưa vào được round → tự thử enter/Turnstile lại mỗi 5s"); scheduleOnline("chưa vào round", 800); return "pending"; }
      startLoops();
      return "started";
    },
    async renew(name) {
      S.alive = true; LD.alive = true;
      const tok = await tsToken(TS_SITE, "enter");
      if (!tok) { say("renew: không có turnstile token"); return null; }
      S.enter = { name: name || "azzz", tok };
      try { S.ws && S.ws.close(); } catch (e) {}
      S.ws = null; S.scene = null; S.sceneRound = null;
      connect();
      for (let i = 0; i < 50 && !S.scene; i++) await new Promise(r => setTimeout(r, 300));
      if (!S.scene) { say("renew: không nhận được scene"); return null; }
      say("renew: session mới " + S.id);
      startLoops();
      return S.id;
    },
    stop() { S.alive=false; LD.alive=false; S.loops=false; clearInterval(S.hudT); clearInterval(S.probeT); clearTimeout(S.tickT); S.lastTickAt=0; try{S.ws&&S.ws.close();}catch{} say("dừng"); return "stopped"; },
    mode(m) { S.mode=m; S.queue=[]; S.qi=0; S.candAt=0; S.siteWant=-2; S.siteE=-1; S.siteWaitAt=0; S.roam=null; S.target=null; S.plan=null; return m; },
    box(x0,z0,x1,z1) { S.box=[x0,z0,x1,z1]; S.queue=[]; S.qi=0; return S.box; },
    grid() { return { known:S.grid.size, ok:S.ok, blocked:S.blocked, taken:S.taken }; },
    checkInfo() { return { check:S.check, locked:S.locked, tried:S.tried, restMs:Math.max(0,S.restUntil-Date.now()), checks:S.checks }; },
    async pick(i) { const c=S.check; if (!c || !c.words) return "không có check words";
      const tok = c.site ? await tsToken(c.site) : null;
      send({t:"answer", id:c.id, x:i, ...(tok?{token:tok}:{})}); S.tried.push(i);
      return "đã chọn " + i + ": " + ((c.words[i]||[])[1]||(c.words[i]||[])[0]) + " token=" + (tok?"có":"KHÔNG"); },
    answer(o2) { const c=S.check; if (!c) return "không có check"; send({t:"answer", id:c.id, ...o2}); return "ok"; },
    other() { const c=S.check; if (!c) return "không có check"; send({t:"other", id:c.id}); return "ok"; },
    oddPick, CATS, solveCheck,
    status() { return { pos:S.pos, target:S.target, mode:S.mode, why:S.why, ok:S.ok, blocked:S.blocked, taken:S.taken,
      far:S.far, fast:S.fast, backs:S.backs, queue:S.queue.length, gold:S.gold, digs:S.digs, finds:S.finds, xp:S.xp,
      clues:S.scene&&S.scene.hunt&&S.scene.hunt.clues, notes:S.scene&&S.scene.hunt&&S.scene.hunt.notes,
      hunt:(() => { const hi = huntInfo(); return hi && { clues:hi.clues, notes:hi.notes, riddles:hi.riddles, sitesReady:hi.sitesReady, notesTodo:hi.notesTodo, regionPct:hi.regionPct }; })(),
      locked:S.locked, check:S.check, lockedN:S.lockedN, checks:S.checks, restMs:Math.max(0,S.restUntil-Date.now()),
      won:S.won, errors:S.errors, dug:S.dugLog.slice(-8), log:S.log.slice(-10) }; },
  };
  window.LD = LD;
  say("LD sẵn sàng: LD.start() | LD.stop() | LD.status()");
  return LD;
})();

/* auto start sau khi dán */
window.LD.start("farm");

    /* ===== END farm.txt ===== */
    console.log('[LastDigFarm] farm loaded, LD=' + (typeof window.LD));
    // Luoi do: trang home chua co phien thi tu bam Play
    const hasSession = () => !!(sessionStorage.getItem('th-visit') || localStorage.getItem('ld-visit'));
    for (let i = 0; i < 40 && !hasSession(); i++) {
      const play = [...document.querySelectorAll('button')].find(b => b.offsetParent !== null && /^Play/.test((b.innerText || '').trim()) && !/without/i.test(b.innerText));
      if (play && !play.__ldClicked) { play.__ldClicked = true; try { play.click(); } catch (e) {} }
      await sleep(500);
    }
  } catch (e) {
    console.error('[LastDigFarm] loi:', e);
    toast('LastDigFarm loi: ' + ((e && e.message) || e));
  }
})();
