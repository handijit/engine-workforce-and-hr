# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [2.2.0] - 2027-01-02

### Added

- An empty past day opens in the month calendar and takes a reading; every day stands under its own weekday.
- "Geri al" beside a reading that was left out counts it again (`punches.void.reverse`).
- Accepting a day with one reading asks whether the hour its shift says is written or the day stays without hours.
- The usual reasons are picked instead of written, or the user's own is typed.
- A new file starts with the year's public holidays, in December with the next year's as well.
- A new person who starts later, or whose name is another's, is told after saving. The leave balances show the personnel
  number.

- `dashboard.bar`: who came, who did not, who was late and who is on leave today, each as many as the view of Giriş çıkış
  it opens has (`BAR_VIEWS`).
- A person's paper of days (`staff-month`) takes any two days (`from`, `to`); an end that is not given is open. A month
  is still named as one. `period` is asked no more.
- A saved PDF or Excel file is named after the person, the paper and its days.

### Changed

- A reading is left out without a reason too: it then says "Neden yazılmadı". Opening an approved month still asks for one.
- A record's summary leaves out what was never written instead of a row of "–"; the facts are app-kit's own list.
- Every screen stays open in its own tab, as it was left: its search, its filters and what is typed. Under every screen
  stands a bar of figures (who came, who did not, who was late, who is on leave), each opening the list it is of.
- The first list of "Giriş çıkış" counts who "Kimler" narrows it to.
- Needs app-kit 8.39.2, ui 4.36.2 and React 19.2.
- Giriş çıkış and Düzeltmeler open with their first tab, Tümü.
- The lists tell more without a page being opened: the state, the telephone, the overtime, the shift and the note of a
  day; the title, the telephone and the first day of a person; the department and the note of a leave; what is left
  first in the balances. The timesheet shows work on holidays, lateness and the department. A card says when it was given.
- A row of the timesheet opens the person's calendar with the sheet's own month.
- A paper leaves out a box nothing is written in.
- The leave form says "Departman", as every other paper and screen does.
- Requires @handijitcom/report ^1.10.0.
- Requires @handijitcom/domain-party ^1.28.2, @handijitcom/domain-employee ^1.11.0, @handijitcom/engine-kit ^2.33.0,
  @handijitcom/doc-template ^1.9.0, @handijitcom/app-kit ^8.39.0, @handijitcom/electron ^2.10.0 and
  @handijitcom/ui ^4.35.1.

### Fixed

- A date typed while a suggested one arrives keeps its digits (ui 4.36.3).
- "İzin yaz" and "Tek gün değişikliği": the last day goes with the first one typed. 28.12.2026 typed over 02.01.2027 wrote
  a leave up to 28.12.2027, and a first day past the last one lost its digits.
- "Süzgeci temizle" stands over the first list of "Giriş çıkış" narrowed by "Kimler" and brings everybody back; the lists
  without a department ("Tanınmayan kart", the patterns, the single days, the holidays) no longer count one chosen in
  another tab.
- A day looked at over a list no longer waits there after its person's page was opened from it.
- A reading written by hand for a day long past made everybody absent since that day. It is of its person alone now: the
  days begin with the first reading of a reader, or the day the file was made. What such a reading already said in a file
  stays (schema step 5).
- "Çıkış ekle": the day went back to the one that was opened when the way was changed.
- A way out before the day's first reading is refused with the hour, instead of becoming the way in.
- Somebody whose way in was after the middle of the shift is late; a day whose only reading is over an hour after the
  shift's end is told under "Vardiya dışı" too. A day already worked out changes when something of it does.
- A card whose holder has not started yet, or has left, says so on the entry screen and in Düzeltmeler.
- The daily report says "İçeride" of somebody still inside, as the lists do.

## [2.1.3] - 2026-12-27

### Fixed

- "Geri al" of an import removed people who had readings, leaves, a right to leave, a notice or a month in the
  timesheet since. They stay, as "Sil" keeps them, and the answer says why; the others go.
- A file in which an import taken back before had removed such a person: their page, month, days and leave form open
  under their name, to be read only ("Silindi").

