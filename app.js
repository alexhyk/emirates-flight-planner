
// =====================================================
// EMIRATES FLIGHT PLANNER
// Private Supabase Sync · Admin / Viewer
// Hotel Preparation · Dubai Time Conversion
// Landing Countdown · Flight Progress Bar
// =====================================================

const $ = s => document.querySelector(s);

const SUPABASE_URL = "https://qafsdhfbffwykihimvre.supabase.co";
const SUPABASE_KEY = "sb_publishable_ypiGPVqDQM6FLytSDjJFVw_rQr2GACO";
const ROSTER_ID = "be975ddc-bdcf-4696-b094-c414ae7b7846";

const airportUrl = "https://cdn.jsdelivr.net/gh/mwgg/Airports@master/airports.json";
const STORAGE_KEY = "emirates_roster_ics_v2";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let airportDB = {};
let currentUser = null;
let currentRole = null;
let airportDataReady = false;
let handlingSession = false;
let rosterChannel = null;
let countdownInterval = null;

const months = {
  jan:0, feb:1, mar:2, apr:3, may:4, jun:5,
  jul:6, aug:7, sep:8, oct:9, nov:10, dec:11
};

// =====================================================
// ICS PARSING
// =====================================================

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

// =====================================================
// TIME AND DISPLAY
// =====================================================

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

function flightRadarLink(number) {
  return "https://www.flightradar24.com/data/flights/" +
    encodeURIComponent(number.toLowerCase());
}

// =====================================================
// LANDING COUNTDOWN + FLIGHT PROGRESS
// =====================================================

function updateLandingCountdown() {
  const display=$("#landingCountdown");
  const bar=$("#flightProgressBar");
  const percent=$("#flightProgressPercent");

  if (!display) return;

  const arrival=Number(display.dataset.arrival);
  const departure=Number(display.dataset.departure);

  if (!Number.isFinite(arrival) ||
      !Number.isFinite(departure) ||
      arrival<=departure) return;

  const now=Date.now();
  const remaining=arrival-now;

  // Calculate scheduled flight progress.
  const rawProgress=
    ((now-departure)/(arrival-departure))*100;

  const progress=Math.max(0,Math.min(100,rawProgress));

  if (bar) {
    bar.style.width=progress+"%";
  }

  if (percent) {
    percent.textContent=Math.round(progress)+"%";
  }

  if (remaining<=0) {
    display.textContent="LANDED";
    if (bar) bar.style.width="100%";
    if (percent) percent.textContent="100%";
    return;
  }

  const totalMinutes=Math.ceil(remaining/60000);
  const hours=Math.floor(totalMinutes/60);
  const minutes=totalMinutes%60;

  display.textContent=`${hours} h ${minutes} min`;
}

function startLandingCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval=null;
  }

  updateLandingCountdown();

  countdownInterval=setInterval(
    updateLandingCountdown,
    60000
  );
}

// =====================================================
// HOTEL PREPARATION
// =====================================================

function hotelPreparationHTML(flight,dateOpts,timeOpts) {

  const wakeUp = new Date(
    flight.start - 180*60000
  );

  const hotelPickup = new Date(
    flight.start - 120*60000
  );

  function timeDisplay(date) {
    return `
      <div>
        <b>${airportTime(date,flight.origin,timeOpts)}</b>
        <div class="small">
          ${airportTime(date,flight.origin,dateOpts)}
        </div>
      </div>
    `;
  }

  function dubaiDisplay(date) {
    return `
      <div>
        <b>${airportTime(date,"DXB",timeOpts)}</b>
        <div class="small">
          ${airportTime(date,"DXB",dateOpts)}
        </div>
      </div>
    `;
  }

  return `
    <section class="card preparation">

      <div class="label">HOTEL PREPARATION</div>

      <div class="grid">

        <div>
          <div class="small">WAKE-UP CALL</div>
          ${timeDisplay(wakeUp)}
          <div class="small" style="color:#48d9ff;margin-top:8px">
            HEURE À DUBAI
          </div>
          ${dubaiDisplay(wakeUp)}
        </div>

        <div>
          <div class="small">PICK-UP HOTEL</div>
          ${timeDisplay(hotelPickup)}
          <div class="small" style="color:#48d9ff;margin-top:8px">
            HEURE À DUBAI
          </div>
          ${dubaiDisplay(hotelPickup)}
        </div>

      </div>
    </section>
  `;
}

