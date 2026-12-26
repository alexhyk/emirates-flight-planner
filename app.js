
const $ = s => document.querySelector(s);

const airportUrl = "https://cdn.jsdelivr.net/gh/mwgg/Airports@master/airports.json";
const STORAGE_KEY = "emirates_roster_ics_v2";

let airportDB = {};

const months = {
  jan:0, feb:1, mar:2, apr:3, may:4, jun:5,
  jul:6, aug:7, sep:8, oct:9, nov:10, dec:11
};

function unescapeICS(s) {
  return s.replace(/\\n/gi,"\n")
    .replace(/\\,/g,",")
    .replace(/\\;/g,";")
    .replace(/\\\\/g,"\\");
}

function parseICS(raw) {
  const unfolded = raw.replace(/\r?\n[ \t]/g,"");
  const events = unfolded.split("BEGIN:VEVENT")
    .slice(1)
    .map(block => block.split("END:VEVENT")[0]);

  return events.map(b => {
    const get = k => {
      const re = new RegExp("^"+k+"(?:;[^:]*)?:(.*)$","mi");
      return (b.match(re)||[])[1]||"";
    };

    return {
      summary:unescapeICS(get("SUMMARY")),
      description:unescapeICS(get("DESCRIPTION")),
      location:unescapeICS(get("LOCATION"))
    };
  });
}

function parseLeg(line) {
  const m = line.trim().match(
    /^([A-Z]{3})\s*-\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2})$/
  );

  if (!m) return null;

  return {
    airport:m[1],
    day:+m[2],
    month:months[m[3].toLowerCase()],
    year:+m[4],
    hour:+m[5],
    minute:+m[6]
  };
}

function zonedDate(p,tz) {
  if (!p || p.month===undefined || !tz) return null;

  const target = Date.UTC(
    p.year,p.month,p.day,p.hour,p.minute
  );

  let guess = target;

  for (let i=0;i<3;i++) {
    const parts = new Intl.DateTimeFormat("en-GB",{
      timeZone:tz,
      year:"numeric",
      month:"2-digit",
      day:"2-digit",
      hour:"2-digit",
      minute:"2-digit",
      hourCycle:"h23"
    }).formatToParts(new Date(guess));

    const o = {};
    parts.forEach(x => o[x.type]=+x.value);

    const seen = Date.UTC(
      o.year,o.month-1,o.day,o.hour,o.minute
    );

    guess += target-seen;
  }

  return new Date(guess);
}

function extractFlights(events) {
  const out = [];

  for (const e of events) {
    const lines = e.description.split(/\n/)
      .map(x=>x.trim())
      .filter(Boolean);

    for (let i=0;i<lines.length;i++) {
      const n = lines[i].match(/^(?:EK)?(\d{3,4})$/i);
      if (!n) continue;

      const legs = [];

      for (let j=i+1;j<lines.length && legs.length<2;j++) {
        if (/^(?:EK)?\d{3,4}$/i.test(lines[j])) break;

        const p = parseLeg(lines[j]);
        if (p) legs.push(p);
      }

      if (legs.length===2) {
        const a=legs[0];
        const b=legs[1];

        const tzA=airportDB[a.airport]?.tz;
        const tzB=airportDB[b.airport]?.tz;

        const start=zonedDate(a,tzA);
        const end=zonedDate(b,tzB);

        if (start && end && end>start) {
          out.push({
            number:"EK"+n[1],
            origin:a.airport,
            destination:b.airport,
            start,
            end
          });
        }
      }
    }
  }

  return out.sort((a,b)=>a.start-b.start);
}

function fmt(d,tz,opts) {
  return new Intl.DateTimeFormat("fr-FR",{
    timeZone:tz,
    ...opts
  }).format(d);
}

function airportTime(d,code,opts) {
  const tz=airportDB[code]?.tz||"UTC";
  return fmt(d,tz,opts);
}

