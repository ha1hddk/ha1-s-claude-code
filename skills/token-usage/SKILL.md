---
name: token-usage
description: Đo lượng token Claude Code đã tiêu, đọc thẳng từ transcript trong ~/.claude/projects. Dùng khi người dùng hỏi "hôm nay dùng hết bao nhiêu token", "đo token", "token usage", "tuần này tốn bao nhiêu", "xem chi phí / cost", "project nào ngốn token nhất", hoặc gọi /token-usage. Không truyền gì thì đo ngày hôm nay; truyền được khoảng thời gian (7d, week, month, 2026-09-01..2026-09-15, all).
---

# Đo token đã dùng

`usage.py` quét đệ quy mọi transcript trong `~/.claude/projects/**/*.jsonl` (kể cả subagent ở
`<project>/<session>/subagents/agent-*.jsonl`), lọc theo khoảng thời gian, khử bản ghi trùng,
cộng thêm lượt advisor nằm trong `usage.iterations`, rồi tổng hợp. Không gọi mạng, không cần API key. Quét toàn bộ 200MB mất ~0.7s.

## Chạy

```bash
python3 "${CLAUDE_PLUGIN_ROOT}/skills/token-usage/usage.py" [KHOẢNG] [CỜ]
```

Không có `${CLAUDE_PLUGIN_ROOT}` thì dùng đường dẫn tuyệt đối tới file `usage.py` cạnh SKILL.md này.

## Khoảng thời gian

Đối số đầu tiên. **Bỏ trống = hôm nay** (00:00 → hết ngày, giờ máy).

| Viết | Nghĩa |
|---|---|
| *(trống)*, `today`, `hôm nay` | từ 00:00 hôm nay |
| `yesterday`, `hôm qua` | trọn ngày hôm qua |
| `30m` `6h` `7d` `2w` | cửa sổ trượt tính ngược từ bây giờ (cũng nhận `phút`/`giờ`/`ngày`/`tuần`) |
| `week` / `tuần này`, `last week` / `tuần trước` | tuần bắt đầu thứ Hai |
| `month` / `tháng này`, `last month` / `tháng trước` | theo tháng lịch |
| `2026-09-01` | trọn một ngày |
| `2026-09-01..2026-09-15` | khoảng ngày, bao gồm cả hai đầu |
| `all` / `tất cả` | toàn bộ lịch sử còn trên đĩa |

Khoảng không hiểu được → script thoát với mã 1 và in danh sách cú pháp hợp lệ. Đừng đoán bừa,
hỏi lại người dùng.

## Cờ

| Cờ | Tác dụng |
|---|---|
| `--by day,model,project,session,hour` | chọn bảng chi tiết. Mặc định: `model,project` + `day` (khoảng > 1 ngày) hoặc `hour` (trong ngày) |
| `--top N` | số dòng mỗi bảng, mặc định 10 |
| `--json` | in JSON, dùng khi cần tính toán tiếp thay vì đọc |
| `--no-sidechain` | bỏ token của subagent |
| `--no-dedupe` | đếm cả bản ghi trùng — chỉ để đối chiếu với `stats-cache.json` (xem dưới) |
| `--projects-dir` | thư mục transcript khác mặc định |

## Đọc kết quả

Bốn nhóm token, đơn giá khác nhau hẳn, nên đừng gộp làm một khi trả lời:

- **input mới** — giá gốc
- **cache write** — 1.25× (TTL 5 phút) hoặc 2× (TTL 1 giờ) giá input
- **cache read** — 0.1× giá input nói chung, nhưng Opus/Sonnet 5.5 là 0.05×, Fable 5.1+ là 0.025× (`CACHE_READ_MULT`); đây thường là ~95% tổng số, và là lý do "tổng token" nghe khổng lồ
- **output** — đắt nhất, gồm cả thinking

Cột `$` là **ước tính theo giá API hạng nhất**. Thuê bao Claude Code không tính tiền theo cách
này — nói rõ điều đó khi đưa số cho người dùng, đừng để họ tưởng đang nợ tiền. Bảng giá nằm ở
`PRICES` đầu file `usage.py`; model lạ hiện `n/a` và không cộng vào chi phí.

Dòng `subagent` là mọi request có `isSidechain` (gồm cả advisor mà subagent gọi). Dòng `advisor`
là lượt gọi advisor tool: `usage` cấp trên **không** cộng phần này, nó chỉ nằm trong
`usage.iterations` với `type: advisor_message`, toàn input không cache nên đắt. Bảng theo model
tách riêng thành `<model> (advisor)`. Cũng vì có nhiều iteration mà phần chia cache 5m/1h ở cấp
trên chỉ đúng cho iteration đầu, nên script cộng lại từ `iterations`.

## Con số này khác `/usage` và stats-cache

Một response của assistant được ghi thành nhiều dòng JSONL (một dòng mỗi content block:
thinking, tool_use, text) và **cả ba dòng đều mang nguyên vẹn khối `usage` của request đó**.
`~/.claude/stats-cache.json` cộng thẳng mọi dòng nên phóng đại — đo thử một ngày cụ thể:
63.69M (khử trùng) so với 144.89M (thô), lệch 2.3×.

`usage.py` khử trùng theo `(requestId, message.id, sessionId)` nên số của nó là số thật đã bị
tính tiền. Nếu người dùng thắc mắc vì sao lệch với màn hình thống kê của Claude Code, chạy lại
với `--no-dedupe` để chỉ ra chỗ trùng.

## Giới hạn cần nói ra

- Chỉ thấy phiên nào còn transcript trên máy này. Phiên chạy trên máy khác, trên web, hay đã bị
  dọn thì không có.
- Không thấy usage của API/agent khác (Codex, opencode…) — đây là dữ liệu Claude Code.
