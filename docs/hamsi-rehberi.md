# Hamsi Rehberi

Bu rehber Hamsi'yi baştan sona anlatır. Okuduktan sonra bir görevi açabilir, Claude'a yaptırabilir, kontrol
edip bitirebilirsiniz. Teknik terimler İngilizce kaldı. Komutlar da İngilizce.

---

## 1. Büyük resim

Hamsi, ekibin görev listesidir. Jira'nın yerini alır. Fark şu: işi çoğu zaman bir AI agent yapar.

- **Hamsi sunucuda çalışır.** Görevler, kararlar ve kayıtlar orada durur.
- **İşi sizin bilgisayarınızdaki Claude Code ya da Codex yapar.** Hamsi'nin kendisi hiçbir yapay zekâya bağlanmaz.
- **Görevi bir skill'e verirsiniz.** Agent o skill'i adım adım uygular. Modeli görevin önceliği seçer.
- **Kararı insan verir.** Tasarımı bir kişi onaylar. Görevi bir kişi bitirir. Deploy'u bir kişi yapar.
- **Her şey kayıtlıdır.** Hangi agent ne yaptı, kim çalıştırdı, hangi bilgisayarda: hepsi Hamsi'de görünür.

Bir görevin yolu şöyledir:

```
Yapılacak → (Tasarım) → Sürüyor → İnceleme → Test → Deploy → Bitti
```

Tasarım, Test ve Deploy yalnızca gerektiğinde vardır. İnceleme her zaman vardır.

---

## 2. İlk kurulum

### 2.1 Hamsi'yi çalıştırmak (yönetici, bir kez)

Hamsi PostgreSQL ile çalışır. Bilgisayarınızda PostgreSQL yok. Şirketin PostgreSQL sunucusunu kullanabilir
ya da PostgreSQL kurabilirsiniz.

1. Hamsi klasöründe `npm start` komutunu çalıştırın.
2. Tarayıcıda `http://localhost:4747` adresini açın.
3. Kurulum ekranı PostgreSQL bilgilerini sorar. Bilgileri girin. Hamsi bunları `.env` dosyasına yazar.
   Veritabanını başka uygulamalar da kullanıyorsa **Şema** alanına `hamsi` yazın. Hamsi o zaman yalnızca bu şemada çalışır.
4. Eski verileriniz (`hamsi-data/hamsi.db`) yeni veritabanına kendiliğinden taşınır.

### 2.2 Projeyi eklemek

**Yönetim paneli → Projeler → Yeni proje** ekranını açın.

- **Kod klasörü:** projenin bilgisayardaki klasörü. Örnek: `C:\Users\ali\Desktop\Acme\acme`
- **Doküman klasörü:** kodun içindeki `docs` klasörü. Hamsi bu klasörü kendisi bulur.

Kodun içinde `docs` klasörü yoksa önce boş bir `docs` klasörü oluşturun.

### 2.3 Hamsi kitini kurmak

Projeyi düzenleyin. En altta **Hamsi kiti** bölümü var. **Kiti kur** düğmesine basın.

Kit her projede `docs` klasörüne üç dosya ekler:

| Dosya | Ne işe yarar |
|---|---|
| `HAMSI.md` | Agent'a "bir görev nasıl yapılır" der. Kısadır. |
| `hamsi.py` | Görevi Hamsi'den çeker, raporu geri gönderir. Kurulum gerektirmez. |
| `hamsi.json` | Hamsi'nin adresi ve proje adı. Şifre içermez. |

`docs` klasörü boşsa kit başlangıç sayfalarını da ekler: `README.md`, `overview.md`, `testing.md`,
`conventions.md`, `governance.md`, `agents/` ve `task-types/`. Klasörde kendi belgeleriniz varsa bunları
eklemez. Hamsi'nin hazır görev tipleri kopya olmadan da çalışır.

Kit sizin dosyalarınızın üzerine yazmaz. Sildiğiniz bir başlangıç sayfasını da geri getirmez. Kod
klasörünün kökünde `CLAUDE.md` ya da `AGENTS.md` yoksa kısa bir tane koyar. Bu dosyalar Claude Code'a ve
Codex'e "dokümanlar burada" der. Belgelerin nasıl olması gerektiğini **Belge düzeni** sayfası anlatır
(bölüm 10).

### 2.4 Kendi bilgisayarınızda (herkes, bir kez)

