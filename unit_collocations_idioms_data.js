/**
 * Unit Collocations & Idioms Engine (v111.0)
 * - Maps & cleans all 29 topics (1,639 items) from APP_DATA.collocationsAndIdioms onto Units 1..37
 * - Supplements curated IELTS/Everyday Collocations & Idioms for all 37 Units with bilingual examples
 * - Exposes Common Idioms Pack + per-Unit & per-Topic selectors for #tab-review and #tab-flashcard
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.UnitCollocationsEngine = api;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function getRoot() {
    if (typeof window !== 'undefined') return window;
    if (typeof globalThis !== 'undefined') return globalThis;
    return {};
  }

  function cleanOcrText(raw, isPhrase) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    // Strip trailing isolated OCR artifacts (digits, semicolons, colons, backticks, dangling dashes)
    s = s
      .replace(/[`;—–]+/g, ' ')
      .replace(/\s+[:;,-]+\s*$/g, '')
      .replace(/\s+\d+\s*$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (isPhrase) {
      s = s
        .replace(/\bitis\b/gi, 'It is')
        .replace(/\bimsurance\b/gi, 'insurance')
        .replace(/\bgaderning\b/gi, 'gardening')
        .replace(/\bkKeep\b/g, 'keep')
        .replace(/\bGut of reach\b/gi, 'Out of reach')
        .replace(/\bTobe\b/g, 'To be')
        .replace(/\bali\b/g, 'all')
        .replace(/\biry\/attempt\b/gi, 'try/attempt')
        .replace(/by coincide\b/gi, 'by coincidence');
    } else {
      s = s
        .replace(/\bxa hơi\b/gi, 'xả hơi')
        .replace(/\bngang đọc\b/gi, 'ngang dọc')
        .replace(/\bnóitốtvề\b/gi, 'nói tốt về')
        .replace(/\bchuẩn bi\b/gi, 'chuẩn bị')
        .replace(/\bđi thang\b/gi, 'đi thẳng')
        .replace(/\blàm gi\b/gi, 'làm gì')
        .replace(/\bvui về\b/gi, 'vui vẻ')
        .replace(/\bcho đù\b/gi, 'cho dù')
        .replace(/\bhội\b/gi, 'hỏi')
        .replace(/\bđú can dam\b/gi, 'đủ can đảm')
        .replace(/\bwu tiên\b/gi, 'ưu tiên')
        .replace(/\bđặt hang đầu\b/gi, 'đặt hàng đầu')
        .replace(/\bsw chú ý\b/gi, 'sự chú ý')
        .replace(/\b16i thời hồng hóc\b/gi, 'lỗi thời, hỏng hóc')
        .replace(/\blâm vuen\b/gi, 'làm vườn')
        .replace(/\bthanh than\b/gi, 'thanh thản');
    }
    return s.trim();
  }

  // Mapping from Unit number (1..37) -> topicIds in APP_DATA.collocationsAndIdioms
  const UNIT_TO_TOPIC_IDS = {
    1: [1, 3, 4, 29],         // Me & Mine (Sở hữu & Đồ vật)
    2: [7, 8, 9, 28],         // Behaviour (Hành vi & Cảm xúc)
    3: [16, 26, 29],          // Working Life (Công việc & Tính cách)
    4: [11, 28],              // Fact or Fiction (Sự thật & Truyền thông)
    5: [17, 24, 29],          // Consumer (Tiêu dùng & Mua sắm)
    6: [18, 20],              // Places (Đô thị & Du lịch)
    7: [14, 28],              // Connect (Giao tiếp & Công nghệ)
    8: [2, 23, 25, 26],       // Wisdom (Trí tuệ & Lời khuyên)
    9: [10, 22],              // Health & Diet
    10: [4, 10, 29],          // Food & Lifestyle
    11: [3, 4, 5, 6],         // Stages of Life & Housing
    12: [11, 12, 13, 17],     // Leisure & E-commerce
    13: [11, 12, 22],         // Arts & Environment
    14: [19, 22],             // Nature & Wildlife
    15: [19, 22, 27],         // Climate & Ecosystem
    16: [15, 18],             // Travel & Lifelong Learning
    17: [14, 26],             // Technology & Mindset
    18: [15, 16, 26],         // Higher Education & Careers
    19: [16, 25, 26],         // Work Skills & Occupations
    20: [5, 6, 18],           // Cross-Cultural & Traditions
    21: [8, 9, 28],           // Gestures, Feelings & Media
    22: [1, 13, 20],          // News, Community & Sports
    23: [20, 21, 22, 27],     // Global Issues & Urbanization
    24: [20, 22, 24],         // Population, Slums & Ecology
    25: [20, 22, 27],         // Green Living & Community
    26: [20, 21, 28],         // Equal Rights & Smart City
    27: [18, 20],             // Transport & Modern Tourism
    28: [17, 24, 29],         // Finance, Shopping & Nature
    29: [11, 12, 18],         // Culture, Heritage & Festivals
    30: [23, 27, 28],         // Agreements & Community Projects
    31: [14, 27],             // Inventions, Gadgets & Hardware
    32: [11, 14, 25],         // Artificial Intelligence & Media
    33: [8, 9, 16],           // Materials, Professions & Emotions
    34: [23, 25, 26],         // Achievements, History & Vision
    35: [21, 23, 26],         // Responsibility & Time Management
    36: [1, 2],               // Custom Items
    37: [1, 2, 25, 26, 27, 28] // Selected Structures & Collocations
  };

  function cItem(word, pos, meaning_vi, meaning_en, example, example_vi, pron, level) {
    return {
      word,
      pos: pos || 'collocation',
      type: pos === 'idiom' ? 'idiom' : 'collocation',
      meaning_vi,
      meaning_en: meaning_en || '',
      example: example || word,
      example_vi: example_vi || meaning_vi,
      pron: pron || '',
      level: level || 'B2',
      isIdiom: true
    };
  }

  // Curated bilingual Collocations & Idioms mapped to ALL 37 Units
  const CURATED_UNIT_PHRASES = {
    1: [
      cItem('pass down', 'collocation', 'truyền lại (cho thế hệ sau)', 'give or hand down to younger generations', 'This gold watch was passed down to me by my grandfather.', 'Chiếc đồng hồ vàng này được ông tôi truyền lại cho tôi.', '/pɑːs daʊn/', 'B1+'),
      cItem('sentimental value', 'collocation', 'giá trị tinh thần', 'emotional worth rather than financial value', 'My grandmother’s ring holds huge sentimental value for me.', 'Chiếc nhẫn của bà mang lại giá trị tinh thần rất lớn đối với tôi.', '/ˌsentɪˈmentl ˈvæljuː/', 'B2'),
      cItem('part with something', 'collocation', 'chia tay, từ bỏ món đồ gì (dù tiếc)', 'give away or sell something you want to keep', 'I could never part with my childhood photo album.', 'Tôi không bao giờ nỡ bỏ đi cuốn album ảnh thời thơ ấu của mình.', '/pɑːrt wɪð/', 'B2'),
      cItem('hand-me-down', 'collocation', 'đồ cũ truyền tay (quần áo, vật dụng dùng lại)', 'something passed on after being used by someone else', 'Growing up, I wore a lot of hand-me-downs from my older brother.', 'Hồi nhỏ tôi mặc rất nhiều đồ dùng lại từ anh trai.', '/ˈhænd mi daʊn/', 'B2'),
      cItem('worth a fortune', 'idiom', 'đáng giá cả gia tài, cực kỳ đắt đỏ', 'extremely valuable or expensive', 'That antique vase in the hallway must be worth a fortune.', 'Chiếc bình cổ ở hành lang kia hẳn đáng giá cả gia tài.', '/wɜːrθ ə ˈfɔːrtʃən/', 'B2'),
      cItem('pack rat', 'idiom', 'người hay tích trữ đồ đạc, không nỡ vứt gì', 'a person who keeps unnecessary things rather than throwing them away', 'My dad is a bit of a pack rat and keeps every old newspaper.', 'Bố tôi hơi thích giữ đồ cũ, tờ báo nào cũng giữ lại.', '/ˈpæk ræt/', 'B2+')
    ],
    2: [
      cItem('keep one’s temper', 'collocation', 'kiềm chế cơn nóng giận, giữ bình tĩnh', 'stay calm and not get angry', 'Even during heated debates, he always manages to keep his temper.', 'Ngay cả khi tranh luận gay gắt, anh ấy luôn giữ được bình tĩnh.', '/kiːp wʌnz ˈtempər/', 'B2'),
      cItem('bottle up one’s feelings', 'idiom', 'dồn nén cảm xúc trong lòng', 'keep strong emotions hidden inside', 'It is unhealthy to bottle up your feelings when you feel stressed.', 'Dồn nén cảm xúc khi căng thẳng là điều không tốt cho sức khỏe.', '/ˈbɒtl ʌp wʌnz ˈfiːlɪŋz/', 'B2'),
      cItem('wear one’s heart on one’s sleeve', 'idiom', 'sống thật cảm xúc, dễ bộc lộ tình cảm', 'openly show one’s emotions', 'Mai wears her heart on her sleeve, so you always know how she feels.', 'Mai rất bộc trực cảm xúc nên bạn luôn biết cô ấy nghĩ gì.', '/wer wʌnz hɑːrt ɒn sliːv/', 'C1'),
      cItem('lose one’s cool', 'idiom', 'mất bình tĩnh, nổi nóng', 'suddenly become angry or upset', 'I tried to stay polite, but I nearly lost my cool after the third delay.', 'Tôi cố giữ lịch sự nhưng suýt mất bình tĩnh sau lần trễ thứ ba.', '/luːz wʌnz kuːl/', 'B2'),
      cItem('see eye to eye', 'idiom', 'đồng quan điểm, hợp ý nhau', 'agree fully with someone', 'We don’t always see eye to eye on budget priorities.', 'Chúng tôi không phải lúc nào cũng đồng quan điểm về ưu tiên ngân sách.', '/siː aɪ tuː aɪ/', 'B2'),
      cItem('get off on the wrong foot', 'idiom', 'khởi đầu không suôn sẻ, gây ấn tượng xấu ban đầu', 'start a relationship or task badly', 'They got off on the wrong foot at the first meeting, but later became friends.', 'Họ khởi đầu hơi gượng gạo ở buổi họp đầu tiên nhưng sau lại thành bạn.', '/ɡet ɒf ɒn ðə rɒŋ fʊt/', 'B2+')
    ],
    3: [
      cItem('climb the career ladder', 'collocation', 'thăng tiến trong sự nghiệp', 'advance through stages in a job or profession', 'She worked hard for five years to climb the career ladder.', 'Cô ấy làm việc chăm chỉ suốt 5 năm để thăng tiến sự nghiệp.', '/klaɪm ðə kəˈrɪr ˈlædər/', 'B2'),
      cItem('burn the midnight oil', 'idiom', 'thức khuya làm việc / học bài miệt mài', 'work or study late into the night', 'Engineers had to burn the midnight oil to meet the launch deadline.', 'Các kỹ sư phải thức khuya làm việc để kịp hạn ra mắt.', '/bɜːrn ðə ˈmɪdnaɪt ɔɪl/', 'B2'),
      cItem('pull one’s weight', 'idiom', 'làm tròn phần việc của mình', 'do one’s fair share of the work', 'Every member must pull their weight if the team is to succeed.', 'Mỗi thành viên đều phải làm tròn trách nhiệm để cả nhóm thành công.', '/pʊl wʌnz weɪt/', 'B2'),
      cItem('make ends meet', 'idiom', 'kiếm đủ sống, xoay xở chi tiêu', 'earn just enough money to pay for necessities', 'Many graduates struggle to make ends meet in expensive cities.', 'Nhiều sinh viên mới ra trường chật vật trang trải ở các thành phố đắt đỏ.', '/meɪk endz miːt/', 'B2'),
      cItem('dead-end job', 'collocation', 'công việc không có cơ hội thăng tiến', 'a job with little chance of promotion', 'He left his dead-end job to train as a software developer.', 'Anh ấy bỏ công việc bế tắc cơ hội thăng tiến để học lập trình.', '/ded end dʒɒb/', 'B2'),
      cItem('learn the ropes', 'idiom', 'nắm bắt cách làm việc mới, làm quen quy trình', 'learn how a particular job or task works', 'It takes a few weeks for new interns to learn the ropes.', 'Thực tập sinh mới cần vài tuần để làm quen quy trình công việc.', '/lɜːrn ðə rəʊps/', 'B2')
    ],
    4: [
      cItem('take something with a grain of salt', 'idiom', 'nghe với thái độ hoài nghi, không tin hoàn toàn', 'view information skeptically rather than accepting it as complete truth', 'You should take online rumors with a grain of salt.', 'Bạn nên giữ thái độ hoài nghi trước những tin đồn trên mạng.', '/teɪk wɪð ə ɡreɪn əv sɔːlt/', 'B2'),
      cItem('spread like wildfire', 'idiom', 'lan truyền chóng mặt', 'spread very rapidly to many people', 'The fake news clip spread like wildfire across social media.', 'Đoạn tin giả lan truyền chóng mặt khắp mạng xã hội.', '/spred laɪk ˈwaɪldfaɪər/', 'B2'),
      cItem('bend the truth', 'idiom', 'bóp méo sự thật, nói sai lệch đi một chút', 'distort facts slightly without telling an outright lie', 'Politicians sometimes bend the truth to look better in polls.', 'Đôi khi chính trị gia bóp méo sự thật để lấy điểm trong thăm dò.', '/bend ðə truːθ/', 'B2'),
      cItem('fact-check a claim', 'collocation', 'kiểm chứng tính xác thực của tuyên bố', 'verify whether a statement is factually accurate', 'Responsible journalists always fact-check claims before publishing.', 'Nhà báo có trách nhiệm luôn kiểm chứng thông tin trước khi đăng.', '/fækt tʃek ə kleɪm/', 'B2'),
      cItem('hit the headlines', 'collocation', 'trở thành tâm điểm báo chí', 'become major news in newspapers and TV', 'The leaked report hit the headlines overnight.', 'Bản báo cáo rò rỉ lập tức lên trang nhất chỉ sau một đêm.', '/hɪt ðə ˈhedlaɪnz/', 'B2'),
      cItem('stretch the imagination', 'collocation', 'vượt quá sức tưởng tượng', 'be hard to believe', 'It stretches the imagination to think no one noticed the error.', 'Thật khó tưởng tượng rằng chẳng ai nhận ra sai sót đó.', '/stretʃ ði ɪˌmædʒɪˈneɪʃn/', 'C1')
    ],
    5: [
      cItem('go on a spending spree', 'collocation', 'mua sắm thả ga, vung tiền mua sắm', 'spend a lot of money in a short period', 'During the holiday sales, many shoppers go on a spending spree.', 'Trong dịp giảm giá lễ hội, nhiều người tiêu dùng mua sắm thả ga.', '/ɡəʊ ɒn ə ˈspendɪŋ spriː/', 'B2'),
      cItem('cost an arm and a leg', 'idiom', 'đắt cắt cổ, tốn bộn tiền', 'be extremely expensive', 'Repairing a luxury car screen can cost an arm and a leg.', 'Sửa màn hình xe sang có thể tốn một khoản tiền cắt cổ.', '/kɒst ən ɑːrm ənd ə leɡ/', 'B2'),
      cItem('value for money', 'collocation', 'đáng đồng tiền bát gạo', 'good quality compared to the price paid', 'Local street food offers incredible value for money.', 'Ẩm thực đường phố địa phương cực kỳ đáng đồng tiền.', '/ˈvæljuː fɔːr ˈmʌni/', 'B1+'),
      cItem('window shopping', 'collocation', 'ngắm đồ qua cửa kính mà không mua', 'looking at goods in shop windows without buying', 'We spent Sunday afternoon window shopping at the new mall.', 'Chúng tôi dành chiều Chủ Nhật dạo ngắm đồ ở trung tâm thương mại mới.', '/ˈwɪndəʊ ˈʃɒpɪŋ/', 'B1+'),
      cItem('impulse buying', 'collocation', 'mua sắm bốc đồng (chưa lên kế hoạch)', 'buying things suddenly without planning', 'Checkout displays are designed to encourage impulse buying.', 'Quầy thu ngân được bố trí để kích thích việc mua hàng bốc đồng.', '/ˈɪmpʌls ˈbaɪɪŋ/', 'B2'),
      cItem('shop around', 'collocation', 'đi khảo giá nhiều nơi trước khi mua', 'compare prices and quality across different stores', 'Always shop around before signing an annual phone contract.', 'Luôn khảo giá kỹ trước khi ký hợp đồng điện thoại theo năm.', '/ʃɒp əˈraʊnd/', 'B2')
    ],
    6: [
      cItem('off the beaten track', 'idiom', 'nơi hẻo lánh, ít khách du lịch biết tới', 'in a quiet place away from popular tourist routes', 'We found a peaceful village off the beaten track in Ha Giang.', 'Chúng tôi tìm thấy một ngôi làng yên bình ít khách du lịch ở Hà Giang.', '/ɒf ðə ˈbiːtn træk/', 'B2'),
      cItem('hustle and bustle', 'idiom', 'nhịp sống hối hả, nhộn nhịp', 'noisy and energetic activity in a busy city', 'Many travelers visit rural homestays to escape the hustle and bustle.', 'Nhiều du khách tìm về homestay vùng quê để tránh xa sự xô bồ.', '/ˈhʌsl ənd ˈbʌsl/', 'B2'),
      cItem('a stone’s throw from', 'idiom', 'cách một quãng rất gần (ném hòn đá là tới)', 'very close in distance to something', 'Our hotel is just a stone’s throw from the old quarter.', 'Khách sạn của chúng tôi chỉ cách khu phố cổ vài bước chân.', '/ə stəʊnz θrəʊ frəm/', 'B2'),
      cItem('breathtaking scenery', 'collocation', 'phong cảnh đẹp ngoạn mục', 'extremely beautiful natural views', 'The mountain pass rewards cyclists with breathtaking scenery.', 'Đèo núi mang lại cho người đạp xe phong cảnh ngoạn mục.', '/ˈbreθteɪkɪŋ ˈsiːnəri/', 'B2'),
      cItem('traffic congestion', 'collocation', 'tình trạng ùn tắc giao thông', 'crowded roads causing slow vehicles', 'Expanding metro lines helps ease urban traffic congestion.', 'Mở rộng các tuyến metro giúp giảm ùn tắc giao thông đô thị.', '/ˈtræfɪk kənˈdʒestʃən/', 'B2'),
      cItem('feel at home', 'idiom', 'cảm thấy thoải mái như ở nhà', 'feel relaxed and comfortable in a place', 'Warm hospitality made the international students feel at home.', 'Sự hiếu khách nồng hậu khiến du học sinh thấy thoải mái như ở nhà.', '/fiːl æt həʊm/', 'B1+')
    ],
    7: [
      cItem('bridge the gap', 'collocation', 'thu hẹp khoảng cách (thế hệ, công nghệ)', 'reduce differences or connect two separate groups', 'Video calls help bridge the gap between grandparents and grandchildren.', 'Cuộc gọi video giúp thu hẹp khoảng cách giữa ông bà và con cháu.', '/brɪdʒ ðə ɡæp/', 'B2'),
      cItem('stay in touch', 'collocation', 'giữ liên lạc thường xuyên', 'maintain regular communication', 'Even after graduation, we promised to stay in touch.', 'Ngay cả sau khi tốt nghiệp, chúng tôi hứa vẫn giữ liên lạc.', '/steɪ ɪn tʌtʃ/', 'B1+'),
      cItem('on the same wavelength', 'idiom', 'cùng tần số, rất hiểu ý nhau', 'think in a similar way and understand each other well', 'From our very first project, my co-founder and I were on the same wavelength.', 'Ngay từ dự án đầu, tôi và đồng sáng lập đã rất ăn ý nhau.', '/ɒn ðə seɪm ˈweɪvleŋθ/', 'C1'),
      cItem('cross wires', 'idiom', 'hiểu nhầm nhau trong giao tiếp', 'misunderstand each other due to poor communication', 'Sorry I arrived late — we must have got our wires crossed about the time.', 'Xin lỗi tôi đến muộn — chắc chúng ta hiểu nhầm giờ hẹn rồi.', '/krɒs ˈwaɪərz/', 'B2'),
      cItem('digital divide', 'collocation', 'khoảng cách tiếp cận công nghệ số', 'the gap between people with and without internet access', 'Free public Wi-Fi helps narrow the digital divide in rural towns.', 'Wi-Fi công cộng miễn phí giúp thu hẹp khoảng cách số ở vùng quê.', '/ˈdɪdʒɪtl dɪˈvaɪd/', 'C1'),
      cItem('drop someone a line', 'idiom', 'nhắn/viết vài dòng cho ai đó', 'send a brief message or email to someone', 'Drop me a line when your flight lands in Hanoi.', 'Nhắn cho tôi một tin khi chuyến bay của bạn hạ cánh ở Hà Nội nhé.', '/drɒp ˈsʌmwʌn ə laɪn/', 'B2')
    ],
    8: [
      cItem('words of wisdom', 'collocation', 'những lời khuyên chí lý, sâu sắc', 'wise advice from someone experienced', 'My mentor’s words of wisdom helped me choose the right major.', 'Lời khuyên sâu sắc của cố vấn giúp tôi chọn đúng ngành.', '/wɜːrdz əv ˈwɪzdəm/', 'B2'),
      cItem('food for thought', 'idiom', 'điều đáng suy ngẫm', 'something worth thinking carefully about', 'Her lecture on ethics gave the whole class plenty of food for thought.', 'Bài giảng về đạo đức của cô cho cả lớp rất nhiều điều đáng suy ngẫm.', '/fuːd fɔːr θɔːt/', 'B2'),
      cItem('hindsight is 20/20', 'idiom', 'việc xảy ra rồi nhìn lại mới thấy rõ đúng sai', 'it is easy to understand events after they happen', 'We would invest earlier if we could — hindsight is always 20/20.', 'Giá mà đầu tư sớm hơn — chuyện qua rồi nhìn lại lúc nào chẳng sáng suốt.', '/ˈhaɪndsaɪt ɪz ˈtwenti ˈtwenti/', 'C1'),
      cItem('think twice before', 'collocation', 'suy nghĩ kỹ trước khi quyết định', 'consider carefully before acting', 'Users should think twice before sharing personal data on unknown apps.', 'Người dùng nên cân nhắc kỹ trước khi chia sẻ dữ liệu cho app lạ.', '/θɪŋk twaɪs bɪˈfɔːr/', 'B1+'),
      cItem('common sense', 'collocation', 'lẽ thường tình, sự phán đoán thực tế', 'sound practical judgment', 'Wearing a helmet on a motorbike is just basic common sense.', 'Đội mũ bảo hiểm khi đi xe máy là lẽ thường cơ bản.', '/ˈkɒmən sens/', 'B1+'),
      cItem('a blessing in disguise', 'idiom', 'trong cái rủi có cái may', 'something bad that turns out to bring good results', 'Losing that job was a blessing in disguise because it pushed me to start a business.', 'Mất việc đó hóa ra lại là may mắn vì nó thúc đẩy tôi khởi nghiệp.', '/ə ˈblesɪŋ ɪn dɪsˈɡaɪz/', 'B2')
    ],
    9: [
      cItem('balanced diet', 'collocation', 'chế độ ăn uống cân bằng dinh dưỡng', 'eating the right proportions of nutrients', 'Combining lean protein and fresh vegetables ensures a balanced diet.', 'Kết hợp đạm nạc và rau tươi giúp đảm bảo chế độ ăn cân bằng.', '/ˈbælənst ˈdaɪət/', 'B1+'),
      cItem('under the weather', 'idiom', 'hơi mệt trong người, không được khỏe', 'feeling slightly ill or tired', 'I’m feeling a bit under the weather today, so I’ll rest early.', 'Hôm nay tôi thấy hơi mệt nên sẽ nghỉ ngơi sớm.', '/ˈʌndər ðə ˈweðər/', 'B2'),
      cItem('fit as a fiddle', 'idiom', 'khỏe như vâm, rất sung sức', 'in excellent physical health', 'Thanks to daily swimming, my 70-year-old grandpa is fit as a fiddle.', 'Nhờ bơi lội mỗi ngày, ông nội 70 tuổi của tôi vẫn rất khỏe mạnh.', '/fɪt æz ə ˈfɪdl/', 'B2'),
      cItem('recharge one’s batteries', 'idiom', 'nạp lại năng lượng (nghỉ ngơi phục hồi sức)', 'rest to regain energy and focus', 'A weekend hike is the best way to recharge your batteries.', 'Một chuyến đi bộ cuối tuần là cách tốt nhất để nạp lại năng lượng.', '/riːˈtʃɑːrdʒ wʌnz ˈbætəriz/', 'B2'),
      cItem('sedentary lifestyle', 'collocation', 'lối sống ít vận động', 'a way of living with lots of sitting and little exercise', 'Office workers face health risks from a sedentary lifestyle.', 'Nhân viên văn phòng dễ gặp rủi ro sức khỏe do lối sống ngồi nhiều.', '/ˈsednteri ˈlaɪfstaɪl/', 'C1'),
      cItem('preventive medicine', 'collocation', 'y học dự phòng', 'healthcare focused on preventing illness', 'Regular health check-ups are the cornerstone of preventive medicine.', 'Khám định kỳ là nền tảng của y học dự phòng.', '/prɪˈventɪv ˈmedɪsn/', 'C1')
    ],
    10: [
      cItem('organic produce', 'collocation', 'nông sản hữu cơ', 'fruits and vegetables grown without synthetic chemicals', 'Supermarkets now dedicate entire aisles to local organic produce.', 'Các siêu thị hiện dành hẳn một dãy kệ cho nông sản hữu cơ địa phương.', '/ɔːrˈɡænɪk ˈprɒdjuːs/', 'B2'),
      cItem('acquire a taste for', 'collocation', 'dần dần thích ăn/uống món gì đó', 'gradually learn to like a new food or flavor', 'Many foreigners quickly acquire a taste for Vietnamese pho and coffee.', 'Nhiều người nước ngoài nhanh chóng thích phở và cà phê Việt Nam.', '/əˈkwaɪər ə teɪst fɔːr/', 'C1'),
      cItem('have a sweet tooth', 'idiom', 'rất thích ăn đồ ngọt', 'enjoy sugary foods and desserts very much', 'Because I have a sweet tooth, I try to keep dark fruit around instead of candy.', 'Vì hảo ngọt nên tôi giữ trái cây khô thay vì ăn kẹo.', '/hæv ə swiːt tuːθ/', 'B2'),
      cItem('home-cooked meal', 'collocation', 'bữa cơm nhà tự nấu', 'a nutritious meal prepared at home', 'Nothing beats a warm home-cooked meal with family after a long trip.', 'Không gì bằng một bữa cơm nhà ấm cúng cùng gia đình sau chuyến đi dài.', '/həʊm kʊkt miːl/', 'B1+'),
      cItem('mouth-watering dish', 'collocation', 'món ăn ngon chảy nước miếng', 'food that looks or smells delicious', 'The chef served a mouth-watering dish of grilled salmon.', 'Đầu bếp phục vụ món cá hồi nướng thơm nức mũi.', '/ˈmaʊθ wɔːtərɪŋ dɪʃ/', 'B2'),
      cItem('bite off more than one can chew', 'idiom', 'ôm đồm quá sức mình', 'try to take on more responsibility than one can handle', 'Don’t bite off more than you can chew by taking six electives at once.', 'Đừng ôm đồm quá sức khi đăng ký liền sáu môn tự chọn cùng lúc.', '/baɪt ɒf mɔːr ðæn kæn tʃuː/', 'B2')
    ],
    11: [
      cItem('settle down', 'collocation', 'ổn định cuộc sống, lập gia đình', 'start a calm, stable life or family in one place', 'After years abroad, he decided to settle down in Da Nang.', 'Sau nhiều năm ở nước ngoài, anh quyết định an cư tại Đà Nẵng.', '/ˈsetl daʊn/', 'B1+'),
      cItem('generation gap', 'collocation', 'khoảng cách thế hệ', 'differences in attitudes between older and younger people', 'Open dialogue narrows the generation gap between parents and teens.', 'Đối thoại cởi mở giúp thu hẹp khoảng cách thế hệ trong gia đình.', '/ˌdʒenəˈreɪʃn ɡæp/', 'B2'),
      cItem('affordable housing', 'collocation', 'nhà ở giá hợp lý', 'homes priced within reach of average earners', 'Building affordable housing near transit hubs benefits young families.', 'Xây nhà ở vừa túi tiền gần trạm giao thông công cộng giúp ích cho gia đình trẻ.', '/əˈfɔːrdəbl ˈhaʊzɪŋ/', 'B2'),
      cItem('stand on one’s own two feet', 'idiom', 'tự lập về tài chính và cuộc sống', 'be independent and support oneself', 'Moving out for university taught me to stand on my own two feet.', 'Ra ở riêng khi học đại học dạy tôi cách tự lập.', '/stænd ɒn wʌnz əʊn tuː fiːt/', 'B2'),
      cItem('turn over a new leaf', 'idiom', 'bước sang trang mới, thay đổi tích cực', 'start behaving in a better, more responsible way', 'Entering adulthood inspired him to turn over a new leaf.', 'Bước vào tuổi trưởng thành thôi thúc anh ấy thay đổi lối sống tích cực hơn.', '/tɜːrn ˈəʊvər ə njuː liːf/', 'B2'),
      cItem('home sweet home', 'idiom', 'không đâu bằng nhà mình', 'a warm expression of gladness at being back home', 'Returning from the airport, she sighed, "Home sweet home!"', 'Về tới nhà từ sân bay, cô ấy thở phào: "Không đâu bằng nhà mình!"', '/həʊm swiːt həʊm/', 'B1+')
    ],
    12: [
      cItem('let one’s hair down', 'idiom', 'thư giãn xả hơi thoải mái', 'relax and enjoy oneself without worrying', 'Friday evenings are for letting your hair down with friends.', 'Tối thứ Sáu là lúc thư giãn xả hơi cùng bạn bè.', '/let wʌnz her daʊn/', 'B2'),
      cItem('add to cart', 'collocation', 'thêm vào giỏ hàng (thương mại điện tử)', 'select an item to purchase on an e-commerce site', 'Shoppers often compare reviews before clicking add to cart.', 'Người mua thường đọc đánh giá trước khi bấm thêm vào giỏ hàng.', '/æd tə kɑːrt/', 'B1+'),
      cItem('cashless payment', 'collocation', 'thanh toán không dùng tiền mặt', 'paying via QR codes, cards, or digital wallets', 'QR codes have made cashless payment standard even at small cafes.', 'Mã QR khiến thanh toán không tiền mặt trở nên phổ biến ngay cả ở quán nhỏ.', '/ˈkæʃləs ˈpeɪmənt/', 'B2'),
      cItem('best of both worlds', 'idiom', 'vẹn cả đôi đường, hưởng lợi cả hai phía', 'enjoying the advantages of two different situations', 'Hybrid shopping gives buyers the best of both worlds: online ease and store trials.', 'Mua sắm kết hợp đem lại lợi thế cả hai mặt: tiện online và thử đồ trực tiếp.', '/best əv bəʊθ wɜːrldz/', 'B2'),
      cItem('paint the town red', 'idiom', 'đi chơi tưng bừng, ăn mừng vui vẻ', 'go out and enjoy nightlife energetically', 'After passing the IELTS exam, we went out to paint the town red.', 'Sau khi đỗ kỳ thi IELTS, chúng tôi đi ăn chơi ăn mừng một bữa tưng bừng.', '/peɪnt ðə taʊn red/', 'B2+'),
      cItem('consumer protection', 'collocation', 'bảo vệ quyền lợi người tiêu dùng', 'laws and measures safeguarding buyers', 'Stronger consumer protection laws curb counterfeit online sales.', 'Luật bảo vệ người tiêu dùng nghiêm ngặt hơn giúp chặn hàng giả online.', '/kənˈsjuːmər prəˈtekʃn/', 'C1')
    ],
    13: [
      cItem('cultural preservation', 'collocation', 'bảo tồn văn hóa nghệ thuật', 'protecting traditional art forms and heritage', 'Museums play a vital role in cultural preservation.', 'Bảo tàng đóng vai trò thiết yếu trong việc bảo tồn văn hóa.', '/ˈkʌltʃərəl ˌprezərˈveɪʃn/', 'C1'),
      cItem('environmental footprint', 'collocation', 'dấu chân môi trường (tác động lên tự nhiên)', 'the total impact of human activity on the environment', 'Recycled stage sets cut the theater festival’s environmental footprint.', 'Sân khấu tái chế giúp giảm dấu chân môi trường của lễ hội kịch.', '/ɪnˌvaɪrənˈmentl ˈfʊtprɪnt/', 'B2+'),
      cItem('a work of art', 'collocation', 'một kiệt tác nghệ thuật', 'something crafted with exceptional skill and beauty', 'The hand-carved lacquer screen is truly a work of art.', 'Bức bình phong sơn mài chạm khắc tay thực sự là một tác phẩm nghệ thuật.', '/ə wɜːrk əv ɑːrt/', 'B1+'),
      cItem('raise awareness of', 'collocation', 'nâng cao nhận thức về vấn đề gì', 'educate the public to care about an issue', 'Street murals help raise awareness of plastic pollution.', 'Tranh tường đường phố góp phần nâng cao nhận thức về ô nhiễm nhựa.', '/reɪz əˈwernəs əv/', 'B2'),
      cItem('breathe new life into', 'idiom', 'thổi luồng sinh khí mới vào', 'revitalize and modernize something old', 'Young artists breathed new life into traditional folk music.', 'Các nghệ sĩ trẻ thổi luồng sinh khí mới vào âm nhạc dân gian.', '/briːð njuː laɪf ˈɪntuː/', 'C1'),
      cItem('think outside the box', 'idiom', 'tư duy sáng tạo vượt khuôn khổ', 'think creatively beyond conventional rules', 'Eco-designers must think outside the box to reuse industrial waste.', 'Nhà thiết kế sinh thái cần tư duy đột phá để tái sử dụng phế liệu.', '/θɪŋk ˌaʊtˈsaɪd ðə bɒks/', 'B2')
    ],
    14: [
      cItem('endangered species', 'collocation', 'loài động thực vật có nguy cơ tuyệt chủng', 'plants or animals at risk of disappearing forever', 'Strict patrols protect endangered species in national parks.', 'Tuần tra nghiêm ngặt giúp bảo vệ các loài nguy cấp ở vườn quốc gia.', '/ɪnˈdeɪndʒərd ˈspiːʃiːz/', 'B2'),
      cItem('natural habitat', 'collocation', 'môi trường sống tự nhiên', 'the native environment where a species lives', 'Deforestation shrinks the natural habitat of giant pandas.', 'Phá rừng thu hẹp môi trường sống tự nhiên của gấu trúc.', '/ˈnætʃrəl ˈhæbɪtæt/', 'B2'),
      cItem('ecological balance', 'collocation', 'cân bằng sinh thái', 'a stable state among organisms in an ecosystem', 'Apex predators help keep the ecological balance intact.', 'Động vật đầu bảng giúp duy trì cân bằng sinh thái ổn định.', '/ˌiːkəˈlɒdʒɪkl ˈbæləns/', 'C1'),
      cItem('in the wild', 'collocation', 'trong môi trường hoang dã', 'living freely in nature rather than captivity', 'Fewer than two thousand saola remain in the wild today.', 'Ngày nay chỉ còn rất ít sao la sống ngoài tự nhiên hoang dã.', '/ɪn ðə waɪld/', 'B1+'),
      cItem('a drop in the ocean', 'idiom', 'muối bỏ bể (rất nhỏ so với nhu cầu thực tế)', 'a tiny contribution compared to what is needed', 'Planting ten trees is a drop in the ocean without ending logging.', 'Trồng mười cây chỉ như muối bỏ bể nếu không chặn nạn phá rừng.', '/ə drɒp ɪn ði ˈəʊʃn/', 'B2'),
      cItem('nature takes its course', 'idiom', 'tự nhiên vận hành theo quy luật vốn có', 'natural processes happen without human interference', 'Rangers often let nature take its course in protected valleys.', 'Kiểm lâm thường để tự nhiên tự vận hành trong các thung lũng bảo tồn.', '/ˈneɪtʃər teɪks ɪts kɔːrs/', 'C1')
    ],
    15: [
      cItem('carbon footprint', 'collocation', 'lượng khí thải carbon sinh ra', 'total greenhouse gases emitted by an individual or product', 'Taking trains instead of short flights lowers your carbon footprint.', 'Đi tàu thay vì bay chặng ngắn giúp giảm lượng phát thải carbon.', '/ˈkɑːrbən ˈfʊtprɪnt/', 'B2'),
      cItem('tip of the iceberg', 'idiom', 'phần nổi của tảng băng chìm (bề nổi nhỏ của vấn đề lớn)', 'a small visible part of a much larger problem', 'Summer heatwaves are just the tip of the iceberg of climate change.', 'Các đợt nắng nóng mùa hè mới chỉ là phần nổi của biến đổi khí hậu.', '/tɪp əv ði ˈaɪsbɜːrɡ/', 'B2'),
      cItem('irreversible damage', 'collocation', 'tổn hại không thể đảo ngược', 'harm that cannot be undone or repaired', 'Rising sea levels risk causing irreversible damage to coastal wetlands.', 'Nước biển dâng có nguy cơ gây thiệt hại không thể cứu vãn cho vùng đất ngập nước.', '/ˌɪrɪˈvɜːrsəbl ˈdæmɪdʒ/', 'C1'),
      cItem('weather the storm', 'idiom', 'vượt qua cơn bão / giai đoạn khó khăn', 'survive a difficult crisis safely', 'Coastal communities must strengthen seawalls to weather the storm.', 'Cộng đồng ven biển cần gia cố đê biển để đứng vững qua giông bão.', '/ˈweðər ðə stɔːrm/', 'B2'),
      cItem('take concrete measures', 'collocation', 'thực hiện các biện pháp thiết thực, cụ thể', 'act decisively with practical steps', 'Governments need to take concrete measures to cut coal reliance.', 'Chính phủ cần có biện pháp cụ thể để giảm phụ thuộc vào than đá.', '/teɪk ˈkɒnkriːt ˈmeʒərz/', 'C1'),
      cItem('on the brink of collapse', 'collocation', 'trên bờ vực sụp đổ', 'extremely close to failure or destruction', 'Several coral reefs are on the brink of collapse due to warming oceans.', 'Nhiều rạn san hô đang đứng bên bờ vực hủy diệt vì đại dương nóng lên.', '/ɒn ðə brɪŋk əv kəˈlæps/', 'C1')
    ],
    16: [
      cItem('lifelong learning', 'collocation', 'học tập suốt đời', 'continuing to acquire skills throughout life', 'Rapid tech shifts make lifelong learning essential for every worker.', 'Công nghệ thay đổi nhanh khiến việc học tập suốt đời trở nên thiết yếu.', '/ˈlaɪflɒŋ ˈlɜːrnɪŋ/', 'B2'),
      cItem('broaden one’s horizons', 'idiom', 'mở mang tầm mắt, mở rộng hiểu biết', 'expand one’s knowledge and life experience', 'Backpacking across Southeast Asia really broadened my horizons.', 'Chuyến du lịch bụi khắp Đông Nam Á thực sự giúp tôi mở mang tầm mắt.', '/ˈbrɔːdn wʌnz həˈraɪznz/', 'B2'),
      cItem('travel light', 'collocation', 'du lịch gọn nhẹ (ít hành lý)', 'pack only minimal belongings when traveling', 'Seasoned travelers prefer to travel light with just one carry-on bag.', 'Người hay đi du lịch thích mang hành lý gọn nhẹ chỉ một túi xách tay.', '/ˈtrævl laɪt/', 'B1+'),
      cItem('hit the road', 'idiom', 'lên đường, bắt đầu chuyến đi', 'set off on a journey', 'We packed our tents and hit the road before sunrise.', 'Chúng tôi thu dọn lều trại và lên đường trước khi mặt trời mọc.', '/hɪt ðə rəʊd/', 'B2'),
      cItem('soak up the local culture', 'collocation', 'hòa mình vào văn hóa địa phương', 'immerse oneself in local traditions and atmosphere', 'Staying with host families lets visitors soak up the local culture.', 'Ở nhà dân giúp du khách thấm nhuần văn hóa bản địa.', '/səʊk ʌp ðə ˈləʊkl ˈkʌltʃər/', 'B2'),
      cItem('never too old to learn', 'idiom', 'không bao giờ là quá muộn để học', 'learning is possible at every age', 'At 65, she enrolled in coding classes—proving you’re never too old to learn.', 'Ở tuổi 65, bà đăng ký học lập trình — chứng minh học chẳng bao giờ muộn.', '/ˈnevər tuː əʊld tə lɜːrn/', 'B1+')
    ],
    17: [
      cItem('growth mindset', 'collocation', 'tư duy phát triển', 'the belief that abilities improve through effort and feedback', 'Students with a growth mindset treat mistakes as learning fuel.', 'Học sinh có tư duy phát triển coi sai lầm là động lực tiến bộ.', '/ɡrəʊθ ˈmaɪndset/', 'B2'),
      cItem('cutting-edge technology', 'collocation', 'công nghệ tiên tiến bậc nhất', 'the most modern and advanced technology', 'Modern hospitals rely on cutting-edge technology for early diagnosis.', 'Bệnh viện hiện đại dựa vào công nghệ tối tân để chẩn đoán sớm.', '/ˈkʌtɪŋ edʒ tekˈnɒlədʒi/', 'B2'),
      cItem('ahead of the curve', 'idiom', 'đi trước xu thế, dẫn đầu thời đại', 'more advanced than competitors or trends', 'Continuous upskilling keeps engineers ahead of the curve.', 'Liên tục nâng cấp kỹ năng giúp kỹ sư luôn đi trước xu thế.', '/əˈhed əv ðə kɜːrv/', 'C1'),
      cItem('push the boundaries', 'idiom', 'phá vỡ giới hạn, bứt phá sáng tạo', 'extend the limits of what is thought possible', 'Clean-tech startups keep pushing the boundaries of battery density.', 'Startup công nghệ sạch không ngừng phá vỡ giới hạn mật độ pin.', '/pʊʃ ðə ˈbaʊndəriz/', 'C1'),
      cItem('silver lining', 'idiom', 'tia hy vọng trong hoàn cảnh khó khăn', 'a positive aspect inside a negative event', 'Every failed prototype brings a silver lining of clearer data.', 'Mỗi bản thử nghiệm thất bại đều đem lại tia sáng dữ liệu quý giá.', '/ˈsɪlvər ˈlaɪnɪŋ/', 'B2'),
      cItem('reinvent the wheel', 'idiom', 'làm lại từ đầu điều đã có sẵn một cách vô ích', 'waste time redoing something already solved well', 'Use proven open-source libraries instead of reinventing the wheel.', 'Hãy dùng thư viện chuẩn có sẵn thay vì tự viết lại từ đầu.', '/ˌriːɪnˈvent ðə wiːl/', 'B2')
    ],
    18: [
      cItem('higher education', 'collocation', 'giáo dục đại học và sau đại học', 'education beyond secondary school at colleges or universities', 'Scholarships open higher education to students from rural provinces.', 'Học bổng mở cánh cửa đại học cho sinh viên vùng nông thôn.', '/ˈhaɪər ˌedʒuˈkeɪʃn/', 'B1+'),
      cItem('hands-on experience', 'collocation', 'kinh nghiệm thực hành thực tế', 'practical knowledge gained directly by doing', 'Internships give undergraduates crucial hands-on experience.', 'Thực tập mang lại cho sinh viên kinh nghiệm thực chiến quý báu.', '/hændz ɒn ɪkˈspɪriəns/', 'B2'),
      cItem('pass with flying colors', 'idiom', 'vượt qua kỳ thi với điểm số xuất sắc', 'succeed in an exam with a very high score', 'With months of mock tests, she passed her finals with flying colors.', 'Nhờ nhiều tháng luyện đề, cô ấy vượt qua kỳ thi với điểm xuất sắc.', '/pɑːs wɪð ˈflaɪɪŋ ˈkʌlərz/', 'B2'),
      cItem('burn out', 'collocation', 'kiệt sức vì làm việc/học tập quá tải', 'become physically and mentally exhausted from overwork', 'Taking breaks helps medical students avoid burning out before exams.', 'Nghỉ ngơi hợp lý giúp sinh viên y khoa tránh kiệt sức trước kỳ thi.', '/bɜːrn aʊt/', 'B2'),
      cItem('hit the books', 'idiom', 'bắt đầu học hành nghiêm túc', 'start studying hard', 'Midterms start next week, so it’s time to hit the books.', 'Tuần tới thi giữa kỳ rồi, đã đến lúc dùi mài kinh sử.', '/hɪt ðə bʊks/', 'B1+'),
      cItem('career prospects', 'collocation', 'triển vọng nghề nghiệp', 'chances of future success in a profession', 'Bilingual fluency dramatically boosts global career prospects.', 'Thông thạo song ngữ nâng cao rõ rệt triển vọng nghề nghiệp toàn cầu.', '/kəˈrɪr ˈprɒspekts/', 'B2')
    ],
    19: [
      cItem('work-life balance', 'collocation', 'cân bằng giữa công việc và cuộc sống', 'a healthy division between job time and personal rest', 'Flexible schedules help parents maintain a healthy work-life balance.', 'Lịch làm việc linh hoạt giúp phụ huynh cân bằng công việc và gia đình.', '/wɜːrk laɪf ˈbæləns/', 'B2'),
      cItem('team player', 'collocation', 'người biết phối hợp làm việc nhóm tốt', 'someone who collaborates well with colleagues', 'Every tech company looks for a proactive team player.', 'Mọi công ty công nghệ đều tìm kiếm nhân sự biết phối hợp đồng đội.', '/tiːm ˈpleɪər/', 'B1+'),
      cItem('go the extra mile', 'idiom', 'nỗ lực vượt mong đợi', 'make more effort than is expected', 'Support staff who go the extra mile build lasting customer loyalty.', 'Nhân viên hỗ trợ tận tâm vượt kỳ vọng tạo nên lòng trung thành bền vững.', '/ɡəʊ ði ˈekstrə maɪl/', 'B2'),
      cItem('call it a day', 'idiom', 'kết thúc ngày làm việc / tạm nghỉ tại đây', 'stop working for the rest of the day', 'We’ve solved the main bugs — let’s call it a day.', 'Chúng ta đã sửa xong các lỗi chính — nghỉ tay thôi nào.', '/kɔːl ɪt ə deɪ/', 'B2'),
      cItem('meet a deadline', 'collocation', 'hoàn thành đúng hạn', 'finish work by the required date', 'Good time blocking ensures writers meet every deadline calmly.', 'Phân bổ thời gian tốt giúp người viết hoàn thành đúng hạn nhẹ nhàng.', '/miːt ə ˈdedlaɪn/', 'B1+'),
      cItem('take initiative', 'collocation', 'chủ động đề xuất và thực hiện', 'act independently without waiting to be told', 'Managers appreciate interns who take initiative on small fixes.', 'Quản lý đánh giá cao thực tập sinh chủ động xử lý các lỗi nhỏ.', '/teɪk ɪˈnɪʃətɪv/', 'B2')
    ],
    20: [
      cItem('culture shock', 'collocation', 'sốc văn hóa', 'disorientation when experiencing an unfamiliar culture', 'Orientation programs ease culture shock for exchange students.', 'Chương trình định hướng giúp sinh viên trao đổi giảm sốc văn hóa.', '/ˈkʌltʃər ʃɒk/', 'B2'),
      cItem('cultural exchange', 'collocation', 'giao lưu văn hóa', 'sharing ideas and traditions between nations', 'International food fairs foster joyful cultural exchange.', 'Hội chợ ẩm thực quốc tế thúc đẩy giao lưu văn hóa vui tươi.', '/ˈkʌltʃərəl ɪksˈtʃeɪndʒ/', 'B2'),
      cItem('when in Rome, do as the Romans do', 'idiom', 'nhập gia tùy tục', 'follow local customs when visiting another place', 'Trying local table manners is smart — when in Rome, do as the Romans do.', 'Học phép lịch sự bản địa rất khéo — đúng là nhập gia tùy tục.', '/wen ɪn rəʊm/', 'B2'),
      cItem('break the ice', 'idiom', 'phá vỡ sự ngại ngùng ban đầu', 'make people feel relaxed in an unfamiliar social setting', 'A short team game broke the ice among guests from five countries.', 'Trò chơi ngắn đã xóa tan sự ngại ngùng giữa khách từ năm quốc gia.', '/breɪk ði aɪs/', 'B2'),
      cItem('time-honored tradition', 'collocation', 'truyền thống lâu đời đáng quý', 'a custom respected for generations', 'Making chung cake together is a time-honored Tet tradition.', 'Cùng nhau gói bánh chưng là truyền thống lâu đời dịp Tết.', '/taɪm ˈɒnərd trəˈdɪʃn/', 'C1'),
      cItem('melting pot', 'idiom', 'nơi giao thoa đa văn hóa', 'a society where diverse cultures blend together', 'Singapore is famous as a vibrant melting pot of Asian cuisines.', 'Singapore nổi tiếng là nơi giao thoa rực rỡ của nhiều nền ẩm thực Á Đông.', '/ˈmeltɪŋ pɒt/', 'B2')
    ],
    21: [
      cItem('body language', 'collocation', 'ngôn ngữ cơ thể', 'nonverbal signals through posture, gestures, and expression', 'Open posture and steady eye contact show confident body language.', 'Tư thế cởi mở và ánh mắt vững vàng thể hiện ngôn ngữ cơ thể tự tin.', '/ˈbɒdi ˈlæŋɡwɪdʒ/', 'B1+'),
      cItem('speak volumes', 'idiom', 'nói lên rất nhiều điều không cần lời', 'convey a lot of meaning without words', 'A quiet nod after a tough talk can speak volumes.', 'Một cái gật đầu lặng lẽ sau buổi nói chuyện khó khăn nói lên rất nhiều điều.', '/spiːk ˈvɒljuːmz/', 'C1'),
      cItem('read between the lines', 'idiom', 'hiểu ẩn ý đằng sau câu chữ', 'understand hidden feelings or meanings not explicitly stated', 'Reading between the lines of her email revealed she felt overwhelmed.', 'Đọc hiểu ẩn ý trong email cho thấy cô ấy đang bị quá tải.', '/riːd bɪˈtwiːn ðə laɪnz/', 'B2'),
      cItem('in the public eye', 'idiom', 'dưới sự chú ý của công chúng', 'frequently seen and discussed in the media', 'Celebrities in the public eye face constant media scrutiny.', 'Người nổi tiếng dưới ánh đèn công chúng luôn chịu sự soi xét của báo giới.', '/ɪn ðə ˈpʌblɪk aɪ/', 'B2'),
      cItem('mixed feelings', 'collocation', 'cảm xúc lẫn lộn', 'conflicting emotions about something', 'Graduating brings mixed feelings of pride and nostalgia.', 'Ngày tốt nghiệp mang lại cảm xúc lẫn lộn giữa tự hào và lưu luyến.', '/mɪkst ˈfiːlɪŋz/', 'B1+'),
      cItem('face-to-face interaction', 'collocation', 'tương tác trực tiếp mặt đối mặt', 'in-person conversation', 'Nothing fully replaces warm face-to-face interaction.', 'Không gì thay thế hoàn toàn được sự giao tiếp ấm áp trực tiếp.', '/feɪs tə feɪs ˌɪntərˈækʃn/', 'B2')
    ],
    22: [
      cItem('sense of community', 'collocation', 'tinh thần gắn kết cộng đồng', 'a feeling of belonging and mutual support in a group', 'Neighborhood clean-up days build a strong sense of community.', 'Ngày tổng vệ sinh khu phố xây dựng tinh thần cộng đồng gắn kết.', '/sens əv kəˈmjuːnəti/', 'B2'),
      cItem('good sportsmanship', 'collocation', 'tinh thần thể thao cao thượng', 'fair and respectful behavior during sports', 'Shaking hands after a tight match shows true good sportsmanship.', 'Bắt tay sau trận đấu căng thẳng thể hiện tinh thần thể thao đẹp.', '/ɡʊd ˈspɔːrtsmənʃɪp/', 'B2'),
      cItem('level playing field', 'idiom', 'sân chơi bình đẳng cho tất cả', 'a fair situation where everyone has the same chance', 'Transparent funding creates a level playing field for young clubs.', 'Tài trợ minh bạch tạo ra sân chơi công bằng cho các câu lạc bộ trẻ.', '/ˈlevl ˈpleɪɪŋ fiːld/', 'C1'),
      cItem('break the news', 'collocation', 'báo tin (thường là tin quan trọng/nhạy cảm)', 'inform someone about significant news', 'The coach calmly broke the news of the venue change.', 'Huấn luyện viên bình tĩnh thông báo tin đổi địa điểm thi đấu.', '/breɪk ðə njuːz/', 'B2'),
      cItem('throw in the towel', 'idiom', 'bỏ cuộc, đầu hàng', 'admit defeat and stop trying', 'Down two goals at halftime, the underdog refused to throw in the towel.', 'Bị dẫn hai bàn ở hiệp một nhưng đội cửa dưới vẫn không bỏ cuộc.', '/θrəʊ ɪn ðə ˈtaʊəl/', 'B2'),
      cItem('rally around', 'collocation', 'đoàn kết cùng ủng hộ ai vượt khó', 'unite to support someone in trouble', 'Neighbors rallied around the family after the flood.', 'Hàng xóm đã đồng lòng hỗ trợ gia đình ấy sau trận lũ.', '/ˈræli əˈraʊnd/', 'B2')
    ],
    23: [
      cItem('rapid urbanization', 'collocation', 'đô thị hóa nhanh chóng', 'fast growth in city populations and infrastructure', 'Rapid urbanization puts pressure on drainage and public parks.', 'Đô thị hóa nhanh gây áp lực lên hệ thống thoát nước và công viên.', '/ˈræpɪd ˌɜːrbənaɪˈzeɪʃn/', 'C1'),
      cItem('poverty alleviation', 'collocation', 'xóa đói giảm nghèo', 'policies and efforts to reduce poverty', 'Vocational training plays a decisive role in poverty alleviation.', 'Đào tạo nghề đóng vai trò quyết định trong công cuộc giảm nghèo.', '/ˈpɒvərti əˌliːviˈeɪʃn/', 'C1'),
      cItem('band-aid solution', 'idiom', 'giải pháp tạm thời, chắp vá', 'a quick fix that fails to solve the root cause', 'Fining litterers alone is just a band-aid solution without waste bins.', 'Chỉ phạt người xả rác là giải pháp tạm bợ nếu thiếu thùng rác công cộng.', '/ˈbænd eɪd səˈluːʃn/', 'B2+'),
      cItem('food security', 'collocation', 'an ninh lương thực', 'reliable access to safe, nutritious food', 'Drought-resistant rice strains strengthen national food security.', 'Các giống lúa chịu hạn giúp củng cố an ninh lương thực quốc gia.', '/fuːd sɪˈkjʊərəti/', 'C1'),
      cItem('wake-up call', 'idiom', 'hồi chuông cảnh tỉnh', 'an alarming event that forces people to take action', 'The record drought served as a wake-up call for water conservation.', 'Đợt hạn hán kỷ lục là hồi chuông cảnh tỉnh về tiết kiệm nước.', '/weɪk ʌp kɔːl/', 'B2'),
      cItem('address the root cause', 'collocation', 'giải quyết tận gốc rễ vấn đề', 'tackle the fundamental source of a problem', 'Urban policy must address the root cause of informal housing.', 'Chính sách đô thị phải giải quyết tận gốc vấn đề nhà ở tự phát.', '/əˈdres ðə ruːt kɔːz/', 'C1')
    ],
    24: [
      cItem('population explosion', 'collocation', 'bùng nổ dân số', 'a sudden rapid rise in human population', 'A population explosion requires matching investments in schools and clinics.', 'Bùng nổ dân số đòi hỏi đầu tư tương xứng vào trường học và trạm y tế.', '/ˌpɒpjuˈleɪʃn ɪkˈspləʊʒn/', 'B2'),
      cItem('standard of living', 'collocation', 'mức sống vật chất', 'the degree of wealth and material comfort available', 'Reliable electricity rapidly raised the village’s standard of living.', 'Điện lưới ổn định giúp nâng cao nhanh chóng mức sống của người dân.', '/ˈstændərd əv ˈlɪvɪŋ/', 'B2'),
      cItem('packed like sardines', 'idiom', 'đông đúc chật như nêm', 'extremely crowded with very little room', 'Commuters were packed like sardines on the morning rush-hour bus.', 'Hành khách chen chúc chật như nêm trên chuyến xe buýt giờ cao điểm.', '/pækt laɪk sɑːrˈdiːnz/', 'B2'),
      cItem('green lungs of the city', 'idiom', 'lá phổi xanh của thành phố', 'large urban parks that filter air and cool neighborhoods', 'Botanical gardens act as the green lungs of the city.', 'Thảo cầm viên đóng vai trò như lá phổi xanh của thành phố.', '/ɡriːn lʌŋz əv ðə ˈsɪti/', 'B2'),
      cItem('living conditions', 'collocation', 'điều kiện sinh sống', 'the quality of housing, water, and surroundings', 'Slum upgrading projects focus on clean water and safer living conditions.', 'Dự án cải tạo khu ổ chuột tập trung vào nước sạch và điều kiện sống an toàn.', '/ˈlɪvɪŋ kənˈdɪʃnz/', 'B2'),
      cItem('strain on resources', 'collocation', 'áp lực nặng nề lên nguồn tài nguyên', 'heavy demand stretching water, energy, or land limits', 'Unplanned sprawl places an immense strain on groundwater resources.', 'Đô thị mở rộng thiếu quy hoạch gây áp lực lớn lên nguồn nước ngầm.', '/streɪn ɒn rɪˈsɔːrsɪz/', 'C1')
    ],
    25: [
      cItem('renewable energy', 'collocation', 'năng lượng tái tạo', 'energy from natural replenishable sources like sun and wind', 'Solar farms accelerate the shift toward renewable energy.', 'Các trang trại điện mặt trời đẩy nhanh bước chuyển sang năng lượng tái tạo.', '/rɪˈnjuːəbl ˈenərdʒi/', 'B2'),
      cItem('go green', 'idiom', 'sống xanh, thân thiện với môi trường', 'adopt environmentally friendly practices', 'More cafes are going green by replacing plastic straws with bamboo.', 'Nhiều quán cà phê sống xanh bằng cách thay ống hút nhựa bằng ống hút tre.', '/ɡəʊ ɡriːn/', 'B1+'),
      cItem('zero waste', 'collocation', 'lối sống không rác thải', 'minimizing trash sent to landfills through reuse and composting', 'Refill stations help shoppers embrace a zero-waste routine.', 'Trạm chiết rót giúp người mua hình thành thói quen hạn chế rác thải.', '/ˈzɪərəʊ weɪst/', 'B2'),
      cItem('do one’s bit', 'idiom', 'đóng góp một phần công sức của mình', 'contribute one’s share to a shared cause', 'Everyone can do their bit by sorting recyclables at home.', 'Ai cũng có thể góp phần bằng cách phân loại rác tái chế tại nhà.', '/duː wʌnz bɪt/', 'B2'),
      cItem('clean up one’s act', 'idiom', 'cải thiện hành vi cho có trách nhiệm hơn', 'start behaving more responsibly', 'Factories were warned to clean up their act on wastewater treatment.', 'Các nhà máy bị cảnh báo phải chấn chỉnh khâu xử lý nước thải.', '/kliːn ʌp wʌnz ækt/', 'B2+'),
      cItem('circular economy', 'collocation', 'kinh tế tuần hoàn', 'an economic system eliminating waste through continuous reuse', 'Designing modular phones supports a true circular economy.', 'Thiết kế điện thoại dạng mô-đun hỗ trợ nền kinh tế tuần hoàn thực thụ.', '/ˈsɜːrkjələr ɪˈkɒnəmi/', 'C1')
    ],
    26: [
      cItem('equal opportunity', 'collocation', 'cơ hội bình đẳng cho mọi người', 'fair treatment regardless of background or gender', 'Blind CV screening promotes equal opportunity in hiring.', 'Sàng lọc hồ sơ ẩn danh thúc đẩy cơ hội bình đẳng trong tuyển dụng.', '/ˈiːkwəl ˌɒpərˈtjuːnəti/', 'B2'),
      cItem('glass ceiling', 'idiom', 'rào cản vô hình cản trở thăng tiến', 'an unseen barrier keeping minorities or women from top roles', 'Mentorship networks help women break through the corporate glass ceiling.', 'Mạng lưới cố vấn giúp phụ nữ phá vỡ trần kính vô hình trong doanh nghiệp.', '/ɡlɑːs ˈsiːlɪŋ/', 'C1'),
      cItem('smart infrastructure', 'collocation', 'hạ tầng đô thị thông minh', 'sensor-connected utilities managing traffic, water, and lighting', 'Smart infrastructure cuts streetlamp energy bills in half.', 'Hạ tầng thông minh giúp giảm một nửa hóa đơn điện chiếu sáng đường phố.', '/smɑːrt ˈɪnfrəstrʌktʃər/', 'C1'),
      cItem('see the big picture', 'idiom', 'nhìn bức tranh tổng thể', 'understand the overall long-term situation', 'City planners need to see the big picture before widening one lane.', 'Nhà quy hoạch đô thị cần nhìn tổng thể trước khi mở rộng một làn đường.', '/siː ðə bɪɡ ˈpɪktʃər/', 'B2'),
      cItem('stand up for one’s rights', 'collocation', 'đứng lên bảo vệ quyền lợi chính đáng', 'defend fair treatment openly', 'Workers must know how to stand up for their legal rights safely.', 'Người lao động cần biết bảo vệ quyền lợi hợp pháp của mình.', '/stænd ʌp fɔːr raɪts/', 'B2'),
      cItem('close the gender gap', 'collocation', 'thu hẹp khoảng cách giới', 'reduce inequality between men and women', 'STEM scholarships aim to close the gender gap in engineering.', 'Học bổng STEM hướng tới thu hẹp khoảng cách giới trong ngành kỹ thuật.', '/kləʊz ðə ˈdʒendər ɡæp/', 'B2')
    ],
    27: [
      cItem('public transit', 'collocation', 'giao thông công cộng', 'shared buses, trains, and subways', 'Clean, punctual public transit encourages commuters to leave cars at home.', 'Giao thông công cộng sạch và đúng giờ khuyến khích người dân bỏ xe cá nhân.', '/ˈpʌblɪk ˈtrænzɪt/', 'B2'),
      cItem('sustainable tourism', 'collocation', 'du lịch bền vững', 'travel that respects ecosystems and benefits local residents', 'Homestay regulations protect communities through sustainable tourism.', 'Quy định homestay bảo vệ cộng đồng theo hướng du lịch bền vững.', '/səˈsteɪnəbl ˈtʊərɪzəm/', 'B2+'),
      cItem('beat the rush hour', 'idiom', 'tránh giờ cao điểm kẹt xe', 'travel early or late to avoid peak traffic', 'She leaves at 6:45 AM to beat the morning rush hour.', 'Cô ấy xuất phát lúc 6h45 sáng để né giờ cao điểm.', '/biːt ðə rʌʃ ˈaʊər/', 'B2'),
      cItem('smooth sailing', 'idiom', 'thuận buồm xuôi gió, suôn sẻ', 'easy progress without unexpected obstacles', 'Once customs clearance finished, the rest of our trip was smooth sailing.', 'Sau khi thông quan xong, phần còn lại của chuyến đi suôn sẻ vô cùng.', '/smuːð ˈseɪlɪŋ/', 'B2'),
      cItem('carbon-neutral flight', 'collocation', 'chuyến bay trung hòa carbon', 'air travel offsetting emissions via verified projects', 'Some airlines let passengers pay extra for carbon-neutral flights.', 'Một số hãng bay cho phép hành khách bù đắp phát thải chuyến bay.', '/ˈkɑːrbən ˈnjuːtrəl flaɪt/', 'C1'),
      cItem('traffic gridlock', 'collocation', 'tắc đường cứng ngắc không nhúc nhích', 'complete stoppage of city traffic', 'Flooded intersections caused evening traffic gridlock across the district.', 'Các ngã tư ngập nước khiến giao thông toàn quận tắc nghẽn hoàn toàn.', '/ˈtræfɪk ˈɡrɪdlɒk/', 'C1')
    ],
    28: [
      cItem('financial literacy', 'collocation', 'hiểu biết quản lý tài chính cá nhân', 'knowledge of budgeting, saving, and investing wisely', 'Schools should teach basic financial literacy alongside math.', 'Trường học nên dạy kiến thức tài chính cá nhân song song với môn toán.', '/faɪˈnænʃl ˈlɪtərəsi/', 'C1'),
      cItem('save for a rainy day', 'idiom', 'tích cóp phòng khi túng thiếu / biến cố', 'save money for unexpected future needs', 'Putting aside 10% of every paycheck helps save for a rainy day.', 'Để dành 10% mỗi kỳ lương giúp bạn dự phòng những ngày khó khăn.', '/seɪv fɔːr ə ˈreɪni deɪ/', 'B2'),
      cItem('break the bank', 'idiom', 'tốn sạch tiền, vượt quá khả năng chi trả', 'cost far too much money', 'Exploring local eco-trails offers adventure that won’t break the bank.', 'Khám phá đường mòn sinh thái mang lại trải nghiệm thú vị mà không tốn kém.', '/breɪk ðə bæŋk/', 'B2'),
      cItem('live within one’s means', 'idiom', 'chi tiêu vừa với thu nhập của mình', 'spend no more money than one earns', 'Tracking expenses in an app makes it easier to live within your means.', 'Ghi chép chi tiêu trên ứng dụng giúp sống vừa với khả năng tài chính.', '/lɪv wɪˈðɪn wʌnz miːnz/', 'B2'),
      cItem('hidden fees', 'collocation', 'các khoản phí ẩn phát sinh', 'extra charges not clearly shown upfront', 'Always read the fine print to avoid hidden fees on credit cards.', 'Luôn đọc kỹ điều khoản nhỏ để tránh phí ẩn trên thẻ tín dụng.', '/ˈhɪdn fiːz/', 'B2'),
      cItem('return on investment', 'collocation', 'tỷ suất lợi nhuận đầu tư (ROI)', 'profit gained relative to money invested', 'Upgrading insulation gives homeowners a fast return on investment.', 'Nâng cấp cách nhiệt đem lại hiệu quả hoàn vốn nhanh cho chủ nhà.', '/rɪˈtɜːrn ɒn ɪnˈvestmənt/', 'C1')
    ],
    29: [
      cItem('intangible heritage', 'collocation', 'di sản văn hóa phi vật thể', 'living traditions such as folk music, crafts, and festivals', 'Quan Ho folk singing is recognized by UNESCO as intangible heritage.', 'Dân ca Quan họ được UNESCO công nhận là di sản phi vật thể.', '/ɪnˈtændʒəbl ˈherɪtɪdʒ/', 'C1'),
      cItem('pass the torch', 'idiom', 'trao ngọn đuốc truyền thống cho thế hệ kế cận', 'hand over leadership or craft traditions to younger people', 'Master artisans are eager to pass the torch to young apprentices.', 'Các nghệ nhân bậc thầy mong muốn truyền nghề cho thế hệ trẻ.', '/pɑːs ðə tɔːrtʃ/', 'B2+'),
      cItem('steeped in history', 'collocation', 'đậm đà bề dày lịch sử', 'rich in historical heritage and old stories', 'Hoi An is an ancient port town steeped in history.', 'Hội An là thương cảng cổ mang đậm bề dày lịch sử.', '/stiːpt ɪn ˈhɪstəri/', 'C1'),
      cItem('keep traditions alive', 'collocation', 'giữ gìn truyền thống sống mãi', 'continue practicing heritage customs actively', 'Community workshops help keep traditional bamboo weaving alive.', 'Các buổi trải nghiệm cộng đồng giúp nghề đan tre truyền thống tồn tại.', '/kiːp trəˈdɪʃnz əˈlaɪv/', 'B2'),
      cItem('once in a blue moon', 'idiom', 'hiếm có khó tìm (rất hiếm khi xảy ra)', 'very rarely', 'That sacred temple festival takes place once in a blue moon.', 'Lễ hội đền thiêng ấy hiếm lắm mới được tổ chức một lần.', '/wʌns ɪn ə bluː muːn/', 'B2'),
      cItem('festive atmosphere', 'collocation', 'bầu không khí lễ hội rộn ràng', 'a joyful mood during public celebrations', 'Lantern streets create an unforgettable festive atmosphere.', 'Những con phố đèn lồng tạo nên không khí lễ hội khó quên.', '/ˈfestɪv ˈætməsfɪr/', 'B1+')
    ],
    30: [
      cItem('reach a consensus', 'collocation', 'đạt được sự đồng thuận chung', 'arrive at a general agreement among a group', 'After two hours of debate, the committee reached a consensus.', 'Sau hai giờ tranh luận, ủy ban đã đạt được sự đồng thuận.', '/riːtʃ ə kənˈsensəs/', 'C1'),
      cItem('meet halfway', 'idiom', 'nhượng bộ đôi bên để đi đến thỏa hiệp', 'compromise so both sides give a little', 'To finalize the community park plan, both sides agreed to meet halfway.', 'Để chốt phương án công viên cộng đồng, hai bên đồng ý nhượng bộ lẫn nhau.', '/miːt ˈhɑːfweɪ/', 'B2'),
      cItem('grassroots initiative', 'collocation', 'sáng kiến từ cơ sở cộng đồng', 'a project launched by ordinary local citizens', 'The weekend book swap began as a small grassroots initiative.', 'Phiên trao đổi sách cuối tuần khởi nguồn từ sáng kiến tự phát của người dân.', '/ˈɡrɑːsruːts ɪˈnɪʃətɪv/', 'C1'),
      cItem('join forces', 'collocation', 'bắt tay hợp tác cùng nhau', 'combine efforts to achieve a common goal', 'Schools and local clinics joined forces for free vision screenings.', 'Nhà trường và phòng khám địa phương hợp tác khám mắt miễn phí.', '/dʒɔɪn ˈfɔːrsɪz/', 'B2'),
      cItem('see something through', 'idiom', 'theo đuổi đến cùng tới khi hoàn thành', 'continue working on a project until it is finished', 'Volunteers pledged to see the library renovation through by autumn.', 'Tình nguyện viên cam kết hoàn tất cải tạo thư viện trước mùa thu.', '/siː θruː/', 'B2'),
      cItem('iron out differences', 'idiom', 'gỡ bỏ bất đồng nhỏ để thống nhất', 'resolve minor disagreements smoothly', 'A brief meeting helped iron out differences over the project timeline.', 'Cuộc họp ngắn đã giải tỏa các bất đồng nhỏ về tiến độ dự án.', '/ˈaɪərn aʊt ˈdɪfrənsɪz/', 'C1')
    ],
    31: [
      cItem('game changer', 'idiom', 'yếu tố thay đổi hoàn toàn cuộc chơi', 'an invention or event that transforms how things are done', 'Solid-state batteries could be a game changer for electric vehicles.', 'Pin thể rắn có thể là bước ngoặt thay đổi cuộc chơi cho xe điện.', '/ˈɡeɪm tʃeɪndʒər/', 'B2'),
      cItem('user-friendly interface', 'collocation', 'giao diện thân thiện với người dùng', 'screen controls that are easy for anyone to learn', 'Older users love smartwatches with a simple, user-friendly interface.', 'Người lớn tuổi thích đồng hồ thông minh có giao diện dễ dùng.', '/ˈjuːzər ˈfrendli ˈɪntərfeɪs/', 'B2'),
      cItem('bells and whistles', 'idiom', 'những tính năng phụ bóng bẩy kèm theo', 'extra fancy features added beyond basic needs', 'I just want a reliable laptop without unnecessary bells and whistles.', 'Tôi chỉ cần laptop bền bỉ, không cần mấy tính năng màu mè.', '/belz ənd ˈwɪslz/', 'C1'),
      cItem('trial and error', 'idiom', 'thử nghiệm và rút kinh nghiệm từ sai sót', 'solving problems by testing different approaches and learning from mistakes', 'Inventors improve prototypes through patient trial and error.', 'Nhà phát minh hoàn thiện sản phẩm qua quá trình thử sai kiên nhẫn.', '/ˈtraɪəl ənd ˈerər/', 'B2'),
      cItem('state of the art', 'collocation', 'hiện đại bậc nhất', 'the highest level of technological development available', 'The lab is equipped with state-of-the-art 3D printers.', 'Phòng thí nghiệm được trang bị máy in 3D hiện đại nhất.', '/steɪt əv ði ɑːrt/', 'B2'),
      cItem('wear and tear', 'idiom', 'hao mòn tự nhiên trong quá trình sử dụng', 'normal damage resulting from everyday use', 'Aluminum frames resist everyday wear and tear better than cheap plastic.', 'Khung nhôm chịu hao mòn hàng ngày tốt hơn nhựa rẻ tiền.', '/wer ənd ter/', 'B2')
    ],
    32: [
      cItem('artificial intelligence', 'collocation', 'trí tuệ nhân tạo (AI)', 'computer systems able to perform tasks needing human judgment', 'Artificial intelligence now assists doctors in spotting tiny tumors early.', 'Trí tuệ nhân tạo hiện hỗ trợ bác sĩ phát hiện khối u nhỏ từ sớm.', '/ˌɑːrtɪˈfɪʃl ɪnˈtelɪdʒəns/', 'B1+'),
      cItem('double-edged sword', 'idiom', 'con dao hai lưỡi (vừa lợi vừa hại)', 'something offering both major benefits and serious risks', 'Generative AI is a double-edged sword for creative industries.', 'AI tạo sinh là con dao hai lưỡi đối với các ngành sáng tạo.', '/ˈdʌbl edʒd sɔːrd/', 'C1'),
      cItem('go viral', 'collocation', 'lan truyền chóng mặt trên mạng', 'become wildly popular online within hours', 'An indie short film can go viral overnight without a studio budget.', 'Phim ngắn độc lập có thể lan truyền chỉ sau một đêm mà không cần kinh phí lớn.', '/ɡəʊ ˈvaɪrəl/', 'B2'),
      cItem('steal the spotlight', 'idiom', 'chiếm trọn sự chú ý nổi bật nhất', 'attract everyone’s attention away from others', 'Practical puppetry stole the spotlight in the sci-fi blockbuster.', 'Kỹ xảo mô hình thật đã chiếm trọn sự chú ý trong bom tấn viễn tưởng.', '/stiːl ðə ˈspɒtlaɪt/', 'B2'),
      cItem('food for algorithms', 'collocation', 'dữ liệu nuôi thuật toán gợi ý', 'user clicks and watch history shaping recommendation feeds', 'Watch time is pure food for social media algorithms.', 'Thời lượng xem chính là nhiên liệu cho thuật toán mạng xã hội.', '/fuːd fɔːr ˈælɡərɪðəmz/', 'C1'),
      cItem('ethical guidelines', 'collocation', 'nguyên tắc đạo đức chuẩn mực', 'moral rules governing fair technology or reporting', 'AI startups must follow strict ethical guidelines on user privacy.', 'Công ty AI phải tuân thủ quy tắc đạo đức nghiêm ngặt về quyền riêng tư.', '/ˈeθɪkl ˈɡaɪdlaɪnz/', 'C1')
    ],
    33: [
      cItem('raw materials', 'collocation', 'nguyên liệu thô', 'basic unprocessed substances used to make goods', 'Ethical brands trace where their raw materials are sourced.', 'Thương hiệu có trách nhiệm luôn truy xuất nguồn gốc nguyên liệu thô.', '/rɔː məˈtɪriəlz/', 'B2'),
      cItem('jack of all trades', 'idiom', 'người đa tài biết nhiều nghề', 'someone who can do many different kinds of work', 'Early startup employees often have to be a jack of all trades.', 'Nhân viên công ty khởi nghiệp giai đoạn đầu thường phải đa năng.', '/dʒæk əv ɔːl treɪdz/', 'B2'),
      cItem('heart and soul', 'idiom', 'toàn bộ tâm huyết và tình cảm', 'complete passion and dedication', 'Craftsmen put their heart and soul into hand-shaped ceramics.', 'Người thợ thủ công đặt trọn tâm huyết vào từng món gốm nặn tay.', '/hɑːrt ənd səʊl/', 'B2'),
      cItem('craftsmanship', 'collocation', 'tay nghề thủ công điêu luyện', 'high skill shown in handmade quality', 'Traditional silk looms display remarkable craftsmanship.', 'Khung cửi lụa truyền thống phô diễn tay nghề thủ công tinh xảo.', '/ˈkrɑːftsmənʃɪp/', 'B2'),
      cItem('keep one’s chin up', 'idiom', 'giữ tinh thần lạc quan khi gặp chuyện buồn', 'stay brave and optimistic in hard times', 'Keep your chin up — rejection emails are part of every job search.', 'Hãy vững tinh thần — thư từ chối là chuyện bình thường khi tìm việc.', '/kiːp wʌnz tʃɪn ʌp/', 'B2'),
      cItem('built to last', 'collocation', 'làm bền bỉ trường tồn theo thời gian', 'constructed solidly for long-term durability', 'Solid oak furniture is built to last for generations.', 'Đồ gỗ sồi đặc được đóng để bền vững qua nhiều thế hệ.', '/bɪlt tə lɑːst/', 'B2')
    ],
    34: [
      cItem('landmark achievement', 'collocation', 'thành tựu mang tính bước ngoặt lịch sử', 'a major accomplishment marking a turning point', 'Landing on the moon was a landmark achievement for science.', 'Đặt chân lên Mặt Trăng là thành tựu cột mốc của khoa học.', '/ˈlændmɑːrk əˈtʃiːvmənt/', 'C1'),
      cItem('stand the test of time', 'idiom', 'vượt qua thử thách của thời gian (vẫn giá trị mãi)', 'remain respected or durable over decades or centuries', 'Truly classic novels stand the test of time across generations.', 'Tiểu thuyết kinh điển thực thụ luôn vượt qua thử thách của thời gian.', '/stænd ðə test əv taɪm/', 'C1'),
      cItem('pave the way for', 'idiom', 'mở đường cho bước tiến tiếp theo', 'make future progress or success possible', 'Early women scientists paved the way for today’s researchers.', 'Các nữ khoa học gia tiên phong đã mở đường cho thế hệ hôm nay.', '/peɪv ðə weɪ fɔːr/', 'B2'),
      cItem('long-term vision', 'collocation', 'tầm nhìn dài hạn chiến lược', 'clear planning far into the future', 'Building flood-resilient cities demands bold long-term vision.', 'Xây dựng đô thị chống ngập đòi hỏi tầm nhìn dài hạn táo bạo.', '/lɒŋ tɜːrm ˈvɪʒn/', 'B2'),
      cItem('from rags to riches', 'idiom', 'từ hai bàn tay trắng trở nên thành công/giàu có', 'rising from poverty to success', 'Many biopics celebrate inspiring from-rags-to-riches journeys.', 'Nhiều phim tiểu sử tôn vinh hành trình vươn lên từ gian khó.', '/frəm ræɡz tə ˈrɪtʃɪz/', 'B2'),
      cItem('make history', 'collocation', 'làm nên lịch sử', 'achieve something memorable never done before', 'The youth team made history by reaching the continental final.', 'Đội trẻ đã làm nên lịch sử khi tiến tới trận chung kết châu lục.', '/meɪk ˈhɪstəri/', 'B1+')
    ],
    35: [
      cItem('time management', 'collocation', 'kỹ năng quản lý thời gian', 'organizing how hours are spent effectively', 'Strong time management lowers exam anxiety dramatically.', 'Quản lý thời gian tốt giúp giảm căng thẳng thi cử rõ rệt.', '/taɪm ˈmænɪdʒmənt/', 'B1+'),
      cItem('race against the clock', 'idiom', 'chạy đua với thời gian', 'work very fast to finish before a deadline', 'Paramedics often race against the clock during emergencies.', 'Nhân viên cấp cứu thường phải chạy đua với thời gian.', '/reɪs əˈɡenst ðə klɒk/', 'B2'),
      cItem('procrastinate no more / nip in the bud', 'idiom', 'chặn ngay từ trong trứng nước', 'stop a bad habit or problem early before it grows', 'Teachers help students nip procrastination in the bud with small milestones.', 'Giáo viên giúp học sinh dập tắt thói trì hoãn từ sớm bằng mục tiêu nhỏ.', '/nɪp ɪn ðə bʌd/', 'C1'),
      cItem('take responsibility for', 'collocation', 'chịu trách nhiệm về hành động của mình', 'accept accountability for one’s choices', 'Mature leaders take responsibility for mistakes instead of blaming others.', 'Lãnh đạo trưởng thành dám chịu trách nhiệm thay vì đổ lỗi.', '/teɪk rɪˌspɒnsəˈbɪləti fɔːr/', 'B2'),
      cItem('better late than never', 'idiom', 'muộn còn hơn không', 'it is better to do something late than not at all', 'He started practicing English daily at 40 — better late than never!', 'Anh ấy bắt đầu luyện tiếng Anh mỗi ngày ở tuổi 40 — muộn còn hơn không!', '/ˈbetər leɪt ðæn ˈnevər/', 'B1+'),
      cItem('make every minute count', 'idiom', 'tận dụng từng phút giây thật ý nghĩa', 'use available time wisely and fully', 'During exam month, focused learners make every minute count.', 'Trong tháng thi, người học tập trung tận dụng từng phút thật hiệu quả.', '/meɪk ˈevri ˈmɪnɪt kaʊnt/', 'B2')
    ],
    36: [
      cItem('keep a personal notebook', 'collocation', 'giữ sổ tay từ vựng cá nhân', 'record useful expressions you encounter personally', 'Keeping a personal notebook makes custom idioms stick faster.', 'Ghi sổ tay cá nhân giúp nhớ thành ngữ riêng nhanh hơn.', '/kiːp ə ˈpɜːrsənl ˈnəʊtbʊk/', 'B1+'),
      cItem('learn by heart', 'idiom', 'học thuộc lòng', 'memorize completely from memory', 'Practice collocations in sentences instead of learning lists by heart.', 'Hãy luyện cụm từ trong câu thay vì học vẹt danh sách.', '/lɜːrn baɪ hɑːrt/', 'B1+')
    ],
    37: [
      cItem('take into account', 'collocation', 'xem xét, cân nhắc đến yếu tố nào', 'consider something carefully when making a decision', 'Examiners take coherence and lexical range into account.', 'Giám khảo chấm bài dựa trên độ mạch lạc và vốn từ vựng.', '/teɪk ˈɪntuː əˈkaʊnt/', 'B2'),
      cItem('strike a balance', 'collocation', 'tìm được điểm cân bằng hợp lý', 'reach a fair compromise between two opposing needs', 'Policies must strike a balance between economic growth and nature.', 'Chính sách cần cân bằng giữa tăng trưởng kinh tế và thiên nhiên.', '/straɪk ə ˈbæləns/', 'C1'),
      cItem('at the expense of', 'collocation', 'đánh đổi / trả giá bằng cái gì', 'causing harm to one thing in order to gain another', 'Fast profits should not come at the expense of worker safety.', 'Lợi nhuận nhanh không nên đánh đổi bằng an toàn lao động.', '/æt ði ɪkˈspens əv/', 'C1'),
      cItem('in the long run', 'idiom', 'về lâu dài', 'over a long period of time in the future', 'Daily 20-minute reading pays off hugely in the long run.', 'Đọc 20 phút mỗi ngày mang lại lợi ích khổng lồ về lâu dài.', '/ɪn ðə lɒŋ rʌn/', 'B2'),
      cItem('second to none', 'idiom', 'không thua kém ai, xuất sắc nhất', 'the very best, better than all others', 'Vietnamese hospitality is second to none.', 'Sự hiếu khách của người Việt thật khó đâu sánh bằng.', '/ˈsekənd tə nʌn/', 'C1'),
      cItem('it goes without saying', 'idiom', 'đó là điều hiển nhiên không cần bàn cãi', 'something is completely obvious', 'It goes without saying that consistent revision beats last-minute cramming.', 'Hiển nhiên rằng ôn đều mỗi ngày hiệu quả hơn hẳn học nhồi phút chót.', '/ɪt ɡəʊz wɪˈðaʊt ˈseɪɪŋ/', 'B2')
    ]
  };

  // High-frequency everyday & IELTS Speaking/Writing Common Idioms Pack
  const CURATED_COMMON_IDIOMS = [
    cItem('a piece of cake', 'idiom', 'dễ như ăn bánh, chuyện nhỏ', 'something very easy to do', 'After practicing 100 mock questions, the grammar section felt like a piece of cake.', 'Sau khi luyện 100 câu thử, phần ngữ pháp trở nên dễ như ăn bánh.', '/ə piːs əv keɪk/', 'B1+'),
    cItem('once in a blue moon', 'idiom', 'hiếm khi, năm thì mười họa', 'very rarely', 'I only eat fast food once in a blue moon because I prefer home cooking.', 'Tôi hiếm lắm mới ăn đồ ăn nhanh vì thích cơm nhà hơn.', '/wʌns ɪn ə bluː muːn/', 'B2'),
    cItem('hit the nail on the head', 'idiom', 'nói trúng phóc vấn đề', 'describe exactly what is causing a situation', 'Your feedback hit the nail on the head regarding my pacing issue.', 'Nhận xét của bạn nói trúng phóc vấn đề tốc độ nói của tôi.', '/hɪt ðə neɪl ɒn ðə hed/', 'B2'),
    cItem('bite the bullet', 'idiom', 'cắn răng đối mặt làm điều khó khăn', 'face a difficult task bravely after avoiding it', 'I finally bit the bullet and recorded myself speaking for two minutes.', 'Cuối cùng tôi cũng lấy hết can đảm tự ghi âm bài nói 2 phút.', '/baɪt ðə ˈbʊlɪt/', 'C1'),
    cItem('kill two birds with one stone', 'idiom', 'một công đôi việc', 'achieve two goals with a single action', 'Listening to podcasts while jogging kills two birds with one stone.', 'Nghe podcast khi chạy bộ giúp một công đôi việc.', '/kɪl tuː bɜːrdz wɪð wʌn stəʊn/', 'B2'),
    cItem('cut corners', 'idiom', 'làm ẩu cho xong, cắt bớt quy trình', 'do something cheaply or carelessly to save time/money', 'Never cut corners on safety checks before releasing software.', 'Đừng bao giờ làm ẩu khâu kiểm tra an toàn trước khi phát hành phần mềm.', '/kʌt ˈkɔːrnərz/', 'B2'),
    cItem('on the same page', 'idiom', 'cùng chung cách hiểu, đồng thuận', 'sharing the same understanding before acting', 'Let’s hold a quick kickoff call so everyone is on the same page.', 'Hãy họp nhanh đầu giờ để cả nhóm cùng thống nhất cách hiểu.', '/ɒn ðə seɪm peɪdʒ/', 'B2'),
    cItem('back to square one', 'idiom', 'quay lại vạch xuất phát ban đầu', 'forced to start all over again after failure', 'When the file crashed without saving, we were back to square one.', 'Khi file bị lỗi chưa kịp lưu, chúng tôi phải làm lại từ đầu.', '/bæk tə skwer wʌn/', 'B2'),
    cItem('beat around the bush', 'idiom', 'nói vòng vo tam quốc', 'avoid getting straight to the main point', 'Stop beating around the bush and tell us what happened.', 'Đừng vòng vo nữa, hãy nói thẳng xem chuyện gì đã xảy ra.', '/biːt əˈraʊnd ðə bʊʃ/', 'B2'),
    cItem('let the cat out of the bag', 'idiom', 'lỡ tiết lộ bí mật', 'reveal a secret accidentally', 'He let the cat out of the bag about her surprise birthday party.', 'Anh ấy lỡ miệng tiết lộ mất bữa tiệc sinh nhật bất ngờ của cô ấy.', '/let ðə kæt aʊt əv ðə bæɡ/', 'B2'),
    cItem('get out of hand', 'idiom', 'vượt ngoài tầm kiểm soát', 'become chaotic or difficult to manage', 'Without clear rules, comment sections can quickly get out of hand.', 'Nếu thiếu quy tắc rõ ràng, mục bình luận rất dễ mất kiểm soát.', '/ɡet aʊt əv hænd/', 'B2'),
    cItem('play it by ear', 'idiom', 'tùy cơ ứng biến theo tình huống', 'decide how to deal with a situation as it develops', 'We haven’t booked tours yet; we’ll play it by ear when we land.', 'Chúng tôi chưa đặt tour trước; tới nơi rồi tùy cơ ứng biến.', '/pleɪ ɪt baɪ ɪr/', 'B2'),
    cItem('miss the boat', 'idiom', 'lỡ mất cơ hội tốt', 'fail to take advantage of an opportunity in time', 'She waited too long to apply and missed the boat on the scholarship.', 'Cô ấy chần chừ nộp muộn nên lỡ mất suất học bổng.', '/mɪs ðə bəʊt/', 'B2'),
    cItem('speak of the devil', 'idiom', 'nhắc Tào Tháo, Tào Tháo đến', 'said when someone appears right after being mentioned', 'Speak of the devil — we were just talking about your new startup!', 'Đúng là vừa nhắc xong thì thấy bạn xuất hiện luôn!', '/spiːk əv ðə ˈdevl/', 'B1+'),
    cItem('on cloud nine', 'idiom', 'sung sướng như trên chín tầng mây', 'extremely happy and excited', 'He was on cloud nine after receiving his IELTS 8.0 certificate.', 'Anh ấy vui như trên chín tầng mây khi nhận chứng chỉ IELTS 8.0.', '/ɒn klaʊd naɪn/', 'B2'),
    cItem('get cold feet', 'idiom', 'chùn chân, mất tự tin phút chót', 'suddenly feel nervous about doing something planned', 'Right before stepping onto the stage, many speakers get cold feet.', 'Ngay trước khi bước lên sân khấu, nhiều diễn giả bị chùn chân phút chót.', '/ɡet kəʊld fiːt/', 'B2'),
    cItem('add fuel to the fire', 'idiom', 'đổ thêm dầu vào lửa', 'make an already bad argument or situation worse', 'Posting sarcastic replies only adds fuel to the fire.', 'Bình luận mỉa mai chỉ khiến tình huống tệ thêm như đổ dầu vào lửa.', '/æd ˈfjuːəl tə ðə ˈfaɪər/', 'B2'),
    cItem('burn bridges', 'idiom', 'qua cầu rút ván, cắt đứt quan hệ xấu', 'ruin a relationship permanently so you cannot return', 'Stay polite when resigning — never burn your bridges in a small industry.', 'Hãy giữ thái độ lịch sự khi nghỉ việc — đừng tự cắt đứt cầu nối.', '/bɜːrn ˈbrɪdʒɪz/', 'C1'),
    cItem('cut to the chase', 'idiom', 'đi thẳng vào vấn đề chính', 'get to the important point without wasting time', 'Since we only have five minutes, let’s cut to the chase.', 'Vì chỉ còn 5 phút nên hãy đi thẳng vào trọng tâm.', '/kʌt tə ðə tʃeɪs/', 'B2'),
    cItem('get the hang of', 'idiom', 'nắm được mẹo, quen tay làm được', 'learn the trick or knack of doing something', 'Pronunciation rules look tricky at first, but you’ll soon get the hang of them.', 'Quy tắc phát âm ban đầu hơi khó nhưng bạn sẽ sớm nắm được mẹo.', '/ɡet ðə hæŋ əv/', 'B2'),
    cItem('keep an eye on', 'idiom', 'để mắt trông chừng, theo dõi', 'watch carefully or look after something', 'Could you keep an eye on my backpack while I buy a ticket?', 'Bạn trông giúp mình ba lô lúc mình ra mua vé được không?', '/kiːp ən aɪ ɒn/', 'B1+'),
    cItem('step into someone’s shoes', 'idiom', 'đặt mình vào vị trí của người khác', 'imagine experiencing a situation from another’s perspective', 'Stepping into your customer’s shoes clarifies what features truly matter.', 'Đặt mình vào góc nhìn khách hàng giúp hiểu rõ tính năng nào thực sự cần.', '/step ˈɪntuː ˈsʌmwʌnz ʃuːz/', 'B2'),
    cItem('no pain, no gain', 'idiom', 'có công mài sắt có ngày nên kim (không vất vả không thành công)', 'hard effort is necessary to achieve success', 'Training at 6 AM is tough, yet no pain, no gain.', 'Tập luyện lúc 6 giờ sáng khá vất vả nhưng có nỗ lực mới có thành quả.', '/nəʊ peɪn nəʊ ɡeɪn/', 'B1+'),
    cItem('cross that bridge when we come to it', 'idiom', 'tới lúc gặp chuyện hẵng tính giải pháp', 'deal with a potential problem only if it actually happens', 'Don’t panic about next year’s move yet — we’ll cross that bridge when we come to it.', 'Đừng vội lo chuyện chuyển nhà năm sau — tới lúc đó hẵng tính.', '/krɒs ðæt brɪdʒ/', 'B2')
  ];

  function extractUnitNum(unit, idx) {
    const id = String((unit && (unit.unitId || unit.unitTitle)) || '');
    const m = id.match(/unit[_\s]+(\d+)/i);
    if (m) return parseInt(m[1], 10);
    if (id.toLowerCase().includes('custom')) return 36;
    return idx + 1;
  }

  function isPhraseItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (item.isIdiom) return true;
    const pos = String(item.pos || '').toLowerCase();
    const type = String(item.type || '').toLowerCase();
    if (pos.includes('collocation') || pos.includes('idiom') || pos.includes('phr') || pos.includes('phrase')) {
      return true;
    }
    if (type === 'collocation' || type === 'idiom' || type === 'phrase') return true;
    const w = String(item.word || '').trim();
    return w.split(/\s+/).length >= 3;
  }

  function normalizeTopicItem(rawItem, topicTitle) {
    const phrase = cleanOcrText(rawItem.phrase || rawItem.word || '', true);
    const meaningVi = cleanOcrText(rawItem.meaning_vi || rawItem.meaning || '', false);
    const isIdiomTopic = /thành ngữ|idiom/i.test(String(topicTitle || ''));
    const pos = rawItem.pos || (isIdiomTopic ? 'idiom' : 'collocation');
    return {
      word: phrase,
      pos: pos,
      type: pos === 'idiom' ? 'idiom' : 'collocation',
      phonetic: cleanOcrText(rawItem.alternatives || '', true),
      pron: rawItem.pron || '',
      meaning_vi: meaningVi,
      meaning_en: rawItem.meaning_en || '',
      example: rawItem.example || phrase,
      example_vi: rawItem.example_vi || meaningVi,
      sourceDayLabel: cleanOcrText(topicTitle || 'Collocations & Idioms', false),
      unitTitle: cleanOcrText(topicTitle || 'Collocations & Idioms', false),
      level: rawItem.level || 'B2',
      isIdiom: true,
      cardOriginText: isIdiomTopic ? '💬 Thành ngữ (Idiom)' : '🔗 Cụm từ (Collocation)'
    };
  }

  function dedupeItems(list) {
    const seen = new Set();
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || !it.word) continue;
      const key = String(it.word).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(it);
    }
    return out;
  }

  function getForUnit(unitIndexOrNum) {
    const appData = getRoot().APP_DATA;
    const units = (appData && Array.isArray(appData.units)) ? appData.units : [];
    const uIdx = Math.max(0, Math.min(units.length - 1, parseInt(unitIndexOrNum, 10) || 0));
    const unit = units[uIdx];
    const uNum = extractUnitNum(unit, uIdx);
    const unitLabel = (unit && unit.unitTitle) ? unit.unitTitle : `Unit ${uNum}`;

    const collected = [];

    // 1. Curated IELTS/Everyday collocations & idioms authored specifically for this Unit
    const curated = CURATED_UNIT_PHRASES[uNum] || [];
    curated.forEach(item => {
      collected.push({
        ...item,
        unitTitle: unitLabel,
        sourceDayLabel: unitLabel,
        cardOriginText: item.pos === 'idiom' ? `💬 Idiom · ${unitLabel}` : `🔗 Collocation · ${unitLabel}`
      });
    });

    // 2. Any phrase/collocation/idiom items already embedded inside this Unit's word list
    if (unit && Array.isArray(unit.days)) {
      unit.days.forEach(d => {
        (d.words || []).forEach(w => {
          if (isPhraseItem(w)) {
            collected.push({
              ...w,
              pos: w.pos || (w.type === 'idiom' ? 'idiom' : 'collocation'),
              type: w.type || 'collocation',
              meaning_vi: cleanOcrText(w.meaning_vi || w.vi || w.meaning || '', false),
              isIdiom: true,
              unitTitle: unitLabel,
              cardOriginText: (w.pos === 'idiom' || w.type === 'idiom') ? `💬 Idiom · ${unitLabel}` : `🔗 Collocation · ${unitLabel}`
            });
          }
        });
      });
    }

    // 3. Mapped topics from the 29-topic collocationsAndIdioms bank (OCR-cleaned)
    const topics = (appData && Array.isArray(appData.collocationsAndIdioms)) ? appData.collocationsAndIdioms : [];
    const mappedIds = UNIT_TO_TOPIC_IDS[uNum] || [1, 2];
    mappedIds.forEach(tid => {
      const topic = topics.find(t => Number(t.topicId) === Number(tid));
      if (!topic || !Array.isArray(topic.items)) return;
      topic.items.forEach(rawIt => {
        const norm = normalizeTopicItem(rawIt, topic.topicTitle);
        norm.unitTitle = `${unitLabel} · ${norm.sourceDayLabel}`;
        collected.push(norm);
      });
    });

    return dedupeItems(collected);
  }

  function getCommonIdioms() {
    const appData = getRoot().APP_DATA;
    const topics = (appData && Array.isArray(appData.collocationsAndIdioms)) ? appData.collocationsAndIdioms : [];
    const out = CURATED_COMMON_IDIOMS.map(it => ({
      ...it,
      unitTitle: 'Idiom & Collocation Thông Dụng',
      sourceDayLabel: 'Idiom & Thành Ngữ Thông Dụng',
      cardOriginText: '💬 Thành ngữ thông dụng'
    }));
    // Append PART 1: Thành ngữ thông dụng (topicId 2) & PART 1: Cụm từ cố định thông dụng (topicId 1)
    [2, 1].forEach(tid => {
      const topic = topics.find(t => Number(t.topicId) === tid);
      if (topic && Array.isArray(topic.items)) {
        topic.items.forEach(rawIt => {
          out.push(normalizeTopicItem(rawIt, topic.topicTitle));
        });
      }
    });
    return dedupeItems(out);
  }

  function getTopicList() {
    const appData = getRoot().APP_DATA;
    const topics = (appData && Array.isArray(appData.collocationsAndIdioms)) ? appData.collocationsAndIdioms : [];
    return topics.map(t => ({
      topicId: t.topicId,
      topicTitle: cleanOcrText(t.topicTitle, false),
      count: Array.isArray(t.items) ? t.items.length : (t.totalItems || 0)
    }));
  }

  function getByTopicId(topicId) {
    const appData = getRoot().APP_DATA;
    const topics = (appData && Array.isArray(appData.collocationsAndIdioms)) ? appData.collocationsAndIdioms : [];
    const topic = topics.find(t => String(t.topicId) === String(topicId));
    if (!topic || !Array.isArray(topic.items)) return [];
    return dedupeItems(topic.items.map(rawIt => normalizeTopicItem(rawIt, topic.topicTitle)));
  }

  function getAllTopicIdioms() {
    const appData = getRoot().APP_DATA;
    const topics = (appData && Array.isArray(appData.collocationsAndIdioms)) ? appData.collocationsAndIdioms : [];
    const out = [...getCommonIdioms()];
    topics.forEach(t => {
      (t.items || []).forEach(rawIt => {
        out.push(normalizeTopicItem(rawIt, t.topicTitle));
      });
    });
    return dedupeItems(out);
  }

  return {
    CURATED_UNIT_PHRASES,
    CURATED_COMMON_IDIOMS,
    UNIT_TO_TOPIC_IDS,
    cleanOcrText,
    isPhraseItem,
    getForUnit,
    getCommonIdioms,
    getTopicList,
    getByTopicId,
    getAllTopicIdioms
  };
});
