// Dữ liệu bàn cờ và thẻ bài. Giá và tiền thuê theo Monopoly truyền thống (bản Mỹ).
export const START_CASH = 1500;
export const SALARY = 200;
export const LUXURY_TAX = 100;
export const HOUSE_SUPPLY = 32;
export const HOTEL_SUPPLY = 12;

export const POS = { GO: 0, JAIL: 10, CASINO: 20, COURT: 30, STATION: 5, BUS: 15, AIRPORT: 35 };

export const GROUPS = {
  brown: { name: 'Nâu', color: '#8b5a2b', house: 50 },
  lightblue: { name: 'Xanh da trời', color: '#8fd3f4', house: 50 },
  pink: { name: 'Hồng', color: '#e5579d', house: 100 },
  orange: { name: 'Cam', color: '#f5921e', house: 100 },
  red: { name: 'Đỏ', color: '#e02b2b', house: 150 },
  yellow: { name: 'Vàng', color: '#f7d117', house: 150 },
  green: { name: 'Xanh lá', color: '#1f9d55', house: 200 },
  blue: { name: 'Xanh đậm', color: '#1b4f9c', house: 200 },
};

const S = (name, group, price, ...rent) => ({ type: 'street', name, group, price, rent });
const R = (name) => ({ type: 'station', name, price: 200 });
const U = (name) => ({ type: 'utility', name, price: 150 });
const F = (type, name) => ({ type, name });

export const BOARD = [
  F('go', 'Xuất phát'),
  S('Đề Thám', 'brown', 60, 2, 10, 30, 90, 160, 250),
  F('chest', 'Khí vận'),
  S('Bùi Viện', 'brown', 60, 4, 20, 60, 180, 320, 450),
  F('incomeTax', 'Thuế thu nhập'),
  R('Ga Sài Gòn'),
  S('Cống Quỳnh', 'lightblue', 100, 6, 30, 90, 270, 400, 550),
  F('chance', 'Cơ hội'),
  S('Lý Chính Thắng', 'lightblue', 100, 6, 30, 90, 270, 400, 550),
  S('Nguyễn Trãi', 'lightblue', 120, 8, 40, 100, 300, 450, 600),
  F('jail', 'Nhà tù'),
  S('Nguyễn Đình Chiểu', 'pink', 140, 10, 50, 150, 450, 625, 750),
  U('Công ty điện lực'),
  S('Võ Thị Sáu', 'pink', 140, 10, 50, 150, 450, 625, 750),
  S('Điện Biên Phủ', 'pink', 160, 12, 60, 180, 500, 700, 900),
  R('Bến xe Miền Đông'),
  S('Nguyễn Văn Linh', 'orange', 180, 14, 70, 200, 550, 750, 950),
  F('chest', 'Khí vận'),
  S('3 Tháng 2', 'orange', 180, 14, 70, 200, 550, 750, 950),
  S('Cách Mạng Tháng Tám', 'orange', 200, 16, 80, 220, 600, 800, 1000),
  F('casino', 'Sòng bạc'),
  S('Trần Hưng Đạo', 'red', 220, 18, 90, 250, 700, 875, 1050),
  F('chance', 'Cơ hội'),
  S('Nguyễn Thị Minh Khai', 'red', 220, 18, 90, 250, 700, 875, 1050),
  S('Nam Kỳ Khởi Nghĩa', 'red', 240, 20, 100, 300, 750, 925, 1100),
  R('Cảng Sài Gòn'),
  S('Hai Bà Trưng', 'yellow', 260, 22, 110, 330, 800, 975, 1150),
  S('Pasteur', 'yellow', 260, 22, 110, 330, 800, 975, 1150),
  U('Công ty cấp nước'),
  S('Lý Tự Trọng', 'yellow', 280, 24, 120, 360, 850, 1025, 1200),
  F('court', 'Tòa án'),
  S('Tôn Đức Thắng', 'green', 300, 26, 130, 390, 900, 1100, 1275),
  S('Lê Duẩn', 'green', 300, 26, 130, 390, 900, 1100, 1275),
  F('chest', 'Khí vận'),
  S('Lê Lợi', 'green', 320, 28, 150, 450, 1000, 1200, 1400),
  R('Sân bay Tân Sơn Nhất'),
  F('chance', 'Cơ hội'),
  S('Đồng Khởi', 'blue', 350, 35, 175, 500, 1100, 1300, 1500),
  F('luxuryTax', 'Thuế xa xỉ'),
  S('Nguyễn Huệ', 'blue', 400, 50, 200, 600, 1400, 1700, 2000),
];

export const OWNABLE = BOARD.map((s, i) => (s.price ? i : -1)).filter((i) => i >= 0);
export const groupMembers = (group) => OWNABLE.filter((i) => BOARD[i].group === group);
export const mortgageValue = (pos) => BOARD[pos].price / 2;

const C = (id, kind, title, text, effect) => ({ id, kind, title, text, effect });

