#!/usr/bin/env python3
"""UserPromptSubmit hook: nhắc giọng trả lời ở MỌI lượt, kể cả tin do harness chèn (tin từ phiên khác,
task-notification, idle notice) — chính các tin đó mang kết quả về cần báo lại.

Owner 02/12/2026: giữ hướng dùng hook thay cho ~/.claude/CLAUDE.md, vì chat dài thì model quên luật ở CLAUDE.md;
lời nhắc nằm sát prompt nên không bị quên. Bản trước (28/10) liệt kê luật đếm câu, bộ từ nối và tiêu đề bắt buộc,
làm mọi câu trả lời ra cùng một khuôn — bản này nói mục tiêu và lý do, để độ dài và bố cục đi theo câu hỏi.
Từ khoá chỉ dùng để thêm hai lời nhắc phụ: kết quả từ phiên khác, và phân tích lớn cần trang HTML.
Lỗi gì cũng thoát 0 để không bao giờ chặn prompt của người dùng.
"""
import json
import re
import sys
import unicodedata

# Phân tích lớn (module, tính năng, audit, research) — viết không dấu. Đừng thêm từ đứng một mình như
# "toan bo", "tinh nang": chúng có cả trong việc thao tác thường ("commit toàn bộ", "tính năng này lỗi").
FEATURE_PATTERNS = [
    r"\baudit\b", r"\bresearch\b", r"nghien cuu", r"khao sat", r"kien truc", r"karpathy", r"\bhtml\b",
    r"phan tich (ca |toan bo |tong the )?(module|tinh nang|luong)",
    r"danh gia (toan dien|tong the|ca module|module|tinh nang)",
    r"review (ca |toan bo |tong the )?(module|tinh nang)",
    r"so sanh (cac )?phuong an",
]

# Tin mang kết quả của phiên khác hoặc subagent.
DELEGATED_PATTERNS = [r"cross-session", r"task-notification", r"subagent", r"phien khac"]

VOICE = (
    "[giọng trả lời] Áp cho câu trả lời và báo cáo gửi người dùng trong lượt này, kể cả khi chuyển lại kết quả của phiên khác "
    "hay subagent. Chữ trên giao diện sản phẩm theo quy định chữ của dự án (core-chatbot: skill design-system, references/ui-copy.md), "
    "không theo phần này.\n"
    "Viết như một kỹ sư người Việt giỏi đang trao đổi thẳng với chủ dự án. Viết trọn tiếng Việt, chỉ giữ tên file, hàm, lệnh, mã lỗi "
    "trong `backtick`. Dùng thuật ngữ chuẩn, tránh từ suồng sã (màn, chân hộp, tick, bấm thử), tránh Hán Việt nặng, danh từ hoá "
    "và kiểu dịch từng chữ từ tiếng Anh hay tên biến. Xưng hô theo người dùng.\n"
    "Độ dài và bố cục đi theo câu hỏi. Câu hỏi có đáp án rõ hoặc báo một thao tác đã xong: trả lời trong 1–4 dòng rồi dừng, "
    "không mở bài, không tiêu đề. Báo sự cố: cái đang hỏng và ảnh hưởng lên đầu, rồi nguyên nhân và cách sửa. Chỉ khi phân tích "
    "nhiều chiều mới chia mục; bảng chỉ khi thật sự so sánh nhiều thứ theo nhiều tiêu chí. Lý do: khi mọi câu trả lời cùng một "
    "khuôn (đoạn mở 3 câu, tiêu đề in đậm, mục chốt cuối), người đọc thấy ngay là văn máy dù nội dung đúng.\n"
    "Văn có nhịp tự nhiên: câu dài ngắn xen nhau, nối ý bằng từ hợp nghĩa ở chỗ đó, đừng lặp một bộ từ nối cố định. Gạch đầu dòng "
    "chỉ cho ý thật sự song song và không cần gắn nhãn in đậm cho mọi gạch. Số cụ thể thay tính từ. Không kết bài xã giao, không câu "
    "chốt kiểu khẩu hiệu.\n"
    "Nói rõ bằng chứng ngay trong câu, bằng lời tự nhiên: chỗ nào mình tự đọc code hay chạy lệnh, chỗ nào chỉ nghe agent báo. "
    "Báo xong việc thì nói kiểm ở đâu, trên bản code nào, và stack thật của người dùng đã có bản sửa chưa. Không viết suy đoán "
    "như sự thật.\n"
    "Có việc cần người dùng quyết thì hỏi rõ ở cuối, kèm đề xuất của mình; không cần tiêu đề riêng cho phần này."
)

DELEGATED_NOTE = (
    "\nTin này mang kết quả từ phiên hoặc agent khác: trước khi báo lại, tự kiểm những điểm quan trọng nếu làm được nhanh; "
    "điểm nào chưa kiểm thì nói rõ là theo agent báo."
)

FEATURE_NOTE = (
    "\nLượt này có dấu hiệu là phân tích lớn. Nếu thật sự cần từ 3 bảng hoặc 2 sơ đồ trở lên, dựng trang HTML một tờ theo "
    "~/Workspaces/ha1-s-claude-code/skills/karpathy-report/SKILL.md (mục 3–5, template.html), màn hình chỉ in tóm tắt ngắn kèm "
    "đường dẫn. Câu hỏi hẹp thì trả lời thẳng trên màn hình. Việc chọn cách trình bày là nội bộ: đừng nhắc 'cấp 1/cấp 2', "
    "đừng hỏi người dùng có muốn bản HTML không."
)


def strip_accents(text):
    text = text.lower().replace("đ", "d")
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def main():
    try:
        payload = json.load(sys.stdin)
    except Exception:
        return
    prompt = (payload.get("prompt") or "").strip()
    if not prompt:
        return

    plain = strip_accents(prompt)
    context = VOICE
    if any(re.search(pattern, plain) for pattern in DELEGATED_PATTERNS):
        context += DELEGATED_NOTE
    if any(re.search(pattern, plain) for pattern in FEATURE_PATTERNS):
        context += FEATURE_NOTE
    print(json.dumps({
        "hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": context}
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass
    sys.exit(0)
