
// =====================================================
// EMIRATES FLIGHT PLANNER
// Private Supabase Sync · Admin / Viewer
// Hotel Preparation · Dubai Time Conversion
// Landing Countdown · Flight Progress Bar
// Interactive 3D Globe · Dynamic Day / Night
// Current Flight Only · Static Route · Emirates B777
// Airport Flags · Live Airport Weather (Open-Meteo)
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

// Globe
let globeInstance = null;
let globeVols = [];
let globeUpdateInterval = null;
let globeFocusKey = null;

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

function extractVols(events) {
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

  label.textContent="ALEX";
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

  el.title="ALEX · "+d.number+" · "+d.origin+" → "+d.destination;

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

  const activeFlight=globeVols.find(f=>
    f.start.getTime()<=now &&
    f.end.getTime()>now
  );

  const airports=[];
  const arcs=[];
  const planes=[];

  globeInstance.polygonsData(
    createNightPolygon(currentDate)
  );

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

  globeVols=flights || [];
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
// RENDER VOLS
// =====================================================

function durationLabel(milliseconds) {
  const minutes=Math.max(0,Math.round(milliseconds/60000));
  const days=Math.floor(minutes/1440);
  const hours=Math.floor((minutes%1440)/60);
  const mins=minutes%60;
  if (days) return `${days} j ${hours} h`;
  if (hours) return `${hours} h ${mins} min`;
  return `${mins} min`;
}

function localNightCount(start,end,airport) {
  // Une nuit est comptabilisée par tranche complète de 20 h sur place.
  const elapsed=Math.max(0,end-start);
  return Math.floor(elapsed/(20*60*60*1000));
}


const LAYOVER_DETAILS_KEY="efp_layover_details_v1";
function readLayoverDetails(key) {
  try { return JSON.parse(localStorage.getItem(LAYOVER_DETAILS_KEY)||"{}")[key]||{}; }
  catch(_) { return {}; }
}
function layoverKey(stay) {
  return `${stay.airport}_${new Date(stay.start).toISOString().slice(0,10)}`;
}
function layoverDetailsCard(stay) {
  const key=layoverKey(stay), d=readLayoverDetails(key);
  const esc=v=>String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  return `<button type="button" class="layover-detail-trigger" data-layover-key="${key}" data-layover-airport="${stay.airport}">
    <span><strong>☾ SÉJOUR À ${stay.airport}</strong><small>${durationLabel(stay.gap)} sur place · ${stay.nights} nuit(s)</small></span><b>Hôtel & transport　›</b>
  </button>`;
}
function showLayoverEditor(key,airport) {
  const d=readLayoverDetails(key);
  const overlay=document.createElement("div");
  overlay.className="layover-modal-backdrop";
  overlay.innerHTML=`<section class="layover-modal" role="dialog" aria-modal="true" aria-label="Détails du séjour à ${airport}">
    <button type="button" class="layover-modal-close" aria-label="Fermer">×</button>
    <div class="label">DÉTAILS DU SÉJOUR · ${airport}</div>
    <label>Hôtel<input name="hotel" value="${escapeLayoverValue(d.hotel)}" placeholder="Nom de l'hôtel"></label>
    <label>Adresse<input name="address" value="${escapeLayoverValue(d.address)}" placeholder="Adresse de l'hôtel"></label>
    <label>Téléphone<input name="phone" value="${escapeLayoverValue(d.phone)}" placeholder="Téléphone"></label>
    <div class="layover-modal-grid">
      <label>Wake-up call<input name="wake" type="time" value="${escapeLayoverValue(d.wake)}"></label>
      <label>Pick-up time<input name="pickup" type="time" value="${escapeLayoverValue(d.pickup)}"></label>
    </div>
    <label>Lieu du pick-up<input name="pickupLocation" value="${escapeLayoverValue(d.pickupLocation)}" placeholder="Lobby, réception…"></label>
    <label>Notes<textarea name="notes" rows="3" placeholder="Informations complémentaires">${escapeLayoverValue(d.notes)}</textarea></label>
    <button type="button" class="layover-save">Enregistrer</button>
  </section>`;
  const close=()=>overlay.remove();
  overlay.querySelector(".layover-modal-close").addEventListener("click",close);
  overlay.addEventListener("click",e=>{if(e.target===overlay)close();});
  overlay.querySelector(".layover-save").addEventListener("click",()=>{
    const obj={};
    overlay.querySelectorAll("input,textarea").forEach(el=>obj[el.name]=el.value.trim());
    let all={}; try{all=JSON.parse(localStorage.getItem(LAYOVER_DETAILS_KEY)||"{}");}catch(_){}
    all[key]=obj; localStorage.setItem(LAYOVER_DETAILS_KEY,JSON.stringify(all)); close();
  });
  document.body.appendChild(overlay);
}
function escapeLayoverValue(v) {
  return String(v||"").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

function renderRosterViews(flights,dateOpts,timeOpts) {
  const layovers=[];
  const turnarounds=[];
  for(let i=0;i<flights.length-1;i++) {
    const current=flights[i], next=flights[i+1];
    const gap=next.start-current.end;
    const airport=String(current.destination||"").trim().toUpperCase();
    const nextAirport=String(next.origin||"").trim().toUpperCase();
    if(gap<=0 || airport!==nextAirport || airport==="DXB") continue;
    const stay={airport,start:current.end,end:next.start,gap,fromFlight:current,toFlight:next};
    if(gap<10*60*60*1000) turnarounds.push(stay);
    else layovers.push({...stay,nights:localNightCount(current.end,next.start,airport)});
  }

  const totalAirMs=flights.reduce((sum,f)=>sum+(f.end-f.start),0);
  const totalNights=layovers.reduce((sum,s)=>sum+s.nights,0);
  const now=Date.now();
  const nextDubaiArrival=flights
    .filter(f=>String(f.destination||"").trim().toUpperCase()==="DXB" && f.end>now)
    .sort((a,b)=>a.end-b.end)[0];
  const returnToDubaiLabel=nextDubaiArrival
    ? durationLabel(nextDubaiArrival.end-now)
    : "Non planifié";
  // Regrouper les secteurs en rotations : une rotation part de DXB
  // et se termine au prochain retour à DXB (secteurs intermédiaires inclus).
  const rotations=[];
  let activeRotation=null;
  flights.forEach(flight=>{
    const origin=String(flight.origin||"").trim().toUpperCase();
    const destination=String(flight.destination||"").trim().toUpperCase();
    if(!activeRotation) activeRotation={codes:[origin],flights:[]};
    if(activeRotation.codes[activeRotation.codes.length-1]!==origin) activeRotation.codes.push(origin);
    activeRotation.codes.push(destination);
    activeRotation.flights.push(flight);
    if(destination==="DXB") {
      rotations.push(activeRotation);
      activeRotation=null;
    }
  });
  if(activeRotation && activeRotation.flights.length) rotations.push(activeRotation);
  const routeHTML=rotations.map((rotation,index)=>`
    <div class="rotation-route-row">
      <span class="rotation-number">${String(index+1).padStart(2,"0")}</span>
      <span class="rotation-codes">${rotation.codes.map((code,i)=>`${i?'<span class="route-arrow">→</span> ':''}<strong>${code}</strong>`).join(" ")}
      ${rotation.flights.some(f=>f.destination==="DXB" && f===nextDubaiArrival)?`<small class="rotation-return">Retour à Dubai dans ${returnToDubaiLabel} · arrivée ${airportTime(nextDubaiArrival.end,"DXB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hour12:false})}</small>`:""}</span>
    </div>`).join("");

  const interstitials=new Map();
  [...layovers.map(s=>({...s,kind:"layover"})),...turnarounds.map(s=>({...s,kind:"turnaround"}))]
    .forEach(s=>interstitials.set(s.fromFlight,s));

  const rosterHTML=flights.map((flight,index)=>{
    const stay=interstitials.get(flight);
    const stayHTML=stay ? `<div class="roster-stay ${stay.kind}">
      <strong>${stay.kind==="turnaround"?"↻ TURNAROUND":"☾ LAYOVER"} · ${stay.airport}</strong>
      <span>${durationLabel(stay.gap)} au sol${stay.kind==="layover"&&stay.nights?` · ${stay.nights} nuit(s)`:stay.kind==="turnaround"?" · moins de 10 h":""}</span>
    </div>` : "";
    return `<article class="roster-flight">
      <div class="roster-index">${String(index+1).padStart(2,"0")}</div>
      <div class="roster-main">
        <div class="roster-flight-top"><strong>${flight.number}</strong><span>${airportTime(flight.start,flight.origin,dateOpts)}</span></div>
        <div class="roster-route">${flight.origin} <span>→</span> ${flight.destination}</div>
        <div class="roster-times">${airportTime(flight.start,flight.origin,timeOpts)} – ${airportTime(flight.end,flight.destination,timeOpts)}</div>
        ${stayHTML}
      </div>
      <div class="roster-duration">${durationLabel(flight.end-flight.start)}</div>
    </article>`;
  }).join("");

  const layoverHTML=layovers.length ? layovers.map((stay,index)=>`
    <article class="layover-card">
      <div class="layover-card-heading">
        <div><div class="label">ESCALE ${index+1}</div><div class="layover-airport">${stay.airport}</div></div>
        <div class="layover-nights">${stay.nights} nuit${stay.nights===1?"":"s"}</div>
      </div>
      <div class="meta">Arrivée : ${airportTime(stay.start,stay.airport,{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})}</div>
      <div class="meta">Prochain départ : ${airportTime(stay.end,stay.airport,{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})}</div>
      <div class="layover-duration">${durationLabel(stay.gap)} sur place</div>
      ${weatherHTML(stay.airport)}
      ${layoverDetailsCard(stay)}
    </article>
  `).join("") : '<div class="empty">Aucune escale identifiable entre les vols importés.</div>';

  const turnaroundHTML=turnarounds.length ? `<section class="turnaround-summary">
    <div class="label">ROTATIONS RAPIDES · MOINS DE 10 H</div>
    ${turnarounds.map(s=>`<div class="turnaround-row"><strong>${s.airport}</strong><span>${durationLabel(s.gap)} au sol</span><span>${s.fromFlight.number} → ${s.toFlight.number}</span></div>`).join("")}
  </section>` : "";

  return `
    <nav class="planner-tabs" aria-label="Navigation du planning">
      <button type="button" class="planner-tab is-active" data-planner-tab="dashboard">Accueil</button>
      <button type="button" class="planner-tab" data-planner-tab="roster">Mes vols <span>${flights.length}</span></button>
      <button type="button" class="planner-tab" data-planner-tab="layovers">Escales <span>${layovers.length}</span></button>
    </nav>
    <section class="planner-panel" data-planner-panel="dashboard">__DASHBOARD_CONTENT__</section>
    <section class="planner-panel" data-planner-panel="roster" hidden>
      <div class="section-heading"><div class="label">PROGRAMME À VENIR</div><div class="meta">${flights.length} secteur(s) synchronisé(s)</div></div>
      ${rosterHTML || '<div class="empty">Aucun vol disponible.</div>'}
    </section>
    <section class="planner-panel" data-planner-panel="layovers" hidden>
      <div class="section-heading"><div class="label">APERÇU DE LA ROTATION</div><div class="meta">${layovers.length} escale(s) · ${turnarounds.length} turnaround(s)</div></div>
      <div class="rotation-route">${routeHTML}</div>
      <div class="rotation-stats">
        <div><span>VOLS</span><strong>${flights.length}</strong></div>
        <div><span>NUITS À L’ÉTRANGER</span><strong>${totalNights}</strong></div>
        <div><span>TEMPS DE VOL</span><strong>${durationLabel(totalAirMs)}</strong></div>
      </div>
      ${layoverHTML}
    </section>
  `;
}

function bindPlannerTabs() {
  const tabs=[...document.querySelectorAll("[data-planner-tab]")];
  const panels=[...document.querySelectorAll("[data-planner-panel]")];
  tabs.forEach(tab=>tab.addEventListener("click",()=>{
    const target=tab.dataset.plannerTab;
    tabs.forEach(item=>item.classList.toggle("is-active",item===tab));
    panels.forEach(panel=>panel.hidden=panel.dataset.plannerPanel!==target);
    if (target!=="dashboard") {
      if (countdownInterval) { clearInterval(countdownInterval); countdownInterval=null; }
      if (weatherInterval) { clearInterval(weatherInterval); weatherInterval=null; }
      if (target==="layovers") startWeatherUpdates();
    } else {
      const bar=document.getElementById("flightProgressBar");
      if (bar) startLandingCountdown();
      startWeatherUpdates();
    }
  }));
}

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
        <div class="label">RETOUR À DUBAI DANS</div>

        <div class="flight-heading">
          <div>
            <div class="flightno">${ret.number}</div>
            <div class="route">${ret.origin} → DXB</div>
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

    `
    : `
      <section class="card return">
        <div class="label">RETOUR À DUBAI DANS</div>
        <div class="meta">
          Aucun retour DXB correspondant trouvé dans les événements importés.
        </div>
      </section>
    `;

  const dashboardHTML=`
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


    ${(() => {
      const stay=flights.find(f=>f.start>=next.end && f.origin===next.destination && f.destination!==next.destination);
      if (!stay || next.destination==="DXB") return "";
      const gap=stay.start-next.end;
      if (gap<10*60*60*1000) return "";
      const obj={airport:next.destination,start:next.end,end:stay.start,gap,nights:localNightCount(next.end,stay.start,next.destination)};
      return `<section class="card home-layover"><div class="label">SÉJOUR À ${obj.airport}</div><div class="home-layover-duration">${durationLabel(gap)} sur place · ${obj.nights} nuit(s)</div>${layoverDetailsCard(obj)}</section>`;
    })()}

    ${returnHTML}
  `;

  content.innerHTML=renderRosterViews(flights,dateOpts,timeOpts).replace("__DASHBOARD_CONTENT__",dashboardHTML);
  bindPlannerTabs();
  document.querySelectorAll("[data-layover-key]").forEach(el=>{
    el.addEventListener("click",()=>showLayoverEditor(el.dataset.layoverKey,el.dataset.layoverAirport));
  });

  if (active) {
    startLandingCountdown();
  }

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

  const flights=extractVols(parseICS(raw));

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
        isoCountry:v.iso_country || ""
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

  globeVols=[];
  globeFocusKey=null;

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

    const globeSection=$("#globeSection");
    if (globeSection) globeSection.style.display="none";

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
      globeVols=[];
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
    const flights=extractVols(parseICS(raw));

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

    if (weatherInterval) {
      clearInterval(weatherInterval);
      weatherInterval=null;
    }

    if (globeUpdateInterval) {
      clearInterval(globeUpdateInterval);
      globeUpdateInterval=null;
    }

    globeVols=[];
    globeFocusKey=null;

    if (globeInstance) updateGlobe();

    const globeSection=$("#globeSection");
    if (globeSection) globeSection.style.display="none";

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
