
// =====================================================
// TITOU FINDER
// Private Supabase Sync · Admin / Viewer
// Hotel Preparation · Dubai Time Conversion
// Landing Countdown · Flight Progress Bar
// Interactive 3D Globe · Dynamic Day / Night
// Current Flight Only · Static Route · Emirates B777
// Airport Flags · Live Airport Weather (Open-Meteo)
// =====================================================

const $ = s => document.querySelector(s);

const SUPABASE_URL = "https://fbcuuzacxofipqaopvly.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZiY3V1emFjeG9maXBxYW9wdmx5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NjgyOTMsImV4cCI6MjExNDE0NDI5M30.Vu8DK1E-M0BmKHDVzELVeh5LjJ3tFDPTODNEoZVBsDs";
const ROSTER_ID = "4703f245-1873-4e9d-8642-4f1dd8b3c549";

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
let returnCountdownInterval = null;
let homeEventInterval = null;

// Globe
let globeInstance = null;
let globeFlights = [];
let globeUpdateInterval = null;
let globeFocusKey = null; let globeShowAllFlights = false;
let flightHistory = [];
let cityHotelProfiles = {};
let a2HotelCatalog = [];
let a2HotelSelections = {};
let layoverOverrides = {};
let currentLayoverRows = [];
let currentRotationRows = [];
let currentSectorRows = [];
let currentHistoricalSectorRows = [];
let currentAllowanceRows = [];
let adsbTimer = null;
let adsbCurrent = null;

// Weather
let weatherInterval = null;
let weatherCache = {};

const months = {
  jan:0, feb:1, mar:2, apr:3, may:4, jun:5,
  jul:6, aug:7, sep:8, oct:9, nov:10, dec:11
};

// =====================================================
// COUNTRY FLAGS
// =====================================================

const countryISO = {
  "united arab emirates":"AE",
  "uae":"AE",
  "france":"FR",
  "united kingdom":"GB",
  "uk":"GB",
  "united states":"US",
  "united states of america":"US",
  "usa":"US",
  "canada":"CA",
  "australia":"AU",
  "new zealand":"NZ",
  "india":"IN",
  "pakistan":"PK",
  "bangladesh":"BD",
  "sri lanka":"LK",
  "nepal":"NP",
  "japan":"JP",
  "china":"CN",
  "south korea":"KR",
  "republic of korea":"KR",
  "singapore":"SG",
  "malaysia":"MY",
  "thailand":"TH",
  "vietnam":"VN",
  "indonesia":"ID",
  "philippines":"PH",
  "hong kong":"HK",
  "taiwan":"TW",
  "germany":"DE",
  "spain":"ES",
  "italy":"IT",
  "portugal":"PT",
  "netherlands":"NL",
  "belgium":"BE",
  "switzerland":"CH",
  "austria":"AT",
  "ireland":"IE",
  "greece":"GR",
  "turkey":"TR",
  "türkiye":"TR",
  "russia":"RU",
  "russian federation":"RU",
  "ukraine":"UA",
  "poland":"PL",
  "czech republic":"CZ",
  "czechia":"CZ",
  "sweden":"SE",
  "norway":"NO",
  "denmark":"DK",
  "finland":"FI",
  "iceland":"IS",
  "romania":"RO",
  "hungary":"HU",
  "croatia":"HR",
  "serbia":"RS",
  "bulgaria":"BG",
  "cyprus":"CY",
  "malta":"MT",
  "luxembourg":"LU",
  "south africa":"ZA",
  "egypt":"EG",
  "morocco":"MA",
  "tunisia":"TN",
  "algeria":"DZ",
  "kenya":"KE",
  "ethiopia":"ET",
  "nigeria":"NG",
  "ghana":"GH",
  "tanzania":"TZ",
  "uganda":"UG",
  "senegal":"SN",
  "ivory coast":"CI",
  "cote d'ivoire":"CI",
  "mauritius":"MU",
  "seychelles":"SC",
  "saudi arabia":"SA",
  "qatar":"QA",
  "bahrain":"BH",
  "kuwait":"KW",
  "oman":"OM",
  "jordan":"JO",
  "lebanon":"LB",
  "israel":"IL",
  "iran":"IR",
  "iraq":"IQ",
  "afghanistan":"AF",
  "maldives":"MV",
  "brazil":"BR",
  "argentina":"AR",
  "chile":"CL",
  "mexico":"MX",
  "colombia":"CO",
  "peru":"PE",
  "venezuela":"VE",
  "panama":"PA",
  "costa rica":"CR",
  "cuba":"CU",
  "dominican republic":"DO",
  "jamaica":"JM"
};

function countryISOCode(airport) {
  const iso = String(airport?.isoCountry || "").trim();

  if (/^[A-Za-z]{2}$/.test(iso)) {
    return iso.toLowerCase();
  }

  const country = String(airport?.country || "").trim();

  if (/^[A-Za-z]{2}$/.test(country)) {
    return country.toLowerCase();
  }

  return (countryISO[country.toLowerCase()] || "").toLowerCase();
}

function countryFlag(airport) {
  const iso = countryISOCode(airport);

  if (!iso) return "🌍";

  return String.fromCodePoint(
    ...[...iso.toUpperCase()].map(c => 127397 + c.charCodeAt(0))
  );
}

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

function timezoneOffsetMinutes(date,tz) {
  const parts=new Intl.DateTimeFormat("en-GB",{
    timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
  }).formatToParts(date);
  const p={};parts.forEach(x=>{if(x.type!=="literal")p[x.type]=Number(x.value)});
  return Math.round((Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-date.getTime())/60000);
}

function destinationOffsetText(code,date) {
  const destinationTZ=airportDB[code]?.tz;
  const dubaiTZ=airportDB.DXB?.tz||"Asia/Dubai";
  if(!destinationTZ)return "";
  const diff=timezoneOffsetMinutes(date,destinationTZ)-timezoneOffsetMinutes(date,dubaiTZ);
  if(diff===0)return "Même heure que Dubai";
  const sign=diff>0?"+":"−",abs=Math.abs(diff),hours=Math.floor(abs/60),minutes=abs%60;
  return `${sign}${hours}${minutes?` h ${String(minutes).padStart(2,"0")}`:" h"} vs Dubai`;
}

function reportTime(flight) {
  const leadMinutes=isBase(flight.origin)?85:65;
  return airportTime(new Date(flight.start.getTime()-leadMinutes*60000),flight.origin,{hour:"2-digit",minute:"2-digit",hour12:false});
}

function flightRadarLink(number) {
  return "https://www.flightradar24.com/data/flights/" +
    encodeURIComponent(number.toLowerCase());
}

// =====================================================
// WEATHER — OPEN-METEO
// Free API · No key required · 15-minute cache
// =====================================================

function weatherDescription(code) {
  const descriptions = {
    0:["☀️","Ciel dégagé"],
    1:["🌤️","Peu nuageux"],
    2:["⛅","Partiellement nuageux"],
    3:["☁️","Couvert"],
    45:["🌫️","Brouillard"],
    48:["🌫️","Brouillard givrant"],
    51:["🌦️","Bruine légère"],
    53:["🌦️","Bruine"],
    55:["🌧️","Bruine forte"],
    56:["🌧️","Bruine verglaçante"],
    57:["🌧️","Bruine verglaçante forte"],
    61:["🌧️","Pluie légère"],
    63:["🌧️","Pluie"],
    65:["🌧️","Pluie forte"],
    66:["🌧️","Pluie verglaçante"],
    67:["🌧️","Pluie verglaçante forte"],
    71:["🌨️","Neige légère"],
    73:["🌨️","Neige"],
    75:["❄️","Neige forte"],
    77:["🌨️","Grains de neige"],
    80:["🌦️","Averses légères"],
    81:["🌧️","Averses"],
    82:["⛈️","Averses fortes"],
    85:["🌨️","Averses de neige"],
    86:["❄️","Averses de neige fortes"],
    95:["⛈️","Orage"],
    96:["⛈️","Orage et grêle"],
    99:["⛈️","Orage et forte grêle"]
  };

  return descriptions[code] || ["🌡️","Conditions actuelles"];
}

async function getAirportWeather(code) {
  const airport = airportDB[code];

  if (!airport ||
      !Number.isFinite(airport.lat) ||
      !Number.isFinite(airport.lng)) {
    return null;
  }

  const cached = weatherCache[code];

  if (cached && Date.now()-cached.time < 15*60*1000) {
    return cached.data;
  }

  const url =
    "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${airport.lat}` +
    `&longitude=${airport.lng}` +
    "&current=temperature_2m,weather_code,wind_speed_10m" +
    "&timezone=auto";

  try {
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error("Weather API error");
    }

    const result = await response.json();
    const current = result.current;

    if (!current) return null;

    const data = {
      temperature:Math.round(current.temperature_2m),
      code:current.weather_code,
      wind:Math.round(current.wind_speed_10m)
    };

    weatherCache[code] = {
      time:Date.now(),
      data
    };

    return data;

  } catch(err) {
    console.warn("Météo indisponible pour",code,err);
    return null;
  }
}

async function updateFlightWeather() {
  const elements = [
    ...document.querySelectorAll("[data-weather-airport]")
  ];

  const codes = [
    ...new Set(elements.map(el=>el.dataset.weatherAirport))
  ];

  if (!codes.length) return;

  const results = await Promise.all(
    codes.map(async code => [
      code,
      await getAirportWeather(code)
    ])
  );

  const weatherByAirport = Object.fromEntries(results);

  elements.forEach(el => {
    const code=el.dataset.weatherAirport;
    const weather=weatherByAirport[code];

    el.style.display="flex";
    el.style.alignItems="center";
    el.style.justifyContent="flex-end";
    el.style.gap="8px";
    el.style.minWidth="145px";
    el.style.cursor="pointer";
    el.setAttribute("role","link");
    el.setAttribute("tabindex","0");
    const airport = airportDB[code];
    const openWeatherForAirport = () => {
      if (!airport || !Number.isFinite(Number(airport.lat)) || !Number.isFinite(Number(airport.lng))) return;
      // iOS Weather URL scheme: pass destination coordinates rather than the device location.
      window.location.href = `weather://?lat=${Number(airport.lat)}&lon=${Number(airport.lng)}`;
    };
    el.onclick = openWeatherForAirport;
    el.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openWeatherForAirport(); } };
    el.setAttribute("aria-label", `Ouvrir la météo de ${cityName(code)}`);

    if (!weather) {
      el.innerHTML=`
        <span style="font-size:25px">🌡️</span>
        <span style="font-size:13px">Météo indisponible</span>
      `;
      return;
    }

    const [icon,description]=weatherDescription(weather.code);

    el.innerHTML=`
      <span style="
        font-size:29px;
        line-height:1;
      ">${icon}</span>

      <span style="
        font-size:25px;
        font-weight:800;
        color:#ffffff;
      ">${weather.temperature}°</span>

      <span style="
        font-size:12px;
        line-height:1.3;
        color:#a9c3d8;
      ">
        ${description}<br>
        Vent ${weather.wind} km/h
      </span>
    `;
  });
}