// =====================================================
// RENDER FLIGHTS
// =====================================================

function render(flights) {

  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval=null;
  }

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

  const radarURL=flightRadarLink(next.number);

  // ===================================================
  // RETURN TO DUBAI
  // ===================================================

  const returnHTML=ret
    ? `
      <section class="card return">

        <div class="label">RETURN TO DUBAI</div>

        <div class="flightno">${ret.number}</div>

        <div class="route">${ret.origin} → DXB</div>

        <div class="divider"></div>

        <div class="grid">

          <div>
            <div class="small">DÉPART · ${ret.origin}</div>
            <b>${airportTime(ret.start,ret.origin,dateOpts)}</b>
            <div><b>${airportTime(ret.start,ret.origin,timeOpts)}</b></div>

            <div class="small" style="color:#48d9ff;margin-top:8px">
              HEURE À DUBAI
            </div>
            <b>${airportTime(ret.start,"DXB",timeOpts)}</b>
          </div>

          <div>
            <div class="small">ARRIVÉE À DUBAI</div>
            <b>${airportTime(ret.end,"DXB",dateOpts)}</b>
            <div><b>${airportTime(ret.end,"DXB",timeOpts)}</b></div>
          </div>

        </div>

      </section>

      ${ret.origin !== "DXB"
        ? hotelPreparationHTML(ret,dateOpts,timeOpts)
        : ""}
    `
    : `
      <section class="card return">
        <div class="label">RETURN TO DUBAI</div>
        <div class="meta">
          Aucun retour DXB correspondant trouvé dans les événements importés.
        </div>
      </section>
    `;

  // ===================================================
  // MAIN FLIGHT
  // ===================================================

  content.innerHTML=`

    <section class="card">

      <div class="label">
        ${active?"CURRENT FLIGHT":"NEXT FLIGHT"}
      </div>

      <a
        class="flightno"
        href="${radarURL}"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Suivre ${next.number} sur Flightradar24"
        title="Suivre sur Flightradar24"
        style="
          display:inline-block;
          color:inherit;
          text-decoration:none;
          cursor:pointer;
          border-bottom:1px dashed #48d9ff;
          padding-bottom:3px;
        "
      >
        ${next.number}
        <span style="
          font-size:0.48em;
          color:#48d9ff;
          vertical-align:middle;
          margin-left:8px;
        ">↗</span>
      </a>

      <div class="route">
        ${next.origin} → ${next.destination}
      </div>

      <div class="divider"></div>

      <div class="grid">

        <div>
          <div class="small">DÉPART · ${next.origin}</div>
          <b>${airportTime(next.start,next.origin,dateOpts)}</b>
          <div><b>${airportTime(next.start,next.origin,timeOpts)}</b></div>

          <div class="small" style="color:#48d9ff;margin-top:8px">
            HEURE À DUBAI
          </div>
          <b>${airportTime(next.start,"DXB",timeOpts)}</b>
        </div>

        <div>
          <div class="small">ARRIVÉE · ${next.destination}</div>
          <b>${airportTime(next.end,next.destination,dateOpts)}</b>
          <div><b>${airportTime(next.end,next.destination,timeOpts)}</b></div>

          <div class="small" style="color:#48d9ff;margin-top:8px">
            HEURE À DUBAI
          </div>
          <b>${airportTime(next.end,"DXB",timeOpts)}</b>
        </div>

      </div>

      ${active ? `
        <div class="divider"></div>

        <div class="small" style="margin-bottom:10px">
          FLIGHT PROGRESS
        </div>

        <div style="
          width:100%;
          height:9px;
          background:#203b55;
          border-radius:20px;
          overflow:hidden;
        ">
          <div
            id="flightProgressBar"
            data-departure="${next.start.getTime()}"
            data-arrival="${next.end.getTime()}"
            style="
              width:0%;
              height:100%;
              background:linear-gradient(90deg,#36a9dc,#4bd7e8);
              border-radius:20px;
              transition:width 0.8s ease;
            "
          ></div>
        </div>

        <div style="
          display:flex;
          justify-content:space-between;
          align-items:center;
          margin-top:8px;
        ">
          <b id="flightProgressPercent" style="
            color:#4bd7e8;
            font-size:15px;
          ">0%</b>

          <span class="small">SCHEDULED PROGRESS</span>
        </div>

        <div style="margin-top:18px">
          <div class="small">LANDING IN</div>
          <div
            class="route"
            id="landingCountdown"
            data-departure="${next.start.getTime()}"
            data-arrival="${next.end.getTime()}"
          ></div>
        </div>
      ` : `
        <div class="divider"></div>
        <div class="small">DÉPART DANS</div>
        <div class="route">${count}</div>
      `}

    </section>

    <!-- PREPARATION -->

    <section class="card preparation">

      <div class="label">PREPARATION</div>

      <div class="grid">

        <div>
          <div class="small">LEAVE HOME</div>
          <b>${airportTime(leave,next.origin,timeOpts)}</b>
        </div>

        <div>
          <div class="small">BRIEFING / PICK-UP</div>
          <b>${airportTime(brief,next.origin,timeOpts)}</b>
        </div>

      </div>

    </section>

    <!-- HOTEL PREPARATION ONLY OUTSIDE DXB -->

    ${next.origin !== "DXB"
      ? hotelPreparationHTML(next,dateOpts,timeOpts)
      : ""}

    <!-- RETURN FLIGHT -->

    ${returnHTML}

  `;

  if (active) {
    startLandingCountdown();
  }
}