1. **Claude Code kurulu olsun ve giriş yapılmış olsun.** Terminalde `claude` yazın. Giriş istenirse `/login` yazın.
2. **Python kurulu olsun.** Terminalde `python --version` yazın. Python 3 görünmeli.
3. **Token alın.** Hamsi'de **Profil ve Claude Code → Claude Code bağlantısı** bölümünde **Token oluştur** düğmesine basın.
4. **Token'ı kaydedin.** Projenin klasöründe şu komutu çalıştırın:

```powershell
python docs/hamsi.py login
```

Komut Hamsi'nin adresini ve token'ı sorar. Token bilgisayarınızda `~/.hamsi/config.json` dosyasında durur.
Repoya hiçbir zaman girmez.

---

## 3. Görev açmak

**Yeni görev** düğmesine basın. Şunları doldurun:

- **Proje**, **Tip**, **Sorumlu** ve **Öncelik**
- **Başlık** ve **Açıklama:** agent'ın ne yapacağını buraya yazın.
- **Skill:** işi yapacak skill. Liste projenin skill'lerini gösterir.
- **Çalıştıran:** Claude ya da Codex. Modeli siz seçmezsiniz, öncelik seçer.
- **Akış:** tasarım, inceleme, test ve deploy adımları (bölüm 7).

Kabul kriterleri ve ilgili dokümanlar **Ek bilgiler** bölümünde durur. Gerekirse doldurun.

Görevi açtıktan sonra **Ekler** bölümüne resim ekleyebilirsiniz: örnek bir tasarım ya da hatanın ekran
görüntüsü. Dosya seçin, sürükleyip bırakın ya da yapıştırın. PNG, JPEG, GIF ve WebP olur. Bir resim en fazla
5 MB, bir görev en fazla 20 resim alır. Hamsi resimleri projenin docs klasöründe `attachments/<KEY>/` altında
tutar. Brif bu resimlerin yolunu agent'a verir. Görevi silerseniz resimler çöpe gider.

Skill listesi şu klasörlerden gelir, bu sırayla: kod klasöründeki `skills/`, `docs/skills/`,
`.claude/skills/` ve `.agents/skills/`. Aynı skill iki yerde varsa listede bir kez çıkar. Görevi bir
skill'e verdiğinizde brif o skill'in adımlarını taşır. Agent skill'i adım adım uygular ve sizin yazdığınızı
yapar. Görevin skill'i varsa Hamsi kendi genel tip sayfasını brife koymaz. Projenin değiştirdiği tip sayfası
yine girer.

Tip seçince tipin varsayılanları gelir: tasarım adımı, skill ve kontrol edenler. İsterseniz
değiştirebilirsiniz. Tip seçmek zorunlu değil, "Tip yok" da olur.

| Tip | Ne zaman | Özel adım |
|---|---|---|
| Yeni özellik | Yeni bir şey ekleniyor | — |
| Hata düzeltme | Bir hata gideriliyor | Lab test zorunlu |
| Yeni tasarım | Yeni bir ekran | Önce HTML tasarım, sonra onay |
| Arayüz değişikliği | Mevcut ekranda değişiklik | Önce HTML tasarım, sonra onay |
| Backend | API, servis, veritabanı | — |
| Bakım | Refactor, güncelleme, temizlik | — |

### Modeli öncelik seçer

Siz yalnızca Claude ya da Codex seçersiniz. Modeli ve ne kadar düşüneceğini (efor, effort) görevin
önceliği belirler:

| Öncelik | Claude | Codex |
|---|---|---|
| P0 Acil | Opus 5.5 · maks | GPT-6 Astra · çok yüksek |
| P1 Yüksek | Opus 5.5 · orta | GPT-6 Astra · orta |
| P2 Normal | Sonnet 5.5 · maks | GPT-6.1 Sol · çok yüksek |
| P3 Düşük | Sonnet 5.5 · orta | GPT-6.1 Sol · orta |

Yönetici bu tabloyu **Yönetim paneli → Ayarlar → Modeller** ekranından değiştirir. Bir görevde modeli
elle seçerseniz o model geçerli olur. **Önceliğe bırak** düğmesi seçimi yeniden tabloya bırakır.

İyi bir görev tek bir değişikliktir. Kabul kriterleri kontrol edilebilir olmalı. "Hızlı olsun" yerine
"Liste 1 saniyede açılsın" yazın.

---

