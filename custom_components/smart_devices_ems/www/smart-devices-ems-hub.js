// Scherm voor een Google Nest Hub (type: custom:smart-devices-ems-hub).
//
// Bedoeld om met Home Assistant Cast op een Nest Hub te zetten: een gecast dashboard
// reageert niet op aanraken, dus dit is een kijkscherm zonder knoppen. Alles is getekend
// op een vast canvas van 1024 x 600 (de Nest Hub) en wordt als geheel geschaald naar de
// ruimte die er is, zodat het ook op een Hub Max of in de dashboard-editor klopt.
// Bewust schalen met transform en geen container-eenheden: de browser van de Hub is
// niet de nieuwste.
//
// Twee weergaven:
//   weergave: ringen  grote ringen en getallen, zoals het HomeWizard Energy Display
//   weergave: huis    het 3D-huis in het landschap, met het weer en alle getallen van nu
// Ringen: standaard donker (thema: donker); "ha" volgt het thema van Home Assistant. Het huis heeft
// altijd een lucht, gekleurd naar de zonnestand en het weer (lucht() in de portal, utils/lucht.js).
//
// vindEntiteiten en fmtW zijn een kopie van smart-devices-ems-huis.js (zelfde map);
// pas ze daar ook aan. Puur ASCII, om dezelfde reden als die kaart.

const DOMEIN = "smart_devices_ems";
const B = 1024, H = 600;
const KLEUR = {
  levert: "#0F9D6B", zon: "#F59E0B", net: "#3B5BDB",
  wacht: "#9AA39E", auto: "#22A355", boiler: "#0EA5C6", huis: "var(--h-ink)",
};
// Zelfde tokens als de klantweergave van de portal (styles/klant.css).
const THEMA = {
  licht: { bg: "#F3F4EF", card: "#FFFFFF", fill: "#F6F7F3", line: "#E3E6DE", ink: "#101614", muted: "#5D6661", waarsch: "#7A3E00", waarschBg: "#FFF4E5" },
  donker: { bg: "#0D1210", card: "#161D1A", fill: "#1C2521", line: "#26302B", ink: "#ECF1EE", muted: "#9CA9A2", waarsch: "#FFCF8A", waarschBg: "#33260F" },
};

function vindEntiteiten(hass, deviceId) {
  const per = {};
  let apparaat = deviceId;
  for (const e of Object.values(hass.entities || {})) {
    if (e.platform !== DOMEIN || !e.translation_key) continue;
    if (!apparaat) apparaat = e.device_id;
    if (e.device_id !== apparaat) continue;
    per[e.translation_key] = e.entity_id;
  }
  return per;
}

