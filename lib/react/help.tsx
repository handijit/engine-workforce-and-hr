import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "read-file",
    title: "Terminalin dosyasını almak",
    summary: "Okumaları elle alın ya da klasörü izletin.",
    body: (
      <ol>
        <li>Ayarlar &gt; Cihazlar&apos;da terminalinizi bir kez ekleyin.</li>
        <li>
          Giriş çıkış&apos;ta &quot;Okumaları al&quot;a tıklayıp terminalden
          aldığınız CSV, TXT ya da Excel dosyasını seçin.
        </li>
        <li>
          Kart no, tarih ve saat sütunlarını bir kez eşleştirin; program sonraki
          dosyalarda hatırlar.
        </li>
        <li>
          Önizlemeye bakıp alın. Aynı dosyayı yeniden seçmek okumaları iki kez
          saymaz; yanlış aldığınız dosyayı Giriş çıkış &gt; Alınan
          dosyalar&apos;dan geri alırsınız.
        </li>
      </ol>
    ),
    keywords: ["terminal", "dosya", "okuma", "csv", "klasör", "kart"],
    screens: ["attendance", "punch-import", "settings"],
    route: { view: "punch-import" },
  },
  {
    id: "entry-screen",
    title: "Giriş ekranı",
    summary: "Bu bilgisayar kart ve QR okuyucusu olur.",
    body: (
      <p>
        F9 giriş ekranını açar. Bilgisayara bağlı kart ya da QR okuyucu klavye
        gibi yazar; ek kurulum gerekmez. Personel kartını okutunca adı ve giriş
        mi çıkış mı olduğu görünür. Esc ile kapanır.
      </p>
    ),
    keywords: ["f9", "qr", "okuyucu", "tam ekran", "kiosk"],
    screens: ["today", "attendance"],
    route: { view: "today" },
  },
  {
    id: "issues",
    title: "Eksik ya da fazla okuma",
    summary: "Unutulan çıkış, tanınmayan kart, vardiyasız gün.",
    body: (
      <ul>
        <li>
          Tek okuması olan güne eksik saati nedeniyle ekleyin; elle eklenen
          okuma her yerde &quot;Elle&quot; görünür.
        </li>
        <li>
          Gün doğruysa &quot;Olduğu gibi kabul et&quot; deyip nedenini yazın.
        </li>
        <li>
          Tanınmayan kartı bir personele verin; o kartın bekleyen okumaları
          kendiliğinden sayılır.
        </li>
      </ul>
    ),
    keywords: ["düzeltme", "unutmak", "tek okuma", "tanınmayan"],
    screens: ["issues", "attendance"],
    route: { view: "issues" },
  },
  {
    id: "schedules",
    title: "Vardiya ve çalışma düzeni",
    summary: "Haftalık düzen, dönüşümlü vardiya, tek gün değişikliği.",
    body: (
      <p>
        Saatleri, molayı ve toleransı &quot;Vardiya türleri&quot; sekmesinde
        yazarsınız. Düzen, günlerin sırayla hangi vardiya olduğunu söyler:
        haftalık düzen 7 gündür, dönüşümlü düzen istediğiniz kadar. &quot;Kim
        hangi düzende&quot; sekmesinde personeli işaretleyip hepsine birden
        verin. Bir günün değişikliği düzeni bozmaz.
      </p>
    ),
    keywords: ["vardiya", "mesai", "dönüşümlü", "gece"],
    screens: ["schedules", "schedule"],
    route: { view: "schedules" },
  },
  {
    id: "leave",
    title: "İzin ve yıllık izin bakiyesi",
    summary: "Hak, kıdem yılı dolunca kendiliğinden yazılır.",
    body: (
      <p>
        Yıllık izin hakkı kıdeme göre hesaplanır. Programa başlarken eldeki
        bakiyeyi personelin İzinler sekmesinde &quot;Açılış bakiyesi&quot;
        olarak bir kez yazın. İzin yazarken hafta tatili ve resmî tatiller
        sayılmaz. İzin türleri ve puantaj kodları aynı sayfanın son
        sekmesindedir.
      </p>
    ),
    keywords: ["izin", "bakiye", "kıdem", "rapor"],
    screens: ["leaves", "staff"],
    route: { view: "leaves" },
  },
  {
    id: "timesheet",
    title: "Ay sonu puantajı",
    summary: "Onayla, Excel'e aktar.",
    body: (
      <p>
        Puantaj okumalardan kendiliğinden hesaplanır. Ay bitince, düzeltme
        kalmayınca &quot;Onayla&quot;ya tıklayın. Onaylı ayın okuma ve izinleri
        değişmez. Değiştirmeniz gerekirse nedenini yazıp kilidi açın ve ayı
        yeniden onaylayın. Gece saatleri ve fazla çalışma onayı Kurallar
        sekmesindedir.
      </p>
    ),
    keywords: ["puantaj", "onay", "kilit", "excel", "muhasebe"],
    screens: ["timesheet"],
    route: { view: "timesheet" },
  },
  {
    id: "privacy",
    title: "KVKK: aydınlatma ve saklama süresi",
    summary: "Metni verin, süresi dolan okumaları imha edin.",
    body: (
      <p>
        Her personele aydınlatma metnini verip verildiği günü kaydedin; imzalı
        kâğıdı kaydına ekleyebilirsiniz. Saklama süresi dolan okumalar Personel
        &gt; KVKK&apos;da listelenir. Siz imha etmeden silinmez; imhanın
        tutanağı yazdırılabilir.
      </p>
    ),
    keywords: ["kvkk", "aydınlatma", "imha", "saklama"],
    screens: ["staff-list", "staff"],
    route: { view: "staff-list", tab: "privacy" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

export { HELP };