## 4. Görevi çalıştırmak

### Yol 1: Claude Code'a bir cümle (en kolayı)

Görevi açın. En üstte tek bir satır görürsünüz:

```
Do Hamsi task ACM-0012. Start with docs/HAMSI.md.
```

**Kopyala** düğmesine basın. Claude Code'u projenin klasöründe açın ve bu cümleyi yapıştırın. Masaüstü
uygulaması, terminal ya da IDE fark etmez.

Sonrasını Claude kendisi yapar:

1. `docs/HAMSI.md` dosyasını okur.
2. `python docs/hamsi.py start ACM-0012` komutunu çalıştırır. Bu komut görevi, uygulanacak skill'i, tipin kurallarını ve okunacak dokümanları getirir.
3. Skill'i adım adım uygulayarak işi yapar.
4. `python docs/hamsi.py done ACM-0012` ile raporu gönderir. Görev kendiliğinden İnceleme'ye geçer.

İlk seferde Claude, `hamsi.py` komutu için izin ister. İzin verin ve "her zaman izin ver" seçeneğini
seçin. Sonra bir daha sormaz.

İpucu: Kit kuruluysa cümleyi kopyalamanız bile gerekmez. Claude'a "ACM-0012'yi yap" demeniz yeter. Kökteki
`CLAUDE.md` ona yolu gösterir.

### Yol 2: Terminalde runner

Agent kendi başına çalışsın istiyorsanız projenin klasöründe şunu çalıştırın:

```powershell
python docs/hamsi.py run ACM-0012
```

Runner, görevde hangisi seçiliyse Claude Code'u ya da Codex'i gözetimsiz çalıştırır. Önce tasarımı ya da
işi yaptırır. Sonra inceleme ve test agent'ın ise onları da yaptırır. Bir kişinin karar vereceği yerde durur.
Tasarım onayını beklemesini isterseniz sonuna `--wait` ekleyin.

### Yol 3: Hamsi'den tek tık

Bilgisayarınızda projenin klasöründe şu komut açık kalsın:

```powershell
python docs/hamsi.py watch
```

Artık Hamsi'de görevin üstündeki **Bilgisayarımda çalıştır** düğmesi görevi sizin bilgisayarınıza gönderir.
Runner yalnızca sizin başlattığınız görevleri çalıştırır.

Bir kişi tasarımı ya da bir kontrolü onaylayınca sıradaki adım yine sizin bilgisayarınıza gelir. Görev
bitene ya da siz iptal edene kadar bu böyle sürer. Akışta görev "Bilgisayarda sırada" diye görünür.

### Kit kurulu değilse: komutu kopyalayın

Görevde **Kopyala ve başlat** düğmesine basın. Hamsi komutu kopyalar ve görevi Sürüyor aşamasına alır.
Kod klasöründe bir terminal açın. Komutu yapıştırıp Enter'a basın. Claude Code görevle birlikte açılır.

Komutun içinde bu göreve özel bir anahtar var. İş bitince Claude raporu bu anahtarla Hamsi'ye gönderir.
Görev de kendiliğinden İnceleme'ye geçer. Claude göndermeden önce `curl` komutu için izin ister. İzin verin.

Anahtar yalnızca o görevin o adımının raporunu gönderir. Başka bir görevi, sonraki adımı ya da Hamsi'nin
geri kalanını açamaz. İki hafta sonra da geçersiz olur. Sonraki adım için komutu yeniden kopyalayın.

Rapor gidemezse Claude raporu size gösterir. Claude Code'da `/copy` yazın. Görevde **Raporu kendiniz
yapıştırın** bölümünü açın. Raporu yapıştırıp **İncelemeye gönder** düğmesine basın.

---

## 5. Yeni tasarım ve arayüz değişikliği: önce HTML, sonra onay, sonra kod

"Yeni tasarım" ve "Arayüz değişikliği" tipindeki görevler iki adımda ilerler.

1. **Tasarım.** Agent tek parça bir HTML sayfası hazırlar: `docs/template-design/ACM-0012.html`. Sonra onaya gönderir. Görev **Tasarımda** bekler. Akışta "Tasarım onayı bekliyor" yazar.
2. **Onay.** Tasarım, Hamsi'de görevin içinde görünür. İsterseniz yeni sekmede açın. Beğendiyseniz **Tasarımı onayla** düğmesine basın. Beğenmediyseniz bir not yazın ve **Geri gönder** deyin. Agent notunuza göre yeniden tasarlar.
3. **Geliştirme.** Onaydan sonra geliştirme başlar. Görevi **Bilgisayarımda çalıştır** ile başlattıysanız runner geliştirmeye kendisi geçer. Yoksa görevi yeniden çalıştırın. Agent onaylanan tasarımı ve notunuzu görür. Tasarımı birebir koda döker.