## [2.1.2] - 2026-12-27

### Fixed

- Puantaj: "Onayla", "Yazdır" and the Excel and CSV files pressed right after another month was chosen were the month
  before's, which was still drawn. Until the chosen month arrives nothing of another one is shown or offered.
- "Okumaları al": the file or a column changed while the file before was being counted showed the old count and took the
  new file. It is counted anew, and İleri waits for a file that is being read.

### Changed

- A company's file goes to schema step 5 of `@handijitcom/domain-employee`: a staff account's entry taken back on a later
  day stays on its own, so a past month's account does not change. A file of Kartlı PDKS 1.0.4 opens with every record.
- Requires @handijitcom/app-kit ^8.27.0 and @handijitcom/domain-employee ^1.8.1.

## [2.1.1] - 2026-12-26

### Fixed

- A button that works by the press alone says it is at work until the answer and takes no second press: printing (the
  day list, the QR card, the staff month, the timesheet, the leave form, the destruction record), the timesheet's Excel
  and CSV files, "Tatilleri ekle", taking an import back and "Klasörlere şimdi bak".

### Changed

- Requires @handijitcom/app-kit ^8.25.2, @handijitcom/ui ^4.26.1 and @handijitcom/report ^1.8.2.

## [2.1.0] - 2026-12-26

### Added

- "Şu günden geçerli" on a shift type, a working pattern and the rules of the timesheet: the day a change holds from,
  today unless another is given and never one ahead. It is asked only when a value the days are worked out by
  changes, and it says which of the months from that day on are approved and stay as they are.
- Operations `core.rules.save` (the timesheet's rules from one day on, one undo step) and `timesheet.closed`.
- Table `workforce_rule_past`: what a shift type, a pattern or a rule said up to a day. What was changed before the
  upgrade is not known, and nothing is made up for it.

### Changed

- Whether a day's overtime waits for an approval is kept with the day (`workforce_day.needs_approval`) in place of
  the month.
- Requires @handijitcom/app-kit ^8.25.0.

### Fixed

- A change of a shift's hours, break, graces or overtime threshold, of a pattern's days or first day, and of the
  rules of the timesheet no longer changes the days before it in a month that is not approved.
- A reader's window opens at once and shows that it is loading.
- Bugün stays quick in a file with years of readings past their keeping time: it no longer counts them.

## [2.0.1] - 2026-12-25

### Fixed

- A day whose shift has not begun is nobody's absence yet, in every place alike: the timesheet and its files, a
  person's month and its paper, "Devamsızlık" and "Günlük giriş çıkış" say what Bugün and the calendar say
  ("Bekleniyor"). Such a day has no letter and no missing time. One rule decides, `isAwaited`; the reports ask it as
  `workforce_awaited`.

## [2.0.0] - 2026-12-25

### Added

- Values entered by hand are edited in their cells in every list and on a person's tabs, checked and written as the
  form writes them: a number, a department, a working pattern, a leave's kind and days, a holiday, a single day's
  shift and reason, a shift's hours, a reader's kind, a right written by hand. The readings, the days and the
  timesheet worked out from them, a legal right, an issued card and a destruction record are only read.
- A person's name opens the person, a leave's its leave, a day's its readings.
- `qa-screens.json`: the screens this engine's window tested, for its programs to leave out (qa's `qaScopes`).
- The test world fails an operation that writes outside one transaction (`isWatched`), through the data host's
  `measure`.

### Changed

- **Breaking:** **Puantaj has one step, "Onayla".** The days are worked out by themselves, so "Hesapla" is gone, and an approval
  closes the month, so "Kilitle" is gone too; "Kilidi aç" opens it again with a reason. A month an older file locked
  is read as approved, one only worked out as open. The operations `timesheet.calculate` and `timesheet.lock` are
  removed.
- A month nobody worked in is not approved, and "Onayla" says why; one approved before is still opened with "Kilidi aç".
- Whoever left, and a leave or shift type out of use, are offered in no form and no cell; a record that has one keeps
  its name.