function startWeatherUpdates() {
  if (weatherInterval) {
    clearInterval(weatherInterval);
    weatherInterval=null;
  }

  updateFlightWeather();

  weatherInterval=setInterval(
    updateFlightWeather,
    15*60*1000
  );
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

  const rawProgress=
    ((now-departure)/(arrival-departure))*100;

  const progress=Math.max(0,Math.min(100,rawProgress));

  if (bar) bar.style.width=progress+"%";
  if (percent) percent.textContent=Math.round(progress)+"%";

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
// 3D GLOBE INITIALIZATION
// =====================================================

function initializeGlobe() {
  const container=$("#globeViz");

  if (!container) return false;
  if (globeInstance) return true;

  if (typeof Globe!=="function") {
    console.warn("Globe.gl n'est pas disponible.");
    return false;
  }

  const width=container.clientWidth || 340;
  const height=container.clientHeight || 340;

  try {
    globeInstance=Globe()(container)
      .width(width)
      .height(height)
      .backgroundColor("rgba(0,0,0,0)")

      .globeImageUrl(
        "https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg"
      )

      .bumpImageUrl(
        "https://unpkg.com/three-globe/example/img/earth-topology.png"
      )

      .showAtmosphere(true)
      .atmosphereColor("#4bd7e8")
      .atmosphereAltitude(0.16)

      .polygonsData([])
      .polygonGeoJsonGeometry(d=>d.geometry)
      .polygonCapColor(()=>"rgba(2,8,20,0.76)")
      .polygonSideColor(()=>"rgba(2,8,20,0.76)")
      .polygonStrokeColor(()=>"rgba(20,35,65,0.35)")
      .polygonAltitude(0.003)
      .polygonCapCurvatureResolution(5)

      .pointsData([])
      .pointLat("lat")
      .pointLng("lng")
      .pointColor(d=>d.code==="DXB"?"#d8b66b":"#4bd7e8")
      .pointAltitude(0.012)
      .pointRadius(0.28)

      .labelsData([])

      .arcsData([])
      .arcStartLat("startLat")
      .arcStartLng("startLng")
      .arcEndLat("endLat")
      .arcEndLng("endLng")
      .arcColor(()=>"rgba(75,215,232,0.95)")
      .arcAltitude(0.18)
      .arcStroke(0.65)
      .arcDashLength(1)
      .arcDashGap(0)

      .htmlElementsData([])
      .htmlLat("lat")
      .htmlLng("lng")
      .htmlAltitude(d=>d.type==="aircraft" ? d.altitude : 0.025)
      .htmlElement(d=>
        d.type==="airport"
          ? createAirportMarker(d)
          : createAircraftMarker(d)
      );

    globeInstance.pointOfView({
      lat:25.2532,
      lng:55.3657,
      altitude:2.15
    },0);

    const controls=globeInstance.controls();

    controls.autoRotate=false;
    controls.enableZoom=true;
    controls.enableRotate=true;
    controls.enablePan=false;
    controls.enableDamping=true;

    return true;

  } catch(err) {
    console.error("Erreur initialisation globe :",err);
    globeInstance=null;
    return false;
  }
}

// =====================================================
// AIRPORT FLAGS AND LABELS
// =====================================================

function createAirportMarker(d) {
  const el=document.createElement("div");

  el.style.display="flex";
  el.style.flexDirection="column";
  el.style.alignItems="center";
  el.style.justifyContent="center";
  el.style.gap="4px";
  el.style.pointerEvents="none";
  el.style.whiteSpace="nowrap";
  el.style.transform="translateY(-5px)";

  const iso=countryISOCode(d);

  const flag=document.createElement("img");

  flag.alt="";
  flag.style.width="25px";
  flag.style.height="17px";
  flag.style.objectFit="cover";
  flag.style.borderRadius="3px";
  flag.style.boxShadow="0 1px 5px rgba(0,0,0,.8)";

  if (iso) {
    flag.src=`https://flagcdn.com/w40/${iso}.png`;

    flag.onerror=()=>{
      flag.style.display="none";

      const fallback=document.createElement("div");
      fallback.textContent=countryFlag(d);
      fallback.style.fontSize="20px";
      fallback.style.lineHeight="17px";

      if (flag.parentNode) {
        flag.parentNode.replaceChild(fallback,flag);
      }
    };
  } else {
    flag.style.display="none";
  }

  const code=document.createElement("div");

  code.textContent=d.code;
  code.style.fontSize="13px";
  code.style.fontWeight="900";
  code.style.fontFamily="Arial, sans-serif";
  code.style.letterSpacing="2px";
  code.style.color="#ffffff";
  code.style.textShadow="0 1px 4px #000, 0 0 8px rgba(0,0,0,.95)";

  el.appendChild(flag);
  el.appendChild(code);

  el.title=d.code;

  return el;
}

// =====================================================
// EMIRATES B777 MARKER
// =====================================================

function createAircraftMarker(d) {
  const el=document.createElement("div");

  el.style.position="relative";
  el.style.width="58px";
  el.style.height="78px";
  el.style.display="block";
  el.style.pointerEvents="none";
  el.style.whiteSpace="nowrap";
  el.style.overflow="visible";

  const plane=document.createElement("div");

  plane.style.position="absolute";
  plane.style.left="2px";
  plane.style.top="1px";
  plane.style.width="54px";
  plane.style.height="76px";
  plane.style.transform=`rotate(${d.heading}deg)`;
  plane.style.transformOrigin="50% 50%";
  plane.style.filter=
    "drop-shadow(0 2px 5px rgba(0,0,0,.9)) drop-shadow(0 0 5px rgba(75,215,232,.4))";

  plane.innerHTML=`
    <svg viewBox="0 0 160 230"
         width="54"
         height="76"
         xmlns="http://www.w3.org/2000/svg">

      <defs>
        <linearGradient id="alexFuselage" x1="0" x2="1">
          <stop offset="0" stop-color="#aebbc5"/>
          <stop offset="0.25" stop-color="#f5f7f8"/>
          <stop offset="0.5" stop-color="#ffffff"/>
          <stop offset="0.75" stop-color="#eef1f3"/>
          <stop offset="1" stop-color="#9eabb6"/>
        </linearGradient>

        <linearGradient id="alexWing" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stop-color="#ffffff"/>
          <stop offset="0.45" stop-color="#e2e8ec"/>
          <stop offset="1" stop-color="#9baab5"/>
        </linearGradient>

        <linearGradient id="alexEngine" x1="0" x2="1">
          <stop offset="0" stop-color="#172b3b"/>
          <stop offset="0.25" stop-color="#84939d"/>
          <stop offset="0.5" stop-color="#263d50"/>
          <stop offset="0.75" stop-color="#8997a1"/>
          <stop offset="1" stop-color="#172b3b"/>
        </linearGradient>

        <linearGradient id="alexGold" x1="0" x2="1">
          <stop offset="0" stop-color="#9e7435"/>
          <stop offset="0.5" stop-color="#ffe2a0"/>
          <stop offset="1" stop-color="#b58a45"/>
        </linearGradient>
      </defs>

      <path d="
        M69 174
        L20 202
        Q15 207 24 209
        L73 196
        L87 196
        L136 209
        Q145 207 140 202
        L91 174
        Z"
        fill="url(#alexWing)"
        stroke="#8999a6"
        stroke-width="1.7"/>

      <path d="
        M73 177
        L65 207
        Q80 216 95 207
        L87 177
        Z"
        fill="#a91f32"
        stroke="#711323"
        stroke-width="1.5"/>

      <path d="
        M69 65
        L8 104
        Q2 111 12 115
        L67 105
        L72 157
        L49 180
        Q45 187 56 186
        L79 170
        L81 170
        L104 186
        Q115 187 111 180
        L88 157
        L93 105
        L148 115
        Q158 111 152 104
        L91 65
        Z"
        fill="url(#alexWing)"
        stroke="#84939e"
        stroke-width="2"/>

      <path d="M18 108 L66 100 M142 108 L94 100"
        stroke="#9aa9b4" stroke-width="1.4" fill="none"/>

      <path d="
        M24 111 L64 104
        M136 111 L96 104"
        stroke="url(#alexGold)"
        stroke-width="2.5"
        fill="none"/>

      <path d="
        M39 112
        Q34 119 35 135
        L40 153
        Q45 159 51 153
        L56 135
        Q57 119 51 112
        Z"
        fill="url(#alexEngine)"
        stroke="#dce3e8"
        stroke-width="2"/>

      <path d="
        M109 112
        Q103 119 104 135
        L109 153
        Q115 159 120 153
        L125 135
        Q126 119 121 112
        Z"
        fill="url(#alexEngine)"
        stroke="#dce3e8"
        stroke-width="2"/>

      <ellipse cx="45" cy="119" rx="5" ry="3" fill="#101d29"/>
      <ellipse cx="115" cy="119" rx="5" ry="3" fill="#101d29"/>

      <path d="M45 123 L45 147 M115 123 L115 147"
        stroke="#c4cdd3" stroke-width="1.5"/>

      <path d="M40 130 L50 130 M110 130 L120 130"
        stroke="#e6edf1" stroke-width="1"/>

      <path d="
        M80 7
        Q91 17 91 38
        L92 147
        L87 190
        Q84 211 80 222
        Q76 211 73 190
        L68 147
        L69 38
        Q69 17 80 7
        Z"
        fill="url(#alexFuselage)"
        stroke="#8796a1"
        stroke-width="2"/>

      <path d="
        M72 54
        L72 145
        L77 190
        M88 54
        L88 145
        L83 190"
        stroke="url(#alexGold)"
        stroke-width="1.8"
        fill="none"/>

      <path d="
        M73 18
        Q80 12 87 18
        L86 27
        L74 27
        Z"
        fill="#1b3448"
        stroke="#d3dce2"
        stroke-width="0.8"/>

      <path d="M80 14 L80 27"
        stroke="#a9bac6" stroke-width="1"/>

      <path d="
        M72 40 L72 47
        M88 40 L88 47
        M72 72 L72 75
        M88 72 L88 75"
        stroke="#536b7e" stroke-width="1.5"/>

      <path d="M70 188 L90 188"
        stroke="#f1d18c" stroke-width="2.5"/>

      <path d="
        M71 193 L89 193
        M73 199 L87 199"
        stroke="#ffffff" stroke-width="2.5"/>

      <path d="M75 205 L85 205"
        stroke="#16834b" stroke-width="3"/>

      <path d="M8 104 L18 110 L12 115 L7 111 Z"
        fill="#a91f32"/>

      <path d="M152 104 L142 110 L148 115 L153 111 Z"
        fill="#a91f32"/>

      <path d="M74 180 L80 176 L86 180"
        stroke="#e7c47f" stroke-width="2" fill="none"/>

    </svg>
  `;

  const label=document.createElement("div");

  label.textContent="TITOU";
  label.style.position="absolute";
  label.style.top="79px";
  label.style.left="50%";
  label.style.transform="translateX(-50%)";
  label.style.fontSize="13px";
  label.style.fontWeight="900";
  label.style.fontFamily="Arial, sans-serif";
  label.style.letterSpacing="2px";
  label.style.color="#ffffff";
  label.style.textShadow=
    "0 1px 4px #000, 0 0 8px rgba(0,0,0,.95)";
  label.style.pointerEvents="none";

  el.appendChild(plane);
  el.appendChild(label);

  el.title="TITOU · "+d.number+" · "+d.origin+" → "+d.destination;

  return el;
}

// =====================================================
// GREAT CIRCLE POSITION
// =====================================================

function interpolatePosition(startLat,startLng,endLat,endLng,fraction) {
  const f=Math.max(0,Math.min(1,fraction));

  const toRad=Math.PI/180;
  const toDeg=180/Math.PI;

  const lat1=startLat*toRad;
  const lon1=startLng*toRad;
  const lat2=endLat*toRad;
  const lon2=endLng*toRad;

  const a=[
    Math.cos(lat1)*Math.cos(lon1),
    Math.cos(lat1)*Math.sin(lon1),
    Math.sin(lat1)
  ];

  const b=[
    Math.cos(lat2)*Math.cos(lon2),
    Math.cos(lat2)*Math.sin(lon2),
    Math.sin(lat2)
  ];

  const dot=Math.max(-1,Math.min(1,
    a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  ));

  const omega=Math.acos(dot);
  let x,y,z;

  if (omega<0.000001) {
    x=a[0];
    y=a[1];
    z=a[2];
  } else {
    const sinOmega=Math.sin(omega);
    const wa=Math.sin((1-f)*omega)/sinOmega;
    const wb=Math.sin(f*omega)/sinOmega;

    x=wa*a[0]+wb*b[0];
    y=wa*a[1]+wb*b[1];
    z=wa*a[2]+wb*b[2];
  }

  return {
    lat:Math.atan2(z,Math.sqrt(x*x+y*y))*toDeg,
    lng:Math.atan2(y,x)*toDeg
  };
}

// =====================================================
// AIRCRAFT HEADING
// =====================================================

function calculateBearing(startLat,startLng,endLat,endLng) {
  const rad=Math.PI/180;
  const deg=180/Math.PI;

  const lat1=startLat*rad;
  const lat2=endLat*rad;
  const deltaLng=(endLng-startLng)*rad;

  const y=Math.sin(deltaLng)*Math.cos(lat2);

  const x=
    Math.cos(lat1)*Math.sin(lat2)-
    Math.sin(lat1)*Math.cos(lat2)*Math.cos(deltaLng);

  return (Math.atan2(y,x)*deg+360)%360;
}

// =====================================================
// SUN POSITION
// =====================================================

function normalizeLongitude(value) {
  return ((value+180)%360+360)%360-180;
}

function sunPosition(date=new Date()) {
  const rad=Math.PI/180;

  const jd=date.getTime()/86400000+2440587.5;
  const t=(jd-2451545)/36525;

  const meanLongitude=
    (280.46646+t*(36000.76983+t*0.0003032))%360;

  const meanAnomaly=
    (357.52911+t*(35999.05029-0.0001537*t))*rad;

  const equationCenter=
    Math.sin(meanAnomaly)*(1.914602-t*(0.004817+0.000014*t))+
    Math.sin(2*meanAnomaly)*(0.019993-0.000101*t)+
    Math.sin(3*meanAnomaly)*0.000289;

  const trueLongitude=meanLongitude+equationCenter;
  const omega=125.04-1934.136*t;

  const apparentLongitude=
    trueLongitude-0.00569-0.00478*Math.sin(omega*rad);

  const obliquity=
    23.439291-0.0130042*t+
    0.00256*Math.cos(omega*rad);

  const lambda=apparentLongitude*rad;
  const obliquityRad=obliquity*rad;

  const declination=Math.asin(
    Math.sin(obliquityRad)*Math.sin(lambda)
  );

  const rightAscension=Math.atan2(
    Math.cos(obliquityRad)*Math.sin(lambda),
    Math.cos(lambda)
  );

  const gmst=(
    280.46061837+
    360.98564736629*(jd-2451545)+
    0.000387933*t*t-
    t*t*t/38710000
  );

  const gmstDegrees=((gmst%360)+360)%360;
  const rightAscensionDegrees=rightAscension/rad;

  const subsolarLongitude=normalizeLongitude(
    rightAscensionDegrees-gmstDegrees
  );

  return {
    declination:declination/rad,
    longitude:subsolarLongitude
  };
}

// =====================================================
// DAY / NIGHT AT AIRCRAFT POSITION
// =====================================================

function isDaylight(lat,lng,date=new Date()) {
  const sun=sunPosition(date);
  const rad=Math.PI/180;

  const latitude=lat*rad;
  const declination=sun.declination*rad;

  const hourAngle=normalizeLongitude(
    lng-sun.longitude
  )*rad;

  const solarAltitude=Math.asin(
    Math.sin(latitude)*Math.sin(declination)+
    Math.cos(latitude)*Math.cos(declination)*Math.cos(hourAngle)
  );

  return solarAltitude>0;
}

// =====================================================
// NIGHT HEMISPHERE POLYGON
// =====================================================

function destinationPoint(lat,lng,bearing,distance) {
  const rad=Math.PI/180;
  const deg=180/Math.PI;

  const phi1=lat*rad;
  const lambda1=lng*rad;
  const theta=bearing*rad;
  const delta=distance*rad;

  const sinPhi2=
    Math.sin(phi1)*Math.cos(delta)+
    Math.cos(phi1)*Math.sin(delta)*Math.cos(theta);

  const phi2=Math.asin(
    Math.max(-1,Math.min(1,sinPhi2))
  );

  const y=Math.sin(theta)*Math.sin(delta)*Math.cos(phi1);
  const x=Math.cos(delta)-Math.sin(phi1)*Math.sin(phi2);

  const lambda2=lambda1+Math.atan2(y,x);

  return {
    lat:phi2*deg,
    lng:normalizeLongitude(lambda2*deg)
  };
}

function createNightPolygon(date=new Date()) {
  const sun=sunPosition(date);

  const nightLat=-sun.declination;
  const nightLng=normalizeLongitude(sun.longitude+180);

  const ring=[];
  const steps=180;

  for (let i=0;i<=steps;i++) {
    const bearing=i/steps*360;

    const point=destinationPoint(
      nightLat,
      nightLng,
      bearing,
      90
    );

    ring.push([point.lng,point.lat]);
  }

  return [{
    type:"Feature",
    properties:{name:"Night"},
    geometry:{
      type:"Polygon",
      coordinates:[ring]
    }
  }];
}

// =====================================================
// ROUTE ZOOM
// =====================================================

function angularDistance(lat1,lng1,lat2,lng2) {
  const rad=Math.PI/180;

  const a=lat1*rad;
  const b=lat2*rad;
  const delta=(lng2-lng1)*rad;

  const cosine=
    Math.sin(a)*Math.sin(b)+
    Math.cos(a)*Math.cos(b)*Math.cos(delta);

  return Math.acos(Math.max(-1,Math.min(1,cosine)))*180/Math.PI;
}

function focusOnFlight(flight,origin,destination) {
  if (!globeInstance || !flight || !origin || !destination) return;

  const key=flight.number+"-"+flight.start.getTime();

  if (globeFocusKey===key) return;

  globeFocusKey=key;

  const midpoint=interpolatePosition(
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng,
    0.5
  );

  const distance=angularDistance(
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng
  );

  const altitude=Math.max(
    0.48,
    Math.min(1.75,0.48+distance/115)
  );

  globeInstance.pointOfView({
    lat:midpoint.lat,
    lng:midpoint.lng,
    altitude
  },1800);
}

// =====================================================
// UPDATE GLOBE — CURRENT FLIGHT ONLY
// =====================================================

function updateGlobe() {
  if (!globeInstance) return;

  const now=Date.now();
  const currentDate=new Date(now);

  const activeFlight=globeFlights.find(f=>
    f.start.getTime()<=now &&
    f.end.getTime()>now
  );

  const airports=[];
  const arcs=[];
  const planes=[];

  globeInstance.polygonsData(
    createNightPolygon(currentDate)
  );

  // On "Mes vols", draw every sector with coordinates from the airport database.
  if (globeShowAllFlights) {
    const airportByCode = new Map();
    const allArcs = [];
    let skipped = 0;
    for (const flight of globeFlights) {
      const originCode = String(flight.origin || "").toUpperCase();
      const destinationCode = String(flight.destination || "").toUpperCase();
      const origin = airportDB[originCode];
      const destination = airportDB[destinationCode];
      if (!origin || !destination ||
          !Number.isFinite(Number(origin.lat)) || !Number.isFinite(Number(origin.lng)) ||
          !Number.isFinite(Number(destination.lat)) || !Number.isFinite(Number(destination.lng))) {
        skipped++;
        continue;
      }
      for (const [code, data] of [[originCode, origin], [destinationCode, destination]]) {
        if (!airportByCode.has(code)) airportByCode.set(code, {
          type:"airport", code, lat:Number(data.lat), lng:Number(data.lng),
          country:data.country || "", isoCountry:data.isoCountry || ""
        });
      }
      allArcs.push({
        startLat:Number(origin.lat), startLng:Number(origin.lng),
        endLat:Number(destination.lat), endLng:Number(destination.lng)
      });
    }
    const allAirports = [...airportByCode.values()];
    globeInstance
      .pointsData(allAirports)
      .labelsData([])
      .arcsData(allArcs)
      .htmlElementsData(allAirports);
    if (allAirports.length) {
      const avgLat = allAirports.reduce((sum,p)=>sum+p.lat,0)/allAirports.length;
      // Average longitude using unit vectors to avoid date-line wrap issues.
      const x = allAirports.reduce((sum,p)=>sum+Math.cos(p.lng*Math.PI/180),0);
      const y = allAirports.reduce((sum,p)=>sum+Math.sin(p.lng*Math.PI/180),0);
      const avgLng = Math.atan2(y,x)*180/Math.PI;
      globeInstance.pointOfView({lat:avgLat,lng:avgLng,altitude:2.2},900);
      globeFocusKey = "all-roster-flights";
    }
    const subtitle=$("#globeSubtitle");
    if (subtitle) subtitle.textContent = allArcs.length
      ? `${allArcs.length} VOLS · ${allAirports.length} AÉROPORTS`
      : `AUCUN AÉROPORT RECONNU (${globeFlights.length} SECTEURS · ${skipped} NON CARTOGRAPHIÉS)`;
    return;
  }

  if (!activeFlight) {
    globeInstance
      .pointsData([])
      .labelsData([])
      .arcsData([])
      .htmlElementsData([]);

    globeFocusKey=null;

    const subtitle=$("#globeSubtitle");

    if (subtitle) {
      subtitle.textContent="NO CURRENT FLIGHT";
    }

    return;
  }

  if (adsbCurrent && Number.isFinite(adsbCurrent.lat) && Number.isFinite(adsbCurrent.lon)) {
    const livePoint={type:"live-aircraft",lat:Number(adsbCurrent.lat),lng:Number(adsbCurrent.lon),size:0.9,color:"#48d9ff"};
    globeInstance.pointsData([livePoint]).labelsData([]).arcsData([]).htmlElementsData([]);
    globeInstance.pointOfView({lat:livePoint.lat,lng:livePoint.lng,altitude:1.55},700);
    const subtitle=$("#globeSubtitle");
    if(subtitle)subtitle.textContent=`${activeFlight.number} · POSITION ADS-B RÉELLE`;
    return;
  }

  const origin=airportDB[activeFlight.origin];
  const destination=airportDB[activeFlight.destination];

  if (!origin || !destination ||
      !Number.isFinite(origin.lat) ||
      !Number.isFinite(origin.lng) ||
      !Number.isFinite(destination.lat) ||
      !Number.isFinite(destination.lng)) {

    globeInstance
      .pointsData([])
      .labelsData([])
      .arcsData([])
      .htmlElementsData([]);

    const subtitle=$("#globeSubtitle");

    if (subtitle) {
      subtitle.textContent="AIRPORT DATA UNAVAILABLE";
    }

    return;
  }

  airports.push({
    type:"airport",
    code:activeFlight.origin,
    lat:origin.lat,
    lng:origin.lng,
    country:origin.country,
    isoCountry:origin.isoCountry
  });

  airports.push({
    type:"airport",
    code:activeFlight.destination,
    lat:destination.lat,
    lng:destination.lng,
    country:destination.country,
    isoCountry:destination.isoCountry
  });

  arcs.push({
    startLat:origin.lat,
    startLng:origin.lng,
    endLat:destination.lat,
    endLng:destination.lng
  });

  const fraction=Math.max(0,Math.min(1,
    (now-activeFlight.start.getTime())/
    (activeFlight.end.getTime()-activeFlight.start.getTime())
  ));

  const position=interpolatePosition(
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng,
    fraction
  );

  const heading=calculateBearing(
    position.lat,
    position.lng,
    destination.lat,
    destination.lng
  );

  const daylight=isDaylight(
    position.lat,
    position.lng,
    currentDate
  );

  const routeAltitude=0.18*Math.sin(Math.PI*fraction);

  planes.push({
    type:"aircraft",
    number:activeFlight.number,
    origin:activeFlight.origin,
    destination:activeFlight.destination,
    lat:position.lat,
    lng:position.lng,
    altitude:routeAltitude+0.002,
    heading,
    daylight
  });

  globeInstance
    .pointsData(airports)
    .labelsData([])
    .arcsData(arcs)
    .htmlElementsData([...airports,...planes]);

  focusOnFlight(activeFlight,origin,destination);

  const subtitle=$("#globeSubtitle");

  if (subtitle) {
    subtitle.textContent=
      `${activeFlight.number} · ${activeFlight.origin} → ${activeFlight.destination}`;
  }
}

// =====================================================
// RENDER GLOBE
// =====================================================

function renderGlobe(flights) {
  const section=$("#globeSection");

  if (!section) return;

  globeFlights=flights || [];
  section.style.display="block";

  if (!initializeGlobe()) {
    $("#globeViz").innerHTML=
      '<div class="empty">Le globe 3D ne peut pas être chargé. Vérifie ta connexion internet.</div>';
    return;
  }

  updateGlobe();

  if (globeUpdateInterval) {
    clearInterval(globeUpdateInterval);
  }

  globeUpdateInterval=setInterval(updateGlobe,30000);

  requestAnimationFrame(()=>{
    if (!globeInstance) return;

    const container=$("#globeViz");

    if (container && container.clientWidth) {
      globeInstance
        .width(container.clientWidth)
        .height(container.clientHeight);
    }
  });
}

window.addEventListener("resize",()=>{
  if (!globeInstance) return;

  const container=$("#globeViz");

  if (!container) return;

  globeInstance
    .width(container.clientWidth)
    .height(container.clientHeight);
});

// =====================================================
// HOTEL PREPARATION
// =====================================================

function hotelPreparationHTML(flight,dateOpts,timeOpts) {
  const wakeUp = new Date(flight.start - 180*60000);
  const hotelPickup = new Date(flight.start - 120*60000);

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
// FLIGHT WEATHER HTML
// =====================================================

function weatherHTML(code) {
  return `
    <div class="flight-weather"
         data-weather-airport="${code}">
      <span class="weather-loading">Météo…</span>
    </div>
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

  if (weatherInterval) {
    clearInterval(weatherInterval);
    weatherInterval=null;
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

  renderGlobe(flights);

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

  const returnHTML=ret
    ? `
      <section class="card return">
        <div class="label">RETURN TO DUBAI</div>

        <div class="flight-heading">
          <div>
            <div class="flightno">${ret.number}</div>
            <div class="route home-next-route">${airportRouteMarkup([ret.origin,"DXB"])}</div>
          </div>
          <div class="flight-weather-group">
            ${weatherHTML("DXB")}
          </div>
        </div>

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

  content.innerHTML=`
    <section class="card">
      <div class="label">
        ${active?"CURRENT FLIGHT":"NEXT FLIGHT"}
      </div>

      <div class="flight-heading">
        <div>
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
        </div>

        <div class="flight-weather-group">
          ${weatherHTML(next.destination)}
        </div>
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

    ${next.origin !== "DXB"
      ? hotelPreparationHTML(next,dateOpts,timeOpts)
      : ""}

    ${returnHTML}
  `;

  if (active) {
    startLandingCountdown();
  }

  startWeatherUpdates();
}


// =====================================================
// V4.7.7 — HISTORIQUE DE VOL, HÔTELS PARTAGÉS & ADS-B
// =====================================================
function sectorKey(f){return `${normalizeHotelFlightNumber(f.number)}|${f.origin}|${f.destination}|${new Date(f.start).toISOString()}`;}
function sectorRow(f){return {roster_id:ROSTER_ID,sector_key:sectorKey(f),flight_number:f.number,origin:f.origin,destination:f.destination,start_at:new Date(f.start).toISOString(),end_at:new Date(f.end).toISOString()};}
async function syncFlightHistory(flights){
  // V4.9 is the source of truth. The browser must never write legacy flight_history rows.
  return;
}
async function loadFlightHistory(){
  // Historical imports are isolated from roster rotations. Current completed_auto
  // sectors remain a fallback/source of truth; fingerprints deduplicate overlap.
  const seen=new Set();
  const candidates=[
    ...(currentHistoricalSectorRows||[]),
    ...(currentSectorRows||[]).filter(x=>x.status==='completed_auto')
  ];
  flightHistory=candidates.map(x=>({
    sector_key:x.source_fingerprint||x.id,
    flight_number:x.flight_number,
    origin:x.origin,
    destination:x.destination,
    start_at:x.scheduled_departure_utc,
    end_at:x.scheduled_arrival_utc
  })).filter(x=>{
    if(!x.sector_key||seen.has(x.sector_key))return false;
    seen.add(x.sector_key);
    const start=new Date(x.start_at).getTime(),end=new Date(x.end_at).getTime();
    return Number.isFinite(start)&&Number.isFinite(end)&&end>start;
  });
}
function flightMinutesBetween(from,to){
  const start=from.getTime(),end=to.getTime();
  return Math.round(flightHistory.reduce((total,sector)=>{
    const a=new Date(sector.start_at).getTime(),b=new Date(sector.end_at).getTime();
    return total+Math.max(0,Math.min(b,end)-Math.max(a,start));
  },0)/60000);
}
function formatFlightMinutes(minutes){
  const safe=Math.max(0,Math.round(minutes));
  return `${Math.floor(safe/60)} h ${String(safe%60).padStart(2,'0')} min`;
}
function historyStats(){
  const now=new Date();
  const year=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dubai',year:'numeric'}).format(now));
  const yearStart=zonedDate({year,month:0,day:1,hour:0,minute:0},'Asia/Dubai');
  const rollingStart=new Date(now.getTime()-365*24*60*60*1000);
  return {
    year:formatFlightMinutes(flightMinutesBetween(yearStart,now)),
    rolling:formatFlightMinutes(flightMinutesBetween(rollingStart,now))
  };
}
function updateFlightHourDisplays(){
  const stats=historyStats();
  ['yearFlightTotal','profileYearTotal','rotationYearTotal'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=stats.year;});
  ['rollingFlightTotal','profileRollingTotal','rotationRollingTotal'].forEach(id=>{const el=document.getElementById(id);if(el)el.textContent=stats.rolling;});
}
function normalizeHotelFlightNumber(value){
  const raw=String(value||'').trim().toUpperCase();
  if(raw==='*')return '*';
  const digits=raw.replace(/^EK/,'').replace(/^0+(?=\d)/,'');
  return digits ? `EK${digits}` : '';
}
function hotelProfileKey(flightNumber,destination){
  return `${normalizeHotelFlightNumber(flightNumber)}|${String(destination||'').trim().toUpperCase()}`;
}
function a2SelectionKey(flightNumber,destination){
  return `${normalizeHotelFlightNumber(flightNumber)}|${String(destination||'').trim().toUpperCase()}`;
}
function a2EntriesForDestination(destination){
  return a2HotelCatalog.filter(x=>String(x.iata_code||'').toUpperCase()===String(destination||'').toUpperCase());
}
function selectedA2Hotel(flightNumber,destination){
  const selection=a2HotelSelections[a2SelectionKey(flightNumber,destination)];
  if(selection)return a2HotelCatalog.find(x=>x.id===selection.catalog_id)||null;
  const profile=findHotelProfile(flightNumber,destination);
  if(!profile||!profile.hotel_name)return null;
  const norm=v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const target=norm(profile.hotel_name);
  const candidates=a2EntriesForDestination(destination);
  return candidates.find(x=>[x.hotel_name,x.city_label].some(v=>{const n=norm(v);return n&&(n.includes(target)||target.includes(n));}))||null;
}
function findHotelProfile(flightNumber,destination){
  const exact=cityHotelProfiles[hotelProfileKey(flightNumber,destination)];
  if(exact)return exact;
  return cityHotelProfiles[hotelProfileKey('*',destination)]||null;
}
function hotelNameKey(value){
 return [...String(value||'').toLowerCase().normalize('NFD')].filter(ch=>{const code=ch.codePointAt(0);return code<768||code>879;}).join('').replace(/[^a-z0-9]/g,'');
}
function hotelProfilesForCatalog(entry){
 const target=hotelNameKey(entry.hotel_name);
 return Object.values(cityHotelProfiles).filter(profile=>
  String(profile.destination||'').toUpperCase()===String(entry.iata_code||'').toUpperCase() &&
  target && hotelNameKey(profile.hotel_name)===target
 );
}
async function openHotelCatalogDetail(catalogId,onBack){
 const entry=a2HotelCatalog.find(item=>item.id===catalogId);
 if(!entry)return;
 const profiles=hotelProfilesForCatalog(entry);
 const currency=String(entry.currency||'').trim().toUpperCase();
 const localTotal=['breakfast','lunch','dinner'].reduce((sum,key)=>sum+(Number(entry[key])||0),0);
 let fx=currency==='AED'?1:null;
 if(currency&&currency!=='AED'&&entry.effective_from){
  try{
   const {data:fxRows,error:fxError}=await sb.from('exchange_rates').select('rate,rate_date,provider').eq('base_currency',currency).eq('quote_currency','AED').lte('rate_date',entry.effective_from).order('rate_date',{ascending:false}).limit(1);
   if(!fxError&&fxRows?.length)fx=Number(fxRows[0].rate);
  }catch(_){fx=null;}
 }
 const aedTotal=fx!==null&&Number.isFinite(fx)?localTotal*fx:null;
 const totalBlock='<div class="allowance-meal-total" style="margin-top:12px;padding:14px;border-radius:12px;background:#1a354e;color:#f1f5fa;display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center"><strong style="color:#f1f5fa">TOTAL REPAS</strong><span style="color:#f1f5fa;font-weight:750;text-align:right">'+localTotal.toFixed(2)+' '+safeVal(currency||'Devise inconnue')+'</span><span style="color:#c7d9ec">Équivalent en AED</span><b style="color:#e9c879;text-align:right">'+(aedTotal===null?'Taux de change indisponible':aedTotal.toFixed(2)+' AED')+'</b></div>';
 const allowance=['breakfast','lunch','dinner'].map(key=>
  '<div class="allowance-row" style="color:#dce9f6"><strong style="color:#f1f5fa">'+({breakfast:'Petit-déjeuner',lunch:'Déjeuner',dinner:'Dîner'}[key])+'</strong><div class="small" style="color:#c7d9ec">'+safeVal(entry[key]??'—')+' '+safeVal(entry.currency||'')+'</div></div>'
 ).join('');
 const profileDetails=profiles.length?profiles.map(profile=>
  '<div class="allowance-row" style="color:#dce9f6"><strong style="color:#f1f5fa">'+safeVal(profile.flight_number||'Vol non précisé')+'</strong>'+
  '<div class="small" style="color:#c7d9ec">Adresse : '+safeVal(profile.address||'Non renseignée')+'</div>'+
  '<div class="small" style="color:#c7d9ec">Téléphone : '+safeVal(profile.phone||'Non renseigné')+'</div>'+
  '<div class="small" style="color:#c7d9ec">Wake-up : '+safeVal(profile.wake_time||'Non configuré')+'</div>'+
  '<div class="small" style="color:#c7d9ec">Pick-up : '+safeVal(profile.pickup_time||'Non configuré')+'</div>'+
  '<div class="small" style="color:#c7d9ec">Lieu du pick-up : '+safeVal(profile.pickup_place||'Non renseigné')+'</div>'+
  (profile.notes?'<div class="small" style="color:#c7d9ec">Notes : '+safeVal(profile.notes)+'</div>':'')+
  '</div>'
 ).join(''):'<div class="allowance-empty">Aucun profil vol/hôtel associé à cette entrée A2. Les horaires, l’adresse et le pick-up restent à configurer après association.</div>';
 showSheet('<div class="label">FICHE HÔTEL · CATALOGUE A2</div>'+
  '<h2 style="color:var(--gold)">'+safeVal(entry.hotel_name||entry.city_label||'Hôtel')+'</h2>'+
  '<div class="small">'+safeVal(entry.iata_code)+' · '+safeVal(entry.city_label||'')+' · '+safeVal(entry.country||'')+'</div>'+
  '<div class="allowance-group"><h3>Indemnités repas A2</h3>'+allowance+
  '<div class="small">Tarifs applicables à partir du '+safeVal(entry.effective_from||'date non renseignée')+'. Source : Emirates A2 · page '+safeVal(entry.source_page||'non renseignée')+'.</div>'+totalBlock+'</div>'+
  '<div class="allowance-group"><h3>Informations hôtel et vols associés</h3>'+profileDetails+'</div>'+
  '<button type="button" class="secondary" id="hmBackToList">Retour à la liste des hôtels</button>');
 document.getElementById('hmBackToList')?.addEventListener('click',()=>{
  document.getElementById('efpSheet')?.remove();
  if(typeof onBack==='function')onBack();
  else if(currentRole==='admin')openHotelManager();
 });
}
function openHotelManager(){
 if(currentRole!=='admin')return;
 const rows=Object.values(cityHotelProfiles);
 const grouped=new Map();
 rows.forEach(r=>{
  const k=(r.destination||'')+'|'+hotelNameKey(r.hotel_name);
  if(!grouped.has(k))grouped.set(k,{destination:r.destination,hotel:r.hotel_name,profiles:[]});
  grouped.get(k).profiles.push(r);
 });
 const catalogList=(a2HotelCatalog||[]).slice().sort((a,b)=>
  String(a.iata_code||'').localeCompare(String(b.iata_code||''))||
  String(a.hotel_name||a.city_label||'').localeCompare(String(b.hotel_name||b.city_label||''))
 ).map(entry=>{
  const profiles=hotelProfilesForCatalog(entry);
  const flights=[...new Set(profiles.map(p=>p.flight_number).filter(Boolean))];
  return '<button type="button" class="allowance-row" data-hotel-catalog-id="'+safeVal(entry.id)+'" style="width:100%;text-align:left;cursor:pointer">'+
   '<strong>'+safeVal(entry.iata_code)+' · '+safeVal(entry.hotel_name||entry.city_label||'Hôtel non renseigné')+'</strong>'+
   '<div class="small">'+safeVal(entry.city_label||'')+' · '+safeVal(entry.country||'')+'</div>'+
   '<div class="small">Vol(s) : '+safeVal(flights.length?flights.join(', '):'Non associé(s)')+'</div>'+
   '<div class="small">Indemnités A2 : '+safeVal(entry.currency||'')+' · '+safeVal(entry.breakfast??'—')+' / '+safeVal(entry.lunch??'—')+' / '+safeVal(entry.dinner??'—')+'</div>'+
   '<div class="small" style="color:var(--gold)">Toucher pour consulter la fiche complète ›</div></button>';
 }).join('');
 const catalogMatchedKeys=new Set((a2HotelCatalog||[]).flatMap(entry=>
  hotelProfilesForCatalog(entry).map(p=>(p.destination||'')+'|'+hotelNameKey(p.hotel_name))
 ));
 const unmatched=[...grouped.values()].filter(g=>!catalogMatchedKeys.has((g.destination||'')+'|'+hotelNameKey(g.hotel)))
  .sort((a,b)=>String(a.destination).localeCompare(String(b.destination)))
  .map(g=>'<div class="allowance-row"><strong>'+safeVal(g.destination)+' · '+safeVal(g.hotel||'Hôtel par défaut')+'</strong>'+
   '<div class="small">Vol(s) : '+safeVal(g.profiles.map(p=>p.flight_number).join(', '))+'</div>'+
   '<div class="small">Profil existant · non rapproché automatiquement du catalogue A2</div></div>').join('');
 const unmatchedCount=[...grouped.values()].filter(g=>!catalogMatchedKeys.has((g.destination||'')+'|'+hotelNameKey(g.hotel))).length;
 showSheet('<div class="label">ADMIN · RÉFÉRENTIEL HÔTELS</div>'+
  '<h2 style="color:var(--gold)">Ajouter un hôtel</h2>'+
  '<div class="small">Associe un hôtel à une destination et à un ou plusieurs numéros de vol. Les entrées A2 ci-dessous sont consultables ; aucune association de vol n’est créée automatiquement.</div>'+
  '<div class="edit-field"><label>Destination (code IATA)</label><input id="hmDestination" maxlength="3" placeholder="BRU"></div>'+
  '<div class="edit-field"><label>Nom de l’hôtel</label><input id="hmHotel" placeholder="Nom de l’hôtel"></div>'+
  '<div class="edit-field"><label>Numéro(s) de vol</label><input id="hmFlights" placeholder="EK181, EK183"></div>'+
  '<div class="edit-field"><label>Adresse</label><input id="hmAddress" placeholder="Adresse de l’hôtel"></div>'+
  '<div class="edit-field"><label>Téléphone</label><input id="hmPhone" placeholder="Téléphone"></div>'+
  '<div class="edit-field"><label>Notes</label><textarea id="hmNotes" placeholder="Informations complémentaires"></textarea></div>'+
  '<button id="hmSave" type="button">Enregistrer l’hôtel et ses associations</button>'+
  '<div class="allowance-group"><h3>Profils hôtels enregistrés · '+(a2HotelCatalog||[]).length+' entrées A2</h3>'+
  (catalogList||'<div class="allowance-empty">Catalogue A2 indisponible.</div>')+
  (unmatched?'<h3>Autres profils enregistrés · '+unmatchedCount+'</h3>'+unmatched:'')+
  '</div>');
 document.querySelectorAll('[data-hotel-catalog-id]').forEach(button=>
  button.addEventListener('click',()=>openHotelCatalogDetail(button.dataset.hotelCatalogId))
 );
 document.getElementById('hmSave').onclick=async()=>{
  const destination=document.getElementById('hmDestination').value.trim().toUpperCase();
  const hotel=document.getElementById('hmHotel').value.trim();
  const flights=[...new Set(document.getElementById('hmFlights').value.split(',').map(x=>x.trim().toUpperCase()).filter(Boolean))];
  if(!/^[A-Z]{3}$/.test(destination)){alert('Saisis un code IATA de trois lettres.');return;}
  if(!hotel){alert('Le nom de l’hôtel est obligatoire.');return;}
  if(!flights.length||flights.some(x=>!x.startsWith('EK')||!/^[0-9]{1,4}$/.test(x.slice(2)))){alert('Saisis au moins un numéro de vol EK valide, séparés par des virgules.');return;}
  const button=document.getElementById('hmSave');button.disabled=true;button.textContent='Enregistrement…';
  for(const flight of flights){
   const {error}=await sb.rpc('save_flight_hotel_profile',{p_roster_id:ROSTER_ID,p_flight_number:flight,p_destination:destination,p_hotel_name:hotel,p_address:document.getElementById('hmAddress').value,p_phone:document.getElementById('hmPhone').value,p_wake_time:null,p_pickup_time:null,p_pickup_place:'',p_notes:document.getElementById('hmNotes').value,p_change_reason:'manual_hotel_registration'});
   if(error){button.disabled=false;button.textContent='Réessayer';alert('Erreur pour '+flight+' : '+error.message);return;}
  }
  await loadHotelData();
  const saved=cityHotelProfiles[hotelProfileKey(flightNumber,lay.code)];
  const savedWake=String(saved?.wake_time||'').slice(0,5),savedPickup=String(saved?.pickup_time||'').slice(0,5);
  if(savedWake!==wake||savedPickup!==pickup){button.textContent='Vérification impossible';alert('Le profil a été envoyé, mais la relecture Supabase ne confirme pas les horaires. Réessaie et vérifie la connexion.');return;}
  button.textContent='Enregistré ✓';setTimeout(()=>openHotelManager(),250);
 };
}
async function loadHotelData(){
  const [profiles,catalog,selections]=await Promise.all([
    sb.from('flight_hotel_profiles').select('id,roster_id,flight_number,destination,hotel_name,address,phone,wake_time,pickup_time,pickup_place,notes,current_version,updated_at').eq('roster_id',ROSTER_ID),
    sb.from('a2_hotel_catalog').select('id,country,city_label,hotel_name,iata_code,currency,breakfast,lunch,dinner,effective_from,source_page').order('iata_code').order('effective_from',{ascending:false}),
    sb.from('a2_hotel_selections').select('flight_number,destination,catalog_id').eq('roster_id',ROSTER_ID)
  ]);
  if(profiles.error) throw profiles.error;
  if(catalog.error) throw catalog.error;
  if(selections.error) throw selections.error;
  cityHotelProfiles={};
  (profiles.data||[]).forEach(row=>{cityHotelProfiles[hotelProfileKey(row.flight_number,row.destination)]=row;});
  a2HotelCatalog=catalog.data||[];
  a2HotelSelections={};
  (selections.data||[]).forEach(row=>{a2HotelSelections[a2SelectionKey(row.flight_number,row.destination)]=row;});
  layoverOverrides={};
}
function hotelValues(row){
 // Postgres time columns are returned as HH:MM:SS; HTML time selects require HH:MM.
 const hhmm=value=>{const raw=String(value||'').trim();const match=/^([01]\\d|2[0-3]):([0-5]\\d)(?::[0-5]\\d(?:\\.\\d+)?)?$/.exec(raw);return match?match[1]+':'+match[2]:'';};
 return {hotel:row?.hotel_name||'',address:row?.address||'',phone:row?.phone||'',wake:hhmm(row?.wake_time),pickup:hhmm(row?.pickup_time),pickupPlace:row?.pickup_place||'',notes:row?.notes||''};
}
function pickupOneHourAfter(wake){const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(wake||''));if(!m)return '';const total=(Number(m[1])*60+Number(m[2])+60)%1440;return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');}
function timeSelectHTML(id,value,readonly){
 const raw=String(value||'').trim();
 const match=/^([01][0-9]|2[0-3]):([0-5][0-9])(?::[0-5][0-9](?:\\.[0-9]+)?)?$/.exec(raw);
 const current=match?match[1]+':'+match[2]:raw;
 const valid=/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(current);
 const selected=valid?current:'12:00';
 const options=[];
 if(current&&!valid)options.push('<option value="'+safeVal(current)+'" selected>'+safeVal(current)+' · valeur existante</option>');
 for(let hour=0;hour<24;hour++)for(let minute=0;minute<60;minute+=5){const time=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');options.push('<option value="'+time+'"'+(time===selected?' selected':'')+'>'+time+'</option>');}
 return '<select id="'+id+'" '+(readonly?'disabled':'')+'>'+options.join('')+'</select>';
}
function safeVal(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function fetchAdsb(callsign){
  const url=`${SUPABASE_URL}/functions/v1/adsb-proxy?callsign=${encodeURIComponent(callsign)}`;
  const r=await fetch(url,{headers:{apikey:SUPABASE_KEY,Authorization:`Bearer ${SUPABASE_KEY}`}});
  if(!r.ok)throw new Error(`Proxy ADS-B indisponible (${r.status})`);
  return await r.json();
}
function stopAdsb(){if(adsbTimer){clearInterval(adsbTimer);adsbTimer=null;}adsbCurrent=null;}
async function updateAdsb(flight){
  const panel=document.getElementById('adsbLivePanel');if(!panel)return;
  if(!flight){stopAdsb();panel.innerHTML='<div class="small">Aucun vol en cours — données ADS-B en attente.</div>';return;}
  const callsign=flight.number.replace(/[^A-Z0-9]/g,'');
  panel.innerHTML='<div class="small">Recherche du signal ADS-B pour '+safeVal(callsign)+'…</div>';
  try{
    const data=await fetchAdsb(callsign);const ac=(data.ac||[]).filter(a=>(a.flight||'').trim().replace(/\s/g,'').toUpperCase()===callsign.toUpperCase());
    const a=ac.sort((x,y)=>(x.seen_pos??999)-(y.seen_pos??999))[0];
    if(!a||!Number.isFinite(a.lat)||!Number.isFinite(a.lon)){panel.innerHTML='<div class="small">Signal ADS-B non disponible pour ce vol. Couverture radio ou identification insuffisante.</div>';return;}
    adsbCurrent=a;
    panel.innerHTML=`<div class="adsb-live-title">TITOU · LIVE FLIGHT DATA <span>● LIVE</span></div><div class="adsb-live-grid"><div><small>VITESSE SOL</small><strong>${Math.round(a.gs??0)} kt</strong></div><div><small>ALTITUDE</small><strong>${a.alt_baro==='ground'?'SOL':Math.round(a.alt_baro??a.alt_geom??0).toLocaleString('fr-FR')+' ft'}</strong></div><div><small>CAP</small><strong>${Math.round(a.track??0)}°</strong></div><div><small>POSITION</small><strong>${a.lat.toFixed(2)}°, ${a.lon.toFixed(2)}°</strong></div></div><div class="small">Dernière position reçue : ${Math.round(a.seen_pos??a.seen??0)} s · Source : ADSB.lol (ODbL 1.0)</div>`;
    if(globeInstance){globeInstance.pointsData([{lat:a.lat,lng:a.lon,size:0.7,color:'#48d9ff'}]).pointLat('lat').pointLng('lng').pointAltitude(0.02).pointRadius('size').pointColor('color');globeInstance.pointOfView({lat:a.lat,lng:a.lon,altitude:1.6},900);}
  }catch(e){panel.innerHTML='<div class="small">Données LIVE indisponibles. Le planning reste affiché. '+safeVal(e.message)+'</div>';}
}
function startAdsbTracking(flight){stopAdsb();if(!flight)return;updateAdsb(flight);adsbTimer=setInterval(()=>updateAdsb(flight),300000);}

// =====================================================
// V4.4 — ROTATIONS, CLICKABLE FLIGHTS, DESTINATIONS
// =====================================================
const layoverStoreKey = "efp_layover_details_v44";
const prepStoreKey = "efp_preparation_details_v44";
const cityNames = {
 DXB:"Dubai",BRU:"Bruxelles",SIN:"Singapour",KTI:"Phnom Penh",PNH:"Phnom Penh",
 CMN:"Casablanca",CDG:"Paris",DWC:"Dubai World Central",BOM:"Mumbai",MXP:"Milan",
 GVA:"Genève",HYD:"Hyderabad",HKT:"Phuket",LHR:"Londres",JFK:"New York",MNL:"Manille",
 NRT:"Tokyo",FRA:"Francfort",MUC:"Munich",ZRH:"Zurich",AMS:"Amsterdam",MAD:"Madrid",
 FCO:"Rome",CPT:"Le Cap",JNB:"Johannesburg",BKK:"Bangkok",HKG:"Hong Kong",SYD:"Sydney"
};
const cityPhotos = {
 SIN:"https://images.unsplash.com/photo-1525625293386-3f8f99389edd?auto=format&fit=crop&w=1200&q=85",
 BRU:"https://images.unsplash.com/photo-1499856871958-5b9627545d1a?auto=format&fit=crop&w=1200&q=85",
 KTI:"https://images.unsplash.com/photo-1559592413-7cec4d0cae2b?auto=format&fit=crop&w=1200&q=85",
 CMN:"https://images.unsplash.com/photo-1489749798305-4fea3ae63d43?auto=format&fit=crop&w=1200&q=85",
 CDG:"https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1200&q=85",
 BOM:"https://images.unsplash.com/photo-1570168007204-dfb528c6958f?auto=format&fit=crop&w=1200&q=85",
 MXP:"https://images.unsplash.com/photo-1520440229-6469a149ac59?auto=format&fit=crop&w=1200&q=85"
};
function cityName(code){return cityNames[code]||code;}
function hotelCatalogSearchMatches(query){
 const q=String(query||"").trim().toLocaleLowerCase("fr");
 if(!q)return [];
 return (a2HotelCatalog||[]).filter(entry=>
  [entry.iata_code,entry.city_label,entry.country,entry.hotel_name]
   .some(value=>String(value||"").toLocaleLowerCase("fr").includes(q))
 ).sort((a,b)=>
  String(a.iata_code||"").localeCompare(String(b.iata_code||""))||
  String(a.hotel_name||a.city_label||"").localeCompare(String(b.hotel_name||b.city_label||""))
 ).slice(0,40);
}
function renderHotelCatalogSearch(query){
 const host=document.getElementById("citySearchResults");if(!host)return;
 const q=String(query||"").trim();
 if(!q){host.innerHTML='<div class="city-search-hint">Recherche un aéroport par code IATA, ville ou pays parmi les entrées du catalogue hôtelier A2.</div>';return;}
 const matches=hotelCatalogSearchMatches(q);
 host.innerHTML=matches.length?matches.map(entry=>
  '<button type="button" class="city-search-result" data-a2-hotel-id="'+safeVal(entry.id)+'">'+
   '<span class="city-search-result-icon">⌕</span>'+
   '<span class="city-search-result-main"><strong>'+safeVal(entry.iata_code)+' · '+safeVal(entry.city_label||entry.hotel_name||"Destination")+'</strong>'+
   '<small>'+safeVal(entry.country||"Pays non renseigné")+' · '+safeVal(entry.hotel_name||"Hôtel non renseigné")+'</small></span>'+
   '<span class="city-search-result-arrow">›</span></button>'
 ).join(""):'<div class="city-search-hint">Aucun aéroport ou hôtel du catalogue A2 ne correspond à cette recherche.</div>';
 host.querySelectorAll("[data-a2-hotel-id]").forEach(button=>
  button.addEventListener("click",()=>openHotelCatalogDetail(button.dataset.a2HotelId,()=>renderHotelCatalogSearch(q)))
 );
}
function bindHotelCatalogSearch(){
 const input=document.getElementById("citySearchInput");if(!input||input.dataset.bound==="1")return;
 input.dataset.bound="1";
 input.addEventListener("input",()=>renderHotelCatalogSearch(input.value));
 renderHotelCatalogSearch(input.value);
}
function readStore(key){try{return JSON.parse(localStorage.getItem(key)||"{}")}catch(e){return {}}}
function writeStore(key,obj){localStorage.setItem(key,JSON.stringify(obj));}
function durationText(ms){const m=Math.max(0,Math.round(ms/60000));const d=Math.floor(m/1440),h=Math.floor(m%1440/60),r=m%60;return [d?`${d} j`:"",h?`${h} h`:"",r?`${r} min`:""] .filter(Boolean).join(" ")||"0 min";}
function flightDurationMs(f){
  const toMs=value=>value instanceof Date?value.getTime():new Date(value).getTime();
  const start=toMs(f.start),end=toMs(f.end);
  const ms=end-start;
  return Number.isFinite(ms)&&ms>0?ms:0;
}
function totalFlightTimeText(flights){
  const minutes=Math.round(flights.reduce((sum,f)=>sum+flightDurationMs(f),0)/60000);
  const hours=Math.floor(minutes/60),mins=minutes%60;
  return hours?`${hours} h ${String(mins).padStart(2,"0")} min`:`${mins} min`;
}
function returnCountdownText(target){const ms=target-Date.now();if(ms<=0)return "Arrivée prévue imminente";return `Dans ${durationText(ms)}`;}
function updateReturnCountdown(){const el=$("#returnCountdown");if(el){const target=Number(el.dataset.arrival);if(Number.isFinite(target))el.textContent=returnCountdownText(target);}}
function homeEventCountdownText(target){const ms=target-Date.now();return ms<=0?"En cours / maintenant":"Dans "+durationText(ms);}
function updateHomeEventCountdown(){const el=$("#homeEventCountdown");if(el){const target=Number(el.dataset.start);if(Number.isFinite(target))el.textContent=homeEventCountdownText(target);}document.querySelectorAll("[data-countdown-target]").forEach(node=>{const target=Number(node.dataset.countdownTarget);if(Number.isFinite(target))node.textContent=homeEventCountdownText(target);});}
function nightCount(ms){return Math.floor(ms/(20*3600000));}
const BASE_AIRPORTS = new Set(["DXB","DWC"]);
const isBase = code => BASE_AIRPORTS.has(code);
function groupRotations(flights){
  const byId=new Map();
  const unassigned=[];
  for(const f of flights){
    if(f.rotationId){
      if(!byId.has(f.rotationId)) byId.set(f.rotationId,{id:f.rotationId,sequenceNo:f.rotationSequence||999999,status:f.rotationStatus||'planned',flights:[]});
      byId.get(f.rotationId).flights.push(f);
    } else unassigned.push(f);
  }
  const groups=[...byId.values()].sort((a,b)=>a.sequenceNo-b.sequenceNo);
  if(unassigned.length){
    let current=null;
    for(const f of unassigned){if(!current){current={id:null,sequenceNo:999999,flights:[]};groups.push(current);}current.flights.push(f);if(isBase(f.destination))current=null;}
  }
  groups.forEach(g=>g.flights.sort((a,b)=>a.start-b.start));
  return groups;
}
function rotationRoute(g){const codes=[];g.flights.forEach((f,i)=>{if(!i)codes.push(f.origin);codes.push(f.destination)});return codes;}
function layoverBetween(a,b){
  if(!a||!b||a.destination!==b.origin||isBase(a.destination))return null;
  const ms=b.start-a.end;if(ms<=0)return null;
  const row=currentLayoverRows.find(x=>x.from_sector_id===a.id&&x.to_sector_id===b.id);
  return {id:row?.id||null,flightNumber:row?.flight_number||a.number,code:row?.airport_code||a.destination,start:new Date(row?.arrival_at||a.end),end:new Date(row?.departure_at||b.start),ms:row?new Date(row.departure_at).getTime()-new Date(row.arrival_at).getTime():ms};
}
function isDisplayedLayover(lay){return !!lay && lay.ms>0;}
function isHotelLayover(lay){return !!lay && lay.ms>=20*3600000;}
function showSheet(content){
 const previous=document.getElementById("efpSheet");if(previous)previous.remove();
 const overlay=document.createElement("div");overlay.id="efpSheet";overlay.className="detail-overlay";
 overlay.innerHTML=`<div class="detail-sheet" role="dialog" aria-modal="true" aria-label="Détails"><div class="sheet-grip" aria-hidden="true"></div><button class="sheet-close" type="button" aria-label="Fermer">Fermer ✕</button>${content}</div>`;
 const sheet=overlay.querySelector(".detail-sheet");
 let startY=0,lastY=0,startTime=0,dragging=false,activeTouchId=null;
 const reset=()=>{sheet.style.transition="transform .2s ease, opacity .2s ease";sheet.style.transform="translateY(0)";sheet.style.opacity="1";};
 const close=()=>{if(!overlay.isConnected)return;dragging=false;sheet.style.transition="transform .2s cubic-bezier(.2,.8,.2,1), opacity .2s ease";sheet.style.transform="translateY(110%)";sheet.style.opacity="0";setTimeout(()=>overlay.remove(),230);};
 const begin=(y,target)=>{if(sheet.scrollTop>0)return false;if(target?.closest?.("input,textarea,select,button,a,[contenteditable=true]")&&!target.closest(".sheet-grip"))return false;startY=y;lastY=y;startTime=performance.now();dragging=true;sheet.style.transition="none";return true;};
 const move=(y,prevent)=>{if(!dragging)return;const dy=y-startY;if(dy>0){if(prevent)prevent();sheet.style.transform=`translate3d(0,${dy}px,0)`;sheet.style.opacity=String(Math.max(.45,1-dy/480));}lastY=y;};
 const finish=(y)=>{if(!dragging)return;dragging=false;const dy=Math.max(0,y-startY),elapsed=Math.max(1,performance.now()-startTime),velocity=dy/elapsed;if(dy>85||velocity>.55)close();else reset();};
 overlay.addEventListener("click",e=>{if(e.target===overlay||e.target.closest(".sheet-close"))close();});
 // Touch events are used on iOS so a downward drag is not cancelled by native scrolling.
 sheet.addEventListener("touchstart",e=>{if(e.touches.length!==1)return;const t=e.touches[0];activeTouchId=t.identifier;begin(t.clientY,e.target);},{passive:true});
 sheet.addEventListener("touchmove",e=>{if(!dragging)return;const t=[...e.touches].find(x=>x.identifier===activeTouchId);if(!t)return;const dy=t.clientY-startY;if(dy>0&&sheet.scrollTop<=0)move(t.clientY,()=>e.preventDefault());},{passive:false});
 sheet.addEventListener("touchend",e=>{if(!dragging)return;const t=[...e.changedTouches].find(x=>x.identifier===activeTouchId);finish(t?.clientY??lastY);activeTouchId=null;},{passive:true});
 sheet.addEventListener("touchcancel",()=>{if(dragging){dragging=false;reset();}activeTouchId=null;},{passive:true});
 // Keep mouse dragging available for desktop testing.
 sheet.addEventListener("pointerdown",e=>{if(e.pointerType!=="mouse")return;if(begin(e.clientY,e.target)){try{sheet.setPointerCapture(e.pointerId)}catch(_){}}});
 sheet.addEventListener("pointermove",e=>{if(dragging&&e.pointerType==="mouse")move(e.clientY);});
 sheet.addEventListener("pointerup",e=>{if(e.pointerType==="mouse")finish(e.clientY);});
 sheet.addEventListener("pointercancel",()=>{if(dragging){dragging=false;reset();}});
 document.body.appendChild(overlay);
}
function flightDetailBlock(f){const dur=durationText(f.end-f.start);return `<section class="rotation-detail-flight"><div class="rotation-sector-heading"><span class="rotation-sector-number">${f.number}</span><span class="rotation-sector-duration">${dur}</span></div><div class="rotation-sector-route">${f.origin} <span>→</span> ${f.destination}</div><div class="rotation-sector-airports"><div class="rotation-sector-airport"><strong>${f.origin}</strong><b>${cityName(f.origin)}</b><time>${airportTime(f.start,f.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</time><small>${airportTime(f.start,f.origin,{day:"2-digit",month:"short",year:"numeric"})}</small><small>Dubaï : ${airportTime(f.start,"DXB",{hour:"2-digit",minute:"2-digit",hour12:false})}</small></div><div class="rotation-sector-airport"><strong>${f.destination}</strong><b>${cityName(f.destination)}</b><time>${airportTime(f.end,f.destination,{hour:"2-digit",minute:"2-digit",hour12:false})}</time><small>${airportTime(f.end,f.destination,{day:"2-digit",month:"short",year:"numeric"})}</small><small>Dubaï : ${airportTime(f.end,"DXB",{hour:"2-digit",minute:"2-digit",hour12:false})}</small></div></div><div class="rotation-sector-footer"><span>${f.origin} · ${airportTime(f.start,f.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</span><span>${f.destination} · ${airportTime(f.end,f.destination,{hour:"2-digit",minute:"2-digit",hour12:false})}</span><a href="${flightRadarLink(f.number)}" target="_blank" rel="noopener">Flightradar24 ↗</a></div></section>`;}
function openRotation(g){const route=rotationRoute(g),cityCode=route.find(c=>!isBase(c))||g.flights[0].destination,photo=cityPhotos[cityCode]||"",done=g.flights.filter(f=>f.end<=new Date()).length,progress=Math.round(done/g.flights.length*100);let html=`<div class="rotation-detail-header"><img class="sheet-city-photo" src="${photo}" alt="Vue de ${cityName(cityCode)}" onerror="this.style.display='none'"><div class="label">FICHE DE ROTATION</div><h2 class="sheet-city-title">${cityName(cityCode)} · ${cityCode}</h2><div class="rotation-detail-route">${route.join(" <span>→</span> ")}</div><div class="small">${g.flights.length} secteur(s) · aller et retour regroupés</div><div class="rotation-progress"><div class="rotation-progress-summary"><b>${done}/${g.flights.length} secteurs terminés</b><span>${progress}%</span></div><div class="rotation-progress-track"><i style="width:${progress}%"></i></div></div></div><div class="rotation-section-label">SECTEURS</div>`;g.flights.forEach((f,i)=>{const now=Date.now(),state=f.end.getTime()<=now?"completed":f.start.getTime()<=now&&f.end.getTime()>now?"current":"upcoming",label=state==="completed"?"SECTEUR EFFECTUÉ":state==="current"?"SECTEUR EN COURS":"SECTEUR "+(i+1);html+=`<div class="rotation-sector-state ${state}">${label}</div>`+flightDetailBlock(f);const next=g.flights[i+1],lay=layoverBetween(f,next);if(isDisplayedLayover(lay)){if(isHotelLayover(lay)){const p=findHotelProfile(next?.number||lay.flightNumber,lay.code)||{},v=hotelValues(p),timing=[v.wake?`Wake-up ${safeVal(v.wake)}`:"",v.pickup?`Pick-up ${safeVal(v.pickup)}`:""].filter(Boolean).join(" · "),details=[v.hotel?safeVal(v.hotel):"",timing].filter(Boolean).join(" · ");html+=`<button class="layover-link rotation-layover" data-rotation-lay="${i}" type="button"><strong>☾ ESCALE · ${lay.code}</strong><small>${durationText(lay.ms)} sur place · ${nightCount(lay.ms)} nuit(s)</small><span class="rotation-layover-details">${details||"Hôtel et horaires à configurer"}</span><span class="rotation-layover-chevron">›</span></button>`;}else html+=`<div class="turnaround-note"><strong>ESCALE · ${lay.code}</strong><small>${durationText(lay.ms)} sur place · sans fiche hôtel</small></div>`;}});html+=`<section class="annual-flight-panel rotation-hours-panel"><div class="label">HEURES DE VOL</div><div class="annual-flight-stats"><div><span class="hours-stat-icon">▦</span><span>HEURES · ANNÉE</span><strong id="rotationYearTotal">Calcul en cours…</strong><small>Depuis le 1er janvier · Dubai</small></div><div><span class="hours-stat-icon">◴</span><span>HEURES · 365 JOURS</span><strong id="rotationRollingTotal">Calcul en cours…</strong><small>Période glissante exacte</small></div></div></section>`;showSheet(html);loadFlightHistory().then(()=>updateFlightHourDisplays());document.querySelectorAll("[data-rotation-lay]").forEach(el=>el.addEventListener("click",()=>{const i=Number(el.dataset.rotationLay),lay=layoverBetween(g.flights[i],g.flights[i+1]);if(lay)openLayover(lay,g.flights[i+1]);}));}
function flightSheetHTML(f,prev,next){return flightDetailBlock(f);}
function openFlight(f,prev,next){showSheet(flightSheetHTML(f,prev,next));}
function allowanceStatusLabel(s){return ({calculated:'Calculée',pending_rate:'Taux manquant',pending:'En attente',validated:'Validée',rejected:'Refusée'})[s]||s||'Statut inconnu';}
function allowanceTypeLabel(t){return ({flight_hour:'Flight Allowance',flight:'Flight Allowance',breakfast:'Breakfast',lunch:'Lunch',dinner:'Dinner',destination:'Destination Allowance',destination_allowance:'Destination Allowance'})[t]||String(t||'Indemnité').replaceAll('_',' ');}
function allowanceAmountText(r){const a=r.amount_aed==null?null:Number(r.amount_aed),o=r.original_amount==null?null:Number(r.original_amount),c=String(r.original_currency||'').trim();return o!=null&&c?o.toFixed(2)+' '+c+' → '+(a==null?'—':a.toFixed(2)+' AED'):a==null?'Montant en attente':a.toFixed(2)+' AED';}
function allowanceCardHTML(r){return '<article class="allowance-row"><div class="allowance-row-head"><strong>'+escapeFinanceHTML(allowanceTypeLabel(r.allowance_type))+'</strong><span class="allowance-status">'+escapeFinanceHTML(allowanceStatusLabel(r.calculation_status))+'</span></div><div class="allowance-amount">'+escapeFinanceHTML(allowanceAmountText(r))+'</div><div class="small">'+escapeFinanceHTML(r.destination||'')+(r.local_service_date?' · '+escapeFinanceHTML(r.local_service_date):'')+'</div>'+(r.exchange_rate_id?'<div class="small">Conversion enregistrée · référence FX conservée</div>':'')+'</article>';}
function layoverAllowanceRows(l){if(!l||!l.code||!l.start||!l.end)return [];const tz=airportDB[l.code]?.tz||'UTC';const dateOf=v=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(v)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};const start=dateOf(l.start),end=dateOf(l.end);return currentAllowanceRows.filter(r=>String(r.destination||'').toUpperCase()===String(l.code).toUpperCase()&&r.local_service_date&&r.local_service_date>=start&&r.local_service_date<=end);}
function allowanceSectionHTML(rows,empty){if(!rows.length)return '<div class="allowance-empty">'+empty+'</div>';const total=rows.reduce((s,r)=>s+(r.amount_aed==null?0:Number(r.amount_aed)),0),known=rows.filter(r=>r.amount_aed!=null).length;return '<div class="allowance-list">'+rows.map(allowanceCardHTML).join('')+'</div><div class="allowance-total"><span>Total calculé</span><strong>'+(known?total.toFixed(2)+' AED':'—')+'</strong></div>';}
function financeAllowancesHTML(){const meals=currentAllowanceRows.filter(r=>['breakfast','lunch','dinner'].includes(r.allowance_type));return '<section class="card allowance-panel"><div class="label">MEAL ALLOWANCES</div>'+allowanceSectionHTML(meals,'Aucune indemnité repas calculée pour le moment.')+'</section>';}
async function layoverMealRateHTML(lay){
 const tz=airportDB[lay.code]?.tz||'UTC';
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(lay.start)).map(x=>[x.type,x.value]));
 const serviceDate=parts.year+'-'+parts.month+'-'+parts.day;
 const a2Entries=a2EntriesForDestination(lay.code).filter(x=>String(x.effective_from||'')<=serviceDate);
 const selectedA2=selectedA2Hotel(lay.flightNumber,lay.code);
 const chosenA2=selectedA2&&String(selectedA2.effective_from||'')<=serviceDate?selectedA2:null;
 if(a2Entries.length>1&&!chosenA2)return '<div class="allowance-empty">Plusieurs hôtels A2 sont disponibles pour '+escapeFinanceHTML(lay.code)+'. Sélectionne l’établissement dans la section Hôtel pour afficher le bon barème.</div>';
 const a2Rate=chosenA2||a2Entries[0]||null;
 if(a2Rate){
   const currency=String(a2Rate.currency||'').trim().toUpperCase();
   let fx=null;
   if(currency==='AED')fx=1;
   else{
     const {data:fxRows,error:fxError}=await sb.from('exchange_rates').select('rate,rate_date,provider').eq('base_currency',currency).eq('quote_currency','AED').lte('rate_date',serviceDate).order('rate_date',{ascending:false}).limit(1);
     if(fxError)throw fxError;
     if(fxRows&&fxRows.length)fx=Number(fxRows[0].rate);
   }
   const rateRows=[['Breakfast',a2Rate.breakfast],['Lunch',a2Rate.lunch],['Dinner',a2Rate.dinner]];
   const localTotal=rateRows.reduce((sum,[,amount])=>sum+Number(amount||0),0);
   const aedTotal=fx!==null?localTotal*fx:null;
   const {data:layoverExpenses,error:expenseError}=await sb.from('expenses').select('amount_aed,status').eq('roster_id',ROSTER_ID).eq('layover_id',lay.id);
   if(expenseError)throw expenseError;
   const spentAED=(layoverExpenses||[]).filter(e=>e.status!=='cancelled').reduce((sum,e)=>sum+(e.amount_aed==null?0:Number(e.amount_aed)),0);
   const remainingAED=aedTotal!==null?aedTotal-spentAED:null;
   const remainingLocal=remainingAED!==null&&fx>0?remainingAED/fx:null;
   return '<div class="allowance-rate-list">'+rateRows.map(([label,amount])=>'<div class="allowance-rate-row"><strong>'+label+'</strong><span class="allowance-local-amount">'+Number(amount).toLocaleString('en-US')+' '+escapeFinanceHTML(currency)+'</span><b class="allowance-aed-amount">'+(fx!==null?(Number(amount)*fx).toFixed(2)+' AED':'Conversion indisponible')+'</b></div>').join('')+'</div><div class="allowance-meal-total"><strong>TOTAL</strong><span class="allowance-local-amount">'+localTotal.toFixed(2)+' '+escapeFinanceHTML(currency)+'</span><b class="allowance-aed-amount">'+(aedTotal!==null?aedTotal.toFixed(2)+' AED':'—')+'</b></div><div class="layover-expense-balance"><span>Solde après dépenses enregistrées</span><strong>'+(remainingLocal!==null?remainingLocal.toFixed(2)+' '+escapeFinanceHTML(currency):'—')+'</strong><b>'+(remainingAED!==null?remainingAED.toFixed(2)+' AED':'Conversion indisponible')+'</b></div>';
 }
 const meals=[['breakfast','Breakfast'],['lunch','Lunch'],['dinner','Dinner']];
 const profile=findHotelProfile(lay.flightNumber,lay.code);
 if(!profile)return '<div class="allowance-empty">Aucun hôtel associé au vol '+escapeFinanceHTML(lay.flightNumber||'—')+' à '+escapeFinanceHTML(lay.code)+'. Vérifie le profil hôtelier avant le calcul des repas.</div>';
 const results=await Promise.all(meals.map(async ([type,label])=>{
  const {data,error}=await sb.rpc('resolve_destination_meal_rate',{p_roster_id:ROSTER_ID,p_hotel_profile_id:profile.id,p_meal_type:type,p_service_date:serviceDate});
  if(error)throw error;
  const row=Array.isArray(data)?data[0]:data;
  return row?{label,row}:null;
 }));
 const valid=results.filter(Boolean);
 if(!valid.length)return '<div class="allowance-empty">Aucun tarif repas configuré pour cette destination à la date de service.</div>';
 const currencies=[...new Set(valid.map(({row})=>String(row.local_currency||'').trim()).filter(Boolean))];const localTotal=currencies.length===1&&valid.every(({row})=>row.local_amount!=null)?valid.reduce((sum,{row})=>sum+Number(row.local_amount),0):null;const aedTotal=valid.every(({row})=>row.amount_aed!=null)?valid.reduce((sum,{row})=>sum+Number(row.amount_aed),0):null;return '<div class="allowance-intro">Barème repas configuré · '+serviceDate+'</div><div class="allowance-rate-list">'+valid.map(({label,row})=>'<div class="allowance-rate-row"><strong>'+label+'</strong><span>'+Number(row.local_amount).toFixed(2)+' '+escapeFinanceHTML(String(row.local_currency).trim())+'</span><b>'+(row.amount_aed==null?'Taux AED indisponible':Number(row.amount_aed).toFixed(2)+' AED')+'</b></div>').join('')+'</div><div class="allowance-meal-total"><strong>TOTAL</strong><span>'+(localTotal==null?'—':localTotal.toFixed(2)+' '+escapeFinanceHTML(currencies[0]))+'</span><b>'+(aedTotal==null?'—':aedTotal.toFixed(2)+' AED')+'</b></div>';
}
async function openLayover(lay,next){
 // Always refresh the hotel profile from Supabase before rendering the form.
 // This prevents a stale in-memory profile from falling back to 12:00.
 await loadHotelData();
 const flightNumber=lay.flightNumber||next?.number||'';
 const key=hotelProfileKey(flightNumber,lay.code);
 const profile=findHotelProfile(flightNumber,lay.code)||{};
 const v=hotelValues(profile);
 // Pickup is always derived from the saved wake-up time: wake-up + 60 minutes.
 v.wake=v.wake||'12:00';
 v.pickup=pickupOneHourAfter(v.wake);
 const editable=currentRole==='admin';
 const ro=editable?'':'disabled';
 const a2Entries=a2EntriesForDestination(lay.code);
 const chosenA2=selectedA2Hotel(flightNumber,lay.code);
 const a2Selector=a2Entries.length>1?'<div class="edit-field"><label>Hôtel A2 · '+safeVal(lay.code)+'</label><select id="a2HotelChoice" '+(editable?'':'disabled')+'>'+(chosenA2?'':'<option value="" selected disabled>Choisir un hôtel</option>')+a2Entries.map(x=>'<option value="'+safeVal(x.id)+'" '+(chosenA2?.id===x.id?'selected':'')+'>'+safeVal(x.hotel_name||x.city_label)+' · '+safeVal(x.currency)+' · '+safeVal(x.effective_from)+'</option>').join('')+'</select><div class="small">Choix mémorisé pour ce numéro de vol et cette destination.</div></div>':'';
 showSheet(`<div class="label">DÉTAILS DE L’ESCALE</div><h2 style="color:var(--gold)">${cityName(lay.code)} · ${lay.code}</h2><div class="route">${durationText(lay.ms)} sur place · ${nightCount(lay.ms)} nuit(s)</div><div class="small">Secteur de référence : ${safeVal(flightNumber||'—')}</div><div class="card"><div class="label">HÔTEL & TRANSPORT ${editable?'· MODIFIABLE':'· LECTURE SEULE'}</div>${a2Selector}<div class="edit-field"><label>Nom de l’hôtel</label><input id="hotelName" value="${safeVal(v.hotel)}" ${ro} placeholder="Nom de l’hôtel"></div><div class="edit-field"><label>Adresse</label><input id="hotelAddress" value="${safeVal(v.address)}" ${ro} placeholder="Adresse de l’hôtel"></div><div class="edit-field"><label>Téléphone de l’hôtel</label><input id="hotelPhone" value="${safeVal(v.phone)}" ${ro} placeholder="Téléphone"></div><div class="edit-grid"><div class="edit-field"><label>Wake-up call</label>${timeSelectHTML('wakeTime',v.wake,!editable)}</div><div class="edit-field"><label>Heure du pick-up</label>${timeSelectHTML('pickupTime',v.pickup,!editable)}</div></div><div class="edit-field"><label>Lieu du pick-up</label><input id="pickupPlace" value="${safeVal(v.pickupPlace)}" ${ro} placeholder="Lobby, entrée équipage…"></div><div class="edit-field"><label>Notes</label><textarea id="hotelNotes" ${ro}>${safeVal(v.notes)}</textarea></div>${editable?`<button id="saveLayover" type="button" style="margin-top:12px">Enregistrer le profil hôtel</button>`:''}</div><section class="card allowance-panel layover-allowance-panel"><div class="label">ALLOWANCES · CETTE ESCALE</div>${allowanceSectionHTML(layoverAllowanceRows(lay),'Aucune indemnité calculée pour cette escale à ce jour.')}<div class="allowance-group"><h3>Barème des repas</h3><div id="layoverMealRates" class="allowance-empty">Chargement des tarifs et conversion AED…</div></div></section>`);
 const wakeSelect=document.getElementById('wakeTime');
 const pickupSelect=document.getElementById('pickupTime');
 if(wakeSelect&&pickupSelect&&editable){
  pickupSelect.disabled=true;
  wakeSelect.addEventListener('change',()=>{pickupSelect.value=pickupOneHourAfter(wakeSelect.value);});
 }
 const a2Choice=document.getElementById('a2HotelChoice');
 if(a2Choice&&editable){
  a2Choice.onchange=async()=>{
   a2Choice.disabled=true;
   const {error}=await sb.from('a2_hotel_selections').upsert({roster_id:ROSTER_ID,flight_number:normalizeHotelFlightNumber(flightNumber),destination:lay.code,catalog_id:a2Choice.value,selected_by:currentUser.id},{onConflict:'roster_id,flight_number,destination'});
   a2Choice.disabled=false;
   if(error){alert('Impossible d’enregistrer le choix hôtel : '+error.message);return;}
   a2HotelSelections[a2SelectionKey(flightNumber,lay.code)]={flight_number:normalizeHotelFlightNumber(flightNumber),destination:lay.code,catalog_id:a2Choice.value};
   const target=document.getElementById('layoverMealRates');
   if(target)target.outerHTML=await layoverMealRateHTML(lay);
  };
 }
 const mealRateTarget=document.getElementById('layoverMealRates');if(mealRateTarget){try{mealRateTarget.outerHTML=await layoverMealRateHTML(lay);}catch(err){mealRateTarget.textContent='Impossible de charger les tarifs : '+err.message;}}
 if(!editable)return;
 document.getElementById('saveLayover').onclick=async()=>{
  const wake=document.getElementById('wakeTime').value,pickup=pickupOneHourAfter(wake);
  if(!/^([01]\d|2[0-3]):(00|05|10|15|20|25|30|35|40|45|50|55)$/.test(wake)){alert('Sélectionne une heure de wake-up valide, par pas de 5 minutes.');return;}
  const hotelName=document.getElementById('hotelName').value.trim();
  if(!hotelName){alert('Le nom de l’hôtel est obligatoire.');return;}
  const button=document.getElementById('saveLayover');button.disabled=true;button.textContent='Enregistrement…';
  const {data,error}=await sb.rpc('save_flight_hotel_profile',{
    p_roster_id:ROSTER_ID,
    p_flight_number:flightNumber,
    p_destination:lay.code,
    p_hotel_name:hotelName,
    p_address:document.getElementById('hotelAddress').value,
    p_phone:document.getElementById('hotelPhone').value,
    p_wake_time:wake||null,
    p_pickup_time:pickup||null,
    p_pickup_place:document.getElementById('pickupPlace').value,
    p_notes:document.getElementById('hotelNotes').value,
    p_change_reason:'updated_from_titou_finder_web'
  });
  button.disabled=false;
  if(error){button.textContent='Réessayer';alert('Enregistrement impossible : '+error.message);return;}
  await loadHotelData();
  const savedProfile=findHotelProfile(flightNumber,lay.code);
  const savedWake=String(savedProfile?.wake_time||'').slice(0,5);
  const savedPickup=String(savedProfile?.pickup_time||'').slice(0,5);
  if(savedWake!==wake||savedPickup!==pickup){button.textContent='Vérification impossible';alert('Supabase ne confirme pas les horaires enregistrés. Wake-up attendu : '+wake+' · Pick-up attendu : '+pickup+' · Valeurs relues : '+(savedWake||'vide')+' / '+(savedPickup||'vide')+'.');return;}
  button.textContent='Enregistré ✓';
 };
}
function airportRouteMarkup(route,extraClass=""){
 return route.map(code=>`<span class="airport-code-tag ${isBase(code)?"is-base":"is-destination"}">${code}</span>`).join('<span class="airport-route-arrow">→</span>');
}
function rotationCardHTML(g,i){
 const route=rotationRoute(g),first=g.flights[0],cityCode=route.find(c=>!isBase(c))||first.destination,photo=cityPhotos[cityCode]||"",total=totalFlightTimeText(g.flights);
 const routeMarkup=route.map(code=>`<span class="rotation-airport-code ${isBase(code)?"is-base":"is-destination"}">${code}</span>`).join(' <span class="rotation-route-arrow">→</span> ');
 const sectorMarkup=g.flights.map(f=>`<span class="rotation-flight-chip"><span aria-hidden="true">✈</span> ${f.number}</span>`).join("");
 const dateLabel=airportTime(first.start,first.origin,{day:"2-digit",month:"short",year:"numeric"});
 return `<article class="flight-card rotation-card destination-card" tabindex="0" role="button" data-rotation-index="${i}" aria-label="Détails de la rotation vers ${cityName(cityCode)}">
  <img class="destination-photo rotation-photo" src="${photo}" alt="Vue de ${cityName(cityCode)}" loading="lazy" onerror="this.style.display='none'">
  <div class="rotation-card-body">
   <div class="flight-card-top"><span class="rotation-city-title">${cityName(cityCode)} · ${cityCode}</span><span class="pill">${g.flights.length} vol(s)</span></div>
   <div class="rotation-date-duration"><span class="rotation-date"><span aria-hidden="true">▦</span> ${dateLabel}</span><span class="rotation-duration"><span aria-hidden="true">◷</span> ≈ ${total}</span></div>
   <div class="rotation-route-line">${routeMarkup}</div>
   <div class="rotation-flight-chips">${sectorMarkup}</div>
  </div>
 </article>`;
}

