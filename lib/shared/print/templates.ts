import type { TemplateDefinition } from "@handijitcom/doc-template";

import { OUTPUT_NAMES } from "../outputs";
import type { OutputCode } from "../outputs";
import { NOTICE_BIOMETRIC, NOTICE_RIGHTS, NOTICE_SECTIONS } from "./notice";

const template = (
  code: OutputCode,
  source: string,
  more: Partial<TemplateDefinition> = {}
): TemplateDefinition => ({
  key: `workforce.${code}`,
  name: OUTPUT_NAMES[code] as string,
  kind: "report",
  paper: "A4",
  source: `{{> letterhead}}\n${source}\n{{> footer}}`,
  ...more,
});

const sign = (title: string, name = ""): string =>
  `<div><span class="hd-sign__title">${title}</span>${name}</div>`;
const box = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;
/** A box that is left out when nothing is written for it. */
const filled = (label: string, field: string): string =>
  `{{#if ${field}}}${box(label, `{{${field}}}`)}{{/if}}`;
/** A table whose cells are already words. */
const TABLE = `<table class="hd-table">
<thead><tr>{{#each columns as column}}<th>{{column}}</th>{{/each}}</tr></thead>
<tbody>
{{#each rows as row}}
<tr>{{#each row.cells as cell}}<td>{{cell}}</td>{{/each}}</tr>
{{/each}}
</tbody>
</table>`;

/** The month's timesheet, wide: a row a person, a column a day, the totals and the signatures. */
const TIMESHEET = template(
  "timesheet",
  `${TABLE}
<p class="hd-note">{{legend}}</p>
<div class="hd-signs">
${sign("DÜZENLEYEN")}
${sign("ONAYLAYAN")}
${sign("TARİH", "{{#if approvedOn}}{{approvedOn}}{{/if}}")}
</div>`,
  {
    paper: "A4-landscape",
    css: ".hd-table th, .hd-table td { padding: 0.4mm 0.5mm; height: 4.6mm; font-size: 5.6pt; text-align: center; } .hd-table th { font-size: 4.6pt; letter-spacing: 0; } .hd-table th:nth-child(2), .hd-table td:nth-child(2) { text-align: left; white-space: nowrap; }",
  }
);

/** A person's days, one by one, for their signature. */
const STAFF_MONTH = template(
  "staff-month",
  `<div class="hd-boxes">
${box("PERSONEL", "{{person.name}}", " hd-field--2")}
${filled("SİCİL NO", "person.code")}
${filled("DEPARTMAN", "person.department")}
</div>
${TABLE}
<p class="hd-note">{{summary}}</p>
<div class="hd-signs">
${sign("PERSONEL", "{{person.name}}")}
${sign("İŞVEREN YA DA VEKİLİ")}
${sign("TARİH")}
</div>`,
  {
    css: ".hd-table td { height: 4.9mm; padding: 0.3mm 1.6mm; }",
  }
);

/** Who came and went on a day. */
const DAY_LIST = template(
  "day-list",
  `${TABLE}
<p class="hd-note">{{summary}}</p>`
);

/** The request for a leave: the yearly one is asked for in writing (İzin Yön. art. 7). */
const LEAVE_FORM = template(
  "leave-form",
  `<div class="hd-boxes">
${box("PERSONEL", "{{person.name}}", " hd-field--2")}
${filled("SİCİL NO", "person.code")}
${filled("DEPARTMAN", "person.department")}
${box("İŞE GİRİŞ", "{{person.hiredOn}}")}
${box("İZİN TÜRÜ", "{{leave.type}}", " hd-field--2")}
${box("SÜRE", "{{leave.length}}")}
${box("BAŞLANGIÇ", "{{leave.from}}")}
${box("BİTİŞ", "{{leave.to}}")}
${box("İŞE DÖNÜŞ", "{{leave.back}}", " hd-field--2")}
</div>
{{#if isAnnual}}
<p>Hak edilen: {{balance.right}} gün · Kullanılan: {{balance.used}} gün · Bu izinden sonra kalan: {{balance.left}} gün</p>
<p>Ücretsiz yol izni istiyorum:</p>
<ul class="hd-checks">
<li class="hd-check">Hayır</li>
<li class="hd-check">Evet, ...... gün (en çok 4 gün; iznini işyerinin bulunduğu yerden başka yerde geçirenler belgeler)</li>
</ul>
{{/if}}
{{#if leave.note}}<p class="hd-text">Not: {{leave.note}}</p>{{/if}}
<p>Yukarıdaki tarihlerde izin kullanmak istiyorum.</p>
<div class="hd-signs">
${sign("PERSONEL", "{{person.name}}")}
${sign("TARİH")}
${sign("İMZA")}
</div>
<h3>İşverenin yanıtı</h3>
<ul class="hd-checks">
<li class="hd-check">Uygundur</li>
<li class="hd-check">Şu tarihte uygundur: ................................</li>
<li class="hd-check">Uygun değildir, nedeni: ................................</li>
</ul>
<div class="hd-signs">
${sign("İŞVEREN YA DA VEKİLİ")}
${sign("TARİH")}
${sign("İMZA")}
</div>
{{#if isAnnual}}<p class="hd-note">İzin ücreti izne çıkmadan ödenir. Hafta tatili ve genel tatil günleri izin süresinden sayılmaz.</p>{{/if}}`,
  { kind: "letter" }
);

