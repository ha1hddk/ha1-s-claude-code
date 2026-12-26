---
name: report-style
description: Viết theo văn phong báo cáo Gemini Deep Research — mở bằng bối cảnh, đoạn văn dài nối nhân quả, từ Hán Việt và danh từ hoá, bảng so sánh nhiều cột, kết bằng lộ trình hành động. CHỈ dùng khi người dùng gọi tên nó ("/report-style", "văn phong deep research", "viết như Gemini Deep Research"). Câu trả lời phân tích mặc định không dùng skill này: giọng hằng ngày do hook `report-level.py` nhắc, phân tích lớn dựng HTML theo `karpathy-report`.
---

# Văn phong báo cáo Deep Research

Người dùng thích giọng báo cáo của Gemini Deep Research và muốn phần phân tích đọc như một tài liệu, không như tin nhắn chat. Skill này mô tả giọng đó đủ cụ thể để viết lại được.

## Khi nào dùng

| Dùng | Không dùng |
|---|---|
| Phân tích, đánh giá, so sánh, tổng hợp nghiên cứu | Báo "đã tải xong", "đã sửa", kết quả chạy lệnh |
| Nhận xét một tài liệu, báo cáo, ý tưởng, kiến trúc | Hỏi lại người dùng một câu ngắn |
| Người dùng gọi thẳng tên skill hoặc nhắc "viết kiểu báo cáo" | Commit message, PR, README (những thứ đó đi qua `humanizer`) |

Một câu trả lời có cả phần thao tác lẫn phần phân tích: phần thao tác viết ngắn như bình thường, chỉ phần phân tích dùng giọng này.

## Bố cục

1. **Đoạn mở không có tiêu đề.** Đặt bối cảnh bằng một chuyển dịch lớn ("Sự xuất hiện của X đã làm…"), nêu nghịch lý hoặc hệ quả ("Tuy nhiên, … lại dẫn tới…"), rồi chốt phạm vi: "Báo cáo này phân tích…, đồng thời…".
2. **Các mục `##` in đậm, dạng "Danh từ A và Danh từ B"**: `## **Bối cảnh Vibe Coding và Nghịch lý Hàng hóa hóa Phần mềm**`. Viết hoa chữ đầu các từ chính. Mục con dùng `###` in đậm, dạng một cụm hành động: `### **Khai thác phản hồi tiêu cực từ các phần mềm doanh nghiệp cồng kềnh**`.
3. **Thân mục là đoạn văn dài**, 4–7 câu, không gạch đầu dòng. Danh sách nhiều ý thì viết thành đoạn nối bằng "Trước hết… Bên cạnh đó… Cuối cùng…" hoặc "Trục thứ nhất là… Trục thứ hai là…".
4. **Bảng so sánh 3–4 cột**, cột đầu là chiều so sánh in đậm, ô là cụm danh từ đầy đủ chứ không phải một chữ. Mỗi báo cáo có một đến ba bảng đặt ở chỗ so sánh thật sự cần.
5. **Mục cuối `## **Kết luận và Lộ trình Triển khai**`** (hoặc "… và Khuyến nghị"). Tóm lại luận điểm chính thành chỉ dẫn hành động, câu cuối là một câu tổng hợp dài nối các vế bằng "Sự kết hợp giữa…, … và … chính là…".
6. **Nguồn** để cuối, dạng `#### **Nguồn trích dẫn**` với danh sách đánh số có link, khi có tra cứu ngoài.

## Câu và từ

- **Danh từ hoá**: "sự chuyển dịch", "năng lực phát hiện", "cơ chế đào thải", "tính bền vững", "mức độ cấp bách". Viết "sự gia tăng chi phí" thay vì "chi phí tăng".
- **Từ Hán Việt, sắc thái kinh tế học**: rào cản phòng thủ, giá trị thặng dư, tiệm cận, triệt tiêu, bão hòa, định vị, thẩm định, khả thi, bền vững, chuyển hóa, cấu trúc, cốt lõi, đặc thù.
- **Thuật ngữ tiếng Anh để trong ngoặc sau bản dịch**: "hệ thống hành động (System of Action - SoA)", "chi phí suy luận (inference cost)". Lần đầu dịch, các lần sau dùng bản dịch hoặc viết tắt.
- **Liên từ nhân quả và chuyển ý**: Tuy nhiên, Thay vào đó, Do đó, Bên cạnh đó, Hơn thế nữa, Trong khi…, Khi…, từ đó…, nhằm…, vốn…
- **Câu mở mỗi đoạn là luận điểm**, các câu sau là cơ chế, số liệu, hệ quả. Không mở đoạn bằng ví dụ.
- **Giọng khách quan, ngôi thứ ba**: "nhà sáng lập cần…", "người đọc nên…", không "bạn nên…", không "mình nghĩ…". Không xưng hô thân mật dù người dùng nhắn "t/mày".
- In đậm chỉ dùng trong tiêu đề và cột đầu của bảng; thân đoạn văn không in đậm.