// =====================================================
// FINANCES — EXPENSES + SIMPLE FRANKFURTER FX
// =====================================================

const FINANCE_CURRENCIES = [
  "AED","EUR","USD","GBP","INR","CHF","CAD","AUD","SGD","JPY",
  "CNY","HKD","THB","MYR","IDR","PHP","KRW","NZD","SAR","QAR",
  "KWD","BHD","OMR","ZAR","TRY","EGP","MAD","TND","BRL","MXN","LKR","MUR","SCR",
  "PKR","BDT","NPR","VND","TWD","RUB","UAH","PLN","CZK","SEK","NOK","DKK","ISK","RON","HUF","RSD","ETB","KES","TZS","UGX","GHS","XOF","JOD","LBP","ILS","IRR","IQD","AFN","MVR","ARS","CLP","COP","PEN","VES","CRC","CUP","DOP","JMD"
];

let financeRows = [];
let financeRateCache = null;

const COUNTRY_CURRENCY = {
  AE:"AED", FR:"EUR", DE:"EUR", ES:"EUR", IT:"EUR", PT:"EUR", NL:"EUR", BE:"EUR", AT:"EUR", IE:"EUR", GR:"EUR", FI:"EUR", LU:"EUR", MT:"EUR", CY:"EUR",
  GB:"GBP", US:"USD", CA:"CAD", AU:"AUD", NZ:"NZD", IN:"INR", PK:"PKR", BD:"BDT", LK:"LKR", NP:"NPR", JP:"JPY", CN:"CNY", KR:"KRW", SG:"SGD", MY:"MYR", TH:"THB", VN:"VND", ID:"IDR", PH:"PHP", HK:"HKD", TW:"TWD",
  CH:"CHF", TR:"TRY", RU:"RUB", UA:"UAH", PL:"PLN", CZ:"CZK", SE:"SEK", NO:"NOK", DK:"DKK", IS:"ISK", RO:"RON", HU:"HUF", HR:"EUR", RS:"RSD", BG:"EUR", ZA:"ZAR", EG:"EGP", MA:"MAD", TN:"TND", DZ:"DZD", KE:"KES", ET:"ETB", NG:"NGN", GH:"GHS", TZ:"TZS", UG:"UGX", SN:"XOF", CI:"XOF", MU:"MUR", SC:"SCR", SA:"SAR", QA:"QAR", BH:"BHD", KW:"KWD", OM:"OMR", JO:"JOD", LB:"LBP", IL:"ILS", IR:"IRR", IQ:"IQD", AF:"AFN", MV:"MVR",
  BR:"BRL", AR:"ARS", CL:"CLP", MX:"MXN", CO:"COP", PE:"PEN", VE:"VES", PA:"USD", CR:"CRC", CU:"CUP", DO:"DOP", JM:"JMD"
};

