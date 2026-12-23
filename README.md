# Monopoly Sài Gòn

Cờ tỷ phú với địa danh Sài Gòn: chơi với máy (3 mức độ, 5 tính cách), ghép trận người lạ hoặc mời bạn bè bằng mã phòng. Không cần đăng nhập. Máy chủ quản lý toàn bộ trạng thái ván; trình duyệt chỉ gửi thao tác.

Luật đầy đủ: [RULES.md](RULES.md).

## Chạy trên máy
Cần Node.js 20 trở lên.

```bash
npm ci
npm start        # mở http://localhost:3000
npm test
```

## Biến môi trường

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `PORT` | Không | Cổng HTTP, mặc định 3000 |
| `DATABASE_URL` | Không | Postgres để lưu ván lâu dài |
| `DATA_DIR` | Không | Nơi lưu file ván khi không có Postgres, mặc định `./data` |

Xem `.env.example`. Ứng dụng không tự đọc file `.env`; hãy đặt biến trong shell hoặc dùng `node --env-file=.env src/server/index.js`. Không commit file `.env`.

## Triển khai lên Render
1. Đăng nhập [render.com](https://render.com) bằng GitHub.
2. Chọn **New → Blueprint**, chọn repository này. Render đọc `render.yaml`.
3. Ô `DATABASE_URL` có thể để trống. Bấm **Apply**.
4. Khi trạng thái là Live, mở địa chỉ `https://….onrender.com`.

### Giới hạn gói miễn phí
- Dịch vụ ngủ sau 15 phút không có truy cập, lần mở sau mất khoảng 1 phút.
- Ổ đĩa tạm: nếu không đặt `DATABASE_URL`, các ván đang chơi **mất** khi dịch vụ ngủ, khởi động lại hoặc triển khai bản mới.
- Muốn giữ ván, đặt `DATABASE_URL` tới một Postgres. Postgres miễn phí của Render hết hạn sau 30 ngày.
- 750 giờ chạy miễn phí mỗi tháng cho cả workspace.
- Chỉ chạy **một** instance: phòng chơi nằm trong bộ nhớ của tiến trình.

Nguồn: [Render Free](https://render.com/docs/free).

## Cấu trúc
```
src/engine/   bàn cờ, thẻ và luật chơi (không phụ thuộc mạng)
src/ai/       đối thủ máy
src/server/   HTTP, WebSocket, phòng chơi, ghép trận, lưu ván
public/       giao diện web
test/         kiểm thử luật, 40 thẻ, mô phỏng bot, máy chủ
```

## Cách chơi
Nhập tên, chọn quân cờ, chọn chế độ. Đến lượt thì nhấn giữ nút đỏ giữa bàn rồi thả. Bấm vào một ô để xem giá thuê. Xây nhà, thế chấp và giao dịch ở mục **Tài sản của bạn**.

## Giấy phép
[MIT](LICENSE). Dự án do người hâm mộ làm, không liên quan đến Hasbro; "Monopoly" là nhãn hiệu của Hasbro.
