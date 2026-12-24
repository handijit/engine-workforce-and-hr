import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

const { action, button, listRow, menu, tab } = tourTargets;

/** The general tour first (the first start offers it), then one for each main task. */
const TOURS: readonly GuidedTour<Route>[] = [
  {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası.",
    steps: [
      {
        id: "today",
        target: menu("Bugün"),
        title: "Bugün",
        content:
          "Kim geldi, kim gelmedi, kim geç kaldı ve ne bekliyor: hepsi burada. Bir kutuya tıklayınca listesi açılır.",
        route: { view: "today" },
      },
      {
        id: "attendance",
        target: menu("Giriş çıkış"),
        title: "Giriş çıkış",
        content:
          "Bir günün giriş ve çıkış saatleri personel personel durur. Personelin adına tıklayınca o günün okumaları açılır.",
        route: { view: "attendance" },
      },
      {
        id: "issues",
        target: menu("Düzeltmeler"),
        title: "Düzeltmeler",
        content:
          "Çıkış okutmayı unutanlar ve tanınmayan kartlar burada bekler. Puantaj onaylanmadan hepsi kapanmalıdır.",
        route: { view: "issues" },
      },
      {
        id: "staff",
        target: menu("Personel"),
        title: "Personel",
        content:
          "Personelin kartı, düzeni, izinleri ve aylık takvimi kendi sayfasındadır.",
        route: { view: "staff-list" },
      },
      {
        id: "schedules",
        target: menu("Çalışma düzeni"),
        title: "Çalışma düzeni",
        content:
          "Hangi gün hangi vardiyanın çalışıldığı, vardiya türleri ve tatiller buradadır. Geç kalma ve fazla çalışma buna göre hesaplanır.",
        route: { view: "schedules" },
      },
      {
        id: "leave",
        target: menu("İzinler"),
        title: "İzinler",
        content:
          "Yıllık izin, rapor ve öteki izinler burada yazılır. Herkesin kalan yıllık izni Bakiyeler sekmesindedir.",
        route: { view: "leaves" },
      },
      {
        id: "timesheet",
        target: menu("Puantaj"),
        title: "Puantaj",
        content:
          "Ay bitince hesaplayın, onaylayın ve Excel’e aktarın. Onaylı ayın günleri değişmez.",
        route: { view: "timesheet" },
      },
      {
        id: "reports",
        target: menu("Raporlar"),
        title: "Raporlar",
        content: "Raporları istediğiniz tarihlerle görür, yazdırırsınız.",
        route: { view: "reports" },
      },
      {
        id: "settings",
        target: menu("Ayarlar"),
        title: "Ayarlar",
        content:
          "Firma bilgileriniz, okuyucular, yedekleme ve Excel’den içe aktarma buradadır.",
        route: { view: "settings" },
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content:
          "Konular ve bu turlar Yardım’dadır. F1 tuşu da açar; önce bulunduğunuz ekranın konusunu gösterir.",
        route: { view: "today" },
      },
    ],
  },
  {
    id: "read-file",
    title: "Terminalin okumalarını alın",
    summary: "Okuyucunun dosyasını seçip önizleyin, sonra alın.",
    steps: [
      {
        id: "reader",
        target: button("Yeni okuyucu"),
        title: "Okuyucunuzu tanıtın",
        content:
          "Terminaliniz listede yoksa bir kez ekleyin. Klasörünü izletirseniz yeni dosyalar kendiliğinden alınır.",
        route: { view: "settings", section: "devices" },
      },
      {
        id: "file",
        target: menu("Giriş çıkış"),
        title: "Dosyayı alın",
        content:
          "Giriş çıkış’ta “Okumaları al” ile dosyayı seçin. Kaç okuma geleceğini görür, sonra alırsınız; aynı dosya ikinci kez sayılmaz.",
        route: { view: "attendance" },
      },
    ],
  },
  {
    id: "correct",
    title: "Unutulan çıkışı düzeltin",
    summary: "Eksik okumayı nedeniyle elle ekleyin.",
    steps: [
      {
        id: "list",
        target: tab("Tek okuma"),
        title: "Tek okuması olan günler",
        content:
          "Girişi ya da çıkışı eksik günler bu sekmededir. Günü açıp eksik saati ve nedenini yazın.",
        route: { view: "issues", tab: "single_punch" },
      },
      {
        id: "row",
        target: listRow,
        title: "Günü açın",
        content:
          "Adına tıklayın: eksik saati ekleyin ya da günü nedeniyle olduğu gibi kabul edin.",
        route: { view: "issues", tab: "all" },
      },
    ],
  },
  {
    id: "new-staff",
    title: "Yeni personel ekleyin",
    summary: "Bilgileri, kartı ve çalışma düzeni.",
    steps: [
      {
        id: "add",
        target: action("Yeni personel"),
        title: "Personeli ekleyin",
        content:
          "Adını ve işe giriş tarihini yazın. Sicil no boş kalırsa program verir.",
        route: { view: "staff-list" },
      },
      {
        id: "card",
        target: listRow,
        title: "Kartını ve düzenini verin",
        content:
          "Personelin sayfasında önce “Kart ver”, sonra “Çalışma düzeni ver” sıradaki adımdır.",
        route: { view: "staff-list" },
      },
    ],
  },
  {
    id: "leave",
    title: "İzin yazın",
    summary: "Kaç iş günü tuttuğu ve kalan bakiye yazarken görünür.",
    steps: [
      {
        id: "write",
        target: action("İzin yaz"),
        title: "İzin yaz",
        content:
          "Personeli ve tarihleri seçin. Hafta tatili ve resmî tatiller izinden sayılmaz.",
        route: { view: "leaves" },
      },
      {
        id: "balances",
        target: tab("Bakiyeler"),
        title: "Bakiyeler",
        content:
          "Herkesin hak ettiği, kullandığı ve kalan yıllık izin buradadır.",
        route: { view: "leaves", tab: "balances" },
      },
    ],
  },
  {
    id: "timesheet",
    title: "Ay sonu puantajı",
    summary: "Hesaplayın, onaylayın, Excel’e aktarın.",
    steps: [
      {
        id: "issues",
        target: menu("Düzeltmeler"),
        title: "Önce düzeltmeler",
        content:
          "Bekleyen gün varken ay onaylanmaz. Önce Düzeltmeler’i bitirin.",
        route: { view: "issues" },
      },
      {
        id: "steps",
        target: menu("Puantaj"),
        title: "Hesapla, onayla, aktar",
        content:
          "Sıradaki adım ekranın sağ üstündedir: Hesapla, Onayla, sonra Excel’e aktar. Onaydan sonra değişmesi gereken ay nedeniyle yeniden açılır.",
        route: { view: "timesheet" },
      },
    ],
  },
];

export { TOURS };