export const CHANCE = [
  C('c1', 'lucky', 'Thưởng nóng!', 'Công ty thưởng cho bạn. Nhận 150.', ['gain', 150]),
  C('c2', 'lucky', 'Đầu tư sinh lời!', 'Một khoản đầu tư cũ bất ngờ có lãi. Nhận 200.', ['gain', 200]),
  C('c3', 'lucky', 'Hoàn thuế!', 'Cơ quan thuế hoàn lại khoản đã thu thừa. Nhận 100.', ['gain', 100]),
  C('c4', 'lucky', 'Khách thuê hào phóng!', 'Mỗi người chơi trả bạn 30.', ['collectEach', 30]),
  C('c5', 'lucky', 'Trúng thưởng khuyến mãi!', 'Nhận 100.', ['gain', 100]),
  C('c6', 'lucky', 'Được thừa kế!', 'Một người họ hàng xa để lại cho bạn 250.', ['gain', 250]),
  C('c7', 'unlucky', 'Cắt giảm nhân sự!', 'Lần tiếp theo qua Xuất phát, bạn không nhận lương.', ['loseSalary']),
  C('c8', 'unlucky', 'Thanh tra thuế!', 'Phát hiện sai sót trong kê khai. Nộp 100.', ['pay', 100]),
  C('c9', 'unlucky', 'Sửa chữa khẩn cấp!', 'Nhà cho thuê bị hỏng đường ống nước. Nộp 100.', ['pay', 100]),
  C('c10', 'unlucky', 'Lạm phát!', 'Nộp 50 cho mỗi bất động sản đang sở hữu.', ['payPerProperty', 50]),
  C('c11', 'unlucky', 'Hợp đồng đổ bể!', 'Đối tác đơn phương hủy hợp đồng. Nộp 150.', ['pay', 150]),
  C('c12', 'unlucky', 'Phạt vi phạm hành chính!', 'Bạn nhận một biên bản xử phạt. Nộp 100.', ['pay', 100]),
  C('c13', 'action', 'Triệu tập!', 'Di chuyển đến Tòa án và thực hiện luật Tòa án.', ['moveTo', 30]),
  C('c14', 'action', 'Một đêm ăn chơi!', 'Di chuyển đến Sòng bạc và thực hiện luật Sòng bạc.', ['moveTo', 20]),
  C('c15', 'action', 'Lệnh bắt giữ!', 'Đi thẳng vào Nhà tù và bị giam.', ['goToJail']),
  C('c16', 'action', 'Về nhà thôi!', 'Di chuyển đến Xuất phát và nhận lương.', ['moveTo', 0]),
  C('c17', 'action', 'Chuyến công tác bất ngờ!', 'Di chuyển đến Ga Sài Gòn.', ['moveTo', 5]),
  C('c18', 'action', 'Lạc đường!', 'Di chuyển lùi 4 ô.', ['moveBy', -4]),
  C('c19', 'action', 'Đổi lịch trình!', 'Đến bất động sản gần nhất không thuộc sở hữu của bạn.', ['nearestNotOwned']),
  C('c20', 'action', 'Đi nhầm hướng!', 'Đổ hai xúc xắc và đi 8 trừ tổng điểm (âm là đi lùi).', ['wrongWay']),
];

export const CHEST = [
  C('k1', 'lucky', 'Nhặt được ví tiền!', 'Bạn nhặt được 100 trên đường.', ['gain', 100]),
  C('k2', 'lucky', 'Người quen trả nợ!', 'Một người từng vay bạn bất ngờ hoàn trả. Nhận 150.', ['gain', 150]),
  C('k3', 'lucky', 'Ngày đẹp trời!', 'Mọi chuyện thuận lợi. Nhận 50 từ ngân hàng.', ['gain', 50]),
  C('k4', 'lucky', 'Được miễn phí dịch vụ!', 'Miễn tiền thuê ở lần tiếp theo đến bất động sản của người khác.', ['freeRent']),
  C('k5', 'lucky', 'Quý nhân phù trợ!', 'Người nhiều tiền mặt nhất tặng bạn 100. Nếu hòa, mỗi người tặng 50.', ['patron']),
  C('k6', 'lucky', 'Mua được món hời!', 'Nhận 100 từ một thương vụ bất ngờ.', ['gain', 100]),
  C('k7', 'unlucky', 'Điện thoại hỏng!', 'Chi phí sửa chữa hết 100.', ['pay', 100]),
  C('k8', 'unlucky', 'Xe hết xăng!', 'Bạn phải nộp 50.', ['pay', 50]),
  C('k9', 'unlucky', 'Tin giả!', 'Bạn bị lừa chuyển khoản. Mất 150.', ['pay', 150]),
  C('k10', 'unlucky', 'Hàng xóm sửa nhà!', 'Nộp 50 cho mỗi căn nhà đang sở hữu.', ['payPerHouse', 50]),
  C('k11', 'unlucky', 'Đóng phí bất ngờ!', 'Phí duy trì tài khoản. Nộp 100.', ['pay', 100]),
  C('k12', 'unlucky', 'Vận đen liên hoàn!', 'Trả cho mỗi người chơi 50.', ['payEach', 50]),
  C('k13', 'action', 'Có giấy mời làm việc!', 'Di chuyển đến Tòa án.', ['moveTo', 30]),
  C('k14', 'action', 'Đêm nay đổi vận!', 'Di chuyển đến Sòng bạc.', ['moveTo', 20]),
  C('k15', 'action', 'Một chuyến đi xa!', 'Di chuyển đến Sân bay Tân Sơn Nhất.', ['moveTo', 35]),
  C('k16', 'action', 'Chuyến xe bất ngờ!', 'Di chuyển đến Bến xe Miền Đông.', ['moveTo', 15]),
  C('k17', 'action', 'Thăm người quen!', 'Đến Nhà tù, chỉ thăm, không bị giam.', ['moveTo', 10]),
  C('k18', 'action', 'Mất phương hướng!', 'Di chuyển lùi 4 ô.', ['moveBy', -4]),
  C('k19', 'action', 'Đi đâu cũng được!', 'Di chuyển tiến 4 ô.', ['moveBy', 4]),
  C('k20', 'action', 'Chuyến đi định mệnh!', 'Đến bất động sản đắt tiền nhất bàn cờ.', ['moveTo', 39]),
];

export const CARDS = Object.fromEntries([...CHANCE, ...CHEST].map((c) => [c.id, c]));
