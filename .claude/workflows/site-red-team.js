export const meta = {
  name: 'site-red-team',
  description: 'Hanımeller sitesini 5 farklı açıdan zorlar, bulunan hataları bağımsız olarak doğrular',
  whenToUse: 'Menü, kampanya, arama ya da tasarım değişikliğinden sonra, yayına almadan önce',
  phases: [{ title: 'Saldırı' }, { title: 'Doğrulama' }],
}
// args (isteğe bağlı): { focus: "özellikle bakılacak konu", known: "zaten bilinen, tekrar yazılmayacaklar" }
const a = args || {}
const COMMON = `Hanımeller Beylikdüzü ev yemekleri sitesinin kırmızı takımındasın. Site: çalışma klasöründeki tek dosya index.html (yerel sürümü test et).
Müşteriler çoğunlukla telefonda Instagram'dan gelir, fiyata bakar, WhatsApp'tan sipariş verir.
Tarayıcı: node .claude/red-team/browse.mjs --js '<kod; return ile sonuç; sleep(ms) hazır>' [--w 375 --h 812 --mobile --shot /yol.png --block fonts.g --reduced-motion]. Paylaşılan Browser panelini KULLANMA.
Kurallar: SALT OKUNUR; depodaki hiçbir dosyayı değiştirme, commit/push yapma, WhatsApp/telefon linklerini açma. Geçici dosyaları mktemp -d içine koy.
Hız: birbirinden bağımsız denemeleri tek komutta & ve wait ile en fazla 2 Chrome paralel çalıştır; tek açılışta çok senaryo dene; her betik 1 dakikanın altında bitsin. En fazla yaklaşık 15 komutla sonuca var.
Yalnızca müşteriyi gerçekten etkileyen, yeniden ürettiğin kusurları bildir; zevk meselesi ve yeni özellik önerisi yazma. En fazla 6 bulgu. Bulgu yoksa boş liste dön.
Fiyat ve birim uydurma: işletmenin karar vermesi gereken konularda needsOwner=true yaz.
${a.focus ? 'Özel odak: ' + a.focus : ''}
${a.known ? 'Zaten bilinenler (bildirme): ' + a.known : ''}`
const LENSES = [
  ['arama', 'ARAMA: müşterinin yazabileceği en az 80 sorgu dene (Türkçe karaktersiz, büyük harf, ekli, yazım hatalı, çok kelimeli, birimli, emoji, çok uzun). MENU içindeki HER ürün kendi adıyla ve adının her anlamlı kelimesiyle bulunuyor mu? Alakasız sonuç, sonucu boş kalması gerekirken dolan sorgu, arama + sekme etkileşimi, temizleme.'],
  ['arayuz', 'ARAYÜZ VE ETKİLEŞİM: 320, 375, 768, 1280 genişlik ve yatay telefon. Taşma, üst üste binme, yapışkan çubuklar, sekme/kaydırma takibi, başa dönüş (#top), bağlantı hedefleri, hızlı ardışık tıklama. Ekran görüntüsü alıp Read ile bak.'],
  ['erisim', 'ERİŞİLEBİLİRLİK: klavye ile kullanım, görünür odak, ekran okuyucu rolleri/adları (tab rolleri, sonuç duyurusu), kontrast oranlarını hesapla, dokunma hedefi boyutu, reduced-motion.'],
  ['icerik', 'İÇERİK VE FİYAT TUTARLILIĞI: MENU, kampanya kartları, kayan yazı, meta açıklamaları ve WhatsApp mesajları birbiriyle çelişiyor mu? Toplamları hesapla, çift ürün, yazım hatası, kodlanmış WhatsApp metinleri, telefon numarası, üstü çizili fiyatlar.'],
  ['dayaniklilik', 'DAYANIKLILIK: yazı tipleri engelli, yavaş ağ, JavaScript hatası/kapalı, eski iOS Safari uyumu (kullanılan API ve CSS), reveal animasyonunun içeriği görünmez bırakması, link önizlemesi/SEO etiketleri, güvenlik (arama kutusundan HTML enjeksiyonu).'],
]
const FINDINGS = { type: 'object', required: ['findings'], properties: { findings: { type: 'array', items: { type: 'object',
  required: ['title', 'severity', 'repro', 'where', 'fix', 'needsOwner'], properties: {
    title: { type: 'string' }, severity: { enum: ['yüksek', 'orta', 'düşük'] }, repro: { type: 'string' },
    where: { type: 'string' }, fix: { type: 'string' }, needsOwner: { type: 'boolean' } } } } } }
const VERDICTS = { type: 'object', required: ['verdicts'], properties: { verdicts: { type: 'array', items: { type: 'object',
  required: ['index', 'real', 'evidence'], properties: { index: { type: 'integer' }, real: { type: 'boolean' }, evidence: { type: 'string' } } } } } }

const results = await pipeline(LENSES,
  ([key, brief]) => agent(`${COMMON}\n\nGörevin — ${brief}`, { label: `saldırı:${key}`, phase: 'Saldırı', schema: FINDINGS }),
  async (r, [key]) => {
    if (!r) return { lens: key, error: 'saldırı ajanı sonuç vermedi', findings: [] }
    if (!r.findings.length) return { lens: key, findings: [] }
    const v = await agent(`${COMMON}\n\nGörevin yeni hata aramak DEĞİL: aşağıdaki iddiaları çürütmeye çalış. Her birini kendin yeniden üret; üretemezsen ya da müşteriyi etkilemiyorsa real=false. Her index için bir karar ver.\n${JSON.stringify(r.findings.map((f, index) => ({ index, ...f })))}`,
      { label: `doğrulama:${key}`, phase: 'Doğrulama', schema: VERDICTS })
    return { lens: key, findings: r.findings.map((f, i) => {
      const x = v?.verdicts.find(y => y.index === i)
      return { ...f, verdict: x ? (x.real ? 'DOĞRULANDI' : 'ÇÜRÜTÜLDÜ') : 'DOĞRULANMADI', evidence: x?.evidence }
    }) }
  })
const missing = LENSES.filter((_, i) => !results[i]).map(l => l[0])
if (missing.length) log('Tamamlanamayan açılar: ' + missing.join(', '))
return { results: results.filter(Boolean), missing }
