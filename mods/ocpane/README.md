# ocpane

Pane cho Claude Code, vẽ theo ngôn ngữ thị giác của opencode.

## Chạy

    CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 claude --plugin-dir ~/.claude/mods/ocpane

Trong phiên, gõ `/ocpane` để mở pane.

Alias cho gọn (zsh):

    alias ccpane='CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 claude --plugin-dir ~/.claude/mods/ocpane'

## Chỗ ngồi

`Pane` dock cạnh transcript khi terminal ở fullscreen và rộng từ 110 cột; không thì
nó ngồi inline phía trên ô nhập. Hook tự đổi layout: dock thì xếp dọc, inline thì
xếp hai cột ngang.

## Bảng màu

Lấy nguyên theme mặc định của opencode 1.18.29:

    #141414  nền panel      #eeeeee  chữ chính
    #808080  chữ mờ         #fab283  primary (đào)
    #5c9cf5  secondary      #9d7cd8  accent
    #7fd88f  thêm dòng      #e06c75  bớt dòng

## Sửa

Thư mục được watch khi chạy bằng `--plugin-dir`: lưu file là module nạp lại ngay.
Chạy kèm `--debug-file /tmp/ocpane.log` để xem engine từ chối gì.

    claude plugin validate ~/.claude/mods/ocpane

Types trong `.claude/types/` sinh bằng `/plugin-types`. Sinh lại sau mỗi lần
Claude Code cập nhật — API này là early access, có breaking change giữa các bản.