// =====================================================
// LOCAL CACHE
// =====================================================

function saveLocal(raw) {
  localStorage.setItem(STORAGE_KEY,raw);

  if (localStorage.getItem(STORAGE_KEY)!==raw) {
    throw new Error("La vérification de sauvegarde locale a échoué.");
  }
}

function getLocalRoster() {
  return localStorage.getItem(STORAGE_KEY);
}

function displayRawRoster(raw) {
  if (!raw || !airportDataReady) return false;

  const flights=extractFlights(parseICS(raw));

  if (!flights.length) return false;

  render(flights);
  return flights.length;
}

// =====================================================
// AIRPORT DATABASE
// =====================================================

async function loadAirports() {
  $("#status").textContent="Chargement des fuseaux horaires…";

  const r=await fetch(airportUrl);

  if (!r.ok) throw new Error("Impossible de charger les aéroports.");

  const data=await r.json();

  for (const [k,v] of Object.entries(data)) {
    if (v.iata && v.tz) {
      airportDB[v.iata.toUpperCase()]={tz:v.tz};
    }
  }

  airportDataReady=true;
}

// =====================================================
// AUTHENTICATION
// =====================================================

function showLogin(message) {
  $("#loginArea").style.display="block";
  $("#appArea").style.display="none";
  $("#accountRole").textContent="PRIVATE";

  if (message) $("#status").textContent=message;
}

function showApp(role) {
  $("#loginArea").style.display="none";
  $("#appArea").style.display="block";
  $("#accountRole").textContent=
    role==="admin"?"ADMIN":"VIEWER";

  $("#adminActions").style.display=
    role==="admin"?"flex":"none";
}

async function login(email,password) {
  $("#loginButton").disabled=true;
  $("#status").textContent="Connexion sécurisée…";

  try {
    const {error}=await sb.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

  } catch(err) {
    $("#status").textContent=
      "Connexion impossible : "+err.message;
  } finally {
    $("#loginButton").disabled=false;
  }
}

