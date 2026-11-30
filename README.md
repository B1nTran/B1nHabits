# B1nHabits

Ứng dụng theo dõi thói quen hằng ngày, Focus Timer, Gamification XP & AI Coach siêu nhẹ viết bằng **Rust & Tauri v2**.

## Tính năng chính
- **Quản lý thói quen:** Theo dõi tiến độ từng bước (`CurrentCount / TargetCount`), giữ chuỗi streak, hiệu ứng confetti & âm thanh Web Audio.
- **Focus Timer:** Đếm ngược Pomodoro gắn trực tiếp với từng thói quen, tự động cộng XP và tổng phút tập trung.
- **Thống kê & Gamification:** Hệ thống Level / Rank, biểu đồ hoàn thành 7 ngày gần nhất.
- **AI Coach & Giao diện:** Nhắc nhở theo chu kỳ, 5 bộ theme (`Noir`, `Midnight`, `Emerald`, `Violet`, `Latte`).
- **Tích hợp Windows:** Khay hệ thống (System Tray), ghim luôn nổi trên cùng, tự khởi động cùng Windows.

## Build từ mã nguồn
```bash
npm install
npm run tauri build
```