/** Told, never agreed to: nothing under it says "kabul ediyorum" (Tebliğ art. 5/1-f). */
const PRIVACY_NOTICE = template(
  "privacy-notice",
  `<p><strong>Veri sorumlusu:</strong> {{controller}}</p>
${NOTICE_SECTIONS.map(
  ({ text, title }) => `<p><strong>${title}:</strong> ${text}</p>`
).join("\n")}
<p><strong>${NOTICE_BIOMETRIC}</strong></p>
<p><strong>Haklarınız (6698 sayılı Kanun, madde 11):</strong> Bize başvurarak;</p>
<ul>
${NOTICE_RIGHTS.map((right) => `<li>${right}</li>`).join("\n")}
</ul>
<p>Başvurunuzu yukarıdaki adrese yazılı olarak yapabilirsiniz.</p>
<p>Bu metni okudum, bilgilendirildim.</p>
<div class="hd-signs">
${sign("AD SOYAD", "{{person.name}}")}
${sign("TARİH", "{{today}}")}
${sign("İMZA")}
</div>`,
  { kind: "letter" }
);

/** What was destroyed and why; never whose it was. */
const PURGE_REPORT = template(
  "purge-report",
  `<div class="hd-boxes">
${box("TUTANAK NO", "{{number}}", " hd-field--2")}
${box("TARİH", "{{purgedOn}}")}
${box("KAYIT SAYISI", "{{count}}")}
</div>
<p>{{from}} – {{to}} arasındaki {{count}} giriş çıkış kaydı, {{months}} aylık saklama süresi dolduğu için silinmiştir. Onaylı puantaj cetvelleri silinmemiştir.</p>
<p class="hd-note">Bu tarihten önce alınmış yedeklerde kopya durabilir; böyle bir yedek geri yüklenirse imha yinelenir.</p>
<div class="hd-signs">
${sign("İŞLEMİ YAPAN")}
${sign("TARİH")}
${sign("İMZA")}
</div>`
);

/** One card's face: the company, the person and the code. */
const CARD = `<div class="hd-card">
<div class="hd-card__body">
{{#if company.logo}}<img class="wf-logo" src="{{company.logo | image}}" alt="">{{/if}}
<div class="wf-company">{{company.name}}</div>
<div class="hd-card__name">{{card.name}}</div>
<div>{{#if card.code}}Sicil no {{card.code}}{{/if}}</div>
<div>{{card.department}}</div>
</div>
<img class="wf-qr" src="{{card.qr | qr:'M'}}" alt="">
</div>`;
const CARD_CSS =
  ".wf-logo { max-width: 28mm; max-height: 9mm; } .wf-company { font-size: 6.5pt; margin-bottom: 4mm; } .hd-card__name { font-size: 10pt; } .wf-qr { width: 30mm; height: 30mm; }";

/** A person's card with their QR code, one a page for a card printer. */
const QR_CARD: TemplateDefinition = {
  key: "workforce.qr-card",
  name: OUTPUT_NAMES["qr-card"] as string,
  kind: "card",
  paper: "card-cr80",
  source: `{{#each cards as card}}
{{#if card.isNext}}<div class="hd-page-break"></div>{{/if}}
${CARD}
{{/each}}`,
  css: CARD_CSS,
};

/** The same ten to a sheet, to be cut, for a business without a card printer. */
const QR_CARD_SHEET: TemplateDefinition = {
  key: "workforce.qr-card-sheet",
  name: `${OUTPUT_NAMES["qr-card"] as string} (A4)`,
  kind: "card",
  paper: "A4",
  source: `<div class="wf-sheet">
{{#each cards as card}}<div class="wf-cell">${CARD}</div>{{/each}}
</div>`,
  css: `${CARD_CSS} .wf-sheet { display: grid; grid-template-columns: 85.6mm 85.6mm; gap: 0; justify-content: center; } .wf-cell { box-sizing: border-box; width: 85.6mm; height: 53.98mm; padding: 4mm; border: 0.1mm dashed #999; break-inside: avoid; font-size: 7pt; }`,
};

export {
  DAY_LIST,
  LEAVE_FORM,
  PRIVACY_NOTICE,
  PURGE_REPORT,
  QR_CARD,
  QR_CARD_SHEET,
  STAFF_MONTH,
  TIMESHEET,
};
