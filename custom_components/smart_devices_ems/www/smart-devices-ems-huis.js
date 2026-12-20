// "Nu in huis" als Home Assistant-kaart (type: custom:smart-devices-ems-huis).
//
// Het 3D-huis en de rekenregels komen uit de EMS-portal en zitten gebundeld in
// smart-devices-ems-huis3d.js (gemaakt bestand, zie const.py). De teksten, labels en regels
// hieronder zijn een BEWUSTE KOPIE van portal/frontend/src/components/klant/HuisStroom.vue:
// wijzigt het daar, loop deze dan mee na.
// Verschillen met opzet: geen 0,7 s glijden van de getallen (HA ververst per 30 s), kleuren van
// achtergrond en tekst uit het HA-thema, en geen plaatje als 3D niet lukt: dan alleen de regels.
// Gegevens uit de sensoren van deze integratie (gevonden op translation_key, dus
// taalonafhankelijk). Het bestand is bewust puur ASCII (\uXXXX voor tekens als het graadteken):
// HA levert het zonder charset en dan kan een browser het als Latin-1 lezen.

const DOMEIN = "smart_devices_ems";
const MAAN = "#E9E4C9";
// Boiler op "uit" die toch stroom trekt: oranje (zelfde als de portal en de schermen).
const WAARSCHUW = "#F97316";
const AUTO_PIL = {
  kabel_los: "kabel los", aangesloten: "aangesloten", laadt: "laadt",
  vol: "vol", wacht_op_zon: "wacht op zon", wacht: "wacht",
};

// Pas laden als er een kaart op het scherm staat (ruim 500 kB), met dezelfde ?v= als dit
// bestand, zodat een update ze samen ververst.
let huis3d, pogingen = 0;
function laadHuis3d() {
  const url = new URL("./smart-devices-ems-huis3d.js", import.meta.url);
  url.search = new URL(import.meta.url).search;
  if (pogingen) url.searchParams.set("poging", pogingen);   // een browser kan een mislukte import onthouden
  huis3d ??= import(url.href).catch((e) => { huis3d = undefined; pogingen++; throw e; });
  return huis3d;
}