function currencyForLayover(layover) {
  const code = String(layover?.airport_code || "").trim().toUpperCase();
  if (!code) return null;
  const catalogCurrencies = [...new Set((a2HotelCatalog || [])
    .filter(row => String(row.iata_code || "").trim().toUpperCase() === code)
    .map(row => String(row.currency || "").trim().toUpperCase())
    .filter(currency => /^[A-Z]{3}$/.test(currency)))];
  if (catalogCurrencies.length === 1) return catalogCurrencies[0];
  const airport = airportDB[code];
  const iso = String(airport?.isoCountry || "").trim().toUpperCase();
  return COUNTRY_CURRENCY[iso] || null;
}

function applyLayoverExpenseCurrency() {
  const layoverId = $("#financeLayover")?.value;
  const currencySelect = $("#financeCurrency");
  const rateInput = $("#financeRate");
  const status = $("#financeRateStatus");
  if (!currencySelect || !layoverId) return;
  const layover = currentLayoverRows.find(row => row.id === layoverId);
  const currency = currencyForLayover(layover);
  if (!currency || ![...currencySelect.options].some(option => option.value === currency)) {
    currencySelect.value = "";
    if (status) status.textContent = "Devise du pays non identifiée : sélectionne-la manuellement.";
    financeRateCache = null;
    if (rateInput) rateInput.value = "";
    updateFinanceEstimate();
    return;
  }
  currencySelect.value = currency;
  financeRateCache = null;
  if (rateInput) rateInput.value = currency === "AED" ? "1" : "";
  if (status) status.textContent = currency === "AED" ? "AED : taux fixe 1:1." : "Devise locale sélectionnée. Le taux sera récupéré à la date de dépense.";
  updateFinanceEstimate();
}

function escapeFinanceHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
}

function dubaiDateInputValue() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone:"Asia/Dubai", year:"numeric", month:"2-digit", day:"2-digit"
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function financeRotationOptions() {
  return currentRotationRows
    .filter(r => r.status !== "merged" && r.merged_into_rotation_id == null)
    .map(r => {
      const label = `Rotation ${r.sequence_no ?? "—"} · ${r.departure_base || "?"} → ${r.return_base || "en cours"}`;
      return `<option value="${escapeFinanceHTML(r.id)}">${escapeFinanceHTML(label)}</option>`;
    }).join("");
}

function financePanelHTML() {
  const canEdit = currentRole === "admin";
  const rotations = financeRotationOptions();
  return `
    ${financeAllowancesHTML()}
    <section class="card finance-card">
      <div class="label">FINANCES · DÉPENSES DE ROTATION</div>
      ${canEdit ? `
        <form id="financeExpenseForm" class="finance-form">
          <label class="finance-label" for="financeLayover">Escale concernée</label>
          <select id="financeLayover" class="finance-control" required>
            <option value="">Choisir une escale</option>${currentLayoverRows.map(l=>`<option value="${escapeFinanceHTML(l.id)}">${escapeFinanceHTML(l.airport_code)} · ${escapeFinanceHTML(l.flight_number||"")} · ${new Date(l.arrival_at).toLocaleDateString("fr-FR")}</option>`).join("")}
          </select>
          <div class="finance-expense-history">
            <div class="label">HISTORIQUE DES DÉPENSES</div>
            <div id="financeExpenseList"><div class="small">Chargement des dépenses…</div></div>
          </div>
          <div class="finance-grid">
            <div>
              <label class="finance-label" for="financeDate">Date de dépense</label>
              <input id="financeDate" class="finance-control" type="date" value="${dubaiDateInputValue()}" required>
            </div>
            <div>
              <label class="finance-label" for="financeCurrency">Devise</label>
              <select id="financeCurrency" class="finance-control">
                ${FINANCE_CURRENCIES.map(c=>`<option value="${c}" ${c==="AED"?"selected":""}>${c}</option>`).join("")}
              </select>
            </div>
          </div>
          <label class="finance-label" for="financeAmount">Montant dépensé</label>
          <input id="financeAmount" class="finance-control" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="Ex. 125.50" required>
          <div class="finance-grid">
            <div>
              <label class="finance-label" for="financeRate">Taux vers AED (manuel si nécessaire)</label>
              <input id="financeRate" class="finance-control" type="number" min="0.0000000001" step="any" placeholder="Automatique">
            </div>
            <div class="finance-rate-action">
              <button id="financeFetchRate" class="secondary" type="button">Récupérer le taux</button>
              <div id="financeRateStatus" class="small" aria-live="polite">Le taux sera recherché automatiquement.</div>
            </div>
          </div>
          <div id="financeEstimate" class="finance-estimate">Montant en AED : —</div>\n          <div id="financeBalancePreview" class="finance-estimate">Solde restant après dépense : —</div>
          <button id="financeSubmit" class="primary" type="submit" ${rotations?"":"disabled"}>Enregistrer la dépense</button>
          ${rotations?"":'<div class="small">Aucune rotation disponible pour rattacher une dépense.</div>'}
        </form>
      ` : `<div class="small">Consultation uniquement · la création et la modification des dépenses sont réservées à Admin.</div>`}
    </section>
    ${canEdit ? delayReviewPanelHTML() : ""}
    ${canEdit ? "" : `<section class="card finance-expense-history">
      <div class="label">HISTORIQUE DES DÉPENSES</div>
      <div id="financeExpenseList"><div class="small">Chargement des dépenses…</div></div>
    </section>`}
  `;
}

