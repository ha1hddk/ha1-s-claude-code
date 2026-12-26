# Hướng dẫn riêng của owner (mọi dự án)

## Rà văn phong bằng agy
Code giao diện xong (một màn hoặc một đợt chữ giao diện) thì giao subagent `agy` (bộ ha1-s-claude-code, `agents/agy.md`) rà văn phong, không cần hỏi lại. Viết đề bài vào thư mục task của dự án (tệp/khoá cần rà, quy định chữ của dự án, kết quả muốn nhận), đưa cho `agy` đường dẫn đề bài và tệp kết quả; rà lần hai thì đưa thêm conversation id. Áp nguyên văn câu của agy rồi tự kiểm khoá, biến, test. Vài câu đơn giản thì tự sửa. Không mở pane herdr cho agy. Chi tiết: README của bộ ha1-s-claude-code, mục agy.
