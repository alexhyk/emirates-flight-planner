
/*
 * TITOU FINDER V4.9.5 — SCRIPTABLE STAGING INTEGRATED
 * Fusion V2 (Supabase Auth + Keychain) et V3 (CrewPulse + UTC).
 * Manual run, preview and explicit confirmation.
 * Writes only through import_roster_atomic_with_reconciliation.
 * Does not replace rosters.payload.ics.
 */

const SCRIPT_VERSION = "4.9.5.1-history-365d-timezones";
const SUPABASE_URL = "https://fbcuuzacxofipqaopvly.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_D02dijbqalPmSDgBmEpH3Q_BLuLKYwW";
const ROSTER_ID = "4703f245-1873-4e9d-8642-4f1dd8b3c549";
const CALENDAR_NAME = "Emirates";
const KEYCHAIN_KEY = "efp_v2_supabase_session";
const BUSINESS_TIME_ZONE = "Asia/Dubai";
const LOOKBACK_DAYS = 365;
const LOOKAHEAD_DAYS = 50;

// Embedded CrewPulse parser and timezone conversion routines adapted from V3.


// --- Embedded CrewPulse parser (no importModule dependency) ---
(function (root) {
  'use strict';

  const MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
  };

  const AIRPORT_LINE = /^([A-Z]{3})\s*-\s*(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*$/;
  const FLIGHT_LINE = /^\d{1,5}[A-Z]?$/;
  const CREWPULSE_META = /^Added on current date\s+(.+)$/i;

  function parseAirportLine(line) {
    const m = line.trim().match(AIRPORT_LINE);
    if (!m) return null;
    const month = MONTHS[m[3].toLowerCase()];
    const day = Number(m[2]);
    const year = Number(m[4]);
    const hour = Number(m[5]);
    const minute = Number(m[6]);
    if (!month || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
    return {
      airport: m[1],
      localDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      localTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      localDateTime: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    };
  }

  function parseCrewPulseText(input, eventTitle) {
    const sourceText = String(input || '').replace(/\r\n?/g, '\n');
    const lines = sourceText.split('\n').map(s => s.trim()).filter(Boolean);
    const result = {
      kind: 'unknown',
      sectors: [],
      crew: [],
      metadata: { addedOnText: null, sourceMarker: /@CrewPulse/i.test(sourceText) ? 'CrewPulse' : null },
      warnings: [],
      sourceText
    };

    if (!lines.length) {
      result.warnings.push('empty_event');
      return result;
    }

    // Classify known CrewPulse activities using both Apple Calendar title
    // and Details/notes. These are activities, never flight sectors.
    const title = String(eventTitle || '').trim();
    const classificationText = `${title}\n${sourceText}`.toUpperCase();
    const activityRules = [
      { type: 'vacation', pattern: /\bVACATION\b/ },
      { type: 'to_be_advised', pattern: /\bTO\s+BE\s+ADV(?:I)?S(?:E)?D\b/ },
      { type: 'day_off', pattern: /\bDAY\s+OFF\b/ },
      { type: 'reserve', pattern: /\bRESERVE\b/ }
    ];
    const matchedActivity = activityRules.find(rule => rule.pattern.test(classificationText));
    if (matchedActivity) {
      result.kind = 'non_flight';
      result.activityType = matchedActivity.type;
    }

    let currentFlight = null;
    const routePoints = [];
    for (const line of lines) {
      const airportPoint = parseAirportLine(line);
      if (airportPoint) {
        routePoints.push({ ...airportPoint, flightNumber: currentFlight });
        continue;
      }
      if (FLIGHT_LINE.test(line)) {
        currentFlight = line;
        continue;
      }
      const crewMatch = line.match(/^(CA|FO)\s*$/i);
      if (crewMatch) {
        result._crewRole = crewMatch[1].toUpperCase();
        continue;
      }
      const crewName = line.match(/^(.+?)\s*\((\d{4,})\)\s*$/);
      if (crewName && result._crewRole) {
        result.crew.push({ role: result._crewRole, displayName: crewName[1].trim() });
        result._crewRole = null;
        continue;
      }
      const added = line.match(CREWPULSE_META);
      if (added) {
        result.metadata.addedOnText = added[1].trim();
      }
    }
    delete result._crewRole;

    // User-confirmed calendar rule: the remaining CrewPulse formats in the
    // current Emirates calendar are reserve days. If a CrewPulse block has
    // no flight sectors and no more specific activity label, classify it as
    // reserve instead of leaving it as an unknown format.
    if (result.kind === 'unknown' && routePoints.length === 0 && result.metadata.sourceMarker === 'CrewPulse') {
      result.kind = 'non_flight';
      result.activityType = 'reserve';
      result.classificationReason = 'user_confirmed_remaining_crewpulse_formats_are_reserve';
    }

    if (result.kind !== 'non_flight' && routePoints.length) {
      result.kind = 'flight_event';
      if (routePoints.length % 2 !== 0) {
        result.warnings.push('unpaired_airport_line');
      }
      for (let i = 0; i + 1 < routePoints.length; i += 2) {
        const dep = routePoints[i];
        const arr = routePoints[i + 1];
        const flightNumber = dep.flightNumber || arr.flightNumber;
        if (!flightNumber) result.warnings.push(`missing_flight_number_before_sector_${result.sectors.length + 1}`);
        result.sectors.push({
          sequence: result.sectors.length + 1,
          flightNumber: flightNumber || null,
          origin: dep.airport,
          destination: arr.airport,
          departureLocal: { date: dep.localDate, time: dep.localTime, dateTime: dep.localDateTime, airport: dep.airport },
          arrivalLocal: { date: arr.localDate, time: arr.localTime, dateTime: arr.localDateTime, airport: arr.airport }
        });
      }
    } else if (result.kind !== 'non_flight') {
      result.kind = 'unknown';
      result.warnings.push('no_recognized_flight_sectors');
    }

    return result;
  }

  const api = { parseCrewPulseText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CrewPulseParserV3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

const Parser = globalThis.CrewPulseParserV3;

// --- Embedded Apple Calendar adapter (no importModule dependency) ---
/*
 * Titou Finder V4.9 — Apple Calendar / Scriptable adapter V3
 * Extracts CrewPulse payload from CalendarEvent.notes (Apple Calendar Details).
 * Pure JavaScript adapter; no Calendar or network access is performed here.
 */
(function (root) {
  'use strict';

  function normalizeText(value) {
    return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  }

  function extractCrewPulseEvent(event) {
    if (!event || typeof event !== 'object') {
      return { eligible: false, reason: 'invalid_event', title: '', sourceField: null, text: '' };
    }

    const title = normalizeText(event.title);
    // Confirmed by the user: the multi-line CrewPulse block is in Apple Calendar Details.
    // Scriptable exposes this field as CalendarEvent.notes.
    const notes = normalizeText(event.notes);

    if (!notes) {
      return { eligible: false, reason: 'missing_notes', title, sourceField: null, text: '' };
    }

    if (!/@CrewPulse\b/i.test(notes)) {
      return { eligible: false, reason: 'missing_crewpulse_marker', title, sourceField: 'notes', text: notes };
    }

    return { eligible: true, reason: null, title, sourceField: 'notes', text: notes };
  }

  const api = { extractCrewPulseEvent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.CrewPulseCalendarAdapterV3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

const CalendarAdapter = globalThis.CrewPulseCalendarAdapterV3;

// IATA → IANA airport time zones covered by this build, including roster history destinations.
const AIRPORT_TIME_ZONES = {
  DXB: "Asia/Dubai", DWC: "Asia/Dubai",
  CMN: "Africa/Casablanca", CDG: "Europe/Paris",
  BOM: "Asia/Kolkata", MXP: "Europe/Rome",
  LOS: "Africa/Lagos", EZE: "America/Argentina/Buenos_Aires",
  GIG: "America/Sao_Paulo", NRT: "Asia/Tokyo",
  BCN: "Europe/Madrid", MEX: "America/Mexico_City",
  SIN: "Asia/Singapore", SYD: "Australia/Sydney", AKL: "Pacific/Auckland",
  LHE: "Asia/Karachi", ISB: "Asia/Karachi", FRA: "Europe/Berlin",
  NLU: "America/Mexico_City", IAH: "America/Chicago",
  MAD: "Europe/Madrid", ZAZ: "Europe/Madrid",
  MLE: "Indian/Maldives", CCU: "Asia/Kolkata",
  CPT: "Africa/Johannesburg",
  JNB: "Africa/Johannesburg", NBO: "Africa/Nairobi",
  DEL: "Asia/Kolkata", HAN: "Asia/Ho_Chi_Minh",
  GVA: "Europe/Zurich", DAC: "Asia/Dhaka",
  HKG: "Asia/Hong_Kong", KWI: "Asia/Kuwait",
  KHI: "Asia/Karachi", HYD: "Asia/Kolkata",
  DME: "Europe/Moscow", SEZ: "Indian/Mahe",
  HKT: "Asia/Bangkok", MIA: "America/New_York",
  BRU: "Europe/Brussels"
};

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const out = {};
  for (const p of parts) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

function localDateTimeToUtc(localDate, localTime, timeZone) {
  const [year, month, day] = localDate.split("-").map(Number);
  const [hour, minute] = localTime.split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0);

  // Scriptable's JavaScriptCore can expose Africa/Casablanca as UTC on some
  // runtime/time-zone database builds. Morocco is UTC+1 throughout January;
  // use this unambiguous winter offset rather than silently accepting UTC.
  if (timeZone === "Africa/Casablanca" && month === 1) {
    return { utc: new Date(target - 60 * 60 * 1000).toISOString(), status: "ok" };
  }

  const candidates = new Set();
  // Probe offsets on both sides of possible DST changes; validate exact wall-clock match.
  for (const deltaHours of [-36, -24, -12, 0, 12, 24, 36]) {
    const sample = new Date(target + deltaHours * 3600000);
    const p = zonedParts(sample, timeZone);
    const representedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const candidate = target - (representedAsUtc - sample.getTime());
    const check = zonedParts(new Date(candidate), timeZone);
    if (check.year === year && check.month === month && check.day === day &&
        check.hour === hour && check.minute === minute) candidates.add(candidate);
  }
  if (candidates.size === 0) return { utc: null, status: "nonexistent_local_time" };
  if (candidates.size > 1) return { utc: null, status: "ambiguous_local_time" };
  return { utc: new Date([...candidates][0]).toISOString(), status: "ok" };
}

function addAirportUtcConversions(parsed) {
  if (!parsed || parsed.kind !== "flight_event") return parsed;
  for (const sector of parsed.sectors) {
    for (const key of ["departureLocal", "arrivalLocal"]) {
      const point = sector[key];
      const timeZone = AIRPORT_TIME_ZONES[point.airport];
      if (!timeZone) {
        point.timeZone = null; point.utc = null;
        point.conversionStatus = "unknown_airport_time_zone";
        parsed.warnings.push(`unknown_airport_time_zone:${point.airport}`);
        continue;
      }
      point.timeZone = timeZone;
      const converted = localDateTimeToUtc(point.date, point.time, timeZone);
      point.utc = converted.utc; point.conversionStatus = converted.status;
      if (converted.status !== "ok") parsed.warnings.push(`${converted.status}:${point.airport}:${point.date}T${point.time}`);
    }
  }
  return parsed;
}

function isoDateInDubai(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = {};
  for (const part of parts) if (part.type !== "literal") values[part.type] = part.value;
  return `${values.year}-${values.month}-${values.day}`;
}

function addDaysToIsoDate(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

// Asia/Dubai is UTC+04:00. Build the actual instants for local midnight in Dubai.
function dubaiMidnightUtc(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, -4, 0, 0, 0));
}

function makeWindow(now) {
  const startDate = isoDateInDubai(now);
  const endDateInclusive = addDaysToIsoDate(startDate, LOOKAHEAD_DAYS);
  const endDateExclusive = addDaysToIsoDate(startDate, LOOKAHEAD_DAYS + 1);
  const historyStartDate = addDaysToIsoDate(startDate, -LOOKBACK_DAYS);
  return {
    startDate,
    endDateInclusive,
    historyStartDate,
    start: dubaiMidnightUtc(historyStartDate),
    endExclusive: dubaiMidnightUtc(endDateExclusive),
    rosterStart: dubaiMidnightUtc(startDate),
    rosterEndExclusive: dubaiMidnightUtc(endDateExclusive)
  };
}

function eventOverlapsWindow(event, start, endExclusive) {
  return event.startDate instanceof Date &&
    event.endDate instanceof Date &&
    event.startDate < endExclusive &&
    event.endDate > start;
}

function safeSourceId(event) {
  return event.calendarItemExternalIdentifier || event.identifier || null;
}

function normalizeCalendarEvent(event, calendarTitle) {
  const extracted = CalendarAdapter.extractCrewPulseEvent({
    title: event.title || "",
    notes: event.notes || ""
  });
  return {
    sourceId: safeSourceId(event),
    sourceCalendar: calendarTitle,
    title: event.title || "",
    notes: event.notes || "",
    location: event.location || "",
    startUtc: event.startDate.toISOString(),
    endUtc: event.endDate.toISOString(),
    crewPulseEligible: extracted.eligible,
    crewPulseReason: extracted.reason,
    parsed: extracted.eligible ? addAirportUtcConversions(Parser.parseCrewPulseText(extracted.text, extracted.title)) : null
  };
}

function summarize(events) {
  const summary = { total: events.length, crewPulse: 0, flightEvents: 0,
    nonFlight: 0, unknown: 0, sectors: 0, warnings: 0, missingSourceIds: 0 };
  for (const event of events) {
    if (!event.sourceId) summary.missingSourceIds++;
    if (!event.crewPulseEligible) continue;
    summary.crewPulse++;
    const parsed = event.parsed;
    if (parsed.kind === "flight_event") summary.flightEvents++;
    else if (parsed.kind === "non_flight") summary.nonFlight++;
    else summary.unknown++;
    summary.sectors += parsed.sectors.length;
    summary.warnings += parsed.warnings.length;
  }
  return summary;
}

function shortEventLine(event) {
  if (!event.crewPulseEligible) return `• ${event.title || "(sans titre)"} — notes CrewPulse absentes`;
  const parsed = event.parsed;
  if (parsed.kind === "flight_event") {
    const route = parsed.sectors.map(s => `${s.origin}-${s.destination}`).join(" / ");
    return `• ${event.title || "Vol"} — ${parsed.sectors.length} secteur(s) : ${route}`;
  }
  if (parsed.kind === "non_flight") return `• ${event.title || parsed.activityType} — activité ${parsed.activityType}`;
  return `• ${event.title || "Événement"} — format à examiner`;
}



// --- Stable deterministic identifiers (no platform-specific crypto dependency) ---
function stableHash(value) {
  const input = String(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

function eventSourceId(event) {
  const value = event.sourceId || event.identifier || event.calendarItemExternalIdentifier;
  if (!value) {
    throw new Error("Identifiant Apple Calendar manquant pour l'événement : " + (event.title || "(sans titre)"));
  }
  return String(value).replace(/[\r\n]/g, "");
}

function eventRawPayload(event, sourceId, calendarTitle) {
  return {
    source_system: "apple_calendar_emirates",
    source_calendar: calendarTitle,
    source_event_id: sourceId,
    title: String(event.title || ""),
    notes: String(event.notes || ""),
    location: String(event.location || ""),
    start_utc: event.startUtc,
    end_utc: event.endUtc
  };
}

function eventTypeAndNormalized(event) {
  const parsed = event.parsed;
  if (parsed && parsed.kind === "flight_event") {
    const sectors = parsed.sectors.map((sector, index) => {
      const dep = sector.departureLocal;
      const arr = sector.arrivalLocal;
      if (!dep.utc || dep.conversionStatus !== "ok" ||
          !arr.utc || arr.conversionStatus !== "ok") {
        throw new Error("Conversion UTC invalide pour " + (sector.flightNumber || "vol") +
          " " + sector.origin + "→" + sector.destination + ".");
      }
      if (!sector.flightNumber) {
        throw new Error("Numéro de vol manquant pour " + sector.origin + "→" + sector.destination + ".");
      }
      const sourceSectorId = event.sourceId + ":sector:" + String(index + 1);
      const fingerprintBasis = [
        sourceSectorId, sector.flightNumber, sector.origin, sector.destination,
        dep.utc, arr.utc, dep.timeZone, arr.timeZone
      ].join("|");
      return {
        source_sector_id: sourceSectorId,
        source_fingerprint: "cp_" + stableHash(fingerprintBasis),
        flight_number: String(sector.flightNumber),
        origin: String(sector.origin),
        destination: String(sector.destination),
        scheduled_departure_utc: dep.utc,
        scheduled_arrival_utc: arr.utc,
        origin_timezone: dep.timeZone,
        destination_timezone: arr.timeZone
      };
    });
    if (!sectors.length) throw new Error("Événement de vol sans secteur : " + event.title);
    return {
      event_type: "flight",
      normalized_payload: {
        kind: "flight_event",
        sectors,
        crew: parsed.crew || [],
        metadata: parsed.metadata || {},
        source_calendar_title: event.title || ""
      }
    };
  }

  if (parsed && parsed.kind === "non_flight") {
    const map = {
      day_off: "day_off",
      reserve: "reserve",
      to_be_advised: "to_be_advised",
      vacation: "other"
    };
    return {
      event_type: map[parsed.activityType] || "other",
      normalized_payload: {
        kind: "non_flight",
        activity_type: parsed.activityType || "other",
        classification_reason: parsed.classificationReason || null,
        metadata: parsed.metadata || {}
      }
    };
  }

  return {
    event_type: "unclassified",
    normalized_payload: {
      kind: "unclassified",
      reason: event.crewPulseEligible ? "crewPulse_format_not_recognized" : event.crewPulseReason,
      title: event.title || ""
    }
  };
}

function buildImportEnvelope(events, calendarTitle) {
  return events.map(event => {
    const sourceId = eventSourceId(event);
    event.sourceId = sourceId;
    const rawPayload = eventRawPayload(event, sourceId, calendarTitle);
    const normalized = eventTypeAndNormalized(event);
    const hashBasis = JSON.stringify({
      source_event_id: sourceId,
      raw_payload: rawPayload,
      event_type: normalized.event_type,
      normalized_payload: normalized.normalized_payload
    });
    return {
      source_event_id: sourceId,
      source_event_hash: "evt_" + stableHash(hashBasis),
      event_type: normalized.event_type,
      raw_payload: rawPayload,
      normalized_payload: normalized.normalized_payload
    };
  });
}

function summarizeEnvelope(envelope) {
  const out = {
    total: envelope.length, flight: 0, day_off: 0, reserve: 0,
    to_be_advised: 0, other: 0, unclassified: 0, sectors: 0
  };
  for (const e of envelope) {
    out[e.event_type] = (out[e.event_type] || 0) + 1;
    if (e.event_type === "flight") out.sectors += e.normalized_payload.sectors.length;
  }
  return out;
}

async function requestJson(url, method, headers, body) {
  const req = new Request(url);
  req.method = method;
  req.headers = headers || {};
  if (body !== undefined) req.body = typeof body === "string" ? body : JSON.stringify(body);
  req.timeoutInterval = 60;
  const response = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  if (status < 200 || status >= 300) {
    throw new Error("HTTP " + status + " — " + response);
  }
  if (!response) return null;
  try { return JSON.parse(response); }
  catch (_) { throw new Error("Réponse Supabase non JSON : " + response.slice(0, 1000)); }
}

async function getSession() {
  if (Keychain.contains(KEYCHAIN_KEY)) {
    try {
      const session = JSON.parse(Keychain.get(KEYCHAIN_KEY));
      if (session.access_token && session.refresh_token &&
          session.expires_at && session.expires_at > Math.floor(Date.now() / 1000) + 60) {
        return session;
      }
      if (session.refresh_token) {
        const refreshed = await requestJson(
          SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token",
          "POST",
          { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
          { refresh_token: session.refresh_token }
        );
        refreshed.expires_at = Math.floor(Date.now() / 1000) + (refreshed.expires_in || 3600);
        Keychain.set(KEYCHAIN_KEY, JSON.stringify(refreshed));
        return refreshed;
      }
    } catch (error) {
      // Token absent, expiré ou lié à l'ancien projet : nouvelle connexion requise.
    }
  }

  const alert = new Alert();
  alert.title = "Connexion Supabase Staging";
  alert.message = "Connecte-toi avec le compte Admin propriétaire du roster Staging.";
  alert.addTextField("Adresse e-mail");
  alert.addSecureTextField("Mot de passe");
  alert.addAction("Se connecter");
  alert.addCancelAction("Annuler");
  if (await alert.present() !== 0) throw new Error("Connexion annulée.");
  const email = alert.textFieldValue(0).trim();
  const password = alert.textFieldValue(1);
  if (!email || !password) throw new Error("E-mail ou mot de passe manquant.");

  const session = await requestJson(
    SUPABASE_URL + "/auth/v1/token?grant_type=password",
    "POST",
    { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    { email, password }
  );
  session.expires_at = Math.floor(Date.now() / 1000) + (session.expires_in || 3600);
  Keychain.set(KEYCHAIN_KEY, JSON.stringify(session));
  return session;
}

function makeIdempotencyKey(window, envelope) {
  return "tf494_" + stableHash(JSON.stringify({
    roster_id: ROSTER_ID,
    window_start: window.startDate,
    window_end: window.endDateInclusive,
    events: envelope
  }));
}

function formatPreview(events, envelope, window) {
  const stats = summarizeEnvelope(envelope);
  const warnings = [];
  for (const event of events) {
    if (!event.crewPulseEligible) warnings.push((event.title || "(sans titre)") + " : notes CrewPulse absentes");
    else if (event.parsed && event.parsed.kind === "unknown") warnings.push((event.title || "(sans titre)") + " : format non reconnu");
    if (event.parsed && event.parsed.warnings && event.parsed.warnings.length) {
      warnings.push((event.title || "(sans titre)") + " : " + event.parsed.warnings.join(", "));
    }
  }
  return {
    stats,
    warnings,
    text:
      "Version : " + SCRIPT_VERSION + "\n" +
      "Calendrier : " + CALENDAR_NAME + "\n" +
      "Lecture calendrier : " + window.historyStartDate + " → " + window.endDateInclusive + " (J−365 → J+50)\n" +
      "Import roster : " + window.startDate + " → " + window.endDateInclusive + "\n\n" +
      "Événements : " + stats.total + "\n" +
      "Vols : " + stats.flight + " (" + stats.sectors + " secteurs)\n" +
      "Day off : " + stats.day_off + "\n" +
      "Reserve : " + stats.reserve + "\n" +
      "To be advised : " + stats.to_be_advised + "\n" +
      "Autres activités : " + stats.other + "\n" +
      "Non classifiés : " + stats.unclassified + "\n" +
      "Avertissements : " + warnings.length + "\n\n" +
      events.slice(0, 10).map(shortEventLine).join("\n") +
      (events.length > 10 ? "\n… et " + (events.length - 10) + " autre(s)." : "") +
      "\n\nLes événements non reconnus seront conservés comme unclassified. Les secteurs de vol avec fuseau ou heure UTC invalide bloquent l'import."
  };
}

async function sync() {
  let calendars;
  try { calendars = await Calendar.forEvents(); }
  catch (error) { throw new Error("Accès aux calendriers impossible. Vérifie les autorisations Scriptable. " + error); }

  const matches = calendars.filter(c => c.title === CALENDAR_NAME);
  if (matches.length !== 1) {
    throw new Error(matches.length === 0
      ? 'Calendrier "' + CALENDAR_NAME + '" introuvable.'
      : 'Plusieurs calendriers portent le nom "' + CALENDAR_NAME + '". Import interrompu.');
  }

  const calendar = matches[0];
  const window = makeWindow(new Date());
  let rawEvents;
  try {
    rawEvents = await CalendarEvent.between(window.start, window.endExclusive, [calendar]);
  } catch (error) {
    throw new Error("Lecture du calendrier impossible : " + error);
  }

  const selected = rawEvents
    .filter(event => eventOverlapsWindow(event, window.start, window.endExclusive))
    .sort((a, b) => a.startDate - b.startDate);
  const normalizedAll = selected.map(event => normalizeCalendarEvent(event, calendar.title));
  const normalized = normalizedAll.filter(event => {
    const start = new Date(event.startUtc), end = new Date(event.endUtc);
    return start < window.rosterEndExclusive && end > window.rosterStart;
  });
  if (!normalized.length) {
    throw new Error("Aucun événement dans Emirates pour l'import roster Dubai J à J+50. Import interrompu pour protéger le roster.");
  }
  const historyCutoff = Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const historySectors = [];
  for (const event of normalizedAll) {
    if (!event.parsed || event.parsed.kind !== "flight_event") continue;
    event.parsed.sectors.forEach((sector, index) => {
      const dep = sector.departureLocal, arr = sector.arrivalLocal;
      if (!dep.utc || !arr.utc || dep.conversionStatus !== "ok" || arr.conversionStatus !== "ok") return;
      const depMs = new Date(dep.utc).getTime(), arrMs = new Date(arr.utc).getTime();
      if (depMs >= historyCutoff && arrMs <= Date.now() && arrMs > depMs) {
        const sourceEventId = event.sourceId || event.identifier || event.calendarItemExternalIdentifier;
        const fingerprint = "cp_" + stableHash([sourceEventId + ":sector:" + (index + 1), sector.flightNumber, sector.origin, sector.destination, dep.utc, arr.utc, dep.timeZone, arr.timeZone].join("|"));
        historySectors.push({
          source_fingerprint: fingerprint,
          source_event_id: String(sourceEventId || ""),
          flight_number: String(sector.flightNumber || ""),
          origin: String(sector.origin || ""), destination: String(sector.destination || ""),
          scheduled_departure_utc: dep.utc, scheduled_arrival_utc: arr.utc,
          origin_timezone: dep.timeZone, destination_timezone: arr.timeZone
        });
      }
    });
  }
  const missingIds = normalized.filter(e => !e.sourceId).length;
  if (missingIds) {
    throw new Error(missingIds + " événement(s) sans identifiant source stable. Import interrompu pour éviter les doublons.");
  }

  // Build envelope and validate all flight conversions before asking for upload.
  const envelope = buildImportEnvelope(normalized, calendar.title);
  const flightEvents = normalizedAll.filter(e => e.parsed && e.parsed.kind === "flight_event");
  const invalidFlightWarnings = [];
  for (const event of flightEvents) {
    for (const sector of event.parsed.sectors) {
      for (const point of [sector.departureLocal, sector.arrivalLocal]) {
        if (point.conversionStatus !== "ok" || !point.utc) {
          invalidFlightWarnings.push(
            (event.title || "Vol") + " — " + point.airport + " " + point.date + " " + point.time +
            " : " + (point.conversionStatus || "conversion impossible")
          );
        }
      }
      if (!sector.flightNumber) invalidFlightWarnings.push((event.title || "Vol") + " : numéro de vol manquant");
    }
  }
  if (invalidFlightWarnings.length) {
    throw new Error(
      "Import bloqué : " + invalidFlightWarnings.length + " anomalie(s) sur les secteurs de vol.\n\n" +
      invalidFlightWarnings.slice(0, 12).join("\n") +
      (invalidFlightWarnings.length > 12 ? "\n…" : "") +
      "\n\nAucune donnée envoyée. Compléter AIRPORT_TIME_ZONES ou corriger les notes CrewPulse."
    );
  }

  const preview = formatPreview(normalized, envelope, window);
  preview.text += "\nHistorique réalisé J−365 → J : " + historySectors.length + " secteur(s) détecté(s).";
  const confirm = new Alert();
  confirm.title = "Prévisualisation — Titou Finder V4.9.5";
  confirm.message = preview.text;
  confirm.addAction("Voir les heures UTC");
  confirm.addCancelAction("Annuler");
  if (await confirm.present() !== 0) return "Import annulé. Aucune donnée envoyée.";

  const detail = new Alert();
  detail.title = "Contrôle des secteurs UTC";
  const detailLines = [];
  for (const event of normalized) {
    if (!event.parsed || event.parsed.kind !== "flight_event") continue;
    detailLines.push(event.title || "Vol");
    for (const sector of event.parsed.sectors) {
      detailLines.push(
        sector.flightNumber + " : " + sector.origin + " → " + sector.destination +
        "\nDépart : " + sector.departureLocal.dateTime + " (" + sector.departureLocal.timeZone + ")" +
        "\nUTC : " + sector.departureLocal.utc +
        "\nArrivée : " + sector.arrivalLocal.dateTime + " (" + sector.arrivalLocal.timeZone + ")" +
        "\nUTC : " + sector.arrivalLocal.utc
      );
    }
    detailLines.push("");
  }
  detail.message = detailLines.join("\n").slice(0, 3800) || "Aucun secteur de vol à afficher.";
  detail.addAction("Continuer vers confirmation");
  detail.addCancelAction("Annuler");
  if (await detail.present() !== 0) return "Import annulé après contrôle UTC. Aucune donnée envoyée.";

  const finalConfirm = new Alert();
  finalConfirm.title = "Confirmer l'import V4.9.5";
  finalConfirm.message =
    "Roster Staging : " + ROSTER_ID + "\n" +
    "Événements : " + envelope.length + "\n" +
    "Secteurs roster J → J+50 : " + preview.stats.sectors + "\n" +
    "Secteurs historiques J−365 → J : " + historySectors.length + "\n" +
    "Fenêtre calendrier : " + window.historyStartDate + " → " + window.endDateInclusive + "\n" +
    "Fenêtre roster : " + window.startDate + " → " + window.endDateInclusive + "\n\n" +
    "OPÉRATION 1 — Historique : " + historySectors.length + " secteur(s) envoyés à import_flight_sector_history.\n" +
    "Stockage indépendant, dédoublonné, sans réconciliation des rotations ni des escales.\n\n" +
    "OPÉRATION 2 — Roster : " + preview.stats.sectors + " secteur(s) envoyés à import_roster_atomic_with_reconciliation.\n" +
    "Import atomique ; réconciliations du roster uniquement si l'import est appliqué.\n\n" +
    "Les deux opérations seront exécutées séparément. Confirmer l'envoi ?";
  finalConfirm.addAction("Importer dans Staging");
  finalConfirm.addCancelAction("Annuler");
  if (await finalConfirm.present() !== 0) return "Import annulé. Aucune donnée envoyée.";

  const session = await getSession();
  let historyResult = { processed: 0, inserted: 0, updated: 0 };
  if (historySectors.length) {
    historyResult = await requestJson(SUPABASE_URL + "/rest/v1/rpc/import_flight_sector_history", "POST", {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + session.access_token,
      "Content-Type": "application/json"
    }, { p_roster_id: ROSTER_ID, p_sectors: historySectors });
  }
  const idempotencyKey = makeIdempotencyKey(window, envelope);
  const rpcUrl = SUPABASE_URL + "/rest/v1/rpc/import_roster_atomic_with_reconciliation";
  const result = await requestJson(rpcUrl, "POST", {
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": "Bearer " + session.access_token,
    "Content-Type": "application/json",
    "Prefer": "return=representation"
  }, {
    p_roster_id: ROSTER_ID,
    p_window_start: window.startDate,
    p_window_end: window.endDateInclusive,
    p_idempotency_key: idempotencyKey,
    p_events: envelope
  });

  if (!Array.isArray(result) || result.length !== 1) {
    throw new Error("Réponse RPC inattendue : " + JSON.stringify(result));
  }
  const r = result[0];
  if (r.import_status !== "applied") {
    throw new Error(
      "Import non appliqué : " + r.import_status +
      "\nÉvénements acceptés : " + r.accepted_events +
      "\nSecteurs acceptés : " + r.accepted_sectors +
      "\nErreurs : " + r.error_count +
      "\nImport ID : " + r.import_id
    );
  }

  return (
    "Import V4.9.5 terminé.\n\n" +
    "Historique J−365 → J : " + (historyResult.processed || 0) + " traité(s), " + (historyResult.inserted || 0) + " ajouté(s), " + (historyResult.updated || 0) + " actualisé(s).\n" +
    "Statut : " + r.import_status + (r.replayed ? " (rejeu idempotent)" : "") + "\n" +
    "Événements acceptés : " + r.accepted_events + "\n" +
    "Secteurs acceptés : " + r.accepted_sectors + "\n" +
    "Secteurs completed_auto : " + r.completed_auto_count + "\n" +
    "Secteurs withdrawn : " + r.withdrawn_count + "\n" +
    "Secteurs inchangés : " + r.unchanged_count + "\n" +
    "Rotations créées : " + r.rotations_created + "\n" +
    "Secteurs affectés : " + r.sectors_assigned + "\n" +
    "Revues Admin rotations : " + r.rotation_review_required + "\n" +
    "Escales créées : " + r.layovers_created + "\n" +
    "Escales mises à jour : " + r.layovers_updated + "\n" +
    "Escales supprimées : " + r.layovers_removed + "\n" +
    "Revues Admin escales : " + r.layover_review_required + "\n\n" +
    "Import ID : " + r.import_id
  );
}

try {
  const message = await sync();
  const alert = new Alert();
  alert.title = "Titou Finder V4.9.5";
  alert.message = message;
  alert.addAction("OK");
  await alert.present();
} catch (error) {
  const alert = new Alert();
  alert.title = "Import Staging impossible";
  alert.message = String(error && error.message ? error.message : error);
  alert.addAction("OK");
  await alert.present();
}
Script.complete();