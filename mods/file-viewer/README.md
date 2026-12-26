# file-viewer

Bấm tên tệp trong câu trả lời của Claude để xem tệp cạnh khung chat.

- Tên tệp bấm được có màu và gạch chân, kể cả tên trần (`userService.js`); trùng tên thì hiện danh sách để chọn.
- Tệp nhắc trong bảng nằm ở dòng "Files in table" ngay dưới bảng.
- Bấm một tên trong mã TypeScript/JavaScript để xem kiểu, định nghĩa và nơi dùng. Cần TypeScript 7 (`npm install -g typescript`).
- `Esc` hoặc `← Close` để đóng.
- Giá trị bí mật trong `.env`, tệp khoá dịch vụ, `.pem`… được che, bấm **Show** nếu cần xem.

`hooks/links.ts` nhận diện tên tệp, `hooks/source.ts` che khoá và tô màu, `hooks/register.tsx` vẽ khung, `bridge/lsp.mjs` nói chuyện với `tsc --lsp`.
Dự án có `jsconfig.json`: thư viện được coi là `any` và bỏ qua thư mục test để LSP tốn khoảng 0,5 GB thay vì 5 GB; tệp cấu hình thật không đổi.

Kiểm: `claude plugin validate .` và `claude plugin test .`