function render(flights) {
  const now=new Date();

  const active=flights.find(
    f=>f.start<=now && f.end>now
  );

  const next=active || flights.find(
    f=>f.start>now
  );

  const relevantStart=active
    ? active.start
    : (next?.start||now);

  const ret=flights.find(f=>
    f.destination==="DXB" &&
    f.end>now &&
    f.start>=relevantStart
  );

  const content=$("#content");

  if (!next) {
    content.innerHTML=
      '<div class="empty">Aucun vol futur reconnu. Vérifie les notes du calendrier.</div>';
    return;
  }

  const dateOpts={
    day:"2-digit",
    month:"short",
    year:"numeric"
  };

  const timeOpts={
    hour:"2-digit",
    minute:"2-digit",
    hour12:false
  };

  const diff=Math.max(0,next.start-now);

  const count=diff>86400000
    ? `${Math.floor(diff/86400000)} j ${Math.floor(diff%86400000/3600000)} h`
    : `${Math.floor(diff/3600000)} h ${Math.floor(diff%3600000/60000)} min`;

  const homeMins=next.origin==="DXB"?140:180;
  const briefMins=next.origin==="DXB"?83:120;

  const leave=new Date(next.start-homeMins*60000);
  const brief=new Date(next.start-briefMins*60000);

  const returnHTML=ret
    ? `<section class="card return">
        <div class="label">RETURN TO DUBAI</div>
        <div class="flightno">${ret.number}</div>
        <div class="route">${ret.origin} → DXB</div>
        <div class="divider"></div>
        <div class="grid">
          <div>
            <div class="small">ARRIVÉE À DUBAI</div>
            <b>${airportTime(ret.end,"DXB",dateOpts)}</b>
          </div>
          <div>
            <div class="small">HEURE LOCALE</div>
            <b>${airportTime(ret.end,"DXB",timeOpts)}</b>
          </div>
        </div>
      </section>`
    : `<section class="card return">
        <div class="label">RETURN TO DUBAI</div>
        <div class="meta">Aucun retour DXB correspondant trouvé dans les événements importés.</div>
      </section>`;

  content.innerHTML=`
    <section class="card">
      <div class="label">${active?"CURRENT FLIGHT":"NEXT FLIGHT"}</div>
      <div class="flightno">${next.number}</div>
      <div class="route">${next.origin} → ${next.destination}</div>
      <div class="divider"></div>
      <div class="grid">
        <div>
          <div class="small">DÉPART · ${next.origin}</div>
          <b>${airportTime(next.start,next.origin,dateOpts)}</b>
          <div><b>${airportTime(next.start,next.origin,timeOpts)}</b></div>
        </div>
        <div>
          <div class="small">ARRIVÉE · ${next.destination}</div>
          <b>${airportTime(next.end,next.destination,dateOpts)}</b>
          <div><b>${airportTime(next.end,next.destination,timeOpts)}</b></div>
        </div>
      </div>
      <div class="divider"></div>
      <div class="small">${active?"VOL EN COURS":"DÉPART DANS"}</div>
      <div class="route">${active?"En cours":count}</div>
    </section>
    ${returnHTML}
    <section class="card">
      <div class="label">PREPARATION</div>
      <div class="grid">
        <div>
          <div class="small">LEAVE HOME</div>
          <b>${airportTime(leave,next.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</b>
        </div>
        <div>
          <div class="small">BRIEFING / PICK-UP</div>
          <b>${airportTime(brief,next.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</b>
        </div>
      </div>
    </section>`;
}

function saveRoster(raw,flights) {
  if (!flights.length) {
    throw new Error("Aucun vol reconnu. Sauvegarde annulée.");
  }

  localStorage.setItem(STORAGE_KEY,raw);

  const check=localStorage.getItem(STORAGE_KEY);

  if (check!==raw) {
    throw new Error("La vérification de sauvegarde a échoué.");
  }
}

function loadSavedRoster() {
  const saved=localStorage.getItem(STORAGE_KEY);

  if (!saved) {
    $("#status").textContent=
      "Aucun calendrier sauvegardé. Importe ton fichier .ics.";
    return;
  }

  const flights=extractFlights(parseICS(saved));

  if (!flights.length) {
    $("#status").textContent=
      "Calendrier sauvegardé, mais aucun vol reconnu. Réimporte le fichier .ics.";
    return;
  }

  render(flights);

  $("#status").textContent=
    `${flights.length} secteur(s) reconnu(s). Calendrier restauré automatiquement.`;
}

async function load() {
  $("#status").textContent="Chargement des fuseaux horaires…";

  try {
    const r=await fetch(airportUrl);

    if (!r.ok) throw Error("airport data");

    const data=await r.json();

    for (const [k,v] of Object.entries(data)) {
      if (v.iata && v.tz) {
        airportDB[v.iata.toUpperCase()]={tz:v.tz};
      }
    }

    loadSavedRoster();

  } catch(e) {
    $("#status").textContent=
      "Impossible de charger la base des aéroports. Vérifie la connexion internet.";
  }
}

$("#ics").addEventListener("change",async e=>{
  const file=e.target.files[0];

  if (!file) return;

  try {
    const raw=await file.text();
    const flights=extractFlights(parseICS(raw));

    if (!flights.length) {
      $("#status").textContent=
        "Aucun vol reconnu. Le calendrier précédent est conservé.";
      return;
    }

    saveRoster(raw,flights);
    render(flights);

    $("#status").textContent=
      `${flights.length} secteur(s) reconnu(s). Calendrier sauvegardé sur cet appareil.`;

  } catch(err) {
    $("#status").textContent=
      "Erreur de sauvegarde : "+err.message;
  }
});

$("#clear").addEventListener("click",()=>{
  localStorage.removeItem(STORAGE_KEY);
  $("#ics").value="";

  $("#content").innerHTML=
    '<div class="empty">Calendrier effacé. Importe un fichier .ics pour recommencer.</div>';

  $("#status").textContent=
    "Aucune donnée de roster conservée.";
});

load();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