function fmtW(w) {
  const a = Math.abs(w ?? 0);
  if (a >= 1000) return (a / 1000).toLocaleString("nl-NL", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + " kW";
  return Math.round(a) + " W";
}
const pct = (v) => Math.round(Math.max(0, Math.min(100, v))) + "%";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// -- Uit de sensoren van Home Assistant ---------------------------------------
function vindEntiteiten(hass, deviceId) {
  const per = {};
  let apparaat = deviceId;
  for (const e of Object.values(hass.entities || {})) {
    if (e.platform !== DOMEIN || !e.translation_key) continue;
    if (!apparaat) apparaat = e.device_id;          // geen keuze: het eerste EMS-apparaat
    if (e.device_id !== apparaat) continue;
    per[e.translation_key] = e.entity_id;
  }
  return per;
}

function leesStand(hass, ent, config) {
  const st = (k) => (ent[k] ? hass.states[ent[k]] : undefined);
  const getal = (k) => {
    const s = st(k);
    const v = s ? parseFloat(s.state) : NaN;
    return Number.isFinite(v) ? v : null;
  };
  const tekst = (k) => st(k)?.state;
  const heeftAuto = !!ent.vermogen_auto;
  const slim = !!ent.auto_status;
  // Boiler op "uit" niet in het huisje, tenzij hij toch stroom trekt (16 okt 2026, zoals de portal).
  const heeftBoiler = !!ent.vermogen_boiler && tekst("boiler_in_huis") !== "off";
  const boilerUitMaarAan = tekst("boiler_uit_maar_aan") === "on";
  const auto = getal("vermogen_auto") ?? 0;
  const boiler = getal("vermogen_boiler") ?? 0;
  const autoSoc = getal("auto_stand");
  const onbekend = ["vermogen_huis", "vermogen_net", "vermogen_accu"]
    .some((k) => !st(k) || ["unavailable", "unknown"].includes(st(k).state));
  return {
    onbekend,
    // Zonder meting een streepje in plaats van 0 W (alleen te zien als er ook geen laatste stand is).
    mist: onbekend ? ["zon", "huis", "accu", "net", "auto", "boiler"].filter((k) => getal("vermogen_" + k) == null) : [],
    pv: getal("vermogen_zon") ?? 0,
    huis: getal("vermogen_huis") ?? 0,
    auto, boiler,
    bat: getal("vermogen_accu") ?? 0,
    grid: getal("vermogen_net") ?? 0,
    soc: getal("accu_stand"),
    temp: getal("boiler_temperatuur"),
    ruimteTemp: getal("ruimte_temperatuur"),
    stijl: { modern: "modern", traditioneel: "traditioneel" }[tekst("huis_stijl")],
    heeftZon: config.zon !== false,
    heeftAuto, heeftBoiler,
    // Stand van de auto-accu, in de auto (alleen slimme paal).
    autoSoc: slim ? autoSoc : null,
    autoPil: (slim && AUTO_PIL[tekst("auto_status")]) || (auto > 50 ? "laadt" : "wacht"),
    autoGeschat: heeftAuto && !slim,
    boilerPil: boilerUitMaarAan ? "staat op uit" : boiler > 50 ? "warmt op" : "uit",
    boilerUitMaarAan,
    stil: onbekend || tekst("verouderd") === "on",
    weer: !["unavailable", "unknown", undefined].includes(tekst("weer")) && st("weer").attributes?.temp_c != null
      ? { soort: tekst("weer"), temp_c: st("weer").attributes.temp_c, dag: st("weer").attributes.dag } : null,
    lat: hass.config?.latitude || 0,
    lon: hass.config?.longitude || 0,
  };
}

// -- De kaart -----------------------------------------------------------------
class SmartDevicesEmsHuis extends HTMLElement {
  static getStubConfig() { return {}; }
  static getConfigElement() { return document.createElement("smart-devices-ems-huis-editor"); }

  setConfig(config) {
    if (config.apparaat !== this._config?.apparaat) this._laatste = null;
    this._config = { ...config };
    this._sleutel = null;
    if (this._hass) this.hass = this._hass;
  }

  getCardSize() { return 9; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  set hass(hass) {
    this._hass = hass;
    const ent = vindEntiteiten(hass, this._config?.apparaat);
    let stand = leesStand(hass, ent, this._config || {});
    // Portal onbereikbaar: alle sensoren vallen weg. Dan de laatste stand, geen nullen.
    if (!stand.onbekend) this._laatste = stand;
    else if (this._laatste) stand = { ...this._laatste, stil: true };
    const nu = Date.now();
    const d = {
      stand, leeg: !ent.vermogen_huis, stijl: stand.stijl ?? "modern", stil: stand.stil,
      // beweging: false (bv. de Google Hub, trage processor): een stilstaand beeld per meting.
      rust: this._config?.beweging === false,
      donker: !!this._m?.isDonker(nu, stand.lat, stand.lon),
      beeld: this._m?.huisBeeld(stand, { uur: this._m.uurNL(nu), stil: stand.stil }),
      // Donker thema: de hele kaart is een landschap (zoals de portal, 20 dec 2026).
      landschap: !!hass.themes?.darkMode && !this._config?.hub && !!this._m && !this._mislukt,
      lucht: this._m?.lucht(this._m.zonHoogte(nu, stand.lat, stand.lon), stand.weer?.soort).join(","),
    };
    // Ander thema is een andere opbouw (grond tot de rand): huis opnieuw maken.
    if (this._huis && this._d && d.landschap !== this._d.landschap) this._vrij();
    const sleutel = JSON.stringify(d);
    if (sleutel === this._sleutel) return;          // niets veranderd: niet opnieuw tekenen
    this._sleutel = sleutel;
    this._d = d;
    this._teken();
  }

  // De Nest Hub-kaart haalt deze kaart bij elke meting los en hangt hem meteen weer op
  // (_teken() in smart-devices-ems-hub.js): het 3D-huis pas opruimen als hij echt weg blijft.
  connectedCallback() {
    clearTimeout(this._opruimen);
    if (this._huis) this._huis.zet(this._d);        // een losgehaald doek kan leeg terugkomen
    else if (this._d) this._start();
  }
  disconnectedCallback() {
    this._opruimen = setTimeout(() => { this._vrij(); this._mislukt = false; this._verlies = 0; }, 1000);
  }

  _vrij() {
    const huis = this._huis;
    this._huis = null;
    huis?.vrij();
    this.shadowRoot?.querySelector("canvas")?.remove();
    this._doek = null;
  }

  async _start() {
    if (this._huis || this._bezig || this._mislukt || Date.now() < this._nietVoor || this._d.leeg || !this.isConnected) return;
    this._bezig = true;
    try {
      try {
        this._m = await laadHuis3d();
      } catch (e) {                                 // netwerk: bij een meting na een minuut opnieuw
        this._nietVoor = Date.now() + 60000;
        throw e;
      }
      this._sleutel = null;
      this.hass = this._hass;                       // nu pas zijn de zin en dag of nacht bekend
      this.dispatchEvent(new Event("ems-geladen"));    // het Nest Hub-scherm wil de luchtkleur
      if (!this.isConnected || this._d.leeg) return;
      const doek = this._doek = document.createElement("canvas");
      doek.setAttribute("aria-hidden", "true");
      this.shadowRoot.querySelector(".beeld").prepend(doek);
      this._huis = this._m.maakHuis(doek, this._config?.hub ?? (this._d.landschap ? { kaart: this.shadowRoot.querySelector("ha-card") } : undefined));
      // Een telefoon neemt het 3D-beeld soms terug (geheugen, lang op de achtergrond):
      // opnieuw opbouwen; gebeurt het binnen tien minuten weer, dan alleen de regels.
      doek.addEventListener("webglcontextlost", () => {
        if (this._doek !== doek) return;            // dit was _vrij() zelf
        this._vrij();
        this._mislukt = Date.now() - (this._verlies || 0) < 600000;
        this._verlies = Date.now();
        this._teken();
      }, { once: true });
    } catch (e) {
      console.warn("3D-huis niet beschikbaar:", e?.message);
      this._vrij();
      this._mislukt = !!this._m;
    } finally {
      this._bezig = false;
    }
    this._teken();
  }

  _breedte() {
    const b = this.clientWidth;                     // 0 = net losgehaald: indeling laten staan
    if (b) this.shadowRoot.querySelector(".huis")?.classList.toggle("breed", b >= 560);
  }

  _teken() {
    const d = this._d, s = d.stand, root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
    if (d.leeg) {
      this._vrij();
      root.innerHTML = `<ha-card><div style="padding:16px">Geen Smart Devices EMS gevonden. Voeg eerst de integratie toe.</div></ha-card>`;
      return;
    }
    // Het geraamte blijft staan: het 3D-doek mag niet bij elke meting opnieuw.
    if (!root.querySelector(".huis")) {
      root.innerHTML = `<style>${CSS}${this._config?.hub ? HUB_CSS : ""}</style><ha-card><h1 class="card-header"></h1>
        <div class="huis" role="group"><div class="beeld"><div class="over"></div></div><div class="onder"></div></div></ha-card>`;
    }
    const titel = root.querySelector("h1"), vak = root.querySelector(".beeld"), kaart = root.querySelector("ha-card");
    const landschap = d.landschap && !this._mislukt;
    kaart.classList.toggle("landschap", landschap);
    if (d.lucht) kaart.style.setProperty("--lucht", d.lucht);
    titel.textContent = this._config?.titel ?? "";
    titel.hidden = !this._config?.titel;
    const huis = root.querySelector(".huis");
    huis.classList.toggle("huis-stil", s.stil);
    huis.setAttribute("aria-label", "Stroom in huis: " + ariaTekst(s));
    vak.hidden = !!this._mislukt || (!this._m && !!this._nietVoor);
    if (!this._maat) {
      // Geen container-eenheden voor de indeling: de browser van een Nest Hub kan te oud zijn.
      this._maat = new ResizeObserver(() => this._breedte());
      this._maat.observe(this);
    }
    this._breedte();
    vak.classList.toggle("nacht", d.donker);
    if (this._huis) this._huis.zet(d);               // eerst: plek() rekent met de ingestelde camera
    const hub = this._config?.hub;
    root.querySelector(".over").innerHTML = !this._huis ? "" : hub
      ? labelsHtml(s, this._huis.plek()) : landschap ? weerHtml(d, this._m) + labelsHtml(s, this._huis.plek())
        : hemelHtml(d, this._m) + labelsHtml(s, this._m.PLEK);
    root.querySelector(".onder").innerHTML = hub ? "" : onderHtml(d, this._m);
    if (this._huis) return;
    this._start();
  }
}

// De getallen in het huis, alleen bij een meting.
// De temperatuur boven de accu is die van de batterijruimte, niet van het huis.
function labelsHtml(s, plekken) {
  const labels = [["soc", s.soc != null ? pct(s.soc) : "\u2014", "Accu"]];
  if (s.ruimteTemp != null) {
    labels.push(["ruimte", s.ruimteTemp.toLocaleString("nl-NL", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "\u00b0",
      "Temperatuur van de batterijruimte"]);
  }
  if (s.heeftAuto && s.autoSoc != null) labels.push(["auto", pct(s.autoSoc), "Auto"]);
  if (s.heeftBoiler && s.temp != null) labels.push(["boiler", Math.round(s.temp) + "\u00b0", "Boiler"]);
  return labels.map(([plek, tekst, naam]) => `<span class="label cijfer" title="${naam}" style="left:${plekken[plek].x}%;top:${plekken[plek].y}%">${tekst}</span>`).join("");
}

// Het weer van nu; zonder weer alleen zon of maan.
function weerHtml({ stand: { weer }, donker }, { weerIcoon }) {
  return `<div class="weer">${weerIcoon(weer?.soort, weer ? weer.dag : !donker)}${weer ? `${weer.temp_c}\u00b0` : ""}</div>`;
}

// Zon of maan, op de zonnestand.
function hemelHtml({ stand: s, donker }, { BRON }) {
  const hemel = donker
    ? `<path transform="translate(22 22)" d="M4 -11A11 11 0 1 0 11 4 9 9 0 0 1 4 -11Z" fill="${MAAN}" />`
    : `<g transform="translate(22 22)" opacity="${s.pv > 50 ? 1 : 0.35}"><circle r="9" fill="${BRON.zon}" />
       ${[0, 1, 2, 3, 4, 5, 6, 7].map((a) => `<path d="M0 -13.5V-17.5" transform="rotate(${a * 45})" stroke="${BRON.zon}" stroke-width="2.4" stroke-linecap="round" />`).join("")}</g>`;
  return s.heeftZon || donker ? `<svg viewBox="0 0 44 44" class="hemel" aria-hidden="true">${hemel}</svg>` : "";
}

function zin({ stand: s, beeld }) {
  if (s.stil) return s.mist.length ? "Geen verbinding" : "Geen verbinding, laatste stand";
  const b = beeld.bronnen;
  if (!b.length) return "Nu bijna geen stroom";
  if (b.length === 1) return "Nu alles van " + { zon: "de zon", accu: "de accu", net: "het net" }[b[0].bron];
  return "Nu " + b.map((x) => `${x.pct}% ${x.bron}`).join(", ");
}

const accuStatus = (w) => (w > 50 ? "laadt" : w < -50 ? "levert" : "wacht");
const netStatus = (w) => (w > 50 ? "uit het net" : w < -50 ? "terug" : "geen");

// Balk met bronnen, de zin en de regels.
// Zonder m (bundel nog niet of niet geladen) alleen de regels.
function onderHtml(d, m) {
  const s = d.stand, kl = m?.BRON ?? {};
  const rijen = [
    s.heeftZon && { naam: "Zon", status: s.pv > 50 ? "levert" : "geen", w: s.pv, bron: "zon" },
    { naam: "Huis", status: "verbruikt", w: s.huis },
    { naam: "Accu", status: accuStatus(s.bat), w: s.bat, bron: "accu" },
    s.heeftAuto && { naam: "Auto", status: s.autoPil, w: s.auto, geschat: s.autoGeschat && s.auto > 0 },
    { naam: "Net", status: netStatus(s.grid), w: s.grid, bron: "net" },
    s.heeftBoiler && { naam: "Boiler", status: s.boilerPil, w: s.boiler, waarschuwing: s.boilerUitMaarAan },
  ].filter(Boolean).map((r) => (s.mist.includes(r.naam.toLowerCase()) ? { ...r, status: "", w: 0, tekst: "\u2014" } : r));
  return (m ? `<div class="balk" aria-hidden="true">${d.beeld.bronnen.map((b) => `<i style="flex-grow:${b.w};background:${kl[b.bron]}"></i>`).join("")}</div>
    <p>${zin(d)}</p>` : "")
    + `<dl>${rijen.map((r) => `<div class="${r.bron ? "bron" : ""}">
      <dt>${r.bron ? `<span class="stip" style="background:${kl[r.bron] ?? "transparent"}"></span>` : ""}${r.naam}</dt>
      <dd class="status"${r.waarschuwing ? ` style="color:${d.landschap ? "#FFB27A" : WAARSCHUW};font-weight:600"` : ""}>${esc(r.status)}</dd>
      <dd class="cijfer ${Math.abs(r.w) > 50 ? "veel" : ""}">${r.geschat ? "\u2248 " : ""}${r.tekst ?? fmtW(r.w)}</dd></div>`).join("")}</dl>`;
}

function ariaTekst(s) {
  return [
    s.heeftZon && `zon ${fmtW(s.pv)}`, `huis ${fmtW(s.huis)}`, `accu ${accuStatus(s.bat)} ${fmtW(s.bat)}`,
    `net ${s.grid < -50 ? "teruglevering" : netStatus(s.grid)} ${fmtW(s.grid)}`,
    s.heeftAuto && `auto ${fmtW(s.auto)}`, s.heeftBoiler && `boiler ${fmtW(s.boiler)}`,
  ].filter(Boolean).join(", ");
}

const CSS = `
[hidden] { display: none !important; }
ha-card { overflow: hidden; color: var(--primary-text-color, #101614); }
.card-header { margin: 0; padding: 16px; font-size: var(--ha-card-header-font-size, 24px); font-weight: normal; color: var(--ha-card-header-color, var(--primary-text-color)); }
:host { display: block; }
.huis { font-size: 16px; line-height: 1.5; }
/* Vaste verhouding: hoort bij de camera en de plekken in de bundel. */
.beeld { position: relative; aspect-ratio: 1.52; overflow: hidden; background: linear-gradient(#BFDDF2, #EAF3F6 75%); }
.beeld.nacht { background: linear-gradient(#0B1430, #2A3A63 80%); }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.hemel { position: absolute; left: 4%; top: 5%; width: 11%; }
.label {
  position: absolute; transform: translate(-50%, -50%); color: #fff; font-weight: 700; line-height: 1;
  font-size: 14px; text-shadow: 0 0 3px #000, 0 1px 5px #000;
}
.cijfer { font-variant-numeric: tabular-nums; }
.balk { display: flex; height: 6px; background: var(--secondary-background-color, #F6F7F3); }
.balk i { display: block; flex-basis: 0; }
p { margin: 0; padding: 16px 16px 4px; font-weight: 600; }
dl { margin: 0; padding: 0 16px 8px; display: grid; grid-template-columns: minmax(0, 1fr); }
dl > div {
  display: grid; grid-template-columns: 4.75rem minmax(0, 1fr) auto; align-items: baseline; gap: 8px;
  padding: 8px 0; order: 1; white-space: nowrap;
}
dl > .bron { order: 0; }              /* smal: eerst waar de stroom vandaan komt */
dl > .bron ~ .bron, dl > div:not(.bron) { border-top: 1px solid var(--divider-color, #E3E6DE); }
dd { margin: 0; color: var(--secondary-text-color, #5D6661); }
dd.veel { font-weight: 600; color: inherit; }
.status { overflow: hidden; text-overflow: ellipsis; }
.stip { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 8px; vertical-align: 2px; }
.breed .label { font-size: 20px; }
.breed dl { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 40px; }
.breed dl > div { order: 0; padding: 11px 0; }
.breed dl > div:nth-child(-n+2) { border-top: 0; }
.huis-stil { filter: grayscale(1); opacity: .6; }
/* Donker thema: de kaart is een landschap. Het doek steekt uit tot de rand (opKaart in huis3d.js,
   die zet ook --horizon); dieper in de grond donkerder, want daar staan de getallen. */
.landschap {
  --ha-card-header-color: #fff; --secondary-text-color: #D3DEE4; --divider-color: rgba(255,255,255,.16);
  --secondary-background-color: rgba(255,255,255,.18);
  position: relative; border: 0; color: #fff;
  background: linear-gradient(var(--lucht)) 0 0 / 100% var(--horizon, 50%) no-repeat #4A3424;
}
.landschap .beeld { overflow: visible; background: none; }
.landschap canvas { pointer-events: none; }
.landschap .beeld::after {
  content: ""; position: absolute; left: 0; right: 0; top: 91%; height: 1200px; z-index: 1; pointer-events: none;
  background: linear-gradient(rgba(38,24,14,0), rgba(38,24,14,.66) 50px);
}
.landschap .onder { position: relative; z-index: 2; }
.landschap .balk { margin: -6px 16px 0; border-radius: 3px; overflow: hidden; }
.landschap .stip { box-shadow: 0 0 0 1.5px #fff; }
.landschap .huis-stil { opacity: 1; }
.weer { position: absolute; left: 4%; top: 4%; display: flex; align-items: center; gap: 8px; font-size: 24px; font-weight: 600; line-height: 1; }
.weer svg { width: 56px; display: block; }
.breed .weer { font-size: 34px; }
.breed .weer svg { width: 84px; }
`;
// Op het Nest Hub-scherm (hub: {x, y, b, h}, zie smart-devices-ems-hub.js) steekt het doek buiten
// zijn vak uit tot de rand van het scherm, en tekent dat scherm de lucht en de getallen.
const HUB_CSS = `
ha-card { overflow: visible; background: none; border: 0; box-shadow: none; }
.beeld, .beeld.nacht { overflow: visible; background: none; }
canvas { inset: auto; left: calc(var(--hub-x) * -1px); top: calc(var(--hub-y) * -1px); width: calc(var(--hub-b) * 1px); height: calc(var(--hub-h) * 1px); }
.huis-stil { opacity: 1; }
`;

// -- Instelscherm in de dashboard-editor --------------------------------------
class SmartDevicesEmsHuisEditor extends HTMLElement {
  setConfig(config) { this._config = { ...config }; this._render(); }
  set hass(hass) { this._hass = hass; this._render(); }
  _render() {
    if (!this._hass || !this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => ({
        apparaat: "Installatie (leeg = de eerste)", titel: "Titel (optioneel)", zon: "Zonnepanelen tonen",
      }[s.name] ?? s.name);
      this._form.addEventListener("value-changed", (ev) => {
        const cfg = { ...ev.detail.value };
        for (const k of Object.keys(cfg)) if (cfg[k] === "" || cfg[k] === undefined) delete cfg[k];
        if (cfg.zon === true) delete cfg.zon;
        this._config = cfg;
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: cfg }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = [
      { name: "apparaat", selector: { device: { integration: DOMEIN } } },
      { name: "titel", selector: { text: {} } },
      { name: "zon", selector: { boolean: {} } },
    ];
    this._form.data = { zon: true, ...this._config };
  }
}

if (!customElements.get("smart-devices-ems-huis")) {
  customElements.define("smart-devices-ems-huis", SmartDevicesEmsHuis);
  customElements.define("smart-devices-ems-huis-editor", SmartDevicesEmsHuisEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "smart-devices-ems-huis",
    name: "Smart Devices EMS: nu in huis",
    description: "Het 3D-huis met de stroom van zon, accu, net, auto en boiler, zoals in de EMS-portal.",
    preview: true,
  });
}
