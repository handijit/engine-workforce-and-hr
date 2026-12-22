# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-22

### Added

- Staff with their cards and QR codes, readers, shifts, rosters, days off and holidays, leaves with
  the legal yearly right, the day rules, corrections, the monthly timesheet and its approval, the
  privacy notice and the destruction of old readings.
- Readings from a terminal's file, a watched folder, the entry screen or by hand. A month that is
  approved or locked is closed in the file itself (`beforeWrite`): no operation and no undo
  writes into it.
- Seven printed documents, nine reports, Excel and CSV of the timesheet, sample data, help and
  guided tours.
- `/testing`: `createTestWorld` and random worlds that check the invariants.
- A merge of two cards moves every row that names the one that goes, and a test proves it over the
  file's own tables (`auditPartyMerge`).
- Requires @handijitcom/data ^2.14.0, @handijitcom/engine-kit ^2.11.1, @handijitcom/ui ^4.19.1,
  @handijitcom/electron ^2.4.1, @handijitcom/domain-attachment ^1.9.1 and @handijitcom/app-kit ^8.3.0.