const nl = (v, d) => v.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });
function fmtW(w) {
  const a = Math.abs(w ?? 0);
  if (a >= 1000) return { getal: nl(a / 1000, 1), eenheid: "kW" };
  return { getal: String(Math.round(a)), eenheid: "W" };
}
const fmtKwh = (v) => (v == null ? "\u2014" : nl(v, v >= 100 ? 0 : 1));
const fmtCt = (eur) => (eur == null ? "\u2014" : nl(eur * 100, 1));
function fmtTijd(iso) {
  if (!iso || ["unknown", "unavailable"].includes(iso)) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function leesStand(hass, ent) {
  const st = (k) => (ent[k] ? hass.states[ent[k]] : undefined);
  const getal = (k) => {
    const v = parseFloat(st(k)?.state);
    return Number.isFinite(v) ? v : null;
  };
  const tekst = (k) => {
    const v = st(k)?.state;
    return v && !["unknown", "unavailable"].includes(v) ? v : null;
  };
  return {
    pv: getal("vermogen_zon") ?? 0, huis: getal("vermogen_huis") ?? 0,
    bat: getal("vermogen_accu") ?? 0, grid: getal("vermogen_net") ?? 0,
    auto: getal("vermogen_auto"), boiler: getal("vermogen_boiler"),
    soc: getal("accu_stand"), autoSoc: getal("auto_stand"), autoStatus: tekst("auto_status"),
    temp: getal("boiler_temperatuur"),
    heeftAuto: !!ent.vermogen_auto, heeftBoiler: !!ent.vermogen_boiler,
    prijs: getal("prijs_nu"), prijsUur: getal("prijs_over_een_uur"),
    laagst: getal("prijs_laagst_vandaag"), hoogst: getal("prijs_hoogst_vandaag"), laagstOm: fmtTijd(tekst("prijs_laagst_vandaag_om")),
    zonDag: getal("vandaag_zon"), huisDag: getal("vandaag_huis"),
    afnameDag: getal("vandaag_net_afname"), terugDag: getal("vandaag_net_terug"),
    autoDag: getal("vandaag_auto"), boilerDag: getal("vandaag_boiler"),
    bespaard: getal("besparing_vandaag"),
    gas: getal("gas_vandaag"), gasGem: getal("gas_gemiddeld_dag"),
    water: getal("water_vandaag"), waterGem: getal("water_gemiddeld_dag"),
    heeftGas: !!ent.gas_vandaag, heeftWater: !!ent.water_vandaag,
    verouderd: tekst("verouderd") === "on",
    leeg: !ent.vermogen_huis,
    boilerInHuis: tekst("boiler_in_huis") !== "off",
    weer: tekst("weer") && st("weer").attributes?.temp_c != null ? { ...st("weer").attributes, soort: st("weer").state } : null,
    onbekend: ["vermogen_huis", "vermogen_net", "vermogen_accu"].some((k) => tekst(k) == null),
  };
}

const AUTO_TEKST = {
  kabel_los: "kabel los", aangesloten: "aangesloten", laadt: "laadt",
  vol: "vol", wacht_op_zon: "wacht op zon", wacht: "wacht",
};

// -- Weergave "ringen": zoals het HomeWizard Energy Display -----------------
// Zelfde kleuren als STREAM in de portal (portal/frontend/src/utils/colors.js):
// afname paars, teruglevering groen, zon amber, gas rozerood, water blauw.
// Pas ze daar ook aan als ze hier veranderen.
const RING = { gas: "#E11D48", water: "#3B82F6", net: "#A855F7", terug: "#10B981", zon: "#F59E0B",
  auto: "#4ADE80", boiler: "#06B6D4", prijs: "#F59E0B", euro: "#10B981" };
const klem = (v) => Math.max(0, Math.min(1, v));

function ring(cx, cy, r, dikte, frac, kleur) {
  const omtrek = 2 * Math.PI * r;
  const f = klem(frac);
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${dikte}" style="stroke: var(--h-line)" />`
    + (f > 0.004 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${kleur}" stroke-width="${dikte}"
        stroke-linecap="round" stroke-dasharray="${(f * omtrek).toFixed(1)} ${omtrek.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})" />` : "");
}

const ICOON = {
  prijs: `<path d="M8 20 L20 8 H32 V20 L20 32 Z" /><circle cx="26" cy="14" r="2.2" />`,
  euro: `<circle cx="20" cy="20" r="13" /><path d="M25 14.5 A7 7 0 1 0 25 25.5 M11 18 H22 M11 22 H22" />`,
  auto: `<path d="M6 26 V20 L10 13 H30 L34 20 V26 Z M6 26 V29 M34 26 V29" /><circle cx="12" cy="22" r="1.6" /><circle cx="28" cy="22" r="1.6" />`,
  boiler: `<path d="M17 25 V8 A3 3 0 0 1 23 8 V25 A6 6 0 1 1 17 25 Z" /><path d="M20 15 V28" />`,
  zon: `<circle cx="20" cy="20" r="6.5" /><path d="M20 5 V9 M20 31 V35 M5 20 H9 M31 20 H35 M9.4 9.4 L12.2 12.2 M27.8 27.8 L30.6 30.6 M9.4 30.6 L12.2 27.8 M27.8 12.2 L30.6 9.4" />`,
};

// "12 \u20ac67": het hele getal groot, eenheid en decimalen klein ernaast.
function regel({ icoon, kleur, heel, boven, onder, balk = "", label }) {
  return `<div class="regel">
    <svg class="icoon" viewBox="0 0 40 40" fill="none" stroke="${kleur}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICOON[icoon]}</svg>
    <div class="regel-rechts">
      <div class="regel-getal cijfer"><span class="heel">${heel}</span><span class="stapel"><span>${boven}</span><span>${onder}</span></span></div>
      ${balk}
      <div class="regel-label">${label}</div>
    </div>
  </div>`;
}
const balkVol = (frac, kleur) => `<div class="balk"><i style="width:${(klem(frac) * 100).toFixed(1)}%;background:${kleur}"></i></div>`;
const balkPunt = (frac, kleur) => `<div class="balk schuif"><b style="left:${(klem(frac) * 100).toFixed(1)}%;background:${kleur}"></b></div>`;
function splits(v, d) {                            // 21.34 -> ["21", "3"]
  const [h, f = ""] = nl(v, d).split(",");
  return [h, f];
}

function stroomRegels(s) {
  const regels = [];
  if (s.prijs != null) {
    const [h, f] = splits(s.prijs * 100, 1);
    const bereik = s.hoogst != null && s.laagst != null && s.hoogst > s.laagst ? (s.prijs - s.laagst) / (s.hoogst - s.laagst) : 0.5;
    regels.push(regel({ icoon: "prijs", kleur: RING.prijs, heel: h, boven: "ct", onder: f,
      balk: balkPunt(bereik, RING.prijs),
      label: s.laagst != null && s.hoogst != null ? `${fmtCt(s.laagst)} \u2013 ${fmtCt(s.hoogst)} vandaag` : "per kWh" }));
  }
  if (s.bespaard != null) {
    const [h, f] = splits(s.bespaard, 2);
    regels.push(regel({ icoon: "euro", kleur: RING.euro, heel: h, boven: "\u20ac", onder: f,
      balk: balkVol(1, RING.euro), label: "bespaard vandaag" }));
  }
  if (s.heeftAuto && s.autoSoc != null) {
    const laadt = (s.auto ?? 0) > 50;
    regels.push(regel({ icoon: "auto", kleur: RING.auto, heel: String(Math.round(s.autoSoc)), boven: "%",
      onder: laadt ? fmtW(s.auto).getal : "", balk: balkVol(s.autoSoc / 100, RING.auto),
      label: laadt ? `auto laadt \u00b7 ${fmtW(s.auto).getal} ${fmtW(s.auto).eenheid}` : `auto \u00b7 ${AUTO_TEKST[s.autoStatus] ?? "wacht"}` }));
  } else if (s.heeftBoiler && s.temp != null) {
    regels.push(regel({ icoon: "boiler", kleur: RING.boiler, heel: String(Math.round(s.temp)), boven: "\u00b0C", onder: "",
      balk: balkPunt((s.temp - 30) / 40, RING.boiler), label: (s.boiler ?? 0) > 50 ? "boiler warmt op" : "boiler" }));
  } else if (s.zonDag != null) {
    const [h, f] = splits(s.zonDag, 1);
    regels.push(regel({ icoon: "zon", kleur: RING.zon, heel: h, boven: "kWh", onder: f, label: "zon vandaag" }));
  }

  return regels;
}

function ringenHtml(s, cfg) {
  if (s.heeftGas || s.heeftWater) return ringenGasWaterHtml(s, cfg);
  const netAf = s.grid > 50, netTerug = s.grid < -50;
  const netKleur = netTerug ? RING.terug : RING.net;
  const net = fmtW(s.grid), zon = fmtW(s.pv);
  const netMax = cfg.net_max_w || 6000, zonMax = cfg.zon_max_w || 5000;
  const accuKleur = { levert: RING.terug, zon: RING.zon, net: RING.net }[s.aiActie] ?? "#9AA39E";
  const accuTekst = s.bat > 50 ? "laadt" : s.bat < -50 ? "levert" : "accu";

  const regels = stroomRegels(s);

  return `<div class="ringen">
    <svg class="ringen-svg" viewBox="0 0 ${B} ${H}" aria-hidden="true">
      ${ring(250, 262, 178, 30, Math.abs(s.grid) / netMax, netKleur)}
      <text x="250" y="200" text-anchor="middle" font-size="22" style="fill: var(--h-muted)">${netAf ? "van het net" : netTerug ? "terug naar het net" : "net"}</text>
      <text x="250" y="292" text-anchor="middle" font-size="112" font-weight="600" class="cijfer" style="fill: var(--h-ink)">${net.getal}</text>
      <text x="250" y="340" text-anchor="middle" font-size="34" font-weight="600" fill="${netKleur}">${net.eenheid}</text>
      <text x="250" y="532" text-anchor="middle" font-size="34" font-weight="600" class="cijfer" style="fill: var(--h-ink)"><tspan fill="${RING.terug}">\u2191</tspan>${fmtKwh(s.terugDag)}<tspan dx="26" fill="${RING.net}">\u2193</tspan>${fmtKwh(s.afnameDag)}</text>
      <text x="250" y="562" text-anchor="middle" font-size="18" style="fill: var(--h-muted)">kWh vandaag</text>

      ${ring(585, 160, 104, 20, (s.soc ?? 0) / 100, accuKleur)}
      <text x="585" y="122" text-anchor="middle" font-size="18" style="fill: var(--h-muted)">${accuTekst}</text>
      <text x="585" y="180" text-anchor="middle" font-size="64" font-weight="600" class="cijfer" style="fill: var(--h-ink)">${s.soc != null ? Math.round(s.soc) : "\u2014"}</text>
      <text x="585" y="214" text-anchor="middle" font-size="26" font-weight="600" fill="${accuKleur}">%</text>

      ${ring(585, 440, 104, 20, s.pv / zonMax, RING.zon)}
      <text x="585" y="402" text-anchor="middle" font-size="18" style="fill: var(--h-muted)">zon</text>
      <text x="585" y="460" text-anchor="middle" font-size="64" font-weight="600" class="cijfer" style="fill: var(--h-ink)">${zon.getal}</text>
      <text x="585" y="494" text-anchor="middle" font-size="26" font-weight="600" fill="${RING.zon}">${zon.eenheid}</text>
    </svg>
    <section class="regels">${regels.join("")}</section>
  </div>`;
}

// Met gas en/of water: links alles van stroom bij elkaar, rechts gas en water.
// Hun ring is vol bij het gemiddelde dagverbruik van de afgelopen vier weken.
function ringenGasWaterHtml(s, cfg) {
  const netAf = s.grid > 50, netTerug = s.grid < -50;
  const netKleur = netTerug ? RING.terug : RING.net;
  const net = fmtW(s.grid), zon = fmtW(s.pv);
  const netMax = cfg.net_max_w || 6000, zonMax = cfg.zon_max_w || 5000;
  const accuKleur = { levert: RING.terug, zon: RING.zon, net: RING.net }[s.aiActie] ?? "#9AA39E";
  const accuTekst = s.bat > 50 ? "laadt" : s.bat < -50 ? "levert" : "accu";
  const tekst = (x, y, grootte, inhoud, extra = 'style="fill: var(--h-ink)"', gewicht = 600) =>
    `<text x="${x}" y="${y}" text-anchor="middle" font-size="${grootte}" font-weight="${gewicht}" class="cijfer" ${extra}>${inhoud}</text>`;
  const zacht = 'style="fill: var(--h-muted)"';
  const meter = (cx, cy, naam, kleur, waarde, gem, eenheid, d) => {
    const v = waarde == null ? "\u2014" : nl(waarde, d);
    return ring(cx, cy, 92, 18, gem ? (waarde ?? 0) / gem : 0, kleur)
      + tekst(cx, cy - 34, 17, naam, zacht, 400)
      + tekst(cx, cy + 18, 54, v)
      + tekst(cx, cy + 46, 22, eenheid, `fill="${kleur}"`)
      + (gem ? tekst(cx, cy + 68, 14, `gem. ${nl(gem, d)}`, zacht, 400) : "");
  };
  const gw = [];
  if (s.heeftWater) gw.push((cy) => meter(880, cy, "water vandaag", RING.water, s.water, s.waterGem, "liter", 0));
  if (s.heeftGas) gw.push((cy) => meter(880, cy, "gas vandaag", RING.gas, s.gas, s.gasGem, "m\u00b3", 2));
  const ys = gw.length === 2 ? [160, 420] : [290];

  return `<div class="ringen">
    <svg class="ringen-svg" viewBox="0 0 ${B} ${H}" aria-hidden="true">
      ${ring(196, 222, 160, 26, Math.abs(s.grid) / netMax, netKleur)}
      ${tekst(196, 150, 20, netAf ? "van het net" : netTerug ? "terug naar het net" : "net", zacht, 400)}
      ${tekst(196, 248, 100, net.getal)}
      ${tekst(196, 288, 30, net.eenheid, `fill="${netKleur}"`)}
      <text x="196" y="336" text-anchor="middle" font-size="24" font-weight="600" class="cijfer" style="fill: var(--h-ink)"><tspan fill="${RING.terug}">\u2191</tspan>${fmtKwh(s.terugDag)}<tspan dx="16" fill="${RING.net}">\u2193</tspan>${fmtKwh(s.afnameDag)}<tspan dx="8" font-size="16" font-weight="400" style="fill: var(--h-muted)">kWh</tspan></text>

      ${ring(520, 118, 86, 17, (s.soc ?? 0) / 100, accuKleur)}
      ${tekst(520, 86, 17, accuTekst, zacht, 400)}
      ${tekst(520, 134, 54, s.soc != null ? Math.round(s.soc) : "\u2014")}
      ${tekst(520, 162, 22, "%", `fill="${accuKleur}"`)}

      ${ring(520, 328, 86, 17, s.pv / zonMax, RING.zon)}
      ${tekst(520, 296, 17, "zon", zacht, 400)}
      ${tekst(520, 344, 54, zon.getal)}
      ${tekst(520, 372, 22, zon.eenheid, `fill="${RING.zon}"`)}

      <line x1="728" y1="40" x2="728" y2="560" stroke-width="2" style="stroke: var(--h-line)" />
      ${gw.map((f, i) => f(ys[i])).join("")}
    </svg>
    <section class="strook">${stroomRegels(s).join("")}</section>
  </div>`;
}

// -- Weergave "huis": lucht, huis en grond over het hele scherm ---------------
// Alleen wat er nu gebeurt, geen planning (keuze Chris, 20 dec 2026). Boven de horizon het weer en
// de klok, in de grond alle getallen in een rij met vaste kolommen. Het doek van het 3D-huis is
// het hele scherm; HUIS zegt waar het huis zelf daarin staat.
const HUIS = { x: 104, y: 108, b: B, h: H };
const ZACHT = "#D3DEE4";                          // = TEKST_ZACHT in utils/lucht.js (contrast getest)
const WOLK = `<path d="M12 31a7 7 0 0 1 .6-14A10 10 0 0 1 32 15.5a8 8 0 0 1 0 15.5Z" fill="#DCE5EA" />`;
const ZON = `<circle cx="22" cy="22" r="8" fill="#F9B233" /><g stroke="#F9B233" stroke-width="2.6" stroke-linecap="round">${
  [0, 1, 2, 3, 4, 5, 6, 7].map((a) => `<path d="M22 6V10" transform="rotate(${a * 45} 22 22)" />`).join("")}</g>`;
const MAAN = `<path transform="translate(22 22) scale(1.1)" d="M4 -11A11 11 0 1 0 11 4 9 9 0 0 1 4 -11Z" fill="#E9E4C9" />`;
const hoog = (g) => `<g transform="translate(0 -5)">${g}</g>`;
function weerIcoon(soort, dag) {
  const bol = dag ? ZON : MAAN;
  const binnen = {
    half: `<g transform="translate(8 -5) scale(.85)">${bol}</g><g transform="translate(-1 6) scale(.95)">${WOLK}</g>`,
    wolk: WOLK,
    mist: hoog(WOLK) + `<path d="M10 32H34M14 38H30" stroke="#DCE5EA" stroke-width="2.6" stroke-linecap="round" />`,
    regen: hoog(WOLK) + `<path d="M15 31l-2 6M23 31l-2 6M31 31l-2 6" stroke="#7FB4FF" stroke-width="2.6" stroke-linecap="round" />`,
    sneeuw: hoog(WOLK) + `<g fill="#fff"><circle cx="14" cy="33" r="2" /><circle cx="22" cy="37" r="2" /><circle cx="30" cy="33" r="2" /></g>`,
    onweer: hoog(WOLK) + `<path d="M24 27l-6 8h5l-2 7 8-10h-5l3-5Z" fill="#F9B233" />`,
  }[soort] ?? bol;                                // zon, of geen weer bekend: alleen zon of maan
  return `<svg viewBox="0 0 44 44" aria-hidden="true">${binnen}</svg>`;
}
const graden = (v) => `${v}\u00b0`;

function huisHtml(s, donker) {
  const watt = (v) => { const f = fmtW(v); return `${f.getal}<small>${f.eenheid}</small>`; };
  const doet = (v, plus, min, nul) => (v > 50 ? plus : v < -50 ? min : nul);
  const boilerAan = (s.boiler ?? 0) > 50;
  const getallen = [
    ["Zon", doet(s.pv, "levert", "geen", "geen"), watt(s.pv), KLEUR.zon],
    ["Accu", doet(s.bat, "laadt", "levert", "wacht"), watt(s.bat), "#22C08A"],
    ["Net", doet(s.grid, "afname", "terug", "geen"), watt(s.grid), KLEUR.net],
    ["Huis", "verbruikt", watt(s.huis)],
    s.heeftAuto && ["Auto", AUTO_TEKST[s.autoStatus] ?? (s.auto > 50 ? "laadt" : "wacht"), watt(s.auto)],
    // Boiler op "uit" niet tonen, tenzij hij toch stroom trekt (zoals de huiskaart).
    s.heeftBoiler && (s.boilerInHuis || boilerAan) && ["Boiler", boilerAan ? "warmt op" : "uit", watt(s.boiler)],
    ["Stroomprijs", "per kWh", `${fmtCt(s.prijs)}<small>ct</small>`],
    ["Bespaard", "vandaag", s.bespaard != null ? `<small>\u20ac</small>${nl(s.bespaard, 2)}` : "\u2014"],
  ].filter(Boolean);
  const w = s.weer;
  return `<div class="nu-scherm">
    <div class="huis-plek"></div>
    <div class="nu-weer">${weerIcoon(w?.soort, w ? w.dag : !donker)}${w ? graden(w.temp_c) : ""}</div>
    <div class="klok cijfer" data-klok></div>
    <div class="uren cijfer">${(w?.uren ?? []).filter((u) => u.om * 1000 > Date.now()).map((u) => `<div><span>${fmtTijd(u.om * 1000)}</span>${weerIcoon(u.soort, u.dag)}${graden(u.temp_c)}</div>`).join("")}</div>
    <section class="band" style="grid-template-columns:repeat(${getallen.length},minmax(0,1fr))">${getallen.map(([naam, status, v, kleur]) =>
      `<div><b class="cijfer">${v}</b><span>${kleur ? `<i style="background:${kleur}"></i>` : ""}${naam}</span><span class="doet">${status}</span></div>`).join("")}</section>
  </div>`;
}

class SmartDevicesEmsHub extends HTMLElement {
  static getStubConfig() { return { weergave: "ringen" }; }
  static getConfigElement() { return document.createElement("smart-devices-ems-hub-editor"); }

  setConfig(config) {
    this._config = { weergave: "ringen", ...config };
    this._sleutel = null;
    this._huis?.setConfig(this._huisConfig());      // niet opnieuw maken: dat bouwt het 3D-huis steeds op
    if (this._hass) this.hass = this._hass;
  }

  _huisConfig() {
    return { hub: HUIS, beweging: this._config.beweging, apparaat: this._config.apparaat, zon: this._config.zon };
  }

  getCardSize() { return 10; }
  getGridOptions() { return { columns: "full", rows: "auto" }; }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const ent = vindEntiteiten(hass, this._config.apparaat);
    let s = leesStand(hass, ent);
    // Portal onbereikbaar: alle sensoren vallen weg. Dan de laatste stand met een melding, geen nullen.
    if (!s.onbekend) this._laatste = s;
    else if (this._laatste) s = { ...this._laatste, verouderd: true };
    const hoogte = this._m?.zonHoogte(Date.now(), hass.config?.latitude || 0, hass.config?.longitude || 0) ?? 90;
    this._lucht = this._m?.lucht(hoogte, s.weer?.soort) ?? ["#37587A", "#476273"];
    this._donker = hoogte < -0.833;
    const sleutel = JSON.stringify([s, this._lucht, this._donker]);
    if (this._huis) this._huis.hass = hass;
    if (sleutel === this._sleutel) return;
    this._sleutel = sleutel;
    this._stand = s;
    this._teken();
  }

  connectedCallback() {
    if (!this._ro) {
      this._ro = new ResizeObserver(() => this._schaal());
      this._ro.observe(this);
    }
    this._klokTimer = this._klokTimer || setInterval(() => this._klok(), 15000);
  }
  disconnectedCallback() {
    this._ro?.disconnect();
    this._ro = null;
    clearInterval(this._klokTimer);
    this._klokTimer = 0;
  }

  _thema() {
    const k = this._config.thema ?? "donker";
    if (k === "licht" || k === "donker") return THEMA[k];
    return null;                                   // "ha": de kleuren van het HA-thema
  }

  _teken() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const s = this._stand;
    const th = this._thema();
    const vars = th ? `--h-bg:${th.bg};--h-card:${th.card};--h-fill:${th.fill};--h-line:${th.line};--h-ink:${th.ink};--h-muted:${th.muted};--h-w:${th.waarsch};--h-wbg:${th.waarschBg};`
      + `--primary-text-color:${th.ink};--secondary-text-color:${th.muted};--divider-color:${th.line};--card-background-color:${th.card};--ha-card-background:${th.card};--secondary-background-color:${th.fill};` : "";
    const huis = this._config.weergave === "huis";
    const lucht = huis && !s.leeg ? `--h-ink:#fff;--h-muted:${ZACHT};background:linear-gradient(${this._lucht.join(",")});` : "";
    let inhoud;
    if (s.leeg) inhoud = `<div class="leeg">Geen Smart Devices EMS gevonden. Voeg eerst de integratie toe.</div>`;
    else inhoud = huis ? huisHtml(s, this._donker) : ringenHtml(s, this._config);
    this.shadowRoot.innerHTML = `<style>${CSS}</style>
      <div class="buiten" style="${vars}${lucht}"><div class="canvas">
        ${s.verouderd ? `<div class="oud">Geen verse gegevens van de installatie</div>` : ""}
        ${inhoud}
      </div></div>`;
    if (huis && !s.leeg && !customElements.get("smart-devices-ems-huis")) {
      // De twee kaarten zijn aparte bronnen en laden in willekeurige volgorde.
      customElements.whenDefined("smart-devices-ems-huis").then(() => { this._sleutel = null; this.hass = this._hass; });
    } else if (huis && !s.leeg) {
      // De tekening zelf komt uit de huiskaart, zonder regels (die staan in de band).
      if (!this._huis) {
        this._huis = document.createElement("smart-devices-ems-huis");
        this._huis.setConfig(this._huisConfig());
        this._huis.addEventListener("ems-geladen", () => { this._m = this._huis?._m; this.hass = this._hass; }, { once: true });
      }
      this.shadowRoot.querySelector(".huis-plek").appendChild(this._huis);
      this._huis.hass = this._hass;
    } else {
      this._huis = null;
    }
    this._klok();
    this._schaal();
  }

  _klok() {
    const el = this.shadowRoot?.querySelector("[data-klok]");
    if (el) el.textContent = new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
  }

  _schaal() {
    const buiten = this.shadowRoot?.querySelector(".buiten");
    const canvas = this.shadowRoot?.querySelector(".canvas");
    if (!buiten || !canvas) return;
    const breed = this.clientWidth || B;
    // Op het scherm zelf (cast) vult hij de hoogte; in een gewoon dashboard de breedte.
    const hoog = this._config.vullen === false ? breed * H / B : Math.min(window.innerHeight || H, breed * H / B);
    const f = Math.min(breed / B, hoog / H);
    buiten.style.height = `${H * f}px`;
    canvas.style.transform = `scale(${f})`;
  }
}

const CSS = `
:host { display: block; }
.buiten {
  --h-bg: var(--primary-background-color, #F3F4EF); --h-card: var(--ha-card-background, var(--card-background-color, #fff));
  --h-fill: var(--secondary-background-color, #F6F7F3); --h-line: var(--divider-color, #E3E6DE);
  --h-ink: var(--primary-text-color, #101614); --h-muted: var(--secondary-text-color, #5D6661);
  --h-w: #7A3E00; --h-wbg: #FFF4E5;
  background: var(--h-bg); color: var(--h-ink); overflow: hidden; position: relative;
  font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, system-ui, sans-serif));
}
.canvas { width: ${B}px; height: ${H}px; transform-origin: 0 0; position: relative; box-sizing: border-box; }
.cijfer { font-variant-numeric: tabular-nums; }
.leeg { padding: 40px; font-size: 22px; }
.oud { position: absolute; top: 0; left: 0; right: 0; z-index: 2; text-align: center; padding: 6px;
  font-size: 15px; font-weight: 600; color: var(--h-w); background: var(--h-wbg); }

.ringen { position: relative; width: 100%; height: 100%; }
.ringen-svg { position: absolute; inset: 0; width: 100%; height: 100%; font-family: inherit; }
.regels { position: absolute; left: 730px; top: 40px; bottom: 40px; width: 270px;
  display: flex; flex-direction: column; justify-content: space-around; }
.regel { display: flex; align-items: center; gap: 18px; }
.strook { position: absolute; left: 24px; width: 680px; top: 448px; height: 128px;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; align-items: center; }
.strook .regel { gap: 12px; }
.strook .icoon { width: 34px; height: 34px; }
.strook .heel { font-size: 50px; }
.strook .stapel { font-size: 17px; gap: 3px; }
.strook .regel-label { font-size: 13px; }
.icoon { width: 44px; height: 44px; flex: none; }
.regel-rechts { flex: 1; min-width: 0; }
.regel-getal { display: flex; align-items: center; gap: 6px; line-height: 1; }
.heel { font-size: 70px; font-weight: 600; letter-spacing: -1px; }
.stapel { display: flex; flex-direction: column; gap: 6px; font-size: 22px; font-weight: 600; color: var(--h-muted); }
.balk { position: relative; height: 6px; border-radius: 3px; background: var(--h-line); margin-top: 10px; overflow: visible; }
.balk i { display: block; height: 100%; border-radius: 3px; }
.balk.schuif b { position: absolute; top: 50%; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 8px; }
.regel-label { margin-top: 7px; font-size: 15px; color: var(--h-muted); white-space: nowrap; }

.nu-scherm { position: relative; height: 100%; overflow: hidden; }
.huis-plek { position: absolute; left: ${HUIS.x}px; top: ${HUIS.y}px; width: 624px;
  --hub-x: ${HUIS.x}; --hub-y: ${HUIS.y}; --hub-b: ${HUIS.b}; --hub-h: ${HUIS.h}; }
/* dieper in de grond donkerder: daar staan de getallen */
.nu-scherm::before { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 150px; z-index: 1;
  background: linear-gradient(rgba(38,24,14,0), rgba(38,24,14,.62) 45%); }
.nu-weer { position: absolute; left: 232px; top: 30px; display: flex; align-items: center; gap: 14px; font-size: 46px; font-weight: 500; line-height: 1; }
.nu-weer svg { width: 104px; height: 104px; }
.klok { position: absolute; left: 800px; top: 34px; font-size: 64px; font-weight: 500; line-height: 1; letter-spacing: -1px; }
.uren { position: absolute; left: 800px; right: 32px; top: 124px; display: flex; flex-direction: column; gap: 10px; font-size: 26px; }
.uren div { display: grid; grid-template-columns: 70px 50px 1fr; align-items: center; text-align: right; }
.uren span { font-size: 21px; text-align: left; color: var(--h-muted); }
.uren svg { width: 46px; height: 46px; display: block; }
.band { position: absolute; left: 28px; right: 0; bottom: 26px; z-index: 2; display: grid; }
.band div { display: flex; flex-direction: column; }
.band b { font-size: 32px; font-weight: 600; line-height: 1.1; letter-spacing: -.5px; white-space: nowrap; }
.band small { font-size: 18px; font-weight: 500; letter-spacing: 0; margin-left: 3px; }
.band small:first-child { margin: 0 3px 0 0; }
.band span { display: flex; align-items: center; font-size: 19px; line-height: 1.3; white-space: nowrap; }
.band i { width: 11px; height: 11px; border-radius: 6px; margin: 0 7px 0 1px; box-shadow: 0 0 0 1.5px #fff; }
.band .doet { font-size: 18px; color: var(--h-muted); }
`;

class SmartDevicesEmsHubEditor extends HTMLElement {
  setConfig(config) { this._config = { ...config }; this._render(); }
  set hass(hass) { this._hass = hass; this._render(); }
  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => ({
        weergave: "Weergave", thema: "Kleuren", beweging: "Bewegende stroom (huis)",
        apparaat: "Installatie (leeg = de eerste)",
        net_max_w: "Volle ring net (standaard 6000 W)", zon_max_w: "Volle ring zon (standaard 5000 W)",
      }[s.name] ?? s.name);
      this._form.addEventListener("value-changed", (ev) => {
        const cfg = { ...ev.detail.value };
        for (const k of Object.keys(cfg)) if (cfg[k] === "" || cfg[k] === undefined) delete cfg[k];
        if (cfg.beweging === true) delete cfg.beweging;
        if (cfg.thema === "donker") delete cfg.thema;
        this._config = cfg;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: cfg }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = [
      { name: "weergave", selector: { select: { mode: "dropdown", options: [
        { value: "ringen", label: "Ringen (zoals HomeWizard)" }, { value: "huis", label: "Huis met het weer" }] } } },
      { name: "thema", selector: { select: { mode: "dropdown", options: [
        { value: "ha", label: "Zoals Home Assistant" }, { value: "licht", label: "Licht" }, { value: "donker", label: "Donker" }] } } },
      { name: "beweging", selector: { boolean: {} } },
      { name: "net_max_w", selector: { number: { min: 1000, max: 30000, step: 500, unit_of_measurement: "W", mode: "box" } } },
      { name: "zon_max_w", selector: { number: { min: 500, max: 30000, step: 100, unit_of_measurement: "W", mode: "box" } } },
      { name: "apparaat", selector: { device: { integration: DOMEIN } } },
    ];
    this._form.data = { weergave: "ringen", thema: "donker", beweging: true, ...this._config };
  }
}

if (!customElements.get("smart-devices-ems-hub")) {
  customElements.define("smart-devices-ems-hub", SmartDevicesEmsHub);
  customElements.define("smart-devices-ems-hub-editor", SmartDevicesEmsHubEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "smart-devices-ems-hub",
    name: "Smart Devices EMS: Google Hub-scherm",
    description: "Een volledig scherm van 1024 x 600 voor een Nest Hub (via Home Assistant Cast): ringen zoals HomeWizard, of het huis.",
    preview: false,
  });
}
