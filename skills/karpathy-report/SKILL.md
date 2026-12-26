---
name: karpathy-report
description: Dựng báo cáo phân tích lớn thành một trang HTML một tờ kiểu bản vẽ kỹ thuật (ô A–I, sơ đồ SVG, khung tiêu đề), kiểm bằng screenshot, màn hình chỉ in tóm tắt ngắn. Dùng khi phân tích cả một module hay tính năng, audit một vùng code, research tính năng mới hoặc so sánh phương án kiến trúc — cần từ 3 bảng hoặc 2 sơ đồ trở lên; hoặc khi người dùng nói "báo cáo theo mẫu karpathy", "/karpathy-report". Câu trả lời thường và báo cáo ngắn không cần skill này: giọng trả lời hằng ngày do hook `report-level.py` nhắc ở mỗi lượt. `report-style` chỉ dùng khi người dùng gọi tên nó.
---

# Báo cáo theo mẫu Karpathy

Gốc: tweet của Karpathy ngày 02/10/2026. Ông xếp các dạng đầu ra theo độ dễ hiểu: văn bản STE → sơ đồ → trang HTML → video. Người dùng thử mẫu này hai lần ngày 04/10/2026 (research "data access theo resource" và phân tích "channel history sync" của core-chatbot), rồi chọn làm chuẩn.

## 1. Chọn cấp trước khi viết

| Cấp | Khi nào | Đầu ra |
|---|---|---|
| **1 · Ngắn** | Trả lời một câu hỏi. Tóm tắt vài phiên hay vài commit. Kết quả kiểm một lỗi. So sánh nhỏ. Vừa khoảng một màn hình. | In thẳng lên màn hình theo giọng ở mục 2. Tối đa một sơ đồ ASCII và hai bảng. Không tạo file. |
| **2 · Tính năng** | Research tính năng mới. Phân tích một module. Audit một vùng code. So sánh phương án kiến trúc. Cần từ 2 sơ đồ hoặc 3 bảng trở lên, hoặc phải chia từ 2 agent đi đọc. | Dựng trang HTML một tờ (mục 4). Màn hình chỉ in tóm tắt (mục 5). |

Phân vân thì chọn cấp 1. Việc chọn cấp là nội bộ: không nói ra "cấp 1/cấp 2", không giải thích vì sao chọn, không hỏi người dùng có muốn bản HTML không. Viết tự nhiên theo chuẩn, đưa thẳng nội dung.

## 2. Giọng văn (cả hai cấp)

**Phạm vi:** giọng này chỉ dành cho báo cáo và câu trả lời gửi người dùng. Chữ trên giao diện sản phẩm (nhãn, nút, tiêu đề cột, thông báo) KHÔNG theo mục này mà theo quy định chữ của dự án (core-chatbot: `.claude/skills/design-system/references/ui-copy.md`). Owner 04/11/2026 chỉ ra luật "từ thường" bị kéo sang giao diện thành nhãn kiểu văn nói ("Đang làm gì", "Bán cho").

Nguồn chuẩn của giọng là lời nhắc trong hook `hooks/report-level.py` (chạy ở mọi lượt); mục này chỉ tóm lại để dùng khi viết trang HTML. Owner 28/10/2026 bỏ STE vì đọc bản dày thuật ngữ tự đặt không hiểu. Owner 02/12/2026 bỏ các luật đếm câu, bộ từ nối cố định và tiêu đề bắt buộc, vì chúng làm mọi câu trả lời ra cùng một khuôn và đọc như văn máy.