async function logout() {
  $("#status").textContent="Déconnexion…";

  const {error}=await sb.auth.signOut();

  if (error) {
    $("#status").textContent="Erreur : "+error.message;
    return;
  }

  currentUser=null;
  currentRole=null;

  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval=null;
  }

  showLogin("Déconnecté.");
}

// =====================================================
// PRIVATE ROSTER ACCESS
// =====================================================

async function getUserRole(userId) {
  const {data,error}=await sb
    .from("roster_access")
    .select("role")
    .eq("roster_id",ROSTER_ID)
    .eq("user_id",userId)
    .single();

  if (error) throw error;

  return data.role;
}

async function fetchRemoteRoster() {
  const {data,error}=await sb
    .from("rosters")
    .select("payload,updated_at")
    .eq("id",ROSTER_ID)
    .single();

  if (error) throw error;

  return data;
}

async function saveRemoteRoster(raw) {
  const {error}=await sb
    .from("rosters")
    .update({
      payload:{ics:raw},
      updated_at:new Date().toISOString()
    })
    .eq("id",ROSTER_ID);

  if (error) throw error;
}

async function clearRemoteRoster() {
  const {error}=await sb
    .from("rosters")
    .update({
      payload:{ics:""},
      updated_at:new Date().toISOString()
    })
    .eq("id",ROSTER_ID);

  if (error) throw error;
}

// =====================================================
// AUTOMATIC REALTIME SYNCHRONIZATION
// =====================================================

function subscribeToRosterChanges() {
  if (rosterChannel) {
    sb.removeChannel(rosterChannel);
    rosterChannel = null;
  }

  rosterChannel = sb
    .channel("roster-live-sync")
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "rosters",
        filter: `id=eq.${ROSTER_ID}`
      },
      async () => {
        if (!currentUser) return;

        $("#status").textContent =
          "Nouveau calendrier détecté. Mise à jour…";

        await loadSharedRoster();
      }
    )
    .subscribe(status => {
      if (status === "CHANNEL_ERROR") {
        $("#status").textContent =
          "Erreur de connexion à la synchronisation automatique.";
      }
    });
}

// =====================================================
// LOAD SHARED ROSTER
// =====================================================

async function loadSharedRoster() {
  if (!currentUser) return;

  $("#status").textContent="Chargement du calendrier privé…";

  try {
    const remote=await fetchRemoteRoster();
    const raw=remote.payload?.ics||"";

    if (raw) {
      const count=displayRawRoster(raw);

      if (!count) {
        $("#status").textContent=
          "Le calendrier synchronisé ne contient aucun vol reconnu.";
        return;
      }

      saveLocal(raw);

      $("#status").textContent=
        `${count} secteur(s) reconnu(s). Calendrier synchronisé depuis Supabase.`;

      return;
    }

    if (currentRole==="admin") {
      const local=getLocalRoster();

      if (local && displayRawRoster(local)) {
        $("#status").textContent=
          "Calendrier local affiché. Importe à nouveau ton fichier .ics pour le synchroniser avec Camille.";
        return;
      }
    }

    $("#content").innerHTML=
      '<div class="empty">Aucun calendrier partagé pour le moment. L’administrateur doit importer le fichier .ics.</div>';

    $("#status").textContent=
      "En attente du premier calendrier partagé.";

  } catch(err) {
    $("#status").textContent=
      "Erreur de synchronisation : "+err.message;
  }
}

// =====================================================
// SESSION MANAGEMENT
// =====================================================