Tasarımı yalnızca bir kişi onaylar. Agent kendi tasarımını hiçbir şekilde onaylayamaz.

Başka tipteki bir görevde de tasarım adımı açabilirsiniz. İş başlamadan önce akıştaki Tasarım anahtarını
açın.

Yeni tasarım ya da arayüz değişikliğinde Tasarım anahtarını kapatırsanız görev metni bunu açıkça yazar.
Agent örnek tasarım yapmaz, değişikliği doğrudan koda döker. İş başladıktan sonra anahtar kilitlenir.
Değiştirmek için görevi önce **Yapılacak** aşamasına geri alın.

---

## 6. Hata düzeltme ve lab test

"Hata düzeltme" tipinde agent önce hatayı gösteren bir test yazar. Test başta başarısız olur. Sonra agent
hatayı düzeltir ve test geçer.

Rapordan önce agent bir lab test dosyası yazar: `docs/memory/bugfix-lab-test-ACM-0012.md`. İçinde şunlar
bulunur:

- **Bug:** hata neydi, nasıl görülür
- **Test:** eklenen test ve onu çalıştıran komut
- **Before / After:** düzeltmeden önceki ve sonraki çıktı
- **Cause:** hatanın kısa nedeni

Hamsi, lab test olmadan agent'ın raporunu kabul etmez. İnceleyen ve test eden de bu dosyayı görür.

---

## 7. Akış: tasarım, inceleme, test ve deploy

Her görevin en üstünde **Akış** durur: Tasarım → Geliştirme → İnceleme → Test → Deploy → Bitti. Her adım
kimin yapacağını gösterir. Görevin atladığı adım kapalı görünür. Görevin bulunduğu adım parlar ve neyi
beklediğini yazar: "Tasarım onayı bekliyor", "Sıra agent'ta" gibi.

Adımları akışın üstünden ayarlarsınız:

- **Tasarım:** açıksa agent önce örnek bir HTML hazırlar. Sonra bir kişi onaylar.
- **İnceleme:** bir kişi, işi yapan agent (**Aynı agent**), bir skill ya da bir agent profili.
- **Test:** aynı seçenekler. Ya da "Test yok".
- **Deploy:** açıksa sonunda bir kişi deploy eder. Kapalıysa görev deploy adımını atlar.

İnceleyen bir skill ise agent o skill'in adımlarıyla kontrol eder. Örnek: `verify` ya da `ui-review`.
Akışta hangi agent'ın test ettiği de görünür.

Agent bir kontrolü yaptığında raporunu `VERDICT: PASS` ya da `VERDICT: CHANGES` ile bitirir. PASS görevi
ilerletir. CHANGES görevi geri yollar ve notu agent'a iletir.

Son adımı her zaman bir kişi atar. Agent son kontrolü geçirse bile görevi bir kişi bitirir.

Agent kontrolleri bir görevi üç kez geri gönderirse görev bir kişiyi bekler. Göz atın. Sonra görevdeki
**Agent devam etsin** düğmesine basın.

---

## 8. Hafıza (memory) klasörü

Hamsi her adımdan sonra `docs/memory/ACM-0012.md` dosyasını yeniden yazar. İçinde şunlar var:

- en üstte kısa bir **özet** (Summary): agent'ın raporundaki `## Summary` bölümü
- görevin kendisi, tipi, skill'i, kimin çalıştığı ve kimin kontrol ettiği
- tasarım bilgisi ve lab test bağlantısı
- son rapor ve kontrol notları
- her agent çalışması: ne zaman, hangi adım, hangi skill ya da agent, hangi model ve efor, hangi bilgisayar, sonuç, süre
- tüm geçmiş

Brif, agent'a raporuna `## Summary` ile başlamasını söyler. İki üç cümlelik bu özet notun başına girer.
Raporda özet yoksa Hamsi raporun ilk paragrafını özet yapar. Böylece her görevin notunda bir özet bulunur.

