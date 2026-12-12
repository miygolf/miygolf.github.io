# G. Multi-Location Workflow

## Principle

One academy, one database, one student record. **Location is a dimension**, not a
separate system: every session, booking, price, availability block and report
carries a `location_id`.

```mermaid
flowchart TB
  subgraph Academy["NUSA Golf Academy (one database)"]
    ST[(Students · Parents · Packages · Payments)]
    CO[(Coaches)]
  end
  L1[Location A<br/>hours · facilities · capacity]
  L2[Location B]
  L3[Location C]
  CO -- coach_locations --> L1 & L2
  CO -- coach_locations --> L3
  L1 & L2 & L3 -- programme_locations<br/>(availability + price) --> P[Programmes]
  ST -- bookings --> L1 & L2 & L3
```

## Setting up a new location (admin, Phase 2 screens; schema ready now)

1. **Create location** — name, address, contact, WhatsApp, time zone, active flag,
   `max_concurrent_sessions` (how many lessons can run at once), auto-booking switch.
2. **Operating hours** — one or more ranges per weekday; closures for holidays.
3. **Facilities** — range bays, greens, bunkers, simulators. Mark exclusive ones
   `is_bookable` (one lesson at a time).
4. **Programmes** — enable programmes for the location; optionally set a
   location-specific price (`programme_locations.price_myr`, else programme base price).
5. **Coaches** — assign coaches (`coach_locations`), then each coach's weekly
   availability per location.
6. **Packages** — optionally restrict packages to locations (`package_locations`);
   no rows = valid everywhere.
7. **Go live** — set active. Students can now browse and book it.

## Rules

| Rule | How |
|---|---|
| A coach may work at many locations | `coach_locations` many-to-many; availability is per location |
| A coach can't be in two places at once | coach exclusion constraint spans all locations |
| Students can book at any location | bookings reference any active location; their record is shared |
| Location-specific price | `programme_locations.price_myr` overrides `programmes.base_price_myr` |
| Location-specific programme availability | programme must have an active `programme_locations` row |
| Location-specific capacity | `locations.max_concurrent_sessions` (trigger) + facility exclusivity |
| Package valid only at some locations | `package_locations`; checked when booking with that package |
| Temporarily close a location | `is_active = false` (hidden from booking) or a closure date range |
| Reporting | revenue, bookings, attendance, coach performance grouped by `location_id` (P6) |

## Travel time between locations (future option)

If coaches move between venues on the same day, add a `buffer_minutes` setting per
coach-location pair; the availability function will subtract it. The schema does not
need to change.