function layoverMealBalance(layoverId){
 const lay=currentLayoverRows.find(x=>x.id===layoverId);if(!lay)return null;
 const code=String(lay.airport_code||'').toUpperCase();
 const flight=lay.flight_number||'';
 const entries=a2EntriesForDestination(code);
 const selected=selectedA2Hotel(flight,code);
 const a2=selected|| (entries.length===1?entries[0]:null);
 if(!a2)return null;
 const currency=String(a2.currency||'').trim().toUpperCase();
 const localTotal=['breakfast','lunch','dinner'].reduce((sum,key)=>sum+Number(a2[key]||0),0);
 if(!currency||!(localTotal>0))return null;
 const expenses=financeRows.filter(e=>e.layover_id===layoverId&&e.status!=='cancelled');
 const spentAED=expenses.reduce((sum,e)=>sum+(e.amount_aed==null?0:Number(e.amount_aed)),0);
 return {currency,localTotal,spentAED};
}
async function updateFinanceBalancePreview(){
 const target=$("#financeBalancePreview");if(!target)return;
 const layoverId=$("#financeLayover")?.value;const balance=layoverMealBalance(layoverId);
 if(!balance){target.textContent="Solde restant : sélectionne une escale avec un barème A2 non ambigu.";return;}
 const expenseCurrency=$("#financeCurrency")?.value;
 const expenseRate=expenseCurrency==="AED"?1:Number($("#financeRate")?.value);
 let a2Fx=balance.currency==="AED"?1:null;
 if(!(a2Fx>0)&&expenseCurrency===balance.currency&&Number.isFinite(expenseRate)&&expenseRate>0)a2Fx=expenseRate;
 if(!(a2Fx>0)){
   try{const fx=await fetchStoredFinanceRate(balance.currency,$("#financeDate")?.value||dubaiDateInputValue());a2Fx=fx.rate;}
   catch(_){target.textContent="Solde restant : taux de conversion A2 indisponible.";return;}
 }
 const allowanceAED=balance.localTotal*a2Fx;
 const amount=Number($("#financeAmount")?.value||0);
 const newAED=amount>0&&Number.isFinite(expenseRate)&&expenseRate>0?amount*expenseRate:0;
 const remainingAED=allowanceAED-balance.spentAED-newAED;
 const remainingLocal=remainingAED/a2Fx;
 target.innerHTML='<span class="finance-balance-label">Solde après dépenses enregistrées'+(newAED>0?' et cette dépense':'')+'</span><span class="finance-balance-values"><strong>'+remainingLocal.toFixed(2)+' '+safeVal(balance.currency)+'</strong><b>'+remainingAED.toFixed(2)+' AED</b></span>';
}
function updateFinanceEstimate() {
  const amount = Number($("#financeAmount")?.value);
  const currency = $("#financeCurrency")?.value;
  const rate = currency === "AED" ? 1 : Number($("#financeRate")?.value);
  const target = $("#financeEstimate");
  if (!target) return;
  target.textContent = Number.isFinite(amount) && amount > 0 && Number.isFinite(rate) && rate > 0
    ? `Montant en AED : ${(amount * rate).toFixed(2)} AED`
    : "Montant en AED : —";
}

async function fetchStoredFinanceRate(currency, expenseDate) {
  if (currency === "AED") return { rate:1, date:expenseDate, source:"AED identity", provider:"AED" };
  if (!/^[A-Z]{3}$/.test(currency) || !/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    throw new Error("Devise ou date de dépense invalide.");
  }
  const cutoff=new Date(new Date(expenseDate+"T00:00:00Z").getTime()-7*86400000).toISOString().slice(0,10);
  const {data,error}=await sb.from("exchange_rates")
    .select("id,rate,rate_date,provider,source_reference")
    .eq("base_currency",currency)
    .eq("quote_currency","AED")
    .lte("rate_date",expenseDate)
    .gte("rate_date",cutoff)
    .order("rate_date",{ascending:false})
    .limit(1)
    .maybeSingle();
  if(error)throw error;
  if(!data || !(Number(data.rate)>0)) {
    throw new Error("Aucun taux archivé pour cette devise à la date de dépense (ou dans les 7 jours précédents). Saisis le taux manuellement.");
  }
  return {rate:Number(data.rate),date:data.rate_date,source:data.source_reference||data.provider,provider:data.provider};
}

async function persistFinanceRate(currency, rateInfo, provider) {
  if (currency === "AED") return null;

  // The rate was fetched from the archive immediately before expense entry.
  // Reuse that immutable archived row instead of trying to save it again.
  const {data:archived,error:archiveReadError} = await sb
    .from("exchange_rates")
    .select("id,rate,provider")
    .eq("base_currency",currency)
    .eq("quote_currency","AED")
    .eq("rate_date",rateInfo.date)
    .eq("rate",rateInfo.rate)
    .order("retrieved_at",{ascending:false})
    .limit(1)
    .maybeSingle();
  if (!archiveReadError && archived) return archived.id;

  const effectiveProvider = provider || rateInfo.provider || "manual";
  const args = {
    p_roster_id:ROSTER_ID,
    p_currency:currency,
    p_rate_date:rateInfo.date,
    p_rate:rateInfo.rate,
    p_provider:effectiveProvider,
    p_source_reference:rateInfo.source || null
  };
  const {data,error} = await sb.rpc("save_exchange_rate", args);
  if (!error) return data;

  // Preserve an existing same-provider/date rate rather than overwriting it.
  const {data:existing,error:readError} = await sb
    .from("exchange_rates")
    .select("id,rate")
    .eq("base_currency",currency)
    .eq("quote_currency","AED")
    .eq("rate_date",rateInfo.date)
    .eq("provider",effectiveProvider)
    .order("retrieved_at",{ascending:false})
    .limit(1)
    .maybeSingle();
  if (!readError && existing && Number(existing.rate) === Number(rateInfo.rate)) return existing.id;
  throw error;
}

async function loadFinanceExpenses() {
  const list = $("#financeExpenseList");
  if (!list) return;
  list.innerHTML = '<div class="small">Chargement des dépenses…</div>';
  const {data,error} = await sb
    .from("expenses")
    .select("id,rotation_id,layover_id,expense_date,original_amount,currency,exchange_rate,amount_aed,fx_status,status,created_at")
    .eq("roster_id",ROSTER_ID)
    .order("expense_date",{ascending:false})
    .limit(50);
  if (error) {
    list.innerHTML = `<div class="small">Impossible de charger les dépenses : ${escapeFinanceHTML(error.message)}</div>`;
    return;
  }
  financeRows = data || [];
  if (!financeRows.length) {
    list.innerHTML = '<div class="empty">Aucune dépense enregistrée.</div>';
    return;
  }
  const groups=new Map();
  for(const expense of financeRows){if(!groups.has(expense.layover_id))groups.set(expense.layover_id,[]);groups.get(expense.layover_id).push(expense);}
  list.innerHTML=[...groups.entries()].map(([layoverId,items])=>{
    const lay=currentLayoverRows.find(l=>l.id===layoverId);
    const title=lay?lay.airport_code+' · Vol '+(lay.flight_number||'—'):'Escale non renseignée';
    const active=items.filter(e=>e.status!=='cancelled');
    const spent=active.reduce((sum,e)=>sum+(e.amount_aed==null?0:Number(e.amount_aed)),0);
    const allowance=currentAllowanceRows.filter(r=>r.destination===lay?.airport_code&&['breakfast','lunch','dinner'].includes(r.allowance_type)&&r.calculation_status!=='rejected'&&r.local_service_date>=new Date(lay.arrival_at).toISOString().slice(0,10)&&r.local_service_date<=new Date(lay.departure_at).toISOString().slice(0,10)).reduce((sum,r)=>sum+(r.amount_aed==null?0:Number(r.amount_aed)),0);
    const hasAllowance=allowance>0;
    const balance=allowance-spent;
    return '<article class="finance-expense-row expense-layover-group"><div class="finance-expense-top"><strong>'+escapeFinanceHTML(title)+'</strong><span class="finance-expense-status">'+items.length+' dépense(s)</span></div><div class="expense-layover-summary"><span>Dépensé : <b>'+spent.toFixed(2)+' AED</b></span>'+(hasAllowance?'<span>Allowance : <b>'+allowance.toFixed(2)+' AED</b></span><strong class="'+(balance<0?'expense-over-budget':'expense-under-budget')+'">Solde : '+balance.toFixed(2)+' AED</strong>':'<span>Allowance calculée indisponible</span>')+'</div>'+items.map(e=>'<div class="expense-history-line"><div><strong>'+escapeFinanceHTML(e.expense_date)+'</strong> · '+(e.status==='cancelled'?'Annulée':'Active')+'<div class="expense-history-amount">'+Number(e.original_amount).toFixed(2)+' '+escapeFinanceHTML(String(e.currency).trim())+' → '+(e.amount_aed==null?'— AED':Number(e.amount_aed).toFixed(2)+' AED')+'</div></div>'+(e.status==='cancelled'?'<span class="expense-cancelled-label">Dépense annulée</span>':'<button type="button" class="expense-cancel-button" data-cancel-expense="'+escapeFinanceHTML(e.id)+'">Annuler</button>')+'</div>').join('')+'</article>';
  }).join("");
  list.querySelectorAll("[data-cancel-expense]").forEach(button=>button.addEventListener("click",async()=>{
    if(currentRole!=="admin")return;
    const expense=financeRows.find(e=>e.id===button.dataset.cancelExpense);
    if(!expense||expense.status!=="active")return;
    if(!confirm("Annuler cette dépense ? Elle restera dans l’historique avec son statut « Annulée » et sera exclue du solde."))return;
    button.disabled=true;button.textContent="Annulation…";
    try{
      const {data,error}=await sb.rpc("cancel_rotation_expense",{p_roster_id:ROSTER_ID,p_expense_id:expense.id});
      if(error)throw error;
      if(data!==true)throw new Error("La dépense n’a pas été modifiée. Actualise l’historique et réessaie.");
      await loadFinanceExpenses();
      updateFinanceBalancePreview();
      const selectedLayover=currentLayoverRows.find(l=>l.id===$("#financeLayover")?.value);
      if(selectedLayover){
        const rates=$("#layoverMealRates");
        if(rates)rates.outerHTML=await layoverMealRateHTML(selectedLayover);
      }
    }catch(error){
      alert("Impossible d’annuler la dépense : "+error.message);
      button.disabled=false;button.textContent="Annuler";
    }
  }));
}

async function handleFinanceRateFetch() {
  const currency = $("#financeCurrency")?.value;
  const date = $("#financeDate")?.value;
  const status = $("#financeRateStatus");
  const rateInput = $("#financeRate");
  if (!currency || !date || !status || !rateInput) return;
  if (currency === "AED") {
    rateInput.value = "1";
    financeRateCache = { currency, expenseDate:date, rate:1, rateDate:date, source:"AED identity" };
    status.textContent = "AED : taux fixe 1:1.";
    updateFinanceEstimate();
    return;
  }
  status.textContent = "Recherche du taux…";
  try {
    const found = await fetchStoredFinanceRate(currency,date);
    financeRateCache = { currency, expenseDate:date, rate:found.rate, rateDate:found.date, source:found.source, provider:found.provider };
    rateInput.value = String(found.rate);
    status.textContent = `${found.provider} · cours du ${found.date}`;
  } catch (err) {
    financeRateCache = null;
    status.textContent = `${err.message} Tu peux saisir le taux manuellement.`;
  }
  updateFinanceEstimate();
  updateFinanceBalancePreview();
}

function bindFinancePanel() {
  bindDelayReviewPanel();
  const form = $("#financeExpenseForm");
  if (!form) {
    loadFinanceExpenses();
    return;
  }
  if (form.dataset.bound === "1") {
    loadFinanceExpenses();
    return;
  }
  form.dataset.bound = "1";
  $("#financeFetchRate").addEventListener("click",handleFinanceRateFetch);
  $("#financeLayover").addEventListener("change",()=>{applyLayoverExpenseCurrency();updateFinanceBalancePreview();});
  $("#financeAmount").addEventListener("input",()=>{updateFinanceEstimate();updateFinanceBalancePreview();});
  $("#financeRate").addEventListener("input",()=>{financeRateCache=null;updateFinanceEstimate();updateFinanceBalancePreview();});
  $("#financeCurrency").addEventListener("change",()=>{financeRateCache=null;$("#financeRate").value="";$("#financeRateStatus").textContent="Clique sur « Récupérer le taux ».";updateFinanceEstimate();updateFinanceBalancePreview();});
  $("#financeDate").addEventListener("change",()=>{financeRateCache=null;$("#financeRate").value="";$("#financeRateStatus").textContent="Clique sur « Récupérer le taux ».";updateFinanceEstimate();updateFinanceBalancePreview();});
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    const button=$("#financeSubmit");
    if (currentRole!=="admin" || !button) return;
    const layoverId=$("#financeLayover").value;
    const layover=currentLayoverRows.find(l=>l.id===layoverId);
    const sourceSector=layover?currentSectorRows.find(s=>s.id===layover.from_sector_id):null;
    const rotationId=sourceSector?.rotation_id;
    const expenseDate=$("#financeDate").value;
    const currency=$("#financeCurrency").value;
    const amount=Number($("#financeAmount").value);
    if(!layoverId || !rotationId || !expenseDate || !Number.isFinite(amount) || amount<=0) {
      alert("Sélectionne une escale et vérifie la date et le montant.");
      return;
    }
    button.disabled=true;
    button.textContent="Enregistrement…";
    try {
      let rateInfo;
      let provider="Daily FX archive";
      if(currency==="AED") {
        rateInfo={rate:1,date:expenseDate,source:"AED identity"};
      } else if(financeRateCache && financeRateCache.currency===currency &&
                financeRateCache.expenseDate===expenseDate &&
                Number(financeRateCache.rate)>0) {
        rateInfo={rate:financeRateCache.rate,date:financeRateCache.rateDate,source:financeRateCache.source};
        provider=financeRateCache.provider||provider;
      } else {
        try {
          const found=await fetchStoredFinanceRate(currency,expenseDate);
          rateInfo={rate:found.rate,date:found.date,source:found.source};
          provider=found.provider||provider;
        } catch(apiError) {
          const manual=Number($("#financeRate").value);
          if(!Number.isFinite(manual) || manual<=0) throw new Error(`${apiError.message} Saisis un taux manuel pour continuer.`);
          rateInfo={rate:manual,date:expenseDate,source:"Saisie manuelle par Admin"};
          provider="manual";
        }
      }
      if(currency!=="AED") await persistFinanceRate(currency,rateInfo,provider);
      const {data:expenseId,error} = await sb.rpc("add_rotation_expense",{
        p_roster_id:ROSTER_ID,
        p_rotation_id:rotationId,
        p_layover_id:layoverId,
        p_expense_date:expenseDate,
        p_original_amount:amount,
        p_currency:currency,
        p_idempotency_key:crypto.randomUUID()
      });
      if(error) throw error;
      financeRateCache=null;
      form.reset();
      $("#financeDate").value=dubaiDateInputValue();
      $("#financeCurrency").value="AED";
      $("#financeRateStatus").textContent="Dépense enregistrée.";
      $("#financeRate").value="1";
      updateFinanceEstimate();
      await loadFinanceExpenses();
      button.textContent="Enregistrée ✓";
      setTimeout(()=>{if($("#financeSubmit"))$("#financeSubmit").textContent="Enregistrer la dépense";},1800);
    } catch(err) {
      console.error("Erreur dépense:",err);
      alert("Enregistrement impossible : "+err.message);
      button.textContent="Réessayer";
    } finally {
      if($("#financeSubmit"))$("#financeSubmit").disabled=false;
    }
  });
  loadFinanceExpenses();
}


function delayReviewPanelHTML() {
  const options = currentLayoverRows.map(l => {
    const sector = currentSectorRows.find(s => s.id === l.from_sector_id);
    const label = `${l.airport_code} · ${l.flight_number} · STD ${new Date(l.departure_at).toLocaleString("fr-FR")}`;
    return `<option value="${escapeFinanceHTML(l.id)}" data-std="${escapeFinanceHTML(l.departure_at)}">${escapeFinanceHTML(label)}</option>`;
  }).join("");
  return `
    <section class="card">
      <div class="label">ADMIN · RETARDS DE DÉPART / REPAS SUPPLÉMENTAIRES</div>
      <form id="delayReviewForm" class="finance-form">
        <label class="finance-label" for="delayLayover">Escale concernée</label>
        <select id="delayLayover" class="finance-control" required>
          <option value="">Choisir une escale</option>${options}
        </select>
        <div class="finance-grid">
          <div>
            <label class="finance-label" for="delayMeal">Repas concerné</label>
            <select id="delayMeal" class="finance-control" required>
              <option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option>
            </select>
          </div>
          <div>
            <label class="finance-label" for="delayActual">Départ réel (heure locale)</label>
            <input id="delayActual" class="finance-control" type="datetime-local" required>
          </div>
        </div>
        <label class="finance-label"><input id="delayHotel" type="checkbox"> Équipage resté à l’hôtel ou y est retourné</label>
        <label class="finance-label"><input id="delayAirportMeal" type="checkbox"> Repas fourni à l’aéroport</label>
        <button id="delaySubmit" type="submit">Soumettre pour validation</button>
        <div id="delaySubmitStatus" class="small" aria-live="polite"></div>
      </form>
      <div class="divider"></div>
      <div class="label">DOSSIERS EN ATTENTE / HISTORIQUE</div>
      <div id="delayReviewList"><div class="small">Chargement…</div></div>
    </section>
  `;
}

async function loadDelayReviews() {
  const list = $("#delayReviewList");
  if (!list || currentRole !== "admin") return;
  const {data,error} = await sb.from("layover_departure_delay_reviews")
    .select("id,layover_id,meal_type,scheduled_std_utc,actual_departure_utc,crew_remained_or_returned_to_hotel,meal_provided_at_airport,review_status,admin_note,resulting_allowance_id,reviewed_at")
    .eq("roster_id",ROSTER_ID).order("created_at",{ascending:false}).limit(100);
  if (error) { list.innerHTML = `<div class="small">Erreur : ${escapeFinanceHTML(error.message)}</div>`; return; }
  if (!data?.length) { list.innerHTML = '<div class="empty">Aucun retard déclaré.</div>'; return; }
  list.innerHTML = data.map(r => {
    const lay = currentLayoverRows.find(x=>x.id===r.layover_id);
    const status = r.review_status==="pending"?"En attente":r.review_status==="validated"?"Validé":"Refusé";
    return `
      <article class="finance-expense-row">
        <div class="finance-expense-top"><strong>${escapeFinanceHTML(lay?.airport_code||"Escale") } · ${escapeFinanceHTML(r.meal_type)}</strong><span class="finance-expense-status">${status}</span></div>
        <div class="small">STD : ${escapeFinanceHTML(new Date(r.scheduled_std_utc).toLocaleString("fr-FR"))} · Départ réel : ${escapeFinanceHTML(new Date(r.actual_departure_utc).toLocaleString("fr-FR"))}</div>
        <div class="small">Hôtel : ${r.crew_remained_or_returned_to_hotel?"Oui":"Non"} · Repas aéroport : ${r.meal_provided_at_airport?"Oui":"Non"}</div>
        ${r.resulting_allowance_id?`<div class="small">Indemnité créée : ${escapeFinanceHTML(r.resulting_allowance_id)}</div>`:""}
        ${r.review_status==="pending"?`
          <div class="finance-grid" style="margin-top:10px">
            <button type="button" data-delay-decision="validated" data-review-id="${r.id}">Valider le repas</button>
            <button type="button" class="secondary" data-delay-decision="rejected" data-review-id="${r.id}">Refuser</button>
          </div>`:""}
      </article>`;
  }).join("");
  list.querySelectorAll("[data-delay-decision]").forEach(button=>button.addEventListener("click",async()=>{
    if(currentRole!=="admin")return;
    const decision=button.dataset.delayDecision;
    const note=prompt(decision==="validated"?"Note Admin (facultatif) :":"Motif du refus (facultatif) :")||null;
    if(!confirm(decision==="validated"?"Confirmer la validation de ce repas supplémentaire ?":"Confirmer le refus de ce repas ?"))return;
    button.disabled=true;
    const {data,error}=await sb.rpc("decide_layover_departure_delay_review",{
      p_roster_id:ROSTER_ID,p_review_id:button.dataset.reviewId,p_decision:decision,p_admin_note:note
    });
    if(error){alert("Décision impossible : "+error.message);button.disabled=false;return;}
    await loadDelayReviews();
    alert(decision==="validated"?"Repas validé. Vérifie le statut de l’indemnité dans les finances.":"Dossier refusé.");
  }));
}

