// Kho từ 2 tiếng phổ thông, sạch sẽ, dễ nối qua lại cho lệnh /noitu
const RAW_NOITU_WORDS = [
  'an toàn', 'toàn bộ', 'toàn diện', 'toàn năng', 'toàn thắng',
  'ánh sáng', 'sáng tạo', 'sáng suốt', 'sáng sớm', 'sáng nay',
  'bàn bạc', 'bàn ghế', 'bàn tay', 'bàn tròn', 'bàn ăn',
  'bạn bè', 'bạn thân', 'bạn học', 'bạn đọc', 'bạn cũ',
  'bánh mì', 'bánh chưng', 'bánh ngọt', 'bánh xèo', 'bánh cuốn',
  'bầu trời', 'bầu bạn', 'bến xe', 'bến tàu', 'bến cảng',
  'biển cả', 'biển xanh', 'biển báo', 'biển đảo', 'biển rộng',
  'bình an', 'bình minh', 'bình tĩnh', 'bình thường', 'bình yên',
  'bóng đá', 'bóng rổ', 'bóng mát', 'bóng tối', 'bóng đèn',
  'bộ phận', 'bộ đội', 'bộ nhớ', 'bông hoa', 'bông lúa',
  'bức tranh', 'bức ảnh', 'bức thư', 'bước chân', 'bước đi',
  'cá vàng', 'cá chép', 'cá hồi', 'cá thu', 'cá rô',
  'cà phê', 'cà chua', 'cà rốt', 'cảm ơn', 'cảm xúc',
  'cảm giác', 'cảm động', 'cánh đồng', 'cánh cửa', 'cánh chim',
  'cánh hoa', 'cây xanh', 'cây cối', 'cây cầu', 'cây cảnh',
  'câu cá', 'câu thơ', 'câu hỏi', 'câu chuyện', 'câu hát',
  'chân thành', 'chân trời', 'chân thật', 'chim sẻ', 'chim én',
  'chợ đêm', 'chợ nổi', 'chợ hoa', 'chủ nhật', 'chủ đề',
  'chuyện vui', 'chuyện cũ', 'chuyện cười', 'cơ hội', 'cơ bản',
  'con gà', 'con mèo', 'con chó', 'con cá', 'con đường',
  'con sông', 'con người', 'con tàu', 'con chim', 'con nhỏ',
  'công viên', 'công việc', 'công nghệ', 'công ty', 'công sức',
  'cửa sổ', 'cửa hàng', 'cửa kính', 'cửa biển', 'cửa nhà',
  'cười vui', 'cười nói', 'cười đùa', 'dòng sông', 'dòng nước',
  'dòng đời', 'dưa hấu', 'dưa leo', 'dưa chuột', 'đá bóng',
  'đá quý', 'đá lạnh', 'đàn ông', 'đàn gà', 'đàn chim',
  'đàn cá', 'đảo xa', 'đảo ngọc', 'đất nước', 'đất liền',
  'đất đỏ', 'đèn pin', 'đèn đường', 'đèn vàng', 'đèn xanh',
  'đi học', 'đi làm', 'đi chơi', 'đi dạo', 'đi bộ',
  'điện thoại', 'điện tử', 'điện ảnh', 'đỉnh núi', 'đỉnh cao',
  'đồng hồ', 'đồng quê', 'đồng đội', 'đồng nghiệp', 'đồng ý',
  'động cơ', 'động lực', 'động vật', 'đường phố', 'đường sắt',
  'đường dài', 'đường mòn', 'em bé', 'em gái', 'em trai',
  'gà trống', 'gà rán', 'gà con', 'gà nướng', 'gà luộc',
  'gia đình', 'gia vị', 'gia tăng', 'giấc mơ', 'giấc ngủ',
  'gió mùa', 'gió lạnh', 'gió mát', 'gió biển', 'gió nhẹ',
  'giờ học', 'giờ nghỉ', 'giờ làm', 'hà nội', 'hải phòng',
  'hải dương', 'hải sản', 'hải âu', 'hành trình', 'hành tinh',
  'hành động', 'học sinh', 'học bài', 'học hỏi', 'học tập',
  'học bổng', 'hoa hồng', 'hoa sen', 'hoa cúc', 'hoa đào',
  'hoa mai', 'hoa giấy', 'hoa ly', 'hòa bình', 'hòa thuận',
  'hòa hợp', 'hội chợ', 'hội hè', 'hội nghị', 'hồ nước',
  'hồ bơi', 'hồ gươm', 'hương thơm', 'hương hoa', 'hương vị',
  'kế hoạch', 'kết quả', 'kết nối', 'kết bạn', 'kỷ niệm',
  'khách hàng', 'khách sạn', 'khách quý', 'không khí', 'không gian',
  'không trung', 'kỹ thuật', 'kỹ năng', 'lá cây', 'lá thư',
  'lá vàng', 'lá xanh', 'làm việc', 'làm quen', 'làm bài',
  'làm đẹp', 'làng quê', 'làng nghề', 'lịch sử', 'lịch trình',
  'lịch sự', 'lời chào', 'lời chúc', 'lời nói', 'lời hứa',
  'lời khuyên', 'lửa trại', 'lúa gạo', 'lúa chín', 'lúa mì',
  'mặt trời', 'mặt trăng', 'mặt biển', 'mặt hồ', 'mặt đất',
  'mặt tiền', 'màu sắc', 'màu xanh', 'màu đỏ', 'màu vàng',
  'màu đen', 'màu trắng', 'máy tính', 'máy bay', 'máy ảnh',
  'máy lạnh', 'máy giặt', 'máy nổ', 'mây trời', 'mây trắng',
  'mây đen', 'mây mưa', 'mèo con', 'mèo mướp', 'mèo đen',
  'mùa xuân', 'mùa hè', 'mùa thu', 'mùa đông', 'mùa mưa',
  'mùa khô', 'mưa rào', 'mưa phùn', 'mưa đá', 'mưa lớn',
  'mưa gió', 'nắng ấm', 'nắng gắt', 'nắng sớm', 'nắng vàng',
  'nắng nóng', 'năm mới', 'năm học', 'năm ngoái', 'ngôi nhà',
  'ngôi sao', 'ngôi trường', 'ngôi làng', 'ngày mới', 'ngày mai',
  'ngày xưa', 'ngày lễ', 'ngày tết', 'nghệ thuật', 'nghệ sĩ',
  'nghỉ ngơi', 'nghỉ phép', 'nghỉ hè', 'người dân', 'người lớn',
  'người bạn', 'người thân', 'người quen', 'nhà hàng', 'nhà máy',
  'nhà xe', 'nhà trường', 'nhà sách', 'nhà hát', 'nhà cửa',
  'nhạc sĩ', 'nhạc trẻ', 'nhạc cụ', 'nhạc vàng', 'nước mắt',
  'nước ngọt', 'nước biển', 'nước mưa', 'nước lạnh', 'nước nóng',
  'nước trà', 'nước hoa', 'núi cao', 'núi rừng', 'núi lửa',
  'núi non', 'ô tô', 'phố cổ', 'phố phường', 'phố xá',
  'phố đêm', 'phòng khách', 'phòng ngủ', 'phòng học', 'phòng họp',
  'phòng trà', 'phương tiện', 'phương hướng', 'phương pháp', 'quả cam',
  'quả táo', 'quả lê', 'quả bưởi', 'quả xoài', 'quả chuối',
  'quán ăn', 'quán trà', 'quán nhỏ', 'quán quen', 'quê hương',
  'quê nhà', 'quốc gia', 'quốc tế', 'rừng xanh', 'rừng già',
  'rừng cây', 'rừng núi', 'sách vở', 'sách hay', 'sách báo',
  'sân bóng', 'sân bay', 'sân vườn', 'sân khấu', 'sân nhà',
  'sinh nhật', 'sinh viên', 'sinh vật', 'sinh hoạt', 'sinh sống',
  'sông nước', 'sông lớn', 'sông quê', 'sông hồng', 'sức khỏe',
  'sức mạnh', 'sức sống', 'tài liệu', 'tài năng', 'tài xế',
  'tâm trạng', 'tâm sự', 'tâm huyết', 'tâm hồn', 'tập thể',
  'tập luyện', 'tập trung', 'tên lửa', 'tên gọi', 'tình bạn',
  'tình cảm', 'tình yêu', 'tình người', 'tết xưa', 'tết nay',
  'thành phố', 'thành công', 'thành tích', 'thành viên', 'thể thao',
  'thể dục', 'thế giới', 'thời tiết', 'thời gian', 'thời trang',
  'thời sự', 'thư viện', 'thư giãn', 'thương hiệu', 'thức ăn',
  'thức uống', 'thực phẩm', 'thực đơn', 'tiếng cười', 'tiếng việt',
  'tiếng nhật', 'tiếng anh', 'tiếng hát', 'tiếng gió', 'tiếng mưa',
  'tiếng động', 'tìm hiểu', 'tìm kiếm', 'tín hiệu', 'trà sữa',
  'trà xanh', 'trà đá', 'trà chanh', 'trà đào', 'trái tim',
  'trái đất', 'trái cây', 'trái ngọt', 'trăng sáng', 'trăng tròn',
  'trăng non', 'trăng rằm', 'trời xanh', 'trời nắng', 'trời mưa',
  'trời đẹp', 'trời tối', 'trung tâm', 'trung thực', 'trung thu',
  'trường học', 'trường lớp', 'trường xưa', 'túi xách', 'tự nhiên',
  'tự tin', 'tự hào', 'tự do', 'tương lai', 'tươi vui',
  'tươi đẹp', 'tươi cười', 'uống nước', 'uống trà', 'ước mơ',
  'ước muốn', 'văn hóa', 'văn phòng', 'văn học', 'văn nghệ',
  'vận động', 'vận tải', 'vận may', 'việc làm', 'việc nhà',
  'việc tốt', 'vòng tay', 'vòng tròn', 'vòng hoa', 'vui vẻ',
  'vui chơi', 'vui mừng', 'vui tươi', 'vườn hoa', 'vườn cây',
  'vườn nhà', 'vườn rau', 'xe máy', 'xe đạp', 'xe buýt',
  'xe khách', 'xe tải', 'xe lửa', 'xe hơi', 'xanh tươi',
  'xanh mát', 'xanh biếc', 'xanh lá', 'xóm nhỏ', 'xóm làng',
  'yên bình', 'yên tĩnh', 'yêu thương', 'yêu đời', 'yêu quý',
  'ảnh đẹp', 'đẹp trời', 'đẹp mắt', 'ăn sáng', 'ăn trưa',
  'ăn tối', 'ăn vặt', 'ấm áp', 'lạnh giá', 'nóng bức',
  'mát mẻ', 'khỏe mạnh', 'mạnh mẽ', 'thân thiết', 'thân thiện',
  'ngon miệng', 'sạch sẽ', 'gọn gàng', 'nhanh chóng', 'chậm rãi',
  'dịu dàng', 'dễ thương', 'cố gắng', 'hiểu biết', 'biết ơn',
  'trưởng thành', 'bình tĩnh', 'chăm chỉ', 'thông minh', 'tinh thần',
  'mơ ước', 'hạnh phúc', 'phúc lộc', 'lộc lá', 'bầu cua',
  'tôm cá', 'nhà quê', 'phố thị', 'cao nguyên', 'đồng bằng',
  'nông dân', 'dân ca', 'ca hát', 'hát hay', 'nhảy múa',
  'đọc sách', 'viết chữ', 'chữ đẹp', 'ngồi chơi', 'chơi game',
  'nghe nhạc', 'xem phim', 'phim hay', 'truyện cười', 'cười lớn',
  'nói chuyện', 'trò chơi', 'đồ ăn', 'đồ uống', 'đồ chơi',
  'quần áo', 'áo mưa', 'áo khoác', 'mũ bảo', 'giày dép',
  'bàn phím', 'chuột máy', 'màn hình', 'tai nghe', 'loa kéo'
];