Agent'lar yeni bir işe başlamadan önce aynı kodla ilgili notları okur. Notlar İngilizcedir ve git'e girer.
`.gitignore` gerekmez. Eski notları istediğiniz zaman **Dokümanlar** ekranından silebilirsiniz.

---

## 9. Skill'ler ve agent profilleri

Skill, içinde `SKILL.md` olan bir klasördür. Claude Code ve Codex'in okuduğu Agent Skills formatını
kullanır: bir ad, tek satırlık bir açıklama, sonra adımlar.

```markdown
---
name: ui-build
description: Builds a screen with our components and checks it on a phone.
---
# Building UI

1. Read the approved design and the design system first…
```

Skill tek bir sayfa da olabilir: `docs/skills/ui-build.md`. Ön bilgisi (front matter) aynıdır. Claude
Code da komutlarını böyle tutar. Bu durumda skill'in adı, dosyanın `.md` olmadan adıdır. Aynı adla hem
klasör hem sayfa varsa Hamsi klasörü alır. `README.md` skill sayılmaz.

Hamsi skill'leri şu sırayla arar: kod klasöründeki `skills/`, `docs/skills/`, `.claude/skills/`,
`.agents/skills/`. İndirdiğiniz skill'leri de bu klasörlerden birine koyun. Eklemeden önce okuyun, her kod
gibi.

Agent profili `docs/agents/` içinde bir Markdown dosyasıdır. Claude Code'un kendi formatını kullanır:

```markdown
---
name: backend-developer
description: Builds and changes the API.
model: sonnet
skills: sql-review
---
# Backend Developer

You build the API of this project…
```

- İşin kendisini artık skill yapar. Agent profili bir görevi yine inceleyebilir ya da test edebilir. Daha
  önce agent seçilmiş görevler o agent'la devam eder.
- `docs/profiles/` içindeki rol profilleri de agent listesinde çıkar. Front matter gerekmez: başlık ve
  `**Scope:**` satırı yeter. Liste önce `agents/`, sonra `profiles/` dosyalarını gösterir.
- Yeni profil için **Dokümanlar → Yeni sayfa → Agent** yolunu kullanın. Ya da görevin İnceleme veya Test
  listesinde **Yeni agent…** seçin.
- `model` isteğe bağlıdır. Profilin kontrolleri öncelik yerine o modelle çalışır.
- `skills` alanına skill adlarını yazın. Hamsi bu skill'leri brife yolu ve açıklamasıyla ekler.

Görev tiplerinin kuralları `docs/task-types/` içinde durur. Bir tipi değiştirmek için o dosyayı düzenleyin.
Yeni bir tip için yeni bir dosya ekleyin. Dosyanın başındaki `skill: ui-build` satırı tipin skill'ini seçer.
`reviewer: skill:ui-review` satırı incelemeyi o skill'e verir.

---

## 10. İyi bir docs klasörü

Belgelerin nasıl olması gerektiğini **Belge düzeni** sayfası anlatır. Hamsi'de **Dokümanlar** sayfasındaki
**?** düğmesi ve **Hakkında** sayfası bu sayfayı açar. Dosyası:
[web/help/docs-layout.tr.md](../web/help/docs-layout.tr.md).

Kısaca:

- **Kısa ve İngilizce yazın.** Bir sayfa 200 satırın altında kalsın. İngilizce metin daha az token tutar.
- **AGENTS.md giriş kapısıdır.** Codex ve Claude Code onu kendiliğinden okur. CLAUDE.md dosyasının ilk satırı `@AGENTS.md` olsun.
- **İşi skill'ler anlatır.** Her skill tek bir dosyadır: `docs/skills/<ad>.md`.
- **Bir harita olsun.** `docs/README.md` hangi sayfanın ne zaman okunacağını söylesin.
- **Bir bilgi tek yerde yazılsın.** Başka yerde bağlantı verin.
- **Kontrol edilebilir kurallar yazın.** "Testleri çalıştır" değil, "`npm test` çalıştır".
- **Gizli bilgi koymayın.** Şifre, anahtar ve müşteri verisi belgeye girmez.

---

## 11. Yapay zekâ yönetişimi (AI governance)

Hamsi her agent'a aynı kuralları uygular:

- Tasarımı, görevin bitmesini ve deploy'u yalnızca giriş yapmış bir kişi onaylar.
- Agent'ın token'ı yalnızca kendi kişisinin görevlerini çeker ve rapor verir. Başka bir şey yapamaz.
- Her agent çalışması kaydedilir. Kayıtta görev, adım, agent, model, kişi, bilgisayar, sonuç, süre ve maliyet bulunur.
- Agent kontrolleri bir görevi çok kez geri gönderirse bir kişi karar verir.
- Runner, Claude Code'a yalnızca izin verilen araçları açar. Gerisi reddedilir.

Yöneticiler bunları **Yönetim paneli → Yapay zekâ** ekranından yönetir:

- **Tüm agent'ları durdur** anahtarı hemen geçerli olur.
- Geri gönderme sınırı ve bir çalışmadaki adım sınırı burada ayarlanır.
- Runner'ın izin verdiği komutlar burada durur. Örnek: `Bash(npm test *)`.
- Son 30 günün özeti ve tüm agent çalışmalarının listesi burada görünür.

Projeye özel kurallar `docs/governance.md` dosyasına yazılır. Agent'lar bu dosyayı okur.

---

## 12. Örnek proje: adım adım

1. Hamsi'yi PostgreSQL ile çalıştırın (bölüm 2.1).
2. `C:\Users\ali\Desktop\Acme\acme` altında boş bir `docs` klasörü oluşturun. Mevcut `acme-web/docs` klasörü yerinde kalsın.
3. Hamsi'de projeyi ekleyin. Kod klasörü `...\Acme\acme` olsun. Doküman klasörü `...\acme\docs` olsun.
4. Projeyi düzenleyin ve **Kiti kur** düğmesine basın.
5. Bilgisayarınızda `python docs/hamsi.py login` komutunu çalıştırın.
6. İlk görevi Claude'a verin. Tip seçmeyin. Görev şu olsun: "`acme-web/docs` ve `acme-backend` içinden `docs/overview.md` ile `docs/testing.md` dosyalarını doldur. Her biri 100 satırı geçmesin."
7. İkinci görev de tipsiz olsun: "`acme-web/profiles` içindeki en çok kullandığımız üç profili `docs/agents/` altına Claude Code formatında taşı."
8. Sonra küçük bir **Hata düzeltme** görevi açın. Lab test dosyasının oluştuğunu görün.
9. Sonra bir **Yeni tasarım** ya da **Arayüz değişikliği** görevi açın. Tasarımı Hamsi'de onaylayın ve geliştirmeyi izleyin.
10. Haftada bir **Yönetim paneli → Yapay zekâ** ekranına bakın. Hangi agent ne yaptı, nerede takıldı, görün.

Not: `acme-web/docs` altındaki dokümanların bazıları 50–180 KB büyüklüğünde. Bunları bir göreve
olduğu gibi eklemeyin. Kısa özetleri `docs/` altına yazdırın ve büyük dosyaya bağlantı verin.

---

## 13. Sık sorulanlar

**Görev bitti ama Sürüyor'da kaldı.**
Rapor Hamsi'ye ulaşmamış. Görevde **Raporu kendiniz yapıştırın** bölümünü açın. Claude'un son raporunu
yapıştırıp **İncelemeye gönder** düğmesine basın. Eski bir komut kullandıysanız komutu Hamsi'den yeniden
kopyalayın. Yeni komut raporu kendisi gönderir.

**Claude her seferinde izin soruyor.**
İlk soruda "her zaman izin ver" deyin. İzin o proje için kaydedilir.

**`Hamsi: no token` hatası alıyorum.**
`python docs/hamsi.py login` komutunu çalıştırın ve token'ı yapıştırın.

**Runner "stopped without sending its report (Failed to authenticate)" diyor.**
Claude Code'un oturumu kapanmış. Terminalde `claude` yazın ve `/login` ile giriş yapın.

**"An admin paused the agents" mesajı çıkıyor.**
Bir yönetici agent'ları durdurmuş. **Yönetim paneli → Yapay zekâ** ekranından yeniden açılabilir.

**`hamsi.py` eski kalmış.**
`python docs/hamsi.py update` komutu en yeni sürümü Hamsi'den indirir.

**Görev "went back to the work 3 times" diyor.**
Agent kontrolleri görevi üç kez geri gönderdi. Göreve bakın. Sonra **Agent devam etsin** düğmesine basın.

**Kit kurulmuyor.**
Kit için doküman klasörü kod klasörünün içinde olmalı. Proje ayarlarında iki klasörü kontrol edin.