function bindDelayReviewPanel() {
  const form=$("#delayReviewForm");
  if(!form)return;
  if(form.dataset.bound==="1"){loadDelayReviews();return;}
  form.dataset.bound="1";
  const layoverSelect=$("#delayLayover");
  layoverSelect.addEventListener("change",()=>{
    const row=currentLayoverRows.find(l=>l.id===layoverSelect.value);
    const input=$("#delayActual");
    if(row){
      const d=new Date(row.departure_at);
      const tz=airportDB[row.airport_code]?.tz;
      const parts=tz?new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d):[];
      const values={};parts.forEach(part=>{if(part.type!=="literal")values[part.type]=part.value;});
      const local=parts.length?`${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`:null;
      if(local){input.min=local;if(!input.value)input.value=local;}
    }
  });
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(currentRole!=="admin")return;
    const layover=currentLayoverRows.find(l=>l.id===layoverSelect.value);
    const actualValue=$("#delayActual").value;
    if(!layover||!actualValue){alert("Sélectionne une escale et le départ réel.");return;}
    const [datePart,timePart]=actualValue.split("T");
    const [year,month,day]=datePart.split("-").map(Number);
    const [hour,minute]=timePart.split(":").map(Number);
    const airportTZ=airportDB[layover.airport_code]?.tz;
    const actual=airportTZ?zonedDate({year,month:month-1,day,hour,minute},airportTZ):null;
    const scheduled=new Date(layover.departure_at);
    if(!actual||!Number.isFinite(actual.getTime())||actual<=scheduled){
      alert("Le départ réel doit être postérieur au STD programmé.");return;
    }
    const button=$("#delaySubmit");
    button.disabled=true;button.textContent="Enregistrement…";
    const {error}=await sb.from("layover_departure_delay_reviews").insert({
      roster_id:ROSTER_ID,layover_id:layover.id,meal_type:$("#delayMeal").value,
      scheduled_std_utc:scheduled.toISOString(),actual_departure_utc:actual.toISOString(),
      crew_remained_or_returned_to_hotel:$("#delayHotel").checked,
      meal_provided_at_airport:$("#delayAirportMeal").checked
    });
    if(error){alert("Impossible d’enregistrer : "+error.message);button.disabled=false;button.textContent="Soumettre pour validation";return;}
    form.reset();$("#delaySubmitStatus").textContent="Dossier transmis à la validation Admin.";
    button.disabled=false;button.textContent="Soumettre pour validation";
    await loadDelayReviews();
  });
  loadDelayReviews();
}


let calendarMonthCursor=new Date(new Date().getFullYear(),new Date().getMonth(),1),calendarSelectedDate=new Date(),calendarViewMode="week",calendarFlightData=[],calendarActivityData=[];
function calendarKey(d){const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Dubai",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(d)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
function activityStyle(type){return ({day_off:"off",off:"off",leave:"leave",vacation:"leave",annual_leave:"leave",reserve:"reserve",standby:"reserve",to_be_advised:"tba",sim:"sim",simulator:"sim",training:"sim",sick:"leave"})[String(type||"").toLowerCase()]||"other";}
function activityLabel(a){return ({day_off:"OFF",off:"OFF",leave:"VACANCES",vacation:"VACANCES",annual_leave:"VACANCES",reserve:"RESERVE",standby:"STANDBY",to_be_advised:"TO BE ADVISED",sim:"SIM",simulator:"SIM",training:"FORMATION",sick:"ABSENCE"})[String(a.type||"").toLowerCase()]||a.title||"ACTIVITÉ";}
function calendarActivitiesForDay(key){return calendarActivityData.filter(a=>a.dayKeys?.includes(key));}
function calendarHTML(){
 const y=calendarMonthCursor.getFullYear(),m=calendarMonthCursor.getMonth(),key=calendarKey(calendarSelectedDate),flightMap=new Map();
 calendarFlightData.forEach(f=>{const k=calendarKey(f.start);if(!flightMap.has(k))flightMap.set(k,[]);flightMap.get(k).push(f)});
 let body="";
 if(calendarViewMode==="month"){
  const off=(new Date(y,m,1).getDay()+6)%7,days=new Date(y,m+1,0).getDate();
  body='<div class="calendar-grid">'+["L","M","M","J","V","S","D"].map(x=>'<div class="calendar-weekday">'+x+'</div>').join("");
  for(let i=0;i<off;i++)body+='<div class="calendar-day is-empty"></div>';
  for(let d=1;d<=days;d++){const k=calendarKey(new Date(Date.UTC(y,m,d,8))),fs=flightMap.get(k)||[],acts=calendarActivitiesForDay(k),style=acts.length?activityStyle(acts[0].type):(!fs.length?"off":"");body+='<button type="button" class="calendar-day '+(fs.length?"flight-day ":"")+(style?"activity-"+style+" ":"")+(k===key?"is-selected":"")+'" data-cal-day="'+k+'"><span class="calendar-day-number">'+d+'</span>'+(fs.length?'<span class="calendar-day-flight">'+fs.map(f=>escapeFinanceHTML(f.number.replace(/^EK/,""))).join(" · ")+'</span>':"")+(acts.length?'<span class="calendar-day-activity">'+escapeFinanceHTML(activityLabel(acts[0]))+(acts.length>1?" +"+(acts.length-1):"")+'</span>':(!fs.length?'<span class="calendar-day-activity">OFF</span>':""))+'</button>'}
  body+='</div>';
 }else if(calendarViewMode==="week"){
  const selected=new Date(Date.UTC(...key.split("-").map(Number).map((v,i)=>i===1?v-1:v),8));
  const monday=new Date(selected);monday.setUTCDate(selected.getUTCDate()-((selected.getUTCDay()+6)%7));
  body='<div class="calendar-week-list">';
  for(let i=0;i<7;i++){const day=new Date(monday);day.setUTCDate(monday.getUTCDate()+i);const k=calendarKey(day),fs=flightMap.get(k)||[],acts=calendarActivitiesForDay(k),dateLabel=new Intl.DateTimeFormat("fr-FR",{weekday:"short",day:"2-digit",month:"short",timeZone:"Asia/Dubai"}).format(day),isToday=k===calendarKey(new Date());body+='<button type="button" class="calendar-week-row '+(k===key?"is-selected ":"")+(isToday?"is-today":"")+'" data-cal-day="'+k+'"><span class="calendar-week-date">'+dateLabel+'</span><span class="calendar-week-events">'+(fs.map(f=>'<span class="calendar-week-chip flight">✈ '+escapeFinanceHTML(f.number)+' · '+escapeFinanceHTML(f.origin)+'–'+escapeFinanceHTML(f.destination)+'</span>').join(""))+(acts.map(a=>'<span class="calendar-week-chip '+activityStyle(a.type)+'">'+escapeFinanceHTML(activityLabel(a))+'</span>').join(""))+(!fs.length&&!acts.length?'<span class="calendar-week-chip activity-off">OFF</span>':"")+'</span></button>'}
  body+='</div>';
 }else{
  body='<div class="calendar-annual">';
  for(let mo=0;mo<12;mo++){const off=(new Date(y,mo,1).getDay()+6)%7,days=new Date(y,mo+1,0).getDate();body+='<div class="calendar-mini-month"><strong>'+new Intl.DateTimeFormat("fr-FR",{month:"short"}).format(new Date(y,mo,1))+'</strong><div class="calendar-mini-days">';for(let i=0;i<off;i++)body+='<span></span>';for(let d=1;d<=days;d++){const k=calendarKey(new Date(Date.UTC(y,mo,d,8))),acts=calendarActivitiesForDay(k);body+='<span class="'+(flightMap.has(k)?"mini-flight ":"")+(acts.length?"mini-"+activityStyle(acts[0].type):(!flightMap.has(k)?"mini-off":""))+'">'+d+'</span>'}body+='</div></div>'}
  body+='</div>';
 }
 const fs=flightMap.get(key)||[],acts=calendarActivitiesForDay(key),flightDetails=fs.map(f=>'<article class="calendar-event-row calendar-event-flight" role="button" tabindex="0" data-calendar-flight="' + escapeFinanceHTML(f.number) + '"><span class="calendar-event-icon">✈</span><div><b>'+escapeFinanceHTML(f.number)+'</b><div class="small">'+escapeFinanceHTML(f.origin)+' → '+escapeFinanceHTML(f.destination)+' · '+airportTime(f.start,f.origin,{hour:"2-digit",minute:"2-digit",hour12:false})+' – '+airportTime(f.end,f.destination,{hour:"2-digit",minute:"2-digit",hour12:false})+'</div></div></article>').join(""),activityDetails=acts.map(a=>'<article class="calendar-event-row calendar-event-'+activityStyle(a.type)+'"><span class="calendar-event-icon">•</span><div><b>'+escapeFinanceHTML(activityLabel(a))+'</b><div class="small">'+escapeFinanceHTML(a.title)+(a.location?" · "+escapeFinanceHTML(a.location):"")+'</div></div></article>').join(""),details=flightDetails+activityDetails||'<div class="small" style="color:#16845b;font-weight:800">Day Off · DXB</div>';
 const navUnit=calendarViewMode==="week"?7:calendarViewMode==="year"?12:1;
 return '<section class="card calendar-card"><div class="calendar-toolbar"><div><div class="label">MON ROSTER</div><b>'+ (calendarViewMode==="month"?new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric"}).format(new Date(y,m,1)):calendarViewMode==="week"?'Semaine du '+new Intl.DateTimeFormat("fr-FR",{day:"2-digit",month:"long"}).format(new Date(calendarSelectedDate)):y) +'</b></div><div class="calendar-toolbar-actions"><button class="secondary calendar-arrow" data-cal-prev aria-label="Période précédente">‹</button><button class="secondary calendar-arrow" data-cal-next aria-label="Période suivante">›</button></div></div><div class="calendar-view-switch"><button data-cal-mode="week" class="'+(calendarViewMode==="week"?"is-active":"")+'">Semaine</button><button data-cal-mode="month" class="'+(calendarViewMode==="month"?"is-active":"")+'">Mois</button><button data-cal-mode="year" class="'+(calendarViewMode==="year"?"is-active":"")+'">Année</button><button data-cal-today class="calendar-today">Aujourd’hui</button></div>'+body+'<div class="calendar-legend"><span><i class="legend-flight"></i>Vol</span><span><i class="legend-off"></i>OFF</span><span><i class="legend-reserve"></i>Standby</span><span><i class="legend-leave"></i>Congés</span><span><i class="legend-sim"></i>SIM</span></div><div class="calendar-detail"><div class="calendar-detail-heading">'+new Intl.DateTimeFormat("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Dubai"}).format(calendarSelectedDate)+'</div>'+details+'</div><div class="small calendar-footnote">Activités importées depuis CrewPulse / calendrier Emirates · Fuseau de référence : Dubai.</div></section>';
}
function bindCalendar(){
 const host=$("#flightCalendar");if(!host)return;host.innerHTML=calendarHTML();
 host.querySelector("[data-cal-prev]")?.addEventListener("click",()=>{const d=new Date(calendarSelectedDate);if(calendarViewMode==="week")d.setDate(d.getDate()-7);else d.setMonth(d.getMonth()+(calendarViewMode==="month"?-1:-12));calendarSelectedDate=d;calendarMonthCursor=new Date(d.getFullYear(),d.getMonth(),1);bindCalendar()});
 host.querySelector("[data-cal-next]")?.addEventListener("click",()=>{const d=new Date(calendarSelectedDate);if(calendarViewMode==="week")d.setDate(d.getDate()+7);else d.setMonth(d.getMonth()+(calendarViewMode==="month"?1:12));calendarSelectedDate=d;calendarMonthCursor=new Date(d.getFullYear(),d.getMonth(),1);bindCalendar()});
 host.querySelector("[data-cal-today]")?.addEventListener("click",()=>{calendarSelectedDate=new Date();calendarMonthCursor=new Date(calendarSelectedDate.getFullYear(),calendarSelectedDate.getMonth(),1);bindCalendar()});
 host.querySelectorAll("[data-cal-mode]").forEach(b=>b.addEventListener("click",()=>{calendarViewMode=b.dataset.calMode;bindCalendar()}));
 host.querySelectorAll("[data-cal-day]").forEach(b=>b.addEventListener("click",()=>{const [y,m,d]=b.dataset.calDay.split("-").map(Number);calendarSelectedDate=new Date(Date.UTC(y,m-1,d,8));calendarMonthCursor=new Date(y,m-1,1);bindCalendar()}));
 host.querySelectorAll("[data-calendar-flight]").forEach(el=>{const open=()=>{const f=calendarFlightData.find(x=>x.number===el.dataset.calendarFlight);const g=calendarRotationGroups.find(x=>x.flights.some(x=>x.number===el.dataset.calendarFlight));if(g)openRotation(g);else if(f)openFlight(f,null,null);};el.addEventListener("click",e=>{e.stopPropagation();open()});el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();open()}})});
}

function selectAppTab(tab){
 const openSheet=document.getElementById("efpSheet");
 if(openSheet){
  const sheet=openSheet.querySelector(".detail-sheet");
  if(sheet){sheet.style.transition="transform .18s ease, opacity .18s ease";sheet.style.transform="translateY(105%)";sheet.style.opacity="0";}
  setTimeout(()=>openSheet.remove(),190);
 }
 const c=$("#content");c.querySelectorAll("[data-tab]").forEach(b=>{let on=b.dataset.tab===tab;b.classList.toggle("is-active",on);b.setAttribute("aria-selected",String(on))});
 c.querySelectorAll("[data-panel]").forEach(p=>p.classList.toggle("is-active",p.dataset.panel===tab));
 const globe=$("#globeSection");if(globe)globe.style.display=tab==="globe"?"block":"none";
 globeShowAllFlights=tab==="globe";updateGlobe();if(tab==="flights")bindCalendar();if(tab==="finance")bindFinancePanel();if(tab==="search")bindHotelCatalogSearch();
}