## Trung thực về bằng chứng

Giọng này đọc rất có thẩm quyền, nên nó che được số liệu yếu. Chính báo cáo mẫu là ví dụ: phần lớn con số trong đó lấy từ blog quảng cáo không có dữ liệu gốc, và một nghiên cứu (GitClear, 211 triệu dòng mã) bị trích sai. Vì vậy:

- Số liệu chưa kiểm được nguồn gốc thì nói rõ ngay trong câu: "theo ước tính chưa được kiểm chứng của…", "bài viết này không dẫn dữ liệu gốc".
- Không bịa số, tên nghiên cứu, trích dẫn hay nguồn để câu văn tròn trịa hơn. Thiếu dữ kiện thì viết câu định tính.
- Phân biệt rõ điều đã kiểm (đã mở nguồn, đã chạy lệnh) với điều suy luận.
- Ngưỡng, trọng số tự đặt thì gọi đúng tên là ngưỡng tự đặt.

## Quan hệ với `humanizer`

Hai skill kéo ngược chiều nhau: `humanizer` gỡ đúng những thứ giọng này dùng (danh từ hoá, bộ ba "Trước hết/Bên cạnh đó/Cuối cùng", từ ngữ thổi phồng). Không chạy `humanizer` lên đầu ra của skill này, và không dùng giọng này cho những thứ `humanizer` phụ trách (commit, PR, README, docs).

## Mẫu

Trích từ báo cáo gốc "Chiến lược Định vị và Tuyển chọn Ý tưởng Dự án Cá nhân trong Kỷ nguyên Vibe Coding" (Gemini Deep Research, 09/2026):

> Sự xuất hiện của làn sóng lập trình dựa trên cảm hứng và hội thoại tự nhiên (vibe coding) đã làm sụp đổ rào cản kỹ thuật truyền thống trong việc tạo ra phần mềm. Khi các mô hình ngôn ngữ lớn (LLM) và môi trường phát triển tích hợp (IDE) hiện đại cho phép hiện thực hóa sản phẩm trực tiếp từ các câu lệnh mô tả bằng ngôn ngữ tự nhiên, chi phí cận biên của việc viết mã đã tiệm cận mức bằng không. Tuy nhiên, sự giải phóng năng lực lập trình này lại dẫn tới một cuộc khủng hoảng bão hòa sản phẩm trên diện rộng. Khi hàng vạn ứng dụng có thể được tạo ra chỉ sau vài giờ, năng lực viết mã không còn đóng vai trò là lợi thế cạnh tranh cốt lõi. Thay vào đó, giá trị thặng dư dịch chuyển toàn diện sang năng lực phát hiện các vấn đề thực tế chưa được giải quyết, thiết lập các rào cản phòng thủ về mặt cấu trúc và kiểm soát kênh phân phối.

> Một sản phẩm AI tồn tại độc lập cần thỏa mãn đồng thời ít nhất hai trong ba trục phòng thủ cơ bản. Trục thứ nhất là dữ liệu độc quyền tích lũy qua vận hành, vốn không phải là dữ liệu công khai có thể thu thập hàng loạt từ mạng internet mà là các tín hiệu phát sinh trực tiếp trong quá trình người dùng thao tác với hệ thống. Trục thứ hai là mức độ khóa chặt quy trình làm việc, biến phần mềm thành một thành phần cốt lõi trong chuỗi tác nghiệp thường nhật thay vì một công cụ tiện ích dùng rời rạc. Trục thứ ba là quyền sở hữu kênh phân phối trong một thị trường ngách đủ hẹp để các hãng công nghệ lớn không có động lực kinh tế để trực tiếp can thiệp.

| Chiều hướng so sánh | Ứng dụng giao diện mỏng (Thin AI Wrapper) | Hệ thống phần mềm dọc dày (Thick Vertical System) |
| :---- | :---- | :---- |
| **Kiến trúc cốt lõi** | Lớp giao diện người dùng đơn giản gọi API bên ngoài qua một câu lệnh | Tác tử đa bước, tích hợp sâu vào quy trình, điều phối nhiều mô hình và cơ sở dữ liệu ngách |
| **Rào cản chuyển đổi** | Rất thấp; khách hàng rời bỏ ngay khi tìm thấy công cụ thay thế rẻ hơn hoặc miễn phí | Rất cao; tích hợp chặt chẽ vào quy trình lưu trữ và tác nghiệp của tổ chức |

Mẫu cho thấy nhịp: câu luận điểm → "Khi…," nêu điều kiện → "Tuy nhiên," đảo chiều → "Thay vào đó," chỉ hướng mới. Học nhịp và từ vựng này, không chép nguyên câu.
