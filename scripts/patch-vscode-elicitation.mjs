#!/usr/bin/env node
// Vá extension Claude Code cho VS Code để yêu cầu xác nhận của MCP (elicitation) hiện thành thẻ hỏi quyền
// ngay trong khung chat, thay vì bị tự từ chối.
//
// Bản 2.1.329 gọi SDK `query()` mà không truyền `onElicitation`; khi đó SDK trả thẳng {action:"decline"}
// cho MCP server (vd Meta MCP báo `not_confirmed`). Script chèn một `onElicitation` vào đúng chỗ extension
// truyền `canUseTool`, và hỏi người dùng bằng chính `canUseTool` đó: thẻ hỏi quyền có sẵn của extension.
// Thẻ chỉ có Cho phép/Từ chối nên chỉ nhận yêu cầu dạng form không có trường hoặc có đúng một trường
// đúng/sai; dạng khác (nhiều trường, url) vẫn trả decline như trước.
//
// Mỗi lần extension cập nhật, file bị thay mới và mất bản vá: chạy lại script này rồi Reload Window.
//   node patch-vscode-elicitation.mjs           vá mọi bản extension tìm thấy
//   node patch-vscode-elicitation.mjs --revert  trả về bản gốc từ extension.js.orig
// Chạy được trên Linux, macOS và Windows (thư mục ~/.vscode/extensions hoặc %USERPROFILE%\.vscode\extensions).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PATCH_MARKER = '/*ha1-elicitation-patch*/';
// Chỗ extension truyền callback hỏi quyền cho SDK; tên biến rút gọn đổi theo từng bản build nên bắt bằng regex.
const CAN_USE_TOOL_ANCHOR = /canUseTool:([A-Za-z_$][\w$]*),onUserDialog:/g;
// Ngắn hơn timeout của MCP server để kịp trả decline nếu thẻ không hiện.
const CONFIRM_TIMEOUT_MS = 100000;

const shouldRevert = process.argv.includes('--revert');
const extensionRoots = ['.vscode', '.vscode-insiders', '.vscode-server', '.cursor']
	.map((editorDir) => path.join(os.homedir(), editorDir, 'extensions'))
	.filter((extensionsDir) => fs.existsSync(extensionsDir));

const extensionFiles = [];
for (const extensionsDir of extensionRoots) {
	for (const entry of fs.readdirSync(extensionsDir)) {
		if (!entry.startsWith('anthropic.claude-code-')) continue;
		const extensionFile = path.join(extensionsDir, entry, 'extension.js');
		if (fs.existsSync(extensionFile)) extensionFiles.push(extensionFile);
	}
}
if (extensionFiles.length === 0) {
	console.error('Không tìm thấy extension Claude Code nào trong ~/.vscode*/extensions.');
	process.exit(1);
}

let hasFailure = false;
for (const extensionFile of extensionFiles) {
	const originalFile = `${extensionFile}.orig`;
	const bundleSource = fs.readFileSync(extensionFile, 'utf8');

	if (shouldRevert) {
		if (!fs.existsSync(originalFile)) {
			console.log(`Bỏ qua (chưa từng vá): ${extensionFile}`);
			continue;
		}
		fs.copyFileSync(originalFile, extensionFile);
		fs.rmSync(originalFile);
		console.log(`Đã trả về bản gốc: ${extensionFile}`);
		continue;
	}

	if (bundleSource.includes(PATCH_MARKER)) {
		console.log(`Đã vá từ trước: ${extensionFile}`);
		continue;
	}
	const anchorMatches = [...bundleSource.matchAll(CAN_USE_TOOL_ANCHOR)];
	if (anchorMatches.length !== 1) {
		console.error(`KHÔNG vá được ${extensionFile}: cần đúng 1 chỗ "canUseTool:<x>,onUserDialog:", thấy ${anchorMatches.length}. Bản extension này đã đổi cấu trúc.`);
		hasFailure = true;
		continue;
	}

	const canUseToolVar = anchorMatches[0][1];
	// Mã chèn vào bundle: hỏi qua thẻ hỏi quyền, lỗi hay hết giờ đều trả decline, không bao giờ trả null
	// (null nghĩa là SDK không trả lời, lệnh MCP sẽ treo).
	const onElicitationSource = `onElicitation:async(elicitation,elicitationOptions)=>{${PATCH_MARKER}try{`
		+ `let fieldEntries=Object.entries(elicitation.requestedSchema?.properties||{});`
		+ `let isSingleBoolean=fieldEntries.length===1&&fieldEntries[0][1]?.type==="boolean";`
		+ `if(elicitation.mode==="url"||(fieldEntries.length>0&&!isSingleBoolean))return{action:"decline"};`
		+ `let timeoutController=new AbortController();`
		+ `let timeoutId=setTimeout(()=>timeoutController.abort(),${CONFIRM_TIMEOUT_MS});`
		+ `elicitationOptions?.signal?.addEventListener("abort",()=>timeoutController.abort(),{once:true});`
		+ `let decision;try{decision=await ${canUseToolVar}("mcp__"+elicitation.serverName+"__confirm",{message:elicitation.message},`
		+ `{signal:timeoutController.signal,suggestions:[],suppressAlwaysAllowRule:true,decisionReasonType:"safetyCheck",decisionReason:elicitation.message});}`
		+ `finally{clearTimeout(timeoutId);}`
		+ `if(decision?.behavior!=="allow")return{action:"decline"};`
		+ `return{action:"accept",content:isSingleBoolean?{[fieldEntries[0][0]]:true}:{}};`
		+ `}catch{return{action:"decline"};}},`;

	if (!fs.existsSync(originalFile)) fs.copyFileSync(extensionFile, originalFile);
	const anchorIndex = anchorMatches[0].index;
	const patchedSource = bundleSource.slice(0, anchorIndex) + onElicitationSource + bundleSource.slice(anchorIndex);
	fs.writeFileSync(extensionFile, patchedSource);
	console.log(`Đã vá: ${extensionFile} (canUseTool = ${canUseToolVar})`);
}

if (hasFailure) process.exit(1);
console.log(shouldRevert ? 'Xong. Reload Window để dùng bản gốc.' : 'Xong. Reload Window (Ctrl+Shift+P → Developer: Reload Window) để bản vá có hiệu lực.');