function render(flights){
 if(countdownInterval){clearInterval(countdownInterval);countdownInterval=null;}if(returnCountdownInterval){clearInterval(returnCountdownInterval);returnCountdownInterval=null;}if(homeEventInterval){clearInterval(homeEventInterval);homeEventInterval=null;}if(weatherInterval){clearInterval(weatherInterval);weatherInterval=null;}
 const now=new Date(),content=$("#content");
 // Keep the complete imported roster for historical totals, but hide completed sectors
 // from the visible roster six hours after their scheduled arrival.
 const visibleFlights=flights.filter(f=>f.end.getTime()+6*3600000>now.getTime());
 const active=visibleFlights.find(f=>f.start<=now&&f.end>now),next=active||visibleFlights.find(f=>f.start>now);
 renderGlobe(visibleFlights);
 const globeInitially=$("#globeSection");if(globeInitially)globeInitially.style.display="none";
 if(!next){content.innerHTML='<div class="empty">Aucun vol futur reconnu dans les 6 prochaines heures. Les secteurs terminés ont été masqués.</div>';startAdsbTracking(null);(async()=>{if(currentRole==='admin')await syncFlightHistory(flights);await loadFlightHistory(flights);})();return;}
 const rotations=groupRotations(visibleFlights),totalMs=visibleFlights.reduce((s,f)=>s+flightDurationMs(f),0);
 const nights=visibleFlights.reduce((s,f,i)=>{const l=layoverBetween(f,visibleFlights[i+1]);return s+(l&&isHotelLayover(l)?nightCount(l.ms):0)},0);
  const heroRotation=rotations.find(g=>g.flights.includes(next))||rotations.find(g=>g.flights.some(f=>f.start>=now));
  const heroFirst=heroRotation?.flights[0],heroLast=heroRotation?.flights[heroRotation.flights.length-1],heroRoute=heroRotation?rotationRoute(heroRotation):[],heroCity=heroRoute.find(c=>!isBase(c))||next.destination,heroPhoto=cityPhotos[heroCity]||"";
  const heroHTML=heroRotation?'<button type="button" class="home-hero-card" data-home-rotation="1" style="--home-hero-image:url(\''+heroPhoto+'\')"><span class="home-hero-shade"></span><span class="home-hero-content"><span class="home-hero-eyebrow">'+(active&&heroRotation.flights.includes(active)?"ROTATION EN COURS":"PROCHAINE ROTATION")+'</span><strong class="home-hero-route">'+airportRouteMarkup(heroRoute)+'</strong><span class="home-hero-destination">'+cityName(heroCity)+' · '+heroCity+'</span><span class="home-hero-dates">'+airportTime(heroFirst.start,heroFirst.origin,{day:"2-digit",month:"short"})+' – '+airportTime(heroLast.end,heroLast.destination,{day:"2-digit",month:"short",year:"numeric"})+' · '+heroRotation.flights.length+' vols</span></span><span class="home-hero-chevron">›</span></button>':'';

 const rotationHTML=rotations.map((g,i)=>rotationCardHTML(g,i)).join("");
 const dests=[...new Set(visibleFlights.flatMap(f=>[f.origin,f.destination]).filter(c=>!isBase(c)))];
 const destinationHTML=dests.map(code=>{const fs=visibleFlights.filter(f=>f.origin===code||f.destination===code),photo=cityPhotos[code]||"",total=fs.reduce((s,f)=>s+flightDurationMs(f),0);const ls=visibleFlights.map((f,idx)=>layoverBetween(f,visibleFlights[idx+1])).filter(l=>l&&isHotelLayover(l)&&l.code===code),n=ls.reduce((s,l)=>s+nightCount(l.ms),0);return `<section class="card destination-card"><img class="destination-photo" src="${photo}" alt="Vue de ${cityName(code)}" loading="lazy" onerror="this.style.display='none'"><div class="destination-body"><div class="destination-title">${cityName(code)} · ${code}</div><div class="metrics" style="margin-top:12px"><div class="metric"><div class="label">VOLS</div><div class="value">${fs.length}</div></div><div class="metric"><div class="label">NUITS</div><div class="value">${n}</div></div><div class="metric"><div class="label">TEMPS DE VOL</div><div class="value">${durationText(total)}</div></div></div></div></section>`}).join("");
 const layovers=[];visibleFlights.forEach((f,i)=>{const following=visibleFlights[i+1],l=layoverBetween(f,following);if(l&&isDisplayedLayover(l)&&following&&following.end.getTime()+6*3600000>now.getTime())layovers.push({lay:l,next:following});});
 const layoverHTML=layovers.length?layovers.map(({lay},i)=>isHotelLayover(lay)?`<button class="layover-link escale-card" type="button" data-escale-index="${i}"><strong>☾ ESCALE · ${lay.code} · ${cityName(lay.code)}</strong><small>${durationText(lay.ms)} sur place · ${nightCount(lay.ms)} nuit(s) · Voir hôtel / wake-up / pick-up</small></button>`:`<div class="turnaround-note escale-card"><strong>ESCALE · ${lay.code} · ${cityName(lay.code)}</strong><small>${durationText(lay.ms)} sur place · fiche hôtel non applicable</small></div>`).join(""):'<div class="empty">Aucune escale à l’étranger détectée.</div>';
 const upcomingActivity=calendarActivityData.filter(a=>a.end>now).sort((a,b)=>a.start-b.start)[0]||null;
 const upcomingPickup=visibleFlights.map((flight,index)=>{const following=visibleFlights[index+1],lay=layoverBetween(flight,following);if(!isHotelLayover(lay)||!following)return null;const profile=findHotelProfile(lay.flightNumber||flight.number,lay.code),pickup=hotelValues(profile).pickup;if(!pickup)return null;const tz=airportDB[lay.code]?.tz;if(!tz)return null;const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(following.start).map(x=>[x.type,x.value]));const [hour,minute]=pickup.split(":").map(Number);const start=zonedDate({year:Number(parts.year),month:Number(parts.month)-1,day:Number(parts.day),hour,minute},tz);return start&&start>now?{kind:"pickup",start,title:"PICK-UP HÔTEL",detail:lay.code+" · "+cityName(lay.code),airport:lay.code}:null;}).filter(Boolean).sort((a,b)=>a.start-b.start)[0]||null;
 const eventCandidates=[upcomingActivity?{kind:"activity",start:upcomingActivity.start,title:activityLabel(upcomingActivity),detail:upcomingActivity.title||activityLabel(upcomingActivity),airport:"DXB"}:null,upcomingPickup,{kind:"flight",start:next.start,title:"Départ "+next.number,detail:next.origin+" → "+next.destination,airport:next.origin}].filter(Boolean).sort((a,b)=>a.start-b.start);
 const homeEvent=active?{kind:"flight",start:active.start,title:"VOL EN COURS",detail:active.number+" · "+active.origin+" → "+active.destination,airport:active.origin}:eventCandidates[0];
 const homeEventStart=homeEvent.start,homeEventTitle=homeEvent.title,homeEventDetail=homeEvent.detail;
 const homeEventHTML=`<section class="home-event-card ${homeEvent.kind==="activity"?"home-event-activity":homeEvent.kind==="pickup"?"home-event-pickup":"home-event-flight"}"><div><div class="home-event-eyebrow">PROCHAIN ÉVÉNEMENT IMPORTANT</div><strong class="home-event-title">${safeVal(homeEventTitle)}</strong><span class="home-event-detail">${safeVal(homeEventDetail)} · ${airportTime(homeEventStart,homeEvent.airport,{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false})}</span></div><strong class="home-event-countdown" id="homeEventCountdown" data-start="${homeEventStart.getTime()}">${homeEventCountdownText(homeEventStart.getTime())}</strong></section>`;
 const homeHTML=`${homeEventHTML}${heroHTML}<section class="card"><div class="label">PROCHAIN VOL</div><div class="flight-heading"><div><div class="flightno">${next.number}</div><div class="route home-next-route">${airportRouteMarkup([next.origin,next.destination])}</div><div class="destination-time-difference">${destinationOffsetText(next.destination,next.start)}</div></div>${weatherHTML(next.destination)}</div><div class="divider"></div><div class="grid"><div><div class="small">DÉPART · ${next.origin}</div><b class="schedule-datetime"><span class="schedule-date">${airportTime(next.start,next.origin,{day:"2-digit",month:"short",year:"numeric"})}</span><span class="schedule-time">${airportTime(next.start,next.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</span></b><div class="small">HEURE À DUBAÏ · ${airportTime(next.start,"DXB",{hour:"2-digit",minute:"2-digit",hour12:false})}</div></div><div><div class="small">ARRIVÉE · ${next.destination}</div><b class="schedule-datetime"><span class="schedule-date">${airportTime(next.end,next.destination,{day:"2-digit",month:"short",year:"numeric"})}</span><span class="schedule-time">${airportTime(next.end,next.destination,{hour:"2-digit",minute:"2-digit",hour12:false})}</span></b><div class="small">HEURE À DUBAÏ · ${airportTime(next.end,"DXB",{hour:"2-digit",minute:"2-digit",hour12:false})}</div></div></div><div class="home-countdowns"><div class="countdown-box report-time-box"><span class="countdown-label">REPORT TIME</span><strong class="report-time-value">${reportTime(next)}</strong><span class="time-countdown-chip" id="reportCountdown" data-countdown-target="${next.start.getTime()-(isBase(next.origin)?85:65)*60000}">${homeEventCountdownText(next.start.getTime()-(isBase(next.origin)?85:65)*60000)}</span><span class="report-time-note">${isBase(next.origin)?"Dubai · 1 h 25 avant STD":"Outstation · 1 h 05 avant STD"}</span></div>${(()=>{const activeRotation=rotations.find(g=>g.flights.includes(next));const returnFlight=activeRotation&&activeRotation.flights[activeRotation.flights.length-1];if(!returnFlight||!isBase(returnFlight.destination))return `<div class="countdown-box"><span class="countdown-label">RETOUR À DUBAI</span><strong>Retour non planifié</strong></div>`;return `<div class="countdown-box return-countdown-box"><span class="countdown-label">RETOUR À DUBAI</span><strong id="returnCountdown" data-arrival="${returnFlight.end.getTime()}">${returnCountdownText(returnFlight.end.getTime())}</strong><span class="return-arrival-label">ARRIVÉE PRÉVUE</span><b class="return-arrival-time">${airportTime(returnFlight.end,returnFlight.destination,{hour:"2-digit",minute:"2-digit",hour12:false})}</b><span class="return-arrival-date">${airportTime(returnFlight.end,returnFlight.destination,{weekday:"short",day:"2-digit",month:"short",year:"numeric"})}</span></div>`;})()}</div>${isBase(next.origin)?`<div class="home-prep"><div><span>LEAVE HOME</span><strong>${airportTime(new Date(next.start.getTime()-140*60000),next.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</strong><small class="prep-countdown-chip" id="leaveHomeCountdown" data-countdown-target="${next.start.getTime()-140*60000}">${homeEventCountdownText(next.start.getTime()-140*60000)}</small></div><div><span>BRIEFING START</span><strong>${airportTime(new Date(next.start.getTime()-83*60000),next.origin,{hour:"2-digit",minute:"2-digit",hour12:false})}</strong></div></div>`:""}</section><section class="card"><div class="label">APERÇU DES ROTATIONS</div><div class="rotation-list">${rotations.map((g,i)=>{const route=rotationRoute(g),code=route.find(c=>!isBase(c))||g.flights[0].destination;const layovers=g.flights.map((f,j)=>({lay:layoverBetween(f,g.flights[j+1]),next:g.flights[j+1]})).filter(x=>isDisplayedLayover(x.lay));return `<div class="rotation-preview-wrap"><button class="rotation-row rotation-preview rotation-preview-button" type="button" data-preview-rotation="${i}" aria-label="Afficher les vols de la rotation ${cityName(code)}"><img src="${cityPhotos[code]||""}" alt="${cityName(code)}" onerror="this.style.display='none'"><div><strong>${cityName(code)}</strong><div class="rotation-route home-preview-route">${airportRouteMarkup(route)}</div></div></button>${layovers.map((item,j)=>isHotelLayover(item.lay)?`<button class="preview-layover-link" type="button" data-preview-layover="${i}:${g.flights.indexOf(item.next)-1}">☾ ESCALE · ${cityName(item.lay.code)} · ${durationText(item.lay.ms)} · Voir hôtel</button>`:`<div class="preview-layover-link" aria-disabled="true">ESCALE · ${cityName(item.lay.code)} · ${durationText(item.lay.ms)} · Pas d’hôtel requis</div>`).join("")}</div>`}).join("")}</div><div class="metrics" style="margin-top:16px"><div class="metric"><div class="label">VOLS</div><div class="value">${visibleFlights.length}</div></div><div class="metric"><div class="label">NUITS À L’ÉTRANGER</div><div class="value">${nights}</div></div><div class="metric"><div class="label">TEMPS DE VOL</div><div class="value">${totalFlightTimeText(flights)}</div></div></div><section class="annual-flight-panel"><div class="label">HEURES DE VOL</div><div class="annual-flight-stats"><div><span class="hours-stat-icon">▦</span><span>HEURES · ANNÉE</span><strong id="yearFlightTotal">Calcul en cours…</strong><small>Depuis le 1er janvier · Dubai</small></div><div><span class="hours-stat-icon">◴</span><span>HEURES · 365 JOURS</span><strong id="rollingFlightTotal">Calcul en cours…</strong><small>Période glissante exacte</small></div></div></section></section>`;
 content.innerHTML=`<nav class="efp-tabs" role="tablist" aria-label="Navigation principale"><button class="efp-tab is-active" data-tab="home" role="tab" aria-selected="true"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5 12 3.8l8.5 6.7"/><path d="M5.5 9.5v10h13v-10M9.5 19.5v-6h5v6"/></svg></span>Accueil</button><button class="efp-tab" data-tab="flights" role="tab" aria-selected="false"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16.5" rx="2.5"/><path d="M3.5 9h17M8 2.8v3M16 2.8v3M8 13h2M14 13h2M8 16.5h2M14 16.5h2"/></svg></span>Mes vols</button><button class="efp-tab" data-tab="stops" role="tab" aria-selected="false"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.3"/></svg></span>Escales</button><button class="efp-tab" data-tab="globe" role="tab" aria-selected="false"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.5 12h17M12 3c2.5 2.5 3.5 5.5 3.5 9S14.5 18.5 12 21M12 3C9.5 5.5 8.5 8.5 8.5 12s1 6.5 3.5 9"/></svg></span>Globe</button><button class="efp-tab" data-tab="search" role="tab" aria-selected="false"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg></span>Recherche</button><button class="efp-tab" data-tab="profile" role="tab" aria-selected="false"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.7-3.5 3.3-5.3 7.5-5.3s6.8 1.8 7.5 5.3"/></svg></span>Profil</button></nav><section class="efp-panel is-active" data-panel="home">${homeHTML}</section><section class="efp-panel" data-panel="flights"><div id="flightCalendar"></div><section class="card"><div class="label">ROTATIONS · ${rotations.length}</div>${rotationHTML}</section></section><section class="efp-panel" data-panel="stops"><section class="card"><div class="label">ESCALES · ${layovers.length}</div>${layoverHTML}</section><section class="card"><div class="label">DESTINATIONS</div><div class="destination-list">${destinationHTML}</div></section></section><section class="efp-panel" data-panel="globe"><div class="card"><div class="label">GLOBE · VOLS</div><div class="small">Globe interactif et suivi ADS-B.</div></div></section><section class="efp-panel" data-panel="search"><section class="card city-search-card"><div class="label">RECHERCHE · CATALOGUE HÔTELIER A2</div><h2 class="city-search-title">Trouver un hôtel</h2><p class="city-search-copy">Recherche un aéroport enregistré dans le catalogue A2 (148 entrées) par code IATA, ville ou pays. Ouvre directement sa fiche hôtel et ses indemnités.</p><input id="citySearchInput" type="search" autocomplete="off" placeholder="Ex. ADL, Adelaide, Australia" aria-label="Rechercher un aéroport dans le catalogue hôtelier A2"><div id="citySearchResults" class="city-search-results"></div></section></section><section class="efp-panel" data-panel="profile"><section class="card"><div class="label">PROFIL · STATISTIQUES</div><div class="annual-flight-stats profile-hours-stats"><div><span class="hours-stat-icon">▦</span><span>HEURES · ANNÉE</span><strong id="profileYearTotal">Calcul en cours…</strong><small>Depuis le 1er janvier · Dubai</small></div><div><span class="hours-stat-icon">◴</span><span>HEURES · 365 JOURS</span><strong id="profileRollingTotal">Calcul en cours…</strong><small>Période glissante exacte</small></div></div><div class="profile-stat-grid"><div class="profile-stat"><span>SECTEURS AFFICHÉS</span><strong>${visibleFlights.length}</strong></div><div class="profile-stat"><span>ROTATIONS</span><strong>${rotations.length}</strong></div></div><div class="actions"><button type="button" class="secondary" data-tab="finance">Ouvrir les finances</button></div></section></section><section class="efp-panel" data-panel="finance">${financePanelHTML()}</section>`;
 content.querySelectorAll("[data-tab]").forEach(btn=>btn.addEventListener("click",()=>selectAppTab(btn.dataset.tab)));
  bindFinancePanel();
 calendarFlightData=visibleFlights.slice();calendarRotationGroups=rotations;bindCalendar();bindHotelCatalogSearch();
 if(homeEventInterval)clearInterval(homeEventInterval);updateHomeEventCountdown();homeEventInterval=setInterval(updateHomeEventCountdown,60000);
 content.querySelectorAll("[data-rotation-index]").forEach(el=>{const open=()=>openRotation(rotations[Number(el.dataset.rotationIndex)]);el.addEventListener("click",open);el.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open();}})});
 content.querySelector("[data-home-rotation]")?.addEventListener("click",()=>{if(heroRotation)openRotation(heroRotation);});
  content.querySelectorAll("[data-preview-rotation]").forEach(el=>el.addEventListener("click",()=>{const i=Number(el.dataset.previewRotation);const tab=content.querySelector('[data-tab="flights"]');if(tab)tab.click();if(rotations[i])openRotation(rotations[i]);}));
 content.querySelectorAll("[data-preview-layover]").forEach(el=>el.addEventListener("click",()=>{const [rotationIndex,layoverIndex]=el.dataset.previewLayover.split(":").map(Number);const g=rotations[rotationIndex];if(!g)return;const tab=content.querySelector('[data-tab="flights"]');if(tab)tab.click();openRotation(g);const f=g.flights[layoverIndex],nextFlight=g.flights[layoverIndex+1],lay=layoverBetween(f,nextFlight);if(lay)setTimeout(()=>openLayover(lay,nextFlight),80);}));
 content.querySelectorAll("[data-escale-index]").forEach(el=>el.addEventListener("click",()=>{const item=layovers[Number(el.dataset.escaleIndex)];if(item)openLayover(item.lay,item.next);}));
 startAdsbTracking(active);
 (async()=>{await loadFlightHistory();updateFlightHourDisplays();})();
 if(active)startLandingCountdown();
 if(returnCountdownInterval)clearInterval(returnCountdownInterval);
 updateReturnCountdown();
 returnCountdownInterval=setInterval(updateReturnCountdown,60000);
 startWeatherUpdates();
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
      airportDB[v.iata.toUpperCase()]={
        tz:v.tz,
        lat:Number(v.lat),
        lng:Number(v.lon),
        country:v.country || "",
        isoCountry:v.iso_country || "",
        city:v.city || "",
        name:v.name || ""
      };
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

  const globeSection=$("#globeSection");
  if (globeSection) globeSection.style.display="none";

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

  if (weatherInterval) {
    clearInterval(weatherInterval);
    weatherInterval=null;
  }

  if (globeUpdateInterval) {
    clearInterval(globeUpdateInterval);
    globeUpdateInterval=null;
  }

  globeFlights=[];
  globeFocusKey=null;

  showLogin("Déconnecté.");
}

// =====================================================
// PRIVATE ROSTER ACCESS
// =====================================================

async function getUserRole(userId) {
  // The roster owner is the Admin; roster_access is reserved for viewers.
  const {data:roster,error:rosterError}=await sb
    .from("rosters")
    .select("owner_id")
    .eq("id",ROSTER_ID)
    .single();

  if (rosterError) throw rosterError;
  if (roster.owner_id === userId) return "admin";

  const {data,error}=await sb
    .from("roster_access")
    .select("role")
    .eq("roster_id",ROSTER_ID)
    .eq("user_id",userId)
    .single();

  if (error) throw error;
  if (data.role !== "viewer") throw new Error("Rôle d'accès non autorisé.");

  return data.role;
}

// =====================================================
// AUTOMATIC REALTIME SYNCHRONIZATION
// =====================================================

function subscribeToRosterChanges() {
  if(rosterChannel){sb.removeChannel(rosterChannel);rosterChannel=null;}
  const refresh=async()=>{
    if(!currentUser)return;
    $('#status').textContent='Mise à jour des données V4.9…';
    await loadSharedRoster();
  };
  rosterChannel=sb.channel('titou-v49-live-sync')
    .on('postgres_changes',{event:'*',schema:'public',table:'flight_sectors',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'roster_imports',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'flight_rotations',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'layovers',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'flight_sector_history',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'flight_hotel_profiles',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'allowances',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'expenses',filter:`roster_id=eq.${ROSTER_ID}`},refresh)
    .subscribe(status=>{if(status==='CHANNEL_ERROR')$('#status').textContent='Synchronisation temps réel indisponible. Utilise Actualiser.';});
}

async function fetchV49Roster(){
  const [sectorResult,rotationResult,layoverResult,historyResult]=await Promise.all([
    sb.from('flight_sectors')
      .select('id,roster_id,rotation_id,current_version,flight_number,origin,destination,scheduled_departure_utc,scheduled_arrival_utc,origin_timezone,destination_timezone,status,source_event_id,source_fingerprint,needs_admin_review')
      .eq('roster_id',ROSTER_ID)
      .in('status',['planned','completed_auto'])
      .order('scheduled_departure_utc',{ascending:true}),
    sb.from('flight_rotations')
      .select('id,roster_id,sequence_no,departure_base,started_at,ended_at,return_base,status,version,merged_into_rotation_id')
      .eq('roster_id',ROSTER_ID)
      .neq('status','merged')
      .order('sequence_no',{ascending:true}),
    sb.from('layovers')
      .select('id,roster_id,airport_code,flight_number,from_sector_id,to_sector_id,arrival_at,departure_at')
      .eq('roster_id',ROSTER_ID)
      .order('arrival_at',{ascending:true}),
    sb.from('flight_sector_history')
      .select('id,roster_id,source_fingerprint,flight_number,origin,destination,scheduled_departure_utc,scheduled_arrival_utc,origin_timezone,destination_timezone')
      .eq('roster_id',ROSTER_ID)
      .gte('scheduled_departure_utc',new Date(Date.now()-365*24*60*60*1000).toISOString())
      .lte('scheduled_arrival_utc',new Date().toISOString())
      .order('scheduled_departure_utc',{ascending:true})
  ]);
  if(sectorResult.error)throw sectorResult.error;
  if(rotationResult.error)throw rotationResult.error;
  if(layoverResult.error)throw layoverResult.error;
  if(historyResult.error)throw historyResult.error;
  currentSectorRows=sectorResult.data||[];
  currentHistoricalSectorRows=historyResult.data||[];
  currentRotationRows=rotationResult.data||[];
  currentLayoverRows=layoverResult.data||[];
  const rotationsById=new Map(currentRotationRows.map(r=>[r.id,r]));
  return currentSectorRows.map(row=>{
    const rotation=rotationsById.get(row.rotation_id);
    const start=new Date(row.scheduled_departure_utc),end=new Date(row.scheduled_arrival_utc);
    if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return null;
    return {
      id:row.id,rotationId:row.rotation_id,rotationSequence:rotation?.sequence_no??999999,
      rotationStatus:rotation?.status||'planned',number:row.flight_number,
      origin:row.origin,destination:row.destination,start,end,
      status:row.status,needsAdminReview:!!row.needs_admin_review,
      sourceEventId:row.source_event_id,sourceFingerprint:row.source_fingerprint
    };
  }).filter(Boolean);
}

async function fetchRosterActivities(){
 const {data:latestImport,error:importError}=await sb.from('roster_imports').select('id').eq('roster_id',ROSTER_ID).eq('status','applied').order('started_at',{ascending:false}).limit(1).maybeSingle();
 if(importError)throw importError;if(!latestImport?.id)return [];
 const {data,error}=await sb.from('roster_import_staging').select('event_type,classification_status,raw_payload,normalized_payload,source_event_id').eq('import_id',latestImport.id).eq('classification_status','accepted').neq('event_type','flight');
 if(error)throw error;
 return (data||[]).map(row=>{const raw=row.raw_payload||{},norm=row.normalized_payload||{},start=new Date(raw.event_start_utc||raw.start_utc||""),end=new Date(raw.event_end_utc||raw.end_utc||"");if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)return null;const sourceTitle=String(raw.title||raw.summary||raw.subject||norm.title||"").trim(),isUntitled=!sourceTitle,type=isUntitled?"day_off":(norm.activity_type||row.event_type),title=isUntitled?"OFF":sourceTitle,dayKeys=[];let cursor=calendarKey(start),guard=0,dayCount=Math.max(1,Math.round((end.getTime()-start.getTime())/86400000));while(guard++<Math.min(dayCount,70)){dayKeys.push(cursor);const [yy,mm,dd]=cursor.split("-").map(Number);cursor=calendarKey(new Date(Date.UTC(yy,mm-1,dd+1,8)));}return {id:row.source_event_id,type,title,location:raw.location||"",start,end,dayKeys};}).filter(Boolean);
}
async function loadSharedRoster(){
  if(!currentUser)return;
  $('#status').textContent='Chargement des rotations et secteurs V4.9…';
  try{
    const flights=await fetchV49Roster();
    try{calendarActivityData=await fetchRosterActivities();}catch(activityError){console.warn('Activités roster indisponibles :',activityError);calendarActivityData=[];}
    const allowanceResult=await sb.from('allowances').select('id,rotation_id,sector_id,allowance_type,destination,local_service_date,period_start_utc,period_end_utc,duration_minutes,rate_aed,amount_aed,calculation_status,calculation_data,original_amount,original_currency,exchange_rate_id,created_at').eq('roster_id',ROSTER_ID).order('local_service_date',{ascending:false});
    if(allowanceResult.error)throw allowanceResult.error;
    currentAllowanceRows=allowanceResult.data||[];
    await loadHotelData();
    if(!flights.length){
      $('#content').innerHTML='<div class="empty">Aucun secteur actif dans le roster Staging. Lance la synchronisation CrewPulse depuis Scriptable puis actualise.</div>';
      const globeSection=$('#globeSection');if(globeSection)globeSection.style.display='none';
      $('#status').textContent='Connecté à Supabase Staging · aucun secteur actif.';
      return;
    }
    render(flights);
    const reviewCount=flights.filter(f=>f.needsAdminReview).length;
    $('#status').textContent=`V4.9 Staging synchronisé · ${flights.length} secteur(s) actif(s) · ${currentRotationRows.length} rotation(s) · ${currentLayoverRows.length} escale(s)${reviewCount?` · ${reviewCount} secteur(s) à vérifier par Admin`:''}.`;
  }catch(err){
    console.error('Erreur de chargement V4.9:',err);
    $('#status').textContent='Erreur de synchronisation V4.9 : '+err.message;
    $('#content').innerHTML='<div class="empty">Impossible de charger les données V4.9 depuis Supabase. Vérifie la connexion et les droits du compte.</div>';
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

      if (weatherInterval) {
        clearInterval(weatherInterval);
        weatherInterval=null;
      }

      if (globeUpdateInterval) {
        clearInterval(globeUpdateInterval);
        globeUpdateInterval=null;
      }

      currentUser=null;
      currentRole=null;
      globeFlights=[];
      globeFocusKey=null;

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

// =====================================================
// CLEAR ROSTER - ADMIN ONLY
// =====================================================

$('#manageHotels').addEventListener('click',openHotelManager);

$('#clear').addEventListener('click',async()=>{
  if(currentRole!=='admin')return;
  if(!confirm('Réinitialiser uniquement l’affichage local ? Les données Supabase ne seront pas supprimées.'))return;
  if(countdownInterval){clearInterval(countdownInterval);countdownInterval=null;}
  if(weatherInterval){clearInterval(weatherInterval);weatherInterval=null;}
  if(globeUpdateInterval){clearInterval(globeUpdateInterval);globeUpdateInterval=null;}
  globeFlights=[];globeFocusKey=null;
  await loadSharedRoster();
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