async function handleSession(session) {
  if (handlingSession) return;
  handlingSession=true;

  try {
    if (!session?.user) {
      if (rosterChannel) {
        sb.removeChannel(rosterChannel);
        rosterChannel = null;
      }

      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval=null;
      }

      currentUser=null;
      currentRole=null;
      showLogin("Connecte-toi pour accéder au calendrier privé.");
      return;
    }

    currentUser=session.user;

    $("#status").textContent="Vérification des autorisations…";

    let role;

    try {
      role=await getUserRole(currentUser.id);
    } catch(err) {
      await sb.auth.signOut();
      currentUser=null;
      currentRole=null;
      showLogin("Ce compte n’a pas accès à ce calendrier.");
      return;
    }

    if (role!=="admin" && role!=="viewer") {
      await sb.auth.signOut();
      currentUser=null;
      currentRole=null;
      showLogin("Rôle non autorisé.");
      return;
    }

    currentRole=role;
    showApp(role);

    subscribeToRosterChanges();

    await loadSharedRoster();

  } finally {
    handlingSession=false;
  }
}

// =====================================================
// IMPORT ROSTER - ADMIN ONLY
// =====================================================

$("#ics").addEventListener("change",async e=>{
  const file=e.target.files[0];

  if (!file) return;

  if (currentRole!=="admin") {
    $("#status").textContent=
      "Seul le compte administrateur peut importer un calendrier.";
    e.target.value="";
    return;
  }

  $("#status").textContent="Lecture du fichier calendrier…";

  try {
    const raw=await file.text();
    const flights=extractFlights(parseICS(raw));

    if (!flights.length) {
      $("#status").textContent=
        "Aucun vol reconnu. Le calendrier précédent est conservé.";
      return;
    }

    saveLocal(raw);
    render(flights);

    $("#status").textContent="Synchronisation avec Supabase…";

    await saveRemoteRoster(raw);

    $("#status").textContent=
      `${flights.length} secteur(s) reconnu(s). Calendrier synchronisé avec succès.`;

  } catch(err) {
    $("#status").textContent=
      "Erreur : "+err.message+
      ". Vérifie la connexion et les autorisations.";
  } finally {
    e.target.value="";
  }
});

// =====================================================
// CLEAR ROSTER - ADMIN ONLY
// =====================================================

$("#clear").addEventListener("click",async()=>{
  if (currentRole!=="admin") return;

  const confirmed=confirm(
    "Effacer le calendrier partagé pour tous les utilisateurs ?"
  );

  if (!confirmed) return;

  $("#status").textContent="Effacement du calendrier partagé…";

  try {
    await clearRemoteRoster();

    localStorage.removeItem(STORAGE_KEY);

    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval=null;
    }

    $("#content").innerHTML=
      '<div class="empty">Calendrier effacé. Importe un nouveau fichier .ics pour recommencer.</div>';

    $("#status").textContent=
      "Calendrier partagé effacé.";

  } catch(err) {
    $("#status").textContent=
      "Impossible d’effacer le calendrier : "+err.message;
  }
});

// =====================================================
// REFRESH AND LOGOUT
// =====================================================

$("#refresh").addEventListener("click",async()=>{
  await loadSharedRoster();
});

$("#logout").addEventListener("click",logout);

$("#loginForm").addEventListener("submit",async e=>{
  e.preventDefault();

  const email=$("#email").value.trim();
  const password=$("#password").value;

  await login(email,password);
});

// =====================================================
// INITIALIZATION
// =====================================================

async function init() {
  showLogin("Initialisation de l’application…");

  try {
    await loadAirports();
  } catch(err) {
    $("#status").textContent=
      "Impossible de charger la base des aéroports. Vérifie ta connexion internet.";
    return;
  }

  const {data,error}=await sb.auth.getSession();

  if (error) {
    showLogin("Impossible de vérifier la session : "+error.message);
    return;
  }

  await handleSession(data.session);

  sb.auth.onAuthStateChange((event,session)=>{
    if (event==="SIGNED_IN" || event==="SIGNED_OUT" ||
        event==="TOKEN_REFRESHED" || event==="INITIAL_SESSION") {
      setTimeout(()=>handleSession(session),0);
    }
  });
}

init();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
