// What people read from the server: API errors, emails and the task history,
// in English or Turkish. Everyone reads their own language (Profile), else the
// site's (Admin panel → Settings → Site). Prompts and commands for Claude stay
// English (src/prompts.js), and so does what Claude Code reads from /api/agent.

export const LANGUAGES = ['en', 'tr'];

// key → { en, tr }. A text can be [one, other], picked by vars.n. Both
// languages use the same {placeholders}; test/i18n.test.js checks that.
export const STRINGS = {
  // ---- signing in, sessions, tokens
  'auth.signInFirst': { en: 'Sign in first.', tr: 'Önce giriş yapın.' },
  'auth.setupDone': { en: 'Hamsi is already set up. Sign in instead.', tr: 'Hamsi zaten kurulu. Bunun yerine giriş yapın.' },
  'auth.setupCode': {
    en: 'That setup code is not right. Copy the 8-character code shown under "First run" in the terminal where Hamsi is running. It is also in setup-code.txt in the data folder.',
    tr: 'Kurulum kodu doğru değil. Hamsi\'un çalıştığı terminalde "First run" başlığının altındaki 8 karakterlik kodu kopyalayın. Bu kod veri klasöründeki setup-code.txt dosyasında da var.',
  },
  'auth.mismatch': {
    en: 'That username or email and password do not match. Check for typos and Caps Lock, or ask an admin to reset your password.',
    tr: 'Kullanıcı adı veya e-posta ile şifre uyuşmuyor. Yazım hatası olup olmadığını ve Caps Lock tuşunu kontrol edin. Gerekirse bir yöneticiden şifrenizi sıfırlamasını isteyin.',
  },
  'auth.linkExpired': {
    en: 'This link has expired or was already used. Ask an admin for a new one.',
    tr: 'Bu bağlantının süresi dolmuş ya da bağlantı daha önce kullanılmış. Bir yöneticiden yenisini isteyin.',
  },
  'auth.currentPassword': { en: 'Your current password is not right.', tr: 'Mevcut şifreniz doğru değil.' },
  'auth.badToken': { en: 'That API token is not valid. Create a new one in your Hamsi profile.', tr: 'Bu API token geçerli değil. Hamsi profilinizden yeni bir token oluşturun.' },
  'auth.tokenScope': { en: 'API tokens can only be used by Claude Code for its own tasks.', tr: 'API token\'larını yalnızca Claude Code, kendi görevleri için kullanabilir.' },
  'auth.badTaskKey': {
    en: 'This task key is not valid any more. Copy the task\'s command again in Hamsi, or paste the report into the task there.',
    tr: 'Bu görev anahtarı artık geçerli değil. Görevin komutunu Hamsi\'de yeniden kopyalayın ya da raporu oradaki göreve yapıştırın.',
  },
  'auth.taskKeyScope': { en: 'This key only sends the report of {key}.', tr: 'Bu anahtar yalnızca {key} görevinin raporunu gönderir.' },
  'auth.adminOnly': { en: 'Only admins can do that.', tr: 'Bunu yalnızca yöneticiler yapabilir.' },
  'auth.tooMany': {
    en: ['Too many attempts. Try again in {n} minute.', 'Too many attempts. Try again in {n} minutes.'],
    tr: 'Çok fazla deneme yapıldı. {n} dakika sonra yeniden deneyin.',
  },
  'password.short': { en: 'Use at least 8 characters.', tr: 'En az 8 karakter kullanın.' },
  'password.long': { en: 'That password is too long.', tr: 'Bu şifre çok uzun.' },

  // ---- users
  'users.username': {
    en: 'Usernames are 2–32 letters, digits, dots, dashes or underscores.',
    tr: 'Kullanıcı adı 2–32 karakter olmalı. Harf, rakam, nokta, tire ve alt çizgi kullanılabilir.',
  },
  'users.name': { en: 'Enter a name.', tr: 'Bir ad girin.' },
  'users.email': { en: 'Enter a valid email address.', tr: 'Geçerli bir e-posta adresi girin.' },
  'users.role': { en: 'Unknown role.', tr: 'Bilinmeyen rol.' },
  'users.shell': { en: 'Unknown shell.', tr: 'Bilinmeyen komut satırı türü.' },
  'users.language': { en: 'Unknown language.', tr: 'Bilinmeyen dil.' },
  'users.taken': { en: 'The username "{username}" is taken.', tr: '"{username}" kullanıcı adı zaten alınmış.' },
  'users.notFound': { en: 'User not found.', tr: 'Kullanıcı bulunamadı.' },
  'users.lastAdmin': { en: 'Hamsi needs at least one active admin.', tr: 'Hamsi\'ta en az bir etkin yönetici olmalı.' },
  'users.selfDemote': {
    en: 'You cannot demote or deactivate yourself.',
    tr: 'Kendi yönetici yetkinizi kaldıramazsınız. Kendi hesabınızı devre dışı da bırakamazsınız.',
  },
  'users.selfDelete': { en: 'You cannot delete yourself.', tr: 'Kendi hesabınızı silemezsiniz.' },

  // ---- projects and their docs
  'projects.notFound': { en: 'Project not found.', tr: 'Proje bulunamadı.' },
  'projects.name': { en: 'Give the project a name.', tr: 'Projeye bir ad verin.' },
  'projects.slug': { en: 'Invalid short name.', tr: 'Kısa ad geçersiz.' },
  'projects.exists': { en: 'A project called "{slug}" already exists.', tr: '"{slug}" adında bir proje zaten var.' },
  'projects.docsFullPath': {
    en: 'Write the docs folder as a full path, for example C:\\code\\shop\\docs or /srv/shop/docs.',
    tr: 'Doküman klasörünü C:\\code\\shop\\docs ya da /srv/shop/docs gibi tam yoluyla yazın.',
  },
  'projects.docsDrive': { en: 'Choose a docs folder, not a whole drive.', tr: 'Bütün bir sürücüyü değil, bir doküman klasörünü seçin.' },
  'projects.docsMissing': { en: 'There is no folder at {path} on the computer Hamsi runs on.', tr: 'Hamsi\'un çalıştığı bilgisayarda {path} diye bir klasör yok.' },
  'docs.notFound': { en: '{path} does not exist.', tr: '{path} diye bir dosya yok.' },
  'docs.onlyText': { en: 'Only Markdown and text files can be edited.', tr: 'Yalnızca Markdown ve metin dosyaları düzenlenebilir.' },
  'docs.conflict': {
    en: '{path} was changed by someone else since you opened it. Reload it, then make your edit again.',
    tr: '{path} dosyasını siz açtıktan sonra başka biri değiştirdi. Sayfayı yeniden yükleyin. Sonra değişikliğinizi tekrar yapın.',
  },
  'docs.fileName': { en: 'Choose a file name.', tr: 'Bir dosya adı seçin.' },
  'docs.exists': { en: '{path} already exists.', tr: '{path} zaten var.' },
  'docs.isFolder': {
    en: '{path} is a folder. Only pages can be renamed or deleted here.',
    tr: '{path} bir klasör. Burada yalnızca sayfalar yeniden adlandırılabilir veya silinebilir.',
  },
  'docs.isRoot': {
    en: 'The docs folder is a folder. Only pages can be renamed or deleted here.',
    tr: 'Bu, doküman klasörünün kendisi. Burada yalnızca sayfalar yeniden adlandırılabilir veya silinebilir.',
  },
  'docs.outside': { en: 'Path is outside the docs folder.', tr: 'Bu yol doküman klasörünün dışında.' },

  // ---- tasks
  'tasks.notFound': { en: '{key} not found.', tr: '{key} bulunamadı.' },
  'tasks.title': { en: 'A task needs a title.', tr: 'Görevin bir başlığı olmalı.' },
  'tasks.priority': { en: 'Priority must be P0, P1, P2 or P3.', tr: 'Öncelik P0, P1, P2 veya P3 olmalı.' },
  'tasks.due': { en: 'Due dates look like 2026-12-31.', tr: 'Bitiş tarihini 2026-12-31 biçiminde yazın.' },
  'tasks.tooManyDocs': { en: 'Pick at most {n} documents, so Claude is not overloaded.', tr: 'En fazla {n} doküman seçin. Böylece Claude aşırı yüklenmez.' },
  'tasks.assignee': { en: 'Assign the task to an active user.', tr: 'Görevi etkin bir kullanıcıya atayın.' },
  'tasks.archivedEdit': { en: '{key} is archived. Reopen it to make changes.', tr: '{key} arşivlendi. Değişiklik yapmak için görevi yeniden açın.' },
  'attachments.type': { en: 'Attach a PNG, JPEG, GIF or WebP image.', tr: 'PNG, JPEG, GIF ya da WebP resmi ekleyin.' },
  'attachments.tooBig': { en: 'An attachment can be up to {n} MB.', tr: 'Bir ek en fazla {n} MB olabilir.' },
  'attachments.tooMany': { en: 'A task can have up to {n} attachments. Remove one first.', tr: 'Bir görevde en fazla {n} ek olabilir. Önce birini kaldırın.' },
  'attachments.noDocs': { en: "The project's docs folder is not on this computer, so Hamsi cannot keep the image there.", tr: 'Projenin docs klasörü bu bilgisayarda değil. Hamsi resmi oraya kaydedemez.' },
  'tasks.status': { en: 'Unknown status.', tr: 'Bilinmeyen durum.' },
  'tasks.archived': { en: 'This task is archived.', tr: 'Bu görev arşivlendi.' },
  'tasks.done': { en: 'This task is already done.', tr: 'Bu görev zaten bitti.' },
  'tasks.submitFirst': { en: 'Submit the task for review before approving it.', tr: 'Onaylamadan önce görevi incelemeye gönderin.' },
  'tasks.approveAdmin': { en: 'Only an admin can approve tasks.', tr: 'Görevleri yalnızca bir yönetici onaylayabilir.' },
  'tasks.approveAssignee': { en: 'Only the assignee or an admin can approve this task.', tr: 'Bu görevi yalnızca sorumlusu ya da bir yönetici onaylayabilir.' },
  'tasks.reviewReassign': { en: 'Only an admin can reassign a task that waits for review.', tr: 'İncelemedeki bir görevi yalnızca bir yönetici yeniden atayabilir.' },
  'tasks.sendBack': { en: 'Only a task in Review, Test or Deploy can be sent back.', tr: 'Yalnızca İnceleme, Test ya da Deploy aşamasındaki bir görev geri gönderilebilir.' },
  'tasks.reviewer': { en: 'Pick an active user or the agent to review.', tr: 'İnceleme için etkin bir kullanıcı ya da agent seçin.' },
  'tasks.tester': { en: 'Pick an active user or the agent to test.', tr: 'Test için etkin bir kullanıcı ya da agent seçin.' },
  'tasks.flowAdmin': { en: 'Only an admin can choose who reviews, tests or deploys.', tr: "İnceleyeni, test edeni ve deploy'u yalnızca bir yönetici seçebilir." },
  'tasks.checkReassign': { en: 'Only an admin can change who checks a task at this stage.', tr: 'Bu aşamadaki bir görevi kimin kontrol edeceğini yalnızca bir yönetici değiştirebilir.' },
  'tasks.onlyChecker': { en: 'Only {name} or an admin can decide this stage.', tr: 'Bu aşamaya yalnızca {name} ya da bir yönetici karar verebilir.' },
  'tasks.inCheck': { en: '{key} is past the work. Send it back with a note to work on it again.', tr: '{key} iş aşamasını geçti. Yeniden çalışmak için bir notla geri gönderin.' },
  'tasks.oneStep': { en: 'A task moves forward one stage at a time.', tr: 'Bir görev her seferinde bir aşama ilerler.' },
  'tasks.agentCheck': { en: 'The agent decides this stage of {key}. Run it, or change who checks it.', tr: "{key} görevinin bu aşamasına agent karar verir. Agent'ı çalıştırın ya da kontrol edeni değiştirin." },
  'tasks.notAgentCheck': { en: '{key} is not waiting for the agent.', tr: "{key} agent'ı beklemiyor." },
  'tasks.agentWho': { en: 'Only the assignee or someone who may approve runs the agent on this task.', tr: "Bu görevde agent'ı yalnızca sorumlusu ya da onaylama yetkisi olan biri çalıştırabilir." },
  'tasks.agentFile': {
    en: "There is no agent at {path}. Pick one from the agents folder in the project's docs.",
    tr: '{path} adında bir agent yok. Projenin doküman klasöründeki agents klasöründen birini seçin.',
  },
  'tasks.skill': {
    en: 'This project has no skill "{name}". Pick one from its skills folder (skills/, docs/skills/, .claude/skills/ or .agents/skills/).',
    tr: 'Bu projede "{name}" adında bir skill yok. Projenin skills klasöründen birini seçin (skills/, docs/skills/, .claude/skills/ ya da .agents/skills/).',
  },
  'tasks.cli': { en: 'Pick Claude or Codex to run the task.', tr: 'Görevi çalıştırmak için Claude ya da Codex seçin.' },
  'tasks.verdict': { en: 'End the report with one line: VERDICT: PASS or VERDICT: CHANGES.', tr: 'Raporu tek bir satırla bitirin: VERDICT: PASS ya da VERDICT: CHANGES.' },
  'tasks.reopen': { en: 'Only the people who can approve this task can reopen it.', tr: 'Bu görevi yalnızca onaylama yetkisi olanlar yeniden açabilir.' },
  'tasks.delete': { en: 'Only an admin or the person who created it can delete a task.', tr: 'Bir görevi yalnızca bir yönetici ya da görevi oluşturan kişi silebilir.' },
  'tasks.type': { en: 'This project has no task type "{type}".', tr: 'Bu projede "{type}" adında bir görev tipi yok.' },
  'tasks.folder': { en: 'This project\'s docs have no folder "{path}".', tr: 'Bu projenin dokümanlarında "{path}" adında bir klasör yok.' },
  'tasks.designWaiting': { en: "{key}'s design is waiting for a person to approve it in Hamsi.", tr: "{key} görevinin tasarımı, Hamsi'de bir kişinin onayını bekliyor." },
  'tasks.designMissing': { en: 'Save the design as {path} in the docs folder first, then send it again.', tr: 'Önce tasarımı doküman klasöründe {path} olarak kaydedin. Sonra yeniden gönderin.' },
  'tasks.designTooBig': { en: 'The design file is too big: 2 MB at most.', tr: 'Tasarım dosyası çok büyük. En fazla 2 MB olabilir.' },
  'tasks.labTestMissing': {
    en: 'A bug fix needs its lab test: write {path} in the docs folder, then send the report again.',
    tr: 'Hata düzeltmesinin lab testi gerekli. Doküman klasöründe {path} dosyasını yazın. Sonra raporu yeniden gönderin.',
  },
  'tasks.notInDesign': { en: '{key} is not in Design.', tr: '{key} Tasarım aşamasında değil.' },
  'tasks.noDesign': { en: 'This task has no design yet.', tr: 'Bu görevin henüz tasarımı yok.' },
  'tasks.model': {
    en: 'A model is an ID made of letters, digits and . _ : - [ ] only, like claude-sonnet-5-5.',
    tr: 'Model, yalnızca harf, rakam ve . _ : - [ ] karakterlerinden oluşan bir kimliktir. Örnek: claude-sonnet-5-5.',
  },
  'tasks.moved': { en: '{key} moved on while you were looking at it. Look again, then decide.', tr: '{key} siz bakarken ilerledi. Yeniden bakın, sonra karar verin.' },
  'tasks.designOff': {
    en: 'Only someone who may approve the design can take the design step away.',
    tr: 'Tasarım adımını yalnızca tasarımı onaylayabilecek biri kaldırabilir.',
  },
  'tasks.designLate': {
    en: 'A design step is added before the work starts. {key} has started: open a new task for the design.',
    tr: 'Tasarım adımı iş başlamadan eklenir. {key} başladı. Tasarım için yeni bir görev açın.',
  },
  'tasks.reopenActive': { en: 'Only a finished task can be reopened. {key} is still under way.', tr: 'Yalnızca bitmiş bir görev yeniden açılabilir. {key} hâlâ sürüyor.' },
  'tasks.designNotReady': { en: "{key}'s design is not ready yet: the agent sends it first.", tr: '{key} görevinin tasarımı henüz hazır değil. Önce agent tasarımı gönderir.' },
  'tasks.continueWho': { en: 'Only the assignee or someone who may approve lets the agent go on.', tr: "Agent'ın devam etmesine yalnızca sorumlu ya da onaylama yetkisi olan biri izin verebilir." },
  'tasks.runWho': { en: '{key} is not waiting for your agent.', tr: "{key} sizin agent'ınızı beklemiyor." },
  'archive.minDays': { en: 'Choose at least 1 day.', tr: 'En az 1 gün seçin.' },

  // ---- settings
  'settings.prefix': {
    en: 'The task ID prefix takes up to 8 letters or digits and starts with a letter, like TASK or ACME.',
    tr: 'Görev numarası öneki, TASK veya ACME gibi en fazla 8 harf ya da rakamdan oluşur. Önek bir harfle başlamalı.',
  },
  'settings.baseUrl': {
    en: 'The public URL must start with http:// or https://, like https://hamsi.company.com.',
    tr: 'Site adresi, https://hamsi.company.com gibi http:// veya https:// ile başlamalı.',
  },
  'settings.language': { en: 'The language must be en (English) or tr (Turkish).', tr: 'Dil en (İngilizce) veya tr (Türkçe) olmalı.' },
  'settings.allowRule': {
    en: '"{rule}" is not a Claude Code rule. Write a tool name, or a tool with a pattern, like Bash(npm test *).',
    tr: '"{rule}" bir Claude Code kuralı değil. Bir araç adı ya da Bash(npm test *) gibi kalıplı bir araç yazın.',
  },
  'settings.modelId': {
    en: 'The model ID "{id}" may hold letters, digits and . _ : - [ ] only.',
    tr: '"{id}" model kimliği yalnızca harf, rakam ve . _ : - [ ] içerebilir.',
  },
  'settings.effort': {
    en: '"{effort}" is not an effort level. Claude takes low, medium, high, xhigh or max; Codex takes minimal, low, medium, high or xhigh.',
    tr: '"{effort}" bir efor seviyesi değil. Claude için low, medium, high, xhigh ya da max seçin. Codex için minimal, low, medium, high ya da xhigh seçin.',
  },
  'kit.notInCode': {
    en: "The kit goes into a docs folder inside the project's code folder. Set the code folder and its docs folder first.",
    tr: 'Kit, projenin kod klasöründeki docs klasörüne kurulur. Önce kod klasörünü ve docs klasörünü ayarlayın.',
  },

  // ---- plumbing
  'http.noRoute': { en: 'No route for {method} {path}', tr: '{method} {path} için bir yol yok.' },
  'http.header': { en: 'Missing X-Hamsi header.', tr: 'X-Hamsi başlığı eksik.' },
  'http.origin': { en: 'Cross-origin request refused.', tr: 'Başka bir siteden gelen istek reddedildi.' },
  'http.tooLarge': { en: 'Request body too large.', tr: 'İstek çok büyük.' },
  'http.json': { en: 'Invalid JSON body.', tr: 'İstekteki JSON geçersiz.' },
  'http.failed': { en: 'Something went wrong.', tr: 'Bir şeyler ters gitti.' },

  // ---- the database (setup screen, start-up)
  'setup.notReady': {
    en: 'Hamsi is not set up yet. Connect the database on the setup screen first.',
    tr: 'Hamsi henüz kurulmadı. Önce kurulum ekranından veritabanını bağlayın.',
  },
  'setup.databaseDone': { en: 'The database is already connected.', tr: 'Veritabanı zaten bağlı.' },
  'setup.envWrite': {
    en: 'Connected, but the settings could not be saved to {path}: {message}',
    tr: 'Bağlantı kuruldu ama ayarlar {path} dosyasına kaydedilemedi: {message}',
  },
  'db.host': {
    en: 'Enter the server name or IP address, like db.company.local or 10.0.0.5.',
    tr: 'Sunucu adını veya IP adresini girin. Örneğin db.sirket.local ya da 10.0.0.5.',
  },
  'db.port': {
    en: 'The port is a number from 1 to 65535. PostgreSQL usually uses 5432.',
    tr: 'Port 1 ile 65535 arasında bir sayı olmalı. PostgreSQL genellikle 5432 kullanır.',
  },
  'db.name': { en: 'Enter the database name.', tr: 'Veritabanı adını girin.' },
  'db.user': { en: 'Enter the database user.', tr: 'Veritabanı kullanıcısını girin.' },
  'db.refused': {
    en: 'Nothing answered at {address}. Check that PostgreSQL is running and the port is right.',
    tr: '{address} adresinden yanıt gelmedi. PostgreSQL\'in çalıştığını ve portun doğru olduğunu kontrol edin.',
  },
  'db.unknownHost': { en: 'No server called {host} was found.', tr: '{host} adında bir sunucu bulunamadı.' },
  'db.timeout': {
    en: '{address} did not answer in time. Check the address and the firewall.',
    tr: '{address} zamanında yanıt vermedi. Adresi ve güvenlik duvarını kontrol edin.',
  },
  'db.password': { en: 'PostgreSQL did not accept the password for "{user}".', tr: 'PostgreSQL, "{user}" kullanıcısının şifresini kabul etmedi.' },
  'db.denied': {
    en: 'PostgreSQL does not let "{user}" connect to "{database}" from this server. Ask the database admin to allow it in pg_hba.conf.',
    tr: 'PostgreSQL, "{user}" kullanıcısının bu sunucudan "{database}" veritabanına bağlanmasına izin vermiyor. Veritabanı yöneticisinden pg_hba.conf için izin isteyin.',
  },
  'db.noDatabase': {
    en: 'There is no database called "{database}". Create it first: CREATE DATABASE {database};',
    tr: '"{database}" adında bir veritabanı yok. Önce veritabanını oluşturun: CREATE DATABASE {database};',
  },
  'db.rights': {
    en: '"{user}" may not create tables in "{database}". Give it the rights, or use the database owner.',
    tr: '"{user}" kullanıcısı "{database}" içinde tablo oluşturamıyor. Kullanıcıya yetki verin ya da veritabanının sahibini kullanın.',
  },
  'db.schema': {
    en: 'A schema name takes lower-case letters, digits and _ only, like hamsi. "{schema}" is not one.',
    tr: 'Şema adı yalnızca küçük harf, rakam ve _ içerebilir. Örnek: hamsi. "{schema}" geçerli bir ad değil.',
  },
  'db.schemaRights': {
    en: '"{user}" may not create the schema "{schema}". Create it once as an admin: CREATE SCHEMA {schema} AUTHORIZATION {user};',
    tr: '"{user}", "{schema}" şemasını oluşturamıyor. Şemayı bir kez yönetici olarak oluşturun: CREATE SCHEMA {schema} AUTHORIZATION {user};',
  },
  'db.schemaNotUsed': {
    en: 'Hamsi could not work in the schema "{schema}", so it changed nothing. Check that its user may use that schema.',
    tr: 'Hamsi "{schema}" şemasında çalışamadı. Bu yüzden hiçbir şeyi değiştirmedi. Kullanıcının bu şemayı kullanma yetkisini kontrol edin.',
  },
  'db.ssl': { en: 'The secure (SSL) connection failed: {message}', tr: 'Güvenli (SSL) bağlantı kurulamadı: {message}' },
  'db.failed': { en: 'Could not connect to PostgreSQL: {message}', tr: 'PostgreSQL\'e bağlanılamadı: {message}' },
  'db.notEmpty': {
    en: 'This database already has tables that Hamsi did not create. Give Hamsi an empty database of its own.',
    tr: 'Bu veritabanında Hamsi\'un oluşturmadığı tablolar var. Hamsi için ayrı ve boş bir veritabanı kullanın.',
  },
  'db.newer': {
    en: 'A newer version of Hamsi set up this database. Update Hamsi first.',
    tr: 'Bu veritabanını Hamsi\'un daha yeni bir sürümü kurmuş. Önce Hamsi\'u güncelleyin.',
  },
  'db.notEmptyRestore': {
    en: 'Restoring needs an empty database. This one already has people, projects or tasks.',
    tr: 'Geri yükleme için boş bir veritabanı gerekiyor. Bu veritabanında kullanıcı, proje ya da görev var.',
  },

  // ---- sending email
  'smtp.timeout': { en: 'The mail server did not answer in time.', tr: 'E-posta sunucusu zamanında yanıt vermedi.' },
  'smtp.closed': { en: 'The mail server closed the connection.', tr: 'E-posta sunucusu bağlantıyı kapattı.' },
  'smtp.unreachable': { en: 'Could not reach {address}.', tr: '{address} adresine ulaşılamadı.' },
  'smtp.off': {
    en: 'Email is not set up. An admin can add SMTP settings in Settings → Email.',
    tr: 'E-posta ayarlanmamış. Bir yönetici SMTP bilgilerini Ayarlar → E-posta bölümünden girebilir.',
  },
  'smtp.sender': { en: 'Set a sender address in Settings → Email.', tr: 'Ayarlar → E-posta bölümünden bir gönderen adresi girin.' },
  'smtp.greeting': { en: 'Unexpected greeting: {reply}', tr: 'Sunucudan beklenmeyen karşılama: {reply}' },
  'smtp.starttls': {
    en: 'The mail server does not offer STARTTLS. Choose another security option.',
    tr: 'E-posta sunucusu STARTTLS desteklemiyor. Başka bir güvenlik seçeneği seçin.',
  },

  // ---- emails
  'mail.test.subject': { en: 'Hamsi test email', tr: 'Hamsi deneme e-postası' },
  'mail.test.title': { en: 'Email works', tr: 'E-posta çalışıyor' },
  'mail.test.intro': {
    en: 'This is a test from Hamsi. Notifications about assigned tasks will arrive like this.',
    tr: 'Bu, Hamsi\'tan gönderilen bir deneme e-postası. Atanan görevlerle ilgili bildirimler de böyle gelecek.',
  },
  'mail.task': { en: 'Task', tr: 'Görev' },
  'mail.project': { en: 'Project', tr: 'Proje' },
  'mail.priority': { en: 'Priority', tr: 'Öncelik' },
  'mail.model': { en: 'Model', tr: 'Model' },
  'mail.due': { en: 'Due', tr: 'Bitiş tarihi' },
  'mail.openTask': { en: 'Open the task', tr: 'Görevi aç' },
  'mail.someone': { en: 'Someone', tr: 'Biri' },
  'mail.reviewer': { en: 'A reviewer', tr: 'İnceleyen kişi' },
  'mail.assignee': { en: 'The assignee', tr: 'Görevin sorumlusu' },
  'mail.assigned.subject': { en: '[Hamsi] {key} assigned to you: {title}', tr: '[Hamsi] {key} size atandı: {title}' },
  'mail.assigned.title': { en: '{key} is yours', tr: '{key} artık sizde' },
  'mail.assigned.intro': {
    en: '{actor} assigned you a task in {project}. Open it in Hamsi, copy the command, paste it into your terminal, and Claude Code starts on it. When it is done, check the result and approve it.',
    tr: '{actor}, {project} projesinde size bir görev atadı. Görevi Hamsi\'ta açın. Komutu kopyalayıp terminalinize yapıştırın. Claude Code görev üzerinde çalışmaya başlar. İş bitince sonucu kontrol edip onaylayın.',
  },
  'mail.assigned.footer': {
    en: 'You get these emails because you are on the Hamsi team. Turn them off in your profile.',
    tr: 'Bu e-postaları Hamsi ekibinde olduğunuz için alıyorsunuz. Profilinizden kapatabilirsiniz.',
  },
  'mail.changes.subject': { en: '[Hamsi] Changes requested: {key} {title}', tr: '[Hamsi] Değişiklik istendi: {key} {title}' },
  'mail.changes.title': { en: 'Changes requested on {key}', tr: '{key} için değişiklik istendi' },
  'mail.changes.intro': { en: '{actor} sent {key} back to you.', tr: '{actor}, {key} görevini size geri gönderdi.' },
  'mail.changes.note': { en: 'Note: “{note}”', tr: 'Not: “{note}”' },
  'mail.submitted.subject': { en: '[Hamsi] Ready for review: {key} {title}', tr: '[Hamsi] İncelemeye hazır: {key} {title}' },
  'mail.submitted.title': { en: '{key} is ready for review', tr: '{key} incelemeye hazır' },
  'mail.submitted.intro': {
    en: '{assignee} submitted {key} in {project}. Check the result and approve it, or send it back with a note.',
    tr: '{assignee}, {project} projesindeki {key} görevini incelemeye gönderdi. Sonucu kontrol edin. Uygunsa onaylayın, değilse bir notla geri gönderin.',
  },
  'mail.submitted.button': { en: 'Review it', tr: 'İncele' },
  'mail.check.review.subject': { en: '[Hamsi] Ready for your review: {key} {title}', tr: '[Hamsi] İncelemenizi bekliyor: {key} {title}' },
  'mail.check.review.title': { en: '{key} is ready for your review', tr: '{key} incelemenizi bekliyor' },
  'mail.check.test.subject': { en: '[Hamsi] Ready for your test: {key} {title}', tr: '[Hamsi] Testinizi bekliyor: {key} {title}' },
  'mail.check.test.title': { en: '{key} is ready for your test', tr: '{key} testinizi bekliyor' },
  'mail.check.intro': {
    en: '{key} in {project} has reached you. Check it, then pass it on or send it back with a note.',
    tr: '{project} projesindeki {key} görevi size geldi. Kontrol edin. Sonra bir sonraki aşamaya geçirin ya da bir notla geri gönderin.',
  },
  'mail.changes.from': { en: 'It was sent back from {stage}.', tr: 'Görev {stage} aşamasından geri gönderildi.' },
  'mail.check.design.subject': { en: '[Hamsi] A design to approve: {key} {title}', tr: '[Hamsi] Onayınızı bekleyen tasarım: {key} {title}' },
  'mail.check.design.title': { en: "{key}'s design is ready for you", tr: '{key} görevinin tasarımı sizi bekliyor' },
  'mail.design.subject': { en: '[Hamsi] Design approved: {key} {title}', tr: '[Hamsi] Tasarım onaylandı: {key} {title}' },
  'mail.design.title': { en: "{key}'s design was approved", tr: '{key} görevinin tasarımı onaylandı' },
  'mail.design.intro': {
    en: '{actor} approved the design of {key}. Run the task again: the agent builds it now.',
    tr: '{actor}, {key} görevinin tasarımını onayladı. Görevi yeniden çalıştırın. Agent şimdi tasarımı hayata geçirecek.',
  },
  'mail.invite.subject': { en: 'Your Hamsi account', tr: 'Hamsi hesabınız' },
  'mail.invite.title': { en: 'Welcome to Hamsi, {name}', tr: 'Hamsi\'a hoş geldiniz, {name}' },
  'mail.invite.intro': {
    en: 'You have an account on your team\'s Hamsi. Your username is "{username}". Choose a password to sign in.',
    tr: 'Ekibinizin Hamsi\'unda bir hesabınız var. Kullanıcı adınız "{username}". Giriş yapmak için bir şifre belirleyin.',
  },
  'mail.invite.button': { en: 'Choose a password', tr: 'Şifre belirle' },
  'mail.invite.footer': { en: 'This link works once and expires in 3 days.', tr: 'Bu bağlantı yalnızca bir kez çalışır. Süresi 3 gün sonra dolar.' },
  'mail.reset.title': { en: 'Reset your Hamsi password', tr: 'Hamsi şifrenizi sıfırlayın' },
  'mail.reset.intro': {
    en: 'Someone asked to reset the password for "{username}". If it was you, choose a new password. Otherwise ignore this email.',
    tr: '"{username}" hesabının şifresini sıfırlamak için bir istek geldi. Bu isteği siz yaptıysanız yeni bir şifre belirleyin. Yapmadıysanız bu e-postayı dikkate almayın.',
  },
  'mail.reset.button': { en: 'Choose a new password', tr: 'Yeni şifre belirle' },
  'mail.reset.footer': { en: 'This link works once and expires in 2 hours.', tr: 'Bu bağlantı yalnızca bir kez çalışır. Süresi 2 saat sonra dolar.' },

  // ---- reports: dashboard, CSV and the emailed report
  'reports.nobody': {
    en: 'Nobody to send the report to (check that admins have an email and notifications on).',
    tr: 'Raporu gönderecek kimse yok. Yöneticilerin e-posta adresi olduğunu ve bildirimlerinin açık olduğunu kontrol edin.',
  },
  'reports.unassigned': { en: 'Unassigned', tr: 'Atanmamış' },
  'reports.csvTask': { en: 'Task', tr: 'Görev' },
  'reports.csvTitle': { en: 'Title', tr: 'Başlık' },
  'reports.csvProject': { en: 'Project', tr: 'Proje' },
  'reports.csvCompletedBy': { en: 'Completed by', tr: 'Tamamlayan' },
  'reports.csvApprovedBy': { en: 'Approved by', tr: 'Onaylayan' },
  'reports.csvApprovedAt': { en: 'Approved at ({zone})', tr: 'Onay zamanı ({zone})' },
  'reports.daily': { en: ['{n} task completed today', '{n} tasks completed today'], tr: 'Bugün {n} görev tamamlandı' },
  'reports.weekly': { en: ['{n} task completed this week', '{n} tasks completed this week'], tr: 'Bu hafta {n} görev tamamlandı' },
  'reports.inFlight': {
    en: 'In flight right now: {todo} to do, {doing} in progress, {review} in review, {test} in test, {deploy} waiting to deploy.',
    tr: 'Şu an süren işler: {todo} yapılacak, {doing} sürüyor, {review} incelemede, {test} testte, {deploy} deploy bekliyor.',
  },
  'reports.completed': { en: '{n} completed', tr: '{n} tamamlandı' },
  'reports.nothing': { en: 'Nothing was approved in this period.', tr: 'Bu dönemde onaylanan görev yok.' },
  'reports.open': { en: 'Open the dashboard', tr: 'Panoyu aç' },

  // ---- task history (the archive record keeps English)
  'event.created': { en: 'Created by {who}', tr: '{who} oluşturdu' },
  'event.assigned': { en: '{who} assigned it to {to}', tr: '{who} görevi {to} kullanıcısına atadı' },
  'event.unassigned': { en: '{who} unassigned it', tr: '{who} görevin atamasını kaldırdı' },
  'event.edited': { en: '{who} edited {fields}', tr: ['{who} {fields} bilgisini güncelledi', '{who} {fields} bilgilerini güncelledi'] },
  'event.startedAgent': { en: 'Claude Code started it for {who}', tr: 'Claude Code görevi {who} adına başlattı' },
  'event.started': { en: '{who} started it', tr: '{who} görevi başlattı' },
  'event.submittedAgent': { en: 'Claude Code submitted it for review (for {who})', tr: 'Claude Code görevi {who} adına incelemeye gönderdi' },
  'event.submitted': { en: '{who} submitted it for review', tr: '{who} görevi incelemeye gönderdi' },
  'event.changes': { en: '{who} requested changes', tr: '{who} değişiklik istedi' },
  'event.changesNote': { en: '{who} requested changes: {note}', tr: '{who} değişiklik istedi: {note}' },
  'event.sentBack': { en: '{who} sent it back from {stage}', tr: '{who} görevi {stage} aşamasından geri gönderdi' },
  'event.sentBackNote': { en: '{who} sent it back from {stage}: {note}', tr: '{who} görevi {stage} aşamasından geri gönderdi: {note}' },
  'event.agentSentBack': { en: 'The agent sent it back from {stage} (run by {who})', tr: 'Agent görevi {stage} aşamasından geri gönderdi ({who} çalıştırdı)' },
  'event.passed': { en: '{who} passed {stage}', tr: '{who} {stage} aşamasını onayladı' },
  'event.agentPassed': { en: 'The agent passed {stage} (run by {who})', tr: 'Agent {stage} aşamasını onayladı ({who} çalıştırdı)' },
  'event.agentPassedWaiting': { en: 'The agent passed {stage} (run by {who}). A person finishes it.', tr: 'Agent {stage} aşamasını onayladı ({who} çalıştırdı). Görevi bir kişi bitirir.' },
  'event.approved': { en: '{who} approved it', tr: '{who} görevi onayladı' },
  'event.deployed': { en: '{who} deployed it', tr: '{who} görevi deploy etti' },
  'event.archived': { en: 'Archived to {path}', tr: '{path} olarak arşivlendi' },
  'event.attached': { en: '{who} attached {name}', tr: '{who} {name} resmini ekledi' },
  'event.detached': { en: '{who} removed the attachment {name}', tr: '{who} {name} ekini kaldırdı' },
  'event.reopened': { en: '{who} reopened it', tr: '{who} görevi yeniden açtı' },
  'event.designReady': { en: '{who} sent the design for approval', tr: '{who} tasarımı onaya gönderdi' },
  'event.designReadyAgent': { en: 'Claude Code sent the design for approval (for {who})', tr: 'Claude Code tasarımı {who} adına onaya gönderdi' },
  'event.designApproved': { en: '{who} approved the design', tr: '{who} tasarımı onayladı' },
  'event.designApprovedNote': { en: '{who} approved the design: {note}', tr: '{who} tasarımı onayladı: {note}' },
  'event.continued': { en: '{who} let the agent go on', tr: "{who} agent'ın devam etmesine izin verdi" },
  'event.moved': { en: '{who} moved it back to To Do', tr: '{who} görevi Yapılacak aşamasına geri aldı' },
  'event.other': { en: '{who}: {type}', tr: '{who}: {type}' },
  // Field names in "edited" events. English keeps the raw names it always showed.
  'field.title': { en: 'title', tr: 'başlık' },
  'field.description': { en: 'description', tr: 'açıklama' },
  'field.acceptance': { en: 'acceptance', tr: 'kabul kriterleri' },
  'field.area': { en: 'docs folder', tr: 'doküman klasörü' },
  'field.priority': { en: 'priority', tr: 'öncelik' },
  'field.model': { en: 'model', tr: 'model' },
  'field.dueDate': { en: 'dueDate', tr: 'bitiş tarihi' },
  'field.docs': { en: 'docs', tr: 'dokümanlar' },
  'field.agent': { en: 'agent', tr: 'agent' },
  'field.skill': { en: 'skill', tr: 'skill' },
  'field.cli': { en: 'agent app', tr: 'agent uygulaması' },
  'field.reviewer': { en: 'reviewer', tr: 'inceleyen' },
  'field.tester': { en: 'tester', tr: 'test eden' },
  'field.deploy': { en: 'deploy', tr: 'deploy' },
  'field.type': { en: 'type', tr: 'tip' },
  'field.design': { en: 'design', tr: 'tasarım' },
  // Stage names inside history lines and emails.
  'stageName.design': { en: 'Design', tr: 'Tasarım' },
  'stageName.review': { en: 'Review', tr: 'İnceleme' },
  'stageName.test': { en: 'Test', tr: 'Test' },
  'stageName.deploy': { en: 'Deploy', tr: 'Deploy' },
};

/**
 * The text for `key` in `lang` (English when missing), with {placeholders}
 * filled from `vars`. A key that is not in the table comes back as written,
 * so a plain English message still works.
 */
export function t(lang, key, vars = {}) {
  const entry = STRINGS[key];
  let text = entry ? entry[lang] ?? entry.en : key;
  if (Array.isArray(text)) text = text[vars.n === 1 ? 0 : 1];
  return String(text).replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name] ?? '') : m));
}
