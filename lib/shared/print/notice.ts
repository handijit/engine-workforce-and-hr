/** The notice every person of the staff is given (6698 art. 10), a heading and its text each. */
const NOTICE_SECTIONS = Object.freeze([
  {
    title: "Hangi verileriniz",
    text: "Adınız, T.C. kimlik ve sicil numaranız, bölümünüz; kart ya da QR kodu numaranız; giriş ve çıkış saatleriniz; vardiya, izin ve devamsızlık kayıtlarınız.",
  },
  {
    title: "Neden ve hangi hukuki sebeple",
    text: "Çalışma süresini belgelemek, ücret ve fazla çalışma hesabı için puantaj hazırlamak, izin kaydı tutmak (6698 md. 5/2-ç; 4857 sayılı Kanun). İş sözleşmesini yürütmek (md. 5/2-c). Uyuşmazlıkta hakları korumak (md. 5/2-e). Raporun yalnız günleri kaydedilir; tanı kaydedilmez.",
  },
  {
    title: "Nasıl topluyoruz",
    text: "Kart ya da QR okuyucudan otomatik yolla; izin formundan ve yönetici kaydından elle.",
  },
  {
    title: "Kimlerle, neden paylaşıyoruz",
    text: "Ücret bordrosunu hazırlayan mali müşavir; istenirse Çalışma ve Sosyal Güvenlik Bakanlığı, Sosyal Güvenlik Kurumu, mahkeme ve icra dairesi.",
  },
]);

const NOTICE_BIOMETRIC =
  "Mesai takibinde parmak izi, yüz ya da başka biyometrik veriniz işlenmez.";

/** What a person may ask for (6698 art. 11). */
const NOTICE_RIGHTS = Object.freeze([
  "verinizin işlenip işlenmediğini öğrenebilir, işlenmişse bilgi isteyebilirsiniz,",
  "neden işlendiğini ve amacına uygun kullanılıp kullanılmadığını öğrenebilirsiniz,",
  "yurt içinde ya da yurt dışında kimlere aktarıldığını öğrenebilirsiniz,",
  "eksik ya da yanlış verinin düzeltilmesini isteyebilirsiniz,",
  "kanundaki koşullar oluşmuşsa silinmesini ya da yok edilmesini isteyebilirsiniz,",
  "düzeltme ve silmenin, verinin aktarıldığı kişilere bildirilmesini isteyebilirsiniz,",
  "yalnız otomatik sistemlerle yapılan bir inceleme sonucunda aleyhinize çıkan sonuca itiraz edebilirsiniz,",
  "kanuna aykırı işleme yüzünden zarar gördüyseniz zararınızın giderilmesini isteyebilirsiniz.",
]);

export { NOTICE_BIOMETRIC, NOTICE_RIGHTS, NOTICE_SECTIONS };
