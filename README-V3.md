# Emirates Flight Planner — V3

## What's new
- Preserves the existing Dashboard and its current-flight, return-flight, weather, preparation, countdown and globe features.
- Adds a three-tab navigation: Dashboard, My Roster and Layovers.
- My Roster lists all flight sectors parsed from the currently synchronized ICS calendar, in chronological order.
- Layovers identifies gaps longer than two hours between consecutive sectors when the arrival airport matches the next departure airport.
- Shows local airport times using the existing airport timezone database.

## Data and security
- No Supabase schema or RLS policy changes.
- No changes to the Scriptable sync format or Supabase roster payload.
- The application continues to read the same `payload.ics` field.
- No hotel or personal data is written or migrated in this release.

## Important limitations
- Rotation grouping is not yet a separate data model; sectors are displayed chronologically.
- Layover detection is a first-pass heuristic based on matching consecutive airports and a gap greater than two hours. It does not determine hotel nights or crew transport.
- Hotel details, pickup, wake-up call and notes remain planned for a later release.
- Test the ZIP on a separate/local copy or deploy only after keeping a backup of the current GitHub version.