- **Vào thẳng trọng tâm.** Mở bằng hiện trạng hoặc kết luận chính; báo sự cố thì cái đang hỏng lên đầu. Câu hỏi nhỏ trả lời trong vài dòng, không dựng đoạn mở hay chia mục.
- **Bố cục theo nội dung, không theo công thức.** Cần chia mục thì tiêu đề ngắn nói ý chính. Viết thành đoạn có nhịp dài ngắn tự nhiên, nối ý bằng từ hợp nghĩa chứ không lặp một bộ từ nối. Gạch đầu dòng chỉ cho ý thật sự song song, không cần nhãn in đậm cho mọi gạch; bảng chỉ khi so sánh nhiều thứ theo nhiều tiêu chí. Chủ đề kỹ thuật được dùng sơ đồ ASCII, khối code và `file:line`.
- **Từ rõ nghĩa, thuật ngữ chuẩn.** Không suồng sã (màn, chân hộp, bấm thử), không Hán Việt nặng hay danh từ hoá, không dịch từng chữ từ tiếng Anh/tên biến. Khái niệm mới giải thích ngay lần đầu; không tự đặt cả loạt thuật ngữ bắt người đọc học. Số cụ thể thay tính từ. Tên hàm, path, mã lỗi để trong `backtick` (HTML: class `mono`). Xưng hô theo người dùng.
- **Trung thực về kiểm chứng.** Nói ngay trong câu chỗ nào mình tự đọc code hay chạy lệnh, chỗ nào chỉ nghe agent báo; bảng lỗi của trang HTML vẫn giữ cột Kiểm `tay`/`agent`. Không viết phát hiện chưa kiểm như sự thật.
- **Kết gọn.** Không kết bài xã giao. Có việc cần người dùng chốt thì hỏi rõ ở cuối kèm đề xuất của mình.

## 3. Quy trình cho cấp 2

1. **Khoanh phạm vi.** `grep`, `wc -l`, `git log` trên các file liên quan. Đọc tài liệu thiết kế nếu có (vd `ai/tasks/<module>/design.md`).
2. **Chia 3–4 agent chạy song song**, mỗi agent một trục, không chồng nhau. Đọc code giao cho subagent `explorer`, tra tài liệu ngoài giao cho `researcher` (cả hai chạy Sonnet 5.5, effort medium, ở `~/.claude/agents/`). Phiên chính Opus chỉ tự đọc để kiểm lại phát hiện HIGH.
   - Module có sẵn: (a) luồng backend + dữ liệu + điểm yếu; (b) provider/tích hợp + tài liệu chính thức + thiết kế so với code; (c) frontend + test (chạy thật, chỉ file test của module) + rủi ro.
   - Tính năng mới: (a) mô hình hiện tại; (b) kiểm kê các phần bị ảnh hưởng; (c) đường runtime ngoài người dùng (bot, khách, public); (d) sản phẩm khác và tài liệu chính thức (web).
   - Mỗi prompt ghi rõ: read-only, không đụng DB, không đụng port/stack của người dùng, mọi ý kèm `file:line`, tối đa ~1500 từ, đánh dấu `UNVERIFIED`.
3. **Tự kiểm mọi phát hiện HIGH/CRITICAL** bằng cách đọc code trước khi ghi vào báo cáo. Ghi "đã kiểm" (cột Kiểm: `tay`) cho những cái đã kiểm.
4. **Dựng HTML** từ [template.html](template.html) (mục 4).
5. **Kiểm bằng screenshot.** Playwright chặn `file://`, nên:
   - Kiểm cổng trống (`ss -ltn`), chạy `python3 -m http.server <port> --bind 127.0.0.1` trong thư mục báo cáo bằng `run_in_background`.
   - `browser_resize` 1980×1200, `browser_navigate`, `browser_take_screenshot` `fullPage` vào `~/.playwright-mcp/`, rồi `Read` ảnh.
   - Sửa nhãn đè lên đường, chữ tràn ô, ô quá trống. Chụp lại tới khi sạch.
   - Xoá ảnh crop tạm. KHÔNG tắt server, KHÔNG `browser_close`: navigate lại trang báo cáo, để mở cho người dùng xem, báo URL. Chỉ tắt khi người dùng bảo.
6. **In tóm tắt lên màn hình** (mục 5).

