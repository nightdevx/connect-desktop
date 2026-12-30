import { compareVersions } from "@shared/update-contracts";

/**
 * What changed, per version, and the bookkeeping that decides when to say so.
 *
 * The list below is the changelog the "Yenilikler" dialog reads. Newest FIRST —
 * `notesSince` returns them in this order and the dialog renders them in it, so
 * a person who skipped three releases reads the newest one at the top.
 *
 * Adding a release means adding an entry here and nothing else. The version
 * string has to match package.json's, because what the dialog compares against
 * is `app.getVersion()`.
 */

export type ReleaseHighlightKind = "new" | "improved" | "fixed";

export interface ReleaseHighlight {
  kind: ReleaseHighlightKind;
  text: string;
}

export interface ReleaseNote {
  version: string;
  /** ISO date, rendered as a plain Turkish date in the dialog. */
  date: string;
  /** One line under the version heading. Optional: most releases need none. */
  summary?: string;
  highlights: ReleaseHighlight[];
}

/**
 * The heading each kind is grouped under in the dialog, in the order the groups
 * appear: what is new first, then what got better, then what was broken.
 */
export const RELEASE_HIGHLIGHT_LABELS: Record<ReleaseHighlightKind, string> = {
  new: "Yeni",
  improved: "İyileştirmeler",
  fixed: "Düzeltmeler",
};

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "0.5.8",
    date: "2026-12-30",
    highlights: [
      {
        kind: "improved",
        text: "Yeni sürümler artık uygulama açıkken de bulunuyor, bunun için uygulamayı kapatıp açman gerekmiyor.",
      },
      {
        kind: "improved",
        text: "Daha az bildirim çıkıyor: sonucunu zaten ekranda gördüğün işlemler için ayrıca bildirim gelmiyor.",
      },
      {
        kind: "improved",
        text: "Türkiye Turu'nda ejderha uçarken artık kanat çırpıyor ve ses çıkarmıyor.",
      },
      {
        kind: "fixed",
        text: "Uygulama güncelken Ayarlar'da yeni sürüm bulunmuş gibi görünmesi düzeltildi.",
      },
    ],
  },
  {
    version: "0.5.7",
    date: "2026-12-29",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'nda artık tek seferde birden çok ev dikebiliyorsun. Evlerin hangi şehirlere gideceği kartta yazıyor.",
      },
      {
        kind: "improved",
        text: "Türkiye Turu bitince kazanan konfetiler altında dans ediyor. Sonuç ekranındaki yazılar ayrı pencerede de rahat okunuyor.",
      },
      {
        kind: "improved",
        text: "Wi-Fi'den yayın izlerken görüntü daha az bulanıklaşıyor.",
      },
      {
        kind: "fixed",
        text: "Bazı ekranlar paylaşılırken görüntünün durup durup küçülmesi düzeltildi.",
      },
      {
        kind: "fixed",
        text: "Bazı bilgisayarlardan yapılan yayınlar sık sık bulanıklaşıyordu, düzeltildi.",
      },
      {
        kind: "fixed",
        text: "Odadaki bir arkadaşının zayıf bağlantısı artık senin ses bağlantını sarı göstermiyor.",
      },
    ],
  },
  {
    version: "0.5.6",
    date: "2026-12-27",
    highlights: [
      {
        kind: "fixed",
        text: "Ekran paylaşımında görüntünün sık sık bulanıklaşmasına yol açan hatalar düzeltildi.",
      },
      {
        kind: "fixed",
        text: "Tüm ekranını paylaşan bazı kişilerin yayını düşük kaliteyle gidiyordu, düzeltildi.",
      },
    ],
  },
  {
    version: "0.5.5",
    date: "2026-12-27",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'na koyu görünüm geldi: Ayarlar'dan ya da oyun içindeki Menü'den Açık veya Koyu seçilir, harita gündüz kalır.",
      },
      {
        kind: "fixed",
        text: "Oyun ayrı pencereye alındığında F ile ejderhayı uçurmak artık çalışıyor.",
      },
    ],
  },
  {
    version: "0.5.4",
    date: "2026-12-27",
    highlights: [
      {
        kind: "fixed",
        text: "Türkiye Turu'nda iflas ettikten sonra uçan ejderha artık kanat çırpıyor, donuk kalmıyor.",
      },
    ],
  },
  {
    version: "0.5.3",
    date: "2026-12-27",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'nda ejderha yenilendi: yakına yürüyor, uzağa kanat çırpıp uçarak gidiyor.",
      },
      {
        kind: "new",
        text: "Ejderhayla oynuyorsan sıra sende değilken F'ye basıp havalan, fareyi basılı tutup gezdir. İflas etsen de uçabilirsin, masadaki herkes görür.",
      },
    ],
  },
  {
    version: "0.5.2",
    date: "2026-12-26",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu artık sesli: zar, piyon, para ve kart sesleri var, sıra sana gelince de haber veriyor.",
      },
      {
        kind: "new",
        text: "Oyunun sesini Menü'den kısıp açabilir, üstteki hoparlör düğmesiyle kapatabilirsin.",
      },
    ],
  },
  {
    version: "0.5.1",
    date: "2026-12-26",
    highlights: [
      {
        kind: "fixed",
        text: "Türkiye Turu'nda beyaz görünen ejderha artık kendi renkleriyle görünüyor.",
      },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-12-26",
    summary: "Türkiye Turu'nda yeni karakterler, ayrı oyun penceresi ve daha kolay takas.",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'na iki yeni karakter geldi: kurye ve ejderha.",
      },
      {
        kind: "new",
        text: "Oyunu kendi penceresine alabilirsin. Üst çubuktan Connect ile oyun arasında tek tıkla geçiliyor, sıra sana gelince orada yazıyor.",
      },
      {
        kind: "new",
        text: '"Takip" düğmesi kamerayı sırası gelen oyuncuda tutuyor.',
      },
      {
        kind: "new",
        text: "Bir yeri almayan oyuncu o yerin açık artırmasına katılamıyor. Artırma yerin yarı fiyatından başlıyor.",
      },
      {
        kind: "improved",
        text: "Takas ekranı yenilendi: haritayı ve bütün kartları görerek teklif hazırlıyorsun.",
      },
      {
        kind: "improved",
        text: "Sağ tuşla haritayı kaydırabilirsin. Kartlarda bölgenin tamamı senin olunca alınan kira da yazıyor.",
      },
      {
        kind: "fixed",
        text: "Bazı bilgisayarlarda bozuk görünen yer adları ve fiyatlar düzeldi.",
      },
    ],
  },
  {
    version: "0.4.7",
    date: "2026-12-26",
    summary: "Türkiye Turu yenilendi: takımlı oyun, sınırsız oyun ve daha kolay okunan bir tahta.",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'nu artık takım olarak da oynayabilirsiniz. Takım arkadaşları birbirine kira ödemiyor.",
      },
      {
        kind: "new",
        text: "Sınırsız oyunda tur sayısı yok, son kalan kazanıyor.",
      },
      {
        kind: "new",
        text: "Oyun kendi başlangıç ekranıyla açılıyor. Açık masaları orada görüp katılabilirsin.",
      },
      {
        kind: "new",
        text: "Takımlı ve sınırsız masaları yalnız bu sürüme geçenler görüyor. Arkadaşın görmüyorsa önce Connect'i güncellemeli.",
      },
      {
        kind: "improved",
        text: "Bir yere gelince o yerin kartı ve kirası sağ üstte açılıyor. Kendi yerlerin altta küçük kartlar halinde duruyor.",
      },
      {
        kind: "improved",
        text: "Bir yerin kimin olduğu altındaki renkten ve yüzden belli oluyor. Havalimanı, liman ve santraller öbür yerlerden ayrı görünüyor.",
      },
      {
        kind: "improved",
        text: "Çift atınca zarlar ışıldayıp yıldız saçıyor. Kamera butonları hep ekranda.",
      },
    ],
  },
  {
    version: "0.4.6",
    date: "2026-12-25",
    summary: "Arkadaşlarınla oynayabileceğin yeni bir oyun var: Türkiye Turu.",
    highlights: [
      {
        kind: "new",
        text: "Türkiye Turu'nda Türkiye'yi gezip şehir alıyor, ev dikiyor, kira topluyorsun. 2-6 kişiyle oynanıyor.",
      },
      {
        kind: "new",
        text: "Masaya oturunca oklarla karakterini seçiyorsun.",
      },
      {
        kind: "new",
        text: "Oyunu Oyunlar sayfasının en üstünde bulabilirsin.",
      },
    ],
  },
  {
    version: "0.4.5",
    date: "2026-12-22",
    highlights: [
      { kind: "fixed", text: "Ekran paylaşımındaki takılma giderildi, görüntü akıcı geliyor." },
      { kind: "fixed", text: "Paylaşılan görüntünün bir an geri gidip gelmesi düzeltildi." },
      { kind: "fixed", text: "Paylaşımda kısa bir sessizlikten sonra sesin başının kesilmesi düzeltildi." },
      { kind: "improved", text: "Paylaşılan ekran daha kısa sürede netleşiyor." },
    ],
  },
  {
    version: "0.4.4",
    date: "2026-12-22",
    highlights: [
      {
        kind: "improved",
        text: "Ekran paylaşımı daha net ve daha akıcı.",
      },
      {
        kind: "fixed",
        text: "İnterneti yavaş olan kişide izlediği ekran paylaşımı artık donmuyor; görüntü gerekirse bir süre küçülüp akmaya devam ediyor.",
      },
      {
        kind: "fixed",
        text: "İnternet kısa süre kesilince ekran paylaşımı daha çabuk geri geliyor.",
      },
    ],
  },
  {
    version: "0.4.3",
    date: "2026-12-22",
    highlights: [
      {
        kind: "new",
        text: "Ekran paylaşımı yeni yöntemle çalışıyor: görüntü daha akıcı, ses daha temiz. Mac'te bu paylaşımlar şimdilik görünmüyor.",
      },
      {
        kind: "fixed",
        text: "Ekran paylaşımı penceresindeki ölçülen yükleme hızı artık doğru gösteriliyor.",
      },
    ],
  },
  {
    version: "0.4.2",
    date: "2026-12-21",
    highlights: [
      {
        kind: "new",
        text: "Ekran paylaşımında yeni bir yöntem deneniyor. Şimdilik yalnız birkaç kişide açık; onların paylaşımını izleyebilmek için bu sürüm gerekiyor.",
      },
    ],
  },
  {
    version: "0.4.1",
    date: "2026-11-27",
    highlights: [
      {
        kind: "new",
        text: "Sunucu ayarları artık ayrı bir sayfada açılıyor.",
      },
      {
        kind: "improved",
        text: "Sunucu içinde birinin profil kartında artık o sunucudaki rolü görünüyor.",
      },
      {
        kind: "fixed",
        text: "Sesli odadayken başka bir sunucuya geçince oda listesi kişi kutularının üstüne karışıyordu. Artık ses alttaki çubukta sürüyor; çubuğa tıklayınca odana dönüyorsun.",
      },
      {
        kind: "fixed",
        text: "Silinen bir sunucu Keşfet'te görünmeye devam edebiliyordu.",
      },
      {
        kind: "fixed",
        text: "Ses bağlantısı kartı artık yalnız senin bağlantını gösteriyor; başkasının kötü bağlantısı seninkini kırmızı göstermiyor.",
      },
    ],
  },
  {
    version: "0.4.0",
    date: "2026-11-27",
    summary: "Artık kendi sunucunu kurabilirsin.",
    highlights: [
      {
        kind: "new",
        text: "Artık kendi sunucunu kurabilirsin: odaların, üyelerin ve moderatörlerin sana ait.",
      },
      {
        kind: "new",
        text: "Sunuculara davet koduyla, Keşfet listesinden ya da katılma isteğiyle girebilirsin.",
      },
      {
        kind: "new",
        text: "Eski topluluğumuz NIGHT sunucusunda, her şey yerinde duruyor.",
      },
      {
        kind: "improved",
        text: "Sol sütunda sunucuların ve sekmeler bir arada; sunucuya basınca odaları açılır.",
      },
      {
        kind: "improved",
        text: "Emojiler, DJ listesi ve oyun skorları artık her sunucunun kendine ait.",
      },
      {
        kind: "improved",
        text: "Başka bir odaya geçince kamera ve ekran paylaşımın kapanıyor.",
      },
      {
        kind: "improved",
        text: "Bağlantın kopunca sesli odaya daha hızlı dönüyorsun.",
      },
      {
        kind: "improved",
        text: "Uygulama daha az internet harcıyor; sohbetteki fotoğraflar bir kez iniyor, sonra hemen açılıyor.",
      },
      {
        kind: "fixed",
        text: "Kulaklık değişince ya da bilgisayar uykudan uyanınca diğerlerinin sesi bazen gelmiyordu. Artık kendiliğinden geri geliyor.",
      },
      {
        kind: "fixed",
        text: "Mikrofon çıkarılıp takılınca sesin farklı duyulabiliyordu. Artık ayarların korunuyor.",
      },
    ],
  },
  {
    version: "0.3.7",
    date: "2026-11-16",
    highlights: [
      {
        kind: "fixed",
        text: "Ses bağlantısı göstergesi ping düşükken bile \"zayıf\" diyebiliyordu. Artık yalnız senin bağlantını ölçüyor; sessizdeki biri ya da bağlantısı kötü tek bir kişi seni zayıf göstermiyor.",
      },
      {
        kind: "improved",
        text: "Ses bağlantısı penceresi sadeleşti: ping ve tahmini gecikmeyi görüyorsun. Ayrıntılı ölçümler yöneticilere açık.",
      },
    ],
  },
  {
    version: "0.3.6",
    date: "2026-11-09",
    highlights: [
      {
        kind: "fixed",
        text: "Windows'ta animasyonlar kapalıyken bir pencere kapanınca uygulamanın tıklanamaz hâle gelip donması düzeltildi.",
      },
      {
        kind: "fixed",
        text: "Sohbete art arda görsel yapıştırıp göndermek artık çalışıyor.",
      },
      {
        kind: "fixed",
        text: "Sesli oda kurarken yazdığın kişi sayısı artık uygulanıyor.",
      },
      {
        kind: "fixed",
        text: "Rahatsız etmeyin seçiliyken çevrimiçi görünmüyorsun.",
      },
      {
        kind: "new",
        text: "Lobi listesinde bir odanın üstüne gelince, katılmadan sohbetini açabilirsin.",
      },
      {
        kind: "new",
        text: "Ayarlar › Yayın'dan, başka pencereye geçsen de kendi önizlemenin oynamaya devam etmesini seçebilirsin.",
      },
      {
        kind: "improved",
        text: "Oda kurma ve oda ayarları pencereleri daha geniş; Genel, Erişim ve İzinler sekmeleri var. Oda kurarken izinleri de seçebilirsin.",
      },
      {
        kind: "improved",
        text: "Hata ve uyarı mesajları artık anlaşılır Türkçe. Büyütülen görselin alt düğmeleri de daha net.",
      },
    ],
  },
  {
    version: "0.3.5",
    date: "2026-11-03",
    highlights: [
      {
        kind: "new",
        text: "Yayın bittiğinde, biri yayınını izlemeyi bıraktığında, başka bir odaya taşındığında ve bağlantın kopup geri geldiğinde de kısa bir ses çalıyor. Bağlantı seslerini Ayarlar › Ses › Bildirim sesleri'nden kapatabilirsin.",
      },
      {
        kind: "new",
        text: "Odanın sahibiysen, kendi odanda bir üyeyi susturabilirsin. Susturma yalnızca o odada geçerli.",
      },
      {
        kind: "improved",
        text: "Yenilikler penceresi daha geniş ve okunaklı: değişiklikler türüne göre gruplu, eski sürümlere soldaki listeden bakabilirsin.",
      },
    ],
  },
  {
    version: "0.3.4",
    date: "2026-11-03",
    highlights: [
      {
        kind: "fixed",
        text: "Bas-konuşu açınca mikrofon hemen kapanıyor; sesin yalnızca tuşu basılı tuttuğunda gidiyor.",
      },
    ],
  },
  {
    version: "0.3.3",
    date: "2026-11-03",
    highlights: [
      {
        kind: "new",
        text: "Windows'ta bas-konuş, Connect arka plandayken ya da önde bir oyun açıkken de çalışıyor.",
      },
      {
        kind: "new",
        text: "Bas-konuş için bir tuş, birlikte basılan tuşlar (örneğin Ctrl + T) ya da farenin yan tuşu seçilebiliyor. Tuş artık baştan atanmamış geliyor; Ayarlar › Ses › Bas-konuş tuşu'ndan seçebilirsin.",
      },
      {
        kind: "new",
        text: "Odaya biri girip çıktığında ve yayın başladığında kısa bir ses çalıyor. Seviyesini ve hangi olaylarda çalacağını Ayarlar › Ses › Bildirim sesleri'nden seçebilirsin.",
      },
      {
        kind: "improved",
        text: "Connect donarsa kapatıp açmana gerek kalmadan kendini birkaç saniyede toparlıyor.",
      },
      {
        kind: "fixed",
        text: "Odada mikrofonunu değiştirince konuşma halkan hemen yanıyor; art arda taşındığında doğru odada kalıyorsun.",
      },
    ],
  },
  {
    version: "0.3.2",
    date: "2026-10-31",
    highlights: [
      {
        kind: "new",
        text: "Connect açılırken yeni bir açılış animasyonu oynuyor; pencereyi simge tepsisinden açtığında da.",
      },
      {
        kind: "new",
        text: "Bundan sonraki güncellemelerde, kurulum sürerken ne kadarının bittiğini gösteren küçük bir pencere açılacak.",
      },
      {
        kind: "new",
        text: "Kopyaladığın bir resmi sohbete Ctrl+V ile yapıştırıp gönderebilirsin.",
      },
      {
        kind: "improved",
        text: "Sol alttaki karta basınca durum menüsü, soldaki profil resmine basınca profil kartın açılıyor.",
      },
      {
        kind: "fixed",
        text: "Lobilerde sol altta yüzün iki kez görünmüyor.",
      },
    ],
  },
  {
    version: "0.3.1",
    date: "2026-10-31",
    highlights: [
      {
        kind: "improved",
        text: "Bildirimler yenilendi: üst ortada çıkıyor, birden çok bildirim üst üste duruyor. Üzerine gelince açılıyor, sen okurken kapanmıyor.",
      },
      {
        kind: "improved",
        text: "Ekran paylaşma penceresi daha hızlı açılıyor.",
      },
      {
        kind: "new",
        text: "Durumların artık simgesi var. Seçtiğin durum uygulamayı kapatıp açınca da korunuyor; \"Çevrimdışı görün\" artık gerçekten çalışıyor.",
      },
      {
        kind: "improved",
        text: "Ses efektleri, müzik ve oda ayarları pencereleri yenilendi; ses seviyeleri artık birer birer ayarlanıyor.",
      },
      {
        kind: "fixed",
        text: "Profil resimleri yerine tam oturuyor ve odadaki herkesin resmi görünüyor. Resmi olmayanlarda sade bir kişi simgesi var.",
      },
      {
        kind: "fixed",
        text: "Yayını izlemeyi bırakınca \"Yayını izle\" düğmesi geri geliyor.",
      },
      {
        kind: "fixed",
        text: "Lobide kutuların pencereden taşması, \"En yeni mesajlara git\" düğmesi ve İstekler sekmesindeki sayı düzeltildi.",
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-10-31",
    summary: "Connect yepyeni bir görünümle geliyor ve artık Mac'te de var.",
    highlights: [
      {
        kind: "new",
        text: "Yeni görünüm: Arkadaşlar, Lobiler, sohbetler, Oyunlar, Fırsatlar ve Ayarlar baştan tasarlandı. Bütün sayfalara soldaki menüden geçiliyor; \"Çıkış yap\" sol alttaki profil resminin menüsünde. Yeni görünüm şimdilik yalnız koyu renkte.",
      },
      {
        kind: "new",
        text: "Yeni logo, yeni giriş ve kayıt ekranları.",
      },
      {
        kind: "improved",
        text: "Menüler, onay pencereleri ve bildirimler daha sade ve anlaşılır. Silme ya da arkadaşlıktan çıkarma gibi işlerden önce ne olacağı açıkça yazıyor. Bildirimler sağ üstte çıkıyor; bir şey ters giderse nedeni düz bir dille anlatılıyor.",
      },
      {
        kind: "new",
        text: "Mesajlara sağ tıklayınca tepki, yanıtla, düzenle, kopyala ve sil seçenekleri açılıyor. Odalara sağ tıklayınca da bir menü çıkıyor.",
      },
      {
        kind: "new",
        text: "Connect artık Mac'te de var (Apple işlemcili ve Intel Mac'ler). macOS ilk açılışta uygulamayı engellerse Sistem Ayarları › Gizlilik ve Güvenlik'te \"Yine de Aç\"a bas. Mac'te güncellemeler kendiliğinden kurulmaz: yeni sürüm çıkınca üst çubuktaki \"İndir\" düğmesi indirme sayfasını açar.",
      },
      {
        kind: "improved",
        text: "Gürültü engelleme yenilendi: klavye, fan ve arka plan sesleri daha iyi temizleniyor. Konuşmadığın anlarda mikrofonundan karşıya ses gitmiyor.",
      },
      {
        kind: "improved",
        text: "Gürültü engellemedeki Doğal, Dengeli ve Agresif seçenekleri artık gerçekten ne kadar gürültü temizleneceğini belirliyor.",
      },
      {
        kind: "new",
        text: "Gönderdiğin mesaj anında görünüyor. Gitmezse yanında \"Tekrar dene\" çıkıyor; mesaj kaybolmuyor, iki kez de gitmiyor.",
      },
      {
        kind: "improved",
        text: "Uzun sohbet geçmişleri ve kalabalık arkadaş listeleri beklemeden açılıyor, kaydırırken takılmıyor.",
      },
      {
        kind: "improved",
        text: "Odalardaki değişiklikler (biri girdiğinde, çıktığında, susturulduğunda) listeye anında yansıyor.",
      },
      {
        kind: "improved",
        text: "Profil resimleri bir kez indirilip saklanıyor; uygulama daha hızlı açılıyor ve daha az internet kullanıyor.",
      },
      {
        kind: "new",
        text: "Uygulama kapattığın yerde ve boyutta açılıyor.",
      },
      {
        kind: "new",
        text: "Bilgisayar açılırken başlatılırsa uygulama pencere açmadan sistem tepsisinde başlıyor.",
      },
      {
        kind: "improved",
        text: "Sunucu güncellenirken bağlantı beklemeden geri geliyor.",
      },
      {
        kind: "improved",
        text: "E-posta adresini değiştirirken şifren soruluyor; şifreni değiştirince oturumun kapanmıyor.",
      },
      {
        kind: "fixed",
        text: "Uygulama donar ya da çökerse sayfa kendiliğinden yeniden yükleniyor. Ayarların ve oturumun yarıda kalan bir kayıt yüzünden silinmiyor.",
      },
      {
        kind: "fixed",
        text: "\"Küçültünce sistem tepsisine gönder\" ayarı yeniden çalışıyor.",
      },
      {
        kind: "improved",
        text: "Uygulamanın altyapısı güncellendi; güvenlik düzeltmeleri bu sürümle geliyor.",
      },
    ],
  },
  {
    version: "0.2.10",
    date: "2026-10-16",
    highlights: [
      {
        kind: "improved",
        text: "Ekran paylaşımı, ekran durgunken (menüdeyken, beklerken, oyun duraklatılmışken) çok daha az internet kullanıyor. Görüntü kalitesi aynı kalıyor.",
      },
      {
        kind: "improved",
        text: "Yayına biri katıldığında ya da biri yayını küçük pencerede izlemeye geçtiğinde, diğer izleyicilerde görülen anlık takılma azaldı.",
      },
      {
        kind: "improved",
        text: "Yayın yaparken internetin bir anlığına durursa (çoğunlukla Wi-Fi'da), senin sesin ve diğerlerinin sesi daha çabuk geri geliyor.",
      },
      {
        kind: "improved",
        text: "Bağlantın kısa bir süre gidip geldiğinde odaya daha hızlı dönüyorsun.",
      },
      {
        kind: "fixed",
        text: "Bazı Intel ekran kartlı bilgisayarlardan yapılan birebir görüntülü aramalarda görüntünün donup kalması düzeldi.",
      },
    ],
  },
  {
    version: "0.2.9",
    date: "2026-10-04",
    highlights: [
      {
        kind: "new",
        text: "Birebir aramalar artık uçtan uca şifreli: konuşmanı sunucu dahil kimse dinleyemez. Aramadaki kilidin üzerine gelince güvenlik kodunu görürsün; karşı taraftaki kodla aynıysa arada kimse yok.",
      },
      {
        kind: "new",
        text: "Hesabını iki adımlı doğrulamayla koruyabilirsin: Ayarlar > Güvenlik. Açınca girişte telefonundaki doğrulama uygulamasının kodu da sorulur.",
      },
      {
        kind: "new",
        text: "Bir yayını izlemeden önce ne paylaşıldığını görebilirsin: CANLI etiketinin üzerine gelince küçük bir önizleme çıkıyor.",
      },
      {
        kind: "improved",
        text: "Oyun oynarken yayın açtığında oyun daha az yavaşlıyor. Yayını başlatırken bir oyun açıksa, oyunu en az etkileyen kalite de gösteriliyor.",
      },
      {
        kind: "fixed",
        text: "\"Devam eden bir aramanız var\" uyarısı, arama bittiğinde artık kendiliğinden kayboluyor.",
      },
    ],
  },
  {
    version: "0.2.8",
    date: "2026-10-03",
    highlights: [
      {
        kind: "new",
        text: "Arkadaşlarının oynadığı oyunlar artık oyunun kendi simgesiyle görünüyor: Arkadaşlar sayfasının üstünde, profil kartında ve sohbet başlığında.",
      },
    ],
  },
  {
    version: "0.2.7",
    date: "2026-10-03",
    highlights: [
      {
        kind: "improved",
        text: "Arkadaşlarının oynadığı oyunlar daha iyi tanınıyor. Marvel Rivals, Battlefield 6, Among Us, Zula, Metin2 ve Knight Online dahil 40'a yakın oyun eklendi.",
      },
      {
        kind: "fixed",
        text: "Bilgisayarda Minecraft dışında bir Java programı açıkken artık yanlışlıkla \"Minecraft oynuyor\" görünmüyor.",
      },
    ],
  },
  {
    version: "0.2.6",
    date: "2026-10-03",
    highlights: [
      {
        kind: "fixed",
        text: "Yönetim panelindeki sunucu ayarları (bakım modu, davetle kayıt, mesaj saklama süresi ve diğerleri) artık gerçekten kaydediliyor.",
      },
    ],
  },
  {
    version: "0.2.5",
    date: "2026-10-03",
    highlights: [
      {
        kind: "new",
        text: "Arkadaşlarının hangi oyunu oynadığı artık profil kartında, Arkadaşlar sayfasında ve sohbet başlığında görünüyor.",
      },
      {
        kind: "fixed",
        text: "\"Şifremi unuttum\" ve e-posta doğrulama kodları artık herkese ulaşıyor.",
      },
      {
        kind: "new",
        text: "Önemli bir güncelleme çıktığında uygulama bunu açıkça söylüyor ve \"Tamam\"a basınca kendini güncelliyor. Güncelleme bitene kadar uygulama kullanılamıyor.",
      },
    ],
  },
  {
    version: "0.2.4",
    date: "2026-10-03",
    highlights: [
      {
        kind: "improved",
        text: "Ekran paylaşımı çok daha akıcı. Ekran sabitken de izleyenlerde takılma olmuyor.",
      },
      {
        kind: "fixed",
        text: "Lobideyken bağlantı kısa bir süre koptuğunda lobi görünümü kaybolmuyor. Uygulama kendiliğinden yeniden deniyor ve hata mesajları sadeleşti.",
      },
      {
        kind: "improved",
        text: "Yönetim panelinde aktif oturumlar her cihaz için tek satır olarak görünüyor.",
      },
    ],
  },
  {
    version: "0.2.3",
    date: "2026-10-03",
    highlights: [
      {
        kind: "fixed",
        text: "Geniş ekranlardan yapılan yayınlar, küçük pencereden izleyenlere de net gidiyor ve bilgisayarı daha az yoruyor.",
      },
    ],
  },
  {
    version: "0.2.2",
    date: "2026-10-03",
    summary: "Ekran paylaşımı daha net ve daha akıcı; profil resimleri her yerde görünüyor.",
    highlights: [
      {
        kind: "improved",
        text: "Ekran paylaşımı daha net görünüyor, özellikle oyun ve video gibi hareketli görüntülerde.",
      },
      {
        kind: "fixed",
        text: "İnternetin bir anlığına yavaşladığında yayının kalitesi artık kalıcı olarak düşmüyor; bağlantı düzelince kendiliğinden eski haline dönüyor.",
      },
      {
        kind: "improved",
        text: "Yayın başlatırken \"Otomatik\" seçeneği artık akıcılığı öne alıyor. Yazı ya da kod paylaşıyorsan \"Metin\"i seçersen yazılar net kalır.",
      },
      {
        kind: "improved",
        text: "İzlediğin yayınlar daha az takılıyor.",
      },
      {
        kind: "new",
        text: "Yayın sırasında bilgisayarın görüntüyü işlemekte zorlanırsa sana haber veriyoruz ve ne yapabileceğini söylüyoruz.",
      },
      {
        kind: "fixed",
        text: "Ayarlar'daki \"Donanım hızlandırma\" seçeneği kapatıldığında artık gerçekten kapanıyor.",
      },
      {
        kind: "fixed",
        text: "Profil resimleri artık her yerde görünüyor: kendi mesajlarında, oda sohbetinde ve liderlik tablosunda. Resimlerin kenarındaki renkli halka da kaldırıldı.",
      },
    ],
  },
  {
    version: "0.2.1",
    date: "2026-10-03",
    summary: "Ses daha erken geliyor, bağlantı kopmalara daha dayanıklı; Ayarlar, Yönetim, Oyunlar ve Kampanya sayfaları yenilendi.",
    highlights: [
      {
        kind: "improved",
        text: "Bir odaya girdiğinde diğerlerinin sesi daha erken geliyor: bağlantı kurulurken ses de hazırlanıyor.",
      },
      {
        kind: "improved",
        text: "Uygulama sunucuya artık tek bağlantıyla bağlanıyor. Kısa internet kopmalarında kendiliğinden ve daha hızlı toparlanıyor; arkadaşların seni bir anlığına çevrimdışı görmüyor.",
      },
      {
        kind: "fixed",
        text: "İnternet geri geldiğinde ya da bilgisayar uykudan uyandığında, sağlam olan bağlantılar gereksiz yere yeniden kurulmuyor.",
      },
      {
        kind: "fixed",
        text: "Birebir görüşme sırasında sol alttaki bağlantı kartı \"Lobiye bağlı değil\" yazıyordu.",
      },
      {
        kind: "fixed",
        text: "Müzik botu: şarkıların son saniyesi artık kesilmiyor, ses sunucusu yeniden başlarsa müzik kaldığı yerden devam ediyor.",
      },
      {
        kind: "improved",
        text: "Ayarlar sayfaları tek düzende: her bölüm başlıklı kartlarda, simgeli satırlarla.",
      },
      {
        kind: "improved",
        text: "Yönetim paneli gruplanmış yan menüyle yenilendi; tablolar dizüstü ekranlarda da taşmıyor.",
      },
      {
        kind: "improved",
        text: "Oyunlar ve Kampanya sayfaları uygulamanın geri kalanıyla aynı görünümde. Rekorlar, masa doluluğu ve kategori sayıları menü satırlarının sonunda.",
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-10-02",
    summary: "Uygulamanın tamamı yeni tasarımda; aramalar artık sohbet geçmişinde.",
    highlights: [
      {
        kind: "new",
        text: "Aramalar sohbette görünüyor: biten aramalar süresiyle, cevapsız ve reddedilen aramalar kırmızıyla. Cevapsız bir aramanın yanındaki \"Geri ara\" ile tek tıkla geri arayabilirsin.",
      },
      {
        kind: "improved",
        text: "Lobi araç çubuğu yenilendi: düğmeler yuvarlak, kapalı mikrofon ve kulaklık kırmızı görünüyor. Sol alttaki kontroller de aynı kuralla çalışıyor.",
      },
      {
        kind: "new",
        text: "Oda başlığında odada ne kadar süredir olduğun görünüyor. Görüşmede de süre ve bağlantı kalitesi sahnenin köşesinde.",
      },
      {
        kind: "improved",
        text: "Başka bir sayfadayken çalan ya da süren arama sol alttaki kontrol alanında duruyor; tıklayınca görüşmeye dönersin. Gelen arama kartından o kişinin aramalarını tek tıkla sessize alabilirsin.",
      },
      {
        kind: "new",
        text: "Sohbet listesinde her sohbetin son mesajı görünüyor. Bekleyen arkadaşlık istekleri Arkadaşlar satırında sayılıyor; sohbet başlığında kişinin hangi odada ya da oyunda olduğu yazıyor.",
      },
      {
        kind: "new",
        text: "Arkadaşlar sayfasındaki menüden bir arkadaşının profilini açabilirsin.",
      },
      {
        kind: "improved",
        text: "Ayarlar ve Yönetim sayfaları yeni tasarıma geçti; tüm sayfalar aynı başlık ve seçim görünümünü kullanıyor. Tema artık iki kartla seçiliyor.",
      },
      {
        kind: "fixed",
        text: "Büyük pencerede sohbet açıkken kutucuklar bazen tek sütuna düşüp oda başlığının altına giriyordu.",
      },
      {
        kind: "fixed",
        text: "Bir aramadan iki taraf da ayrıldığında, önce ayrılanda \"devam eden bir aramanız var\" bandı kalıyordu.",
      },
      {
        kind: "fixed",
        text: "Sohbetteki profil çekmecesi açık temada da koyu görünüyordu.",
      },
    ],
  },
  {
    version: "0.1.107",
    date: "2026-10-02",
    highlights: [
      {
        kind: "fixed",
        text: "Ekran paylaşırken dar pencerede (sohbet açıkken) araç çubuğu iki satıra taşıyor, \"Lobiden Ayrıl\" düğmesi alta düşüyordu. Artık \"Yayında\" düğmesi küçülüyor ve araç çubuğu tek satırda kalıyor.",
      },
    ],
  },
  {
    version: "0.1.106",
    date: "2026-10-02",
    summary: "Sesli görüşmeler daha sağlam ve daha hızlı; arayüz baştan yenilendi.",
    highlights: [
      {
        kind: "improved",
        text: "Kısa bir internet kesintisinde görüşme baştan kurulmuyor: bağlantı birkaç saniyede kendini topluyor ve mikrofonun yeniden açılmıyor. Hızla oda değiştirirken de yersiz \"bağlantı koptu\" uyarısı çıkmıyor.",
      },
      {
        kind: "improved",
        text: "Odaya girince sesler daha çabuk geliyor: sunucuyla iki yerine tek bağlantı kuruluyor.",
      },
      {
        kind: "improved",
        text: "Ekran paylaşırken ses öncelikli. İnternetinin yükleme tarafı darsa görüntü biraz yumuşuyor, konuşman gecikmiyor ve kesilmiyor.",
      },
      {
        kind: "new",
        text: "Konuşan herkesin sesi aynı anda kayıplı geliyorsa, sorunun senin internet bağlantında olduğunu söyleyen bir uyarı çıkıyor.",
      },
      {
        kind: "fixed",
        text: "Bas-konuş tuşuna her basışta sesin ilk anı filtresiz gidebiliyordu. Artık mikrofon ilk andan itibaren gürültü engellemeden geçerek gidiyor.",
      },
      {
        kind: "fixed",
        text: "Kullandığın mikrofon ya da kulaklık çıkarılınca ses varsayılan cihazdan devam ediyor. Mikrofon susturulmuşken çıkarılsa bile artık çalışmaz hale gelmiyor; odadan çıkıp girmen gerekmiyor.",
      },
      {
        kind: "improved",
        text: "Bluetooth kulaklık, kendi mikrofonunu kullanmadığın sürece stereo ve temiz çalıyor. Kulaklığın mikrofonunu seçersen ses kalitesinin düşeceğini söyleyen bir uyarı çıkıyor.",
      },
      {
        kind: "new",
        text: "Ayarlar → Ses → Ses İşleme altına \"Ses seviyelerini dengele\" anahtarı eklendi. Açıkken yüksek ve alçak sesle konuşanlar birbirine daha yakın duyuluyor.",
      },
      {
        kind: "new",
        text: "Ayarlar → Bağlantı → Ağ Testi: bağlantını sunucuyla adım adım dener ve sorunun ağında mı sunucuda mı olduğunu gösterir.",
      },
      {
        kind: "new",
        text: "Bağlantı panelinde \"Tahmini Gecikme\": konuşulan sesin karşı tarafa yaklaşık kaç milisaniyede ulaştığını gösterir.",
      },
      {
        kind: "improved",
        text: "Arayüz yenilendi: giriş ekranı, bildirimler, pencereler, sağ tık menüleri ve lobi seçimi. Hata mesajları kısa ve teknik terim içermiyor.",
      },
      {
        kind: "new",
        text: "Arkadaşlar sayfasında odada ya da oyunda olan arkadaşların en üstte; tek tıkla odalarına katılabilirsin. 1:1 aramada yeni gelen arama kartı, çalan kutucuk ve görüşme süresi var.",
      },
      {
        kind: "fixed",
        text: "Arkadaşlar sayfasında sağ tık menüsü açılmıyordu, sohbet listesinde isimler küçük ve gri görünüyordu; ikisi de düzeltildi.",
      },
    ],
  },
  {
    version: "0.1.99",
    date: "2026-08-31",
    summary: "Ses yolu baştan sona elden geçti; bağlantı sorunları için relay eklendi.",
    highlights: [
      {
        kind: "fixed",
        text: "Kulaklıkta birkaç saniyede bir gelen tık sesi giderildi. Sistem varsayılanı dışında bir çıkış cihazı seçtiğinde ses iki farklı saate göre çalışıyordu; artık tek yoldan çıkıyor ve gecikme de bir miktar azaldı.",
      },
      {
        kind: "improved",
        text: "Herkesin sesi artık ayrı ayrı dengeleniyor. Eskiden mikrofonu yüksek olan tek bir kişi ya da yüksek sesli bir yayın, odadaki diğer herkesin sesini birlikte kısıyordu.",
      },
      {
        kind: "improved",
        text: "Mikrofon kalitesi 48'den 64 kbps'e çıkarıldı. Özellikle gürültü engelleme açıkken ses daha dolgun duyuluyor.",
      },
      {
        kind: "new",
        text: "Ayarlar → Ses altına yankı iptali anahtarı eklendi. Kulaklık kullanıyorsan kapatmak sesini daha doğal yapar; hoparlör kullananlar açık bırakmalı.",
      },
      {
        kind: "new",
        text: "Bağlantısı zayıflayan kişinin yanında uyarı simgesi çıkıyor, böylece sorunun kimde olduğu belli oluyor. Bağlantı panelinde ses kaybı oranı da görünüyor.",
      },
      {
        kind: "fixed",
        text: "Bas-konuş tuşuna her basışta odadaki tüm ses bağlantıları gereksiz yere yenileniyordu. Kaldırıldı; konuşma sırasında kopmalar azaldı.",
      },
      {
        kind: "improved",
        text: "Konuşan kişi göstergesi artık uygulamanın tamamını yeniden çizdirmiyor. Sohbet sırasında ekran paylaşımı gözle görülür şekilde daha akıcı.",
      },
      {
        kind: "improved",
        text: "İşlemci ekran paylaşımına yetişemediğinde yayın kendini otomatik olarak hafifletiyor: önce katman sayısını düşürüyor, gerekirse kodeği değiştiriyor.",
      },
      {
        kind: "fixed",
        text: "Kısıtlı ağlardan bağlanamayan kullanıcılar için relay sunucusu desteği eklendi. Kurumsal ağ ya da bazı mobil bağlantılarda görüntü ve ses artık kopmadan çalışıyor.",
      },
      {
        kind: "fixed",
        text: "Çıkış cihazı test sesi yanlış cihazdan çalıyordu; artık seçtiğin cihazdan çalıyor.",
      },
    ],
  },
  {
    version: "0.1.92",
    date: "2026-08-29",
    summary: "Müzik yeni bir pencereye taşındı, emote susturma artık kalıcı.",
    highlights: [
      {
        kind: "fixed",
        text: "Birinin sesli emotelerini susturduğunda bu ayar artık kalıcı. Eskiden uygulamayı kapatınca susturma sessizce siliniyordu, bir sonraki açılışta o kişinin emoteleri yeniden duyuluyordu.",
      },
      {
        kind: "new",
        text: "Müzik artık lobi altındaki müzik butonundan açılan bir pencerede. Bağlantıyı kutuya yapıştırıp Sıraya Ekle demen yeterli; duraklat, geç, kuyruğu temizle ve durdur için butonlar var. Komut yazmaya gerek yok.",
      },
      {
        kind: "fixed",
        text: "Müzik sesi düzeltildi. Parçalar konuşma sesinden çok daha yüksek geliyordu, bu yüzden ses ayarını kısmak da işe yaramıyordu. Artık her parça aynı ve konuşmanın altında bir seviyede çalıyor.",
      },
      {
        kind: "new",
        text: "Müzik çalarken bot da odada bir katılımcı gibi görünüyor, böylece sesin nereden geldiği belli oluyor.",
      },
      {
        kind: "fixed",
        text: "Sesli ve görüntülü ekranda kişi sayısı sıraya tam bölünmediğinde son sıradaki kareler sola yapışıyordu. Artık her sıra ortalanıyor.",
      },
      {
        kind: "fixed",
        text: "Ana lobiye sağ tıklayınca ayarlar açılıyor. Ana lobi yine silinemiyor, ama adı, kişi sınırı, şifresi ve özellikleri artık değiştirilebiliyor ve bu ayarlar kalıcı.",
      },
      {
        kind: "new",
        text: "Sağ tık menüsündeki oda ayarlarının tamamı yönetim panelinden de yapılabiliyor: oda şifresi ve kapatılan özellikler dahil.",
      },
      {
        kind: "new",
        text: "Yönetim panelinde bir kişiyi seçip IP'sini doğrudan yasaklayabilirsin; adres son girişinden alınır ve açık oturumları da kapatılır.",
      },
      {
        kind: "new",
        text: "Yönetici, bir hesabın görünen adını, profil resmini, afişini, hakkında yazısını veya e-postasını değiştirmesini tek tek kapatabiliyor. Kapatılan alan kullanıcının ayarlarında gerekçesiyle birlikte soluk görünür.",
      },
      {
        kind: "fixed",
        text: "Yönetim panelinde Sohbet bölümündeki Ekler sekmesi açılmıyordu, düzeltildi.",
      },
    ],
  },
  {
    version: "0.1.91",
    date: "2026-08-29",
    summary: "Şifre sıfırlama düzeldi, sesli emote basan artık belli oluyor.",
    highlights: [
      {
        kind: "fixed",
        text: "“Şifremi unuttum” ve e-posta doğrulama artık çalışıyor. E-postaya gelen kod 8 haneliydi ama kutucuk 6 haneden fazlasını kabul etmiyordu — yani kodu yazmanın imkânı yoktu. Kutucuk düzeltildi; kopyalarken araya karışan boşluklar da otomatik temizleniyor.",
      },
      {
        kind: "improved",
        text: "Şifre sıfırlama ve doğrulama ekranlarındaki hatalar artık Türkçe ve ne yapman gerektiğini söylüyor: kodun süresi mi dolmuş, yanlış mı yazılmış, yoksa yeni bir kod mu istemelisin.",
      },
      {
        kind: "new",
        text: "Sesli emote basan kişi belli oluyor. Bastığı sesin adı, o kişinin karesinin üstünde birkaç saniye beliriyor ve karesi bir kez vurgulanıyor. Birinin soundboard'ını susturmuş olsan bile rozeti görürsün.",
      },
      {
        kind: "improved",
        text: "Sesli emote'lara bekleme süresi eklendi, böylece kimse arka arkaya basarak odayı sese boğamıyor. Çok hızlı bastığında kaç saniye beklemen gerektiği yazıyor.",
      },
      {
        kind: "new",
        text: "Oda ayarlarından, o odada nelerin kullanılabileceğini tek tek açıp kapatabilirsin: sesli emote, yüklenen emoteler, oda sohbeti, dosya eki, kamera, ekran paylaşımı ve müzik. Kapattığın özellik yalnızca o odada kapanır, diğer odalar etkilenmez.",
      },
      {
        kind: "new",
        text: "Bir hesap yasaklandığında artık gerekçeyi ve varsa bitiş tarihini görüyor. Süreli yasaklar, süresi dolduğunda kendiliğinden kalkıyor.",
      },
      {
        kind: "new",
        text: "Yönetim paneline yeni bölümler eklendi: sohbet moderasyonu (mesaj arama, şikâyet kuyruğu, dosya ekleri), yönetici işlem geçmişi, o an yayında olanların listesi ve erişim denetimi.",
      },
      {
        kind: "new",
        text: "Bu pencereyi istediğin zaman tekrar açabilirsin: sağ üstte sürüm numarasının yanındaki soru işaretine bas.",
      },
    ],
  },
  {
    version: "0.1.75",
    date: "2026-08-20",
    summary: "Yan panel yenilendi, lobiler kategorilere ayrıldı.",
    highlights: [
      {
        kind: "new",
        text: "Lobiler artık “Sesli Odalar” ve “Mesaj Odaları” başlıkları altında toplanıyor. Başlığa tıklayarak kategoriyi katlayabilirsin; tercihin bir sonraki açılışta hatırlanır.",
      },
      {
        kind: "new",
        text: "Katlanmış bir kategori, o an bağlı olduğun odayı gizlemez ve okunmamış mesaj sayısını başlıkta gösterir.",
      },
      {
        kind: "improved",
        text: "Yan panelin görünümü elden geçirildi: yeni başlık düzeni, daha ince kaydırma çubuğu ve seçili odayı belirginleştiren yeni vurgu.",
      },
      {
        kind: "fixed",
        text: "Kampanyalar sayfasında kartlar ekrana sığdırılmaya çalışıldığı için eziliyor ve yalnızca kapak görselinin ince bir şeridi görünüyordu. Kartlar artık her zaman tam boyunda; sayfa başlığı ve sayfalama sabit kalırken yalnızca kart alanı kayıyor.",
      },
      {
        kind: "new",
        text: "Bu pencere: her güncellemeden sonraki ilk açılışta neyin değiştiğini gösterir.",
      },
    ],
  },
];

// The compare lives with the update contracts: the updater in the main process
// needs the same one to decide whether a release is mandatory for this build.
export { compareVersions };

/**
 * The notes to show somebody who last saw `lastSeenVersion` and is now running
 * `currentVersion`.
 *
 * Skipping releases is the normal case, not the exception — the updater is
 * silent and somebody who has not opened the app for a month arrives several
 * versions later — so this returns every note in between rather than only the
 * newest one.
 *
 * `lastSeenVersion` of null is a profile that has never stored one: a fresh
 * install, or the first launch after this dialog shipped. Both get the notes
 * for the version they are actually running and nothing older, which is why
 * this is not simply "everything".
 */
export const notesSince = (
  currentVersion: string | null | undefined,
  lastSeenVersion: string | null,
): ReleaseNote[] => {
  if (!currentVersion) {
    return [];
  }

  return RELEASE_NOTES.filter((note) => {
    // A note for a version this build has not reached yet is not news, it is a
    // spoiler — and it happens whenever the changelog is written before the
    // release goes out.
    if (compareVersions(note.version, currentVersion) > 0) {
      return false;
    }

    if (lastSeenVersion === null) {
      return compareVersions(note.version, currentVersion) === 0;
    }

    return compareVersions(note.version, lastSeenVersion) > 0;
  });
};

/**
 * Every note this build is allowed to show, newest first.
 *
 * What the question-mark button next to the version opens. It is not
 * `RELEASE_NOTES` verbatim for the same reason `notesSince` filters: a note
 * written before its release goes out must not be readable from a build that
 * has not reached it.
 */
export const notesUpTo = (
  currentVersion: string | null | undefined,
): ReleaseNote[] => {
  if (!currentVersion) {
    return [];
  }

  return RELEASE_NOTES.filter(
    (note) => compareVersions(note.version, currentVersion) <= 0,
  );
};

/* -------------------------------------------------------------------------
   Which version this profile has already been shown
   ------------------------------------------------------------------------- */

const LAST_SEEN_VERSION_STORAGE_KEY = "ct.settings.lastSeenVersion";

export const readLastSeenVersion = (): string | null => {
  try {
    const raw = localStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY);
    return raw && raw.trim() !== "" ? raw : null;
  } catch {
    // A locked-down profile means the dialog opens once per launch rather than
    // once per update. Annoying, never fatal.
    return null;
  }
};

export const saveLastSeenVersion = (version: string): void => {
  try {
    localStorage.setItem(LAST_SEEN_VERSION_STORAGE_KEY, version);
  } catch {
    // Same trade as above.
  }
};
