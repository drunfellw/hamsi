# Belge düzeni

Bu sayfa, Hamsi ile çalışan bir projenin belgelerinin nasıl olması gerektiğini anlatır.
Amaç şu: agent az okusun, doğru işi yapsın. Her proje farklıdır. Aşağıdakiler her projeye uyan iskelettir.

## Temel fikir

- Agent her görevde önce brif'i okur: görev, skill'in adımları ve seçtiğiniz belgeler.
- Gerisini ihtiyaç duyunca açar. Bu yüzden belgeler küçük olsun ve birbirine bağlantıyla bağlansın.
- Her satır token harcar. Kodun zaten gösterdiğini yazmayın.
- Belgeleri İngilizce yazın. Agent'lar İngilizceyi daha iyi izler. Türkçe metin aynı bilgi için genelde daha çok token tutar.

## Klasör yapısı

```text
<kod klasörü>/
  AGENTS.md            her agent'ın önce okuduğu kısa giriş
  CLAUDE.md            ilk satırı @AGENTS.md, altında yalnız Claude Code notları
  docs/
    README.md          belge haritası: hangi sayfa ne zaman okunur
    skills/            işin nasıl yapıldığı: ui.md, backend.md, verify.md…
    <konu>.md          kalıcı bilgi: mimari, geliştirme, tasarım sistemi
    decisions/         isteğe bağlı: her karar bir sayfa
    HAMSI.md           Hamsi kiti: görev nasıl alınır ve raporlanır
    hamsi.py           Hamsi kiti: brif'i getirir, raporu gönderir
    hamsi.json         Hamsi kiti: Hamsi'nin adresi ve proje adı
    memory/            Hamsi yazar: her görevin notu
    archive/           Hamsi yazar: biten görevlerin kaydı
    template-design/   onay bekleyen HTML tasarımlar
    attachments/       Hamsi yazar: görevlere eklenen resimler
```

Hamsi'nin yazdığı klasörleri elle düzenlemeyin. Hamsi her adımdan sonra onları yeniden yazar.

## AGENTS.md: giriş kapısı

Codex, Claude Code ve diğer agent'lar bu dosyayı kendiliğinden okur. Kısa tutun: 30-80 satır yeter.

- Uygulamayı bir paragrafta anlatın.
- Depo haritası verin: hangi klasörde ne var.
- Değişmez kuralları yazın: canlıya dokunmak, sırlar, commit kuralı, test komutu.
- "Hangi iş, hangi skill" tablosu koyun.
- Ayrıntıyı buraya yazmayın. Belgeye bağlantı verin.

`CLAUDE.md` dosyasının ilk satırı `@AGENTS.md` olsun. Claude Code bu satırla AGENTS.md'yi de yükler.
Böylece iki agent aynı kuralları okur. Altına yalnız Claude Code'a özel notları yazın.

## Skill'ler: işin nasıl yapıldığı

Skill, bir işin adım adım tarifidir. Hamsi'de görevi bir skill'e verirsiniz. Brif o skill'in adımlarını taşır.
Hamsi'nin genel tip sayfası o zaman brife girmez. Yani projenin kendi kuralı kazanır.

- Her skill tek bir dosyadır: `docs/skills/<ad>.md`. Klasör de olur: `docs/skills/<ad>/SKILL.md`.
- Başında ön bilgi (front matter) olsun: `name` ve `description`.
- `description` "ne zaman kullanılır" sorusunu cevaplasın. Agent skill'i bu satırla seçer.
- Gövde numaralı adımlardan oluşsun. 40-150 satır yeter. Her adım kontrol edilebilir olsun.
- Skill'in okuduğu belgeleri bir tabloyla verin. Skill o belgeleri güncel de tutar.

```markdown
---
name: ui
description: Use for any change to the app's screens alone: a screen, a component, a text.
---
# UI work

## Docs this skill reads
| Doc | When |
|---|---|
| [design-system.md](../design-system.md) | Every task |

## 1. Find the screen and its components
...
```

Üç dört skill çoğu projeye yeter: `ui`, `backend`, `verify`. Sık yaptığınız bir iş varsa ona da skill yazın.

## Görev tipleri

Hamsi'nin altı hazır tipi var: yeni özellik, hata düzeltme, yeni tasarım, arayüz değişikliği, backend ve bakım.
Bunları projeye kopyalamanız gerekmez.

Bir tipin varsayılanını değiştirmek isterseniz `docs/task-types/<tip>.md` dosyası yazın. Örnek:

```markdown
---
skill: ui
reviewer: skill:verify
---
# UI change
```

`skill: ui` satırı tipin skill'ini seçer. Gövdeyi kısa tutun ya da boş bırakın. İşi zaten skill anlatır.

## Görev yazarken

- **Bir görev, bir değişiklik.** Büyük işi küçük görevlere bölün.
- **"Bitti" ne demek, yazın.** Kabul kriterlerini satır satır girin.
- **Yalnız gereken belgeyi seçin.** Brif seçtiğiniz her belgeyi taşır. Fazlası token harcar.
- **Resim ekleyin.** Örnek tasarım ya da ekran görüntüsü uzun bir paragraftan iyidir. Hamsi resmi `attachments/<KEY>/` klasörüne koyar.

## İyi bir belgenin kuralları

- **Kısa tutun.** Bir sayfa 200 satırı geçmesin. Uzayan sayfayı bölün.
- **Bir bilgi tek yerde yazılsın.** Başka yerde bağlantı verin. Tekrar, zamanla çelişkiye döner.
- **Kodun anlatmadığını yazın.** Komutlar, kararlar ve tuzaklar. Kod zaten görünür.
- **Kontrol edilebilir kurallar yazın.** "Testleri çalıştır" yerine "`npm test` çalıştır" yazın.
- **Örnek gösterin.** Uzun açıklama yerine taklit edilecek gerçek bir dosyanın yolunu verin.
- **Önemliyi başa koyun.** Agent bir sayfanın ilk satırlarına daha çok dikkat eder.
- **Kanıt isteyin.** Agent raporunda çalıştırdığı komutu ve sonucunu yazsın.
- **Kodla çelişen belge hatadır.** Kod değişince belgeyi aynı işte düzeltin.
- **Gizli bilgi koymayın.** Şifre, anahtar ve müşteri verisi belgeye girmez.

## Git'e ne girer

- AGENTS.md, CLAUDE.md, `docs/` sayfaları ve skill'ler git'e girer. Ekip ve agent'lar aynı bilgiyi okur.
- Hamsi kiti (`HAMSI.md`, `hamsi.py`, `hamsi.json`) de girer. İçinde şifre yok.
- `memory/` ve `archive/` küçük metinlerdir. Ekip okuyacaksa commit edin. İstemezseniz `.gitignore` dosyasına ekleyin.
- `attachments/` ve `template-design/` depoyu büyütebilir. İstemezseniz bunları da `.gitignore` dosyasına ekleyin.

## Yeni bir projede ilk adımlar

1. Kod klasörünün içinde `docs/` klasörünü açın.
2. Hamsi'de projeyi ekleyin ve kiti kurun. Boş bir klasöre başlangıç sayfaları da gelir.
3. AGENTS.md yazın ya da var olanı kısaltın. CLAUDE.md dosyasının ilk satırı `@AGENTS.md` olsun.
4. En sık yaptığınız iki üç iş için skill yazın.
5. `docs/README.md` dosyasına bir harita yazın.
6. İlk görevi verin ve brif'i okuyun. Gereksiz ya da eksik bir şey görürseniz belgeyi düzeltin.