## 4. Trang HTML một tờ

- **Nơi lưu:** `<repo>/ai/reports/YYYY-MM-DD-<slug>.html` nếu repo có `ai/reports/`; nếu không thì `~/reports/`. Không commit.
- **Khung:** thước 1–8 trên và dưới, A–D hai bên. Lưới 12 cột, rộng 1920px. Ô viền đen, chữ cái trên nền đen, tiêu đề, tag chữ mono ở bên phải.
- **Màu:** mực đen; xanh `#1f5fbf` = có, đúng, đã có; đỏ `#c0392b` = lỗi, không, thiếu. Không thêm màu khác.
- **Font:** IBM Plex Sans/Mono qua Google Fonts (subset vietnamese), dự phòng Noto Sans.
- **Bộ ô gợi ý** (7–10 ô, đổi theo chủ đề):

| Ô | Phân tích module có sẵn | Research tính năng mới |
|---|---|---|
| A | Luồng chính (sơ đồ hộp, 2 hàng) | Hiện trạng: một request đi qua đâu |
| B | Vòng đời / state machine (SVG) | Ma trận: phần nào kiểm tới đâu |
| C | Nền tảng, tích hợp, chỗ lệch tài liệu | Đường liên kết giữa các phần (SVG) |
| D | Lỗi đang có: mức, hậu quả, cột Kiểm | Đường ngoài người dùng (bot, khách, public) |
| E | Tác động lên phần khác | Lỗi phải sửa trước |
| F | Màn hình người dùng đi qua | Sản phẩm khác làm thế nào |
| G | Test (chạy thật) và chỗ chưa có test | Mô hình đề xuất |
| H | Thiết kế so với code | Lộ trình |
| I | Thứ tự sửa + "Mày cần quyết" | "Mày cần quyết" |
| Khung tiêu đề | Tiêu đề, dự án, ngày, trạng thái, nhánh đọc, kích thước, nguồn, "Tờ 1/1" | như cột trái |

- **Chữ trong ô** viết theo giọng ở mục 2: đoạn văn ngắn (`p.prose`), câu đầu là luận điểm; danh sách chỉ cho ý song song.
- **Sơ đồ** tự vẽ bằng SVG. Nhãn không được đè đường; kiểm trong screenshot.
- **Bảng lỗi** luôn có cột mức (`HIGH`, `MED+`, `MED`, `LOW`) và cột Kiểm (`tay`/`agent`), xếp theo mức cản trở.
- **"Mày cần quyết"** liệt kê các quyết định chỉ người dùng chốt được, tối đa 5 câu, mỗi câu kèm đề xuất của mình.
- **Nguồn ngoài** ghi URL tài liệu chính thức và ngày đọc. Thông tin chỉ lấy từ snippet tìm kiếm thì đánh dấu.

## 5. Tóm tắt trên màn hình (cấp 2)

Viết theo giọng ở mục 2, khoảng 15–25 dòng:

1. Đoạn mở 2–3 câu: báo cáo trả lời câu hỏi gì, đường dẫn file và URL.
2. Một mục hiện trạng, viết thành đoạn văn ngắn.
3. Một mục các phát hiện chính, cái đang hỏng lên đầu, ghi rõ chỗ đã kiểm và chỗ agent báo.
4. Nếu có việc cần người dùng chốt: câu hỏi rõ ở cuối kèm đề xuất của mình.

Không chép lại cả trang HTML lên màn hình.

## 6. Quan hệ với skill khác

- `report-style` (giọng Gemini Deep Research đầy đủ: Hán Việt, danh từ hoá, đoạn dài) chỉ dùng khi người dùng gọi tên nó. Mặc định dùng skill này, là bản gọn của cùng giọng.
- `humanizer` dùng được để rà bản nháp: các dấu hiệu văn máy nó bắt (nhãn in đậm cho mọi gạch, nhịp câu theo luật) cũng là thứ giọng này tránh.