const NOITU_WORDS = Array.from(
  new Set(
    RAW_NOITU_WORDS
      .map((w) => w.normalize('NFC').toLowerCase().trim())
      .filter((w) => w.split(/\s+/).length === 2)
  )
);

const WORDS_BY_FIRST = new Map();
for (const word of NOITU_WORDS) {
  const [first] = word.split(' ');
  if (!WORDS_BY_FIRST.has(first)) WORDS_BY_FIRST.set(first, []);
  WORDS_BY_FIRST.get(first).push(word);
}

// Danh sách câu đố vui mẹo & đuổi hình bắt chữ emoji
const RIDDLES = [
  {
    q: '🧩 Đuổi hình bắt chữ: 🌧️ + 🏹 = ?',
    answers: ['cầu vồng'],
    hint: 'Xuất hiện trên trời sau cơn mưa, có 7 sắc.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🐔 + 💤 = ?',
    answers: ['gà ngủ'],
    hint: '2 chữ, nói theo đúng hình luôn!'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🌙 + ☀️ = ?',
    answers: ['ngày đêm', 'nhật nguyệt'],
    hint: 'Chỉ sự luân phiên sáng tối.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🥛 + 🍵 = ?',
    answers: ['trà sữa'],
    hint: 'Thức uống quốc dân của giới trẻ.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🐴 + 🦓 = ? (gợi ý: liên quan giao thông)',
    answers: ['vạch qua đường', 'ngựa vằn'],
    hint: 'Loài vật có sọc đen trắng.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🍞 + 🍳 = ?',
    answers: ['bánh mì trứng', 'bánh mì ốp la'],
    hint: 'Món ăn sáng rất quen thuộc ở Việt Nam.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: ❤️ + 🔥 = ?',
    answers: ['nhiệt huyết', 'đam mê', 'tim nóng'],
    hint: 'Tinh thần cháy bỏng khi làm điều mình thích.'
  },
  {
    q: '🧩 Đuổi hình bắt chữ: 🐱 + 🐟 = ?',
    answers: ['mèo ăn cá', 'mèo cá'],
    hint: 'Thứ con mèo mê nhất.'
  },
  {
    q: '❓ Đố vui: Cái gì càng rửa càng bẩn?',
    answers: ['nước', 'cái nước', 'nước rửa'],
    hint: 'Thứ dùng để giặt đồ, tắm gội hằng ngày.'
  },
  {
    q: '❓ Đố vui: Cái gì đi thì nằm, đứng cũng nằm, nhưng nằm lại đứng?',
    answers: ['bàn chân', 'cái bàn chân'],
    hint: 'Một bộ phận ở dưới cùng cơ thể người.'
  },
  {
    q: '❓ Đố vui: Có cổ mà không có miệng là cái gì?',
    answers: ['cái áo', 'áo', 'cổ áo'],
    hint: 'Đồ bạn mặc trên người hằng ngày.'
  },
  {
    q: '❓ Đố vui: Có răng mà không biết cắn là cái gì?',
    answers: ['cái lược', 'lược', 'lược chải đầu'],
    hint: 'Dùng để chải tóc.'
  },
  {
    q: '❓ Đố vui: Mồm bò nhưng không phải mồm bò, là con gì?',
    answers: ['ốc sên', 'con ốc sên'],
    hint: 'Nó bò rất chậm và mang cái nhà trên lưng.'
  },
  {
    q: '❓ Đố vui: Cái gì bạn có thể giữ mãi sau khi đã trao cho người khác?',
    answers: ['lời hứa'],
    hint: 'Liên quan đến uy tín cá nhân.'
  },
  {
    q: '❓ Đố vui: Tháng nào trong năm chỉ có 28 ngày? (câu mẹo)',
    answers: ['tháng nào cũng có', 'cả 12 tháng', 'tất cả các tháng', 'tháng 2', '12 tháng'],
    hint: 'Đọc kỹ câu hỏi: tháng nào mà chẳng có ít nhất 28 ngày!'
  },
  {
    q: '❓ Đố vui: Cái gì luôn ở phía trước bạn mà bạn không bao giờ nhìn thấy?',
    answers: ['tương lai'],
    hint: 'Chuyện chưa xảy ra.'
  },
  {
    q: '❓ Đố vui: Quả gì không ăn được mà ai cũng thích đá?',
    answers: ['quả bóng', 'trái bóng', 'bóng đá', 'quả banh'],
    hint: 'Môn thể thao vua.'
  },
  {
    q: '❓ Đố vui: Cái gì đập thì sống, không đập thì chết?',
    answers: ['trái tim', 'tim', 'con tim'],
    hint: 'Nằm bên trong lồng ngực.'
  },
  {
    q: '❓ Đố vui: Con gì càng to càng nhỏ?',
    answers: ['con cua', 'cua'],
    hint: 'Có 8 cẳng 2 càng, càng bự thì thân trông càng bé so với càng!'
  },
  {
    q: '❓ Đố vui: Nhà gì không có nóc, không có cửa nhưng ai cũng ra vào tấp nập?',
    answers: ['nhà xe', 'bãi xe'],
    hint: 'Gần với câu "mùa đông rét mướt" hay quán gửi đồ đi lại (hoặc nhà băng/nhà ga — chấp nhận cả!).'
  }
];

module.exports = { NOITU_WORDS, WORDS_BY_FIRST, RIDDLES };
