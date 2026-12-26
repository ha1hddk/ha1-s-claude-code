import type { Register } from "claude-code";

const PANE_ID = "ocpane";

// Bảng màu mặc định của opencode, lấy nguyên từ theme trong binary 1.18.29.
const C = {
  bg: "#141414",
  text: "#eeeeee",
  muted: "#808080",
  primary: "#fab283",
  blue: "#5c9cf5",
  purple: "#9d7cd8",
  green: "#7fd88f",
  red: "#e06c75",
  line: "#3c3c3c",
} as const;

type FileStat = { path: string; added: number; removed: number };

const state: {
  files: FileStat[];
  branch: string;
  model: string;
  percent: number | undefined;
  turns: number;
  cwd: string;
} = { files: [], branch: "", model: "", percent: undefined, turns: 0, cwd: "" };

function parseNumstat(out: string): FileStat[] {
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split("\t");
      return {
        added: Number(parts[0]) || 0,
        removed: Number(parts[1]) || 0,
        path: parts.slice(2).join("\t"),
      };
    })
    .filter((f) => f.path !== "")
    .sort((a, b) => b.added + b.removed - (a.added + a.removed));
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    const refresh = async () => {
      try {
        const repo = await $.session.repo();
        if (repo) {
          const [numstat, head] = await Promise.all([
            $.process.run(["git", "diff", "HEAD", "--numstat"], {
              cwd: repo.root,
              timeoutMs: 4000,
            }),
            $.process.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], {
              cwd: repo.root,
              timeoutMs: 4000,
            }),
          ]);
          state.files = numstat.exitCode === 0 ? parseNumstat(numstat.stdout) : [];
          state.branch = head.exitCode === 0 ? head.stdout.trim() : "";
        } else {
          state.files = [];
          state.branch = "";
        }
        state.model = await $.session.model();
        state.turns = await $.session.turns();
        state.cwd = await $.session.cwd();
        state.percent = (await $.session.usage()).context.percent;
      } catch {
        // Pane giữ nguyên số liệu lần trước thay vì trống trơn.
      }
      $.ui.invalidate("ui.render");
    };

    await $.command.register({
      name: "ocpane",
      description: "Mở pane opencode (changes + session)",
      immediate: true,
    });
    await refresh();
    $.clock.every(5000, () => void refresh());
    return next(e);
  });

  on("command.run", { command: "ocpane" }, async ($, e, next) => {
    await $.ui.open({ id: PANE_ID, title: "opencode", focus: true, rows: 14 });
    return { text: "" };
  });

  on("ui.render", { component: "Pane" }, ($, e, next) => {
    if (e.requestId !== PANE_ID || e.surface !== "terminal") return next(e);
    const { Box, Text } = $.ui.resolve(e);

    // Dock thì cao và hẹp nên xếp dọc; inline thì rộng và thấp nên xếp ngang.
    // Cột hẹp lại giữ được nhịp của opencode thay vì kéo giãn hết chiều ngang.
    const inline = e.props.placement === "inline";
    const body = Math.max(e.props.bodyColumns - 2, 16);
    const w = inline ? Math.min(Math.floor((body - 4) / 2), 38) : body;

    // `┃ NHÃN` — thanh dọc nặng của opencode, không viền bao.
    const Head = ({ label, accent }: { label: string; accent: string }) => (
      <Box flexDirection="row" gap={1}>
        <Text color={accent} bold>
          {"┃"}
        </Text>
        <Text color={C.text} bold>
          {label}
        </Text>
      </Box>
    );

    // Hai tông của opencode: nhãn mờ, giá trị sáng — xếp trái, cột nhãn cố định.
    // Không dùng space-between: opencode không kéo giãn hàng ra hết chiều ngang.
    const Row = ({ label, value, color }: { label: string; value: string; color?: string }) => (
      <Box flexDirection="row" gap={1}>
        <Text color={C.muted}>{label.padEnd(8)}</Text>
        <Text color={color ?? C.text} wrap="truncate-end">
          {value}
        </Text>
      </Box>
    );

    const pathW = Math.max(w - 12, 8);
    const short = (p: string) => (p.length <= pathW ? p.padEnd(pathW) : "…" + p.slice(-(pathW - 1)));

    const limit = inline ? 4 : 8;
    const shown = state.files.slice(0, limit);
    const rest = state.files.length - shown.length;
    const totalAdded = state.files.reduce((n, f) => n + f.added, 0);
    const totalRemoved = state.files.reduce((n, f) => n + f.removed, 0);

    const changes = (
      <Box flexDirection="column" width={w}>
        <Head label="CHANGES" accent={C.primary} />
        <Box height={1} />
        {shown.length === 0 ? (
          <Text color={C.muted}>chưa có thay đổi</Text>
        ) : (
          shown.map((f) => (
            <Box key={f.path} flexDirection="row" gap={1}>
              <Text color={C.text}>{short(f.path)}</Text>
              <Text color={C.green}>{`+${f.added}`.padStart(4)}</Text>
              <Text color={C.red}>{`-${f.removed}`.padStart(4)}</Text>
            </Box>
          ))
        )}
        {rest > 0 ? <Text color={C.muted}>{`+${rest} file nữa`}</Text> : null}
      </Box>
    );

    const session = (
      <Box flexDirection="column" width={w}>
        <Head label="SESSION" accent={C.blue} />
        <Box height={1} />
        <Row label="model" value={state.model || "—"} />
        <Row label="branch" value={state.branch || "—"} color={C.purple} />
        <Row label="turns" value={String(state.turns)} />
        <Row
          label="context"
          value={state.percent === undefined ? "—" : `${Math.round(state.percent)}%`}
          color={
            state.percent !== undefined && state.percent > 80
              ? C.red
              : state.percent !== undefined && state.percent > 60
                ? C.primary
                : C.text
          }
        />
        {state.files.length > 0 ? (
          <Row label="diff" value={`+${totalAdded} -${totalRemoved}`} color={C.green} />
        ) : null}
      </Box>
    );

    return (
      <Box
        flexDirection={inline ? "row" : "column"}
        gap={inline ? 4 : 1}
        backgroundColor={C.bg}
        paddingX={1}
        paddingY={1}
      >
        {changes}
        {session}
      </Box>
    );
  });
};