- Requires @handijitcom/app-kit ^8.21.0, data ^2.19.0, domain-attachment ^2.0.0 (Belgeler takes
  files alone; a leave whose type asks for a document lacks it until its file is there), engine-kit ^2.27.0 and ui ^4.25.0.
- Vardiya türleri has the first and the last hour in columns of their own, Tatiller the hour a half day begins at.
- A person's Aydınlatma kayıtları opens its papers from the row's "Belgeler".

### Fixed

- A read-only program opened "Okumaları al" from the help's "Bu ekrana git", a form nothing could be saved from. That
  form, "İçe aktarma" and a new working pattern are opened by no way now, and why is said.
- Somebody who works on into a half holiday (the eve of a feast, 28 October) has the shift type's break deducted
  instead of the half day's 15 minutes: 09:00-18:00 with a break of 60 minutes is 8:00 worked and 4:15 overtime, not
  8:45 and 5:00. Leaving when the holiday starts is worked out as before. The open months of a file
  are worked out again when it is opened; an approved month stays as it was approved until it is opened.
- A working pattern picked by mistake can be changed again the same day; it was refused as another pattern's day.
- A person with both a card and a QR code, or with two cards, is saved whichever of them the row shows.
- Somebody who left and came back lost the days they had worked in a month not approved yet: the day view, the
  timesheet and the reports took them for days before they were hired. An earlier employment is kept now
  (`workforce_past_employment`), a late file's readings of those days are still theirs, and the days between the two
  are not worked.
- Turning on "Fazla çalışma ancak ben onaylayınca sayılsın" took the overtime of the months approved before off the yearly overtime
  report, the 270-hour warning and the day view, while their timesheets kept it. An approved month keeps the rule it
  was approved by (`workforce_period.overtime_by_approval`).

## [1.0.7] - 2026-12-24

### Changed

- Ctrl+N presses the open screen's own "Yeni …" button on every screen (app-kit's `newRecordKey`), on a record's tabs
  and in Ayarlar too; a screen without one says "Bu ekranda yeni kayıt yok". Behind an open window it does nothing. It also writes a
  leave ("İzin yaz") and a day's change ("Değişiklik yaz").
- Requires @handijitcom/app-kit ^8.19.2: its keys also wait behind Giriş ekranı.

## [1.0.6] - 2026-12-24

### Added

- Ayarlar › Belge seçenekleri: the logo, the phone, the timesheet's signature
  boxes and a note. What is printed to be signed keeps its boxes, and an approved sheet never changes.

### Fixed

- A document issued before this version is kept when it is printed or saved as a PDF (`outputs.keep`), not when it
  is only looked at.
- A timesheet is kept as it was approved and a destruction report as it was written, not as they were first
  printed.
- The general tour also tells İzinler, Raporlar, Ayarlar and Yardım; a test holds its steps to the sidebar.

### Changed

- Requires @handijitcom/app-kit ^8.18.1, @handijitcom/ui ^4.23.1, @handijitcom/electron ^2.7.0, @handijitcom/engine-kit ^2.24.0, @handijitcom/doc-template ^1.7.0, @handijitcom/document-theme ^1.8.1, @handijitcom/domain-party ^1.15.0, @handijitcom/print ^1.6.0.

## [1.0.5] - 2026-12-23

### Fixed

- Every file taken from a terminal is listed and can be taken back, not the last 50 alone.
- Düzeltmeler searches every day that waits and every unknown card, not the first 500 of them, and says
  the true count.
- Bugün counts every card nobody holds; the count stopped at 200.
- The preview of a file says how many unknown cards and unreadable rows there are beside the ones it
  draws, and brings the rest.
- The lists (people, leaves, balances, patterns, a person's leaves and rights) show 100 rows and
  bring the rest with "Daha fazla göster".
- Çalışma düzeni: the box over the people takes in or leaves out those listed and no other; it dropped
  who was chosen in an earlier search. The line under the list says how many are chosen and not seen.
- Bugün brings every waiting line; it drew the first 8 and had no way to the rest.

### Changed

- `punches.import.list` answers a page (`rows`, `total`); `attendance.issues` takes `search`.
- Requires @handijitcom/app-kit ^8.15.2, @handijitcom/ui ^4.22.7, @handijitcom/engine-kit ^2.23.0, @handijitcom/electron ^2.6.1, @handijitcom/data ^2.18.0 and
  @handijitcom/report ^1.8.0.

## [1.0.4] - 2026-12-23

### Fixed

- "Geri al" on a message takes back the act the message is about. When something else was written after
  it, the later act was taken back instead; now neither is, and the message says why.
- An act that wrote nothing offers no "Geri al".
- A message taken back from another screen has that screen read again.
- A file whose readings were all there already offers no "Geri al".

### Changed

- `core.undo` needs the `step` that `core.undo.peek` answers with the label.
- Requires @handijitcom/app-kit ^8.13.2, @handijitcom/ui ^4.22.5, @handijitcom/domain-employee ^1.7.0,
  @handijitcom/domain-party ^1.14.3 and @handijitcom/document-theme ^1.6.2.

## [1.0.3] - 2026-12-23

### Fixed

- A person is found by the phone, however it is typed ("0532 555 12 34", "05325551234", its last four
  digits), in the staff list and in the program's search; the phone was not searched at all.
- What each package's newest version puts right: a notice over an open dialog's buttons, an import that
  is taken back leaving the open list.

### Changed

- Requires @handijitcom/app-kit ^8.12.2, @handijitcom/engine-kit ^2.22.0, @handijitcom/ui ^4.22.4 and
  @handijitcom/electron ^2.6.0.

## [1.0.2] - 2026-12-22

### Fixed

- "Örnek veriyi sil" failed with the file's own words once the company had built on the sample: an own
  person in a sample department, a leave, a notice or a reading of a sample person, a file from a sample
  reader. What the company entered stays, with the sample records it stands on; the question before
  it says so. What was taken back or deleted, and a month's sheet of the sample's people alone, go
  with the sample.
- The printed timesheet writes the lengths as the screen does, `81:06` under "(sa:dk)"; they were
  "81.1". The Excel and CSV files keep hours as numbers.
- The first letter typed as a dialog opened could be lost (@handijitcom/app-kit 8.7.1).

### Added

- A test that a record saved a second time is written or refused in a sentence.

### Changed

- Requires @handijitcom/app-kit ^8.7.1, @handijitcom/engine-kit ^2.15.2 and @handijitcom/ui ^4.22.0.

## [1.0.1] - 2026-12-22

### Added

- A leave that touches a year whose official holidays were never added says so and adds them in one
  press; the days are counted again. Bugün asks for this year's, for those of a year a leave is
  written in and, in December, for the coming year's. `leave.count` answers `holidaysMissing`,
  `shifts.holidays.suggest` answers `isClosed`: a day of an approved month is not offered.
- A test that the channel list, the data process and the screens agree (`auditEngineChannels`), one
  that no dialog drops what is typed (`auditDialogs`), and one that takes every kind of list, and a
  terminal's readings, from a CSV and an Excel file to its end and back.

### Fixed

- A reading written on an earlier day (`clock.at`, as the sample does) took the person out of today:
  their row was cleared and not worked out again. No day after the moment written stays in the file, and
  each is worked out again for everybody when it comes. The sample shows all of its 25 people on
  Bugün.
- The sample adds the holidays of every year its leaves touch: 1 January was counted as a working day.
- The sample's entry screen is used today too; in the evening it stood on Bugün as a reader that brings
  nothing.
- The card of a person whose creation was undone stayed theirs, and the next file that held it was
  refused as a whole. The card is free again and its readings are unknown until it is given.
- "Geri al" after an import of cards did nothing: a card without a reading can be removed now, one with
  a reading still cannot.
- An import taken back from its message left the open list as it was.
- A pattern being written was dropped without a word by the menu, Back and Vazgeç.
- Every dialog asks before what was entered is dropped, also when the window closes.

### Changed

- "Başka gün ekle" of Tatiller is "Yeni tatil".
- Requires @handijitcom/app-kit ^8.4.1, @handijitcom/engine-kit ^2.13.0 and @handijitcom/ui ^4.19.2.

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
